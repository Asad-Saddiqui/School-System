// Publishes a new version so installed apps can update themselves.
//
//   1. change "version" in package.json (e.g. 2.1.0 -> 2.2.0)
//   2. npm run release -- "What changed in this version"          (builds + prepares files)
//      npm run release -- "What changed" --push                   (also commits and pushes to GitHub)
//
// Installed apps read update.json from the GitHub repo, so the files below must be pushed to the main branch.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

const root = path.join(__dirname, '..');
const args = process.argv.slice(2);
const push = args.includes('--push');
const notes = args.filter((a) => !a.startsWith('--')).join(' ').trim();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`package.json version "${version}" must look like 2.1.0`);

const run = (cmd) => execSync(cmd, { cwd: root, stdio: 'inherit' });
console.log(`\n== Building School System ${version} ==\n`);
run('npx electron-builder --win nsis');

const built = path.join(root, 'release', `School System Setup ${version}.exe`);
if (!fs.existsSync(built)) throw new Error(`Build output not found: ${built}`);
const name = `School-System-Setup-${version}.exe`;
const dir = path.join(root, 'installer');
fs.mkdirSync(dir, { recursive: true });
for (const f of fs.readdirSync(dir)) if (/^School-System-Setup-.*\.exe$/.test(f) && f !== name) fs.unlinkSync(path.join(dir, f)); // keep only the newest in the tree
fs.copyFileSync(built, path.join(dir, name));

const bytes = fs.readFileSync(path.join(dir, name));
const manifest = {
  version,
  released: new Date().toISOString().slice(0, 10),
  notes: notes || `Version ${version}`,
  installer: `installer/${name}`,
  sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  size: bytes.length
};
fs.writeFileSync(path.join(root, 'update.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log('\nupdate.json:\n', manifest);

if (push) {
  run('git add package.json update.json installer');
  run(`git commit -m "Release ${version}" -m "${(notes || '').replace(/"/g, "'")}"`);
  run('git push origin main');
  console.log(`\nPublished ${version}. Installed apps will offer it within a few minutes.`);
} else {
  console.log(`\nNext: git add package.json update.json installer && git commit -m "Release ${version}" && git push\n(or run again with --push)`);
}
