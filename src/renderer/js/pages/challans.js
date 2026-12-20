/** Preview + print challans for the given ids, with a layout switch. */
async function showChallans(ids, title = 'Challans') {
  if (!ids.length) return toast('No challans to print', 'err');
  let html = '';
  const layout = h('select', {}, [['', 'Pages: from Settings'], ['three', '3 copies in one row (landscape)'], ['auto', '2 copies per page'], ['separate', '1 copy per page']].map(([v, l]) => h('option', { value: v }, l)));
  const frame = h('iframe', { class: 'preview' });
  const info = h('span', { class: 'muted' });
  const load = () => safe(async () => {
    const r = await api('challans.html', { ids, layout: layout.value || undefined });
    html = r.html; frame.srcdoc = html; info.textContent = `${r.count} challan(s)`;
  });
  layout.addEventListener('change', load);
  const run = (mode) => safe(async () => {
    const r = await window.native.print(html, mode, title);
    if (!r.ok) throw new Error(r.error);
    if (mode === 'pdf' && r.data.saved) toast('PDF saved', 'ok');
  });
  modal({
    title, size: 'wide', body: [h('div', { class: 'row', style: 'margin-bottom:8px' }, layout, info), frame],
    footer: [h('button', { class: 'btn', onclick: () => run('pdf') }, 'Save as PDF'), h('button', { class: 'btn primary', onclick: () => run('print') }, 'Print')]
  });
  await load();
}

pages.challans = {
  title: 'Fees & Challans',
  monthId: '', classId: '', pay: '', q: '',
  async render(root) {
    if (!state.sessionId) return noSession(root);
    const self = pages.challans;
    const admin = state.user.role === 'Admin';
    const sid = state.sessionId;
    const session = currentSession();
    const months = await getMonths(sid);
    const classes = await api('classes.list', { session_id: sid });
    if (!months.find((m) => String(m.id) === String(self.monthId))) {
      const now = todayISO();
      const cur = months.find((m) => m.period === Number(now.slice(0, 4)) * 100 + Number(now.slice(5, 7)));
      self.monthId = (cur || months[0]).id;
    }
    const monthSel = h('select', {}, months.map((m) => h('option', { value: m.id }, m.label)));
    monthSel.value = self.monthId;
    const classSel = h('select', {}, h('option', { value: '' }, 'All classes'), classes.map((c) => h('option', { value: c.id }, c.name)));
    classSel.value = self.classId;
    const search = h('input', { placeholder: 'Search challan no, guardian, child…', style: 'width:280px', value: self.q });
    const codeBox = h('input', { placeholder: 'Enter bank code (e.g. 7K3Q-X9M2-PA)', style: 'width:250px;font-family:Consolas,monospace;letter-spacing:1px;text-transform:uppercase' });
    const findCode = () => safe(async () => {
      if (!codeBox.value.trim()) return;
      const r = await api('challans.byCode', { code: codeBox.value });
      codeBox.value = '';
      proofModal(r.id, load);
    });
    codeBox.addEventListener('keydown', (e) => { if (e.key === 'Enter') findCode(); });
    const kpiBox = h('div', {});
    const chipBox = h('div', { class: 'chips' });
    const holder = h('div', {});
    const barBox = h('div', {});
    const selected = new Set();
    let all = [];
    const closed = session.status === 'Closed';
    const today = todayISO();

    const generateFees = () => safe(async () => {
      const m = months.find((x) => String(x.id) === String(monthSel.value));
      const r = await api('fees.generate', { session_id: sid, month_id: Number(monthSel.value), class_id: classSel.value ? Number(classSel.value) : null });
      const warn = r.classes_without_structure.length ? ` Classes without a fee structure: ${r.classes_without_structure.join(', ')}.` : '';
      toast(`${m.label}: ${r.created} fee line(s) created for ${r.students} student(s)${r.skipped ? `, ${r.skipped} already existed` : ''}.${warn}`, r.classes_without_structure.length ? 'err' : 'ok');
    });
    const generateChallans = () => safe(async () => {
      const r = await api('challans.generate', { session_id: sid, month_id: Number(monthSel.value), class_id: classSel.value ? Number(classSel.value) : null });
      toast(`${r.created} family challan(s) created${r.refreshed ? ` (${r.refreshed} replaced because fees changed)` : ''}${r.existing ? `, ${r.existing} already up to date` : ''}${r.kept ? `, ${r.kept} kept because a bank proof is waiting` : ''}${r.empty ? `, ${r.empty} family(ies) had nothing to bill` : ''}.`, 'ok');
      await load();
    });
    const lateFees = async () => {
      if (!(await confirmBox('Add the late fee to every overdue, unpaid challan of this month (once only)? It becomes part of the family’s dues.', { okText: 'Add late fees' }))) return;
      await safe(async () => { const r = await api('late.apply', { session_id: sid, month_id: Number(monthSel.value) }); toast(`${r.created} late fee(s) added`, 'ok'); await load(); });
    };

    const daysLate = (c) => Math.floor((Date.parse(today) - Date.parse(c.due_date)) / 86400000);
    const visible = () => all.filter((r) => (self.pay === '' ? true : self.pay === 'Proof' ? (r.status === 'Active' && r.proof_status === 'Pending') : self.pay === 'Void' ? r.status === 'Void' : r.status === 'Active' && r.pay_status === self.pay));

    const drawKpis = () => {
      const act = all.filter((r) => r.status === 'Active');
      const billed = act.reduce((n, r) => n + r.total, 0);
      const pending = act.reduce((n, r) => n + r.due_now, 0);
      const collected = Math.max(billed - pending, 0);
      const pct = billed ? Math.round((collected / billed) * 100) : 0;
      const k = (label, value, cls = '', sub = '') => h('div', { class: 'stat' }, h('div', { class: 'k' }, label), h('div', { class: `v ${cls}` }, value), sub ? h('div', { class: 'sub' }, sub) : null);
      const cnt = (st) => act.filter((r) => r.pay_status === st).length;
      kpiBox.replaceChildren(h('div', { class: 'kpis' },
        k('Challans', num(act.length), '', `${cnt('Paid')} paid · ${cnt('Partial')} partial · ${cnt('Unpaid')} unpaid`),
        k('Billed on challans', money(billed)),
        k('Collected', money(collected), 'good'),
        k('Still pending', money(pending), pending ? 'bad' : 'good'),
        h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Collection'), h('div', { class: 'v' }, `${pct}%`), h('div', { class: 'progress' }, h('i', { style: `width:${pct}%` })))));
      const chip = (id, label, n) => h('button', { class: `chip ${self.pay === id ? 'on' : ''}`, onclick: () => { self.pay = id; selected.clear(); draw(); } }, label, h('span', { class: 'n' }, n));
      chipBox.replaceChildren(chip('', 'All', all.length), chip('Unpaid', 'Unpaid', cnt('Unpaid')), chip('Partial', 'Partially paid', cnt('Partial')),
        chip('Paid', 'Paid', cnt('Paid')), chip('Proof', 'Bank proof to verify', act.filter((r) => r.proof_status === 'Pending').length), chip('Void', 'Void', all.filter((r) => r.status === 'Void').length));
    };

    const drawBar = () => {
      if (!selected.size) { barBox.replaceChildren(); return; }
      const one = selected.size === 1 ? all.find((r) => r.id === [...selected][0]) : null;
      barBox.replaceChildren(h('div', { class: 'actionbar' },
        h('b', {}, `${selected.size} selected`),
        h('span', { class: 'muted' }, `still due ${money(all.filter((r) => selected.has(r.id)).reduce((n, r) => n + r.due_now, 0))}`),
        h('div', { class: 'spacer' }),
        one ? h('button', { class: 'btn', onclick: () => { pages.payments.preselect = one.guardian_id; pages.payments.challanId = one.id; go('payments'); } }, 'Collect payment') : null,
        h('button', { class: 'btn', onclick: () => { selected.clear(); draw(); } }, 'Clear'),
        h('button', { class: 'btn primary', onclick: () => showChallans([...selected], `${selected.size} challan(s)`) }, 'Print selected')));
    };

    const draw = () => {
      drawKpis();
      const rows = visible();
      const allBox = h('input', { type: 'checkbox', title: 'Select all shown',
        checked: rows.filter((r) => r.status === 'Active').length > 0 && rows.filter((r) => r.status === 'Active').every((r) => selected.has(r.id)),
        onchange: (e) => { rows.filter((r) => r.status === 'Active').forEach((r) => (e.target.checked ? selected.add(r.id) : selected.delete(r.id))); draw(); } });
      holder.replaceChildren(h('div', { class: 'row', style: 'margin-bottom:8px' }, h('div', { class: 'muted' }, `Showing ${rows.length} of ${all.length}`), h('div', { class: 'spacer' }),
        h('button', { class: 'btn', disabled: !rows.filter((r) => r.status === 'Active').length, onclick: () => showChallans(rows.filter((r) => r.status === 'Active').map((r) => r.id), 'All shown challans') }, 'Print all shown')),
        dataTable({
          columns: [
            { label: allBox, cls: 'chk', render: (r) => (r.status === 'Active' ? h('input', { type: 'checkbox', checked: selected.has(r.id),
              onchange: (e) => { e.target.checked ? selected.add(r.id) : selected.delete(r.id); drawBar(); } }) : '') },
            { label: 'Challan', nowrap: true, render: (r) => h('div', {}, h('b', {}, r.challan_no), h('div', { class: 'code' }, fmtCode(r.code)), h('div', { class: 'muted', style: 'font-size:12px' }, `Issued ${fmtDate(r.issue_date)}`)) },
            { label: 'Guardian', render: (r) => h('b', {}, r.guardian_name) },
            { label: 'Children', render: (r) => h('div', {}, r.child_names.split(', ').map((n) => h('span', { class: 'kid' }, n))) },
            { label: 'At issue', money: true, key: 'total', nowrap: true },
            { label: 'Due now', right: true, nowrap: true, render: (r) => (r.status === 'Void' ? '' : h('span', { class: r.due_now ? 'bad' : 'good' }, money(r.due_now))) },
            { label: 'Due date', nowrap: true, render: (r) => h('div', {}, fmtDate(r.due_date), r.status === 'Active' && r.pay_status !== 'Paid' && daysLate(r) > 0 ? h('span', { class: 'overdue' }, `${daysLate(r)} day(s) overdue`) : null) },
            { label: 'Status', render: (r) => (r.status === 'Void' ? h('div', {}, badge('Void'), h('div', { class: 'muted', style: 'font-size:11.5px' }, r.void_reason || '')) : h('div', {}, payBadge(r.pay_status))) },
            { label: 'Bank proof', render: (r) => (r.status === 'Void' ? '' : r.proof_status === 'Pending' ? badge('To verify', 'warn') : r.proof_status === 'Verified' ? badge('Verified', 'good') : r.proof_status === 'Rejected' ? badge('Rejected', 'bad') : h('span', { class: 'muted' }, '—')) },
            { label: '', render: (r) => h('div', { class: 'row end', style: 'flex-wrap:nowrap' },
              h('button', { class: 'btn small', onclick: () => showChallans([r.id], r.challan_no) }, 'Print'),
              r.status === 'Active' ? h('button', { class: `btn small ${r.proof_status === 'Pending' || (!r.proof_status && r.pay_status !== 'Paid') ? 'primary' : ''}`, onclick: () => proofModal(r.id, load) }, r.proof_status === 'Pending' ? 'Verify' : 'Proof') : null,
              r.status === 'Active' ? h('button', { class: 'btn small danger', onclick: async () => {
                const reason = await askReason('Void this challan', 'Reason (e.g. wrong discount)');
                if (!reason) return;
                await safe(async () => { await api('challans.void', { id: r.id, reason }); toast('Challan voided. Generate challans again to reissue.', 'ok'); await load(); });
              } }, 'Void') : null) }
          ], rows, empty: all.length ? 'No challans in this filter.' : 'No challans for this selection. Generate fees first, then generate challans.'
        }));
      drawBar();
    };

    const load = async () => {
      Object.assign(self, { monthId: monthSel.value, classId: classSel.value, q: search.value });
      all = await api('challans.list', { session_id: sid, month_id: Number(monthSel.value), class_id: classSel.value ? Number(classSel.value) : null, q: search.value || null });
      selected.clear();
      draw();
    };
    [monthSel, classSel].forEach((x) => x.addEventListener('change', load));
    let t;
    search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 220); });
    const step = (n) => h('span', { class: 'badge', style: 'margin-right:2px' }, n);

    root.append(
      h('div', { class: 'card' },
        h('div', { class: 'row' }, h('div', { class: 'field' }, h('label', {}, 'Month'), monthSel), h('div', { class: 'field' }, h('label', {}, 'Class (optional)'), classSel), h('div', { class: 'spacer' }),
          admin ? h('div', { class: 'row' },
            step('1'), h('button', { class: 'btn', disabled: closed, onclick: generateFees }, 'Generate fees'),
            step('2'), h('button', { class: 'btn primary', disabled: closed, onclick: generateChallans }, 'Generate challans'),
            state.settings.late_fee_enabled === '1' ? h('button', { class: 'btn', disabled: closed, onclick: lateFees }, 'Add late fees') : null)
            : h('button', { class: 'btn primary', disabled: closed, onclick: generateChallans }, 'Generate challans')),
        closed ? h('div', { class: 'hint warn' }, 'This session is closed: new fees and challans cannot be generated, but dues can still be collected.') : null,
        h('div', { class: 'hint' }, 'One challan per family per month: every child with this month’s fees, discounts and all previous dues. The family deposits it in the bank; you then upload the stamped copy under “Proof”, verify it, and the payment is received.')),
      kpiBox,
      h('div', { class: 'row', style: 'margin-bottom:12px' }, chipBox, h('div', { class: 'spacer' }), h('div', { class: 'row', style: 'gap:6px;flex-wrap:nowrap' }, codeBox, h('button', { class: 'btn', onclick: findCode }, 'Find by code')), search),
      holder, barBox);
    await load();
  }
};
