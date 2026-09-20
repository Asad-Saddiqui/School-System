const { getDb } = require('../database/db');
const { requireAuth, audit, getSetting, getCurrentUser } = require('./helpers');
const { roundMoney, computeOutstanding, determineVoucherStatus } = require('./calculations');

function collect(data) {
  requireAuth();
  const {
    voucher_id, amount, payment_method, payment_date, reference_number, remarks
  } = data;

  if (!voucher_id || !amount || !payment_method || !payment_date) {
    throw new Error('Voucher, amount, payment method and date are required');
  }

  const payAmount = roundMoney(amount);
  if (payAmount <= 0) throw new Error('Payment amount must be greater than zero');

  const allowed = ['Cash', 'Bank', 'Online Transfer', 'Cheque', 'Other'];
  if (!allowed.includes(payment_method)) throw new Error('Invalid payment method');

  const db = getDb();
  const user = getCurrentUser();

  const tx = db.transaction(() => {
    const voucher = db.prepare('SELECT * FROM fee_vouchers WHERE id = ?').get(voucher_id);
    if (!voucher) throw new Error('Voucher not found');
    if (voucher.status === 'Cancelled') throw new Error('Cannot collect payment on a cancelled voucher');

    const currentPaid = db.prepare(`
      SELECT COALESCE(SUM(amount), 0) AS total FROM payments WHERE voucher_id = ?
    `).get(voucher_id).total;
    const remaining = computeOutstanding(voucher.total_payable, currentPaid);

    const allowOver = getSetting('allow_overpayment', 'false') === 'true';
    if (!allowOver && payAmount > remaining + 0.001) {
      throw new Error(`Payment amount exceeds outstanding balance of ${remaining}`);
    }

    const result = db.prepare(`
      INSERT INTO payments (voucher_id, student_id, amount, payment_method, payment_date, reference_number, collected_by, remarks)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      voucher_id, voucher.student_id, payAmount, payment_method, payment_date,
      reference_number || null, user?.id || null, remarks || null
    );
    const paymentId = result.lastInsertRowid;

    const newPaid = roundMoney(currentPaid + payAmount);
    const newRemaining = computeOutstanding(voucher.total_payable, newPaid);
    const status = determineVoucherStatus({
      totalPayable: voucher.total_payable,
      paidAmount: newPaid,
      dueDate: voucher.due_date
    });

    db.prepare(`
      UPDATE fee_vouchers
      SET paid_amount = ?, remaining_balance = ?, status = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(newPaid, newRemaining, status, voucher_id);

    const lastBal = db.prepare(`
      SELECT balance FROM student_ledger WHERE student_id = ? ORDER BY id DESC LIMIT 1
    `).get(voucher.student_id);
    const prevBal = lastBal ? lastBal.balance : 0;
    const newBal = roundMoney(prevBal - payAmount);

    db.prepare(`
      INSERT INTO student_ledger (student_id, entry_date, description, debit, credit, balance, reference_type, reference_id)
      VALUES (?, ?, ?, 0, ?, ?, 'payment', ?)
    `).run(
      voucher.student_id, payment_date,
      `Payment ${payment_method} — ${voucher.voucher_number}`,
      payAmount, newBal, paymentId
    );

    return { paymentId, newPaid, newRemaining, status };
  });

  const result = tx();
  audit('collect', 'payments', result.paymentId, null, data);
  return { success: true, ...result };
}

function list(filters = {}) {
  requireAuth();
  let sql = `
    SELECT p.*, st.student_code, st.student_name, v.voucher_number,
      u.full_name AS collected_by_name
    FROM payments p
    JOIN students st ON st.id = p.student_id
    JOIN fee_vouchers v ON v.id = p.voucher_id
    LEFT JOIN users u ON u.id = p.collected_by
    WHERE 1=1
  `;
  const params = [];
  if (filters.from_date) { sql += ' AND p.payment_date >= ?'; params.push(filters.from_date); }
  if (filters.to_date) { sql += ' AND p.payment_date <= ?'; params.push(filters.to_date); }
  if (filters.payment_method) { sql += ' AND p.payment_method = ?'; params.push(filters.payment_method); }
  if (filters.student_id) { sql += ' AND p.student_id = ?'; params.push(filters.student_id); }
  sql += ' ORDER BY p.payment_date DESC, p.id DESC';
  return getDb().prepare(sql).all(...params);
}

function byVoucher(voucherId) {
  requireAuth();
  return getDb().prepare(`
    SELECT p.*, u.full_name AS collected_by_name
    FROM payments p
    LEFT JOIN users u ON u.id = p.collected_by
    WHERE p.voucher_id = ?
    ORDER BY p.payment_date, p.id
  `).all(voucherId);
}

module.exports = { collect, list, byVoucher };
