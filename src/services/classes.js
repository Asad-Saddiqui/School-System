const { getDb } = require('../database/db');
const { requireAuth, audit } = require('./helpers');
const { roundMoney } = require('./calculations');

function list(filters = {}) {
  requireAuth();
  let sql = `
    SELECT c.*, s.session_name,
      (SELECT COUNT(*) FROM student_enrollments e
        WHERE e.class_id = c.id AND e.status = 'Active') AS student_count
    FROM classes c
    JOIN academic_sessions s ON s.id = c.session_id
    WHERE 1=1
  `;
  const params = [];
  if (filters.session_id) {
    sql += ' AND c.session_id = ?';
    params.push(filters.session_id);
  }
  if (filters.status) {
    sql += ' AND c.status = ?';
    params.push(filters.status);
  }
  sql += ' ORDER BY s.start_date DESC, c.class_name';
  return getDb().prepare(sql).all(...params);
}

function get(id) {
  requireAuth();
  return getDb().prepare(`
    SELECT c.*, s.session_name
    FROM classes c
    JOIN academic_sessions s ON s.id = c.session_id
    WHERE c.id = ?
  `).get(id);
}

function create(data) {
  requireAuth();
  const { class_name, class_code, session_id, status } = data;
  if (!class_name || !class_code || !session_id) {
    throw new Error('Class name, code and session are required');
  }
  try {
    const result = getDb().prepare(`
      INSERT INTO classes (class_name, class_code, session_id, status)
      VALUES (?, ?, ?, ?)
    `).run(class_name.trim(), class_code.trim(), session_id, status || 'Active');
    audit('create', 'classes', result.lastInsertRowid, null, data);
    return { success: true, id: result.lastInsertRowid };
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) {
      throw new Error('Class name or code already exists in this session');
    }
    throw e;
  }
}

function update(data) {
  requireAuth();
  const { id, class_name, class_code, status } = data;
  const db = getDb();
  const old = db.prepare('SELECT * FROM classes WHERE id = ?').get(id);
  if (!old) throw new Error('Class not found');
  try {
    db.prepare(`
      UPDATE classes SET class_name = ?, class_code = ?, status = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(class_name.trim(), class_code.trim(), status, id);
    audit('update', 'classes', id, old, data);
    return { success: true };
  } catch (e) {
    if (String(e.message).includes('UNIQUE')) {
      throw new Error('Class name or code already exists in this session');
    }
    throw e;
  }
}

function details(id) {
  requireAuth();
  const db = getDb();
  const cls = get(id);
  if (!cls) throw new Error('Class not found');

  const students = db.prepare(`
    SELECT st.id, st.student_code, st.student_name, st.father_name, st.phone, st.status AS student_status,
      e.id AS enrollment_id, e.status AS enrollment_status,
      COALESCE((
        SELECT ai.net_fee FROM fee_assignment_items ai
        JOIN fee_assignments fa ON fa.id = ai.fee_assignment_id
        WHERE ai.student_id = st.id AND fa.class_id = c.id
        ORDER BY fa.effective_date DESC, fa.id DESC LIMIT 1
      ), 0) AS net_fee,
      COALESCE((
        SELECT ai.gross_fee FROM fee_assignment_items ai
        JOIN fee_assignments fa ON fa.id = ai.fee_assignment_id
        WHERE ai.student_id = st.id AND fa.class_id = c.id
        ORDER BY fa.effective_date DESC, fa.id DESC LIMIT 1
      ), 0) AS fee,
      COALESCE((
        SELECT ai.discount_amount FROM fee_assignment_items ai
        JOIN fee_assignments fa ON fa.id = ai.fee_assignment_id
        WHERE ai.student_id = st.id AND fa.class_id = c.id
        ORDER BY fa.effective_date DESC, fa.id DESC LIMIT 1
      ), 0) AS discount,
      COALESCE((
        SELECT SUM(v.paid_amount) FROM fee_vouchers v
        WHERE v.student_id = st.id AND v.class_id = c.id AND v.status != 'Cancelled'
      ), 0) AS paid,
      COALESCE((
        SELECT SUM(v.remaining_balance) FROM fee_vouchers v
        WHERE v.student_id = st.id AND v.class_id = c.id AND v.status != 'Cancelled'
      ), 0) AS outstanding
    FROM classes c
    JOIN student_enrollments e ON e.class_id = c.id AND e.status = 'Active'
    JOIN students st ON st.id = e.student_id
    WHERE c.id = ?
    ORDER BY st.student_name
  `).all(id);

  const totals = {
    total_students: students.length,
    assigned_fees: roundMoney(students.reduce((s, r) => s + r.fee, 0)),
    total_discounts: roundMoney(students.reduce((s, r) => s + r.discount, 0)),
    total_collected: roundMoney(students.reduce((s, r) => s + r.paid, 0)),
    total_outstanding: roundMoney(students.reduce((s, r) => s + r.outstanding, 0))
  };

  return { class: cls, students, totals };
}

module.exports = { list, get, create, update, details };
