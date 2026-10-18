const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const drive = require('../src/services/google-drive');
const { setCurrentUser } = require('../src/services/helpers');

function removeFixture(folder) {
  const resolved = path.resolve(folder);
  assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep));
  fs.rmSync(resolved, { recursive: true, force: true });
}

function storageFixture() {
  return {
    available: true,
    isEncryptionAvailable() { return this.available; },
    encryptString: (value) => Buffer.from(value.split('').reverse().join('')),
    decryptString: (value) => value.toString().split('').reverse().join('')
  };
}

function savedAccount() {
  return {
    client: { client_id: 'prior.apps.googleusercontent.com', client_secret: 'prior-client-secret' },
    tokens: { access_token: 'prior-access', refresh_token: 'prior-refresh', expires_at: 0 },
    email: 'prior@example.test'
  };
}

function malformedRequest(redirect) {
  return new Promise((resolve, reject) => {
    const request = http.request({ hostname: '127.0.0.1', port: new URL(redirect).port, path: 'http://[', method: 'GET' }, (response) => {
      response.resume();
      response.on('end', () => resolve(response.statusCode));
    });
    request.on('error', reject);
    request.end();
  });
}

test('Google account setup, PKCE sign-in, private backup upload, refresh and disconnect', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'school-google-test-'));
  const actualFetch = global.fetch;
  const requests = [];
  let auth;
  let invalidRefresh = false;
  let rejectUpload = false;
  const secureStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(value.split('').reverse().join('')),
    decryptString: (value) => value.toString().split('').reverse().join('')
  };
  try {
    setCurrentUser({ id: 1, role: 'Administrator' });
    const configFile = path.join(folder, 'client.json');
    fs.writeFileSync(configFile, JSON.stringify({ installed: {
      client_id: 'test.apps.googleusercontent.com', client_secret: 'client-test-secret'
    } }));
    const dialog = { showOpenDialog: async () => ({ canceled: false, filePaths: [configFile] }) };
    global.fetch = async (url, options = {}) => {
      url = String(url);
      if (url.startsWith('http://127.0.0.1:')) return actualFetch(url, options);
      requests.push({ url, options });
      if (url.includes('/token')) {
        if (options.body.get('grant_type') === 'authorization_code') {
          assert.equal(options.body.get('code'), 'test-auth-code');
          assert.equal(options.body.get('redirect_uri'), auth.searchParams.get('redirect_uri'));
          assert.equal(crypto.createHash('sha256').update(options.body.get('code_verifier')).digest('base64url'), auth.searchParams.get('code_challenge'));
        } else if (invalidRefresh) return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
        return Response.json({ access_token: 'test-access-token', refresh_token: 'test-refresh-token', expires_in: 0 });
      }
      if (url.includes('/userinfo')) return Response.json({ email: 'school@example.test' });
      if (url.includes('/revoke')) return new Response('', { status: 200 });
      if (url.includes('/upload/')) {
        if (rejectUpload) return new Response('{}', { status: 403 });
        const body = options.body.toString();
        assert.match(body, /"parents":\["test-private-folder"\]/);
        assert.match(body, /SQLite test snapshot/);
        assert.equal(options.headers.Authorization, 'Bearer test-access-token');
        return Response.json({ id: 'test-backup-file', name: 'backup.db' });
      }
      if (url.includes('/files/test-private-folder')) return Response.json({ id: 'test-private-folder', trashed: false });
      if (url.endsWith('/files')) {
        assert.equal(JSON.parse(options.body).mimeType, 'application/vnd.google-apps.folder');
        assert.equal(JSON.parse(options.body).permissions, undefined);
        return Response.json({ id: 'test-private-folder' });
      }
      throw new Error(`Unexpected network request ${url}`);
    };
    drive.initialize({ userDataPath: folder, safeStorage: secureStorage, shell: {
      openExternal: async (url) => {
        auth = new URL(url);
        assert.equal(auth.origin, 'https://accounts.google.com');
        assert.equal(auth.searchParams.get('code_challenge_method'), 'S256');
        assert.match(auth.searchParams.get('scope'), /drive\.file/);
        assert.deepEqual(await drive.uploadBackup('unused'), { success: false, skipped: true, reason: 'sign_in_pending' });
        assert.equal(await malformedRequest(auth.searchParams.get('redirect_uri')), 400);
        const callback = new URL(auth.searchParams.get('redirect_uri'));
        callback.search = new URLSearchParams({ state: 'incorrect', code: 'attacker' });
        assert.equal((await actualFetch(callback)).status, 400);
        callback.search = new URLSearchParams({ state: auth.searchParams.get('state'), code: 'test-auth-code' });
        assert.equal((await actualFetch(callback)).status, 200);
      }
    } });
    assert.deepEqual(await drive.uploadBackup('unused'), { success: false, skipped: true });
    assert.equal((await drive.configure(dialog, null)).success, true);
    assert.equal((await drive.connect()).success, true);
    assert.equal(drive.getStatus().email, 'school@example.test');
    assert.equal(drive.getStatus().connected, true);
    assert.equal(JSON.stringify(drive.getStatus()).includes('test-refresh-token'), false);
    assert.equal(fs.readFileSync(path.join(folder, 'google-drive-account.enc'), 'utf8').includes('test-refresh-token'), false);
    const snapshot = path.join(folder, 'backup.db');
    fs.writeFileSync(snapshot, 'SQLite test snapshot');
    assert.equal((await drive.uploadBackup(snapshot)).success, true);
    assert.equal(drive.getStatus().lastUpload.id, 'test-backup-file');
    rejectUpload = true;
    assert.equal((await drive.uploadBackup(snapshot)).success, false);
    assert.match(drive.getStatus().lastError, /access was denied/);
    rejectUpload = false;
    invalidRefresh = true;
    assert.equal((await drive.uploadBackup(snapshot)).success, false);
    assert.equal(drive.getStatus().connected, false);
    invalidRefresh = false;
    await drive.connect();
    await drive.disconnect();
    assert.equal(drive.getStatus().connected, false);
    assert.equal(drive.getStatus().configured, true);
    assert.ok(requests.some((r) => r.url.includes('/revoke')));
    const canceled = await drive.configure({ showOpenDialog: async () => ({ canceled: true }) }, null);
    assert.equal(canceled.cancelled, true);
    setCurrentUser({ id: 2, role: 'Staff' });
    await assert.rejects(() => drive.configure(dialog, null), /permissions/);
    await assert.rejects(() => drive.connect(), /permissions/);
    await assert.rejects(() => drive.disconnect(), /permissions/);
    setCurrentUser({ id: 1, role: 'Administrator' });
    fs.writeFileSync(configFile, JSON.stringify({ web: { client_id: 'incorrect' } }));
    await assert.rejects(() => drive.configure(dialog, null), /not a Google Desktop app/);
  } finally {
    global.fetch = actualFetch;
    setCurrentUser(null);
    removeFixture(folder);
  }
});

test('stored Google account validation and unavailable encryption fail safely', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'school-google-state-test-'));
  const store = path.join(folder, 'google-drive-account.enc');
  const storage = storageFixture();
  try {
    setCurrentUser({ id: 1, role: 'Administrator' });
    const invalidStates = [null, [], 'text', { client: null }, { client: savedAccount().client, tokens: [] },
      { ...savedAccount(), tokens: { refresh_token: 123 } }, { ...savedAccount(), tokens: { refresh_token: 'token', expires_at: 'tomorrow' } },
      { ...savedAccount(), lastUpload: 'invalid' }];
    for (const value of invalidStates) {
      fs.writeFileSync(store, storage.encryptString(JSON.stringify(value)));
      drive.initialize({ userDataPath: folder, safeStorage: storage, shell: {} });
      assert.equal(drive.getStatus().connected, false);
      assert.equal(drive.getStatus().configured, false);
      assert.match(drive.getStatus().lastError, /could not be read/);
    }
    fs.writeFileSync(store, storage.encryptString(JSON.stringify(savedAccount())));
    storage.available = false;
    drive.initialize({ userDataPath: folder, safeStorage: storage, shell: {} });
    assert.equal(drive.getStatus().connected, false);
    assert.match(drive.getStatus().lastError, /Secure account storage is unavailable/);
    await assert.rejects(() => drive.configure({}, null), /Secure account storage is unavailable/);
    assert.deepEqual(await drive.uploadBackup('unused'), { success: false, skipped: true });
    await drive.disconnect();
    assert.equal(fs.existsSync(store), false, 'disconnect removes old credentials without needing encryption');
    storage.available = true;
    drive.initialize({ userDataPath: folder, safeStorage: storage, shell: {} });
    assert.equal(drive.getStatus().connected, false, 'removed credentials cannot reconnect after restart');
  } finally {
    setCurrentUser(null);
    removeFixture(folder);
  }
});

test('Google persistence failures preserve prior state and failed refresh never loses valid authorization', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'school-google-save-test-'));
  const store = path.join(folder, 'google-drive-account.enc');
  const storage = storageFixture();
  const actualFetch = global.fetch;
  const actualRename = fs.renameSync;
  const actualUnlink = fs.unlinkSync;
  let failRename = false;
  let failUnlink = false;
  let transientFailures = 0;
  let auth;
  const original = storage.encryptString(JSON.stringify(savedAccount()));
  const initialize = () => drive.initialize({ userDataPath: folder, safeStorage: storage, shell: {
    openExternal: async (url) => {
      auth = new URL(url);
      const callback = new URL(auth.searchParams.get('redirect_uri'));
      callback.search = new URLSearchParams({ state: auth.searchParams.get('state'), code: 'save-fails' });
      await actualFetch(callback);
    }
  } });
  try {
    setCurrentUser({ id: 1, role: 'Administrator' });
    fs.writeFileSync(store, original);
    const configFile = path.join(folder, 'new-client.json');
    fs.writeFileSync(configFile, JSON.stringify({ installed: { client_id: 'new.apps.googleusercontent.com', client_secret: 'new-client-secret' } }));
    const dialog = { showOpenDialog: async () => ({ canceled: false, filePaths: [configFile] }) };
    fs.renameSync = (source, destination) => {
      if (destination === store && (failRename || transientFailures > 0)) {
        const transient = !failRename;
        if (transient) transientFailures -= 1;
        throw Object.assign(new Error('Simulated credential write failure'), { code: transient ? 'EPERM' : 'EIO' });
      }
      return actualRename(source, destination);
    };
    fs.unlinkSync = (file) => {
      if (file === store && failUnlink) throw Object.assign(new Error('Simulated delete failure'), { code: 'EIO' });
      return actualUnlink(file);
    };
    initialize();
    failRename = true;
    await assert.rejects(() => drive.configure(dialog, null), /credential write failure/);
    assert.equal(drive.getStatus().email, 'prior@example.test');
    assert.equal(drive.getStatus().connected, true);
    assert.ok(fs.readFileSync(store).equals(original));
    assert.equal(fs.readdirSync(folder).some((file) => file.endsWith('.tmp')), false, 'failed atomic save removes temporary file');

    global.fetch = async (url, options) => {
      if (String(url).includes('/token')) return Response.json({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600 });
      if (String(url).includes('/userinfo')) return Response.json({ email: 'new@example.test' });
      throw new Error('Upload must not proceed after a failed credential save');
    };
    await assert.rejects(() => drive.connect(), /credential write failure/);
    assert.equal(drive.getStatus().email, 'prior@example.test', 'failed sign-in save keeps original account');
    assert.ok(fs.readFileSync(store).equals(original));
    const refresh = await drive.uploadBackup('unused');
    assert.equal(refresh.success, false);
    assert.equal(drive.getStatus().connected, true);
    assert.ok(fs.readFileSync(store).equals(original), 'failed refresh save retains original persisted token');
    initialize();
    assert.equal(drive.getStatus().email, 'prior@example.test', 'restart reads the same account shown before restart');

    failUnlink = true;
    await assert.rejects(() => drive.disconnect(), /could not be removed/);
    assert.equal(drive.getStatus().connected, true, 'failed disconnect never falsely reports disconnected');
    assert.ok(fs.readFileSync(store).equals(original));
    failUnlink = false;
    failRename = false;
    transientFailures = 2;
    await drive.configure(dialog, null);
    assert.equal(transientFailures, 0, 'transient OneDrive rename failures were retried');
    assert.equal(drive.getStatus().configured, true);
    assert.equal(drive.getStatus().connected, false);
    assert.equal(fs.readdirSync(folder).some((file) => file.endsWith('.tmp')), false);

    fs.writeFileSync(store, original);
    initialize();
    global.fetch = async () => new Response('{}', { status: 500 });
    assert.equal((await drive.uploadBackup('unused')).success, false);
    assert.equal(drive.getStatus().connected, true, 'temporary server failure keeps the account connected');
    assert.ok(fs.readFileSync(store).equals(original));
    failRename = true;
    global.fetch = async () => new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
    assert.equal((await drive.uploadBackup('unused')).success, false);
    assert.equal(drive.getStatus().connected, false, 'revoked grant clears credentials even when saving encrypted replacement fails');
    assert.equal(fs.existsSync(store), false);
    initialize();
    assert.equal(drive.getStatus().connected, false);
  } finally {
    global.fetch = actualFetch;
    fs.renameSync = actualRename;
    fs.unlinkSync = actualUnlink;
    setCurrentUser(null);
    removeFixture(folder);
  }
});

test('Google upload timeout preserves credentials and releases the upload lock for retry', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'school-google-timeout-test-'));
  const actualFetch = global.fetch;
  const actualSetTimeout = global.setTimeout;
  const storage = storageFixture();
  try {
    const account = savedAccount();
    account.tokens.expires_at = Date.now() + 3600000;
    account.folderId = 'existing-folder';
    fs.writeFileSync(path.join(folder, 'google-drive-account.enc'), storage.encryptString(JSON.stringify(account)));
    drive.initialize({ userDataPath: folder, safeStorage: storage, shell: {} });
    global.setTimeout = (callback, delay, ...args) => actualSetTimeout(callback, delay === 30000 ? 5 : delay, ...args);
    global.fetch = async (_url, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
    const timedOut = await drive.uploadBackup('unused');
    assert.equal(timedOut.success, false);
    assert.match(timedOut.error, /timed out.*local backup is safe/);
    assert.equal(drive.getStatus().connected, true);
    global.setTimeout = actualSetTimeout;
    const snapshot = path.join(folder, 'retry.db');
    fs.writeFileSync(snapshot, 'SQLite retry snapshot');
    global.fetch = async (url) => String(url).includes('/upload/')
      ? Response.json({ id: 'retry-file', name: 'retry.db' })
      : Response.json({ id: 'existing-folder', trashed: false });
    assert.equal((await drive.uploadBackup(snapshot)).success, true, 'retry succeeds after timed-out upload releases lock');
    assert.equal(drive.getStatus().lastUpload.id, 'retry-file');
  } finally {
    global.fetch = actualFetch;
    global.setTimeout = actualSetTimeout;
    setCurrentUser(null);
    removeFixture(folder);
  }
});
