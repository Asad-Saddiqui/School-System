const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb, DB, loadSql } = require('../src/core/db');
const { SCHEMA } = require('../src/core/schema');
const { createApi } = require('../src/core/api');

async function demo() {
  const db = await openDb(null);
  const api = createApi(db);
  const { user } = api.call('auth.setup', { school_name: 'Demo', full_name: 'A', username: 'a', password: 'secret1', password_confirm: 'secret1', load_sample: true });
  const call = (m, a, u = user) => api.call(m, a, u);
  const s = call('sessions.list').find((x) => x.name === '2026-27');
  const months = call('sessions.months', { session_id: s.id });
  return { db, api, call, user, s, months };
}

test('every challan has a unique bank code and the printout shows it without any PAID stamp', async () => {
  const t = await demo();
  const list = t.call('challans.list', { session_id: t.s.id });
  const codes = list.map((c) => c.code);
  assert.ok(codes.length >= 6);
  assert.equal(new Set(codes).size, codes.length);
  for (const c of codes) assert.match(c, /^[2-9A-HJ-NP-Z]{10}$/);
  const paid = list.find((c) => c.pay_status === 'Paid');
  const html = t.call('challans.html', { ids: list.map((c) => c.id) }).html;
  assert.ok(html.includes(`${list[0].code.slice(0, 4)}-${list[0].code.slice(4, 8)}-${list[0].code.slice(8)}`));
  assert.ok(!html.includes('<svg') && !/barcode|qr/i.test(html), 'only a plain code, no barcode / QR');
  assert.ok(!/>PAID<|PARTIALLY PAID/.test(html), 'no paid stamp on a challan');
  assert.ok(paid, 'sample has a paid challan to prove the point');
});

test('bank proof: upload, verify posts the payment against that challan, double use is blocked', async () => {
  const t = await demo();
  const open = t.call('challans.list', { session_id: t.s.id, pay: 'Unpaid' })[0];
  const before = t.call('guardians.get', { id: open.guardian_id }).due;
  const found = t.call('challans.byCode', { code: ` ${open.code.slice(0, 4).toLowerCase()}-${open.code.slice(4)} ` });
  assert.equal(found.id, open.id);

  const proof = t.call('proofs.add', { challan_id: open.id, stored_name: 'a'.repeat(24) + '.png', original_name: 'slip.png', mime: 'image/png', bank_ref: 'SLIP-1', deposit_date: '2026-12-05' });
  assert.equal(t.call('challans.list', { session_id: t.s.id }).find((c) => c.id === open.id).proof_status, 'Pending');
  assert.equal(t.call('challans.get', { id: open.id }).pay_status, 'Unpaid'); // nothing is paid before verification

  const r = t.call('proofs.verify', { id: proof.id, amount: open.total });
  assert.ok(r.receipt_no);
  assert.equal(t.call('challans.get', { id: open.id }).pay_status, 'Paid');
  assert.equal(t.call('guardians.get', { id: open.guardian_id }).due, before - open.total);
  const pay = t.call('payments.get', { id: r.id });
  assert.equal(pay.method, 'Bank');
  assert.equal(pay.reference, 'SLIP-1');
  assert.equal(pay.paid_on, '2026-12-05');
  assert.throws(() => t.call('proofs.verify', { id: proof.id }), /already verified/);

  // same bank slip number cannot verify a second challan
  const other = t.call('challans.list', { session_id: t.s.id, pay: 'Unpaid' })[0];
  const p2 = t.call('proofs.add', { challan_id: other.id, stored_name: 'b'.repeat(24) + '.pdf', original_name: 'slip.pdf', mime: 'application/pdf', bank_ref: 'slip-1' });
  assert.throws(() => t.call('proofs.verify', { id: p2.id, amount: other.total }), /already used/);
  t.call('proofs.reject', { id: p2.id, reason: 'Blurry photo' });
  assert.equal(t.call('proofs.list', { challan_id: other.id })[0].status, 'Rejected');
  assert.throws(() => t.call('proofs.verify', { id: p2.id }), /already rejected/);
  assert.equal(t.call('proofs.pending').length, 0);
});

test('proof rules: file name is validated, void challans refuse proofs, staff may verify, overpayment becomes credit', async () => {
  const t = await demo();
  const open = t.call('challans.list', { session_id: t.s.id, pay: 'Unpaid' })[0];
  assert.throws(() => t.call('proofs.add', { challan_id: open.id, stored_name: '../../etc/passwd', original_name: 'x', mime: 'image/png' }), /Choose the file again/);
  t.call('users.create', { username: 'staff', password: 'secret1', full_name: 'S', role: 'Staff' });
  const staff = t.call('auth.login', { username: 'staff', password: 'secret1' }).user;
  const pr = t.api.call('proofs.add', { challan_id: open.id, stored_name: 'c'.repeat(24) + '.jpg', original_name: 'p.jpg', mime: 'image/jpeg', amount: open.total + 1000 }, staff);
  const r = t.api.call('proofs.verify', { id: pr.id }, staff);
  assert.equal(r.advance, 0); // the extra 1000 went to the family's other dues automatically
  assert.throws(() => t.api.call('proofs.remove', { id: pr.id }, staff), /permission/);
  assert.throws(() => t.call('proofs.remove', { id: pr.id }), /verified proof/);

  const another = t.call('challans.list', { session_id: t.s.id, pay: 'Unpaid' })[0];
  t.call('challans.void', { id: another.id, reason: 'test' });
  assert.throws(() => t.call('proofs.add', { challan_id: another.id, stored_name: 'd'.repeat(24) + '.png', original_name: 'x', mime: 'image/png' }), /void/);
});

test('databases from the previous version get codes for their old challans', async () => {
  const SQL = await loadSql();
  const old = new DB(SQL, null, null);
  old.raw.exec(SCHEMA);
  old.raw.run('PRAGMA user_version = 1');
  old.raw.run("INSERT INTO guardians (name) VALUES ('G')");
  old.raw.run("INSERT INTO sessions (name, start_date, end_date) VALUES ('s','2026-09-01','2027-08-31')");
  old.raw.run("INSERT INTO session_months (session_id, month_no, year, month, period, label) VALUES (1,1,2026,9,202609,'September 2026')");
  old.raw.run(`INSERT INTO challans (challan_no, guardian_id, session_id, month_id, issue_date, due_date, total, snapshot) VALUES ('FC-1',1,1,1,'2026-09-01','2026-09-10',0,'{}')`);
  const data = old.raw.export();
  const db = await openDb(null).then(async () => { const d = new DB(SQL, null, data); require('../src/core/db').migrate && 0; return d; });
  // reopen through the real migration path
  const fs = require('fs'); const os = require('os'); const path = require('path');
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mig-')), 'school.db');
  fs.writeFileSync(f, Buffer.from(data));
  const migrated = await openDb(f);
  assert.equal(migrated.value('PRAGMA user_version'), 3);
  assert.match(migrated.value('SELECT code FROM challans WHERE id = 1'), /^[2-9A-HJ-NP-Z]{10}$/);
  void db;
});
