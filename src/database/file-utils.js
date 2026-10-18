const fs = require('fs');

// Windows virus scanners and OneDrive can briefly hold a file after it is written.
// Retry replacement without removing the old file or falling back to truncation.
function replaceFileSync(source, destination) {
  const waits = [10, 20, 40, 80, 160];
  for (let attempt = 0; ; attempt += 1) {
    try {
      fs.renameSync(source, destination);
      return;
    } catch (error) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= waits.length) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waits[attempt]);
    }
  }
}

module.exports = { replaceFileSync };
