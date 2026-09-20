const { getDb } = require('../database/db');
const { requireAuth, audit } = require('./helpers');

function list(filters = {}) {
  requireAuth();
  let sql = `
    SELECT e.*, st.student_code, st.student_name, st.father_name, st.phone,
      s.session_name, c.class_name
    FROM student_enrollments e
    JOIN students st ON st.id = e.student_id
    JOIN academic_sessions s ON s.id = e.session_id
    JOIN classes c ON c.id = e.class_id
    WHERE 1=1
  `;
  const params = [];
  if (filters.session_id) { sql += ' AND e.session_id = ?'; params.push(filters.session_id); }
  if (filters.class_id) { sql += ' AND e.class_id = ?'; params.push(filters.class_id); }
  if (filters.student_id) { sql += ' AND e.student_id = ?'; params.push(filters.student_id); }
  if (filters.status) { sql += ' AND e.status = ?'; params.push(filters.status); }
  sql += ' ORDER BY e.enrollment_date DESC, st.student_name';
  return getDb().prepare(sql).all(...params);
}

function history(studentId) {
  requireAuth();
  return getDb().prepare(`
    SELECT e.*, s.session_name, c.class_name
    FROM student_enrollments e
    JOIN academic_sessions s ON s.id = e.session_id
    JOIN classes c ON c.id = e.class_id
    WHERE e.student_id = ?
    ORDER BY s.start_date ASC
  `).all(studentId);
}

function create(data) {
  requireAuth();
  const { student_id, session_id, class_id, enrollment_date, remarks } = data;
  if (!student_id || !session_id || !class_id) {
    throw new Error('Student, session and class are required');
  }
  const db = getDb();

  const tx = db.transaction(() => {
    const existing = db.prepare(`
      SELECT id FROM student_enrollments WHERE student_id = ? AND session_id = ?
    `).get(student_id, session_id);
    if (existing) throw new Error('Student is already enrolled in this session');

    // Close previous active enrollment in other sessions (promote path)
    db.prepare(`
      UPDATE student_enrollments SET status = 'Completed'
      WHERE student_id = ? AND status = 'Active' AND session_id != ?
    `).run(student_id, session_id);

    const result = db.prepare(`
      INSERT INTO student_enrollments (student_id, session_id, class_id, enrollment_date, status, remarks)
      VALUES (?, ?, ?, ?, 'Active', ?)
    `).run(student_id, session_id, class_id, enrollment_date || new Date().toISOString().slice(0, 10), remarks || null);
    return result.lastInsertRowid;
  });

  try {
    const id = tx();
    audit('create', 'enrollments', id, null, data);
    return { success: true, id };
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) {
      throw new Error('Student is already enrolled in this session');
    }
    throw e;
  }
}

function promote(data) {
  requireAuth();
  const { student_id, new_session_id, new_class_id, enrollment_date } = data;
  if (!student_id || !new_session_id || !new_class_id) {
    throw new Error('Student, new session and new class are required');
  }
  const db = getDb();

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE student_enrollments SET status = 'Promoted'
      WHERE student_id = ? AND status = 'Active'
    `).run(student_id);

    const result = db.prepare(`
      INSERT INTO student_enrollments (student_id, session_id, class_id, enrollment_date, status)
      VALUES (?, ?, ?, ?, 'Active')
    `).run(
      student_id, new_session_id, new_class_id,
      enrollment_date || new Date().toISOString().slice(0, 10)
    );
    return result.lastInsertRowid;
  });

  try {
    const id = tx();
    audit('promote', 'enrollments', id, null, data);
    return { success: true, id };
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) {
      throw new Error('Student is already enrolled in the target session');
    }
    throw e;
  }
}

module.exports = { list, history, create, promote };
