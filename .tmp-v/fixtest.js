const fs = require('fs');
let t = fs.readFileSync('tests/challan-layout.test.js', 'utf8').split('\n');
const i = t.findIndex((l) => l.includes('Students:<'));
t[i] = "  assert.ok(/Students:<\/span> <b>Ali Aslam<\/b> <i>\([^)]*\)<\/i>, <b>Sara Aslam<\/b> <i>\([^)]*\)<\/i>, <b>Omar Aslam<\/b>/.test(copy), 'names separated by commas');";
fs.writeFileSync('tests/challan-layout.test.js', t.join('\n'));
