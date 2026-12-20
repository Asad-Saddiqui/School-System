const {
  fail, reqInt, reqDate, reqText, optText, audit, getSettings, today, pad, periodLabel, MONTH_NAMES, newChallanCode
} = require('../util');
const {
  chargesWithDue, guardianAdvance, applyAdvance, planAllocation, assertOpen, guardianCharges
} = require('../ledger');
const print = require('../print');

const METHODS = ['Cash', 'Bank', 'Online', 'Cheque'];

module.exports = (db) => {
  /** Live payment state of a challan from the current ledger. */
  function liveState(snapshot, dueMap) {
    let dueNow = 0;
    for (const ch of snapshot.children) {
      for (const l of [...ch.lines, ...ch.prev]) dueNow += Math.max(dueMap.get(l.charge_id) || 0, 0);
    }
    const total = snapshot.totals.total;
    let pay = 'Unpaid';
    if (dueNow === 0) pay = 'Paid';
    else if (dueNow < total) pay = 'Partial';
    return { due_now: dueNow, pay_status: pay };
  }
  const dueMapAll = () => new Map(chargesWithDue(db).map((c) => [c.id, c.due]));

  function nextNumber(table, column, prefix, width) {
    const rows = db.all(`SELECT ${column} AS v FROM ${table} WHERE ${column} LIKE ?`, [`${prefix}%`]);
    let max = 0;
    for (const r of rows) {
      const n = parseInt(String(r.v).slice(prefix.length), 10);
      if (Number.isInteger(n) && n > max) max = n;
    }
    return `${prefix}${pad(max + 1, width)}`;
  }

  function challanRow(row, dueMap) {
    const snapshot = JSON.parse(row.snapshot);
    snapshot.code = row.code;
    return { ...row, snapshot, ...liveState(snapshot, dueMap) };
  }

  function buildSnapshot(g, month, session, settings, ctx) {
    const { students, charges, enrollMap, classMap, sectionMap } = ctx;
    const children = [];
    let current = 0, previous = 0, adjusted = 0;
    for (const s of students) {
      const mine = charges.filter((c) => c.student_id === s.id);
      const cur = mine.filter((c) => c.period === month.period);
      const prev = mine.filter((c) => c.period < month.period && c.due > 0);
      const e = enrollMap.get(`${s.id}:${session.id}`) ||
        [...enrollMap.values()].filter((x) => x.student_id === s.id).sort((a, b) => b.session_id - a.session_id)[0];
      const curNet = cur.reduce((n, c) => n + c.net, 0);
      const curDue = cur.reduce((n, c) => n + Math.max(c.due, 0), 0);
      const prevDue = prev.reduce((n, c) => n + c.due, 0);
      const child = {
        student_id: s.id, name: s.name, code: s.student_code,
        class_name: e ? classMap.get(e.class_id) : '', section_name: e && e.section_id ? sectionMap.get(e.section_id) : '',
        roll_no: e ? e.roll_no : null,
        lines: cur.map((c) => ({
          charge_id: c.id, description: c.description, amount: c.amount, discount: c.discount,
          discount_note: c.discount_note, net: c.net, due: Math.max(c.due, 0)
        })),
        prev: prev.map((c) => ({
          charge_id: c.id, description: c.description, period_label: periodLabel(c.period), due: c.due
        })),
        current_net: curNet, adjusted: curNet - curDue, prev_total: prevDue, subtotal: curDue + prevDue
      };
      children.push(child);
      current += curNet; previous += prevDue; adjusted += curNet - curDue;
    }
    const total = current - adjusted + previous;
    const lateFee = settings.late_fee_enabled === '1' && total > 0 ? Number(settings.late_fee_amount) || 0 : 0;
    const dueDay = Math.min(Number(settings.due_day) || 10, 28);
    return {
      school: {
        name: settings.school_name, address: settings.school_address, phone: settings.school_phone,
        bank_name: settings.bank_name, bank_account: settings.bank_account, bank_note: settings.bank_note,
        currency: settings.currency
      },
      guardian: { id: g.id, name: g.name, relation: g.relation, phone: g.phone, address: g.address },
      session: session.name, month_label: month.label,
      issue_date: today(),
      due_date: `${month.year}-${pad(month.month)}-${pad(dueDay)}`,
      children,
      totals: { current, adjusted, previous, total, late_fee: lateFee, after_due_total: total + lateFee,
        advance: guardianAdvance(db, g.id) }
    };
  }

  const challanFilterSql = (a) => {
    const where = ['1=1'];
    const params = [];
    if (a.session_id) { where.push('c.session_id = ?'); params.push(a.session_id); }
    if (a.month_id) { where.push('c.month_id = ?'); params.push(a.month_id); }
    if (a.status) { where.push('c.status = ?'); params.push(a.status); }
    if (a.guardian_id) { where.push('c.guardian_id = ?'); params.push(a.guardian_id); }
    if (a.class_id) { where.push('c.class_ids LIKE ?'); params.push(`%|${a.class_id}|%`); }
    if (a.q) {
      where.push('(c.challan_no LIKE ? OR c.code LIKE ? OR c.guardian_name LIKE ? OR c.snapshot LIKE ?)');
      const qq = String(a.q).replace(/[-s]/g, '').toUpperCase();
      params.push(`%${a.q}%`, `%${qq}%`, `%${a.q}%`, `%${a.q}%`);
    }
    return { where: where.join(' AND '), params };
  };

  function paymentDetail(id) {
    const p = db.get(`SELECT p.*, g.name AS guardian_name, g.phone AS guardian_phone FROM payments p
      JOIN guardians g ON g.id = p.guardian_id WHERE p.id = ?`, [id]);
    if (!p) fail('Payment not found');
    const allocs = db.all(`
      SELECT a.amount, c.description, c.period, s.id AS student_id, s.name AS student_name, s.student_code
      FROM payment_allocations a JOIN charges c ON c.id = a.charge_id JOIN students s ON s.id = c.student_id
      WHERE a.payment_id = ? ORDER BY s.id, c.period, c.id`, [id]);
    const children = [];
    for (const a of allocs) {
      let ch = children.find((x) => x.student_id === a.student_id);
      if (!ch) { ch = { student_id: a.student_id, name: a.student_name, code: a.student_code, lines: [], total: 0 }; children.push(ch); }
      ch.lines.push({ description: a.description, amount: a.amount });
      ch.total += a.amount;
    }
    const allocated = allocs.reduce((n, a) => n + a.amount, 0);
    const balanceDue = guardianCharges(db, p.guardian_id).reduce((n, c) => n + Math.max(c.due, 0), 0);
    return { ...p, children, allocated, advance: p.amount - allocated, balance_due: balanceDue };
  }

  function statement(guardianId) {
    const g = db.get('SELECT * FROM guardians WHERE id = ?', [guardianId]);
    if (!g) fail('Guardian not found');
    const entries = [];
    for (const c of guardianCharges(db, guardianId)) {
      entries.push({
        date: String(c.created_at).slice(0, 10), order: c.id, type: 'Charge', ref: `#${c.id}`,
        description: `${c.student_name} - ${c.description}`, debit: c.net, credit: 0
      });
    }
    for (const p of db.all('SELECT * FROM payments WHERE guardian_id = ? ORDER BY id', [guardianId])) {
      if (p.status === 'Active') {
        entries.push({ date: p.paid_on, order: 1e6 + p.id, type: 'Payment', ref: p.receipt_no,
          description: `${p.method}${p.reference ? ` (${p.reference})` : ''}`, debit: 0, credit: p.amount });
      }
    }
    entries.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));
    let bal = 0;
    for (const e of entries) { bal += e.debit - e.credit; e.balance = bal; }
    return { guardian: g, entries, balance: bal, due: Math.max(bal, 0), advance: Math.max(-bal, 0) };
  }

  /**
   * A challan is out of date when the family's charges changed after it was issued: a new child or fee line,
   * a different discount, a charge that was voided, or new arrears. Payments alone never make it stale.
   */
  function isStale(row, month, charges) {
    const snap = JSON.parse(row.snapshot);
    const lines = new Map();
    const prev = new Set();
    for (const ch of snap.children) {
      for (const l of ch.lines) lines.set(l.charge_id, l.net);
      for (const p of ch.prev) prev.add(p.charge_id);
    }
    const mine = charges.filter((c) => c.guardian_id === row.guardian_id);
    const known = new Set(mine.map((c) => c.id));
    for (const id of lines.keys()) if (!known.has(id)) return true;
    for (const c of mine) {
      if (c.period === month.period) { if (!lines.has(c.id) || lines.get(c.id) !== c.net) return true; }
      else if (c.period < month.period && c.due > 0 && !prev.has(c.id) && !lines.has(c.id)) return true;
    }
    return false;
  }

  const methods = {
    // ---------------- challans ----------------
    'challans.generate': (a, ctx) => db.tx(() => {
      assertOpen(db, a.session_id);
      const session = db.get('SELECT * FROM sessions WHERE id = ?', [a.session_id]);
      const sess = session;
      const month = db.get('SELECT * FROM session_months WHERE id = ? AND session_id = ?', [a.month_id, a.session_id]);
      if (!month) fail('Choose a month of this session');
      const settings = getSettings(db);

      const allCharges = chargesWithDue(db);
      const byGuardian = new Map();
      for (const c of allCharges) {
        if (!byGuardian.has(c.guardian_id)) byGuardian.set(c.guardian_id, []);
        byGuardian.get(c.guardian_id).push(c);
      }
      const enrollRows = db.all('SELECT * FROM enrollments');
      const enrollMap = new Map(enrollRows.map((e) => [`${e.student_id}:${e.session_id}`, e]));
      const classMap = new Map(db.all('SELECT id, name FROM classes').map((c) => [c.id, c.name]));
      const sectionMap = new Map(db.all('SELECT id, name FROM sections').map((c) => [c.id, c.name]));
      const classOrder = new Map(db.all('SELECT id, sort_order FROM classes').map((c) => [c.id, c.sort_order]));

      const guardians = db.all(a.guardian_id ? 'SELECT * FROM guardians WHERE id = ?' : 'SELECT * FROM guardians ORDER BY name',
        a.guardian_id ? [a.guardian_id] : []);
      const allStudents = db.all('SELECT * FROM students ORDER BY id');
      const out = { created: 0, existing: 0, empty: 0, refreshed: 0, kept: 0, ids: [] };

      for (const g of guardians) {
        const charges = byGuardian.get(g.id) || [];
        const kids = allStudents.filter((s) => s.guardian_id === g.id).filter((s) => {
          const e = enrollMap.get(`${s.id}:${session.id}`);
          const enrolledNow = e && !(e.left_date && Number(e.left_date.slice(0, 4)) * 100 + Number(e.left_date.slice(5, 7)) <= month.period);
          const hasPrev = charges.some((c) => c.student_id === s.id && c.period <= month.period && c.due > 0);
          const hasCur = charges.some((c) => c.student_id === s.id && c.period === month.period);
          return enrolledNow || hasPrev || hasCur;
        });
        if (!kids.length) continue;
        if (a.class_id && !kids.some((s) => {
          const e = enrollMap.get(`${s.id}:${session.id}`);
          return e && e.class_id === Number(a.class_id);
        })) continue;

        const live = db.get(`SELECT id, snapshot, guardian_id FROM challans WHERE guardian_id = ? AND month_id = ? AND status = 'Active'`, [g.id, month.id]);
        if (live) {
          if (!isStale(live, month, allCharges)) { out.existing++; out.ids.push(live.id); continue; }
          // fees changed since it was issued: replace it with a correct one (unless a bank proof is waiting on it)
          if (db.get(`SELECT 1 FROM challan_proofs WHERE challan_id = ? AND status = 'Pending'`, [live.id])) { out.kept++; out.ids.push(live.id); continue; }
          db.run(`UPDATE challans SET status = 'Void', void_reason = 'Fees changed - reissued' WHERE id = ?`, [live.id]);
          out.refreshed++;
        }

        const snap = buildSnapshot(g, month, sess, settings, { students: kids, charges, enrollMap, classMap, sectionMap });
        const hasAnything = snap.children.some((c) => c.lines.length || c.prev.length);
        if (!hasAnything) { out.empty++; continue; }
        if (settings.challan_show_nil !== '1') snap.children = snap.children.filter((c) => c.lines.length || c.prev.length);

        const classIds = [...new Set(kids.map((s) => (enrollMap.get(`${s.id}:${session.id}`) || {}).class_id).filter(Boolean))];
        const sortClass = classIds.length ? Math.min(...classIds.map((id) => classOrder.get(id) ?? 0)) : 0;
        const no = nextNumber('challans', 'challan_no', `FC-${month.year}-${pad(month.month)}-`, 4);
        const code = newChallanCode((c) => !!db.get('SELECT 1 FROM challans WHERE code = ?', [c]));
        const r = db.run(`INSERT INTO challans (challan_no, code, guardian_id, session_id, month_id, issue_date, due_date, total, late_fee,
          class_ids, sort_class, guardian_name, snapshot, user_name) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          [no, code, g.id, session.id || a.session_id, month.id, snap.issue_date, snap.due_date, snap.totals.total, snap.totals.late_fee,
            `|${classIds.join('|')}|`, sortClass, g.name, JSON.stringify({ ...snap, challan_no: no }), ctx.user ? ctx.user.username : null]);
        out.created++; out.ids.push(r.lastId);
      }
      audit(db, ctx.user, 'generate', 'challans', month.id, out);
      return out;
    }),

    'challans.list': (a = {}) => {
      const { where, params } = challanFilterSql(a);
      const dueMap = dueMapAll();
      const rows = db.all(`SELECT c.*, m.label AS month_label,
          (SELECT status FROM challan_proofs p WHERE p.challan_id = c.id ORDER BY CASE p.status WHEN 'Verified' THEN 0 WHEN 'Pending' THEN 1 ELSE 2 END, p.id DESC LIMIT 1) AS proof_status,
          (SELECT COUNT(*) FROM challan_proofs p WHERE p.challan_id = c.id) AS proof_count
        FROM challans c JOIN session_months m ON m.id = c.month_id
        WHERE ${where} ORDER BY c.sort_class, c.guardian_name, c.id`, params)
        .map((r) => {
          const full = challanRow(r, dueMap);
          const { snapshot, ...rest } = full;
          return { ...rest, children: snapshot.children.length, child_names: snapshot.children.map((c) => c.name).join(', ') };
        });
      return a.pay ? rows.filter((r) => r.status === 'Void' || r.pay_status === a.pay) : rows;
    },

    'challans.get': (a) => {
      const r = db.get('SELECT * FROM challans WHERE id = ?', [a.id]);
      if (!r) fail('Challan not found');
      return challanRow(r, dueMapAll());
    },

    'challans.void': (a, ctx) => {
      const c = db.get('SELECT * FROM challans WHERE id = ?', [a.id]);
      if (!c) fail('Challan not found');
      if (c.status === 'Void') fail('Challan is already void');
      db.run(`UPDATE challans SET status = 'Void', void_reason = ? WHERE id = ?`, [reqText(a.reason, 'Reason'), c.id]);
      audit(db, ctx.user, 'void', 'challans', c.id, { reason: a.reason });
      return { ok: true };
    },

    'challans.html': (a) => {
      const ids = a.ids || (a.id ? [a.id] : []);
      if (!ids.length) fail('Nothing to print');
      const dueMap = dueMapAll();
      const list = ids.map((id) => {
        const r = db.get('SELECT * FROM challans WHERE id = ?', [id]);
        if (!r) fail('Challan not found');
        return challanRow(r, dueMap);
      });
      return { html: print.challansDocument(list, getSettings(db), a.layout), count: list.length };
    },

    // ---------------- payments ----------------
    'payments.methods': () => METHODS,

    // Open dues of one family: per child, oldest first (used by the payment screen).
    'payments.dues': (a) => {
      const g = db.get('SELECT * FROM guardians WHERE id = ?', [a.guardian_id]);
      if (!g) fail('Guardian not found');
      const charges = guardianCharges(db, g.id).filter((c) => c.due > 0);
      const kids = [];
      for (const c of charges) {
        let k = kids.find((x) => x.student_id === c.student_id);
        if (!k) { k = { student_id: c.student_id, name: c.student_name, charges: [], due: 0 }; kids.push(k); }
        k.charges.push({ id: c.id, description: c.description, period: c.period, period_label: periodLabel(c.period), due: c.due });
        k.due += c.due;
      }
      const open = db.all(`SELECT id, challan_no, month_id FROM challans WHERE guardian_id = ? AND status = 'Active' ORDER BY id DESC`, [g.id]);
      return { guardian: g, children: kids, total: kids.reduce((n, k) => n + k.due, 0),
        advance: guardianAdvance(db, g.id), challans: open };
    },

    'payments.collect': (a, ctx) => db.tx(() => {
      const g = db.get('SELECT * FROM guardians WHERE id = ?', [a.guardian_id]);
      if (!g) fail('Choose a guardian');
      const amount = reqInt(a.amount, 'Amount', { min: 1 });
      const paidOn = a.paid_on ? reqDate(a.paid_on, 'Payment date') : today();
      const method = METHODS.includes(a.method) ? a.method : 'Cash';
      const settings = getSettings(db);
      let plan;
      let left;
      if (Array.isArray(a.allocations) && a.allocations.length) {
        const open = new Map(guardianCharges(db, g.id).map((c) => [c.id, c.due]));
        plan = [];
        let sum = 0;
        for (const al of a.allocations) {
          const v = reqInt(al.amount, 'Allocation', { min: 0 });
          if (!v) continue;
          const due = open.get(Number(al.charge_id));
          if (due === undefined) fail('A selected charge does not belong to this family');
          if (v > due) fail('Allocation is more than the amount due');
          plan.push({ charge_id: Number(al.charge_id), amount: v });
          sum += v;
        }
        if (sum > amount) fail('Allocated amount is more than the payment amount');
        left = amount - sum;
      } else {
        ({ plan, left } = planAllocation(db, g.id, amount));
      }
      if (left > 0 && settings.allow_advance !== '1') fail('Amount is more than the total due and advance payments are turned off');
      const receipt = nextNumber('payments', 'receipt_no', `RC-${paidOn.slice(0, 4)}-`, 5);
      const r = db.run(`INSERT INTO payments (receipt_no, guardian_id, amount, paid_on, method, reference, note, challan_id, user_name)
        VALUES (?,?,?,?,?,?,?,?,?)`,
        [receipt, g.id, amount, paidOn, method, optText(a.reference), optText(a.note), a.challan_id || null, ctx.user ? ctx.user.username : null]);
      for (const p of plan) {
        db.run('INSERT INTO payment_allocations (payment_id, charge_id, amount) VALUES (?,?,?)', [r.lastId, p.charge_id, p.amount]);
      }
      audit(db, ctx.user, 'collect', 'payments', r.lastId, { receipt, amount, guardian_id: g.id });
      return { id: r.lastId, receipt_no: receipt, allocated: amount - left, advance: left };
    }),

    'payments.list': (a = {}) => {
      const where = ['1=1'];
      const params = [];
      if (a.status) { where.push('p.status = ?'); params.push(a.status); }
      if (a.from) { where.push('p.paid_on >= ?'); params.push(a.from); }
      if (a.to) { where.push('p.paid_on <= ?'); params.push(a.to); }
      if (a.guardian_id) { where.push('p.guardian_id = ?'); params.push(a.guardian_id); }
      if (a.q) {
        where.push('(p.receipt_no LIKE ? OR g.name LIKE ? OR p.reference LIKE ?)');
        params.push(`%${a.q}%`, `%${a.q}%`, `%${a.q}%`);
      }
      return db.all(`SELECT p.*, g.name AS guardian_name FROM payments p JOIN guardians g ON g.id = p.guardian_id
        WHERE ${where.join(' AND ')} ORDER BY p.id DESC LIMIT 500`, params);
    },

    'payments.get': (a) => paymentDetail(a.id),

    'payments.reverse': (a, ctx) => db.tx(() => {
      const p = db.get('SELECT * FROM payments WHERE id = ?', [a.id]);
      if (!p) fail('Payment not found');
      if (p.status === 'Reversed') fail('Payment is already reversed');
      db.run(`UPDATE payments SET status = 'Reversed', reversed_reason = ? WHERE id = ?`, [reqText(a.reason, 'Reason'), p.id]);
      applyAdvance(db, p.guardian_id);
      audit(db, ctx.user, 'reverse', 'payments', p.id, { receipt: p.receipt_no, reason: a.reason });
      return { ok: true };
    }),

    'payments.html': (a) => ({ html: print.receiptDocument(paymentDetail(a.id), getSettings(db)) }),

    // ---------------- statements and late fees ----------------
    'guardians.statement': (a) => statement(a.guardian_id),

    'guardians.statementHtml': (a) => ({ html: print.statementDocument(statement(a.guardian_id), getSettings(db)) }),

    // Adds one late-fee charge per overdue, unpaid challan (once only), to the family's first child.
    'late.apply': (a, ctx) => db.tx(() => {
      const settings = getSettings(db);
      if (settings.late_fee_enabled !== '1') fail('Late fee is turned off in Settings');
      const fee = Number(settings.late_fee_amount) || 0;
      if (fee <= 0) fail('Late fee amount is zero');
      assertOpen(db, a.session_id);
      const month = db.get('SELECT * FROM session_months WHERE id = ? AND session_id = ?', [a.month_id, a.session_id]);
      if (!month) fail('Choose a month');
      const dueMap = dueMapAll();
      let created = 0;
      for (const row of db.all(`SELECT * FROM challans WHERE month_id = ? AND status = 'Active' AND due_date < ?`, [month.id, today()])) {
        const ch = challanRow(row, dueMap);
        if (ch.pay_status === 'Paid') continue;
        const key = `late:${row.id}`;
        if (db.get(`SELECT 1 FROM charges WHERE ref_key = ? AND status = 'Active'`, [key])) continue;
        const first = ch.snapshot.children[0];
        if (!first) continue;
        db.run(`INSERT INTO charges (session_id, month_id, period, student_id, kind, description, amount, ref_key)
          VALUES (?,?,?,?,?,?,?,?)`,
          [a.session_id, month.id, month.period, first.student_id, 'late', `Late fee - ${month.label}`, fee, key]);
        created++;
      }
      audit(db, ctx.user, 'late_fee', 'charges', month.id, { created });
      return { created };
    })
  };

  /** Re-checks every issued challan (of a session, a month or one family) and reissues the ones that are out of date. */
  methods['challans.refresh'] = (a, ctx) => db.tx(() => {
    const where = ["status = 'Active'"];
    const params = [];
    if (a.session_id) { where.push('session_id = ?'); params.push(a.session_id); }
    if (a.month_id) { where.push('month_id = ?'); params.push(a.month_id); }
    if (a.guardian_id) { where.push('guardian_id = ?'); params.push(a.guardian_id); }
    const pairs = db.all(`SELECT DISTINCT guardian_id, session_id, month_id FROM challans WHERE ${where.join(' AND ')}`, params);
    const total = { refreshed: 0, kept: 0, skipped: 0 };
    for (const p of pairs) {
      try {
        const r = methods['challans.generate']({ session_id: p.session_id, month_id: p.month_id, guardian_id: p.guardian_id }, ctx);
        total.refreshed += r.refreshed; total.kept += r.kept;
      } catch (_) { total.skipped++; } // e.g. a closed session: left as it is
    }
    return total;
  });

  return methods;
};
