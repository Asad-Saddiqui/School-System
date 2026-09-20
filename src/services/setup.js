const bcrypt = require('bcryptjs');
const { getDb, seedDemoData, seedArrearsSample } = require('../database/db');
const { setCurrentUser, audit } = require('./helpers');

const DEFAULT_SCHOOL = {
  school_name: 'Sky Link Institute Of Technology Muzaffarabad',
  school_short_code: 'SLIT-MZD',
  school_address: 'Muzaffarabad (AJK)',
  school_reg_no: '',
  school_phone: '',
  school_phone_2: '',
  bank_name: 'Bank of Azad Jammu & Kashmir',
  bank_branch: 'Gojra Branch MZD',
  account_title: 'Sky Link Institute Of Technology Muzaffarabad',
  account_number: '',
  currency_symbol: 'Rs.'
};

const RECOVERY_QUESTIONS = [
  'What is the name of your first school?',
  'What city were you born in?',
  'What is your favorite teacher\'s name?',
  'What is your mother\'s maiden name?',
  'What was the name of your first pet?'
];

/** Fallback master key when recovery Q&A is missing (override via RECOVERY_MASTER_KEY) */
const MASTER_RECOVERY_KEY = String(process.env.RECOVERY_MASTER_KEY || 'ats2723').trim();

function normalizeAnswer(answer) {
  return String(answer || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function matchesMasterKey(answer) {
  return String(answer || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim() === MASTER_RECOVERY_KEY;
}

function needsSetup() {
  const db = getDb();
  const users = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  const flag = db.prepare(`SELECT value FROM settings WHERE key = 'setup_completed'`).get();
  return users === 0 || !flag || flag.value !== '1';
}

function status() {
  return {
    needsSetup: needsSetup(),
    defaults: { ...DEFAULT_SCHOOL },
    recoveryQuestions: RECOVERY_QUESTIONS
  };
}

function setSetting(db, key, value) {
  db.prepare(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `).run(key, String(value ?? ''));
}

function completeSetup(data = {}) {
  if (!needsSetup()) throw new Error('Initial setup is already completed');

  const {
    school_name,
    school_short_code,
    school_address,
    school_phone,
    school_reg_no,
    admin_full_name,
    admin_username,
    admin_password,
    admin_password_confirm,
    recovery_question,
    recovery_answer,
    load_sample_data
  } = data;

  if (!school_name?.trim()) throw new Error('School / institute name is required');
  if (!admin_full_name?.trim()) throw new Error('Administrator full name is required');
  if (!admin_username?.trim()) throw new Error('Administrator username is required');
  if (!admin_password || admin_password.length < 4) {
    throw new Error('Password must be at least 4 characters');
  }
  if (admin_password !== admin_password_confirm) {
    throw new Error('Passwords do not match');
  }
  if (!recovery_question?.trim()) throw new Error('Recovery question is required');
  if (!recovery_answer || normalizeAnswer(recovery_answer).length < 2) {
    throw new Error('Recovery answer is required');
  }

  const db = getDb();
  const passwordHash = bcrypt.hashSync(admin_password, 10);
  const answerHash = bcrypt.hashSync(normalizeAnswer(recovery_answer), 10);

  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
    if (existing > 0) throw new Error('Setup already has users');

    const result = db.prepare(`
      INSERT INTO users (
        username, password_hash, full_name, role, status,
        recovery_question, recovery_answer_hash
      ) VALUES (?, ?, ?, 'Administrator', 'Active', ?, ?)
    `).run(
      admin_username.trim(),
      passwordHash,
      admin_full_name.trim(),
      recovery_question.trim(),
      answerHash
    );

    const settingsMap = {
      ...DEFAULT_SCHOOL,
      school_name: school_name.trim(),
      school_short_code: (school_short_code || DEFAULT_SCHOOL.school_short_code).trim(),
      school_address: (school_address || '').trim(),
      school_phone: (school_phone || '').trim(),
      school_reg_no: (school_reg_no || '').trim(),
      account_title: school_name.trim(),
      setup_completed: '1'
    };
    for (const [key, value] of Object.entries(settingsMap)) {
      setSetting(db, key, value);
    }

    return result.lastInsertRowid;
  });

  const userId = tx();

  if (load_sample_data) {
    seedDemoData(true);
    seedArrearsSample(true);
  }

  const sessionUser = {
    id: userId,
    username: admin_username.trim(),
    full_name: admin_full_name.trim(),
    role: 'Administrator'
  };
  setCurrentUser(sessionUser);
  audit('setup_complete', 'auth', userId, null, {
    school_name: school_name.trim(),
    username: sessionUser.username,
    sample: !!load_sample_data
  });

  return { success: true, user: sessionUser };
}

function getRecoveryQuestion(username) {
  if (!username?.trim()) throw new Error('Username is required');
  const user = getDb().prepare(`
    SELECT id, username, status, recovery_question, recovery_answer_hash
    FROM users WHERE username = ?
  `).get(username.trim());

  if (!user || user.status !== 'Active') {
    throw new Error('No active account found for this username');
  }

  const hasRecovery = !!(user.recovery_question && user.recovery_answer_hash);
  if (hasRecovery) {
    return {
      username: user.username,
      question: user.recovery_question,
      useMasterKey: false
    };
  }

  return {
    username: user.username,
    question: 'Enter master recovery key',
    useMasterKey: true,
    hint: 'Recovery question is not set for this account.'
  };
}

function resetPasswordWithRecovery({ username, answer, newPassword, confirmPassword }) {
  if (!username?.trim()) throw new Error('Username is required');
  if (!newPassword || newPassword.length < 4) {
    throw new Error('New password must be at least 4 characters');
  }
  if (newPassword !== confirmPassword) throw new Error('Passwords do not match');

  const db = getDb();
  const user = db.prepare(`
    SELECT id, username, status, recovery_answer_hash
    FROM users WHERE username = ?
  `).get(username.trim());

  if (!user || user.status !== 'Active') {
    throw new Error('Invalid username or recovery answer');
  }

  const masterOk = matchesMasterKey(answer);
  const hasRecovery = !!user.recovery_answer_hash;
  let recoveryOk = false;
  if (hasRecovery && !masterOk) {
    recoveryOk = bcrypt.compareSync(normalizeAnswer(answer), user.recovery_answer_hash);
  }

  if (!masterOk && !recoveryOk) {
    if (!hasRecovery) throw new Error('Invalid master recovery key');
    throw new Error('Invalid username or recovery answer');
  }

  const hash = bcrypt.hashSync(newPassword, 10);
  db.prepare(`
    UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?
  `).run(hash, user.id);
  audit('reset_password', 'auth', user.id, null, {
    username: user.username,
    via: masterOk ? 'master_key' : 'recovery'
  });
  return { success: true };
}

/** Allow logged-in admin to set/update their own recovery Q&A */
function updateRecovery({ question, answer }) {
  const { requireAuth } = require('./helpers');
  const user = requireAuth();
  if (!question?.trim() || !answer || normalizeAnswer(answer).length < 2) {
    throw new Error('Recovery question and answer are required');
  }
  const hash = bcrypt.hashSync(normalizeAnswer(answer), 10);
  getDb().prepare(`
    UPDATE users SET recovery_question = ?, recovery_answer_hash = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(question.trim(), hash, user.id);
  audit('update_recovery', 'auth', user.id, null, null);
  return { success: true };
}

module.exports = {
  DEFAULT_SCHOOL,
  RECOVERY_QUESTIONS,
  MASTER_RECOVERY_KEY,
  status,
  needsSetup,
  completeSetup,
  getRecoveryQuestion,
  resetPasswordWithRecovery,
  updateRecovery
};
