/**
 * Build Windows .ico from assets/app-icon.png, then (after pack) stamp exe icon via rcedit.
 */
const fs = require('fs');
const path = require('path');
const pngToIco = require('png-to-ico');

async function makeIco() {
  const src = path.join(__dirname, '../assets/app-icon.png');
  const buildDir = path.join(__dirname, '../build');
  const out = path.join(buildDir, 'icon.ico');
  if (!fs.existsSync(src)) throw new Error('Missing assets/app-icon.png');
  if (!fs.existsSync(buildDir)) fs.mkdirSync(buildDir, { recursive: true });
  const buf = await pngToIco(src);
  fs.writeFileSync(out, buf);
  console.log('Wrote', out);
}

async function stampExeIcon() {
  const rcedit = require('rcedit');
  const ico = path.join(__dirname, '../build/icon.ico');
  const exe = path.join(__dirname, '../release/win-unpacked/School System.exe');
  if (!fs.existsSync(exe)) {
    console.log('Skip rcedit — exe not found yet');
    return;
  }
  await rcedit(exe, {
    icon: ico,
    'version-string': {
      ProductName: 'School System',
      FileDescription: 'School System',
      CompanyName: 'Sky Link Institute Of Technology Muzaffarabad',
      LegalCopyright: 'Copyright © Sky Link Institute Of Technology Muzaffarabad'
    },
    'product-version': '1.0.2',
    'file-version': '1.0.2'
  });
  console.log('Stamped icon on', exe);
}

async function main() {
  const mode = process.argv[2] || 'ico';
  if (mode === 'ico') await makeIco();
  else if (mode === 'stamp') await stampExeIcon();
  else {
    await makeIco();
    await stampExeIcon();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
