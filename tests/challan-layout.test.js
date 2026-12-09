const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb } = require('../src/core/db');
const { createApi } = require('../src/core/api');

async function demo() {
  const db = await openDb(null);
  const api = createApi(db);
  const { user } = api.call('auth.setup', { school_name: 'Demo', full_name: 'A', username: 'a', password: 'secret1', password_confirm: 'secret1', load_sample: true });
  return { call: (m, a) => api.call(m, a, user) };
}
const firstCopy = (html) => html.split(/<div class="copy[ "]/)[1];

test('one combined table; students in one comma-separated line; all payable info at the bottom', async () => {
  const t = await demo();
  const aslam = t.call('guardians.list', {}).find((g) => g.name.startsWith('Muhammad Aslam'));
  const ch = t.call('challans.list', { guardian_id: aslam.id, status: 'Active' }).pop();
  const row = t.call('challans.html', { id: ch.id }).html;
  assert.ok(row.includes('<div class="rowpage">') && row.includes('class="sheet land"'), 'three copies side by side in one row');
  assert.equal((row.match(/<section class="sheet/g) || []).length, 1, 'one landscape sheet for all three copies');
  assert.equal((row.match(/BANK COPY|PARENT COPY|SCHOOL COPY/g) || []).length, 3);

  const copy = firstCopy(row);
  assert.equal((copy.match(/<table class="mx">/g) || []).length, 1, 'one table for the whole family');
  assert.ok(!/class="chip"/.test(copy), 'no badges');
  const line = copy.slice(copy.indexOf('class="studentsrow"'), copy.indexOf('</div>', copy.indexOf('class="studentsrow"')));
  const text = line.replace(/<[^>]+>/g, '').replace('class="studentsrow">', '').replace('Students:', '').trim();
  assert.match(text, /^Ali Aslam \(.*\), Sara Aslam \(.*\), Omar Aslam \(.*\)$/, 'names separated by commas, no badges');
  assert.equal((copy.match(/<td class="lab">Tuition Fee/g) || []).length, 1, 'a fee head appears once');
  assert.ok(copy.includes('7,500'), 'amounts of all children are added together');
  // everything about the amount to pay sits in one block at the very bottom
  const foot = copy.indexOf('<div class="foot">');
  assert.ok(foot > copy.indexOf('</table>') && foot > copy.indexOf('Deposit in'), 'totals come after the particulars and bank details');
  assert.equal(copy.indexOf('TOTAL PAYABLE'), copy.lastIndexOf('TOTAL PAYABLE'));
  assert.ok(copy.indexOf('TOTAL PAYABLE') > foot && copy.indexOf('Rupees ') > foot && copy.indexOf('Guardian signature') > copy.indexOf('Rupees '));
  assert.ok(!copy.includes('<svg') && !/child|<td class="num">11,100/.test(copy.replace(/Students/g, '')), 'no per-child columns');
  const code = t.call('challans.get', { id: ch.id }).code;
  const header = copy.slice(0, copy.indexOf('class="titlebar"'));
  assert.ok(header.includes(`${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`), 'the challan code is in the header');
});

test('many children stay in one table and one students line; separate layout gives one copy per page', async () => {
  const t = await demo();
  const s = t.call('sessions.list').find((x) => x.name === '2026-27');
  const classes = t.call('classes.list', { session_id: s.id });
  const first = t.call('students.save', { name: 'Kid 1', session_id: s.id, class_id: classes[0].id, admission_date: '2026-08-10', new_guardian: { name: 'Big Family' } });
  const gid = t.call('students.get', { id: first.id }).guardian_id;
  for (let i = 2; i <= 6; i++) t.call('students.save', { name: `Kid ${i}`, session_id: s.id, class_id: classes[i % classes.length].id, admission_date: '2026-08-10', guardian_id: gid });
  const months = t.call('sessions.months', { session_id: s.id });
  t.call('fees.generate', { session_id: s.id, month_id: months[0].id });
  const g = t.call('challans.generate', { session_id: s.id, month_id: months[0].id, guardian_id: gid });
  const html = t.call('challans.html', { id: g.ids[0], layout: 'separate' }).html;
  const copy = firstCopy(html);
  assert.equal((copy.match(/<table class="mx">/g) || []).length, 1);
  for (let i = 1; i <= 6; i++) assert.ok(copy.includes(`<b>Kid ${i}</b>`));
  assert.equal((html.match(/<section class="sheet/g) || []).length, 3, 'separate = one copy per page');
  assert.ok(html.includes('class="sheet port"'));
});

test('school logo shows on printed documents', async () => {
  const t = await demo();
  const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
  assert.throws(() => t.call('settings.save', { school_logo: 'http://x/y.png' }), /PNG image/);
  t.call('settings.save', { school_logo: png });
  const s = t.call('sessions.list').find((x) => x.name === '2026-27');
  const c = t.call('challans.list', { session_id: s.id })[0];
  assert.ok(t.call('challans.html', { id: c.id }).html.includes(png));
  assert.ok(t.call('payments.html', { id: t.call('payments.list', {})[0].id }).html.includes(png));
  t.call('settings.save', { school_logo: '' });
  assert.ok(!t.call('challans.html', { id: c.id }).html.includes('<img'));
});
