const { getDb } = require('../database/db');
const { requireAuth, audit } = require('./helpers');
const { roundMoney } = require('./calculations');

function normalizePhone(value) {
  return value && String(value).trim() ? String(value).trim() : null;
}

function list(filters = {}) {
  requireAuth();
  let sql = `
    SELECT g.*,
      (SELECT COUNT(*) FROM student_guardians sg WHERE sg.guardian_id = g.id) AS student_count,
      (
        SELECT GROUP_CONCAT(s.student_name, ', ')
        FROM student_guardians sg
        JOIN students s ON s.id = sg.student_id
        WHERE sg.guardian_id = g.id
      ) AS linked_student_names
    FROM guardians g
    WHERE 1=1
  `;
  const params = [];

  if (filters.q) {
    const q = `%${filters.q}%`;
    sql += ` AND (
      g.guardian_name LIKE ? OR g.phone LIKE ? OR g.alternate_phone LIKE ?
      OR g.cnic LIKE ? OR g.email LIKE ? OR g.profession LIKE ? OR g.address LIKE ?
      OR EXISTS (
        SELECT 1 FROM student_guardians sg2
        JOIN students s2 ON s2.id = sg2.student_id
        WHERE sg2.guardian_id = g.id AND (s2.student_name LIKE ? OR s2.student_code LIKE ?)
      )
    )`;
    params.push(q, q, q, q, q, q, q, q, q);
  }

  if (filters.status) {
    sql += ' AND g.status = ?';
    params.push(filters.status);
  }

  if (filters.phone) {
    sql += ' AND (g.phone LIKE ? OR g.alternate_phone LIKE ?)';
    params.push(`%${filters.phone}%`, `%${filters.phone}%`);
  }

  sql += ' ORDER BY g.guardian_name ASC';
  return getDb().prepare(sql).all(...params);
}

function get(id) {
  requireAuth();
  const guardian = getDb().prepare('SELECT * FROM guardians WHERE id = ?').get(id);
  if (!guardian) return null;

  const studentLinks = getDb().prepare(`
    SELECT sg.*, s.student_code, s.student_name, s.father_name, s.phone AS student_phone,
      s.status AS student_status, c.class_name, se.session_id, ss.session_name,
      COALESCE((SELECT SUM(v.paid_amount) FROM fee_vouchers v WHERE v.student_id = s.id AND v.status != 'Cancelled'), 0) AS paid,
      COALESCE((SELECT SUM(v.remaining_balance) FROM fee_vouchers v WHERE v.student_id = s.id AND v.status != 'Cancelled'), 0) AS outstanding
    FROM student_guardians sg
    JOIN students s ON s.id = sg.student_id
    LEFT JOIN student_enrollments se ON se.student_id = s.id AND se.status = 'Active'
    LEFT JOIN classes c ON c.id = se.class_id
    LEFT JOIN academic_sessions ss ON ss.id = se.session_id
    WHERE sg.guardian_id = ?
    ORDER BY s.student_name ASC
  `).all(id).map((row) => ({
    ...row,
    paid: roundMoney(row.paid),
    outstanding: roundMoney(row.outstanding)
  }));

  return { ...guardian, students: studentLinks };
}

function create(data = {}) {
  requireAuth();
  const guardian_name = String(data.guardian_name || '').trim();
  const relation_to_student = String(data.relation_to_student || '').trim() || 'Guardian';

  if (!guardian_name) throw new Error('Guardian name is required');

  const db = getDb();
  const guardian = db.prepare(`
    INSERT INTO guardians (
      guardian_name, relation_to_student, phone, alternate_phone, email,
      cnic, address, profession, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    guardian_name,
    relation_to_student,
    normalizePhone(data.phone),
    normalizePhone(data.alternate_phone),
    data.email ? String(data.email).trim() : null,
    data.cnic ? String(data.cnic).trim() : null,
    data.address ? String(data.address).trim() : null,
    data.profession ? String(data.profession).trim() : null,
    data.status || 'Active'
  );

  audit('create', 'guardians', guardian.lastInsertRowid, null, { guardian_name, relation_to_student });
  return { success: true, id: guardian.lastInsertRowid };
}

function update(data = {}) {
  requireAuth();
  const db = getDb();
  const old = db.prepare('SELECT * FROM guardians WHERE id = ?').get(data.id);
  if (!old) throw new Error('Guardian not found');

  const guardian_name = String(data.guardian_name || '').trim();
  if (!guardian_name) throw new Error('Guardian name is required');

  db.prepare(`
    UPDATE guardians SET
      guardian_name = ?,
      relation_to_student = ?,
      phone = ?,
      alternate_phone = ?,
      email = ?,
      cnic = ?,
      address = ?,
      profession = ?,
      status = ?,
      updated_at = datetime('now')
    WHERE id = ?
  `).run(
    guardian_name,
    String(data.relation_to_student || old.relation_to_student || 'Guardian').trim(),
    normalizePhone(data.phone),
    normalizePhone(data.alternate_phone),
    data.email ? String(data.email).trim() : null,
    data.cnic ? String(data.cnic).trim() : null,
    data.address ? String(data.address).trim() : null,
    data.profession ? String(data.profession).trim() : null,
    data.status || old.status || 'Active',
    data.id
  );

  audit('update', 'guardians', data.id, old, data);
  return { success: true };
}

function setStudentGuardian(studentId, guardianData = {}) {
  requireAuth();
  const db = getDb();
  const studentIdNum = Number(studentId);
  if (!studentIdNum) throw new Error('Student is required to link with a guardian');

  const guardianId = guardianData.guardian_id ? Number(guardianData.guardian_id) : null;
  const relation = String(guardianData.relation_to_student || guardianData.relation || 'Guardian').trim() || 'Guardian';

  let finalGuardianId = guardianId;
  if (!finalGuardianId) {
    const guardianName = String(guardianData.guardian_name || '').trim();
    const phone = normalizePhone(guardianData.phone);
    const alternatePhone = normalizePhone(guardianData.alternate_phone);
    if (!guardianName) throw new Error('Guardian name is required');

    const existing = db.prepare(`
      SELECT id FROM guardians
      WHERE guardian_name = ?
      ORDER BY id DESC LIMIT 1
    `).get(guardianName);

    if (existing) {
      finalGuardianId = existing.id;
    } else {
      const result = db.prepare(`
        INSERT INTO guardians (
          guardian_name, relation_to_student, phone, alternate_phone, email,
          cnic, address, profession, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        guardianName,
        relation,
        phone,
        alternatePhone,
        guardianData.email ? String(guardianData.email).trim() : null,
        guardianData.cnic ? String(guardianData.cnic).trim() : null,
        guardianData.address ? String(guardianData.address).trim() : null,
        guardianData.profession ? String(guardianData.profession).trim() : null,
        guardianData.status || 'Active'
      );
      finalGuardianId = Number(result.lastInsertRowid);
    }
  }

  if (finalGuardianId) {
    db.prepare(`
      UPDATE guardians SET
        guardian_name = ?,
        relation_to_student = ?,
        phone = ?,
        alternate_phone = ?,
        email = ?,
        cnic = ?,
        address = ?,
        profession = ?,
        status = ?,
        updated_at = datetime('now')
      WHERE id = ?
    `).run(
      String(guardianData.guardian_name || '').trim() || 'Guardian',
      relation,
      normalizePhone(guardianData.phone),
      normalizePhone(guardianData.alternate_phone),
      guardianData.email ? String(guardianData.email).trim() : null,
      guardianData.cnic ? String(guardianData.cnic).trim() : null,
      guardianData.address ? String(guardianData.address).trim() : null,
      guardianData.profession ? String(guardianData.profession).trim() : null,
      guardianData.status || 'Active',
      finalGuardianId
    );
  }

  const existing = db.prepare('SELECT * FROM student_guardians WHERE student_id = ?').get(studentIdNum);
  if (existing) {
    db.prepare(`
      UPDATE student_guardians SET guardian_id = ?, relation_to_student = ?, is_primary = 1, updated_at = datetime('now')
      WHERE student_id = ?
    `).run(finalGuardianId, relation, studentIdNum);
  } else {
    db.prepare(`
      INSERT INTO student_guardians (student_id, guardian_id, relation_to_student, is_primary)
      VALUES (?, ?, ?, 1)
    `).run(studentIdNum, finalGuardianId, relation);
  }

  return { success: true, guardian_id: finalGuardianId, relation_to_student: relation };
}

module.exports = { list, get, create, update, setStudentGuardian };
