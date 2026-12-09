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
