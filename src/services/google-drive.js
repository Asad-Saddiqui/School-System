const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { requireRole } = require('./helpers');
const { replaceFileSync } = require('../database/file-utils');

const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE_URL = 'https://www.googleapis.com/drive/v3/files';
const SCOPES = 'openid email https://www.googleapis.com/auth/drive.file';
let storePath;
let storage;
let browser;
let state = {};
let lastError = null;
let connecting = false;
let uploadController = null;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validClient(client) {
  return isObject(client) && typeof client.client_id === 'string'
    && /^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(client.client_id)
    && typeof client.client_secret === 'string' && client.client_secret.length > 0;
}

function validatedState(value) {
  if (!isObject(value)) throw new Error('Invalid stored Google account');
  const next = {};
  if (value.client !== undefined) {
    if (!validClient(value.client)) throw new Error('Invalid stored OAuth setup');
    next.client = { client_id: value.client.client_id, client_secret: value.client.client_secret };
  }
  if (value.tokens !== undefined) {
    const tokens = value.tokens;
    if (!next.client || !isObject(tokens) || typeof tokens.refresh_token !== 'string' || !tokens.refresh_token
      || (tokens.access_token !== undefined && (typeof tokens.access_token !== 'string' || !tokens.access_token))
      || (tokens.expires_at !== undefined && (typeof tokens.expires_at !== 'number' || !Number.isFinite(tokens.expires_at) || tokens.expires_at < 0))) {
      throw new Error('Invalid stored Google authorization');
    }
    next.tokens = { refresh_token: tokens.refresh_token };
    if (tokens.access_token !== undefined) next.tokens.access_token = tokens.access_token;
    if (tokens.expires_at !== undefined) next.tokens.expires_at = tokens.expires_at;
  }
  if (value.email != null) {
    if (typeof value.email !== 'string') throw new Error('Invalid stored account email');
    next.email = value.email;
  }
  if (value.folderId != null) {
    if (typeof value.folderId !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value.folderId)) throw new Error('Invalid stored Drive folder');
    next.folderId = value.folderId;
  }
  if (value.lastUpload != null) {
    if (!isObject(value.lastUpload) || ['at', 'id', 'fileName', 'webViewLink'].some((key) => typeof value.lastUpload[key] !== 'string')) {
      throw new Error('Invalid stored backup status');
    }
    next.lastUpload = Object.fromEntries(['at', 'id', 'fileName', 'webViewLink'].map((key) => [key, value.lastUpload[key]]));
  }
  return next;
}

function initialize({ userDataPath, safeStorage, shell }) {
  storePath = path.join(userDataPath, 'google-drive-account.enc');
  storage = safeStorage;
  browser = shell;
  state = {};
  lastError = null;
  if (!storage?.isEncryptionAvailable()) {
    lastError = 'Secure account storage is unavailable on this device. Local backups still work.';
    return;
  }
  if (fs.existsSync(storePath)) {
    try {
      state = validatedState(JSON.parse(storage.decryptString(fs.readFileSync(storePath))));
    } catch (_) {
      lastError = 'Google connection could not be read on this device. Import Google setup and connect again.';
    }
  }
}

function save(nextState) {
  if (!storePath || !storage?.isEncryptionAvailable()) {
    throw new Error('Secure account storage is unavailable on this device. Local backups still work.');
  }
  const encrypted = storage.encryptString(JSON.stringify(nextState));
  const temp = `${storePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  let descriptor;
  try {
    descriptor = fs.openSync(temp, 'wx', 0o600);
    fs.writeFileSync(descriptor, encrypted);
    fs.fsyncSync(descriptor);
    fs.closeSync(descriptor);
    descriptor = undefined;
    replaceFileSync(temp, storePath);
    // Memory reflects only credentials that were successfully persisted.
    state = nextState;
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    if (fs.existsSync(temp)) fs.unlinkSync(temp);
  }
}

function clearConnection() {
  try {
    save(state.client ? { client: state.client } : {});
  } catch (saveError) {
    // Disconnecting remains possible when the device cannot encrypt new settings.
    // Remove the old credential file before claiming the account is disconnected.
    try {
      if (storePath && fs.existsSync(storePath)) fs.unlinkSync(storePath);
    } catch (_) {
      throw new Error(`Google credentials could not be removed from this device. Retry disconnecting. ${saveError.message}`);
    }
    state = {};
  }
}

function getStatus() {
  return {
    configured: Boolean(state.client?.client_id),
    connected: Boolean(state.tokens?.refresh_token),
    connecting,
    email: state.email || null,
    lastUpload: state.lastUpload ? { ...state.lastUpload } : null,
    lastError,
    folderUrl: state.folderId ? `https://drive.google.com/drive/folders/${encodeURIComponent(state.folderId)}` : null
  };
}

async function configure(dialog, parent) {
  requireRole('Administrator');
  if (connecting || uploadController) throw new Error('Wait for the current Google operation to finish.');
  if (!storage?.isEncryptionAvailable()) throw new Error('Secure account storage is unavailable on this device.');
  const result = await dialog.showOpenDialog(parent, {
    title: 'Select Google Desktop OAuth client JSON',
    filters: [{ name: 'Google OAuth setup', extensions: ['json'] }],
    properties: ['openFile']
  });
  if (result.canceled || !result.filePaths.length) return { cancelled: true };
  let client;
  try {
    const file = result.filePaths[0];
    if (fs.statSync(file).size > 128 * 1024) throw new Error('too large');
    client = JSON.parse(fs.readFileSync(file, 'utf8')).installed;
  } catch (_) { throw new Error('Choose the Desktop app OAuth client JSON downloaded from Google Cloud.'); }
  if (!validClient(client)) {
    throw new Error('This is not a Google Desktop app OAuth client. Create a Desktop app client in Google Cloud.');
  }
  if (connecting || uploadController) throw new Error('Wait for the current Google operation to finish.');
  save({ client: { client_id: client.client_id, client_secret: client.client_secret } });
  lastError = null;
  return { success: true };
}

async function jsonRequest(url, options = {}) {
  const response = await fetch(url, { ...options, signal: options.signal || AbortSignal.timeout(20000) });
  let data;
  try { data = await response.json(); } catch (_) { data = {}; }
  if (!isObject(data)) data = {};
  if (!response.ok) {
    const error = new Error(response.status === 401 || data.error === 'invalid_grant'
      ? 'Google authorization expired or was revoked. Disconnect and connect your account again.'
      : response.status === 403
        ? 'Google Drive access was denied. Enable the Drive API and check account permission or storage.'
        : `Google request failed (${response.status}). Please try again.`);
    error.status = response.status;
    error.invalidGrant = data.error === 'invalid_grant';
    throw error;
  }
  return data;
}

async function connect() {
  requireRole('Administrator');
  if (!state.client) throw new Error('Import your Google Desktop OAuth setup JSON first.');
  if (!storage?.isEncryptionAvailable()) throw new Error('Secure account storage is unavailable on this device. Local backups still work.');
  if (connecting || uploadController) throw new Error('A Google operation is already in progress.');
  connecting = true;
  const client = { ...state.client };
  const expectedState = crypto.randomBytes(32).toString('base64url');
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  let server;
  let timeout;
  try {
    const code = await new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (server?.listening) server.close();
        if (error) reject(error); else resolve(value);
      };
      server = http.createServer((req, res) => {
        let callback;
        try { callback = new URL(req.url, 'http://127.0.0.1'); }
        catch (_) { res.writeHead(400); res.end('Invalid sign-in callback.'); return; }
        if (req.method !== 'GET' || callback.pathname !== '/oauth2/callback' || callback.searchParams.get('state') !== expectedState) {
          res.writeHead(400); res.end('Invalid sign-in callback.'); return;
        }
        const denied = callback.searchParams.has('error');
        const authCode = callback.searchParams.get('code');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" });
        res.end('<!doctype html><title>School System</title><body style="font:16px Segoe UI,sans-serif;padding:64px;color:#172b46"><h1>School System</h1><p>Return to the school app to see your Google connection status. You may close this tab.</p></body>');
        finish(denied || !authCode ? new Error('Google sign-in was cancelled. Local backups are still available.') : null, authCode);
      });
      server.on('error', (error) => finish(error));
      server.listen(0, '127.0.0.1', () => {
        const redirect = `http://127.0.0.1:${server.address().port}/oauth2/callback`;
        server.redirectUri = redirect;
        const url = new URL(AUTH_URL);
        url.search = new URLSearchParams({ client_id: client.client_id, redirect_uri: redirect,
          response_type: 'code', scope: SCOPES, access_type: 'offline', prompt: 'consent select_account',
          state: expectedState, code_challenge: challenge, code_challenge_method: 'S256' }).toString();
        try { Promise.resolve(browser.openExternal(url.toString())).catch((e) => finish(e)); }
        catch (error) { finish(error); }
      });
      timeout = setTimeout(() => finish(new Error('Google sign-in timed out. Click Connect Google account to try again.')), 180000);
    });
    const tokens = await jsonRequest(TOKEN_URL, { method: 'POST', body: new URLSearchParams({
      ...client, code, grant_type: 'authorization_code', redirect_uri: server.redirectUri, code_verifier: verifier
    }) });
    if (!tokens.refresh_token) throw new Error('Google did not grant offline access. Connect again and allow backup access.');
    if (typeof tokens.refresh_token !== 'string' || typeof tokens.access_token !== 'string' || !tokens.access_token) {
      throw new Error('Google returned an incomplete authorization. Connect your account again.');
    }
    let email = null;
    try {
      const profile = await jsonRequest('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${tokens.access_token}` }
      });
      email = typeof profile.email === 'string' ? profile.email : null;
    } catch (_) { /* Account email is optional; the backup grant is sufficient. */ }
    const lifetime = Number(tokens.expires_in ?? 3600);
    if (!Number.isFinite(lifetime) || lifetime < 0) throw new Error('Google returned an invalid token expiry. Connect again.');
    save({ client, tokens: {
      refresh_token: tokens.refresh_token, access_token: tokens.access_token, expires_at: Date.now() + lifetime * 1000
    }, email });
    lastError = null;
    return { success: true };
  } catch (e) { lastError = e.message; throw e; }
  finally { connecting = false; clearTimeout(timeout); if (server?.listening) server.close(); }
}

async function disconnect() {
  requireRole('Administrator');
  if (connecting) throw new Error('Finish or cancel Google sign-in in your browser first.');
  if (uploadController) throw new Error('Wait for the current backup upload to finish.');
  const token = state.tokens?.refresh_token;
  clearConnection();
  lastError = null;
  if (token) {
    try {
      await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST',
        body: new URLSearchParams({ token }), signal: AbortSignal.timeout(10000) });
    } catch (_) { /* Local token is removed even if the network is offline. */ }
  }
  return { success: true };
}

async function uploadBackup(filePath) {
  if (connecting) return { success: false, skipped: true, reason: 'sign_in_pending' };
  if (!state.tokens?.refresh_token) return { success: false, skipped: true };
  if (!storage?.isEncryptionAvailable()) {
    lastError = 'Secure account storage is unavailable on this device. Your local backup is safe.';
    return { success: false, error: lastError };
  }
  if (uploadController) throw new Error('Another Google backup upload is in progress.');
  uploadController = new AbortController();
  const timer = setTimeout(() => uploadController?.abort(), 30000);
  const signal = uploadController.signal;
  try {
    if (!state.tokens.access_token || Number(state.tokens.expires_at || 0) < Date.now() + 60000) {
      const tokens = await jsonRequest(TOKEN_URL, { method: 'POST', signal, body: new URLSearchParams({
        ...state.client, refresh_token: state.tokens.refresh_token, grant_type: 'refresh_token'
      }) });
      const lifetime = Number(tokens.expires_in ?? 3600);
      if (typeof tokens.access_token !== 'string' || !tokens.access_token || !Number.isFinite(lifetime) || lifetime < 0) {
        throw new Error('Google returned an incomplete token refresh. Retry connecting your account.');
      }
      save({ ...state, tokens: {
        refresh_token: typeof tokens.refresh_token === 'string' && tokens.refresh_token ? tokens.refresh_token : state.tokens.refresh_token,
        access_token: tokens.access_token, expires_at: Date.now() + lifetime * 1000
      } });
    }
    const headers = { Authorization: `Bearer ${state.tokens.access_token}` };
    let folderId = state.folderId;
    if (folderId) {
      try {
        const folder = await jsonRequest(`${DRIVE_URL}/${encodeURIComponent(folderId)}?fields=id,trashed`, { headers, signal });
        if (folder.trashed) folderId = null;
      } catch (e) { if (e.status === 404) folderId = null; else throw e; }
    }
    if (!folderId) {
      const folder = await jsonRequest(DRIVE_URL, { method: 'POST', signal,
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'School System Backups', mimeType: 'application/vnd.google-apps.folder' }) });
      if (!folder.id) throw new Error('Google Drive could not create the backup folder.');
      folderId = folder.id;
      save({ ...state, folderId });
    }
    const boundary = `school_backup_${crypto.randomBytes(18).toString('hex')}`;
    const fileName = path.basename(filePath);
    const metadata = JSON.stringify({ name: fileName, parents: [folderId], description: 'Full School System SQLite database backup' });
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadata}\r\n--${boundary}\r\nContent-Type: application/vnd.sqlite3\r\n\r\n`),
      fs.readFileSync(filePath), Buffer.from(`\r\n--${boundary}--\r\n`)
    ]);
    const file = await jsonRequest('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,webViewLink', {
      method: 'POST', signal, headers: { ...headers, 'Content-Type': `multipart/related; boundary=${boundary}` }, body
    });
    if (!file.id) throw new Error('Google Drive did not confirm the upload.');
    const lastUpload = { at: new Date().toISOString(), id: file.id, fileName: file.name || fileName,
      webViewLink: file.webViewLink || `https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view` };
    save({ ...state, lastUpload });
    lastError = null;
    return { success: true, ...lastUpload };
  } catch (e) {
    lastError = e.name === 'AbortError' ? 'Google upload timed out. Your local backup is safe. Retry Backup Now when online.' : e.message;
    if (e.invalidGrant) {
      try { clearConnection(); }
      catch (storageError) { lastError += ` ${storageError.message}`; }
    }
    return { success: false, error: lastError };
  } finally { clearTimeout(timer); uploadController = null; }
}

module.exports = { initialize, getStatus, configure, connect, disconnect, uploadBackup };
