const { getDb } = require('../database/db');
const { requireAuth, requireRole, audit, getCurrentUser } = require('./helpers');
const {
  roundMoney, computeDiscount, computeNetFee, sumComponents, monthlyFeeFromComponents
} = require('./calculations');

function listStructures(filters = {}) {
  requireAuth();
  let sql = `
    SELECT fs.*, s.session_name, c.class_name, c.class_code,
      (SELECT COALESCE(SUM(fc.amount), 0) FROM fee_components fc
        WHERE fc.fee_structure_id = fs.id AND fc.status = 'Active') AS total_amount,
      (SELECT COALESCE(SUM(fc.amount), 0) FROM fee_components fc
        WHERE fc.fee_structure_id = fs.id AND fc.status = 'Active' AND fc.frequency = 'Monthly') AS monthly_amount,
      (SELECT COUNT(*) FROM fee_components fc
        WHERE fc.fee_structure_id = fs.id AND fc.status = 'Active') AS component_count,
      (SELECT COUNT(*) FROM fee_assignments fa
        WHERE fa.fee_structure_id = fs.id) AS assignment_count
    FROM fee_structures fs
    JOIN academic_sessions s ON s.id = fs.session_id
    JOIN classes c ON c.id = fs.class_id
    WHERE 1=1
  `;
  const params = [];
  if (filters.q) {
    const q = `%${String(filters.q).trim()}%`;
    sql += ` AND (
      fs.name LIKE ? OR c.class_name LIKE ? OR c.class_code LIKE ?
      OR EXISTS (
        SELECT 1 FROM fee_components fc2
        WHERE fc2.fee_structure_id = fs.id AND fc2.component_name LIKE ?
      )
    )`;
    params.push(q, q, q, q);
  }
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
  if (!data?.name?.trim() || !data?.effective_date) {
    throw new Error('Structure name and effective date are required');
  }
  const db = getDb();
  const old = db.prepare('SELECT * FROM fee_structures WHERE id = ?').get(data.id);
  if (!old) throw new Error('Fee structure not found');
  db.prepare(`
    UPDATE fee_structures SET name = ?, status = ?, effective_date = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(data.name.trim(), data.status || old.status, data.effective_date, data.id);
  audit('update', 'fee_structures', data.id, old, data);
  return { success: true };
}

function addComponent(data) {
  requireAuth();
  const { fee_structure_id, component_name, amount, frequency, effective_date, status } = data;
  if (!fee_structure_id || !component_name || amount == null || !frequency) {
    throw new Error('Component name, amount and frequency are required');
  }
  if (!Number.isFinite(Number(amount)) || Number(amount) < 0) {
    throw new Error('Amount must be zero or greater');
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
  if (!data?.id || !data?.component_name?.trim() || data?.amount == null || !data?.frequency) {
    throw new Error('Component name, amount and frequency are required');
  }
  if (!Number.isFinite(Number(data.amount)) || Number(data.amount) < 0) {
    throw new Error('Amount must be zero or greater');
  }
  getDb().prepare(`
    UPDATE fee_components SET component_name = ?, amount = ?, frequency = ?,
      effective_date = ?, status = ? WHERE id = ?
  `).run(
    data.component_name.trim(), Number(data.amount), data.frequency,
    data.effective_date || new Date().toISOString().slice(0, 10), data.status || 'Active', data.id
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
    SELECT d.*, st.student_code, st.student_name, st.father_name, st.status AS student_status,
      s.session_name, c.class_name, c.class_code, g.guardian_name
    FROM student_discounts d
    JOIN students st ON st.id = d.student_id
    JOIN academic_sessions s ON s.id = d.session_id
    LEFT JOIN student_enrollments e ON e.student_id = st.id AND e.session_id = d.session_id
    LEFT JOIN classes c ON c.id = e.class_id
    LEFT JOIN student_guardians sg ON sg.student_id = st.id
    LEFT JOIN guardians g ON g.id = sg.guardian_id
    WHERE 1=1
  `;
  const params = [];
  if (filters.q) {
    const q = `%${String(filters.q).trim()}%`;
    sql += ` AND (st.student_code LIKE ? OR st.student_name LIKE ? OR st.father_name LIKE ? OR d.reason LIKE ? OR c.class_name LIKE ? OR g.guardian_name LIKE ?)`;
    params.push(q, q, q, q, q, q);
  }
  if (filters.session_id) { sql += ' AND d.session_id = ?'; params.push(filters.session_id); }
  if (filters.class_id) { sql += ' AND e.class_id = ?'; params.push(filters.class_id); }
  if (filters.student_id) { sql += ' AND d.student_id = ?'; params.push(filters.student_id); }
  if (filters.status) { sql += ' AND d.status = ?'; params.push(filters.status); }
  sql += ' ORDER BY d.effective_date DESC, d.id DESC';
  return getDb().prepare(sql).all(...params);
}

function validateDiscountValue(discountType, discountValue) {
  const num = Number(discountValue);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error('Discount value must be zero or greater');
  }
  if (discountType === 'Percentage' && num > 100) {
    throw new Error('Percentage discount cannot exceed 100');
  }
  return num;
}

function createDiscount(data) {
  requireAuth();
  const { student_id, session_id, discount_type, discount_value, reason, effective_date, status } = data;
  if (!student_id || !session_id || !discount_type || discount_value == null || !effective_date) {
    throw new Error('Student, session, discount type, value and effective date are required');
  }
  const numValue = validateDiscountValue(discount_type, discount_value);
  const result = getDb().prepare(`
    INSERT INTO student_discounts (student_id, session_id, discount_type, discount_value, reason, status, effective_date)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    student_id, session_id, discount_type, numValue,
    reason || null, status || 'Active', effective_date
  );
  audit('create', 'discounts', result.lastInsertRowid, null, data);
  return { success: true, id: result.lastInsertRowid };
}

function updateDiscount(data) {
  requireAuth();
  if (!data?.id || !data?.discount_type || data?.discount_value == null || !data?.effective_date) {
    throw new Error('Discount type, value and effective date are required');
  }
  const numValue = validateDiscountValue(data.discount_type, data.discount_value);
  getDb().prepare(`
    UPDATE student_discounts SET discount_type = ?, discount_value = ?, reason = ?,
      status = ?, effective_date = ?, updated_at = datetime('now') WHERE id = ?
  `).run(
    data.discount_type, numValue, data.reason || null,
    data.status || 'Active', data.effective_date, data.id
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
  requireRole('Administrator', 'Accountant');
  const { session_id, class_id, fee_structure_id } = data;
  if (!session_id || !class_id || !fee_structure_id) {
    throw new Error('Session, class and fee structure are required');
  }
  const structure = getStructure(fee_structure_id);
  if (!structure) throw new Error('Fee structure not found');
  if (structure.status !== 'Active') {
    throw new Error('Selected fee structure is inactive');
  }
  if (Number(structure.session_id) !== Number(session_id) || Number(structure.class_id) !== Number(class_id)) {
    throw new Error('Selected fee structure does not belong to the chosen session and class');
  }

  const activeComponents = (structure.components || []).filter((c) => c.status !== 'Inactive');
  const monthlyComponents = activeComponents.filter((c) => c.frequency === 'Monthly');
  const nonMonthlyComponents = activeComponents.filter((c) => c.frequency !== 'Monthly');
  const gross = monthlyFeeFromComponents(structure.components);
  const db = getDb();

  const students = db.prepare(`
    SELECT st.id, st.student_code, st.student_name, st.father_name,
      g.guardian_name,
      (
        SELECT ai.net_fee FROM fee_assignment_items ai
        JOIN fee_assignments fa ON fa.id = ai.fee_assignment_id
        WHERE ai.student_id = st.id AND fa.class_id = ?
        ORDER BY fa.effective_date DESC, fa.id DESC LIMIT 1
      ) AS previous_net_fee,
      (
        SELECT fa.effective_date FROM fee_assignment_items ai
        JOIN fee_assignments fa ON fa.id = ai.fee_assignment_id
        WHERE ai.student_id = st.id AND fa.class_id = ?
        ORDER BY fa.effective_date DESC, fa.id DESC LIMIT 1
      ) AS previous_effective_date,
      (
        SELECT pfs.name FROM fee_assignment_items ai
        JOIN fee_assignments fa ON fa.id = ai.fee_assignment_id
        JOIN fee_structures pfs ON pfs.id = fa.fee_structure_id
        WHERE ai.student_id = st.id AND fa.class_id = ?
        ORDER BY fa.effective_date DESC, fa.id DESC LIMIT 1
      ) AS previous_structure_name
    FROM student_enrollments e
    JOIN students st ON st.id = e.student_id
    LEFT JOIN student_guardians sg ON sg.student_id = st.id
    LEFT JOIN guardians g ON g.id = sg.guardian_id
    WHERE e.session_id = ? AND e.class_id = ? AND e.status = 'Active' AND st.status = 'Active'
    ORDER BY st.student_name
  `).all(class_id, class_id, class_id, session_id, class_id);

  let totalDiscounts = 0;
  let totalNet = 0;
  let newStudentsCount = 0;
  const rows = students.map((st) => {
    const disc = getActiveDiscount(st.id, session_id);
    const discountAmount = disc
      ? computeDiscount(gross, disc.discount_type, disc.discount_value)
      : 0;
    const net = computeNetFee(gross, discountAmount);
    totalDiscounts += discountAmount;
    totalNet += net;
    const hasPrior = st.previous_net_fee != null;
    if (!hasPrior) newStudentsCount += 1;
    return {
      ...st,
      gross_fee: gross,
      discount_amount: discountAmount,
      net_fee: net,
      discount_type: disc?.discount_type || null,
      discount_value: disc?.discount_value || null,
      discount_reason: disc?.reason || null,
      already_assigned: hasPrior,
      previous_net_fee: hasPrior ? roundMoney(st.previous_net_fee) : null
    };
  });

  return {
    students_found: students.length,
    assigned_count: students.length - newStudentsCount,
    unassigned_count: newStudentsCount,
    gross_fee_per_student: gross,
    total_gross: roundMoney(gross * students.length),
    total_discounts: roundMoney(totalDiscounts),
    total_net: roundMoney(totalNet),
    monthly_components: monthlyComponents,
    non_monthly_components: nonMonthlyComponents,
    students: rows,
    structure
  };
}

function assignFees(data) {
  requireRole('Administrator', 'Accountant');
  const { session_id, class_id, fee_structure_id, effective_date, notes, student_ids } = data;
  if (!effective_date) throw new Error('Effective date is required');

  const preview = previewAssignment(data);
  if (preview.students_found === 0) throw new Error('No active students found in this class');

  let targetStudents = preview.students;
  if (Array.isArray(student_ids)) {
    const idSet = new Set(student_ids.map((id) => Number(id)));
    targetStudents = preview.students.filter((st) => idSet.has(Number(st.id)));
    if (targetStudents.length === 0) {
      throw new Error('Select at least one active student to assign fees');
    }
  }

  const totalGross = roundMoney(targetStudents.reduce((s, r) => s + r.gross_fee, 0));
  const totalDiscounts = roundMoney(targetStudents.reduce((s, r) => s + r.discount_amount, 0));
  const totalNet = roundMoney(targetStudents.reduce((s, r) => s + r.net_fee, 0));

  const db = getDb();
  const user = getCurrentUser();
  const cleanNotes = notes && String(notes).trim() ? String(notes).trim() : null;

  const tx = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO fee_assignments (session_id, class_id, fee_structure_id, effective_date, assigned_by, notes)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(session_id, class_id, fee_structure_id, effective_date, user?.id || null, cleanNotes);
    const assignmentId = result.lastInsertRowid;

    const insertItem = db.prepare(`
      INSERT INTO fee_assignment_items (fee_assignment_id, student_id, gross_fee, discount_amount, net_fee)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const st of targetStudents) {
      insertItem.run(assignmentId, st.id, st.gross_fee, st.discount_amount, st.net_fee);
    }
    return assignmentId;
  });

  const id = tx();
  const effectivePreview = {
    ...preview,
    students_found: targetStudents.length,
    total_gross: totalGross,
    total_discounts: totalDiscounts,
    total_net: totalNet,
    students: targetStudents
  };
  audit('assign', 'fee_assignments', id, null, {
    session_id, class_id, fee_structure_id, students: targetStudents.length, total_net: totalNet
  });
  return { success: true, id, preview: effectivePreview };
}

function listAssignments(filters = {}) {
  requireAuth();
  let sql = `
    SELECT fa.*, s.session_name, c.class_name, c.class_code, fs.name AS structure_name,
      u.full_name AS assigned_by_name,
      (SELECT COUNT(*) FROM fee_assignment_items ai WHERE ai.fee_assignment_id = fa.id) AS student_count,
      (SELECT COALESCE(SUM(ai.gross_fee), 0) FROM fee_assignment_items ai WHERE ai.fee_assignment_id = fa.id) AS total_gross,
      (SELECT COALESCE(SUM(ai.discount_amount), 0) FROM fee_assignment_items ai WHERE ai.fee_assignment_id = fa.id) AS total_discounts,
      (SELECT COALESCE(SUM(ai.net_fee), 0) FROM fee_assignment_items ai WHERE ai.fee_assignment_id = fa.id) AS total_net,
      (SELECT COUNT(*) FROM fee_vouchers v WHERE v.fee_assignment_id = fa.id) AS voucher_count
    FROM fee_assignments fa
    JOIN academic_sessions s ON s.id = fa.session_id
    JOIN classes c ON c.id = fa.class_id
    JOIN fee_structures fs ON fs.id = fa.fee_structure_id
    LEFT JOIN users u ON u.id = fa.assigned_by
    WHERE 1=1
  `;
  const params = [];
  if (filters.q) {
    const q = `%${String(filters.q).trim()}%`;
    sql += ` AND (fs.name LIKE ? OR c.class_name LIKE ? OR c.class_code LIKE ? OR fa.notes LIKE ? OR u.full_name LIKE ?)`;
    params.push(q, q, q, q, q);
  }
  if (filters.session_id) { sql += ' AND fa.session_id = ?'; params.push(filters.session_id); }
  if (filters.class_id) { sql += ' AND fa.class_id = ?'; params.push(filters.class_id); }
  sql += ' ORDER BY fa.effective_date DESC, fa.id DESC';
  return getDb().prepare(sql).all(...params).map((r) => ({
    ...r,
    total_gross: roundMoney(r.total_gross),
    total_discounts: roundMoney(r.total_discounts),
    total_net: roundMoney(r.total_net)
  }));
}

function getAssignment(id) {
  requireAuth();
  const assignmentId = Number(id);
  if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
    throw new Error('A valid fee assignment is required');
  }
  const db = getDb();
  const assignment = db.prepare(`
    SELECT fa.*, s.session_name, c.class_name, c.class_code, fs.name AS structure_name,
      u.full_name AS assigned_by_name,
      (SELECT COUNT(*) FROM fee_vouchers v WHERE v.fee_assignment_id = fa.id) AS voucher_count
    FROM fee_assignments fa
    JOIN academic_sessions s ON s.id = fa.session_id
    JOIN classes c ON c.id = fa.class_id
    JOIN fee_structures fs ON fs.id = fa.fee_structure_id
    LEFT JOIN users u ON u.id = fa.assigned_by
    WHERE fa.id = ?
  `).get(assignmentId);
  if (!assignment) throw new Error('Fee assignment not found');

  const items = db.prepare(`
    SELECT ai.*, st.student_code, st.student_name, st.father_name, st.status AS student_status,
      g.guardian_name
    FROM fee_assignment_items ai
    JOIN students st ON st.id = ai.student_id
    LEFT JOIN student_guardians sg ON sg.student_id = st.id
    LEFT JOIN guardians g ON g.id = sg.guardian_id
    WHERE ai.fee_assignment_id = ?
    ORDER BY st.student_name ASC
  `).all(assignmentId).map((r) => ({
    ...r,
    gross_fee: roundMoney(r.gross_fee),
    discount_amount: roundMoney(r.discount_amount),
    net_fee: roundMoney(r.net_fee)
  }));

  const structure = getStructure(assignment.fee_structure_id);
  const totals = {
    student_count: items.length,
    total_gross: roundMoney(items.reduce((s, r) => s + r.gross_fee, 0)),
    total_discounts: roundMoney(items.reduce((s, r) => s + r.discount_amount, 0)),
    total_net: roundMoney(items.reduce((s, r) => s + r.net_fee, 0))
  };

  return {
    assignment,
    items,
    components: structure?.components || [],
    totals
  };
}

function deleteAssignment(id) {
  requireRole('Administrator', 'Accountant');
  const assignmentId = Number(id);
  if (!Number.isInteger(assignmentId) || assignmentId <= 0) {
    throw new Error('A valid fee assignment is required');
  }
  const db = getDb();
  const old = db.prepare('SELECT * FROM fee_assignments WHERE id = ?').get(assignmentId);
  if (!old) throw new Error('Fee assignment not found');

  const itemsCount = db.prepare('SELECT COUNT(*) AS c FROM fee_assignment_items WHERE fee_assignment_id = ?').get(assignmentId).c;
  const voucherCount = db.prepare('SELECT COUNT(*) AS c FROM fee_vouchers WHERE fee_assignment_id = ?').get(assignmentId).c;

  const tx = db.transaction(() => {
    db.prepare(`
      UPDATE fee_vouchers SET fee_assignment_id = NULL, updated_at = datetime('now')
      WHERE fee_assignment_id = ?
    `).run(assignmentId);
    db.prepare('DELETE FROM fee_assignment_items WHERE fee_assignment_id = ?').run(assignmentId);
    db.prepare('DELETE FROM fee_assignments WHERE id = ?').run(assignmentId);
  });

  tx();
  audit('delete', 'fee_assignments', assignmentId, old, {
    items_removed: itemsCount,
    detached_vouchers: voucherCount
  });
  return { success: true, removed_items: itemsCount, detached_vouchers: voucherCount };
}

module.exports = {
  listStructures, getStructure, createStructure, updateStructure,
  addComponent, updateComponent, deleteComponent,
  listDiscounts, createDiscount, updateDiscount, deactivateDiscount, getActiveDiscount,
  previewAssignment, assignFees, listAssignments, getAssignment, deleteAssignment
};
