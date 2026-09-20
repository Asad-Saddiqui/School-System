const { getDb } = require('../database/db');
const { requireAuth } = require('./helpers');
const { roundMoney } = require('./calculations');

function getLedger(studentId) {
  requireAuth();
  const student = getDb().prepare('SELECT * FROM students WHERE id = ?').get(studentId);
  if (!student) throw new Error('Student not found');
  const entries = getDb().prepare(`
    SELECT * FROM student_ledger
    WHERE student_id = ?
    ORDER BY entry_date ASC, id ASC
  `).all(studentId);

  const summary = getDb().prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN total_payable ELSE 0 END), 0) AS total_payable,
      COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN paid_amount ELSE 0 END), 0) AS total_paid,
      COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN remaining_balance ELSE 0 END), 0) AS outstanding
    FROM fee_vouchers WHERE student_id = ?
  `).get(studentId);

  return {
    student,
    entries,
    summary: {
      total_payable: roundMoney(summary.total_payable),
      total_paid: roundMoney(summary.total_paid),
      outstanding: roundMoney(summary.outstanding)
    }
  };
}

module.exports = { get: getLedger };
