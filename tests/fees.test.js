const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/core/db');
const { createApi } = require('../src/core/api');

async function setup() {
  const db = await openDb(null);
  const api = createApi(db);
  const admin = api.call('auth.setup', {
    school_name: 'Test School', full_name: 'Admin', username: 'admin', password: 'secret1', password_confirm: 'secret1'
  }).user;
  const call = (m, a) => api.call(m, a, admin);
  const s1 = call('sessions.create', { name: '2026-27', start_date: '2026-09-01', end_date: '2027-08-31' }).id;
  const cls = {};
  for (const n of ['One', 'Three', 'Five']) {
    cls[n] = call('classes.save', { session_id: s1, name: n }).id;
    call('sections.save', { class_id: cls[n], name: 'A' });
  }
  const heads = Object.fromEntries(call('heads.list').map((h) => [h.name, h.id]));
  call('structure.save', { session_id: s1, class_id: cls.Five, items: [
    { head_id: heads['Tuition Fee'], amount: 3000 }, { head_id: heads.Transport, amount: 1000 },
    { head_id: heads['Annual Charges'], amount: 500, month_no: 1 }] });
  call('structure.save', { session_id: s1, class_id: cls.Three, items: [{ head_id: heads['Tuition Fee'], amount: 2500 }] });
  call('structure.save', { session_id: s1, class_id: cls.One, items: [{ head_id: heads['Tuition Fee'], amount: 2000 }] });
  const months = call('sessions.months', { session_id: s1 });
  const mk = (name, class_id, g) => call('students.save', { name, session_id: s1, admission_date: '2026-08-15', class_id, section_id: call('classes.list', { session_id: s1 }).find((c) => c.id === class_id).sections[0].id, ...g });
  const first = mk('Ali Khan', cls.Five, { new_guardian: { name: 'Mr Khan', phone: '0300' } });
  const gid = call('students.get', { id: first.id }).guardian_id;
  const sara = mk('Sara Khan', cls.Three, { guardian_id: gid });
  const omar = mk('Omar Khan', cls.One, { guardian_id: gid });
  return { db, api, call, admin, s1, cls, heads, months, gid, ali: first.id, sara: sara.id, omar: omar.id };
}

test('generation is idempotent and applies discounts', async () => {
  const t = await setup();
  t.call('discounts.save', { session_id: t.s1, scope: 'student', student_id: t.ali, type: 'fixed', value: 300,
    head_id: t.heads['Tuition Fee'], reason: 'Merit' });
  const r1 = t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  // Ali: tuition+transport+annual (3) ; Sara 1 ; Omar 1
  assert.equal(r1.created, 5);
  const r2 = t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  assert.equal(r2.created, 0);
  const ali = t.call('students.get', { id: t.ali });
  const tuition = ali.charges.find((c) => c.description.startsWith('Tuition'));
  assert.equal(tuition.discount, 300);
  assert.equal(tuition.net, 2700);
  assert.equal(ali.due, 2700 + 1000 + 500);
  // annual is yearly in month 1 only
  const r3 = t.call('fees.generate', { session_id: t.s1, month_id: t.months[1].id });
  assert.equal(r3.created, 4);
});

test('discount never goes below zero and percent works after fixed', async () => {
  const t = await setup();
  t.call('discounts.save', { session_id: t.s1, scope: 'student', student_id: t.omar, type: 'fixed', value: 5000 });
  t.call('discounts.save', { session_id: t.s1, scope: 'guardian', guardian_id: t.gid, type: 'percent', value: 10, head_id: t.heads['Tuition Fee'] });
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  const omar = t.call('students.get', { id: t.omar });
  assert.equal(omar.due, 0); // fully discounted
  const sara = t.call('students.get', { id: t.sara });
  assert.equal(sara.due, 2250); // 2500 - 10%
});

test('family challan: 3 children, previous dues, one document', async () => {
  const t = await setup();
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id }); // Sep
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[1].id }); // Oct
  const g = t.call('challans.generate', { session_id: t.s1, month_id: t.months[1].id });
  assert.equal(g.created, 1);
  const again = t.call('challans.generate', { session_id: t.s1, month_id: t.months[1].id });
  assert.equal(again.created, 0);
  assert.equal(again.existing, 1);
  const c = t.call('challans.get', { id: g.ids[0] });
  assert.equal(c.snapshot.children.length, 3);
  const ali = c.snapshot.children.find((x) => x.name === 'Ali Khan');
  assert.equal(ali.lines.length, 2); // tuition + transport in Oct
  assert.equal(ali.prev.length, 3); // Sep tuition + transport + annual
  assert.equal(ali.prev_total, 4500);
  assert.equal(ali.subtotal, 4000 + 4500);
  // total = Oct (4000+2500+2000) + Sep (4500+2500+2000)
  assert.equal(c.snapshot.totals.total, 8500 + 9000);
  assert.equal(c.total, 17500);
  const html = t.call('challans.html', { id: c.id }).html;
  for (const n of ['Ali Khan', 'Sara Khan', 'Omar Khan', 'FC-2026-10-0001']) assert.ok(html.includes(n), n);
  assert.equal(c.pay_status, 'Unpaid');
});

test('payments: oldest first, partial, reversal, advance credit', async () => {
  const t = await setup();
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  const total = 4500 + 2500 + 2000;
  const ch = t.call('challans.generate', { session_id: t.s1, month_id: t.months[0].id }).ids[0];
  assert.equal(t.call('guardians.get', { id: t.gid }).due, total);

  const p = t.call('payments.collect', { guardian_id: t.gid, amount: 5000, challan_id: ch });
  assert.equal(p.allocated, 5000);
  assert.equal(t.call('guardians.get', { id: t.gid }).due, total - 5000);
  assert.equal(t.call('challans.get', { id: ch }).pay_status, 'Partial');

  t.call('payments.reverse', { id: p.id, reason: 'wrong entry' });
  assert.equal(t.call('guardians.get', { id: t.gid }).due, total);
  assert.equal(t.call('challans.get', { id: ch }).pay_status, 'Unpaid');
  assert.throws(() => t.call('payments.reverse', { id: p.id, reason: 'again' }), /already reversed/);

  const over = t.call('payments.collect', { guardian_id: t.gid, amount: total + 3000 });
  assert.equal(over.advance, 3000);
  assert.equal(t.call('challans.get', { id: ch }).pay_status, 'Paid');
  let g = t.call('guardians.get', { id: t.gid });
  assert.equal(g.due, 0);
  assert.equal(g.advance, 3000);

  // advance is used automatically when next month is generated
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[1].id });
  g = t.call('guardians.get', { id: t.gid });
  assert.equal(g.advance, 0);
  assert.equal(g.due, 4000 + 2500 + 2000 - 3000);

  const st = t.call('guardians.statement', { guardian_id: t.gid });
  assert.equal(st.balance, g.due - g.advance);
  const receipt = t.call('payments.html', { id: over.id }).html;
  assert.ok(receipt.includes('PAYMENT RECEIPT') && receipt.includes('Ali Khan'));
});

test('manual allocation per child and validation', async () => {
  const t = await setup();
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  const dues = t.call('payments.dues', { guardian_id: t.gid });
  const omar = dues.children.find((c) => c.name === 'Omar Khan');
  t.call('payments.collect', { guardian_id: t.gid, amount: 2000, allocations: [{ charge_id: omar.charges[0].id, amount: 2000 }] });
  assert.equal(t.call('students.get', { id: t.omar }).due, 0);
  assert.equal(t.call('students.get', { id: t.ali }).due, 4500);
  assert.throws(() => t.call('payments.collect', { guardian_id: t.gid, amount: 0 }), /at least 1/);
  assert.throws(() => t.call('payments.collect', { guardian_id: t.gid, amount: 10, allocations: [{ charge_id: omar.charges[0].id, amount: 10 }] }), /more than the amount due/);
});

test('late fee is added once to overdue unpaid challans', async () => {
  const t = await setup();
  t.call('settings.save', { late_fee_enabled: '1', late_fee_amount: '500' });
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  const g = t.call('challans.generate', { session_id: t.s1, month_id: t.months[0].id });
  const c = t.call('challans.get', { id: g.ids[0] });
  assert.equal(c.snapshot.totals.after_due_total, c.snapshot.totals.total + 500);
  const r = t.call('late.apply', { session_id: t.s1, month_id: t.months[0].id });
  assert.equal(r.created, 1); // due date (10 Sep 2026) is before today
  assert.equal(t.call('late.apply', { session_id: t.s1, month_id: t.months[0].id }).created, 0);
});

test('a discount is applied automatically: unpaid fees re-priced and the family challan reissued', async () => {
  const t = await setup();
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  const g = t.call('challans.generate', { session_id: t.s1, month_id: t.months[0].id });
  const saved = t.call('discounts.save', { session_id: t.s1, scope: 'student', student_id: t.sara, type: 'percent', value: 20 });
  assert.equal(saved.applied.updated, 1, 'no second button needed');
  assert.equal(saved.applied.challans_reissued, 1);
  assert.equal(t.call('challans.get', { id: g.ids[0] }).status, 'Void', 'the old challan is replaced');
  assert.equal(t.call('students.get', { id: t.sara }).due, 2000);
  const live = t.call('challans.list', { session_id: t.s1, month_id: t.months[0].id, status: 'Active' });
  assert.equal(live.length, 1);
  assert.equal(live[0].total, 4500 + 2000 + 2000);
  assert.equal(t.call('challans.get', { id: live[0].id }).snapshot.children.find((c) => c.name === 'Sara Khan').lines[0].discount, 500);
  assert.equal(t.call('challans.generate', { session_id: t.s1, month_id: t.months[0].id }).created, 0, 'nothing more to do');
  // ending the discount takes it away again, also automatically
  const ended = t.call('discounts.setStatus', { id: saved.id, status: 'Ended' });
  assert.equal(ended.applied.updated, 1);
  assert.equal(t.call('students.get', { id: t.sara }).due, 2500);
});

test('a child added later shows up on the family challan that was already issued', async () => {
  const t = await setup();
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  const g = t.call('challans.generate', { session_id: t.s1, month_id: t.months[0].id });
  const sec = t.call('classes.list', { session_id: t.s1 }).find((c) => c.id === t.cls.One).sections[0].id;
  const kid = t.call('students.save', { name: 'Late Joiner', session_id: t.s1, class_id: t.cls.One, section_id: sec, guardian_id: t.gid, admission_date: '2026-08-20' });
  assert.ok(kid.billed > 0, 'fees were created for the months the class already has');
  const live = t.call('challans.list', { session_id: t.s1, month_id: t.months[0].id, status: 'Active' });
  assert.equal(live.length, 1);
  assert.equal(t.call('challans.get', { id: g.ids[0] }).status, 'Void');
  const names = t.call('challans.get', { id: live[0].id }).snapshot.children.map((c) => c.name);
  assert.ok(names.includes('Late Joiner') && names.length === 4);
  // a challan that is up to date is left alone, even after a payment
  t.call('payments.collect', { guardian_id: t.gid, amount: 1000 });
  assert.equal(t.call('challans.generate', { session_id: t.s1, month_id: t.months[0].id }).created, 0);
});

test('delete a student with fee records; refused while received money is still counted', async () => {
  const t = await setup();
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  const g = t.call('challans.generate', { session_id: t.s1, month_id: t.months[0].id });
  t.call('payments.collect', { guardian_id: t.gid, amount: 3000 });
  assert.throws(() => t.call('students.remove', { id: t.omar }), /was received for Omar Khan/);
  const rev = t.call('payments.list', {})[0];
  t.call('payments.reverse', { id: rev.id, reason: 'test' });
  const out = t.call('students.remove', { id: t.omar });
  assert.ok(out.charges > 0);
  assert.throws(() => t.call('students.get', { id: t.omar }), /not found/);
  assert.equal(t.call('guardians.get', { id: t.gid }).students.length, 2);
  const live = t.call('challans.list', { session_id: t.s1, month_id: t.months[0].id, status: 'Active' });
  assert.equal(live.length, 1, 'family challan reissued without the deleted child');
  assert.deepEqual(t.call('challans.get', { id: live[0].id }).snapshot.children.map((c) => c.name).sort(), ['Ali Khan', 'Sara Khan']);
  assert.equal(t.call('challans.get', { id: g.ids[0] }).status, 'Void');
  assert.equal(t.call('guardians.statement', { guardian_id: t.gid }).balance, t.call('guardians.get', { id: t.gid }).due - t.call('guardians.get', { id: t.gid }).advance);
});

test('delete a whole family; refused while the family has received payments', async () => {
  const t = await setup();
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  t.call('challans.generate', { session_id: t.s1, month_id: t.months[0].id });
  const p = t.call('payments.collect', { guardian_id: t.gid, amount: 2000 });
  assert.throws(() => t.call('guardians.remove', { id: t.gid }), /received payment/);
  t.call('payments.reverse', { id: p.id, reason: 'mistake' });
  const out = t.call('guardians.remove', { id: t.gid });
  assert.equal(out.students, 3);
  assert.equal(t.call('students.list', { session_id: t.s1 }).length, 0);
  assert.throws(() => t.call('guardians.get', { id: t.gid }), /not found/);
  assert.equal(t.call('challans.list', { session_id: t.s1 }).length, 0);
  assert.equal(t.call('payments.list', {}).length, 0);
  assert.equal(t.call('dashboard.summary', { session_id: t.s1 }).pending_total, 0);
});

test('sibling auto discount applies from the second child', async () => {
  const t = await setup();
  t.call('settings.save', { sibling_discount_enabled: '1', sibling_discount_percent: '10' });
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  assert.equal(t.call('students.get', { id: t.ali }).due, 4500); // first child: none
  assert.equal(t.call('students.get', { id: t.sara }).due, 2250);
  assert.equal(t.call('students.get', { id: t.omar }).due, 1800);
});

test('promotion rules', async () => {
  const t = await setup();
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  const s2 = t.call('sessions.create', { name: '2027-28', start_date: '2027-09-01', end_date: '2028-08-31', copy_from_id: t.s1 }).id;
  const m2 = t.call('sessions.months', { session_id: s2 });
  const prev = t.call('promotion.preview', { from_session_id: t.s1, to_session_id: s2 });
  const items = prev.students.map((s) => ({ student_id: s.student_id, action: s.action, to_class_id: s.to_class_id, to_section_id: s.to_section_id }));
  const b = t.call('promotion.apply', { from_session_id: t.s1, to_session_id: s2, items });
  assert.equal(b.counts.Promote, 2);
  assert.equal(b.counts.Graduate, 1);
  // second apply for the same students must fail
  assert.throws(() => t.call('promotion.apply', { from_session_id: t.s1, to_session_id: s2, items }), /not active|already/);
  // dues of Sara (Three -> Five) travel; new session challan shows them as previous dues
  t.call('sessions.setStatus', { id: s2, status: 'Active' });
  t.call('fees.generate', { session_id: s2, month_id: m2[0].id });
  const ch = t.call('challans.generate', { session_id: s2, month_id: m2[0].id });
  const c = t.call('challans.get', { id: ch.ids[0] });
  const names = c.snapshot.children.map((x) => x.name).sort();
  assert.deepEqual(names, ['Ali Khan', 'Omar Khan', 'Sara Khan']);
  const ali = c.snapshot.children.find((x) => x.name === 'Ali Khan');
  assert.equal(ali.lines.length, 0); // graduated: no new fees
  assert.equal(ali.prev_total, 4500); // but his old dues stay
  const sara = c.snapshot.children.find((x) => x.name === 'Sara Khan');
  assert.equal(sara.class_name, 'Five');
  assert.equal(sara.prev_total, 2500);
  assert.equal(sara.lines.length, 3); // tuition + transport + annual (month 1)
  // cannot undo once fees exist in the new session
  assert.throws(() => t.call('promotion.undo', { batch_id: b.batch_id }), /Cannot undo/);
});

test('promotion undo restores everything when no fees yet', async () => {
  const t = await setup();
  const s2 = t.call('sessions.create', { name: '2027-28', start_date: '2027-09-01', end_date: '2028-08-31', copy_from_id: t.s1 }).id;
  const prev = t.call('promotion.preview', { from_session_id: t.s1, to_session_id: s2 });
  const items = prev.students.map((s) => ({ student_id: s.student_id, action: s.action, to_class_id: s.to_class_id, to_section_id: s.to_section_id }));
  const b = t.call('promotion.apply', { from_session_id: t.s1, to_session_id: s2, items });
  assert.equal(t.call('students.list', { session_id: s2 }).length, 2);
  t.call('promotion.undo', { batch_id: b.batch_id });
  assert.equal(t.call('students.list', { session_id: s2 }).length, 0);
  assert.equal(t.call('students.get', { id: t.ali }).status, 'Active');
  assert.equal(t.call('students.list', { session_id: t.s1, enrollment_status: 'Active' }).length, 3);
});

test('withdrawn student stops getting fees but dues remain', async () => {
  const t = await setup();
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  t.call('students.withdraw', { student_id: t.omar, session_id: t.s1, left_date: '2026-10-05' });
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[1].id }); // Oct: leaves in Oct => no charge
  assert.equal(t.call('students.get', { id: t.omar }).due, 2000);
  const g = t.call('challans.generate', { session_id: t.s1, month_id: t.months[1].id });
  const c = t.call('challans.get', { id: g.ids[0] });
  assert.ok(c.snapshot.children.some((x) => x.name === 'Omar Khan' && x.prev_total === 2000));
});

test('opening dues, closed session lock, permissions and reports', async () => {
  const t = await setup();
  const g2 = t.call('students.save', { name: 'Zed', session_id: t.s1, admission_date: '2026-08-15', class_id: t.cls.One, new_guardian: { name: 'Mr Zed' }, opening_dues: 1500 });
  assert.equal(t.call('students.get', { id: g2.id }).due, 1500);
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  const dd = t.call('reports.run', { name: 'defaulters' });
  assert.equal(dd.rows[0].due >= dd.rows[1].due, true);
  const cs = t.call('reports.run', { name: 'classSummary', params: { session_id: t.s1 } });
  assert.equal(cs.rows.length, 3);
  const dash = t.call('dashboard.summary', { session_id: t.s1 });
  assert.equal(dash.students, 4);
  assert.ok(t.call('reports.html', { name: 'defaulters' }).html.includes('Defaulters'));

  t.call('users.create', { username: 'staff', password: 'secret1', full_name: 'Staff', role: 'Staff' });
  const staff = t.call('auth.login', { username: 'staff', password: 'secret1' }).user;
  assert.throws(() => t.api.call('students.save', { name: 'x' }, staff), /permission/);
  assert.ok(t.api.call('payments.list', {}, staff) instanceof Array);
  assert.throws(() => t.api.call('payments.list', {}, null), /log in/);
  assert.throws(() => t.call('auth.login', { username: 'staff', password: 'wrong' }), /Invalid/);

  t.call('sessions.setStatus', { id: t.s1, status: 'Closed' });
  assert.throws(() => t.call('fees.generate', { session_id: t.s1, month_id: t.months[1].id }), /closed/);
  // dues still collectable in a closed session
  const p = t.call('payments.collect', { guardian_id: t.gid, amount: 1000 });
  assert.equal(p.allocated, 1000);
});

test('guardian merge keeps history', async () => {
  const t = await setup();
  t.call('fees.generate', { session_id: t.s1, month_id: t.months[0].id });
  const other = t.call('students.save', { name: 'Dup', session_id: t.s1, class_id: t.cls.One, new_guardian: { name: 'Mr Khan (dup)' } });
  const dupG = t.call('students.get', { id: other.id }).guardian_id;
  t.call('guardians.merge', { from_id: dupG, to_id: t.gid });
  assert.equal(t.call('guardians.get', { id: t.gid }).students.length, 4);
  assert.throws(() => t.call('guardians.get', { id: dupG }), /not found/);
});
