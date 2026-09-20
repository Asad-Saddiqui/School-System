const { getDb } = require('../database/db');
const { requireAuth } = require('./helpers');
const { roundMoney } = require('./calculations');

function studentReports(type, filters = {}) {
  requireAuth();
  const db = getDb();

  switch (type) {
    case 'by_class':
      return db.prepare(`
        SELECT c.class_name AS class, s.session_name AS session, COUNT(e.id) AS students
        FROM classes c
        JOIN academic_sessions s ON s.id = c.session_id
        LEFT JOIN student_enrollments e ON e.class_id = c.id AND e.status = 'Active'
        WHERE (? IS NULL OR c.session_id = ?)
        GROUP BY c.id
        ORDER BY s.session_name, c.class_name
      `).all(filters.session_id || null, filters.session_id || null);

    case 'by_session':
      return db.prepare(`
        SELECT s.session_name AS session, COUNT(e.id) AS students
        FROM academic_sessions s
        LEFT JOIN student_enrollments e ON e.session_id = s.id AND e.status = 'Active'
        GROUP BY s.id ORDER BY s.start_date DESC
      `).all();

    case 'active':
      return db.prepare(`
        SELECT st.student_code, st.student_name, st.father_name, st.phone,
          c.class_name, s.session_name, st.admission_date
        FROM students st
        LEFT JOIN student_enrollments e ON e.student_id = st.id AND e.status = 'Active'
        LEFT JOIN classes c ON c.id = e.class_id
        LEFT JOIN academic_sessions s ON s.id = e.session_id
        WHERE st.status = 'Active'
        ORDER BY st.student_name
      `).all();

    case 'inactive':
      return db.prepare(`
        SELECT student_code, student_name, father_name, phone, admission_date, status
        FROM students WHERE status = 'Inactive' ORDER BY student_name
      `).all();

    case 'new_admissions':
      return db.prepare(`
        SELECT st.student_code, st.student_name, st.father_name, st.admission_date,
          c.class_name, s.session_name
        FROM students st
        LEFT JOIN student_enrollments e ON e.student_id = st.id AND e.status = 'Active'
        LEFT JOIN classes c ON c.id = e.class_id
        LEFT JOIN academic_sessions s ON s.id = e.session_id
        WHERE (? IS NULL OR st.admission_date >= ?)
          AND (? IS NULL OR st.admission_date <= ?)
        ORDER BY st.admission_date DESC
      `).all(
        filters.from_date || null, filters.from_date || null,
        filters.to_date || null, filters.to_date || null
      );

    case 'enrollment_history':
      return db.prepare(`
        SELECT st.student_code, st.student_name, s.session_name, c.class_name,
          e.enrollment_date, e.status
        FROM student_enrollments e
        JOIN students st ON st.id = e.student_id
        JOIN academic_sessions s ON s.id = e.session_id
        JOIN classes c ON c.id = e.class_id
        WHERE (? IS NULL OR e.student_id = ?)
        ORDER BY st.student_name, s.start_date
      `).all(filters.student_id || null, filters.student_id || null);

    case 'class_count':
      return studentReports('by_class', filters);

    default:
      throw new Error('Unknown student report type');
  }
}

function feeReports(type, filters = {}) {
  requireAuth();
  const db = getDb();

  switch (type) {
    case 'monthly':
      return db.prepare(`
        SELECT fee_month AS month, fee_year AS year,
          COUNT(*) AS total_vouchers,
          COALESCE(SUM(current_fee), 0) AS total_fees,
          COALESCE(SUM(discount), 0) AS total_discounts,
          COALESCE(SUM(paid_amount), 0) AS total_collected,
          COALESCE(SUM(remaining_balance), 0) AS total_outstanding
        FROM fee_vouchers
        WHERE status != 'Cancelled'
          AND (? IS NULL OR session_id = ?)
          AND (? IS NULL OR class_id = ?)
          AND (? IS NULL OR fee_year = ?)
        GROUP BY fee_year, fee_month
        ORDER BY fee_year DESC, fee_month DESC
      `).all(
        filters.session_id || null, filters.session_id || null,
        filters.class_id || null, filters.class_id || null,
        filters.year || null, filters.year || null
      ).map((r) => ({
        ...r,
        total_fees: roundMoney(r.total_fees),
        total_discounts: roundMoney(r.total_discounts),
        total_collected: roundMoney(r.total_collected),
        total_outstanding: roundMoney(r.total_outstanding)
      }));

    case 'class_wise':
      return db.prepare(`
        SELECT c.class_name AS class,
          COUNT(DISTINCT v.student_id) AS students,
          COALESCE(SUM(v.current_fee + v.discount), 0) AS gross_fees,
          COALESCE(SUM(v.discount), 0) AS discounts,
          COALESCE(SUM(v.current_fee), 0) AS net_fees,
          COALESCE(SUM(v.paid_amount), 0) AS collected,
          COALESCE(SUM(v.remaining_balance), 0) AS outstanding
        FROM classes c
        LEFT JOIN fee_vouchers v ON v.class_id = c.id AND v.status != 'Cancelled'
          AND (? IS NULL OR v.fee_month = ?)
          AND (? IS NULL OR v.fee_year = ?)
        WHERE (? IS NULL OR c.session_id = ?)
        GROUP BY c.id
        ORDER BY c.class_name
      `).all(
        filters.month || null, filters.month || null,
        filters.year || null, filters.year || null,
        filters.session_id || null, filters.session_id || null
      ).map((r) => ({
        ...r,
        gross_fees: roundMoney(r.gross_fees),
        discounts: roundMoney(r.discounts),
        net_fees: roundMoney(r.net_fees),
        collected: roundMoney(r.collected),
        outstanding: roundMoney(r.outstanding)
      }));

    case 'student_fee':
      return db.prepare(`
        SELECT st.student_code, st.student_name, c.class_name AS class,
          COALESCE(SUM(v.current_fee + v.discount), 0) AS gross_fee,
          COALESCE(SUM(v.discount), 0) AS discount,
          COALESCE(SUM(v.current_fee), 0) AS net_fee,
          COALESCE(SUM(v.paid_amount), 0) AS paid,
          COALESCE(SUM(v.remaining_balance), 0) AS outstanding
        FROM students st
        JOIN fee_vouchers v ON v.student_id = st.id AND v.status != 'Cancelled'
        JOIN classes c ON c.id = v.class_id
        WHERE (? IS NULL OR v.session_id = ?)
          AND (? IS NULL OR v.class_id = ?)
        GROUP BY st.id, c.id
        ORDER BY st.student_name
      `).all(
        filters.session_id || null, filters.session_id || null,
        filters.class_id || null, filters.class_id || null
      ).map((r) => ({
        ...r,
        gross_fee: roundMoney(r.gross_fee),
        discount: roundMoney(r.discount),
        net_fee: roundMoney(r.net_fee),
        paid: roundMoney(r.paid),
        outstanding: roundMoney(r.outstanding)
      }));

    default:
      throw new Error('Unknown fee report type');
  }
}

function collectionReports(type, filters = {}) {
  requireAuth();
  const db = getDb();

  if (type === 'daily') {
    return db.prepare(`
      SELECT payment_date AS date,
        COALESCE(SUM(CASE WHEN payment_method = 'Cash' THEN amount ELSE 0 END), 0) AS cash,
        COALESCE(SUM(CASE WHEN payment_method = 'Bank' THEN amount ELSE 0 END), 0) AS bank,
        COALESCE(SUM(CASE WHEN payment_method = 'Online Transfer' THEN amount ELSE 0 END), 0) AS online,
        COALESCE(SUM(CASE WHEN payment_method = 'Cheque' THEN amount ELSE 0 END), 0) AS cheque,
        COALESCE(SUM(CASE WHEN payment_method = 'Other' THEN amount ELSE 0 END), 0) AS other,
        COALESCE(SUM(amount), 0) AS total
      FROM payments
      WHERE (? IS NULL OR payment_date >= ?)
        AND (? IS NULL OR payment_date <= ?)
      GROUP BY payment_date
      ORDER BY payment_date DESC
    `).all(
      filters.from_date || null, filters.from_date || null,
      filters.to_date || null, filters.to_date || null
    ).map((r) => ({
      ...r,
      cash: roundMoney(r.cash),
      bank: roundMoney(r.bank),
      online: roundMoney(r.online),
      cheque: roundMoney(r.cheque),
      other: roundMoney(r.other),
      total: roundMoney(r.total)
    }));
  }

  if (type === 'payment_method') {
    return db.prepare(`
      SELECT payment_method,
        COUNT(*) AS transactions,
        COALESCE(SUM(amount), 0) AS total
      FROM payments
      WHERE (? IS NULL OR payment_date >= ?)
        AND (? IS NULL OR payment_date <= ?)
        AND (? IS NULL OR payment_method = ?)
      GROUP BY payment_method
      ORDER BY total DESC
    `).all(
      filters.from_date || null, filters.from_date || null,
      filters.to_date || null, filters.to_date || null,
      filters.payment_method || null, filters.payment_method || null
    ).map((r) => ({ ...r, total: roundMoney(r.total) }));
  }

  throw new Error('Unknown collection report type');
}

function discountReport(filters = {}) {
  requireAuth();
  return getDb().prepare(`
    SELECT st.student_code, st.student_name, c.class_name AS class,
      d.discount_type, d.discount_value,
      COALESCE(ai.gross_fee, 0) AS original_fee,
      COALESCE(ai.discount_amount, 0) AS discount,
      COALESCE(ai.net_fee, 0) AS net_fee,
      s.session_name
    FROM student_discounts d
    JOIN students st ON st.id = d.student_id
    JOIN academic_sessions s ON s.id = d.session_id
    LEFT JOIN student_enrollments e ON e.student_id = st.id AND e.session_id = d.session_id AND e.status = 'Active'
    LEFT JOIN classes c ON c.id = e.class_id
    LEFT JOIN fee_assignment_items ai ON ai.student_id = st.id
      AND ai.fee_assignment_id = (
        SELECT fa.id FROM fee_assignments fa
        WHERE fa.session_id = d.session_id AND fa.class_id = e.class_id
        ORDER BY fa.effective_date DESC, fa.id DESC LIMIT 1
      )
    WHERE d.status = 'Active'
      AND (? IS NULL OR d.session_id = ?)
      AND (? IS NULL OR e.class_id = ?)
    ORDER BY st.student_name
  `).all(
    filters.session_id || null, filters.session_id || null,
    filters.class_id || null, filters.class_id || null
  ).map((r) => ({
    ...r,
    original_fee: roundMoney(r.original_fee),
    discount: roundMoney(r.discount),
    net_fee: roundMoney(r.net_fee)
  }));
}

function classFinancial(filters = {}) {
  requireAuth();
  const db = getDb();
  if (!filters.class_id) throw new Error('Class is required');

  const summary = db.prepare(`
    SELECT
      (SELECT COUNT(*) FROM student_enrollments e WHERE e.class_id = ? AND e.status = 'Active') AS total_students,
      COALESCE(SUM(v.current_fee + v.discount), 0) AS gross_fees,
      COALESCE(SUM(v.discount), 0) AS total_discounts,
      COALESCE(SUM(v.current_fee), 0) AS net_fees,
      COALESCE(SUM(v.paid_amount), 0) AS total_collected,
      COALESCE(SUM(v.remaining_balance), 0) AS total_outstanding
    FROM fee_vouchers v
    WHERE v.class_id = ? AND v.status != 'Cancelled'
  `).get(filters.class_id, filters.class_id);

  const students = db.prepare(`
    SELECT st.student_code, st.student_name, st.father_name, st.phone,
      COALESCE(SUM(v.current_fee + v.discount), 0) AS gross,
      COALESCE(SUM(v.discount), 0) AS discount,
      COALESCE(SUM(v.current_fee), 0) AS net,
      COALESCE(SUM(v.paid_amount), 0) AS paid,
      COALESCE(SUM(v.remaining_balance), 0) AS outstanding
    FROM student_enrollments e
    JOIN students st ON st.id = e.student_id
    LEFT JOIN fee_vouchers v ON v.student_id = st.id AND v.class_id = e.class_id AND v.status != 'Cancelled'
    WHERE e.class_id = ? AND e.status = 'Active'
    GROUP BY st.id
    ORDER BY st.student_name
  `).all(filters.class_id);

  return {
    summary: {
      total_students: summary.total_students,
      gross_fees: roundMoney(summary.gross_fees),
      total_discounts: roundMoney(summary.total_discounts),
      net_fees: roundMoney(summary.net_fees),
      total_collected: roundMoney(summary.total_collected),
      total_outstanding: roundMoney(summary.total_outstanding)
    },
    students: students.map((r) => ({
      ...r,
      gross: roundMoney(r.gross),
      discount: roundMoney(r.discount),
      net: roundMoney(r.net),
      paid: roundMoney(r.paid),
      outstanding: roundMoney(r.outstanding)
    }))
  };
}

module.exports = {
  studentReports, feeReports, collectionReports, discountReport, classFinancial
};
