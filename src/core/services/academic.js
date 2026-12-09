const {
  fail, reqText, reqDate, reqInt, audit, MONTH_NAMES, periodOf
} = require('../util');

module.exports = (db) => {
  function buildMonths(sessionId, start, end) {
    let y = Number(start.slice(0, 4)), m = Number(start.slice(5, 7));
    const endP = periodOf(Number(end.slice(0, 4)), Number(end.slice(5, 7)));
    let no = 1;
    while (periodOf(y, m) <= endP && no <= 18) {
      db.run(`INSERT INTO session_months (session_id, month_no, year, month, period, label)
              VALUES (?,?,?,?,?,?)`,
        [sessionId, no, y, m, periodOf(y, m), `${MONTH_NAMES[m - 1]} ${y}`]);
      no++; m++;
      if (m > 12) { m = 1; y++; }
    }
  }

  const hasActivity = (id) =>
    db.value('SELECT COUNT(*) FROM enrollments WHERE session_id = ?', [id]) > 0 ||
    db.value('SELECT COUNT(*) FROM charges WHERE session_id = ?', [id]) > 0 ||
    db.value('SELECT COUNT(*) FROM challans WHERE session_id = ?', [id]) > 0;

  return {
    'sessions.list': () => db.all(`
      SELECT s.*,
        (SELECT COUNT(*) FROM enrollments e WHERE e.session_id = s.id) AS students,
        (SELECT COUNT(*) FROM classes c WHERE c.session_id = s.id) AS classes
      FROM sessions s ORDER BY s.start_date DESC`),

    'sessions.months': (a) => db.all('SELECT * FROM session_months WHERE session_id = ? ORDER BY month_no', [a.session_id]),

    'sessions.create': (a, ctx) => db.tx(() => {
      const name = reqText(a.name, 'Session name');
      const start = reqDate(a.start_date, 'Start date');
      const end = reqDate(a.end_date, 'End date');
      if (end <= start) fail('End date must be after start date');
      if (db.get('SELECT 1 FROM sessions WHERE name = ?', [name])) fail('A session with this name already exists');
      const first = !db.value('SELECT COUNT(*) FROM sessions');
      const r = db.run('INSERT INTO sessions (name, start_date, end_date, status) VALUES (?,?,?,?)',
        [name, start, end, first ? 'Active' : 'Upcoming']);
      const id = r.lastId;
      buildMonths(id, start, end);
      if (a.copy_from_id) {
        const map = {};
        for (const c of db.all('SELECT * FROM classes WHERE session_id = ?', [a.copy_from_id])) {
          map[c.id] = db.run('INSERT INTO classes (session_id, name, sort_order) VALUES (?,?,?)',
            [id, c.name, c.sort_order]).lastId;
          for (const s of db.all('SELECT * FROM sections WHERE class_id = ?', [c.id])) {
            db.run('INSERT INTO sections (class_id, name) VALUES (?,?)', [map[c.id], s.name]);
          }
        }
        for (const f of db.all('SELECT * FROM fee_structure WHERE session_id = ?', [a.copy_from_id])) {
          db.run('INSERT INTO fee_structure (session_id, class_id, head_id, amount, month_no) VALUES (?,?,?,?,?)',
            [id, map[f.class_id], f.head_id, f.amount, f.month_no]);
        }
      }
      audit(db, ctx.user, 'create', 'sessions', id, { name, copied: !!a.copy_from_id });
      return { id };
    }),

    'sessions.update': (a, ctx) => db.tx(() => {
      const s = db.get('SELECT * FROM sessions WHERE id = ?', [a.id]);
      if (!s) fail('Session not found');
      const name = reqText(a.name, 'Session name');
      if (db.get('SELECT 1 FROM sessions WHERE name = ? AND id <> ?', [name, s.id])) fail('Name already used');
      const start = reqDate(a.start_date, 'Start date');
      const end = reqDate(a.end_date, 'End date');
      if (end <= start) fail('End date must be after start date');
      if ((start !== s.start_date || end !== s.end_date)) {
        if (db.value('SELECT COUNT(*) FROM charges WHERE session_id = ?', [s.id])) {
          fail('Dates cannot change after fees were generated');
        }
        db.run('DELETE FROM session_months WHERE session_id = ?', [s.id]);
        buildMonths(s.id, start, end);
      }
      db.run('UPDATE sessions SET name=?, start_date=?, end_date=? WHERE id=?', [name, start, end, s.id]);
      audit(db, ctx.user, 'update', 'sessions', s.id, { name });
      return { ok: true };
    }),

    'sessions.setStatus': (a, ctx) => db.tx(() => {
      const s = db.get('SELECT * FROM sessions WHERE id = ?', [a.id]);
      if (!s) fail('Session not found');
      if (!['Active', 'Closed', 'Upcoming'].includes(a.status)) fail('Invalid status');
      if (a.status === 'Active') {
        db.run(`UPDATE sessions SET status = 'Closed' WHERE status = 'Active' AND id <> ?`, [s.id]);
      }
      db.run('UPDATE sessions SET status = ? WHERE id = ?', [a.status, s.id]);
      audit(db, ctx.user, 'status', 'sessions', s.id, { status: a.status });
      return { ok: true };
    }),

    'sessions.remove': (a, ctx) => {
      const s = db.get('SELECT * FROM sessions WHERE id = ?', [a.id]);
      if (!s) fail('Session not found');
      if (hasActivity(s.id)) fail('This session has students or fees and cannot be deleted');
      db.run('DELETE FROM sessions WHERE id = ?', [s.id]);
      audit(db, ctx.user, 'delete', 'sessions', s.id, { name: s.name });
      return { ok: true };
    },

    'classes.list': (a) => {
      const classes = db.all(`
        SELECT c.*, (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = c.id) AS students
        FROM classes c WHERE c.session_id = ? ORDER BY c.sort_order, c.name`, [a.session_id]);
      for (const c of classes) {
        c.sections = db.all(`
          SELECT s.*, (SELECT COUNT(*) FROM enrollments e WHERE e.section_id = s.id) AS students
          FROM sections s WHERE s.class_id = ? ORDER BY s.name`, [c.id]);
      }
      return classes;
    },

    'classes.save': (a, ctx) => {
      const name = reqText(a.name, 'Class name');
      if (a.id) {
        const c = db.get('SELECT * FROM classes WHERE id = ?', [a.id]);
        if (!c) fail('Class not found');
        if (db.get('SELECT 1 FROM classes WHERE session_id = ? AND name = ? AND id <> ?', [c.session_id, name, c.id])) {
          fail('Class name already exists in this session');
        }
        const order = a.sort_order === undefined || a.sort_order === '' ? c.sort_order : reqInt(a.sort_order, 'Order');
        db.run('UPDATE classes SET name = ?, sort_order = ? WHERE id = ?', [name, order, c.id]);
        audit(db, ctx.user, 'update', 'classes', c.id, { name });
        return { id: c.id };
      }
      if (!db.get('SELECT 1 FROM sessions WHERE id = ?', [a.session_id])) fail('Choose a session');
      if (db.get('SELECT 1 FROM classes WHERE session_id = ? AND name = ?', [a.session_id, name])) {
        fail('Class name already exists in this session');
      }
      const next = a.sort_order === undefined || a.sort_order === ''
        ? db.value('SELECT COALESCE(MAX(sort_order), 0) + 1 FROM classes WHERE session_id = ?', [a.session_id])
        : reqInt(a.sort_order, 'Order');
      const r = db.run('INSERT INTO classes (session_id, name, sort_order) VALUES (?,?,?)', [a.session_id, name, next]);
      audit(db, ctx.user, 'create', 'classes', r.lastId, { name });
      return { id: r.lastId };
    },

    'classes.remove': (a, ctx) => {
      if (db.value('SELECT COUNT(*) FROM enrollments WHERE class_id = ?', [a.id])) {
        fail('This class has students and cannot be deleted');
      }
      db.run('DELETE FROM classes WHERE id = ?', [a.id]);
      audit(db, ctx.user, 'delete', 'classes', a.id);
      return { ok: true };
    },

    'sections.save': (a, ctx) => {
      const name = reqText(a.name, 'Section name');
      if (a.id) {
        const s = db.get('SELECT * FROM sections WHERE id = ?', [a.id]);
        if (!s) fail('Section not found');
        if (db.get('SELECT 1 FROM sections WHERE class_id = ? AND name = ? AND id <> ?', [s.class_id, name, s.id])) {
          fail('Section already exists');
        }
        db.run('UPDATE sections SET name = ? WHERE id = ?', [name, s.id]);
        return { id: s.id };
      }
      if (!db.get('SELECT 1 FROM classes WHERE id = ?', [a.class_id])) fail('Choose a class');
      if (db.get('SELECT 1 FROM sections WHERE class_id = ? AND name = ?', [a.class_id, name])) fail('Section already exists');
      const r = db.run('INSERT INTO sections (class_id, name) VALUES (?,?)', [a.class_id, name]);
      audit(db, ctx.user, 'create', 'sections', r.lastId, { name });
      return { id: r.lastId };
    },

    'sections.remove': (a, ctx) => {
      if (db.value('SELECT COUNT(*) FROM enrollments WHERE section_id = ?', [a.id])) {
        fail('This section has students and cannot be deleted');
      }
      db.run('DELETE FROM sections WHERE id = ?', [a.id]);
      audit(db, ctx.user, 'delete', 'sections', a.id);
      return { ok: true };
    }
  };
};
