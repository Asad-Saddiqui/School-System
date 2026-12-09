// Creates the first Admin (with sample data) directly in the data file. Run ONLY while the app is closed.
// Usage: npm run seed [username] [password]
const path = require('path');
const crypto = require('crypto');
const { openDb } = require('../src/core/db');
const { createApi } = require('../src/core/api');

(async () => {
  const file = path.join(process.env.APPDATA, 'school-system', 'data', 'school.db');
  const db = await openDb(file);
  if (db.value('SELECT COUNT(*) FROM users') > 0) {
    console.log('This database already has users. Nothing changed.');
    return;
  }
  const username = process.argv[2] || 'asad';
  const password = process.argv[3] || crypto.randomBytes(7).toString('base64url');
  createApi(db).call('auth.setup', {
    school_name: 'Sunrise Public School', full_name: 'Asad', username, password, password_confirm: password, load_sample: true
  });
  db.close();
  console.log(`\nDone. Start the app with: npm start\n  Username: ${username}\n  Password: ${password}\n`);
})();
