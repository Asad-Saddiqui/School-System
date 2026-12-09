// Realistic sample school: one session, classes, families (incl. a family with 3 children), discounts,
// generated fees and challans, and a few payments. Used by setup ("load sample data") and Settings.
const { periodOf } = require('./util');

const CLASSES = ['Nursery', 'Prep', 'Class 1', 'Class 2', 'Class 3', 'Class 4', 'Class 5'];
const EXTRA_SECTION = new Set(['Class 1', 'Class 3']);
const OLD = '2025-04-01';
const NEW = '2026-08-15';

const FAMILIES = [
  { g: { name: 'Muhammad Aslam Khan', relation: 'Father', phone: '0300-1112233', address: 'Sector F-8, Muzaffarabad' },
    kids: [['Ali Aslam', 'Male', 'Class 5', 'A', OLD], ['Sara Aslam', 'Female', 'Class 3', 'A', OLD], ['Omar Aslam', 'Male', 'Class 1', 'A', OLD]] },
  { g: { name: 'Tariq Mehmood', relation: 'Father', phone: '0301-2223344', address: 'Upper Chattar' },
    kids: [['Hina Tariq', 'Female', 'Class 4', 'A', OLD], ['Bilal Tariq', 'Male', 'Prep', 'A', OLD]] },
  { g: { name: 'Nasreen Bibi', relation: 'Mother', phone: '0302-3334455', address: 'Kohala Road' },
    kids: [['Zainab Fatima', 'Female', 'Class 2', 'A', OLD, 1500]] },
  { g: { name: 'Imran Siddiqui', relation: 'Father', phone: '0303-4445566', address: 'Naluchi' },
    kids: [['Hamza Imran', 'Male', 'Class 3', 'B', OLD], ['Maryam Imran', 'Female', 'Class 1', 'B', OLD]] },
  { g: { name: 'Shabbir Ahmed', relation: 'Father', phone: '0304-5556677', address: 'Domel' },
    kids: [['Usman Shabbir', 'Male', 'Class 2', 'A', NEW]] },
  { g: { name: 'Rukhsana Kausar', relation: 'Mother', phone: '0305-6667788', address: 'Shaukat Lines' },
    kids: [['Ayesha Rukhsana', 'Female', 'Nursery', 'A', NEW], ['Danish Rukhsana', 'Male', 'Class 4', 'A', OLD]] },
  { g: { name: 'Javed Iqbal', relation: 'Father', phone: '0306-7778899', address: 'Gojra' },
    kids: [['Faizan Javed', 'Male', 'Class 5', 'A', OLD]] },
  { g: { name: 'Abdul Rasheed', relation: 'Uncle', phone: '0307-8889900', address: 'Ambore' },
    kids: [['Noor Fatima', 'Female', 'Prep', 'A', OLD], ['Hassan Raza', 'Male', 'Class 1', 'A', OLD]] }
];

function load(call, now = new Date()) {
  if (call('sessions.list').length || call('students.list', {}).length) {
    throw new Error('Sample data can only be loaded into an empty system');
  }
  const session = call('sessions.create', { name: '2026-27', start_date: '2026-09-01', end_date: '2027-08-31' }).id;
  const heads = Object.fromEntries(call('heads.list').map((h) => [h.name, h.id]));

  const cls = {};
  CLASSES.forEach((name, i) => {
    cls[name] = call('classes.save', { session_id: session, name }).id;
    call('sections.save', { class_id: cls[name], name: 'A' });
    if (EXTRA_SECTION.has(name)) call('sections.save', { class_id: cls[name], name: 'B' });
    call('structure.save', { session_id: session, class_id: cls[name], items: [
      { head_id: heads['Tuition Fee'], amount: 1500 + i * 250 },
      { head_id: heads['Admission Fee'], amount: 2000 },
      { head_id: heads['Annual Charges'], amount: 1000, month_no: 1 },
      { head_id: heads['Exam Fee'], amount: 500, month_no: 4 }
    ] });
  });
  const sections = {};
  for (const c of call('classes.list', { session_id: session })) {
    for (const s of c.sections) sections[`${c.name}:${s.name}`] = s.id;
  }

  const ids = {};
  for (const fam of FAMILIES) {
    let guardianId = null;
    for (const [name, gender, className, sec, admitted, opening] of fam.kids) {
      const payload = {
        name, gender, session_id: session, class_id: cls[className], section_id: sections[`${className}:${sec}`],
        admission_date: admitted, opening_dues: opening || 0
      };
      if (guardianId) payload.guardian_id = guardianId; else payload.new_guardian = fam.g;
      const r = call('students.save', payload);
      ids[name] = r.id;
      if (!guardianId) guardianId = call('students.get', { id: r.id }).guardian_id;
    }
    fam.guardianId = guardianId;
  }

  // Discounts (each reason is a different kind of rule)
  call('discounts.save', { session_id: session, scope: 'student', student_id: ids['Ali Aslam'], type: 'percent', value: 10,
    head_id: heads['Tuition Fee'], reason: 'Merit', note: 'Position holder' });
  call('discounts.save', { session_id: session, scope: 'student', student_id: ids['Zainab Fatima'], type: 'fixed', value: 500,
    head_id: heads['Tuition Fee'], reason: 'Poor / Zakat' });
  call('discounts.save', { session_id: session, scope: 'guardian', guardian_id: FAMILIES[3].guardianId, type: 'percent', value: 50,
    head_id: heads['Tuition Fee'], reason: 'Staff Child', note: 'Teacher’s children' });

  // Generate fees up to the current month (at least the first two months so there are previous dues)
  const months = call('sessions.months', { session_id: session });
  const nowP = periodOf(now.getFullYear(), now.getMonth() + 1);
  let upto = months.filter((m) => m.period <= nowP);
  if (upto.length < 2) upto = months.slice(0, 2);
  upto = upto.slice(0, 6);
  const challanFor = (m) => call('challans.generate', { session_id: session, month_id: m.id });
  for (const m of upto) call('fees.generate', { session_id: session, month_id: m.id });

  // Payments: one family clears everything, one pays part, one pays in advance (before the last month is billed)
  const dueOf = (g) => call('guardians.get', { id: g.guardianId }).due;
  const prevMonths = upto.slice(0, -1);
  if (prevMonths.length) challanFor(prevMonths[prevMonths.length - 1]);
  const payDate = `${upto[0].year}-${String(upto[0].month).padStart(2, '0')}-12`;
  call('payments.collect', { guardian_id: FAMILIES[1].guardianId, amount: dueOf(FAMILIES[1]), paid_on: payDate, method: 'Cash' });
  call('payments.collect', { guardian_id: FAMILIES[0].guardianId, amount: 6000, paid_on: payDate, method: 'Bank', reference: 'TRX-48210' });
  call('payments.collect', { guardian_id: FAMILIES[6].guardianId, amount: dueOf(FAMILIES[6]) + 1000, paid_on: payDate, method: 'Online', reference: 'JC-77120' });
  call('payments.collect', { guardian_id: FAMILIES[3].guardianId, amount: dueOf(FAMILIES[3]), paid_on: payDate, method: 'Cash' });
  call('payments.collect', { guardian_id: FAMILIES[2].guardianId, amount: dueOf(FAMILIES[2]), paid_on: payDate, method: 'Bank', reference: 'TRX-55120' });
  call('payments.collect', { guardian_id: FAMILIES[4].guardianId, amount: 6000, paid_on: payDate, method: 'Cash' });
  challanFor(upto[upto.length - 1]);

  // Expenses for each month so far (salaries, rent, bills, supplies)
  const eh = Object.fromEntries(call('expense.heads').map((h) => [h.name, h.id]));
  upto.forEach((m, i) => {
    const day = (n) => `${m.year}-${String(m.month).padStart(2, '0')}-${String(n).padStart(2, '0')}`;
    call('expenses.save', { spent_on: day(5), head_id: eh.Rent, amount: 6000, paid_to: 'Building owner', method: 'Bank', reference: `RENT-${m.month}` });
    call('expenses.save', { spent_on: day(7), head_id: eh.Salaries, amount: 12000 + i * 500, paid_to: 'Teaching & office staff', method: 'Bank', reference: `PAY-${m.month}`, note: 'Monthly salaries' });
    call('expenses.save', { spent_on: day(12), head_id: eh.Electricity, amount: 1500 + i * 120, paid_to: 'Electricity department', method: 'Cash' });
    if (i % 2 === 0) call('expenses.save', { spent_on: day(18), head_id: eh['Stationery & Supplies'], amount: 1000 + i * 100, paid_to: 'Al-Noor Stationers', method: 'Cash', note: 'Registers, chalk, markers' });
    if (i === 1) call('expenses.save', { spent_on: day(20), head_id: eh['Events & Activities'], amount: 2500, paid_to: 'Event decorators', method: 'Cash', note: 'Annual sports day' });
    call('expenses.save', { spent_on: day(22), head_id: eh['Internet & Phone'], amount: 1200, paid_to: 'PTCL', method: 'Online' });
  });

  // A second session ready for the yearly promotion exercise
  call('sessions.create', { name: '2027-28', start_date: '2027-09-01', end_date: '2028-08-31', copy_from_id: session });
  return { session, students: Object.keys(ids).length, families: FAMILIES.length };
}

module.exports = { load };
