// Single entry point: api.call(method, args, user). Used by Electron IPC and by the tests.
const { AppError, audit } = require('./util');

const STAFF_ALLOWED = new Set([
  'auth.changePassword', 'dashboard.summary', 'settings.get', 'sessions.list', 'sessions.months', 'classes.list',
  'guardians.list', 'guardians.get', 'guardians.statement', 'guardians.statementHtml', 'students.list', 'students.get',
  'challans.generate', 'challans.list', 'challans.get', 'challans.html', 'payments.methods', 'payments.dues', 'challans.byCode', 'proofs.list', 'proofs.pending', 'proofs.add', 'proofs.verify', 'proofs.reject',
  'payments.collect', 'payments.list', 'payments.get', 'payments.html', 'heads.list', 'discounts.reasons'
]);
const PUBLIC = new Set(['auth.status', 'auth.setup', 'auth.login']);

function createApi(db) {
  const methods = Object.assign({},
    require('./services/system')(db),
    require('./services/academic')(db),
    require('./services/people')(db),
    require('./services/fees')(db),
    require('./services/billing')(db),
    require('./services/reports')(db),
    require('./services/expenses')(db));
  Object.assign(methods, require('./services/proofs')(db, methods));

  // ---- automatic follow-ups, so nobody has to remember a second button ----
  const raw = { ...methods };
  /** Re-prices unpaid fees and reissues the challans that changed. */
  methods['fees.recalculate'] = (a, ctx) => {
    const r = raw['fees.recalculate']({ ...a, keep_challans: true }, ctx);
    const re = methods['challans.refresh']({ session_id: a.session_id, month_id: a.month_id }, ctx);
    return { ...r, challans_reissued: re.refreshed, challans_kept: re.kept };
  };
  for (const name of ['discounts.save', 'discounts.setStatus']) {
    methods[name] = (a, ctx) => {
      const out = raw[name](a, ctx);
      const sid = a.session_id || db.value('SELECT session_id FROM discounts WHERE id = ?', [a.id]);
      return { ...out, applied: methods['fees.recalculate']({ session_id: sid }, ctx) };
    };
  }
  /** A new child is billed for the months that already have fees in the class, and the family's challans are updated. */
  methods['students.save'] = (a, ctx) => {
    const out = raw['students.save'](a, ctx);
    if (!a.id && out.id) {
      const st = db.get('SELECT s.guardian_id, e.session_id, e.class_id FROM students s JOIN enrollments e ON e.student_id = s.id WHERE s.id = ? ORDER BY e.id DESC LIMIT 1', [out.id]);
      const months = db.all(`SELECT m.id FROM session_months m WHERE m.session_id = ? AND EXISTS (
        SELECT 1 FROM charges c JOIN enrollments e ON e.student_id = c.student_id AND e.session_id = m.session_id
        WHERE c.month_id = m.id AND c.kind = 'fee' AND c.status = 'Active' AND e.class_id = ?)`, [st.session_id, st.class_id]);
      let billed = 0;
      for (const m of months) {
        try { billed += methods['fees.generate']({ session_id: st.session_id, month_id: m.id, class_id: st.class_id }, ctx).created; } catch (_) { /* closed session */ }
      }
      methods['challans.refresh']({ guardian_id: st.guardian_id }, ctx);
      out.billed = billed;
    }
    return out;
  };
  methods['students.remove'] = (a, ctx) => {
    const out = raw['students.remove'](a, ctx);
    methods['challans.refresh']({ guardian_id: out.guardian_id }, ctx);
    return out;
  };

  const loadSample = (ctx) => require('./sample').load((m, a) => methods[m](a || {}, ctx));
  methods['sample.load'] = (a, ctx) => { const r = loadSample(ctx); audit(db, ctx.user, 'sample', null, r); return r; };

  function call(method, args, user) {
    const fn = methods[method];
    if (!fn) throw new AppError(`Unknown action: ${method}`);
    if (!PUBLIC.has(method)) {
      if (!user) throw new AppError('Please log in first');
      if (user.role !== 'Admin' && !STAFF_ALLOWED.has(method)) {
        throw new AppError('You do not have permission to do this');
      }
    }
    return db.tx(() => {
      const out = fn(args || {}, { user });
      if (method === 'auth.setup' && args && args.load_sample) loadSample({ user: out.user });
      return out;
    });
  }
  return { call, methods: Object.keys(methods) };
}

module.exports = { createApi };
