const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const MONTH_SHORT = MONTH_NAMES.map((m) => m.slice(0, 3));

class AppError extends Error {}
const fail = (msg) => { throw new AppError(msg); };

const DEFAULT_SETTINGS = {
  school_name: 'School System',
  school_address: '',
  school_phone: '',
  currency: 'Rs.',
  student_prefix: 'STU-',
  due_day: '10',
  late_fee_enabled: '0',
  late_fee_amount: '500',
  allow_advance: '1',
  prorate_first_month: '0',
  sibling_discount_enabled: '0',
  sibling_discount_percent: '10',
  challan_layout: 'three',    // three | auto | separate
  auto_update: '1',           // install a newer version automatically when the app starts
  school_logo: '',            // PNG data URL (resized by the app)
  challan_show_nil: '1',
  bank_name: '',
  bank_account: '',
  bank_note: ''
};

function getSettings(db) {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of db.all('SELECT key, value FROM settings')) out[r.key] = r.value;
  return out;
}
function setSetting(db, key, value) {
  db.run(`INSERT INTO settings (key, value) VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value`, [key, String(value ?? '')]);
}

function audit(db, user, action, entity, entityId, detail) {
  db.run('INSERT INTO audit_log (user_name, action, entity, entity_id, detail) VALUES (?,?,?,?,?)', [
    user ? user.username : 'system', action, entity || null,
    entityId == null ? null : String(entityId),
    detail == null ? null : (typeof detail === 'string' ? detail : JSON.stringify(detail))
  ]);
}

const pad = (n, w = 2) => String(n).padStart(w, '0');
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const periodOf = (year, month) => year * 100 + month;
const periodFromDate = (iso) => periodOf(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)));
const periodLabel = (period) => `${MONTH_SHORT[(period % 100) - 1]} ${Math.floor(period / 100)}`;

function isDate(s) {
  return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));
}
function reqDate(s, label) {
  if (!isDate(s)) fail(`${label} must be a valid date`);
  return s;
}
function reqText(s, label) {
  const v = String(s ?? '').trim();
  if (!v) fail(`${label} is required`);
  return v;
}
function reqInt(v, label, { min = 0 } = {}) {
  const n = Number(v);
  if (!Number.isInteger(n)) fail(`${label} must be a whole number`);
  if (n < min) fail(`${label} must be at least ${min}`);
  return n;
}
const optText = (s) => {
  const v = String(s ?? '').trim();
  return v === '' ? null : v;
};
const daysInMonth = (year, month) => new Date(year, month, 0).getDate();

const crypto = require('crypto');
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O/1/I so a bank clerk can't misread it
/** Random, hard-to-guess bank code like 7K3QX9M2PA. `taken(code)` must return true when it is already used. */
function newChallanCode(taken) {
  for (let i = 0; i < 50; i++) {
    const bytes = crypto.randomBytes(10);
    let code = '';
    for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
    if (!taken(code)) return code;
  }
  throw new Error('Could not create a unique challan code');
}
const formatCode = (c) => (c ? `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}` : '');

module.exports = {
  newChallanCode, formatCode,
  MONTH_NAMES, MONTH_SHORT, AppError, fail, DEFAULT_SETTINGS, getSettings, setSetting, audit,
  pad, today, periodOf, periodFromDate, periodLabel, isDate, reqDate, reqText, reqInt, optText,
  daysInMonth
};
