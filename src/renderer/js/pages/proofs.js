/* Bank proof: upload the stamped challan (photo / PDF), check it, then receive the payment. */
const fmtCode = (c) => (c ? `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}` : '');

async function proofModal(challanId, onChange) {
  const admin = state.user.role === 'Admin';
  const c = await api('challans.get', { id: challanId });
  const proofs = await api('proofs.list', { challan_id: challanId });
  const kids = c.snapshot.children.map((k) => k.name).join(', ');
  const changed = () => { if (onChange) onChange(); };
  const reopen = () => { m.close(); proofModal(challanId, onChange); };

  // ---------- upload ----------
  let picked = null;
  const fileLabel = h('div', { class: 'muted', style: 'font-size:13px' }, 'No file chosen');
  const pickBtn = h('button', { class: 'btn', onclick: async () => {
    const r = await window.native.proofPick();
    if (!r.ok) return toast(r.error, 'err');
    if (!r.data.picked) return;
    if (picked) window.native.proofDiscard(picked.stored_name);
    picked = r.data;
    fileLabel.textContent = `Chosen: ${picked.original_name}`;
    fileLabel.className = 'good';
    upBtn.disabled = false;
  } }, 'Choose photo / PDF…');
  const dep = h('input', { type: 'date', value: todayISO() });
  const ref = h('input', { placeholder: 'Bank slip / transaction no' });
  const amt = h('input', { type: 'number', min: 1, value: c.due_now || '' });
  const note = h('input', { placeholder: 'Note (optional)' });
  const field = (l, el, cls = '') => h('div', { class: `field ${cls}` }, h('label', {}, l), el);
  const upBtn = h('button', { class: 'btn primary', disabled: true, onclick: () => safe(async () => {
    if (!picked) throw new Error('Choose the photo or PDF first');
    await api('proofs.add', { challan_id: challanId, stored_name: picked.stored_name, original_name: picked.original_name, mime: picked.mime,
      deposit_date: dep.value, bank_ref: ref.value, amount: amt.value, note: note.value });
    picked = null;
    toast('Uploaded. Check it, then verify.', 'ok'); changed(); reopen();
  }) }, 'Upload');

  const upload = c.status === 'Active' ? h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h3', {}, '1. Upload the bank-stamped challan'),
    h('div', { class: 'row', style: 'margin-bottom:10px' }, pickBtn, fileLabel),
    h('div', { class: 'fields', style: 'grid-template-columns:repeat(4,1fr)' }, field('Deposit date', dep), field('Bank slip / reference', ref), field('Amount deposited', amt), field('Note', note)),
    h('div', { class: 'row end', style: 'margin-top:12px' }, upBtn)) : h('div', { class: 'card bad' }, 'This challan is void. New proofs cannot be added.');

  // ---------- existing proofs ----------
  const proofCards = proofs.map((p) => {
    const thumb = h('div', { class: 'proofthumb' }, h('span', { class: 'muted' }, 'Loading…'));
    window.native.proofRead(p.stored_name).then((r) => {
      if (!r.ok) { thumb.replaceChildren(h('span', { class: 'bad' }, r.error)); return; }
      if (r.data.pdf) thumb.replaceChildren(h('div', { class: 'pdfico' }, 'PDF'), h('button', { class: 'btn small', onclick: () => window.native.proofOpen(p.stored_name) }, 'Open PDF'));
      else {
        const img = h('img', { src: r.data.dataUrl, alt: p.original_name, onclick: () => modal({ title: p.original_name, size: 'wide', body: h('img', { src: r.data.dataUrl, style: 'max-width:100%;display:block;margin:0 auto' }) }) });
        thumb.replaceChildren(img);
      }
    });
    const verify = () => formModal({
      title: 'Verify and receive payment', size: 'narrow', submit: 'Verify & receive',
      extra: h('p', { class: 'muted', style: 'margin-bottom:10px' }, `Check that the stamp, code ${fmtCode(c.code)} and amount in the picture match. The payment is posted to this family's dues for this challan.`),
      fields: [
        { name: 'amount', label: 'Amount received', type: 'number', min: 1, value: p.amount || c.due_now || '', required: true },
        { name: 'deposit_date', label: 'Deposit date', type: 'date', value: p.deposit_date || todayISO() },
        { name: 'bank_ref', label: 'Bank slip / reference', value: p.bank_ref || '', wide: true }],
      onSubmit: async (v) => {
        const r = await api('proofs.verify', { id: p.id, ...v });
        toast(`Payment received — receipt ${r.receipt_no}`, 'ok'); changed();
        const rec = await api('payments.html', { id: r.id });
        reopen(); previewHtml(rec.html, `Receipt ${r.receipt_no}`);
        return false;
      }
    });
    const reject = async () => {
      const reason = await askReason('Reject this proof', 'Why? (e.g. unclear photo, wrong amount)');
      if (!reason) return;
      await safe(async () => { await api('proofs.reject', { id: p.id, reason }); toast('Proof rejected', 'ok'); changed(); reopen(); });
    };
    const remove = async () => {
      if (!(await confirmBox('Delete this uploaded file?', { danger: true, okText: 'Delete' }))) return;
      await safe(async () => { const r = await api('proofs.remove', { id: p.id }); window.native.proofDiscard(r.stored_name); changed(); reopen(); });
    };
    const tone = { Pending: 'warn', Verified: 'good', Rejected: 'bad' }[p.status];
    return h('div', { class: 'proofcard' }, thumb,
      h('div', { class: 'proofinfo' },
        h('div', { class: 'row' }, badge(p.status, tone), h('b', {}, p.original_name)),
        h('div', { class: 'muted', style: 'font-size:12.5px;margin-top:4px' },
          [p.deposit_date ? `Deposited ${fmtDate(p.deposit_date)}` : null, p.bank_ref ? `Ref ${p.bank_ref}` : null, p.amount ? money(p.amount) : null].filter(Boolean).join(' · ') || 'No details entered'),
        h('div', { class: 'muted', style: 'font-size:12px' }, `Uploaded ${String(p.uploaded_at).slice(0, 16)} by ${p.uploaded_by || '—'}${p.verified_by ? ` · checked by ${p.verified_by}` : ''}`),
        p.note ? h('div', { style: 'font-size:12.5px' }, p.note) : null,
        p.status === 'Rejected' ? h('div', { class: 'bad', style: 'font-size:12.5px' }, `Rejected: ${p.reject_reason}`) : null,
        h('div', { class: 'row', style: 'margin-top:8px' },
          p.status === 'Pending' && c.status === 'Active' ? h('button', { class: 'btn primary small', onclick: verify }, 'Verify & receive payment') : null,
          p.status === 'Pending' ? h('button', { class: 'btn danger small', onclick: reject }, 'Reject') : null,
          p.status === 'Verified' && p.payment_id ? h('button', { class: 'btn small', onclick: () => safe(async () => { const r = await api('payments.html', { id: p.payment_id }); previewHtml(r.html, 'Receipt'); }) }, 'View receipt') : null,
          admin && p.status !== 'Verified' ? h('button', { class: 'btn small ghost', onclick: remove }, 'Delete file') : null)));
  });

  const body = h('div', {},
    h('div', { class: 'grid c4', style: 'margin-bottom:14px' },
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Challan'), h('div', { style: 'font-weight:700' }, c.challan_no), h('div', { class: 'muted', style: 'font-size:12px' }, c.guardian_name)),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Bank code'), h('div', { style: 'font-weight:800;letter-spacing:1px;font-family:Consolas,monospace;font-size:16px' }, fmtCode(c.code))),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Total at issue'), h('div', { class: 'v' }, money(c.total))),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Still due now'), h('div', { class: `v ${c.due_now ? 'bad' : 'good'}` }, money(c.due_now)))),
    h('div', { class: 'muted', style: 'margin-bottom:12px' }, `Children: ${kids}`),
    upload,
    h('h3', { style: 'margin:4px 0 8px' }, `2. Check and receive${proofs.length ? ` (${proofs.length})` : ''}`),
    proofs.length ? h('div', {}, proofCards) : h('div', { class: 'empty' }, 'Nothing uploaded yet.'));
  const m = modal({ title: `Bank proof — ${c.challan_no}`, size: 'wide', body, footer: [h('button', { class: 'btn', onclick: () => { if (picked) window.native.proofDiscard(picked.stored_name); m.close(); } }, 'Close')] });
}
