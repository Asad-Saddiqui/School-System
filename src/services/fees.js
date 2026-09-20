const { getDb } = require('../database/db');
const { requireAuth, audit } = require('./helpers');
const {
  roundMoney, computeDiscount, computeNetFee, sumComponents, monthlyFeeFromComponents
} = require('./calculations');

function listStructures(filters = {}) {
  requireAuth();
  let sql = `
    SELECT fs.*, s.session_name, c.class_name,
      (SELECT COALESCE(SUM(fc.amount),0) FROM fee_components fc
        WHERE fc.fee_structure_id = fs.id AND fc.status = 'Active') AS total_amount
    FROM fee_structures fs
    JOIN academic_sessions s ON s.id = fs.session_id
    JOIN classes c ON c.id = fs.class_id
    WHERE 1=1
  `;
  const params = [];
  if (filters.session_id) { sql += ' AND fs.session_id = ?'; params.push(filters.session_id); }
  if (filters.class_id) { sql += ' AND fs.class_id = ?'; params.push(filters.class_id); }
  if (filters.status) { sql += ' AND fs.status = ?'; params.push(filters.status); }
  sql += ' ORDER BY fs.effective_date DESC, fs.id DESC';
  return getDb().prepare(sql).all(...params);
}

function getStructure(id) {
  requireAuth();
  const db = getDb();
  const structure = db.prepare(`
    SELECT fs.*, s.session_name, c.class_name
    FROM fee_structures fs
    JOIN academic_sessions s ON s.id = fs.session_id
    JOIN classes c ON c.id = fs.class_id
    WHERE fs.id = ?
  `).get(id);
  if (!structure) return null;
  const components = db.prepare(`
    SELECT * FROM fee_components WHERE fee_structure_id = ? ORDER BY id
  `).all(id);
  return {
    ...structure,
    components,
    total_amount: sumComponents(components),
    monthly_total: monthlyFeeFromComponents(components)
  };
}

function createStructure(data) {
  requireAuth();
  const { name, session_id, class_id, effective_date, status, components } = data;
  if (!name || !session_id || !class_id || !effective_date) {
    throw new Error('Name, session, class and effective date are required');
  }
  const db = getDb();
  const tx = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO fee_structures (name, session_id, class_id, status, effective_date)
      VALUES (?, ?, ?, ?, ?)
    `).run(name.trim(), session_id, class_id, status || 'Active', effective_date);
    const structureId = result.lastInsertRowid;

    if (Array.isArray(components)) {
      const insert = db.prepare(`
        INSERT INTO fee_components (fee_structure_id, component_name, amount, frequency, effective_date, status)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      for (const c of components) {
        if (!c.component_name || c.amount == null) continue;
        insert.run(
          structureId, c.component_name.trim(), Number(c.amount),
          c.frequency || 'Monthly', c.effective_date || effective_date, c.status || 'Active'
        );
      }
    }
    return structureId;
  });

  const id = tx();
  audit('create', 'fee_structures', id, null, data);
  return { success: true, id };
}

function updateStructure(data) {
  requireAuth();
  const db = getDb();
  const old = db.prepare('SELECT * FROM fee_structures WHERE id = ?').get(data.id);
  if (!old) throw new Error('Fee structure not found');
  db.prepare(`
    UPDATE fee_structures SET name = ?, status = ?, effective_date = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(data.name.trim(), data.status, data.effective_date, data.id);
  audit('update', 'fee_structures', data.id, old, data);
  return { success: true };
}

function addComponent(data) {
  requireAuth();
  const { fee_structure_id, component_name, amount, frequency, effective_date, status } = data;
  if (!fee_structure_id || !component_name || amount == null || !frequency) {
    throw new Error('Component name, amount and frequency are required');
  }
  const result = getDb().prepare(`
    INSERT INTO fee_components (fee_structure_id, component_name, amount, frequency, effective_date, status)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(
    fee_structure_id, component_name.trim(), Number(amount), frequency,
    effective_date || new Date().toISOString().slice(0, 10), status || 'Active'
  );
  audit('create', 'fee_components', result.lastInsertRowid, null, data);
  return { success: true, id: result.lastInsertRowid };
}

function updateComponent(data) {
  requireAuth();
  getDb().prepare(`
    UPDATE fee_components SET component_name = ?, amount = ?, frequency = ?,
      effective_date = ?, status = ? WHERE id = ?
  `).run(
    data.component_name.trim(), Number(data.amount), data.frequency,
    data.effective_date, data.status, data.id
  );
  audit('update', 'fee_components', data.id, null, data);
  return { success: true };
}

function deleteComponent(id) {
  requireAuth();
  getDb().prepare('DELETE FROM fee_components WHERE id = ?').run(id);
  audit('delete', 'fee_components', id, null, null);
  return { success: true };
}

/* ---------- Discounts ---------- */

function listDiscounts(filters = {}) {
  requireAuth();
  let sql = `
    SELECT d.*, st.student_code, st.student_name, s.session_name
    FROM student_discounts d
    JOIN students st ON st.id = d.student_id
    JOIN academic_sessions s ON s.id = d.session_id
    WHERE 1=1
  `;
  const params = [];
  if (filters.session_id) { sql += ' AND d.session_id = ?'; params.push(filters.session_id); }
  if (filters.student_id) { sql += ' AND d.student_id = ?'; params.push(filters.student_id); }
  if (filters.status) { sql += ' AND d.status = ?'; params.push(filters.status); }
  sql += ' ORDER BY d.effective_date DESC';
  return getDb().prepare(sql).all(...params);
}

function createDiscount(data) {
  requireAuth();
  const { student_id, session_id, discount_type, discount_value, reason, effective_date, status } = data;
  if (!student_id || !session_id || !discount_type || discount_value == null || !effective_date) {
    throw new Error('Student, session, discount type, value and effective date are required');
  }
  if (discount_type === 'Percentage' && Number(discount_value) > 100) {
    throw new Error('Percentage discount cannot exceed 100');
  }
  const result = getDb().prepare(`
    INSERT INTO student_discounts (student_id, session_id, discount_type, discount_value, reason, status, effective_date)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    student_id, session_id, discount_type, Number(discount_value),
    reason || null, status || 'Active', effective_date
  );
  audit('create', 'discounts', result.lastInsertRowid, null, data);
  return { success: true, id: result.lastInsertRowid };
}

function updateDiscount(data) {
  requireAuth();
  getDb().prepare(`
    UPDATE student_discounts SET discount_type = ?, discount_value = ?, reason = ?,
      status = ?, effective_date = ?, updated_at = datetime('now') WHERE id = ?
  `).run(
    data.discount_type, Number(data.discount_value), data.reason || null,
    data.status, data.effective_date, data.id
  );
  audit('update', 'discounts', data.id, null, data);
  return { success: true };
}

function deactivateDiscount(id) {
  requireAuth();
  getDb().prepare(`UPDATE student_discounts SET status = 'Inactive', updated_at = datetime('now') WHERE id = ?`).run(id);
  audit('deactivate', 'discounts', id, null, null);
  return { success: true };
}

function getActiveDiscount(studentId, sessionId) {
  return getDb().prepare(`
    SELECT * FROM student_discounts
    WHERE student_id = ? AND session_id = ? AND status = 'Active'
    ORDER BY effective_date DESC, id DESC LIMIT 1
  `).get(studentId, sessionId);
}

/* ---------- Fee Assignment ---------- */

function previewAssignment(data) {
  requireAuth();
  const { session_id, class_id, fee_structure_id } = data;
  if (!session_id || !class_id || !fee_structure_id) {
    throw new Error('Session, class and fee structure are required');
  }
  const structure = getStructure(fee_structure_id);
  if (!structure) throw new Error('Fee structure not found');
  const gross = monthlyFeeFromComponents(structure.components);

  const students = getDb().prepare(`
    SELECT st.id, st.student_code, st.student_name
    FROM student_enrollments e
    JOIN students st ON st.id = e.student_id
    WHERE e.session_id = ? AND e.class_id = ? AND e.status = 'Active' AND st.status = 'Active'
    ORDER BY st.student_name
  `).all(session_id, class_id);

  let totalDiscounts = 0;
  let totalNet = 0;
  const rows = students.map((st) => {
    const disc = getActiveDiscount(st.id, session_id);
    const discountAmount = disc
      ? computeDiscount(gross, disc.discount_type, disc.discount_value)
      : 0;
    const net = computeNetFee(gross, discountAmount);
    totalDiscounts += discountAmount;
    totalNet += net;
    return {
      ...st,
      gross_fee: gross,
      discount_amount: discountAmount,
      net_fee: net,
      discount_type: disc?.discount_type || null,
      discount_value: disc?.discount_value || null
    };
  });

  return {
    students_found: students.length,
    gross_fee_per_student: gross,
    total_gross: roundMoney(gross * students.length),
    total_discounts: roundMoney(totalDiscounts),
    total_net: roundMoney(totalNet),
    students: rows,
    structure
  };
}

function assignFees(data) {
  requireAuth();
  const { session_id, class_id, fee_structure_id, effective_date, notes } = data;
  if (!effective_date) throw new Error('Effective date is required');

  const preview = previewAssignment(data);
  if (preview.students_found === 0) throw new Error('No active students found in this class');

  const db = getDb();
  const user = require('./helpers').getCurrentUser();

  const tx = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO fee_assignments (session_id, class_id, fee_structure_id, effective_date, assigned_by, notes)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(session_id, class_id, fee_structure_id, effective_date, user?.id || null, notes || null);
    const assignmentId = result.lastInsertRowid;

    const insertItem = db.prepare(`
      INSERT INTO fee_assignment_items (fee_assignment_id, student_id, gross_fee, discount_amount, net_fee)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const st of preview.students) {
      insertItem.run(assignmentId, st.id, st.gross_fee, st.discount_amount, st.net_fee);
    }
    return assignmentId;
  });

  const id = tx();
  audit('assign', 'fee_assignments', id, null, {
    session_id, class_id, fee_structure_id, students: preview.students_found
  });
  return { success: true, id, preview };
}

function listAssignments(filters = {}) {
  requireAuth();
  let sql = `
    SELECT fa.*, s.session_name, c.class_name, fs.name AS structure_name,
      u.full_name AS assigned_by_name,
      (SELECT COUNT(*) FROM fee_assignment_items ai WHERE ai.fee_assignment_id = fa.id) AS student_count
    FROM fee_assignments fa
    JOIN academic_sessions s ON s.id = fa.session_id
    JOIN classes c ON c.id = fa.class_id
    JOIN fee_structures fs ON fs.id = fa.fee_structure_id
    LEFT JOIN users u ON u.id = fa.assigned_by
    WHERE 1=1
  `;
  const params = [];
  if (filters.session_id) { sql += ' AND fa.session_id = ?'; params.push(filters.session_id); }
  if (filters.class_id) { sql += ' AND fa.class_id = ?'; params.push(filters.class_id); }
  sql += ' ORDER BY fa.effective_date DESC, fa.id DESC';
  return getDb().prepare(sql).all(...params);
}

module.exports = {
  listStructures, getStructure, createStructure, updateStructure,
  addComponent, updateComponent, deleteComponent,
  listDiscounts, createDiscount, updateDiscount, deactivateDiscount, getActiveDiscount,
  previewAssignment, assignFees, listAssignments
};
