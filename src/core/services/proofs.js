// Bank proof of payment: the paid challan (photo / PDF) is uploaded, checked, and only then is the payment received.
const { fail, reqInt, reqDate, reqText, optText, audit, today } = require('../util');
const { chargesWithDue, applyAdvance, guardianAdvance } = require('../ledger');

const STORED = /^[a-f0-9]{24}\.(png|jpg|jpeg|webp|pdf)$/;

module.exports = (db, methods) => {
  const challanOf = (id) => {
    const c = db.get('SELECT * FROM challans WHERE id = ?', [id]);
    if (!c) fail('Challan not found');
    return c;
  };

  return {
    'challans.byCode': (a) => {
      const code = String(a.code || '').replace(/[-\s]/g, '').toUpperCase();
      if (code.length < 6) fail('Enter the challan code');
      const c = db.get('SELECT id, challan_no, status FROM challans WHERE code = ?', [code]);
      if (!c) fail('No challan has this code');
      return c;
    },

    'proofs.list': (a) => db.all('SELECT * FROM challan_proofs WHERE challan_id = ? ORDER BY id DESC', [a.challan_id]),

    'proofs.pending': () => db.all(`
      SELECT p.*, c.challan_no, c.code, c.guardian_name, c.total FROM challan_proofs p JOIN challans c ON c.id = p.challan_id
      WHERE p.status = 'Pending' ORDER BY p.id`),

    'proofs.add': (a, ctx) => {
      const c = challanOf(a.challan_id);
      if (c.status !== 'Active') fail('This challan is void');
      if (!STORED.test(String(a.stored_name || ''))) fail('Choose the file again');
      const r = db.run(`INSERT INTO challan_proofs (challan_id, stored_name, original_name, mime, deposit_date, bank_ref, amount, note, uploaded_by)
        VALUES (?,?,?,?,?,?,?,?,?)`,
      [c.id, a.stored_name, String(a.original_name || 'file').slice(0, 200), String(a.mime || ''),
        a.deposit_date ? reqDate(a.deposit_date, 'Deposit date') : null, optText(a.bank_ref),
        a.amount ? reqInt(a.amount, 'Amount', { min: 1 }) : null, optText(a.note), ctx.user ? ctx.user.username : null]);
      audit(db, ctx.user, 'upload_proof', 'challans', c.id, { proof: r.lastId, file: a.original_name });
      return { id: r.lastId };
    },

    'proofs.verify': (a, ctx) => {
      const p = db.get('SELECT * FROM challan_proofs WHERE id = ?', [a.id]);
      if (!p) fail('Proof not found');
      if (p.status !== 'Pending') fail(`This proof is already ${p.status.toLowerCase()}`);
      const c = challanOf(p.challan_id);
      if (c.status !== 'Active') fail('This challan is void. Reject the proof and issue a new challan.');
      const amount = reqInt(a.amount ?? p.amount, 'Amount received', { min: 1 });
      const paidOn = a.deposit_date ? reqDate(a.deposit_date, 'Deposit date') : (p.deposit_date || today());
      const ref = optText(a.bank_ref ?? p.bank_ref);
      if (ref && db.get(`SELECT 1 FROM challan_proofs WHERE status = 'Verified' AND LOWER(bank_ref) = LOWER(?) AND id <> ?`, [ref, p.id])) {
        fail('This bank reference was already used to verify another payment');
      }
      // pay what this challan asked for first (oldest first), anything extra becomes advance credit
      const snap = JSON.parse(c.snapshot);
      const ids = new Set(snap.children.flatMap((ch) => [...ch.lines, ...ch.prev].map((l) => l.charge_id)));
      const open = chargesWithDue(db, '1=1').filter((x) => ids.has(x.id) && x.due > 0).sort((x, y) => x.period - y.period || x.id - y.id);
      let left = amount;
      const allocations = [];
      for (const ch of open) {
        if (left <= 0) break;
        const take = Math.min(left, ch.due);
        allocations.push({ charge_id: ch.id, amount: take });
        left -= take;
      }
      const pay = methods['payments.collect']({
        guardian_id: c.guardian_id, amount, paid_on: paidOn, method: 'Bank', reference: ref || c.code,
        note: `Challan ${c.challan_no} (code ${c.code}) - bank proof verified`, challan_id: c.id, allocations
      }, ctx);
      applyAdvance(db, c.guardian_id);
      db.run(`UPDATE challan_proofs SET status = 'Verified', payment_id = ?, amount = ?, bank_ref = ?, deposit_date = ?,
        verified_by = ?, verified_at = datetime('now') WHERE id = ?`, [pay.id, amount, ref, paidOn, ctx.user ? ctx.user.username : null, p.id]);
      audit(db, ctx.user, 'verify_proof', 'challans', c.id, { proof: p.id, amount, receipt: pay.receipt_no });
      return { ...pay, advance: guardianAdvance(db, c.guardian_id), challan_id: c.id };
    },

    'proofs.reject': (a, ctx) => {
      const p = db.get('SELECT * FROM challan_proofs WHERE id = ?', [a.id]);
      if (!p) fail('Proof not found');
      if (p.status !== 'Pending') fail(`This proof is already ${p.status.toLowerCase()}`);
      db.run(`UPDATE challan_proofs SET status = 'Rejected', reject_reason = ?, verified_by = ?, verified_at = datetime('now') WHERE id = ?`,
        [reqText(a.reason, 'Reason'), ctx.user ? ctx.user.username : null, p.id]);
      audit(db, ctx.user, 'reject_proof', 'challans', p.challan_id, { proof: p.id, reason: a.reason });
      return { ok: true };
    },

    'proofs.remove': (a, ctx) => {
      const p = db.get('SELECT * FROM challan_proofs WHERE id = ?', [a.id]);
      if (!p) fail('Proof not found');
      if (p.status === 'Verified') fail('A verified proof is part of a payment and cannot be deleted. Reverse the payment instead.');
      db.run('DELETE FROM challan_proofs WHERE id = ?', [p.id]);
      audit(db, ctx.user, 'delete_proof', 'challans', p.challan_id, { proof: p.id });
      return { ok: true, stored_name: p.stored_name };
    }
  };
};
