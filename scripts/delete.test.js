const assert = require('node:assert/strict');
const test = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const database = require('../src/database/db');
const helpers = require('../src/services/helpers');
const sessions = require('../src/services/sessions');
const classes = require('../src/services/classes');
const students = require('../src/services/students');
const guardians = require('../src/services/guardians');
const enrollments = require('../src/services/enrollments');
const fees = require('../src/services/fees');
const vouchers = require('../src/services/vouchers');
const payments = require('../src/services/payments');

const workspace = path.resolve(__dirname, '..');
const temporaryRoot = path.join(workspace, '.tmp', `delete-test-${process.pid}-${Date.now()}`);
const dbFile = path.join(temporaryRoot, 'delete-test.db');
const receiptsDir = path.join(temporaryRoot, 'challan-receipts');

function asUser(role, id = 1, username = 'tester') {
  helpers.setCurrentUser({ id, username, full_name: username, role });
}

test('student delete and fee assignment delete preserve integrity and enforce RBAC', async () => {
  fs.mkdirSync(receiptsDir, { recursive: true });
  try {
    await database.initDatabase(dbFile, { seedDemo: false });
    const db = database.getDb();

    db.prepare(`
      INSERT INTO users (id, username, password_hash, full_name, role, status)
      VALUES
        (1, 'admin', 'hash', 'Admin User', 'Administrator', 'Active'),
        (2, 'acct', 'hash', 'Accountant User', 'Accountant', 'Active'),
        (3, 'staff', 'hash', 'Staff User', 'Staff', 'Active')
    `).run();

    asUser('Administrator', 1, 'admin');

    const sess = sessions.create({
      session_name: '2026-2027',
      start_date: '2026-04-01',
      end_date: '2027-03-31',
      status: 'Active'
    });
    const cls = classes.create({
      class_name: 'Grade 1',
      class_code: 'G1',
      session_id: sess.id,
      status: 'Active'
    });

    const st1 = students.create({
      student_name: 'Student One',
      father_name: 'Parent Shared',
      admission_date: '2026-04-01',
      session_id: sess.id,
      class_id: cls.id,
      guardian: { guardian_name: 'Parent Shared', phone: '03001112222', relation_to_student: 'Father' }
    });
    const st2 = students.create({
      student_name: 'Student Two',
      father_name: 'Parent Shared',
      admission_date: '2026-04-02',
      session_id: sess.id,
      class_id: cls.id,
      guardian: { guardian_name: 'Parent Shared', phone: '03001112222', relation_to_student: 'Father' }
    });

    // Verify search returns linked guardian details and supports searching by guardian phone/name
    const searchRows = students.search({ q: '03001112222' });
    assert.equal(searchRows.length, 2);
    assert.equal(searchRows[0].guardian_name, 'Parent Shared');
    assert.equal(searchRows[0].guardian_relation, 'Father');
    assert.equal(searchRows[0].guardian_phone, '03001112222');

    const fsRes = fees.createStructure({
      name: 'G1 Monthly',
      session_id: sess.id,
      class_id: cls.id,
      effective_date: '2026-04-01',
      components: [
        { component_name: 'Tuition Fee', amount: 5000, frequency: 'Monthly' },
        { component_name: 'Admission Fee', amount: 1000, frequency: 'One-Time' }
      ]
    });
    const fsList = fees.listStructures({ q: 'Admission' });
    assert.equal(fsList.length, 1);
    assert.equal(fsList[0].monthly_amount, 5000);
    assert.equal(fsList[0].total_amount, 6000);
    assert.equal(fsList[0].component_count, 2);
    assert.equal(fsList[0].class_code, 'G1');
    fees.updateStructure({ id: fsRes.id, name: 'G1 Monthly Updated', effective_date: '2026-04-01', status: 'Active' });
    const fsDetail = fees.getStructure(fsRes.id);
    assert.equal(fsDetail.name, 'G1 Monthly Updated');
    const admComp = fsDetail.components.find((c) => c.component_name === 'Admission Fee');
    fees.updateComponent({ id: admComp.id, component_name: 'Admission Fee', amount: 1200, frequency: 'One-Time', effective_date: '2026-04-01', status: 'Active' });
    assert.equal(fees.getStructure(fsRes.id).total_amount, 6200);

    const discRes = fees.createDiscount({
      student_id: st1.id,
      session_id: sess.id,
      discount_type: 'Fixed',
      discount_value: 500,
      effective_date: '2026-04-01',
      reason: 'Sibling'
    });
    const discList = fees.listDiscounts({ q: 'Sibling', class_id: cls.id });
    assert.equal(discList.length, 1);
    assert.equal(discList[0].class_name, 'Grade 1');
    assert.equal(discList[0].guardian_name, 'Parent Shared');
    assert.throws(() => fees.updateDiscount({ id: discRes.id, discount_type: 'Percentage', discount_value: 150, effective_date: '2026-04-01', status: 'Active' }), /exceed 100/);
    assert.throws(() => fees.createDiscount({ student_id: st1.id, session_id: sess.id, discount_type: 'Fixed', discount_value: -10, effective_date: '2026-04-01' }), /zero or greater/);
    fees.updateDiscount({ id: discRes.id, discount_type: 'Fixed', discount_value: 500, effective_date: '2026-04-01', status: 'Active', reason: 'Sibling updated' });

    // Preview enforcement & component breakdown checks before assigning
    asUser('Staff', 3, 'staff');
    assert.throws(
      () => fees.previewAssignment({ session_id: sess.id, class_id: cls.id, fee_structure_id: fsRes.id }),
      /Insufficient permissions/
    );
    asUser('Administrator', 1, 'admin');
    assert.throws(() => fees.previewAssignment({ session_id: sess.id, class_id: cls.id + 999, fee_structure_id: fsRes.id }));
    const inactiveFs = fees.createStructure({
      name: 'Inactive Temp',
      session_id: sess.id,
      class_id: cls.id,
      effective_date: '2026-04-01',
      components: [{ component_name: 'Tuition Fee', amount: 1000, frequency: 'Monthly' }]
    });
    fees.updateStructure({ id: inactiveFs.id, name: 'Inactive Temp', effective_date: '2026-04-01', status: 'Inactive' });
    assert.throws(() => fees.previewAssignment({ session_id: sess.id, class_id: cls.id, fee_structure_id: inactiveFs.id }), /Active/i);

    const previewBefore = fees.previewAssignment({
      session_id: sess.id,
      class_id: cls.id,
      fee_structure_id: fsRes.id
    });
    assert.equal(previewBefore.students_found, 2);
    assert.equal(previewBefore.unassigned_count, 2);
    assert.equal(previewBefore.monthly_components.length, 1);
    assert.equal(previewBefore.non_monthly_components.length, 1);
    assert.equal(previewBefore.students.every((s) => s.already_assigned === false), true);

    const asg1 = fees.assignFees({
      session_id: sess.id,
      class_id: cls.id,
      fee_structure_id: fsRes.id,
      effective_date: '2026-04-01',
      notes: 'Initial April batch'
    });

    const previewAfter = fees.previewAssignment({
      session_id: sess.id,
      class_id: cls.id,
      fee_structure_id: fsRes.id
    });
    assert.equal(previewAfter.unassigned_count, 0);
    const pSt1 = previewAfter.students.find((s) => s.student_id === st1.id || s.id === st1.id);
    assert.equal(pSt1.already_assigned, true);
    assert.equal(pSt1.previous_net_fee, 4500);
    assert.equal(pSt1.previous_effective_date, '2026-04-01');

    const asgList = fees.listAssignments({ q: 'Initial April' });
    assert.equal(asgList.length, 1);
    assert.equal(asgList[0].total_gross, 10000);
    assert.equal(asgList[0].total_discounts, 500);
    assert.equal(asgList[0].total_net, 9500);

    const asg1Detail = fees.getAssignment(asg1.id);
    assert.equal(asg1Detail.assignment.notes, 'Initial April batch');
    assert.equal(asg1Detail.items.length, 2);
    assert.equal(asg1Detail.components.length, 2);
    assert.equal(asg1Detail.totals.total_net, 9500);

    const asg2 = fees.assignFees({
      session_id: sess.id,
      class_id: cls.id,
      fee_structure_id: fsRes.id,
      effective_date: '2026-05-01'
    });

    // Generate vouchers using latest assignment (asg2)
    vouchers.generate({
      session_id: sess.id,
      class_id: cls.id,
      month: 5,
      year: 2026,
      due_date: '2026-05-10'
    });

    const vList = vouchers.list({ session_id: sess.id });
    assert.equal(vList.length, 2);
    const vSt1 = vList.find((v) => v.student_id === st1.id);
    assert.equal(vSt1.fee_assignment_id, asg2.id);

    // Collect payment with uploaded receipt file for Student One
    const receiptFile = 'challan-test-1.jpg';
    fs.writeFileSync(path.join(receiptsDir, receiptFile), 'fake-image-bytes');
    payments.collect({
      voucher_id: vSt1.id,
      amount: 2000,
      payment_method: 'Bank',
      payment_date: '2026-05-05',
      challan_image: receiptFile
    });

    // Staff cannot delete fee assignment
    asUser('Staff', 3, 'staff');
    assert.throws(() => fees.deleteAssignment(asg1.id), /Insufficient permissions/);

    // Accountant can delete unused fee assignment asg1
    asUser('Accountant', 2, 'acct');
    const delAsg1 = fees.deleteAssignment(asg1.id);
    assert.equal(delAsg1.success, true);
    assert.equal(delAsg1.removed_items, 2);
    assert.equal(delAsg1.detached_vouchers, 0);

    // Administrator deletes asg2 which has linked vouchers: vouchers kept, fee_assignment_id set NULL
    asUser('Administrator', 1, 'admin');
    const delAsg2 = fees.deleteAssignment(asg2.id);
    assert.equal(delAsg2.success, true);
    assert.equal(delAsg2.detached_vouchers, 2);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM fee_assignments').get().c, 0);
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM fee_assignment_items').get().c, 0);
    const vSt1AfterAsgDel = vouchers.get(vSt1.id);
    assert.equal(vSt1AfterAsgDel.fee_assignment_id, null);
    assert.equal(vSt1AfterAsgDel.paid_amount, 2000);

    // Selective student_ids assignment + notes + getAssignment/listAssignments check
    const asgSelective = fees.assignFees({
      session_id: sess.id,
      class_id: cls.id,
      fee_structure_id: fsRes.id,
      effective_date: '2026-06-01',
      notes: 'Only Student One',
      student_ids: [st1.id]
    });
    const selList = fees.listAssignments({ q: 'Only Student' });
    assert.equal(selList.length, 1);
    assert.equal(selList[0].student_count, 1);
    assert.equal(selList[0].total_gross, 5000);
    assert.equal(selList[0].total_discounts, 500);
    assert.equal(selList[0].total_net, 4500);
    const selDetail = fees.getAssignment(asgSelective.id);
    assert.equal(selDetail.items.length, 1);
    assert.equal(selDetail.items[0].student_id, st1.id);
    assert.equal(selDetail.assignment.notes, 'Only Student One');
    fees.deleteAssignment(asgSelective.id);

    // Enriched guardian list/get and enrollment list/history checks
    const gList = guardians.list({ q: 'Student One' });
    assert.equal(gList.length, 1);
    assert.equal(gList[0].student_count, 2);
    assert.match(gList[0].linked_student_names, /Student One/);
    const gDetail = guardians.get(gList[0].id);
    const gSt1 = gDetail.students.find((s) => s.student_id === st1.id);
    assert.equal(gSt1.paid, 2000);
    assert.equal(gSt1.outstanding, 2500);

    const eList = enrollments.list({ q: 'Parent Shared', class_id: cls.id });
    assert.equal(eList.length, 2);
    assert.equal(eList[0].guardian_name, 'Parent Shared');
    assert.equal(eList[0].class_code, 'G1');
    const eHist = enrollments.history(st1.id);
    assert.equal(eHist.length, 1);
    assert.equal(eHist[0].student_code, st1.student_code);

    // Delete summary check for Student One
    const summary1 = students.getDeleteSummary(st1.id);
    assert.equal(summary1.counts.vouchers, 1);
    assert.equal(summary1.counts.payments, 1);
    assert.equal(summary1.counts.total_paid, 2000);

    // Accountant cannot delete student; Staff cannot delete student with vouchers/payments
    asUser('Accountant', 2, 'acct');
    assert.throws(() => students.remove(st1.id, receiptsDir), /Insufficient permissions/);
    asUser('Staff', 3, 'staff');
    assert.throws(() => students.remove(st1.id, receiptsDir), /Only an Administrator/);

    // Staff CAN delete a brand-new student with no vouchers/payments
    const st3 = students.create({
      student_name: 'Student Three',
      father_name: 'Other Parent',
      admission_date: '2026-05-01',
      session_id: sess.id,
      class_id: cls.id,
      guardian: { guardian_name: 'Other Parent', phone: '03009998888' }
    });
    const delSt3 = students.remove(st3.id, receiptsDir);
    assert.equal(delSt3.success, true);
    assert.equal(students.get(st3.id), null);

    // Administrator deletes Student One (with vouchers, payments, ledger, discount, receipt image)
    asUser('Administrator', 1, 'admin');
    const delSt1 = students.remove(st1.id, receiptsDir);
    assert.equal(delSt1.success, true);
    assert.equal(delSt1.removed.vouchers, 1);
    assert.equal(delSt1.removed.payments, 1);
    assert.equal(students.get(st1.id), null);
    assert.equal(fs.existsSync(path.join(receiptsDir, receiptFile)), false);

    // Sibling Student Two & shared guardian remain completely intact
    const st2Check = students.get(st2.id);
    assert.ok(st2Check);
    assert.equal(st2Check.guardian.guardian_name, 'Parent Shared');
    assert.equal(db.prepare('SELECT COUNT(*) AS c FROM fee_vouchers WHERE student_id = ?').get(st2.id).c, 1);

    // Promote Student Two to next session: Accountant denied, Staff allowed
    const sessNext = sessions.create({
      session_name: '2027-2028',
      start_date: '2027-04-01',
      end_date: '2028-03-31',
      status: 'Active'
    });
    const clsNext = classes.create({
      class_name: 'Grade 2',
      class_code: 'G2',
      session_id: sessNext.id,
      status: 'Active'
    });
    asUser('Accountant', 2, 'acct');
    assert.throws(() => enrollments.promote({
      student_id: st2.id,
      new_session_id: sessNext.id,
      new_class_id: clsNext.id,
      enrollment_date: '2027-04-01'
    }), /Insufficient permissions/);
    asUser('Staff', 3, 'staff');
    const promo = enrollments.promote({
      student_id: st2.id,
      new_session_id: sessNext.id,
      new_class_id: clsNext.id,
      enrollment_date: '2027-04-01'
    });
    assert.equal(promo.success, true);
    const st2Hist = enrollments.history(st2.id);
    assert.equal(st2Hist.length, 2);
    assert.equal(st2Hist[0].status, 'Promoted');
    assert.equal(st2Hist[1].status, 'Active');
    asUser('Administrator', 1, 'admin');

    // Individual Fee Assignment + Unified Monthly Voucher / Challan state checks
    const st4 = students.create({
      student_name: 'Student Four',
      father_name: 'Parent Four',
      admission_date: '2027-04-01',
      session_id: sessNext.id,
      class_id: clsNext.id,
      guardian: { guardian_name: 'Parent Four', phone: '03007776666' }
    });
    const fsNext = fees.createStructure({
      name: 'G2 Standard',
      session_id: sessNext.id,
      class_id: clsNext.id,
      effective_date: '2027-04-01',
      components: [{ component_name: 'Tuition Fee', amount: 3000, frequency: 'Monthly' }]
    });
    fees.assignFees({
      session_id: sessNext.id,
      class_id: clsNext.id,
      fee_structure_id: fsNext.id,
      effective_date: '2027-04-01',
      student_ids: [st2.id]
    });
    const nextFeePreview = fees.previewAssignment({
      session_id: sessNext.id,
      class_id: clsNext.id,
      fee_structure_id: fsNext.id
    });
    assert.equal(nextFeePreview.assigned_count, 1);
    assert.equal(nextFeePreview.unassigned_count, 1);
    const pSt2Next = nextFeePreview.students.find((s) => s.id === st2.id);
    assert.equal(pSt2Next.previous_structure_name, 'G2 Standard');

    const vPrev1 = vouchers.previewGenerate({
      session_id: sessNext.id,
      class_id: clsNext.id,
      month: 4,
      year: 2027,
      due_date: '2027-04-10'
    });
    assert.equal(vPrev1.total_students, 2);
    assert.equal(vPrev1.new_vouchers, 1);
    assert.equal(vPrev1.missing_assignment, 1);
    assert.equal(vPrev1.all_students.find((s) => s.id === st2.id).challan_state, 'ready');
    assert.equal(vPrev1.all_students.find((s) => s.id === st4.id).challan_state, 'no_assignment');

    const vSingle = vouchers.generate({
      session_id: sessNext.id,
      class_id: clsNext.id,
      month: 4,
      year: 2027,
      due_date: '2027-04-10',
      student_ids: [st2.id]
    });
    assert.equal(vSingle.count, 1);

    const vPrev2 = vouchers.previewGenerate({
      session_id: sessNext.id,
      class_id: clsNext.id,
      month: 4,
      year: 2027,
      due_date: '2027-04-10'
    });
    assert.equal(vPrev2.already_generated, 1);
    assert.equal(vPrev2.new_vouchers, 0);
    assert.equal(vPrev2.generated_total, 3000);
    assert.equal(vPrev2.generated_paid, 0);
    assert.equal(vPrev2.generated_outstanding, 3000);
    assert.equal(vPrev2.all_students.find((s) => s.id === st2.id).challan_state, 'generated');

    vouchers.cancel(vSingle.ids[0]);
    const vPrev3 = vouchers.previewGenerate({
      session_id: sessNext.id,
      class_id: clsNext.id,
      month: 4,
      year: 2027,
      due_date: '2027-04-10'
    });
    assert.equal(vPrev3.cancelled_count, 1);
    assert.equal(vPrev3.new_vouchers, 0);
    assert.equal(vPrev3.all_students.find((s) => s.id === st2.id).challan_state, 'cancelled');

    // Audit records exist for deletions
    const delAudits = db.prepare(`SELECT module, record_id FROM audit_logs WHERE action = 'delete'`).all();
    assert.ok(delAudits.some((a) => a.module === 'fee_assignments' && Number(a.record_id) === asg2.id));
    assert.ok(delAudits.some((a) => a.module === 'students' && Number(a.record_id) === st1.id));

    // Invalid IDs fail cleanly
    assert.throws(() => students.remove(0, receiptsDir), /valid student/);
    assert.throws(() => students.remove(999999, receiptsDir), /Student not found/);
    assert.throws(() => fees.deleteAssignment(0), /valid fee assignment/);
    assert.throws(() => fees.deleteAssignment(999999), /Fee assignment not found/);
  } finally {
    helpers.setCurrentUser(null);
    database.closeDatabase({ save: false });
    const resolved = path.resolve(temporaryRoot);
    const allowedRoot = path.join(workspace, '.tmp') + path.sep;
    if (resolved.startsWith(allowedRoot)) fs.rmSync(resolved, { recursive: true, force: true });
  }
});

