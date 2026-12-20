const {
  fail, reqText, reqInt, optText, audit, getSettings, today, periodFromDate, daysInMonth
} = require('../util');
const { chargesWithDue, applyAdvance, assertOpen, voidChallansForCharges } = require('../ledger');

const REASONS = ['Sibling', 'Staff Child', 'Merit', 'Poor / Zakat', 'Other'];

module.exports = (db) => {
  const monthsOf = (sessionId) => db.all('SELECT * FROM session_months WHERE session_id = ? ORDER BY month_no', [sessionId]);

  /**
   * Builds a function that prices one student's fee lines for one month.
   * Order: manual fixed discounts, then manual percent discounts, then the automatic sibling percent.
   * A charge can never go below zero. A fixed discount on "all heads" is spent across the lines in order.
   */
  function discountEngine(sessionId) {
    const settings = getSettings(db);
    const discounts = db.all(`SELECT * FROM discounts WHERE session_id = ? AND status = 'Active' ORDER BY id`, [sessionId]);
    const heads = new Map(db.all('SELECT * FROM fee_heads').map((h) => [h.id, h]));
    const kids = new Map(); // guardian -> student ids (enrolled, not left), oldest first
    for (const r of db.all(`
      SELECT s.id, s.guardian_id FROM enrollments e JOIN students s ON s.id = e.student_id
      WHERE e.session_id = ? AND e.left_date IS NULL ORDER BY s.id`, [sessionId])) {
      if (!kids.has(r.guardian_id)) kids.set(r.guardian_id, []);
      kids.get(r.guardian_id).push(r.id);
    }
    const sibOn = settings.sibling_discount_enabled === '1';
    const sibPct = Number(settings.sibling_discount_percent) || 0;

    return function price({ student_id, guardian_id, class_id, month_no, lines }) {
      const net = lines.map((l) => l.amount);
      const notes = lines.map(() => new Set());
      const applies = (d) => {
        if (d.scope === 'student' && d.student_id !== student_id) return false;
        if (d.scope === 'guardian' && d.guardian_id !== guardian_id) return false;
        if (d.scope === 'class' && d.class_id !== class_id) return false;
        if (d.from_month_no && month_no < d.from_month_no) return false;
        if (d.to_month_no && month_no > d.to_month_no) return false;
        return true;
      };
      const mine = discounts.filter(applies);
      for (const d of mine.filter((x) => x.type === 'fixed')) {
        let left = d.value;
        lines.forEach((l, i) => {
          if (left <= 0 || (d.head_id && l.head_id !== d.head_id)) return;
          const take = Math.min(left, net[i]);
          if (take > 0) { net[i] -= take; left -= take; notes[i].add(d.reason); }
        });
      }
      for (const d of mine.filter((x) => x.type === 'percent')) {
        lines.forEach((l, i) => {
          if (d.head_id && l.head_id !== d.head_id) return;
          const cut = Math.min(net[i], Math.round((net[i] * d.value) / 100));
          if (cut > 0) { net[i] -= cut; notes[i].add(d.reason); }
        });
      }
      if (sibOn && sibPct > 0) {
        const idx = (kids.get(guardian_id) || []).indexOf(student_id);
        if (idx >= 1) {
          lines.forEach((l, i) => {
            const h = heads.get(l.head_id);
            if (!h || !h.sibling_eligible) return;
            const cut = Math.min(net[i], Math.round((net[i] * sibPct) / 100));
            if (cut > 0) { net[i] -= cut; notes[i].add('Sibling'); }
          });
        }
      }
      return lines.map((l, i) => ({
        discount: l.amount - net[i],
        note: notes[i].size ? [...notes[i]].join(', ') : null
      }));
    };
  }

  return {
    // ---------------- fee heads ----------------
    'heads.list': () => db.all(`
      SELECT h.*, (SELECT COUNT(*) FROM fee_structure f WHERE f.head_id = h.id) AS used
      FROM fee_heads h ORDER BY h.active DESC, h.kind, h.name`),

    'heads.save': (a, ctx) => {
      const name = reqText(a.name, 'Fee head name');
      if (!['monthly', 'one-time', 'yearly'].includes(a.kind)) fail('Choose how often this fee is charged');
      const sib = a.sibling_eligible ? 1 : 0;
      const active = a.active === false || a.active === 0 ? 0 : 1;
      if (a.id) {
        if (db.get('SELECT 1 FROM fee_heads WHERE name = ? AND id <> ?', [name, a.id])) fail('Name already exists');
        db.run('UPDATE fee_heads SET name=?, kind=?, sibling_eligible=?, active=? WHERE id=?', [name, a.kind, sib, active, a.id]);
        audit(db, ctx.user, 'update', 'fee_heads', a.id, { name });
        return { id: a.id };
      }
      if (db.get('SELECT 1 FROM fee_heads WHERE name = ?', [name])) fail('Name already exists');
      const r = db.run('INSERT INTO fee_heads (name, kind, sibling_eligible, active) VALUES (?,?,?,?)', [name, a.kind, sib, active]);
      audit(db, ctx.user, 'create', 'fee_heads', r.lastId, { name });
      return { id: r.lastId };
    },

    'heads.remove': (a, ctx) => {
      if (db.value('SELECT COUNT(*) FROM fee_structure WHERE head_id = ?', [a.id]) ||
          db.value('SELECT COUNT(*) FROM charges WHERE head_id = ?', [a.id])) {
        fail('This fee head is in use. Deactivate it instead.');
      }
      db.run('DELETE FROM fee_heads WHERE id = ?', [a.id]);
      audit(db, ctx.user, 'delete', 'fee_heads', a.id);
      return { ok: true };
    },

    // ---------------- fee structure ----------------
    'structure.get': (a) => {
      const items = db.all(`
        SELECT f.*, h.name AS head_name, h.kind FROM fee_structure f JOIN fee_heads h ON h.id = f.head_id
        WHERE f.session_id = ? AND f.class_id = ? ORDER BY h.kind, h.name`, [a.session_id, a.class_id]);
      return { items, monthly_total: items.filter((i) => i.kind === 'monthly').reduce((n, i) => n + i.amount, 0) };
    },

    'structure.save': (a, ctx) => db.tx(() => {
      assertOpen(db, a.session_id);
      if (!db.get('SELECT 1 FROM classes WHERE id = ? AND session_id = ?', [a.class_id, a.session_id])) fail('Class not found');
      const maxMonth = monthsOf(a.session_id).length;
      const seen = new Set();
      db.run('DELETE FROM fee_structure WHERE session_id = ? AND class_id = ?', [a.session_id, a.class_id]);
      for (const it of a.items || []) {
        if (it.amount === '' || it.amount == null) continue;
        const head = db.get('SELECT * FROM fee_heads WHERE id = ?', [it.head_id]);
        if (!head) fail('Fee head not found');
        if (seen.has(head.id)) fail(`${head.name} is listed twice`);
        seen.add(head.id);
        const amount = reqInt(it.amount, `${head.name} amount`);
        const month = it.month_no ? reqInt(it.month_no, 'Month', { min: 1 }) : 1;
        if (month > maxMonth) fail('Month is outside the session');
        db.run('INSERT INTO fee_structure (session_id, class_id, head_id, amount, month_no) VALUES (?,?,?,?,?)',
          [a.session_id, a.class_id, head.id, amount, month]);
      }
      audit(db, ctx.user, 'save', 'fee_structure', a.class_id, { session_id: a.session_id, lines: seen.size });
      return { ok: true };
    }),

    'structure.copy': (a, ctx) => db.tx(() => {
      assertOpen(db, a.session_id);
      const src = db.all('SELECT * FROM fee_structure WHERE session_id = ? AND class_id = ?', [a.session_id, a.from_class_id]);
      for (const cid of a.to_class_ids || []) {
        if (cid === a.from_class_id) continue;
        db.run('DELETE FROM fee_structure WHERE session_id = ? AND class_id = ?', [a.session_id, cid]);
        for (const f of src) {
          db.run('INSERT INTO fee_structure (session_id, class_id, head_id, amount, month_no) VALUES (?,?,?,?,?)',
            [a.session_id, cid, f.head_id, f.amount, f.month_no]);
        }
      }
      audit(db, ctx.user, 'copy', 'fee_structure', a.from_class_id, { to: a.to_class_ids });
      return { ok: true };
    }),

    // ---------------- discounts ----------------
    'discounts.reasons': () => REASONS,

    'discounts.list': (a) => db.all(`
      SELECT d.*, s.name AS student_name, s.student_code, g.name AS guardian_name, c.name AS class_name, h.name AS head_name,
             fm.label AS from_label, tm.label AS to_label
      FROM discounts d
      LEFT JOIN students s ON s.id = d.student_id
      LEFT JOIN guardians g ON g.id = d.guardian_id
      LEFT JOIN classes c ON c.id = d.class_id
      LEFT JOIN fee_heads h ON h.id = d.head_id
      LEFT JOIN session_months fm ON fm.session_id = d.session_id AND fm.month_no = d.from_month_no
      LEFT JOIN session_months tm ON tm.session_id = d.session_id AND tm.month_no = d.to_month_no
      WHERE d.session_id = ? ORDER BY d.status, d.id DESC`, [a.session_id]),

    'discounts.save': (a, ctx) => db.tx(() => {
      assertOpen(db, a.session_id);
      if (!['student', 'guardian', 'class'].includes(a.scope)) fail('Choose who the discount applies to');
      if (!['fixed', 'percent'].includes(a.type)) fail('Choose fixed or percent');
      const value = reqInt(a.value, 'Discount value', { min: 1 });
      if (a.type === 'percent' && value > 100) fail('Percent cannot exceed 100');
      const max = monthsOf(a.session_id).length;
      const from = a.from_month_no ? Number(a.from_month_no) : null;
      const to = a.to_month_no ? Number(a.to_month_no) : null;
      if ((from && (from < 1 || from > max)) || (to && (to < 1 || to > max))) fail('Months must be inside the session');
      if (from && to && from > to) fail('"From month" must not be after "To month"');
      const reason = REASONS.includes(a.reason) ? a.reason : 'Other';
      const row = {
        student_id: a.scope === 'student' ? Number(a.student_id) || null : null,
        guardian_id: a.scope === 'guardian' ? Number(a.guardian_id) || null : null,
        class_id: a.scope === 'class' ? Number(a.class_id) || null : null
      };
      if (!row[`${a.scope}_id`]) fail(`Choose the ${a.scope}`);
      if (a.scope === 'class' && !db.get('SELECT 1 FROM classes WHERE id = ? AND session_id = ?', [row.class_id, a.session_id])) {
        fail('Class does not belong to this session');
      }
      const args = [a.session_id, a.scope, row.student_id, row.guardian_id, row.class_id, a.head_id ? Number(a.head_id) : null,
        a.type, value, from, to, reason, optText(a.note)];
      if (a.id) {
        db.run(`UPDATE discounts SET session_id=?, scope=?, student_id=?, guardian_id=?, class_id=?, head_id=?, type=?, value=?,
                from_month_no=?, to_month_no=?, reason=?, note=? WHERE id=?`, [...args, a.id]);
        audit(db, ctx.user, 'update', 'discounts', a.id, { scope: a.scope, type: a.type, value });
        return { id: a.id };
      }
      const r = db.run(`INSERT INTO discounts (session_id, scope, student_id, guardian_id, class_id, head_id, type, value,
        from_month_no, to_month_no, reason, note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, args);
      audit(db, ctx.user, 'create', 'discounts', r.lastId, { scope: a.scope, type: a.type, value, reason });
      return { id: r.lastId };
    }),

    'discounts.setStatus': (a, ctx) => {
      if (!['Active', 'Ended'].includes(a.status)) fail('Invalid status');
      db.run('UPDATE discounts SET status = ? WHERE id = ?', [a.status, a.id]);
      audit(db, ctx.user, 'status', 'discounts', a.id, { status: a.status });
      return { ok: true };
    },

    // ---------------- fee generation ----------------
    'fees.generate': (a, ctx) => db.tx(() => {
      const session = assertOpen(db, a.session_id);
      const month = db.get('SELECT * FROM session_months WHERE id = ? AND session_id = ?', [a.month_id, a.session_id]);
      if (!month) fail('Choose a month of this session');
      const settings = getSettings(db);
      const price = discountEngine(a.session_id);
      const params = [a.session_id];
      let classFilter = '';
      if (a.class_id) { classFilter = 'AND e.class_id = ?'; params.push(a.class_id); }
      const enrolls = db.all(`
        SELECT e.*, s.guardian_id, s.admission_date, s.name AS student_name
        FROM enrollments e JOIN students s ON s.id = e.student_id
        WHERE e.session_id = ? ${classFilter} ORDER BY e.class_id, e.roll_no, s.id`, params);

      const structure = new Map();
      for (const f of db.all(`SELECT f.*, h.name AS head_name, h.kind FROM fee_structure f
        JOIN fee_heads h ON h.id = f.head_id WHERE f.session_id = ? AND h.active = 1 ORDER BY h.kind, h.name`, [a.session_id])) {
        if (!structure.has(f.class_id)) structure.set(f.class_id, []);
        structure.get(f.class_id).push(f);
      }

      let created = 0, skipped = 0, total = 0, discounted = 0, students = 0;
      const noStructure = new Set();
      const guardians = new Set();
      for (const e of enrolls) {
        if (e.left_date && periodFromDate(e.left_date) <= month.period) continue;
        const admP = periodFromDate(e.admission_date);
        if (admP > month.period) continue;
        const items = structure.get(e.class_id);
        if (!items || !items.length) {
          noStructure.add(db.value('SELECT name FROM classes WHERE id = ?', [e.class_id]));
          continue;
        }
        const lines = [];
        for (const f of items) {
          let key;
          if (f.kind === 'monthly') key = `fee:${f.head_id}:${month.id}`;
          else if (f.kind === 'yearly') {
            if (f.month_no !== month.month_no) continue;
            key = `fee:${f.head_id}:${month.id}`;
          } else key = `fee:${f.head_id}:once`;
          if (db.get(`SELECT 1 FROM charges WHERE student_id = ? AND session_id = ? AND ref_key = ? AND status = 'Active'`,
            [e.student_id, a.session_id, key])) { skipped++; continue; }
          let amount = f.amount;
          if (settings.prorate_first_month === '1' && f.kind === 'monthly' && admP === month.period) {
            const day = Number(e.admission_date.slice(8, 10));
            const dim = daysInMonth(month.year, month.month);
            if (day > 1) amount = Math.round((amount * (dim - day + 1)) / dim);
          }
          if (amount <= 0) continue;
          lines.push({ head_id: f.head_id, amount, key, label: f.head_name, kind: f.kind });
        }
        if (!lines.length) continue;
        const priced = price({
          student_id: e.student_id, guardian_id: e.guardian_id, class_id: e.class_id,
          month_no: month.month_no, lines
        });
        lines.forEach((l, i) => {
          const desc = l.kind === 'one-time' ? l.label : `${l.label} - ${month.label}`;
          db.run(`INSERT INTO charges (session_id, month_id, period, student_id, head_id, kind, description, amount,
                  discount, discount_note, ref_key) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
            [a.session_id, month.id, month.period, e.student_id, l.head_id, 'fee', desc, l.amount,
              priced[i].discount, priced[i].note, l.key]);
          created++; total += l.amount; discounted += priced[i].discount;
        });
        students++;
        guardians.add(e.guardian_id);
      }
      for (const g of guardians) applyAdvance(db, g);
      audit(db, ctx.user, 'generate', 'charges', month.id, { session: session.name, month: month.label, created });
      return { created, skipped, students, total, discounted, classes_without_structure: [...noStructure] };
    }),

    // Re-prices unpaid fee charges after a discount change and voids the challans that contained them.
    'fees.recalculate': (a, ctx) => db.tx(() => {
      assertOpen(db, a.session_id);
      const price = discountEngine(a.session_id);
      const where = ['c.session_id = ?', `c.kind = 'fee'`];
      const params = [a.session_id];
      if (a.month_id) { where.push('c.month_id = ?'); params.push(a.month_id); }
      const rows = chargesWithDue(db, where.join(' AND '), params);
      const monthNo = new Map(db.all('SELECT id, month_no FROM session_months WHERE session_id = ?', [a.session_id]).map((m) => [m.id, m.month_no]));
      const groups = new Map();
      for (const c of rows) {
        const k = `${c.student_id}:${c.month_id}`;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(c);
      }
      let updated = 0, locked = 0;
      const changed = [];
      for (const list of groups.values()) {
        const open = list.filter((c) => c.paid === 0);
        locked += list.length - open.length;
        if (!open.length) continue;
        const e = db.get('SELECT * FROM enrollments WHERE student_id = ? AND session_id = ?', [open[0].student_id, a.session_id]);
        if (!e) continue;
        const priced = price({
          student_id: open[0].student_id, guardian_id: open[0].guardian_id, class_id: e.class_id,
          month_no: monthNo.get(open[0].month_id),
          lines: open.map((c) => ({ head_id: c.head_id, amount: c.amount }))
        });
        open.forEach((c, i) => {
          if (priced[i].discount !== c.discount || (priced[i].note || null) !== (c.discount_note || null)) {
            db.run('UPDATE charges SET discount = ?, discount_note = ? WHERE id = ?', [priced[i].discount, priced[i].note, c.id]);
            changed.push(c.id); updated++;
          }
        });
      }
      const voided = a.keep_challans ? 0 : voidChallansForCharges(db, changed, 'Discount recalculated');
      audit(db, ctx.user, 'recalculate', 'charges', a.month_id || null, { updated, voided });
      return { updated, locked, challans_voided: voided };
    }),

    // ---------------- manual charges ----------------
    'charges.add': (a, ctx) => db.tx(() => {
      assertOpen(db, a.session_id);
      const month = db.get('SELECT * FROM session_months WHERE id = ? AND session_id = ?', [a.month_id, a.session_id]);
      if (!month) fail('Choose a month');
      const s = db.get('SELECT * FROM students WHERE id = ?', [a.student_id]);
      if (!s) fail('Student not found');
      const amount = reqInt(a.amount, 'Amount', { min: 1 });
      const r = db.run(`INSERT INTO charges (session_id, month_id, period, student_id, head_id, kind, description, amount)
        VALUES (?,?,?,?,?,?,?,?)`,
        [a.session_id, month.id, month.period, s.id, a.head_id ? Number(a.head_id) : null, 'adjustment',
          reqText(a.description, 'Description'), amount]);
      applyAdvance(db, s.guardian_id);
      audit(db, ctx.user, 'create', 'charges', r.lastId, { student_id: s.id, amount });
      return { id: r.lastId };
    }),

    'charges.void': (a, ctx) => db.tx(() => {
      const c = chargesWithDue(db, 'c.id = ?', [a.id])[0];
      if (!c) fail('Charge not found');
      if (c.paid > 0) fail('This charge has payments. Reverse the payment first.');
      db.run(`UPDATE charges SET status = 'Void', void_reason = ? WHERE id = ?`, [reqText(a.reason, 'Reason'), c.id]);
      const voided = voidChallansForCharges(db, [c.id], 'Charge voided');
      audit(db, ctx.user, 'void', 'charges', c.id, { reason: a.reason, challans_voided: voided });
      return { ok: true, challans_voided: voided };
    })
  };
};
