// Dev tool: launches the real app against a throw-away data folder, drives the UI and saves screenshots.
// Usage: node_modules/electron/dist/electron.exe scripts/ui-smoke.js <outputDir>
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');

const out = process.argv[2] || path.join(os.tmpdir(), 'school-smoke');
fs.mkdirSync(out, { recursive: true });
process.env.SCHOOL_USER_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'school-ud-'));
require('../src/main.js');

const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, message, line, source) => {
    if (level >= 2) errors.push(`${message} (${path.basename(source)}:${line})`);
  });
  win.webContents.on('did-finish-load', async () => {
    const url = win.webContents.getURL();
    if (!url.endsWith('index.html') || win.__started) return;
    win.__started = true;
    try { await drive(win); } catch (e) { errors.push(`DRIVER: ${e.stack || e}`); }
    fs.writeFileSync(path.join(out, 'errors.txt'), errors.join('\n') || 'none');
    console.log('SMOKE DONE. errors:', errors.length ? `\n${errors.join('\n')}` : 'none');
    app.exit(errors.length ? 1 : 0);
  });
});

async function drive(win) {
  const js = async (code) => {
    try { return await win.webContents.executeJavaScript(code, true); } catch (e) { throw new Error(`${e.message} @ ${code.slice(0, 90)}`); }
  };
  const shot = async (name) => {
    await sleep(350);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(out, `${name}.png`), img.toPNG());
  };
  win.setSize(1360, 840);
  await sleep(900);
  await shot('01-setup');
  // fill setup form through the real UI
  await js(`(() => {
    const set = (i, v) => { const el = document.querySelectorAll('.auth input')[i]; el.value = v; };
    set(0, 'Sunrise Public School'); set(1, 'Asad'); set(2, 'asad'); set(3, 'Secret123'); set(4, 'Secret123');
    document.querySelector('.auth button.primary').click();
  })()`);
  await sleep(900);
  await shot('02-dashboard-empty');

  // Seed realistic data through the same API the UI uses.
  const seeded = await js(`(async () => {
    const A = async (m, a) => { const r = await native.call(m, a || {}); if (!r.ok) throw new Error(m + ': ' + r.error); return r.data; };
    const s1 = (await A('sessions.create', { name: '2026-27', start_date: '2026-09-01', end_date: '2027-08-31' })).id;
    const names = ['Class 1', 'Class 3', 'Class 5'];
    const cls = {};
    for (const n of names) { cls[n] = (await A('classes.save', { session_id: s1, name: n })).id; await A('sections.save', { class_id: cls[n], name: 'A' }); }
    const heads = Object.fromEntries((await A('heads.list')).map((h) => [h.name, h.id]));
    const amt = { 'Class 1': 2000, 'Class 3': 2500, 'Class 5': 3000 };
    for (const n of names) await A('structure.save', { session_id: s1, class_id: cls[n], items: [
      { head_id: heads['Tuition Fee'], amount: amt[n] }, { head_id: heads['Transport'], amount: n === 'Class 5' ? 1000 : '' }, { head_id: heads['Annual Charges'], amount: 500, month_no: 1 }] });
    const list = await A('classes.list', { session_id: s1 });
    const sec = (n) => list.find((c) => c.name === n).sections[0].id;
    const mk = (name, n, g) => A('students.save', Object.assign({ name, session_id: s1, class_id: cls[n], section_id: sec(n), admission_date: '2026-08-20' }, g));
    const ali = await mk('Ali Khan', 'Class 5', { new_guardian: { name: 'Mr Khan', phone: '0300-1234567', relation: 'Father' } });
    const gid = (await A('students.get', { id: ali.id })).guardian_id;
    await mk('Sara Khan', 'Class 3', { guardian_id: gid });
    await mk('Omar Khan', 'Class 1', { guardian_id: gid });
    await mk('Hina Raza', 'Class 3', { new_guardian: { name: 'Mrs Raza', phone: '0311-7654321', relation: 'Mother' }, opening_dues: 1500 });
    await A('discounts.save', { session_id: s1, scope: 'student', student_id: ali.id, type: 'percent', value: 10, head_id: heads['Tuition Fee'], reason: 'Merit' });
    const months = await A('sessions.months', { session_id: s1 });
    await A('fees.generate', { session_id: s1, month_id: months[0].id });
    await A('fees.generate', { session_id: s1, month_id: months[1].id });
    await A('challans.generate', { session_id: s1, month_id: months[1].id });
    await A('payments.collect', { guardian_id: gid, amount: 5000, method: 'Cash' });
    await A('sessions.create', { name: '2027-28', start_date: '2027-09-01', end_date: '2028-08-31', copy_from_id: s1 });
    return { s1, gid, month2: months[1].id };
  })()`);
  await js('(async () => { await reloadSessions(); renderPage(); })()');
  await sleep(500);

  const pagesToShoot = ['dashboard', 'sessions', 'feesetup', 'guardians', 'students', 'promotion', 'discounts', 'challans', 'payments', 'reports', 'settings'];
  for (const p of pagesToShoot) {
    await js(`pages.challans.monthId = ${seeded.month2}; go('${p}')`);
    await sleep(700);
    await shot(`10-${p}`);
  }
  // Feature screens
  await js(`pages.feesetup.tab = 'structure'; go('feesetup')`); await sleep(600); await shot('11-fee-structure');
  await js(`go('challans'); setTimeout(() => {}, 0)`); await sleep(600);
  await js(`document.querySelector('.tablewrap button.small').click()`); await sleep(1200); await shot('12-challan-preview');
  await js(`document.querySelector('.overlay .x').click()`);
  await js(`pages.payments.preselect = ${seeded.gid}; pages.payments.tab = 'collect'; go('payments')`); await sleep(1000); await shot('13-collect');
  await js(`guardianView(${seeded.gid})`); await sleep(800); await shot('14-family');
  await js(`document.querySelector('.overlay .x').click(); studentForm(null, {})`); await sleep(900); await shot('15-admit-student');
  await js(`document.querySelector('.overlay .x').click(); pages.promotion.toId=''; go('promotion')`); await sleep(1000); await shot('16-promotion');
  await js(`go('students')`); await sleep(1800);
  await js(`document.querySelector('.grid-table tbody tr').click()`); await sleep(1200); await shot('17-student-profile');
  await js(`document.querySelector('.overlay .x').click()`);

  // ---- real clicks: collect a payment ----
  await js(`pages.payments.preselect = ${seeded.gid}; pages.payments.tab = 'collect'; go('payments')`); await sleep(1000);
  await js(`document.querySelector('input[type=number]').value = 1000`);
  await js(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'Receive payment').click()`); await sleep(400);
  await js(`document.querySelector('.overlay .btn.primary').click()`); await sleep(1200);
  await shot('20-receipt');
  const paid = await js(`native.call('payments.list', {}).then((r) => r.data.length)`);
  if (paid !== 2) errors.push('payment via UI not recorded: ' + paid);
  await js(`document.querySelector('.overlay .x').click()`);

  // ---- real clicks: promotion ----
  await js(`pages.promotion.toId=''; pages.promotion.tab='promote'; go('promotion')`); await sleep(900);
  await js(`[...document.querySelectorAll('button')].find((b) => b.textContent === 'Apply promotion').click()`); await sleep(400);
  await js(`document.querySelector('.overlay .btn.primary').click()`); await sleep(1000);
  const s2 = await js(`native.call('sessions.list', {}).then((r) => r.data.find((s) => s.name === '2027-28').id)`);
  const moved = await js(`native.call('students.list', { session_id: ${s2} }).then((r) => r.data.length)`);
  if (moved !== 3) errors.push('promotion via UI moved ' + moved + ' students (expected 3)');
  await shot('21-after-promotion');

  // ---- challan PDF ----
  const { BrowserWindow } = require('electron');
  const html = await js(`native.call('challans.html', { ids: [1] }).then((r) => r.data.html)`);
  const f = path.join(out, 'challan.html'); fs.writeFileSync(f, html);
  const pw = new BrowserWindow({ show: false }); await pw.loadFile(f);
  const pdf = await pw.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
  fs.writeFileSync(path.join(out, 'challan.pdf'), pdf); pw.destroy();
  if (pdf.length < 2000) errors.push('PDF too small');
}
