const { today, periodFromDate, periodLabel, getSettings } = require('../util');
const { chargesWithDue } = require('../ledger');
const print = require('../print');

module.exports = (db) => {
  const monthsBetween = (fromPeriod, toPeriod) =>
    (Math.floor(toPeriod / 100) - Math.floor(fromPeriod / 100)) * 12 + ((toPeriod % 100) - (fromPeriod % 100));

  function defaulters(a = {}) {
    const all = chargesWithDue(db).filter((c) => c.due > 0);
    let enrolledInClass = null;
    if (a.class_id && a.session_id) {
      enrolledInClass = new Set(db.all('SELECT student_id FROM enrollments WHERE class_id = ? AND session_id = ?',
        [a.class_id, a.session_id]).map((r) => r.student_id));
    }
    const nowP = periodFromDate(today());
    const map = new Map();
    for (const c of all) {
      if (enrolledInClass && !enrolledInClass.has(c.student_id)) continue;
      if (a.session_id && a.only_session && c.session_id !== a.session_id) continue;
      let g = map.get(c.guardian_id);
      if (!g) { g = { guardian_id: c.guardian_id, due: 0, oldest: c.period, kids: new Set() }; map.set(c.guardian_id, g); }
      g.due += c.due; g.oldest = Math.min(g.oldest, c.period); g.kids.add(c.student_name);
    }
    const min = Number(a.min_amount) || 0;
    return [...map.values()].filter((g) => g.due >= min).map((g) => {
      const info = db.get('SELECT name, phone FROM guardians WHERE id = ?', [g.guardian_id]);
      return {
        guardian_id: g.guardian_id, guardian: info.name, phone: info.phone || '', children: [...g.kids].join(', '),
        due: g.due, oldest: periodLabel(g.oldest), months: Math.max(monthsBetween(g.oldest, nowP) + 1, 1)
      };
    }).sort((x, y) => y.due - x.due);
  }

  function classSummary(a) {
    const params = [a.session_id, a.session_id];
    let monthSql = '';
    if (a.month_id) { monthSql = 'AND c.month_id = ?'; params.push(a.month_id); }
    const rows = db.all(`
      SELECT cl.id, cl.name AS class_name, cl.sort_order,
        (SELECT COUNT(*) FROM enrollments x WHERE x.class_id = cl.id) AS students,
        COALESCE(SUM(c.amount), 0) AS gross, COALESCE(SUM(c.discount), 0) AS discount,
        COALESCE(SUM(c.amount - c.discount), 0) AS net,
        COALESCE(SUM((SELECT COALESCE(SUM(al.amount), 0) FROM payment_allocations al
          JOIN payments p ON p.id = al.payment_id AND p.status = 'Active' WHERE al.charge_id = c.id)), 0) AS collected
      FROM classes cl
      LEFT JOIN enrollments e ON e.class_id = cl.id AND e.session_id = ?
      LEFT JOIN charges c ON c.student_id = e.student_id AND c.session_id = ? AND c.status = 'Active' ${monthSql}
      WHERE cl.session_id = ${Number(a.session_id)} GROUP BY cl.id ORDER BY cl.sort_order, cl.name`, params);
    return rows.map((r) => ({ ...r, pending: r.net - r.collected }));
  }

  function collection(a = {}) {
    const from = a.from || `${today().slice(0, 8)}01`;
    const to = a.to || today();
    return db.all(`
      SELECT paid_on AS date, COUNT(*) AS receipts,
        SUM(CASE WHEN method='Cash' THEN amount ELSE 0 END) AS cash,
        SUM(CASE WHEN method='Bank' THEN amount ELSE 0 END) AS bank,
        SUM(CASE WHEN method='Online' THEN amount ELSE 0 END) AS online,
        SUM(CASE WHEN method='Cheque' THEN amount ELSE 0 END) AS cheque,
        SUM(amount) AS total
      FROM payments WHERE status = 'Active' AND paid_on >= ? AND paid_on <= ?
      GROUP BY paid_on ORDER BY paid_on`, [from, to]);
  }

  function discountReport(a) {
    return db.all(`
      SELECT s.student_code, s.name AS student, g.name AS guardian, cl.name AS class_name,
        SUM(c.amount) AS gross, SUM(c.discount) AS discount, GROUP_CONCAT(DISTINCT c.discount_note) AS reasons
      FROM charges c JOIN students s ON s.id = c.student_id JOIN guardians g ON g.id = s.guardian_id
      LEFT JOIN enrollments e ON e.student_id = s.id AND e.session_id = c.session_id
      LEFT JOIN classes cl ON cl.id = e.class_id
      WHERE c.session_id = ? AND c.status = 'Active' AND c.discount > 0
      GROUP BY s.id ORDER BY discount DESC`, [a.session_id]);
  }

  function expenseReport(a) {
    const where = ["e.status = 'Active'"];
    const params = [];
    if (a.from) { where.push('e.spent_on >= ?'); params.push(a.from); }
    if (a.to) { where.push('e.spent_on <= ?'); params.push(a.to); }
    if (a.head_id) { where.push('e.head_id = ?'); params.push(a.head_id); }
    return db.all(`SELECT e.spent_on AS date, e.voucher_no, h.name AS head, e.paid_to, e.method, e.reference, e.note, e.amount
      FROM expenses e JOIN expense_heads h ON h.id = e.head_id WHERE ${where.join(' AND ')} ORDER BY e.spent_on, e.id`, params);
  }
  function incomeExpense(a) {
    return db.all('SELECT * FROM session_months WHERE session_id = ? ORDER BY month_no', [a.session_id]).map((m) => {
      const ym = `${m.year}-${String(m.month).padStart(2, '0')}`;
      const income = db.value("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'Active' AND paid_on LIKE ?", [`${ym}%`]);
      const expense = db.value("SELECT COALESCE(SUM(amount), 0) FROM expenses WHERE status = 'Active' AND spent_on LIKE ?", [`${ym}%`]);
      return { month: m.label, income, expense, net: income - expense };
    });
  }

  const REPORTS = {
    incomeExpense: {
      title: 'Income & Expenses', run: incomeExpense,
      columns: [{ key: 'month', label: 'Month' }, { key: 'income', label: 'Fees received', money: true, sum: true },
        { key: 'expense', label: 'Expenses', money: true, sum: true }, { key: 'net', label: 'Net', money: true, sum: true }]
    },
    expenses: {
      title: 'Expenses', run: expenseReport,
      columns: [{ key: 'date', label: 'Date' }, { key: 'voucher_no', label: 'Voucher' }, { key: 'head', label: 'Category' }, { key: 'paid_to', label: 'Paid to' },
        { key: 'method', label: 'Method' }, { key: 'note', label: 'Details' }, { key: 'amount', label: 'Amount', money: true, sum: true }]
    },
    defaulters: {
      title: 'Defaulters', run: defaulters,
      columns: [{ key: 'guardian', label: 'Guardian' }, { key: 'phone', label: 'Phone' }, { key: 'children', label: 'Children' },
        { key: 'oldest', label: 'Oldest due' }, { key: 'months', label: 'Months', right: true }, { key: 'due', label: 'Dues', money: true, sum: true }]
    },
    classSummary: {
      title: 'Class-wise Fee Summary', run: classSummary,
      columns: [{ key: 'class_name', label: 'Class' }, { key: 'students', label: 'Students', right: true },
        { key: 'gross', label: 'Billed', money: true, sum: true }, { key: 'discount', label: 'Discount', money: true, sum: true },
        { key: 'net', label: 'Net', money: true, sum: true }, { key: 'collected', label: 'Collected', money: true, sum: true },
        { key: 'pending', label: 'Pending', money: true, sum: true }]
    },
    collection: {
      title: 'Collection', run: collection,
      columns: [{ key: 'date', label: 'Date' }, { key: 'receipts', label: 'Receipts', right: true, sum: true },
        { key: 'cash', label: 'Cash', money: true, sum: true }, { key: 'bank', label: 'Bank', money: true, sum: true },
        { key: 'online', label: 'Online', money: true, sum: true }, { key: 'cheque', label: 'Cheque', money: true, sum: true },
        { key: 'total', label: 'Total', money: true, sum: true }]
    },
    discounts: {
      title: 'Discounts Given', run: discountReport,
      columns: [{ key: 'student_code', label: 'Code' }, { key: 'student', label: 'Student' }, { key: 'guardian', label: 'Guardian' },
        { key: 'class_name', label: 'Class' }, { key: 'reasons', label: 'Reason' },
        { key: 'gross', label: 'Billed', money: true, sum: true }, { key: 'discount', label: 'Discount', money: true, sum: true }]
    }
  };

  return {
    'reports.run': (a) => {
      const r = REPORTS[a.name];
      if (!r) throw new Error('Unknown report');
      return { title: r.title, columns: r.columns, rows: r.run(a.params || {}) };
    },

    'reports.html': (a) => {
      const r = REPORTS[a.name];
      if (!r) throw new Error('Unknown report');
      return { html: print.tableDocument(r.title, a.subtitle || '', r.columns, r.run(a.params || {}), getSettings(db)) };
    },

    'dashboard.summary': (a = {}, ctx = {}) => {
      const sid = a.session_id || 0;
      const t = today();
      const isAdmin = !ctx.user || ctx.user.role === 'Admin';
      const session = db.get('SELECT * FROM sessions WHERE id = ?', [sid]);
      const from = session ? session.start_date : '0000-01-01';
      const to = session ? session.end_date : '9999-12-31';
      const dues = chargesWithDue(db).filter((c) => c.due > 0);
      const guardians = new Set(dues.map((c) => c.guardian_id));
      const sum = (sql, params = []) => db.value(sql, params) || 0;

      const billed = sum("SELECT COALESCE(SUM(amount - discount), 0) FROM charges WHERE session_id = ? AND status = 'Active'", [sid]);
      const collected = sum(`SELECT COALESCE(SUM(al.amount), 0) FROM payment_allocations al
        JOIN payments p ON p.id = al.payment_id AND p.status = 'Active' JOIN charges c ON c.id = al.charge_id
        WHERE c.session_id = ? AND c.status = 'Active'`, [sid]);

      // calendar-month cash flow: money in (payments) and money out (expenses)
      const months = db.all('SELECT * FROM session_months WHERE session_id = ? ORDER BY month_no', [sid]).map((m) => {
        const ym = `${m.year}-${String(m.month).padStart(2, '0')}`;
        return {
          label: m.label.slice(0, 3), full: m.label,
          billed: sum("SELECT COALESCE(SUM(amount - discount), 0) FROM charges WHERE month_id = ? AND status = 'Active'", [m.id]),
          income: sum("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'Active' AND paid_on LIKE ?", [`${ym}%`]),
          expense: isAdmin ? sum("SELECT COALESCE(SUM(amount), 0) FROM expenses WHERE status = 'Active' AND spent_on LIKE ?", [`${ym}%`]) : 0
        };
      });
      const income = sum("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'Active' AND paid_on BETWEEN ? AND ?", [from, to]);
      const expense = isAdmin ? sum("SELECT COALESCE(SUM(amount), 0) FROM expenses WHERE status = 'Active' AND spent_on BETWEEN ? AND ?", [from, to]) : 0;
      const ymNow = t.slice(0, 7);

      const methods = db.all(`SELECT method AS label, SUM(amount) AS value FROM payments WHERE status = 'Active' AND paid_on BETWEEN ? AND ?
        GROUP BY method ORDER BY value DESC`, [from, to]);
      const expenseByHead = isAdmin ? db.all(`SELECT h.name AS label, SUM(e.amount) AS value FROM expenses e JOIN expense_heads h ON h.id = e.head_id
        WHERE e.status = 'Active' AND e.spent_on BETWEEN ? AND ? GROUP BY h.id ORDER BY value DESC`, [from, to]) : [];

      // fee status of the newest month that has challans
      const lastMonth = db.get(`SELECT m.id, m.label FROM challans c JOIN session_months m ON m.id = c.month_id
        WHERE c.session_id = ? AND c.status = 'Active' ORDER BY m.month_no DESC LIMIT 1`, [sid]);
      let feeStatus = null;
      if (lastMonth) {
        const dueMap = new Map(chargesWithDue(db).map((c) => [c.id, c.due]));
        feeStatus = { label: lastMonth.label, paid: { n: 0, amount: 0 }, partial: { n: 0, amount: 0 }, unpaid: { n: 0, amount: 0 } };
        for (const c of db.all("SELECT total, snapshot FROM challans WHERE month_id = ? AND status = 'Active'", [lastMonth.id])) {
          const snap = JSON.parse(c.snapshot);
          let dueNow = 0;
          for (const ch of snap.children) for (const l of [...ch.lines, ...ch.prev]) dueNow += Math.max(dueMap.get(l.charge_id) || 0, 0);
          const k = dueNow === 0 ? 'paid' : dueNow < c.total ? 'partial' : 'unpaid';
          feeStatus[k].n += 1; feeStatus[k].amount += dueNow;
        }
      }

      // last 30 days: money in and out per day
      const days = [];
      for (let i = 29; i >= 0; i--) {
        const d = new Date(); d.setDate(d.getDate() - i);
        const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        days.push({
          date: iso,
          income: sum("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'Active' AND paid_on = ?", [iso]),
          expense: isAdmin ? sum("SELECT COALESCE(SUM(amount), 0) FROM expenses WHERE status = 'Active' AND spent_on = ?", [iso]) : 0
        });
      }

      const classes = sid ? classSummary({ session_id: sid }) : [];
      const byClass = db.all(`SELECT c.name AS label, COUNT(e.id) AS value FROM classes c LEFT JOIN enrollments e ON e.class_id = c.id AND e.status = 'Active'
        WHERE c.session_id = ? GROUP BY c.id ORDER BY c.sort_order`, [sid]);

      return {
        students: db.value("SELECT COUNT(*) FROM enrollments WHERE session_id = ? AND status = 'Active'", [sid]),
        guardians: db.value('SELECT COUNT(*) FROM guardians'),
        billed, collected, pending_total: dues.reduce((n, c) => n + c.due, 0), defaulters: guardians.size,
        today: sum("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'Active' AND paid_on = ?", [t]),
        this_month: sum("SELECT COALESCE(SUM(amount), 0) FROM payments WHERE status = 'Active' AND paid_on LIKE ?", [`${ymNow}%`]),
        expense_today: isAdmin ? sum("SELECT COALESCE(SUM(amount), 0) FROM expenses WHERE status = 'Active' AND spent_on = ?", [t]) : 0,
        expense_month: isAdmin ? sum("SELECT COALESCE(SUM(amount), 0) FROM expenses WHERE status = 'Active' AND spent_on LIKE ?", [`${ymNow}%`]) : 0,
        income, expense, show_expenses: isAdmin,
        proofs_pending: sum("SELECT COUNT(*) FROM challan_proofs WHERE status = 'Pending'"),
        months, methods, expenseByHead, feeStatus, days, classes, byClass,
        topDefaulters: defaulters({ session_id: sid }).slice(0, 6),
        recent: db.all(`SELECT p.receipt_no, p.amount, p.paid_on, p.method, g.name AS guardian_name FROM payments p
          JOIN guardians g ON g.id = p.guardian_id WHERE p.status = 'Active' ORDER BY p.id DESC LIMIT 6`),
        recentExpenses: isAdmin ? db.all(`SELECT e.voucher_no, e.amount, e.spent_on, h.name AS head_name, e.paid_to FROM expenses e
          JOIN expense_heads h ON h.id = e.head_id WHERE e.status = 'Active' ORDER BY e.id DESC LIMIT 6`) : []
      };
    }
  };
};
