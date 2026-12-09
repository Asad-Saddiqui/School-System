const bcrypt = require('bcryptjs');
const { fail, reqText, audit, getSettings, setSetting, DEFAULT_SETTINGS, optText } = require('../util');

const DEFAULT_HEADS = [
  ['Tuition Fee', 'monthly', 1],
  ['Admission Fee', 'one-time', 0],
  ['Annual Charges', 'yearly', 0],
  ['Exam Fee', 'yearly', 0],
  ['Transport', 'monthly', 0]
];

module.exports = (db) => {
  const toUser = (u) => ({ id: u.id, username: u.username, full_name: u.full_name, role: u.role });
  const checkPassword = (p) => {
    if (!p || String(p).length < 6) fail('Password must be at least 6 characters');
  };

  return {
    'auth.status': () => ({ needsSetup: db.value('SELECT COUNT(*) FROM users') === 0 }),

    'auth.setup': (a) => db.tx(() => {
      if (db.value('SELECT COUNT(*) FROM users') > 0) fail('Setup is already completed');
      const school = reqText(a.school_name, 'School name');
      const full = reqText(a.full_name, 'Your name');
      const username = reqText(a.username, 'Username');
      checkPassword(a.password);
      if (a.password !== a.password_confirm) fail('Passwords do not match');
      const r = db.run('INSERT INTO users (username, password_hash, full_name, role) VALUES (?,?,?,?)',
        [username, bcrypt.hashSync(a.password, 10), full, 'Admin']);
      setSetting(db, 'school_name', school);
      for (const [name, kind, sib] of DEFAULT_HEADS) {
        db.run('INSERT INTO fee_heads (name, kind, sibling_eligible) VALUES (?,?,?)', [name, kind, sib]);
      }
      const user = { id: r.lastId, username, full_name: full, role: 'Admin' };
      audit(db, user, 'setup', 'users', r.lastId, { school });
      return { user };
    }),

    'auth.login': (a) => {
      const u = db.get('SELECT * FROM users WHERE username = ?', [String(a.username || '').trim()]);
      if (!u || u.status !== 'Active' || !bcrypt.compareSync(String(a.password || ''), u.password_hash)) {
        fail('Invalid username or password');
      }
      db.run(`UPDATE users SET last_login = datetime('now') WHERE id = ?`, [u.id]);
      audit(db, u, 'login', 'users', u.id);
      return { user: toUser(u) };
    },

    'auth.changePassword': (a, ctx) => {
      const u = db.get('SELECT * FROM users WHERE id = ?', [ctx.user.id]);
      if (!bcrypt.compareSync(String(a.current || ''), u.password_hash)) fail('Current password is incorrect');
      checkPassword(a.password);
      db.run('UPDATE users SET password_hash = ? WHERE id = ?', [bcrypt.hashSync(a.password, 10), u.id]);
      audit(db, ctx.user, 'change_password', 'users', u.id);
      return { ok: true };
    },

    'users.list': () => db.all('SELECT id, username, full_name, role, status, created_at, last_login FROM users ORDER BY role, username'),

    'users.create': (a, ctx) => {
      const username = reqText(a.username, 'Username');
      const full = reqText(a.full_name, 'Full name');
      if (!['Admin', 'Staff'].includes(a.role)) fail('Choose a role');
      checkPassword(a.password);
      if (db.get('SELECT 1 FROM users WHERE username = ?', [username])) fail('Username already exists');
      const r = db.run('INSERT INTO users (username, password_hash, full_name, role) VALUES (?,?,?,?)',
        [username, bcrypt.hashSync(a.password, 10), full, a.role]);
      audit(db, ctx.user, 'create', 'users', r.lastId, { username, role: a.role });
      return { id: r.lastId };
    },

    'users.update': (a, ctx) => db.tx(() => {
      const u = db.get('SELECT * FROM users WHERE id = ?', [a.id]);
      if (!u) fail('User not found');
      const role = a.role || u.role;
      const status = a.status || u.status;
      if (!['Admin', 'Staff'].includes(role) || !['Active', 'Inactive'].includes(status)) fail('Invalid role or status');
      if ((u.role === 'Admin' && (role !== 'Admin' || status !== 'Active'))) {
        const others = db.value(`SELECT COUNT(*) FROM users WHERE role='Admin' AND status='Active' AND id <> ?`, [u.id]);
        if (!others) fail('At least one active Admin is required');
      }
      db.run('UPDATE users SET full_name = ?, role = ?, status = ? WHERE id = ?',
        [reqText(a.full_name ?? u.full_name, 'Full name'), role, status, u.id]);
      if (a.password) {
        checkPassword(a.password);
        db.run('UPDATE users SET password_hash = ? WHERE id = ?', [bcrypt.hashSync(a.password, 10), u.id]);
      }
      audit(db, ctx.user, 'update', 'users', u.id, { role, status, password_reset: !!a.password });
      return { ok: true };
    }),

    'settings.get': () => getSettings(db),

    'settings.save': (a, ctx) => db.tx(() => {
      for (const key of Object.keys(DEFAULT_SETTINGS)) {
        if (a[key] === undefined) continue;
        let v = String(a[key]);
        if (['due_day'].includes(key)) {
          const n = Number(v);
          if (!Number.isInteger(n) || n < 1 || n > 28) fail('Due day must be between 1 and 28');
        }
        if (['late_fee_amount', 'sibling_discount_percent'].includes(key)) {
          const n = Number(v);
          if (!Number.isInteger(n) || n < 0) fail('Amounts must be whole numbers');
          if (key === 'sibling_discount_percent' && n > 100) fail('Percent cannot exceed 100');
        }
        if (key === 'school_name') v = reqText(v, 'School name');
        if (key === 'challan_layout' && !['three', 'auto', 'separate'].includes(v)) fail('Invalid layout');
        if (key === 'school_logo' && v !== '' && (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(v) || v.length > 700000)) fail('Logo must be a PNG image under 500 KB');
        setSetting(db, key, optText(v) ?? '');
      }
      audit(db, ctx.user, 'update', 'settings', null, Object.keys(a));
      return getSettings(db);
    }),

    'audit.list': (a = {}) => {
      const q = `%${String(a.q || '').trim()}%`;
      return db.all(`SELECT * FROM audit_log WHERE (action LIKE ? OR entity LIKE ? OR user_name LIKE ? OR detail LIKE ?)
        ORDER BY id DESC LIMIT 300`, [q, q, q, q]);
    }
  };
};
