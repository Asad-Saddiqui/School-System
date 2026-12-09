const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/core/db');
const { createApi } = require('../src/core/api');

async function demo() {
  const db = await openDb(null);
  const api = createApi(db);
  const { user } = api.call('auth.setup', { school_name: 'Demo', full_name: 'A', username: 'a', password: 'secret1', password_confirm: 'secret1', load_sample: true });
  return { db, api, user, call: (m, a, u = user) => api.call(m, a, u) };
}

test('expenses: add, edit, void, vouchers and totals', async () => {
  const t = await demo();
  const heads = t.call('expense.heads');
  assert.ok(heads.length >= 10);
  const e = t.call('expenses.save', { spent_on: '2026-12-02', head_id: heads[0].id, amount: 1500, paid_to: 'Shop', method: 'Cash' });
  assert.match(e.voucher_no, /^EV-2026-\d{5}$/);
  const before = t.call('expenses.list', { from: '2026-12-01', to: '2026-12-31' });
  t.call('expenses.save', { id: e.id, spent_on: '2026-12-02', head_id: heads[0].id, amount: 1800, method: 'Bank' });
  assert.equal(t.call('expenses.list', { q: e.voucher_no })[0].amount, 1800);
  assert.throws(() => t.call('expenses.save', { head_id: heads[0].id, amount: 0 }), /at least 1/);
  assert.throws(() => t.call('expenses.save', { head_id: 99999, amount: 5 }), /Choose a category/);
  t.call('expenses.void', { id: e.id, reason: 'duplicate' });
  assert.equal(t.call('expenses.list', { status: 'Active', from: '2026-12-01', to: '2026-12-31' }).length, before.length - 1);
  assert.throws(() => t.call('expenses.save', { id: e.id, head_id: heads[0].id, amount: 5 }), /void expense/);
  assert.ok(t.call('expenses.html', { id: e.id }).html.includes('EXPENSE VOUCHER'));
  assert.throws(() => t.call('expense.headRemove', { id: heads.find((h) => h.uses > 0).id }), /has expenses/);
});

test('dashboard: cash flow adds up and staff cannot see expenses', async () => {
  const t = await demo();
  const s = t.call('sessions.list').find((x) => x.name === '2026-27');
  const d = t.call('dashboard.summary', { session_id: s.id });
  assert.ok(d.expense > 0 && d.income > 0);
  assert.equal(d.months.reduce((n, m) => n + m.income, 0), d.income);
  assert.equal(d.months.reduce((n, m) => n + m.expense, 0), d.expense);
  assert.equal(d.expenseByHead.reduce((n, x) => n + x.value, 0), d.expense);
  assert.equal(d.methods.reduce((n, x) => n + x.value, 0), d.income);
  assert.equal(d.days.length, 30);
  assert.ok(d.feeStatus && d.feeStatus.paid.n + d.feeStatus.partial.n + d.feeStatus.unpaid.n > 0);
  assert.equal(d.byClass.reduce((n, x) => n + x.value, 0), d.students);
  assert.ok(d.topDefaulters.length > 0);

  t.call('users.create', { username: 'staff', password: 'secret1', full_name: 'S', role: 'Staff' });
  const staff = t.call('auth.login', { username: 'staff', password: 'secret1' }).user;
  const sd = t.api.call('dashboard.summary', { session_id: s.id }, staff);
  assert.equal(sd.show_expenses, false);
  assert.equal(sd.expense, 0);
  assert.equal(sd.expenseByHead.length, 0);
  assert.throws(() => t.api.call('expenses.list', {}, staff), /permission/);
});

test('several admins can exist, last login is tracked, and the last active admin is protected', async () => {
  const t = await demo();
  t.call('users.create', { username: 'admin2', password: 'secret1', full_name: 'Second Admin', role: 'Admin' });
  t.call('users.create', { username: 'admin3', password: 'secret1', full_name: 'Third Admin', role: 'Admin' });
  const a2 = t.call('auth.login', { username: 'admin2', password: 'secret1' }).user;
  assert.equal(a2.role, 'Admin');
  const list = t.call('users.list');
  assert.equal(list.filter((u) => u.role === 'Admin').length, 3);
  assert.ok(list.find((u) => u.username === 'admin2').last_login);
  const all = list.filter((u) => u.role === 'Admin');
  for (const u of all.slice(1)) t.call('users.update', { id: u.id, full_name: u.full_name, role: 'Admin', status: 'Inactive' });
  assert.throws(() => t.call('users.update', { id: all[0].id, role: 'Staff' }), /At least one active Admin/);
});
