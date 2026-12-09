const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const upd = require('../src/core/update');

function serve(files) {
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.split('?')[0]);
    if (!files[name]) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Length': files[name].length });
    res.end(files[name]);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, base: `http://127.0.0.1:${server.address().port}/` })));
}
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

test('version comparison', () => {
  assert.equal(upd.compareVersions('2.1.0', '2.0.9'), 1);
  assert.equal(upd.compareVersions('2.0.0', '2.0.0'), 0);
  assert.equal(upd.compareVersions('1.9.9', '2.0.0'), -1);
  assert.equal(upd.compareVersions('2.10.0', '2.9.0'), 1, 'numbers, not text');
  assert.throws(() => upd.compareVersions('latest', '2.0.0'), /Bad version/);
});

test('manifest must be complete', () => {
  const ok = { version: '2.1.0', installer: 'installer/a.exe', sha256: 'a'.repeat(64), size: 10 };
  assert.ok(upd.validateManifest(ok));
  for (const bad of [{ ...ok, version: 'x' }, { ...ok, installer: '' }, { ...ok, sha256: 'zz' }, { ...ok, size: 0 }, null]) {
    assert.throws(() => upd.validateManifest(bad));
  }
});

test('only GitHub over https is trusted by default', () => {
  assert.ok(upd.checkUrl('https://raw.githubusercontent.com/x/y/main/a.exe'));
  assert.throws(() => upd.checkUrl('http://raw.githubusercontent.com/x/y/main/a.exe'), /https/);
  assert.throws(() => upd.checkUrl('https://evil.example.com/a.exe'), /not allowed/);
  assert.ok(upd.checkUrl('http://127.0.0.1:1/a.exe', true), 'tests may use a local server');
  const m = { version: '9.0.0', installer: 'https://evil.example.com/a.exe', sha256: 'a'.repeat(64), size: 5 };
  assert.throws(() => upd.describe('2.0.0', m, upd.defaultBase()), /not allowed/);
});

test('check finds a newer version, ignores same or older', async () => {
  const installer = Buffer.from('fake installer bytes');
  const manifest = (v) => Buffer.from(JSON.stringify({ version: v, released: '2026-12-09', notes: 'Better challans', installer: 'installer/Setup file.exe', sha256: sha(installer), size: installer.length }));
  const s = await serve({ '/update.json': manifest('2.1.0'), '/installer/Setup file.exe': installer });
  try {
    const m = await upd.fetchManifest(s.base, { allowAnyHost: true });
    const newer = upd.describe('2.0.0', m, s.base, true);
    assert.equal(newer.available, true);
    assert.equal(newer.latest, '2.1.0');
    assert.equal(newer.notes, 'Better challans');
    assert.ok(newer.url.endsWith('/installer/Setup%20file.exe'));
    assert.equal(upd.describe('2.1.0', m, s.base, true).available, false);
    assert.equal(upd.describe('3.0.0', m, s.base, true).available, false);
  } finally { s.server.close(); }
});

test('download is verified: good file kept, wrong checksum or size discarded', async () => {
  const body = crypto.randomBytes(300000);
  const s = await serve({ '/a.exe': body });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'upd-'));
  try {
    const seen = [];
    const dest = path.join(dir, 'ok.exe');
    await upd.downloadVerified(`${s.base}a.exe`, dest, { sha256: sha(body), size: body.length, allowAnyHost: true, onProgress: (p) => seen.push(p.received) });
    assert.equal(fs.readFileSync(dest).length, body.length);
    assert.equal(seen[seen.length - 1], body.length);
    assert.ok(!fs.existsSync(`${dest}.part`));

    const bad = path.join(dir, 'bad.exe');
    await assert.rejects(upd.downloadVerified(`${s.base}a.exe`, bad, { sha256: 'f'.repeat(64), size: body.length, allowAnyHost: true }), /checksum/);
    assert.ok(!fs.existsSync(bad) && !fs.existsSync(`${bad}.part`), 'nothing left behind');

    const short = path.join(dir, 'short.exe');
    await assert.rejects(upd.downloadVerified(`${s.base}a.exe`, short, { sha256: sha(body), size: body.length + 5, allowAnyHost: true }), /incomplete/);
    assert.ok(!fs.existsSync(short));
    await assert.rejects(upd.downloadVerified(`${s.base}missing.exe`, path.join(dir, 'm.exe'), { allowAnyHost: true }), /404/);
  } finally { s.server.close(); }
});

test('an unreachable server gives a clear error and does not hang', async () => {
  await assert.rejects(upd.fetchManifest('http://127.0.0.1:9/', { allowAnyHost: true, timeoutMs: 1500 }));
});
