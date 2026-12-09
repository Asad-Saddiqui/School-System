// Dev tool: setup with sample data, then screenshot the main screens (checks styling).
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const out = process.argv[2];
fs.mkdirSync(out, { recursive: true });
process.env.SCHOOL_USER_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'school-look-'));
require('../src/main.js');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => { if (level >= 3) errors.push(`${msg} (${path.basename(src)}:${line})`); });
  win.webContents.on('did-finish-load', async () => {
    if (!win.webContents.getURL().endsWith('index.html') || win.__s) return;
    win.__s = true;
    const js = (c) => win.webContents.executeJavaScript(c, true);
    const shot = async (n) => { await sleep(500); fs.writeFileSync(path.join(out, `${n}.png`), (await win.webContents.capturePage()).toPNG()); };
    try {
      win.setSize(1360, 840); await sleep(800);
      await js(`(() => { const i = document.querySelectorAll('.auth input'); const set=(k,v)=>{i[k].value=v}; set(0,'Sunrise Public School'); set(1,'Asad'); set(2,'asad'); set(3,'Secret123'); set(4,'Secret123'); })()`);
      await shot('a-setup');
      await js(`document.querySelector('.auth button.primary').click()`); await sleep(1800);
      for (const p of ['dashboard', 'guardians', 'students', 'challans', 'payments', 'discounts', 'reports']) { await js(`go('${p}')`); await sleep(900); await shot(`b-${p}`); }
      await js(`studentForm(null, {})`); await sleep(900); await shot('c-admit');
      await js(`document.querySelector('.overlay .x').click(); pages.settings.tab='data'; go('settings')`); await sleep(900); await shot('d-settings-data');
      await js(`pages.settings.tab='rules'; go('settings')`); await sleep(900); await shot('e-settings-rules');
    } catch (e) { errors.push(String(e.stack || e)); }
    console.log('LOOK DONE', errors.join('\n') || 'no errors');
    app.exit(0);
  });
});
