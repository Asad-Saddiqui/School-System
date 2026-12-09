// Ledger core: balances are always derived from charges and payments, never stored.
const { fail } = require('./util');

const PAID_SQL = `COALESCE((SELECT SUM(a.amount) FROM payment_allocations a
  JOIN payments p ON p.id = a.payment_id AND p.status = 'Active'
  WHERE a.charge_id = c.id), 0)`;

/** Active charges with paid / due, optionally filtered. `where` is appended with AND. */
function chargesWithDue(db, where = '1=1', params = []) {
  return db.all(`
    SELECT c.*, (c.amount - c.discount) AS net, ${PAID_SQL} AS paid,
           (c.amount - c.discount) - ${PAID_SQL} AS due,
           s.name AS student_name, s.guardian_id AS guardian_id
    FROM charges c JOIN students s ON s.id = c.student_id
    WHERE c.status = 'Active' AND (${where})
    ORDER BY c.period, c.id`, params);
}

function guardianCharges(db, guardianId) {
  return chargesWithDue(db, 's.guardian_id = ?', [guardianId]);
}

function guardianDue(db, guardianId) {
  return guardianCharges(db, guardianId).reduce((sum, c) => sum + Math.max(c.due, 0), 0);
}

/** Money received but not yet allocated to any charge. */
function guardianAdvance(db, guardianId) {
  return db.value(`
    SELECT COALESCE(SUM(p.amount - COALESCE((SELECT SUM(a.amount) FROM payment_allocations a
      WHERE a.payment_id = p.id), 0)), 0)
    FROM payments p WHERE p.guardian_id = ? AND p.status = 'Active'`, [guardianId]);
}

/** Put unallocated money from earlier payments onto the oldest unpaid charges. */
function applyAdvance(db, guardianId) {
  return db.tx(() => {
    const pays = db.all(`
      SELECT p.id, p.amount - COALESCE((SELECT SUM(a.amount) FROM payment_allocations a
        WHERE a.payment_id = p.id), 0) AS free
      FROM payments p WHERE p.guardian_id = ? AND p.status = 'Active' ORDER BY p.id`, [guardianId])
      .filter((p) => p.free > 0);
    if (!pays.length) return 0;
    const open = guardianCharges(db, guardianId).filter((c) => c.due > 0);
    let applied = 0;
    for (const p of pays) {
      let free = p.free;
      for (const c of open) {
        if (free <= 0) break;
        if (c.due <= 0) continue;
        const take = Math.min(free, c.due);
        db.run('INSERT INTO payment_allocations (payment_id, charge_id, amount) VALUES (?,?,?)',
          [p.id, c.id, take]);
        c.due -= take; free -= take; applied += take;
      }
    }
    return applied;
  });
}

/** Oldest-first allocation of `amount` across a guardian's open charges. */
function planAllocation(db, guardianId, amount) {
  let left = amount;
  const plan = [];
  for (const c of guardianCharges(db, guardianId)) {
    if (left <= 0) break;
    if (c.due <= 0) continue;
    const take = Math.min(left, c.due);
    plan.push({ charge_id: c.id, amount: take });
    left -= take;
  }
  return { plan, left };
}

function assertOpen(db, sessionId) {
  const s = db.get('SELECT status, name FROM sessions WHERE id = ?', [sessionId]);
  if (!s) fail('Session not found');
  if (s.status === 'Closed') fail(`Session ${s.name} is closed`);
  return s;
}

/** Void every active challan whose snapshot contains any of the given charge ids. */
function voidChallansForCharges(db, chargeIds, reason) {
  if (!chargeIds.length) return 0;
  const want = new Set(chargeIds);
  let n = 0;
  for (const c of db.all(`SELECT id, snapshot FROM challans WHERE status = 'Active'`)) {
    const snap = JSON.parse(c.snapshot);
    const hit = snap.children.some((ch) =>
      ch.lines.some((l) => want.has(l.charge_id)) || ch.prev.some((l) => want.has(l.charge_id)));
    if (hit) {
      db.run(`UPDATE challans SET status = 'Void', void_reason = ? WHERE id = ?`, [reason, c.id]);
      n++;
    }
  }
  return n;
}

module.exports = {
  PAID_SQL, chargesWithDue, guardianCharges, guardianDue, guardianAdvance, applyAdvance,
  planAllocation, assertOpen, voidChallansForCharges
};
