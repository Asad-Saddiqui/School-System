const {
  fail, reqText, reqDate, reqInt, optText, audit, getSettings, today, pad, periodFromDate
} = require('../util');
const { chargesWithDue, guardianAdvance, assertOpen } = require('../ledger');

const state = (n) => `Rs. ${Number(n).toLocaleString('en-US')}`;

module.exports = (db) => {
  const dueByStudent = () => {
    const map = new Map();
    for (const c of chargesWithDue(db)) map.set(c.student_id, (map.get(c.student_id) || 0) + Math.max(c.due, 0));
    return map;
  };

  function nextRoll(sessionId, classId, sectionId) {
    return db.value(
      `SELECT COALESCE(MAX(roll_no), 0) + 1 FROM enrollments
       WHERE session_id = ? AND class_id = ? AND COALESCE(section_id, 0) = COALESCE(?, 0)`,
      [sessionId, classId, sectionId || null]);
  }

  function checkPlacement(sessionId, classId, sectionId) {
    if (!db.get('SELECT 1 FROM classes WHERE id = ? AND session_id = ?', [classId, sessionId])) {
      fail('Choose a class that belongs to this session');
    }
    if (sectionId && !db.get('SELECT 1 FROM sections WHERE id = ? AND class_id = ?', [sectionId, classId])) {
      fail('Choose a section that belongs to this class');
    }
  }

  /** Money still counted as received for this student (active payments only). */
  const receivedFor = (studentId) => db.value(`
    SELECT COALESCE(SUM(a.amount), 0) FROM payment_allocations a
    JOIN payments p ON p.id = a.payment_id AND p.status = 'Active'
    JOIN charges c ON c.id = a.charge_id WHERE c.student_id = ?`, [studentId]);

  /** Removes a student and everything that belongs to them. Callers make sure no active payment depends on it. */
  function removeStudentRows(id) {
    db.run('DELETE FROM payment_allocations WHERE charge_id IN (SELECT id FROM charges WHERE student_id = ?)', [id]);
    db.run('DELETE FROM charges WHERE student_id = ?', [id]);
    db.run('DELETE FROM discounts WHERE student_id = ?', [id]);
    db.run('DELETE FROM promotion_items WHERE student_id = ?', [id]);
    db.run('DELETE FROM enrollments WHERE student_id = ?', [id]);
    db.run('DELETE FROM students WHERE id = ?', [id]);
  }

  function nextCode() {
    const prefix = getSettings(db).student_prefix || 'STU-';
    const rows = db.all('SELECT student_code FROM students');
    let max = 0;
    for (const r of rows) {
      const n = parseInt(String(r.student_code).replace(/\D/g, ''), 10);
      if (Number.isInteger(n) && n > max) max = n;
    }
    return `${prefix}${pad(max + 1, 6)}`;
  }

  function saveGuardian(a, ctx) {
    const name = reqText(a.name, 'Guardian name');
    const f = [name, optText(a.relation) || 'Father', optText(a.phone), optText(a.phone2),
      optText(a.cnic), optText(a.address)];
    if (a.id) {
      const g = db.get('SELECT * FROM guardians WHERE id = ?', [a.id]);
      if (!g) fail('Guardian not found');
      const status = a.status === 'Inactive' ? 'Inactive' : 'Active';
      db.run(`UPDATE guardians SET name=?, relation=?, phone=?, phone2=?, cnic=?, address=?, status=? WHERE id=?`,
        [...f, status, g.id]);
      audit(db, ctx.user, 'update', 'guardians', g.id, { name });
      return { id: g.id };
    }
    const r = db.run(`INSERT INTO guardians (name, relation, phone, phone2, cnic, address) VALUES (?,?,?,?,?,?)`, f);
    audit(db, ctx.user, 'create', 'guardians', r.lastId, { name });
    return { id: r.lastId };
  }

  return {
    // ---------------- guardians ----------------
    'guardians.list': (a = {}) => {
      const q = `%${String(a.q || '').trim()}%`;
      const rows = db.all(`
        SELECT g.*, (SELECT COUNT(*) FROM students s WHERE s.guardian_id = g.id) AS students
        FROM guardians g
        WHERE (g.name LIKE ? OR g.phone LIKE ? OR g.cnic LIKE ?
           OR EXISTS (SELECT 1 FROM students s WHERE s.guardian_id = g.id AND (s.name LIKE ? OR s.student_code LIKE ?)))
        ORDER BY g.name`, [q, q, q, q, q]);
      const due = new Map();
      for (const c of chargesWithDue(db)) due.set(c.guardian_id, (due.get(c.guardian_id) || 0) + Math.max(c.due, 0));
      return rows.map((g) => ({ ...g, due: due.get(g.id) || 0 }));
    },

    'guardians.get': (a) => {
      const g = db.get('SELECT * FROM guardians WHERE id = ?', [a.id]);
      if (!g) fail('Guardian not found');
      const dues = dueByStudent();
      const students = db.all(`SELECT * FROM students WHERE guardian_id = ? ORDER BY id`, [g.id]).map((s) => {
        const e = a.session_id ? db.get(`
          SELECT e.*, c.name AS class_name, sec.name AS section_name FROM enrollments e
          JOIN classes c ON c.id = e.class_id LEFT JOIN sections sec ON sec.id = e.section_id
          WHERE e.student_id = ? AND e.session_id = ?`, [s.id, a.session_id]) : null;
        return { ...s, due: dues.get(s.id) || 0, enrollment: e || null };
      });
      return {
        ...g, students,
        due: students.reduce((n, s) => n + s.due, 0),
        advance: guardianAdvance(db, g.id)
      };
    },

    'guardians.save': (a, ctx) => saveGuardian(a, ctx),

    'guardians.merge': (a, ctx) => db.tx(() => {
      const from = Number(a.from_id), to = Number(a.to_id);
      if (!from || !to || from === to) fail('Choose two different guardians');
      if (!db.get('SELECT 1 FROM guardians WHERE id = ?', [from]) || !db.get('SELECT 1 FROM guardians WHERE id = ?', [to])) {
        fail('Guardian not found');
      }
      const target = db.get('SELECT name FROM guardians WHERE id = ?', [to]);
      db.run('UPDATE students SET guardian_id = ? WHERE guardian_id = ?', [to, from]);
      db.run('UPDATE students SET contact_guardian_id = ? WHERE contact_guardian_id = ?', [to, from]);
      db.run('UPDATE payments SET guardian_id = ? WHERE guardian_id = ?', [to, from]);
      db.run('UPDATE discounts SET guardian_id = ? WHERE guardian_id = ?', [to, from]);
      // Active challans of the old guardian are void: families must be billed together.
      db.run(`UPDATE challans SET status='Void', void_reason='Guardian merged' WHERE guardian_id = ? AND status='Active'`, [from]);
      db.run('UPDATE challans SET guardian_id = ?, guardian_name = ? WHERE guardian_id = ?', [to, target.name, from]);
      db.run('DELETE FROM guardians WHERE id = ?', [from]);
      audit(db, ctx.user, 'merge', 'guardians', to, { from });
      return { ok: true };
    }),

    // Deletes the whole family: students, their fee records, challans, bank proofs and any reversed payments.
    // Refused while the family still has received (active) payments: reverse those first.
    'guardians.remove': (a, ctx) => db.tx(() => {
      const g = db.get('SELECT * FROM guardians WHERE id = ?', [a.id]);
      if (!g) fail('Guardian not found');
      const active = db.value("SELECT COUNT(*) FROM payments WHERE guardian_id = ? AND status = 'Active'", [g.id]);
      if (active) fail(`This family has ${active} received payment(s). Reverse them first (Payments → Payment history), then delete.`);
      const kids = db.all('SELECT id, name FROM students WHERE guardian_id = ?', [g.id]);
      for (const k of kids) {
        if (receivedFor(k.id) > 0) fail(`${k.name} has received payments. Reverse them first.`);
      }
      const files = db.all('SELECT stored_name FROM challan_proofs WHERE challan_id IN (SELECT id FROM challans WHERE guardian_id = ?)', [g.id]).map((r) => r.stored_name);
      for (const k of kids) removeStudentRows(k.id);
      db.run('DELETE FROM challan_proofs WHERE challan_id IN (SELECT id FROM challans WHERE guardian_id = ?)', [g.id]);
      db.run('DELETE FROM challans WHERE guardian_id = ?', [g.id]);
      db.run('DELETE FROM payment_allocations WHERE payment_id IN (SELECT id FROM payments WHERE guardian_id = ?)', [g.id]);
      db.run('DELETE FROM payments WHERE guardian_id = ?', [g.id]);
      db.run('DELETE FROM discounts WHERE guardian_id = ?', [g.id]);
      db.run('UPDATE students SET contact_guardian_id = NULL WHERE contact_guardian_id = ?', [g.id]);
      db.run('DELETE FROM guardians WHERE id = ?', [g.id]);
      audit(db, ctx.user, 'delete', 'guardians', g.id, { name: g.name, students: kids.length });
      return { ok: true, students: kids.length, files };
    }),

    // ---------------- students ----------------
    'students.nextCode': () => ({ code: nextCode() }),

    'students.list': (a = {}) => {
      const q = `%${String(a.q || '').trim()}%`;
      const where = ['(s.name LIKE ? OR s.student_code LIKE ? OR g.name LIKE ? OR g.phone LIKE ?)'];
      const params = [q, q, q, q];
      if (a.guardian_id) { where.push('s.guardian_id = ?'); params.push(a.guardian_id); }
      if (a.status) { where.push('s.status = ?'); params.push(a.status); }
      let join = 'LEFT JOIN enrollments e ON 0';
      if (a.session_id) {
        join = 'JOIN enrollments e ON e.student_id = s.id AND e.session_id = ?';
        params.unshift(a.session_id);
        if (a.class_id) { where.push('e.class_id = ?'); params.push(a.class_id); }
        if (a.section_id) { where.push('e.section_id = ?'); params.push(a.section_id); }
        if (a.enrollment_status) { where.push('e.status = ?'); params.push(a.enrollment_status); }
      }
      const dues = dueByStudent();
      return db.all(`
        SELECT s.id, s.student_code, s.name, s.status, s.guardian_id, g.name AS guardian_name, g.phone AS guardian_phone,
               e.id AS enrollment_id, e.class_id, e.section_id, e.roll_no, e.status AS enrollment_status,
               c.name AS class_name, c.sort_order AS class_order, sec.name AS section_name
        FROM students s JOIN guardians g ON g.id = s.guardian_id
        ${join}
        LEFT JOIN classes c ON c.id = e.class_id
        LEFT JOIN sections sec ON sec.id = e.section_id
        WHERE ${where.join(' AND ')}
        ORDER BY c.sort_order, sec.name, e.roll_no, s.name`, params)
        .map((s) => ({ ...s, due: dues.get(s.id) || 0 }));
    },

    'students.get': (a) => {
      const s = db.get(`SELECT s.*, g.name AS guardian_name, g.phone AS guardian_phone
        FROM students s JOIN guardians g ON g.id = s.guardian_id WHERE s.id = ?`, [a.id]);
      if (!s) fail('Student not found');
      const enrollments = db.all(`
        SELECT e.*, ss.name AS session_name, c.name AS class_name, sec.name AS section_name
        FROM enrollments e JOIN sessions ss ON ss.id = e.session_id JOIN classes c ON c.id = e.class_id
        LEFT JOIN sections sec ON sec.id = e.section_id
        WHERE e.student_id = ? ORDER BY ss.start_date DESC`, [s.id]);
      const charges = chargesWithDue(db, 'c.student_id = ?', [s.id]);
      return {
        ...s, enrollments, charges,
        due: charges.reduce((n, c) => n + Math.max(c.due, 0), 0)
      };
    },

    'students.save': (a, ctx) => db.tx(() => {
      const name = reqText(a.name, 'Student name');
      const admission = a.admission_date ? reqDate(a.admission_date, 'Admission date') : today();
      if (a.dob) reqDate(a.dob, 'Date of birth');

      if (a.id) {
        const s = db.get('SELECT * FROM students WHERE id = ?', [a.id]);
        if (!s) fail('Student not found');
        const gid = Number(a.guardian_id || s.guardian_id);
        if (!db.get('SELECT 1 FROM guardians WHERE id = ?', [gid])) fail('Choose a guardian');
        db.run(`UPDATE students SET name=?, dob=?, gender=?, b_form=?, guardian_id=?, contact_guardian_id=?, admission_date=? WHERE id=?`,
          [name, optText(a.dob), optText(a.gender), optText(a.b_form), gid,
            a.contact_guardian_id ? Number(a.contact_guardian_id) : null, admission, s.id]);
        if (gid !== s.guardian_id) {
          // Bills move with the family: old challans of either family are voided so they get reissued.
          const ids = db.all('SELECT DISTINCT month_id FROM challans WHERE guardian_id IN (?,?) AND status=\'Active\'', [s.guardian_id, gid]);
          if (ids.length) {
            db.run(`UPDATE challans SET status='Void', void_reason='Billing guardian changed' WHERE guardian_id IN (?,?) AND status='Active'`,
              [s.guardian_id, gid]);
          }
        }
        audit(db, ctx.user, 'update', 'students', s.id, { name, guardian_id: gid });
        return { id: s.id };
      }

      // ---- create ----
      const sessionId = Number(a.session_id);
      const classId = Number(a.class_id);
      if (!sessionId) fail('Choose a session');
      assertOpen(db, sessionId);
      checkPlacement(sessionId, classId, a.section_id ? Number(a.section_id) : null);
      let gid = Number(a.guardian_id);
      if (!gid && a.new_guardian) gid = saveGuardian(a.new_guardian, ctx).id;
      if (!gid || !db.get('SELECT 1 FROM guardians WHERE id = ?', [gid])) fail('Choose or add a guardian');
      const code = optText(a.student_code) || nextCode();
      if (db.get('SELECT 1 FROM students WHERE student_code = ?', [code])) fail('Student code already exists');
      const r = db.run(`INSERT INTO students (student_code, name, dob, gender, b_form, guardian_id, contact_guardian_id, admission_date)
        VALUES (?,?,?,?,?,?,?,?)`,
        [code, name, optText(a.dob), optText(a.gender), optText(a.b_form), gid,
          a.contact_guardian_id ? Number(a.contact_guardian_id) : null, admission]);
      const sid = r.lastId;
      const sectionId = a.section_id ? Number(a.section_id) : null;
      db.run('INSERT INTO enrollments (student_id, session_id, class_id, section_id, roll_no) VALUES (?,?,?,?,?)',
        [sid, sessionId, classId, sectionId, a.roll_no ? reqInt(a.roll_no, 'Roll no', { min: 1 }) : nextRoll(sessionId, classId, sectionId)]);
      const opening = a.opening_dues ? reqInt(a.opening_dues, 'Opening dues') : 0;
      if (opening > 0) {
        const sess = db.get('SELECT * FROM sessions WHERE id = ?', [sessionId]);
        const p = periodFromDate(sess.start_date);
        const prev = p % 100 === 1 ? p - 89 : p - 1;
        db.run(`INSERT INTO charges (session_id, month_id, period, student_id, kind, description, amount)
                VALUES (?,?,?,?,?,?,?)`, [sessionId, null, prev, sid, 'opening', 'Previous balance (opening)', opening]);
      }
      audit(db, ctx.user, 'create', 'students', sid, { name, code, session_id: sessionId });
      return { id: sid, code };
    }),

    'students.enroll': (a, ctx) => db.tx(() => {
      const s = db.get('SELECT * FROM students WHERE id = ?', [a.student_id]);
      if (!s) fail('Student not found');
      assertOpen(db, a.session_id);
      checkPlacement(a.session_id, Number(a.class_id), a.section_id ? Number(a.section_id) : null);
      if (db.get('SELECT 1 FROM enrollments WHERE student_id = ? AND session_id = ?', [s.id, a.session_id])) {
        fail('Student is already enrolled in this session');
      }
      const sec = a.section_id ? Number(a.section_id) : null;
      db.run('INSERT INTO enrollments (student_id, session_id, class_id, section_id, roll_no) VALUES (?,?,?,?,?)',
        [s.id, a.session_id, Number(a.class_id), sec, nextRoll(a.session_id, Number(a.class_id), sec)]);
      db.run(`UPDATE students SET status = 'Active' WHERE id = ?`, [s.id]);
      audit(db, ctx.user, 'enroll', 'students', s.id, { session_id: a.session_id });
      return { ok: true };
    }),

    // Mid-session class / section change. Fees already generated stay; the new class applies from the next generation.
    'students.move': (a, ctx) => db.tx(() => {
      const e = db.get('SELECT * FROM enrollments WHERE student_id = ? AND session_id = ?', [a.student_id, a.session_id]);
      if (!e) fail('Student is not enrolled in this session');
      assertOpen(db, a.session_id);
      const sec = a.section_id ? Number(a.section_id) : null;
      checkPlacement(a.session_id, Number(a.class_id), sec);
      const roll = (e.class_id === Number(a.class_id) && (e.section_id || 0) === (sec || 0))
        ? e.roll_no : nextRoll(a.session_id, Number(a.class_id), sec);
      db.run('UPDATE enrollments SET class_id = ?, section_id = ?, roll_no = ? WHERE id = ?',
        [Number(a.class_id), sec, roll, e.id]);
      audit(db, ctx.user, 'move', 'students', a.student_id, { class_id: a.class_id, section_id: sec });
      return { ok: true };
    }),

    'students.withdraw': (a, ctx) => db.tx(() => {
      const e = db.get('SELECT * FROM enrollments WHERE student_id = ? AND session_id = ?', [a.student_id, a.session_id]);
      if (!e) fail('Student is not enrolled in this session');
      const left = a.left_date ? reqDate(a.left_date, 'Leaving date') : today();
      db.run(`UPDATE enrollments SET status = 'Withdrawn', left_date = ? WHERE id = ?`, [left, e.id]);
      db.run(`UPDATE students SET status = 'Withdrawn' WHERE id = ?`, [a.student_id]);
      audit(db, ctx.user, 'withdraw', 'students', a.student_id, { left, reason: a.reason || '' });
      return { ok: true };
    }),

    'students.reinstate': (a, ctx) => db.tx(() => {
      const e = db.get('SELECT * FROM enrollments WHERE student_id = ? AND session_id = ?', [a.student_id, a.session_id]);
      if (!e) fail('Student is not enrolled in this session');
      db.run(`UPDATE enrollments SET status = 'Active', left_date = NULL WHERE id = ?`, [e.id]);
      db.run(`UPDATE students SET status = 'Active' WHERE id = ?`, [a.student_id]);
      audit(db, ctx.user, 'reinstate', 'students', a.student_id);
      return { ok: true };
    }),

    // Deletes the student with all fee records. Refused only while money received for them is still counted.
    'students.remove': (a, ctx) => db.tx(() => {
      const s = db.get('SELECT * FROM students WHERE id = ?', [a.id]);
      if (!s) fail('Student not found');
      const got = receivedFor(s.id);
      if (got > 0) fail(`${state(got)} was received for ${s.name}. Reverse those payments first (Payments → Payment history), or withdraw the student instead.`);
      const charges = db.value('SELECT COUNT(*) FROM charges WHERE student_id = ?', [s.id]);
      removeStudentRows(s.id);
      if (!db.value('SELECT COUNT(*) FROM students WHERE guardian_id = ?', [s.guardian_id])) {
        db.run("UPDATE challans SET status = 'Void', void_reason = 'Family has no students left' WHERE guardian_id = ? AND status = 'Active'", [s.guardian_id]);
      }
      audit(db, ctx.user, 'delete', 'students', s.id, { name: s.name, charges });
      return { ok: true, guardian_id: s.guardian_id, charges };
    }),

    // ---------------- promotion ----------------
    'promotion.preview': (a) => {
      const from = Number(a.from_session_id), to = Number(a.to_session_id);
      if (!from || !to || from === to) fail('Choose two different sessions');
      const fromClasses = db.all('SELECT * FROM classes WHERE session_id = ? ORDER BY sort_order, name', [from]);
      const toClasses = db.all('SELECT * FROM classes WHERE session_id = ? ORDER BY sort_order, name', [to]);
      for (const c of toClasses) c.sections = db.all('SELECT * FROM sections WHERE class_id = ? ORDER BY name', [c.id]);
      const where = ['e.session_id = ?', `e.status = 'Active'`];
      const params = [from];
      if (a.class_id) { where.push('e.class_id = ?'); params.push(a.class_id); }
      if (a.section_id) { where.push('e.section_id = ?'); params.push(a.section_id); }
      const dues = dueByStudent();
      const rows = db.all(`
        SELECT e.id AS enrollment_id, e.student_id, e.class_id, e.section_id, e.roll_no, s.name, s.student_code,
               c.name AS class_name, sec.name AS section_name,
               EXISTS (SELECT 1 FROM enrollments x WHERE x.student_id = e.student_id AND x.session_id = ${to}) AS already
        FROM enrollments e JOIN students s ON s.id = e.student_id JOIN classes c ON c.id = e.class_id
        LEFT JOIN sections sec ON sec.id = e.section_id
        WHERE ${where.join(' AND ')} ORDER BY c.sort_order, sec.name, e.roll_no`, params);

      const pickSection = (cls, sectionName) => {
        if (!cls) return null;
        const same = cls.sections.find((s) => s.name === sectionName);
        return (same || cls.sections[0] || {}).id || null;
      };
      return {
        toClasses,
        students: rows.map((r) => {
          const idx = fromClasses.findIndex((c) => c.id === r.class_id);
          const nextName = fromClasses[idx + 1] ? fromClasses[idx + 1].name : null;
          const target = nextName ? toClasses.find((c) => c.name === nextName) : null;
          const action = nextName ? 'Promote' : 'Graduate';
          return {
            ...r, due: dues.get(r.student_id) || 0, already: !!r.already,
            action, to_class_id: target ? target.id : null,
            to_section_id: pickSection(target, r.section_name),
            same_class_id: (toClasses.find((c) => c.name === r.class_name) || {}).id || null,
            prev_class_id: (idx > 0 ? (toClasses.find((c) => c.name === fromClasses[idx - 1].name) || {}).id : null) || null
          };
        })
      };
    },

    'promotion.apply': (a, ctx) => db.tx(() => {
      const from = Number(a.from_session_id), to = Number(a.to_session_id);
      if (!from || !to || from === to) fail('Choose two different sessions');
      assertOpen(db, to);
      const fromSession = db.get('SELECT * FROM sessions WHERE id = ?', [from]);
      if (!fromSession) fail('Session not found');
      if (!Array.isArray(a.items) || !a.items.length) fail('Nothing to apply');
      const batch = db.run('INSERT INTO promotion_batches (from_session_id, to_session_id, user_name) VALUES (?,?,?)',
        [from, to, ctx.user ? ctx.user.username : null]).lastId;
      const counts = {};
      for (const it of a.items) {
        if (it.action === 'Skip') continue;
        const e = db.get(`SELECT e.*, s.name AS student_name, s.status AS student_status FROM enrollments e
          JOIN students s ON s.id = e.student_id WHERE e.student_id = ? AND e.session_id = ?`, [it.student_id, from]);
        if (!e || e.status !== 'Active') fail(`${it.student_id}: student is not active in the source session`);
        if (db.get('SELECT 1 FROM enrollments WHERE student_id = ? AND session_id = ?', [it.student_id, to])) {
          fail(`${e.student_name} is already enrolled in the target session`);
        }
        let newId = null;
        let oldStatus;
        let leftDate = null;
        if (['Promote', 'Demote', 'Detain'].includes(it.action)) {
          const classId = Number(it.to_class_id);
          const sec = it.to_section_id ? Number(it.to_section_id) : null;
          if (!classId) fail(`${e.student_name}: choose the target class`);
          checkPlacement(to, classId, sec);
          newId = db.run('INSERT INTO enrollments (student_id, session_id, class_id, section_id, roll_no) VALUES (?,?,?,?,?)',
            [it.student_id, to, classId, sec, nextRoll(to, classId, sec)]).lastId;
          oldStatus = { Promote: 'Promoted', Demote: 'Demoted', Detain: 'Detained' }[it.action];
        } else if (['Withdraw', 'Graduate'].includes(it.action)) {
          oldStatus = it.action === 'Withdraw' ? 'Withdrawn' : 'Graduated';
          leftDate = fromSession.end_date;
          db.run('UPDATE students SET status = ? WHERE id = ?',
            [it.action === 'Withdraw' ? 'Withdrawn' : 'Graduated', it.student_id]);
        } else fail(`Unknown action ${it.action}`);
        db.run('UPDATE enrollments SET status = ?, left_date = ? WHERE id = ?', [oldStatus, leftDate, e.id]);
        db.run(`INSERT INTO promotion_items (batch_id, student_id, action, old_enrollment_id, old_status, old_left_date,
                new_enrollment_id, prev_student_status) VALUES (?,?,?,?,?,?,?,?)`,
          [batch, it.student_id, it.action, e.id, e.status, e.left_date, newId, e.student_status]);
        counts[it.action] = (counts[it.action] || 0) + 1;
      }
      if (!Object.keys(counts).length) fail('Nothing to apply');
      audit(db, ctx.user, 'promotion', 'promotion_batches', batch, counts);
      return { batch_id: batch, counts };
    }),

    'promotion.batches': () => db.all(`
      SELECT b.*, f.name AS from_name, t.name AS to_name,
        (SELECT COUNT(*) FROM promotion_items i WHERE i.batch_id = b.id) AS items
      FROM promotion_batches b JOIN sessions f ON f.id = b.from_session_id JOIN sessions t ON t.id = b.to_session_id
      ORDER BY b.id DESC`),

    'promotion.items': (a) => db.all(`
      SELECT i.*, s.name AS student_name, s.student_code FROM promotion_items i
      JOIN students s ON s.id = i.student_id WHERE i.batch_id = ? ORDER BY s.name`, [a.batch_id]),

    'promotion.undo': (a, ctx) => db.tx(() => {
      const b = db.get('SELECT * FROM promotion_batches WHERE id = ?', [a.batch_id]);
      if (!b) fail('Batch not found');
      if (b.undone) fail('This batch was already undone');
      const items = db.all('SELECT * FROM promotion_items WHERE batch_id = ?', [b.id]);
      for (const it of items) {
        if (it.new_enrollment_id && db.value('SELECT COUNT(*) FROM charges WHERE student_id = ? AND session_id = ?', [it.student_id, b.to_session_id])) {
          const n = db.value('SELECT name FROM students WHERE id = ?', [it.student_id]);
          fail(`Cannot undo: fees were already generated for ${n} in the new session`);
        }
      }
      for (const it of items) {
        if (it.new_enrollment_id) db.run('DELETE FROM enrollments WHERE id = ?', [it.new_enrollment_id]);
        db.run('UPDATE enrollments SET status = ?, left_date = ? WHERE id = ?', [it.old_status, it.old_left_date, it.old_enrollment_id]);
        if (it.prev_student_status) db.run('UPDATE students SET status = ? WHERE id = ?', [it.prev_student_status, it.student_id]);
      }
      db.run('UPDATE promotion_batches SET undone = 1 WHERE id = ?', [b.id]);
      audit(db, ctx.user, 'promotion_undo', 'promotion_batches', b.id);
      return { ok: true, reverted: items.length };
    })
  };
};
