const { getDb } = require('../database/db');
const { requireAuth, requireRole, audit, getSetting, getSettingsMap } = require('./helpers');
const {
  roundMoney, computeTotalPayable, computeOutstanding,
  determineVoucherStatus
} = require('./calculations');
const { getStructure } = require('./fees');

function generateVoucherNumber(year) {
  const prefix = getSetting('voucher_prefix', 'FV-');
  const db = getDb();
  const pattern = `${prefix}${year}-%`;
  const last = db.prepare(`
    SELECT voucher_number FROM fee_vouchers
    WHERE voucher_number LIKE ?
    ORDER BY id DESC LIMIT 1
  `).get(pattern);
  let num = 1;
  if (last) {
    const m = last.voucher_number.match(/(\d+)$/);
    if (m) num = parseInt(m[1], 10) + 1;
  }
  return `${prefix}${year}-${String(num).padStart(6, '0')}`;
}

function getLatestAssignmentItem(studentId, classId) {
  return getDb().prepare(`
    SELECT ai.*, fa.fee_structure_id, fa.effective_date, fa.id AS assignment_id
    FROM fee_assignment_items ai
    JOIN fee_assignments fa ON fa.id = ai.fee_assignment_id
    WHERE ai.student_id = ? AND fa.class_id = ?
    ORDER BY fa.effective_date DESC, fa.id DESC
    LIMIT 1
  `).get(studentId, classId);
}

function getPreviousOutstanding(studentId, sessionId, beforeMonth, beforeYear) {
  const carry = getSetting('carry_forward_balance', 'true') === 'true';
  if (!carry) return 0;

  const row = getDb().prepare(`
    SELECT COALESCE(SUM(remaining_balance), 0) AS bal
    FROM fee_vouchers
    WHERE student_id = ? AND session_id = ? AND status != 'Cancelled'
      AND (fee_year < ? OR (fee_year = ? AND fee_month < ?))
  `).get(studentId, sessionId, beforeYear, beforeYear, beforeMonth);
  return roundMoney(row?.bal || 0);
}

function previewGenerate(data) {
  requireAuth();
  const { session_id, class_id, month, year, due_date } = data;
  if (!session_id || !class_id || !month || !year || !due_date) {
    throw new Error('Session, class, month, year and due date are required');
  }

  const db = getDb();
  // Refresh overdue status for existing vouchers before building monthly overview
  db.prepare(`
    UPDATE fee_vouchers SET status = 'Overdue'
    WHERE status IN ('Unpaid', 'Partially Paid')
      AND remaining_balance > 0
      AND date(due_date) < date('now')
  `).run();

  const students = db.prepare(`
    SELECT st.id, st.student_code, st.student_name, st.father_name, st.phone, e.id AS enrollment_id,
      g.guardian_name
    FROM student_enrollments e
    JOIN students st ON st.id = e.student_id
    LEFT JOIN student_guardians sg ON sg.student_id = st.id
    LEFT JOIN guardians g ON g.id = sg.guardian_id
    WHERE e.session_id = ? AND e.class_id = ? AND e.status = 'Active' AND st.status = 'Active'
    ORDER BY st.student_name
  `).all(session_id, class_id);

  let already = 0;
  let newCount = 0;
  let missingAssignment = 0;
  let cancelledCount = 0;
  let totalAmount = 0;
  let totalDiscount = 0;
  let totalOutstanding = 0;
  let generatedTotal = 0;
  let generatedPaid = 0;
  let generatedOutstanding = 0;
  const previewRows = [];
  const allStudents = [];
  const seenStudentIds = new Set();

  const recordExistingVoucher = (stBase, v) => {
    if (v.status === 'Cancelled') {
      cancelledCount++;
      allStudents.push({ ...stBase, challan_state: 'cancelled', voucher: v });
      return;
    }
    already++;
    generatedTotal += Number(v.total_payable || 0);
    generatedPaid += Number(v.paid_amount || 0);
    generatedOutstanding += Number(v.remaining_balance || 0);
    allStudents.push({ ...stBase, challan_state: 'generated', voucher: v });
  };

  for (const st of students) {
    seenStudentIds.add(Number(st.id));
    const existing = db.prepare(`
      SELECT v.*, c.class_name, s.session_name
      FROM fee_vouchers v
      JOIN classes c ON c.id = v.class_id
      JOIN academic_sessions s ON s.id = v.session_id
      WHERE v.student_id = ? AND v.fee_month = ? AND v.fee_year = ? AND v.session_id = ?
      ORDER BY v.id DESC LIMIT 1
    `).get(st.id, month, year, session_id);

    if (existing) {
      recordExistingVoucher(st, existing);
      continue;
    }

    const assignment = getLatestAssignmentItem(st.id, class_id);
    if (!assignment) {
      missingAssignment++;
      allStudents.push({ ...st, challan_state: 'no_assignment' });
      continue;
    }

    const previous = getPreviousOutstanding(st.id, session_id, month, year);
    const currentFee = roundMoney(assignment.net_fee);
    const discount = roundMoney(assignment.discount_amount);
    const totalPayable = computeTotalPayable({
      currentFee, previousBalance: previous
    });

    newCount++;
    totalAmount += currentFee;
    totalDiscount += discount;
    totalOutstanding += totalPayable;

    const readyRow = {
      ...st,
      gross_fee: roundMoney(assignment.gross_fee),
      discount,
      current_fee: currentFee,
      previous_balance: previous,
      total_payable: totalPayable,
      effective_date: assignment.effective_date
    };
    previewRows.push(readyRow);
    allStudents.push({ ...readyRow, challan_state: 'ready' });
  }

  // Also include historical vouchers in this class/month whose enrollment later changed (e.g. Promoted)
  const extraVouchers = db.prepare(`
    SELECT v.*, st.student_code, st.student_name, st.father_name, st.phone, c.class_name, s.session_name
    FROM fee_vouchers v
    JOIN students st ON st.id = v.student_id
    JOIN classes c ON c.id = v.class_id
    JOIN academic_sessions s ON s.id = v.session_id
    WHERE v.session_id = ? AND v.class_id = ? AND v.fee_month = ? AND v.fee_year = ?
    ORDER BY st.student_name
  `).all(session_id, class_id, month, year);

  for (const v of extraVouchers) {
    if (seenStudentIds.has(Number(v.student_id))) continue;
    seenStudentIds.add(Number(v.student_id));
    recordExistingVoucher({
      id: v.student_id,
      student_code: v.student_code,
      student_name: v.student_name,
      father_name: v.father_name,
      phone: v.phone
    }, v);
  }

  return {
    total_students: allStudents.length,
    already_generated: already,
    new_vouchers: newCount,
    missing_assignment: missingAssignment,
    cancelled_count: cancelledCount,
    total_amount: roundMoney(totalAmount),
    total_discount: roundMoney(totalDiscount),
    total_outstanding: roundMoney(totalOutstanding),
    generated_total: roundMoney(generatedTotal),
    generated_paid: roundMoney(generatedPaid),
    generated_outstanding: roundMoney(generatedOutstanding),
    rows: previewRows,
    all_students: allStudents
  };
}

function generate(data) {
  requireAuth();
  const { session_id, class_id, month, year, due_date, student_ids } = data;
  const preview = previewGenerate(data);
  const targetRows = Array.isArray(student_ids)
    ? preview.rows.filter((r) => new Set(student_ids.map(Number)).has(Number(r.id)))
    : preview.rows;

  if (targetRows.length === 0) {
    if (preview.missing_assignment > 0 && preview.new_vouchers === 0 && preview.already_generated === 0) {
      throw new Error('Selected students do not have a fee assignment yet. Assign fees in Fee Assignment first.');
    }
    throw new Error('No new vouchers to generate. Selected students already have vouchers or no fee assignment exists.');
  }

  const db = getDb();
  const tx = db.transaction(() => {
    const created = [];
    for (const row of targetRows) {
      const assignment = getLatestAssignmentItem(row.id, class_id);
      const voucherNumber = generateVoucherNumber(year);
      const totalPayable = row.total_payable;
      const status = determineVoucherStatus({
        totalPayable, paidAmount: 0, dueDate: due_date
      });

      const result = db.prepare(`
        INSERT INTO fee_vouchers (
          voucher_number, student_id, enrollment_id, session_id, class_id,
          fee_month, fee_year, due_date, previous_balance, current_fee, discount,
          late_fee, other_charges, total_payable, paid_amount, remaining_balance,
          status, fee_assignment_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 0, ?, ?, ?)
      `).run(
        voucherNumber, row.id, row.enrollment_id, session_id, class_id,
        month, year, due_date, row.previous_balance, row.current_fee, row.discount,
        totalPayable, totalPayable, status, assignment?.assignment_id || null
      );

      const voucherId = result.lastInsertRowid;

      if (assignment) {
        const structure = getStructure(assignment.fee_structure_id);
        if (structure?.components) {
          const insertItem = db.prepare(`
            INSERT INTO fee_voucher_items (voucher_id, component_name, amount, frequency)
            VALUES (?, ?, ?, ?)
          `);
          for (const c of structure.components.filter((x) => x.status === 'Active' && x.frequency === 'Monthly')) {
            insertItem.run(voucherId, c.component_name, c.amount, c.frequency);
          }
        }
      }

      const lastBal = db.prepare(`
        SELECT balance FROM student_ledger WHERE student_id = ? ORDER BY id DESC LIMIT 1
      `).get(row.id);
      const prevBal = lastBal ? lastBal.balance : 0;
      const balAfter = roundMoney(prevBal + row.current_fee);

      db.prepare(`
        INSERT INTO student_ledger (student_id, entry_date, description, debit, credit, balance, reference_type, reference_id)
        VALUES (?, date('now'), ?, ?, 0, ?, 'voucher', ?)
      `).run(
        row.id,
        `Monthly fee ${String(month).padStart(2, '0')}/${year} — ${voucherNumber}`,
        row.current_fee,
        balAfter,
        voucherId
      );

      created.push(voucherId);
    }
    return created;
  });

  const ids = tx();
  audit('generate', 'vouchers', ids[0], null, {
    session_id, class_id, month, year, count: ids.length
  });
  return { success: true, count: ids.length, ids };
}

function refreshVoucherStatus(voucherId) {
  const db = getDb();
  const v = db.prepare('SELECT * FROM fee_vouchers WHERE id = ?').get(voucherId);
  if (!v || v.status === 'Cancelled') return;
  const paid = db.prepare(`
    SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE voucher_id = ?
  `).get(voucherId).total;
  const remaining = computeOutstanding(v.total_payable, paid);
  const status = determineVoucherStatus({
    totalPayable: v.total_payable,
    paidAmount: paid,
    dueDate: v.due_date,
    status: v.status
  });
  db.prepare(`
    UPDATE fee_vouchers SET paid_amount = ?, remaining_balance = ?, status = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(roundMoney(paid), remaining, status, voucherId);
}

function list(filters = {}) {
  requireAuth();
  // Refresh overdue statuses lightly
  getDb().prepare(`
    UPDATE fee_vouchers SET status = 'Overdue'
    WHERE status IN ('Unpaid', 'Partially Paid')
      AND remaining_balance > 0
      AND date(due_date) < date('now')
  `).run();

  let sql = `
    SELECT v.*, st.student_code, st.student_name, st.father_name, st.phone,
      s.session_name, c.class_name
    FROM fee_vouchers v
    JOIN students st ON st.id = v.student_id
    JOIN academic_sessions s ON s.id = v.session_id
    JOIN classes c ON c.id = v.class_id
    WHERE 1=1
  `;
  const params = [];
  if (filters.session_id) { sql += ' AND v.session_id = ?'; params.push(filters.session_id); }
  if (filters.class_id) { sql += ' AND v.class_id = ?'; params.push(filters.class_id); }
  if (filters.status) { sql += ' AND v.status = ?'; params.push(filters.status); }
  if (filters.month) { sql += ' AND v.fee_month = ?'; params.push(filters.month); }
  if (filters.year) { sql += ' AND v.fee_year = ?'; params.push(filters.year); }
  if (filters.student_id) { sql += ' AND v.student_id = ?'; params.push(filters.student_id); }
  sql += ' ORDER BY v.fee_year DESC, v.fee_month DESC, v.id DESC';
  return getDb().prepare(sql).all(...params);
}

function search(filters = {}) {
  requireAuth();
  let sql = `
    SELECT v.*, st.student_code, st.student_name, st.father_name, st.phone,
      s.session_name, c.class_name
    FROM fee_vouchers v
    JOIN students st ON st.id = v.student_id
    JOIN academic_sessions s ON s.id = v.session_id
    JOIN classes c ON c.id = v.class_id
    WHERE v.status != 'Cancelled'
  `;
  const params = [];
  if (filters.q) {
    const q = `%${filters.q}%`;
    sql += ` AND (v.voucher_number LIKE ? OR st.student_code LIKE ? OR st.student_name LIKE ? OR st.phone LIKE ?)`;
    params.push(q, q, q, q);
  }
  if (filters.voucher_number) {
    sql += ' AND v.voucher_number LIKE ?';
    params.push(`%${filters.voucher_number}%`);
  }
  if (filters.student_code) {
    sql += ' AND st.student_code LIKE ?';
    params.push(`%${filters.student_code}%`);
  }
  if (filters.student_name) {
    sql += ' AND st.student_name LIKE ?';
    params.push(`%${filters.student_name}%`);
  }
  if (filters.phone) {
    sql += ' AND st.phone LIKE ?';
    params.push(`%${filters.phone}%`);
  }
  sql += ' ORDER BY v.id DESC LIMIT 100';
  return getDb().prepare(sql).all(...params);
}

function get(id) {
  requireAuth();
  const v = getDb().prepare(`
    SELECT v.*, st.student_code, st.student_name, st.father_name, st.phone,
      s.session_name, c.class_name
    FROM fee_vouchers v
    JOIN students st ON st.id = v.student_id
    JOIN academic_sessions s ON s.id = v.session_id
    JOIN classes c ON c.id = v.class_id
    WHERE v.id = ?
  `).get(id);
  if (!v) return null;
  const items = getDb().prepare('SELECT * FROM fee_voucher_items WHERE voucher_id = ?').all(id);
  const payments = getDb().prepare(`
    SELECT p.*, u.full_name AS collected_by_name
    FROM payments p
    LEFT JOIN users u ON u.id = p.collected_by
    WHERE p.voucher_id = ?
    ORDER BY p.payment_date, p.id
  `).all(id);
  return { ...v, items, payments };
}

function cancel(id) {
  requireAuth();
  const db = getDb();
  const v = db.prepare('SELECT * FROM fee_vouchers WHERE id = ?').get(id);
  if (!v) throw new Error('Voucher not found');
  if (v.paid_amount > 0) throw new Error('Cannot cancel a voucher with payments. Reverse payments first.');
  db.prepare(`
    UPDATE fee_vouchers SET status = 'Cancelled', remaining_balance = 0, updated_at = datetime('now')
    WHERE id = ?
  `).run(id);
  audit('cancel', 'vouchers', id, v, null);
  return { success: true };
}

function monthLabel(month, year) {
  const names = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const yy = String(year).slice(-2);
  return `${names[Number(month)] || month}-${yy}`;
}

function monthLabelLong(month, year) {
  const names = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[Number(month)] || month}-${year}`;
}

function formatDateShort(iso) {
  if (!iso) return '';
  const d = String(iso).slice(0, 10);
  const [y, m, day] = d.split('-');
  const names = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${day}-${names[Number(m)]}-${String(y).slice(-2)}`;
}

function formatDueBanner(iso) {
  if (!iso) return '';
  const d = String(iso).slice(0, 10);
  const [y, m, day] = d.split('-');
  const names = ['', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  return `${day}-${names[Number(m)]}-${y}`;
}

function amountInWords(n) {
  const num = Math.round(Number(n) || 0);
  if (num === 0) return 'ZERO';
  const ones = ['', 'ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX', 'SEVEN', 'EIGHT', 'NINE',
    'TEN', 'ELEVEN', 'TWELVE', 'THIRTEEN', 'FOURTEEN', 'FIFTEEN', 'SIXTEEN', 'SEVENTEEN', 'EIGHTEEN', 'NINETEEN'];
  const tens = ['', '', 'TWENTY', 'THIRTY', 'FORTY', 'FIFTY', 'SIXTY', 'SEVENTY', 'EIGHTY', 'NINETY'];
  function belowThousand(x) {
    if (x < 20) return ones[x];
    if (x < 100) return `${tens[Math.floor(x / 10)]}${x % 10 ? ` ${ones[x % 10]}` : ''}`.trim();
    return `${ones[Math.floor(x / 100)]} HUNDRED${x % 100 ? ` ${belowThousand(x % 100)}` : ''}`.trim();
  }
  let rem = num;
  const crore = Math.floor(rem / 10000000); rem %= 10000000;
  const lakh = Math.floor(rem / 100000); rem %= 100000;
  const thousand = Math.floor(rem / 1000); rem %= 1000;
  const parts = [];
  if (crore) parts.push(`${belowThousand(crore)} CRORE`);
  if (lakh) parts.push(`${belowThousand(lakh)} LAKH`);
  if (thousand) parts.push(`${belowThousand(thousand)} THOUSAND`);
  if (rem) parts.push(belowThousand(rem));
  return parts.join(' ');
}

function getChallan(voucherId) {
  requireAuth();
  const db = getDb();
  const v = get(voucherId);
  if (!v) throw new Error('Voucher not found');

  const arrearsRows = db.prepare(`
    SELECT fee_month, fee_year, paid_amount, remaining_balance, total_payable, current_fee, discount, status
    FROM fee_vouchers
    WHERE student_id = ? AND session_id = ? AND status != 'Cancelled' AND id != ?
      AND (fee_year < ? OR (fee_year = ? AND fee_month < ?))
      AND remaining_balance > 0.009
    ORDER BY fee_year ASC, fee_month ASC
  `).all(v.student_id, v.session_id, v.id, v.fee_year, v.fee_year, v.fee_month);

  const arrears = arrearsRows.map((r) => ({
    month_label: monthLabelLong(r.fee_month, r.fee_year),
    month_short: monthLabel(r.fee_month, r.fee_year),
    paid: roundMoney(r.paid_amount),
    arrear: roundMoney(r.remaining_balance),
    status: Number(r.paid_amount) > 0 ? 'PARTIAL' : 'UNPAID'
  }));

  const arrearsTotal = roundMoney(arrears.reduce((s, r) => s + r.arrear, 0));
  const arrearAmount = arrearsTotal > 0
    ? arrearsTotal
    : roundMoney(v.previous_balance || 0);

  const monthlyItems = (v.items || []).filter((i) => i.frequency === 'Monthly');
  const yearlyItems = (v.items || []).filter((i) =>
    ['Yearly', 'Half-Yearly', 'Quarterly', 'One-Time'].includes(i.frequency)
  );
  const monthlyFee = monthlyItems.length
    ? roundMoney(monthlyItems.reduce((s, i) => s + Number(i.amount || 0), 0))
    : roundMoney(Number(v.current_fee) + Number(v.discount));
  const annualFee = roundMoney(yearlyItems.reduce((s, i) => s + Number(i.amount || 0), 0));
  const discount = roundMoney(v.discount);

  // Current month net (what this voucher charges before prior arrears)
  const currentNet = roundMoney(Number(v.current_fee) || Math.max(0, monthlyFee - discount));
  // Amount still due on THIS voucher for current month only
  const currentRemaining = roundMoney(
    Math.max(0, currentNet - Number(v.paid_amount || 0))
  );
  // Challan total = current remaining + prior unpaid months
  const payable = roundMoney(currentRemaining + arrearAmount);
  const settings = getSettingsMap();
  const lateEnabled = settings.late_fee_enabled === 'true';
  const lateFee = lateEnabled ? roundMoney(Number(settings.late_fee_amount) || 0) : 0;
  const afterLate = roundMoney(payable + lateFee);

  const monNames = ['', 'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  // Big sequential challan no: starts from 100001 onwards (not tiny 9/10)
  const challanNo = String(100000 + Number(v.id));
  const challanRef = `${challanNo}-${monNames[v.fee_month] || 'M'}${String(v.fee_year).slice(-2)}`;
  const codePart = challanNo;

  const arrearsRange = arrears.length
    ? `${arrears[0].month_short.replace(/-.*/, '')} - ${arrears[arrears.length - 1].month_short}`
    : '';

  return {
    voucher_id: v.id,
    voucher_number: v.voucher_number,
    challan_ref: challanRef,
    challan_badge: codePart,
    student_code: v.student_code,
    student_name: v.student_name,
    father_name: v.father_name,
    class_name: v.class_name,
    session_name: v.session_name,
    fee_month: v.fee_month,
    fee_year: v.fee_year,
    month_label: monthLabelLong(v.fee_month, v.fee_year),
    due_date: v.due_date,
    due_banner: formatDueBanner(v.due_date),
    issue_date: formatDateShort(new Date().toISOString().slice(0, 10)),
    status: v.status,
    arrears,
    arrears_range: arrearsRange,
    particulars: {
      monthly_fee: monthlyFee,
      discount,
      annual_fee: annualFee,
      arrear: arrearAmount,
      late_fee: lateFee,
      payable,
      after_late: afterLate,
      items: v.items || []
    },
    total: payable,
    total_words: `RUPEES ${amountInWords(payable)} ONLY`,
    currency: settings.currency_symbol || 'Rs.',
    school: {
      name: settings.school_name || 'School Management System',
      short_code: settings.school_short_code || 'SLS-MZD',
      address: settings.school_address || 'Muzaffarabad (AJK)',
      reg_no: settings.school_reg_no || '',
      phone1: settings.school_phone || '',
      phone2: settings.school_phone_2 || '',
      bank_name: settings.bank_name || '',
      bank_branch: settings.bank_branch || '',
      account_title: settings.account_title || '',
      account_number: settings.account_number || ''
    },
    printed_at: new Date().toLocaleString()
  };
}

function addPending(data) {
  requireRole('Administrator', 'Accountant');
  const studentId = Number(data.student_id);
  const sessionId = Number(data.session_id);
  const month = Number(data.month);
  const year = Number(data.year);
  const amount = roundMoney(data.amount);
  if (!Number.isInteger(studentId) || !Number.isInteger(sessionId) ||
      !Number.isInteger(month) || month < 1 || month > 12 ||
      !Number.isInteger(year) || year < 1900 || year > 9999 ||
      !Number.isFinite(Number(data.amount)) || amount <= 0) {
    throw new Error('Select a student, session, valid month/year and an amount greater than zero');
  }
  const dueDate = String(data.due_date || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
      !Number.isFinite(Date.parse(dueDate)) || new Date(dueDate).toISOString().slice(0, 10) !== dueDate) {
    throw new Error('Enter a valid due date');
  }
  const db = getDb();
  const enrollment = db.prepare('SELECT * FROM student_enrollments WHERE student_id = ? AND session_id = ?').get(studentId, sessionId);
  if (!enrollment) throw new Error('Student is not enrolled in the selected session');
  if (db.prepare('SELECT id FROM fee_vouchers WHERE student_id = ? AND session_id = ? AND fee_month = ? AND fee_year = ?').get(studentId, sessionId, month, year)) {
    throw new Error('A voucher already exists for this student and month. Check its remaining balance in Monthly Vouchers.');
  }
  const id = db.transaction(() => {
    const number = generateVoucherNumber(year);
    const status = determineVoucherStatus({ totalPayable: amount, paidAmount: 0, dueDate });
    const result = db.prepare(`INSERT INTO fee_vouchers
      (voucher_number, student_id, enrollment_id, session_id, class_id, fee_month, fee_year,
       due_date, current_fee, total_payable, remaining_balance, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
      number, studentId, enrollment.id, sessionId, enrollment.class_id, month, year,
      dueDate, amount, amount, amount, status);
    const voucherId = result.lastInsertRowid;
    db.prepare('INSERT INTO fee_voucher_items (voucher_id, component_name, amount, frequency) VALUES (?, ?, ?, ?)')
      .run(voucherId, 'Previous / Pending Fee', amount, 'Monthly');
    const balance = db.prepare('SELECT balance FROM student_ledger WHERE student_id = ? ORDER BY id DESC LIMIT 1').get(studentId);
    db.prepare(`INSERT INTO student_ledger (student_id, entry_date, description, debit, credit, balance, reference_type, reference_id)
      VALUES (?, date('now'), ?, ?, 0, ?, 'voucher', ?)`).run(
      studentId, `Pending fee ${month}/${year} - ${number}`, amount,
      roundMoney(Number(balance?.balance || 0) + amount), voucherId);
    audit('create', 'vouchers', voucherId, null, { student_id: studentId, session_id: sessionId, month, year, amount, source: 'single_pending_fee' });
    return voucherId;
  })();
  return { success: true, id };
}

function getChallanBatch(filters = {}) {
  requireAuth();
  const rows = list({
    session_id: filters.session_id,
    class_id: filters.class_id,
    month: filters.month,
    year: filters.year,
    student_id: filters.student_id,
    status: filters.status
  }).filter((r) => r.status !== 'Cancelled');

  return rows.map((r) => getChallan(r.id));
}

module.exports = {
  previewGenerate, generate, list, search, get, cancel, refreshVoucherStatus,
  getChallan, getChallanBatch, addPending
};
