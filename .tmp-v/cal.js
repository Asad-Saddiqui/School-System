const { app, BrowserWindow } = require('electron');
const fs = require('fs'), path = require('path'), os = require('os');
const print = require('D:/school_system/src/core/print.js');
const HEADS = ['Tuition Fee', 'Transport', 'Annual Charges'];
const NAMES = ['Muhammad Abdullah Rehman Siddiqui', 'Fatima Zahra Abdul Rehman', 'Ayesha Siddiqa Rehman', 'Hamza Bin Abdul Rehman', 'Zainab Fatima Noor Khan', 'Omar Farooq Ahmed', 'Ali Raza', 'Sara Khan'];
function makeChallan({ H, G, disc, adj, late, k, longName }) {
  const kids = NAMES.slice(0, k).map((n, i) => ({
    student_id: i, name: longName ? n : n.split(' ')[0], code: 'S' + i, class_name: 'Class ' + (i + 1), section_name: 'A', roll_no: i + 1,
    lines: HEADS.slice(0, H).map((h, j) => ({ charge_id: 10 + j, description: `${h} - November 2026`, amount: 3000, discount: disc && j === 0 ? 300 : 0, discount_note: disc && j === 0 ? 'Merit' : null, net: 2700, due: 2700 })),
    prev: Array.from({ length: G }, (_, g) => ({ charge_id: 100 + g, description: `${HEADS[g % H]} - ${['Aug', 'Sep', 'Oct', 'Jun', 'Jul', 'May', 'Apr'][g]} 2026`, period_label: `${['Aug', 'Sep', 'Oct', 'Jun', 'Jul', 'May', 'Apr'][g]} 2026`, due: 3000 })),
    current_net: 3000 * H, adjusted: 0, prev_total: 3000 * G, subtotal: 3000 * (H + G)
  }));
  return { id: 1, challan_no: 'FC-2026-11-0001', code: 'ABCDEFGHJK', status: 'Active', snapshot: {
    school: { currency: 'Rs.' }, guardian: { name: 'Muhammad Abdul Rehman Siddiqui', phone: '0300-1234567' }, session: '2026-27', month_label: 'November 2026',
    issue_date: '2026-11-01', due_date: '2026-11-10', children: kids,
    totals: { current: 9000 * k, adjusted: adj ? 500 : 0, previous: 9000 * k, total: 18000 * k, late_fee: late ? 500 : 0, after_due_total: 18500 * k, advance: 0 } } };
}
const settings = { school_name: 'Al-Noor Public School & College', school_address: 'Sector F-8, Muzaffarabad', school_phone: '05822-123456', currency: 'Rs.', bank_name: 'Bank of AJK', bank_account: 'A/C 1234', school_logo: '', challan_layout: 'three' };
module.exports = { makeChallan, settings, print };
if (require.main === module) app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false, width: 1123, height: 794, useContentSize: true });
  const samples = [];
  for (const H of [1, 2, 3]) for (const G of [0, 2, 5]) for (const x of [0, 2]) for (const k of [1, 4, 8]) for (const longName of [0, 1]) {
    const spec = { H, G, disc: x >= 1 ? 1 : 0, adj: x === 2 ? 1 : 0, late: x === 2 ? 1 : 0, k, longName };
    fs.writeFileSync(path.join(os.tmpdir(), 'cal.html'), print.challansDocument([makeChallan(spec)], settings, 'three', 'row'));
    await w.loadFile(path.join(os.tmpdir(), 'cal.html'));
    await w.webContents.executeJavaScript(`(() => { const s = document.createElement('style'); s.textContent = '.copy{height:auto !important}.rowpage{height:auto !important}'; document.head.append(s); })()`);
    const hgt = await w.webContents.executeJavaScript(`document.querySelector('.copy').getBoundingClientRect().height`);
    samples.push({ ...spec, hgt });
  }
  fs.writeFileSync(process.argv[2], JSON.stringify(samples));
  console.log('SAMPLES', samples.length);
  app.exit(0);
});
