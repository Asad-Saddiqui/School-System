// Self-update logic (pure Node, no Electron) so it can be tested without opening the app.
//
// How it works: the repository keeps `update.json` next to the newest installer.
//   { "version": "2.1.0", "released": "2026-12-09", "notes": "...",
//     "installer": "installer/School-System-Setup-2.1.0.exe", "sha256": "<64 hex>", "size": 93814077 }
// The app reads it, compares versions, downloads the installer, checks size + SHA-256, then runs it.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO = 'Asad-Saddiqui/School-System';
const BRANCH = 'main';
const defaultBase = () => `https://raw.githubusercontent.com/${REPO}/${BRANCH}/`;
const releasePage = () => `https://github.com/${REPO}/tree/${BRANCH}/installer`;
const ALLOWED_HOSTS = ['raw.githubusercontent.com', 'github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com'];

function parseVersion(v) {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
/** 1 if a is newer than b, -1 if older, 0 if equal. */
function compareVersions(a, b) {
  const x = parseVersion(a); const y = parseVersion(b);
  if (!x || !y) throw new Error(`Bad version number: ${!x ? a : b}`);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}

function checkUrl(url, allowAnyHost) {
  const u = new URL(url);
  if (!allowAnyHost) {
    if (u.protocol !== 'https:') throw new Error('Updates must be downloaded over https');
    if (!ALLOWED_HOSTS.includes(u.hostname)) throw new Error(`Update host not allowed: ${u.hostname}`);
  }
  return u.toString();
}

function validateManifest(m) {
  if (!m || typeof m !== 'object') throw new Error('update.json is not valid');
  if (!parseVersion(m.version)) throw new Error('update.json has no valid version');
  if (typeof m.installer !== 'string' || !m.installer) throw new Error('update.json has no installer');
  if (!/^[a-f0-9]{64}$/i.test(String(m.sha256 || ''))) throw new Error('update.json has no SHA-256');
  if (!Number.isInteger(m.size) || m.size < 1) throw new Error('update.json has no file size');
  return m;
}

async function fetchWithTimeout(url, { timeoutMs = 8000, fetchImpl = fetch, headers } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { signal: ctl.signal, headers, redirect: 'follow' });
    if (!res.ok) throw new Error(`Server answered ${res.status}`);
    return res;
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('The update server did not answer in time');
    if (e.message === 'fetch failed') throw new Error('No internet connection, or GitHub cannot be reached');
    throw e;
  } finally { clearTimeout(timer); }
}

async function fetchManifest(base, opts = {}) {
  const url = checkUrl(new URL(`update.json?nocache=${Date.now()}`, base).toString(), opts.allowAnyHost);
  const res = await fetchWithTimeout(url, { timeoutMs: opts.timeoutMs, fetchImpl: opts.fetchImpl, headers: { 'Cache-Control': 'no-cache' } });
  return validateManifest(await res.json());
}

/** Everything the UI needs to know about the newest published version. */
function describe(currentVersion, manifest, base, allowAnyHost = false) {
  return {
    current: currentVersion,
    latest: manifest.version,
    available: compareVersions(manifest.version, currentVersion) > 0,
    released: manifest.released || null,
    notes: manifest.notes || '',
    size: manifest.size,
    sha256: manifest.sha256.toLowerCase(),
    url: checkUrl(new URL(manifest.installer, base).toString(), allowAnyHost),
    checkedAt: new Date().toISOString()
  };
}

/** Streams the file to disk, checking size and SHA-256. Nothing half-downloaded is ever left behind. */
async function downloadVerified(url, dest, { sha256, size, onProgress, fetchImpl = fetch, timeoutMs = 20000, allowAnyHost = false } = {}) {
  checkUrl(url, allowAnyHost);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const part = `${dest}.part`;
  const res = await fetchWithTimeout(url, { timeoutMs, fetchImpl });
  const total = Number(res.headers.get('content-length')) || size || 0;
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(part);
  let received = 0;
  try {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      hash.update(value);
      received += value.length;
      if (!out.write(value)) await new Promise((r) => out.once('drain', r));
      if (onProgress) onProgress({ received, total });
    }
    await new Promise((resolve, reject) => { out.end(); out.on('finish', resolve); out.on('error', reject); });
    if (size && received !== size) throw new Error(`Downloaded ${received} bytes but expected ${size}. The file is incomplete.`);
    if (sha256 && hash.digest('hex') !== String(sha256).toLowerCase()) throw new Error('The downloaded file does not match its checksum and was discarded.');
    fs.renameSync(part, dest);
    return dest;
  } catch (e) {
    out.destroy();
    try { fs.unlinkSync(part); } catch (_) { /* nothing to remove */ }
    throw e;
  }
}

module.exports = {
  REPO, BRANCH, defaultBase, releasePage, parseVersion, compareVersions, checkUrl, validateManifest,
  fetchManifest, describe, downloadVerified
};
