const path = require('path');
const fs = require('fs');
const { initDatabase, getDb, closeDatabase } = require('../src/database/db');
const auth = require('../src/services/auth');
const sessions = require('../src/services/sessions');
const classes = require('../src/services/classes');
const students = require('../src/services/students');
const fees = require('../src/services/fees');
const vouchers = require('../src/services/vouchers');
const payments = require('../src/services/payments');

async function main() {
  const p = path.join(__dirname, 'workflow-test.db');
  if (fs.existsSync(p)) fs.unlinkSync(p);
  await initDatabase(p);

  const login = auth.login({ username: 'admin', password: 'root' });
  console.log('login', login.user.username);

  const s = sessions.create({
    session_name: '2026-2027',
    start_date: '2026-04-01',
    end_date: '2027-03-31',
    status: 'Active'
  });
  const c = classes.create({
    class_name: 'Grade 1',
    class_code: 'G1',
    session_id: s.id,
    status: 'Active'
  });
  const st = students.create({
    student_name: 'Ali Khan',
    father_name: 'Ahmed Khan',
    admission_date: '2026-04-01',
    session_id: s.id,
    class_id: c.id,
    phone: '03001234567'
  });
  console.log('student', st.student_code);

  const fsId = fees.createStructure({
    name: 'Grade 1 Fees',
    session_id: s.id,
    class_id: c.id,
    effective_date: '2026-04-01',
    components: [
      { component_name: 'Tuition Fee', amount: 5000, frequency: 'Monthly' },
      { component_name: 'Transport Fee', amount: 1500, frequency: 'Monthly' }
    ]
  });

  fees.createDiscount({
    student_id: st.id,
    session_id: s.id,
    discount_type: 'Percentage',
    discount_value: 10,
    effective_date: '2026-04-01'
  });

  const preview = fees.previewAssignment({
    session_id: s.id,
    class_id: c.id,
    fee_structure_id: fsId.id
  });
  console.log('assignment preview', {
    students: preview.students_found,
    gross: preview.total_gross,
    discount: preview.total_discounts,
    net: preview.total_net
  });

  fees.assignFees({
    session_id: s.id,
    class_id: c.id,
    fee_structure_id: fsId.id,
    effective_date: '2026-04-01'
  });

  const vp = vouchers.previewGenerate({
    session_id: s.id,
    class_id: c.id,
    month: 4,
    year: 2026,
    due_date: '2026-04-10'
  });
  console.log('voucher preview', { new: vp.new_vouchers, payable: vp.total_outstanding });

  const gen = vouchers.generate({
    session_id: s.id,
    class_id: c.id,
    month: 4,
    year: 2026,
    due_date: '2026-04-10'
  });
  console.log('generated', gen.count);

  const list = vouchers.list({ session_id: s.id });
  const v = list[0];
  console.log('voucher', v.voucher_number, v.total_payable, v.status);

  const pay = payments.collect({
    voucher_id: v.id,
    amount: 2000,
    payment_method: 'Cash',
    payment_date: '2026-04-05'
  });
  console.log('partial payment', pay);

  const v2 = vouchers.get(v.id);
  console.log('after pay', v2.status, v2.paid_amount, v2.remaining_balance);

  // duplicate voucher should fail / be zero
  const vp2 = vouchers.previewGenerate({
    session_id: s.id,
    class_id: c.id,
    month: 4,
    year: 2026,
    due_date: '2026-04-10'
  });
  console.log('duplicate check new vouchers', vp2.new_vouchers);

  closeDatabase();
  fs.unlinkSync(p);
  console.log('WORKFLOW OK');
}

main().catch((e) => {
  console.error('FAIL', e);
  process.exit(1);
});
