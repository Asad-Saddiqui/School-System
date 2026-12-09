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
const skipBuild = args.includes('--skip-build'); // reuse the installer already in release/
const notes = args.filter((a) => !a.startsWith('--')).join(' ').trim();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`package.json version "${version}" must look like 2.1.0`);

const run = (cmd) => execSync(cmd, { cwd: root, stdio: 'inherit' });
console.log(`\n== Building School System ${version} ==\n`);
if (!skipBuild) run('npx electron-builder --win nsis');

const built = path.join(root, 'release', `School System Setup ${version}.exe`);
if (!fs.existsSync(built)) throw new Error(`Build output not found: ${built}`);
const name = `School-System-Setup-${version}.exe`;
const dir = path.join(root, 'installer');
fs.mkdirSync(dir, { recursive: true });
// Keep only the newest installer in the repository. A file that is locked (for example an installer that is
// still open) is removed from git but left on disk, so publishing never stops because of it.
for (const f of fs.readdirSync(dir)) {
  if (!/^School-System-Setup-.*\.exe$/.test(f) || f === name) continue;
  try { fs.unlinkSync(path.join(dir, f)); } catch (e) { console.log(`(could not delete ${f}: ${e.code}; it stays on disk but leaves the repository)`); }
  try { execSync(`git rm -q --cached -f --ignore-unmatch "installer/${f}"`, { cwd: root, stdio: 'ignore' }); } catch (_) { /* not tracked */ }
}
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
  run(`git add package.json update.json "installer/${name}"`);
  run(`git commit -m "Release ${version}" -m "${(notes || '').replace(/"/g, "'")}"`);
  run('git push origin main');
  console.log(`\nPublished ${version}. Installed apps will offer it within a few minutes.`);
} else {
  console.log(`\nNext: git add package.json update.json installer && git commit -m "Release ${version}" && git push\n(or run again with --push)`);
}
