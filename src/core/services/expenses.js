const { fail, reqText, reqInt, reqDate, optText, audit, today, pad } = require('../util');
const print = require('../print');
const { getSettings } = require('../util');

const METHODS = ['Cash', 'Bank', 'Online', 'Cheque'];

module.exports = (db) => {
  const detail = (id) => {
    const e = db.get(`SELECT e.*, h.name AS head_name FROM expenses e JOIN expense_heads h ON h.id = e.head_id WHERE e.id = ?`, [id]);
    if (!e) fail('Expense not found');
    return e;
  };
  const nextVoucher = (date) => {
    const prefix = `EV-${date.slice(0, 4)}-`;
    let max = 0;
    for (const r of db.all('SELECT voucher_no FROM expenses WHERE voucher_no LIKE ?', [`${prefix}%`])) {
      const n = parseInt(r.voucher_no.slice(prefix.length), 10);
      if (n > max) max = n;
    }
    return `${prefix}${pad(max + 1, 5)}`;
  };

  return {
    'expense.heads': () => db.all(`
      SELECT h.*, (SELECT COUNT(*) FROM expenses e WHERE e.head_id = h.id AND e.status = 'Active') AS uses,
             COALESCE((SELECT SUM(e.amount) FROM expenses e WHERE e.head_id = h.id AND e.status = 'Active'), 0) AS total
      FROM expense_heads h ORDER BY h.active DESC, h.name`),

    'expense.headSave': (a, ctx) => {
      const name = reqText(a.name, 'Category name');
      const active = a.active === false || a.active === 0 ? 0 : 1;
      if (a.id) {
        if (db.get('SELECT 1 FROM expense_heads WHERE name = ? AND id <> ?', [name, a.id])) fail('This category already exists');
        db.run('UPDATE expense_heads SET name = ?, active = ? WHERE id = ?', [name, active, a.id]);
        audit(db, ctx.user, 'update', 'expense_heads', a.id, { name });
        return { id: a.id };
      }
      if (db.get('SELECT 1 FROM expense_heads WHERE name = ?', [name])) fail('This category already exists');
      const r = db.run('INSERT INTO expense_heads (name, active) VALUES (?, ?)', [name, active]);
      audit(db, ctx.user, 'create', 'expense_heads', r.lastId, { name });
      return { id: r.lastId };
    },

    'expense.headRemove': (a, ctx) => {
      if (db.value('SELECT COUNT(*) FROM expenses WHERE head_id = ?', [a.id])) fail('This category has expenses. Deactivate it instead.');
      db.run('DELETE FROM expense_heads WHERE id = ?', [a.id]);
      audit(db, ctx.user, 'delete', 'expense_heads', a.id);
      return { ok: true };
    },

    'expenses.methods': () => METHODS,

    'expenses.list': (a = {}) => {
      const where = ['1=1'];
      const params = [];
      if (a.from) { where.push('e.spent_on >= ?'); params.push(a.from); }
      if (a.to) { where.push('e.spent_on <= ?'); params.push(a.to); }
      if (a.head_id) { where.push('e.head_id = ?'); params.push(a.head_id); }
      if (a.method) { where.push('e.method = ?'); params.push(a.method); }
      if (a.status) { where.push('e.status = ?'); params.push(a.status); }
      if (a.q) {
        where.push('(e.voucher_no LIKE ? OR e.paid_to LIKE ? OR e.reference LIKE ? OR e.note LIKE ? OR h.name LIKE ?)');
        for (let i = 0; i < 5; i++) params.push(`%${a.q}%`);
      }
      return db.all(`SELECT e.*, h.name AS head_name FROM expenses e JOIN expense_heads h ON h.id = e.head_id
        WHERE ${where.join(' AND ')} ORDER BY e.spent_on DESC, e.id DESC LIMIT 1000`, params);
    },

    'expenses.save': (a, ctx) => {
      const spent = a.spent_on ? reqDate(a.spent_on, 'Date') : today();
      const head = db.get('SELECT * FROM expense_heads WHERE id = ?', [a.head_id]);
      if (!head) fail('Choose a category');
      const amount = reqInt(a.amount, 'Amount', { min: 1 });
      const method = METHODS.includes(a.method) ? a.method : 'Cash';
      const vals = [spent, head.id, amount, optText(a.paid_to), method, optText(a.reference), optText(a.note)];
      if (a.id) {
        const e = detail(a.id);
        if (e.status !== 'Active') fail('A void expense cannot be edited');
        db.run('UPDATE expenses SET spent_on=?, head_id=?, amount=?, paid_to=?, method=?, reference=?, note=? WHERE id=?', [...vals, e.id]);
        audit(db, ctx.user, 'update', 'expenses', e.id, { amount, head: head.name });
        return { id: e.id, voucher_no: e.voucher_no };
      }
      const voucher = nextVoucher(spent);
      const r = db.run(`INSERT INTO expenses (voucher_no, spent_on, head_id, amount, paid_to, method, reference, note, user_name)
        VALUES (?,?,?,?,?,?,?,?,?)`, [voucher, ...vals, ctx.user ? ctx.user.username : null]);
      audit(db, ctx.user, 'create', 'expenses', r.lastId, { voucher, amount, head: head.name });
      return { id: r.lastId, voucher_no: voucher };
    },

    'expenses.void': (a, ctx) => {
      const e = detail(a.id);
      if (e.status === 'Void') fail('Already void');
      db.run(`UPDATE expenses SET status = 'Void', void_reason = ? WHERE id = ?`, [reqText(a.reason, 'Reason'), e.id]);
      audit(db, ctx.user, 'void', 'expenses', e.id, { voucher: e.voucher_no, reason: a.reason });
      return { ok: true };
    },

    'expenses.html': (a) => ({ html: print.expenseVoucherDocument(detail(a.id), getSettings(db)) })
  };
};
