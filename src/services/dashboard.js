const { getDb } = require('../database/db');
const { requireAuth, getCurrentUser } = require('./helpers');
const { roundMoney } = require('./calculations');

function stats() {
  requireAuth();
  const db = getDb();

  const students = db.prepare(`
    SELECT
      COUNT(*) AS total,
      SUM(CASE WHEN status = 'Active' THEN 1 ELSE 0 END) AS active,
      SUM(CASE WHEN status = 'Inactive' THEN 1 ELSE 0 END) AS inactive
    FROM students
  `).get();

  const newAdmissions = db.prepare(`
    SELECT COUNT(*) AS c FROM students
    WHERE admission_date >= date('now', 'start of month')
  `).get().c;

  const byClass = db.prepare(`
    SELECT c.class_name, s.session_name, COUNT(e.id) AS count
    FROM classes c
    JOIN academic_sessions s ON s.id = c.session_id
    LEFT JOIN student_enrollments e ON e.class_id = c.id AND e.status = 'Active'
    WHERE s.status = 'Active'
    GROUP BY c.id
    ORDER BY c.class_name
  `).all();

  const bySession = db.prepare(`
    SELECT s.session_name, COUNT(e.id) AS count
    FROM academic_sessions s
    LEFT JOIN student_enrollments e ON e.session_id = s.id AND e.status = 'Active'
    GROUP BY s.id
    ORDER BY s.start_date DESC
  `).all();

  const fees = db.prepare(`
    SELECT
      COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN current_fee ELSE 0 END), 0) AS assigned,
      COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN total_payable ELSE 0 END), 0) AS billed,
      COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN paid_amount ELSE 0 END), 0) AS collected,
      COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN remaining_balance ELSE 0 END), 0) AS outstanding,
      COALESCE(SUM(CASE WHEN status != 'Cancelled' THEN discount ELSE 0 END), 0) AS discounts
    FROM fee_vouchers
  `).get();

  const monthFees = db.prepare(`
    SELECT
      COALESCE(SUM(paid_amount), 0) AS collected,
      COALESCE(SUM(remaining_balance), 0) AS outstanding
    FROM fee_vouchers
    WHERE status != 'Cancelled'
      AND fee_month = CAST(strftime('%m', 'now') AS INTEGER)
      AND fee_year = CAST(strftime('%Y', 'now') AS INTEGER)
  `).get();

  // Also count assignment-based assigned fees if no vouchers yet
  const assignedFromAssignments = db.prepare(`
    SELECT COALESCE(SUM(ai.net_fee), 0) AS total
    FROM fee_assignment_items ai
    JOIN fee_assignments fa ON fa.id = ai.fee_assignment_id
    JOIN (
      SELECT student_id, MAX(fa2.id) AS max_id
      FROM fee_assignment_items ai2
      JOIN fee_assignments fa2 ON fa2.id = ai2.fee_assignment_id
      GROUP BY ai2.student_id, fa2.class_id
    ) latest ON latest.max_id = fa.id AND latest.student_id = ai.student_id
  `).get();

  const role = getCurrentUser()?.role;
  let expenseStats = null;
  if (role === 'Administrator' || role === 'Accountant') {
    expenseStats = db.prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN status = 'Recorded' THEN amount ELSE 0 END), 0) AS total,
        COALESCE(SUM(CASE WHEN status = 'Recorded' AND expense_date >= date('now', 'start of month')
          THEN amount ELSE 0 END), 0) AS month_total
      FROM expenses
    `).get();
  }

  return {
    students: {
      total: students.total || 0,
      active: students.active || 0,
      inactive: students.inactive || 0,
      new_admissions: newAdmissions,
      by_class: byClass,
      by_session: bySession
    },
    fees: {
      total_assigned: roundMoney(fees.assigned || assignedFromAssignments.total),
      total_billed: roundMoney(fees.billed),
      total_collected: roundMoney(fees.collected),
      total_outstanding: roundMoney(fees.outstanding),
      total_discounts: roundMoney(fees.discounts),
      month_collected: roundMoney(monthFees.collected),
      month_outstanding: roundMoney(monthFees.outstanding)
    },
    ...(expenseStats ? {
      expenses: {
        total: roundMoney(expenseStats.total),
        month_total: roundMoney(expenseStats.month_total)
      }
    } : {})
  };
}

function charts() {
  requireAuth();
  const db = getDb();

  const studentsPerClass = db.prepare(`
    SELECT c.class_name AS label, COUNT(e.id) AS value
    FROM classes c
    JOIN academic_sessions s ON s.id = c.session_id AND s.status = 'Active'
    LEFT JOIN student_enrollments e ON e.class_id = c.id AND e.status = 'Active'
    GROUP BY c.id
    ORDER BY c.class_name
  `).all();

  const monthlyCollection = db.prepare(`
    SELECT printf('%04d-%02d', fee_year, fee_month) AS label,
      COALESCE(SUM(paid_amount), 0) AS value
    FROM fee_vouchers
    WHERE status != 'Cancelled'
    GROUP BY fee_year, fee_month
    ORDER BY fee_year DESC, fee_month DESC
    LIMIT 12
  `).all().reverse();

  const paidVsOutstanding = db.prepare(`
    SELECT
      COALESCE(SUM(paid_amount), 0) AS paid,
      COALESCE(SUM(remaining_balance), 0) AS outstanding
    FROM fee_vouchers WHERE status != 'Cancelled'
  `).get();

  const classWiseCollection = db.prepare(`
    SELECT c.class_name AS label,
      COALESCE(SUM(v.paid_amount), 0) AS value
    FROM classes c
    JOIN academic_sessions s ON s.id = c.session_id AND s.status = 'Active'
    LEFT JOIN fee_vouchers v ON v.class_id = c.id AND v.status != 'Cancelled'
    GROUP BY c.id
    ORDER BY c.class_name
  `).all();

  const role = getCurrentUser()?.role;
  const monthlyExpenses = role === 'Administrator' || role === 'Accountant'
    ? db.prepare(`
      SELECT strftime('%Y-%m', expense_date) AS label,
        COALESCE(SUM(amount), 0) AS value
      FROM expenses
      WHERE status = 'Recorded'
      GROUP BY strftime('%Y-%m', expense_date)
      ORDER BY label DESC
      LIMIT 12
    `).all().reverse().map((r) => ({ label: r.label, value: roundMoney(r.value) }))
    : null;

  return {
    students_per_class: studentsPerClass,
    monthly_collection: monthlyCollection,
    paid_vs_outstanding: [
      { label: 'Collected', value: roundMoney(paidVsOutstanding.paid) },
      { label: 'Outstanding', value: roundMoney(paidVsOutstanding.outstanding) }
    ],
    class_wise_collection: classWiseCollection.map((r) => ({
      label: r.label,
      value: roundMoney(r.value)
    })),
    ...(monthlyExpenses ? { monthly_expenses: monthlyExpenses } : {})
  };
}

module.exports = { stats, charts };
