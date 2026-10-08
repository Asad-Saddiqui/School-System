const { getDb } = require('../database/db');
const guardians = require('./guardians');
const { requireAuth, audit, getSetting } = require('./helpers');

function nextId() {
  requireAuth();
  const prefix = getSetting('student_id_prefix', 'STU-');
  const db = getDb();
  const last = db.prepare(`
    SELECT student_code FROM students
    WHERE student_code LIKE ?
    ORDER BY id DESC LIMIT 1
  `).get(prefix + '%');

  let num = 1;
  if (last) {
    const m = last.student_code.match(/(\d+)$/);
    if (m) num = parseInt(m[1], 10) + 1;
  }
  return prefix + String(num).padStart(6, '0');
}

function list(filters = {}) {
  return search(filters);
}

function search(filters = {}) {
  requireAuth();
  let sql = `
    SELECT st.*,
      e.id AS enrollment_id, e.session_id, e.class_id, e.status AS enrollment_status,
      s.session_name, c.class_name
    FROM students st
    LEFT JOIN student_enrollments e ON e.student_id = st.id AND e.status = 'Active'
    LEFT JOIN academic_sessions s ON s.id = e.session_id
    LEFT JOIN classes c ON c.id = e.class_id
    WHERE 1=1
  `;
  const params = [];

  if (filters.q) {
    const q = `%${filters.q}%`;
    sql += ` AND (st.student_code LIKE ? OR st.student_name LIKE ? OR st.father_name LIKE ? OR st.phone LIKE ?)`;
    params.push(q, q, q, q);
  }
  if (filters.student_code) {
    sql += ' AND st.student_code LIKE ?';
    params.push(`%${filters.student_code}%`);
  }
  if (filters.student_name) {
    sql += ' AND st.student_name LIKE ?';
    params.push(`%${filters.student_name}%`);
  }
  if (filters.father_name) {
    sql += ' AND st.father_name LIKE ?';
    params.push(`%${filters.father_name}%`);
  }
  if (filters.phone) {
    sql += ' AND (st.phone LIKE ? OR st.alternate_phone LIKE ?)';
    params.push(`%${filters.phone}%`, `%${filters.phone}%`);
  }
  if (filters.session_id) {
    sql += ' AND e.session_id = ?';
    params.push(filters.session_id);
  }
  if (filters.class_id) {
    sql += ' AND e.class_id = ?';
    params.push(filters.class_id);
  }
  if (filters.status) {
    sql += ' AND st.status = ?';
    params.push(filters.status);
  }

  sql += ' ORDER BY st.student_code DESC';
  return getDb().prepare(sql).all(...params);
}

function get(id) {
  requireAuth();
  const student = getDb().prepare('SELECT * FROM students WHERE id = ?').get(id);
  if (!student) return null;
  const enrollment = getDb().prepare(`
    SELECT e.*, s.session_name, c.class_name
    FROM student_enrollments e
    JOIN academic_sessions s ON s.id = e.session_id
    JOIN classes c ON c.id = e.class_id
    WHERE e.student_id = ? AND e.status = 'Active'
    ORDER BY e.id DESC LIMIT 1
  `).get(id);
  const guardian = getDb().prepare(`
    SELECT g.*, sg.relation_to_student, sg.is_primary
    FROM student_guardians sg
    JOIN guardians g ON g.id = sg.guardian_id
    WHERE sg.student_id = ?
    ORDER BY sg.is_primary DESC, sg.id DESC
    LIMIT 1
  `).get(id);
  return { ...student, enrollment, guardian };
}

function create(data) {
  requireAuth();
  const {
    student_name, father_name, date_of_birth, gender, phone, alternate_phone,
    address, admission_date, session_id, class_id, status, remarks
  } = data;

  const guardianInput = data.guardian || {
    guardian_id: data.guardian_id || null,
    guardian_name: data.guardian_name || null,
    relation_to_student: data.relation_to_student || 'Father',
    phone: data.guardian_phone || null,
    alternate_phone: data.guardian_alternate_phone || null,
    email: data.guardian_email || null,
    cnic: data.guardian_cnic || null,
    address: data.guardian_address || null,
    profession: data.guardian_profession || null,
    status: data.guardian_status || 'Active'
  };

  if (!student_name || !father_name || !admission_date) {
    throw new Error('Student name, father name and admission date are required');
  }
  if (!session_id || !class_id) {
    throw new Error('Session and class are required for enrollment');
  }
  if (!guardianInput.guardian_name || !String(guardianInput.guardian_name).trim()) {
    throw new Error('Guardian name is required');
  }

  const db = getDb();
  const student_code = data.student_code || nextId();

  const tx = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO students (
        student_code, student_name, father_name, date_of_birth, gender,
        phone, alternate_phone, address, admission_date, status, remarks
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      student_code, student_name.trim(), father_name.trim(),
      date_of_birth || null, gender || null,
      phone || null, alternate_phone || null, address || null,
      admission_date, status || 'Active', remarks || null
    );
    const studentId = result.lastInsertRowid;

    db.prepare(`
      INSERT INTO student_enrollments (student_id, session_id, class_id, enrollment_date, status)
      VALUES (?, ?, ?, ?, 'Active')
    `).run(studentId, session_id, class_id, admission_date);

    guardians.setStudentGuardian(studentId, guardianInput);

    return studentId;
  });

  try {
    const id = tx();
    audit('create', 'students', id, null, { student_code, student_name, session_id, class_id });
    return { success: true, id, student_code };
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) {
      throw new Error('Student ID already exists or student already enrolled in this session');
    }
    throw e;
  }
}

function update(data) {
  requireAuth();
  const db = getDb();
  const old = db.prepare('SELECT * FROM students WHERE id = ?').get(data.id);
  if (!old) throw new Error('Student not found');

  const guardianInput = data.guardian || {
    guardian_id: data.guardian_id || null,
    guardian_name: data.guardian_name || null,
    relation_to_student: data.relation_to_student || 'Father',
    phone: data.guardian_phone || null,
    alternate_phone: data.guardian_alternate_phone || null,
    email: data.guardian_email || null,
    cnic: data.guardian_cnic || null,
    address: data.guardian_address || null,
    profession: data.guardian_profession || null,
    status: data.guardian_status || 'Active'
  };

  if (!guardianInput.guardian_name || !String(guardianInput.guardian_name).trim()) {
    throw new Error('Guardian name is required');
  }

  db.prepare(`
    UPDATE students SET
      student_name = ?, father_name = ?, date_of_birth = ?, gender = ?,
      phone = ?, alternate_phone = ?, address = ?, admission_date = ?,
      status = ?, remarks = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(
    data.student_name.trim(), data.father_name.trim(),
    data.date_of_birth || null, data.gender || null,
    data.phone || null, data.alternate_phone || null, data.address || null,
    data.admission_date, data.status || 'Active', data.remarks || null,
    data.id
  );

  if (data.session_id && data.class_id) {
    const active = db.prepare(`
      SELECT * FROM student_enrollments
      WHERE student_id = ? AND status = 'Active'
    `).get(data.id);

    if (active && Number(active.session_id) === Number(data.session_id)) {
      db.prepare(`UPDATE student_enrollments SET class_id = ? WHERE id = ?`)
        .run(data.class_id, active.id);
    }
  }

  guardians.setStudentGuardian(data.id, guardianInput);

  audit('update', 'students', data.id, old, data);
  return { success: true };
}

module.exports = { list, search, get, create, update, nextId };
