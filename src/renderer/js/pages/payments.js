pages.payments = {
  title: 'Payments',
  tab: 'collect',
  preselect: null,
  challanId: null,
  async render(root) {
    const self = pages.payments;
    const body = h('div', {});
    root.append(tabsBar([{ id: 'collect', label: 'Collect payment' }, { id: 'history', label: 'Payment history' }], self.tab,
      (t) => { self.tab = t; renderPage(); }), body);
    if (self.tab === 'history') return self.history(body);
    return self.collect(body);
  },

  async collect(body) {
    const self = pages.payments;
    const guardians = await api('guardians.list', {});
    const methods = await api('payments.methods');
    const detail = h('div', {});
    const search = h('input', { placeholder: 'Search guardian, phone or child…' });
    const onlyDues = h('input', { type: 'checkbox', checked: true });
    const items = h('div', { class: 'items' });
    let activeId = null;

    const drawList = () => {
      const q = search.value.trim().toLowerCase();
      const rows = guardians.filter((g) => (!onlyDues.checked || g.due > 0 || g.id === activeId) &&
        (!q || `${g.name} ${g.phone || ''}`.toLowerCase().includes(q) || (g.kids || '').includes(q)));
      items.replaceChildren(...(rows.length ? rows.map((g) => h('button', { class: `fam ${g.id === activeId ? 'active' : ''}`, onclick: () => pick(g.id) },
        h('b', {}, g.name), h('small', {}, g.phone || 'no phone'),
        h('span', { class: `d ${g.due ? '' : 'ok'}` }, g.due ? money(g.due) : 'No dues')))
        : [h('div', { class: 'empty' }, 'No family matches.')]));
    };
    let timer;
    search.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(async () => {
      if (search.value.trim().length >= 2) { // also match children's names on the server
        const hits = await api('guardians.list', { q: search.value.trim() });
        const ids = new Set(hits.map((x) => x.id));
        guardians.forEach((g) => { g.kids = ids.has(g.id) ? search.value.trim().toLowerCase() : ''; });
      } else guardians.forEach((g) => { g.kids = ''; });
      drawList();
    }, 180); });
    onlyDues.addEventListener('change', drawList);

    body.append(h('div', { class: 'collect' },
      h('div', { class: 'card famlist' }, search, h('label', { class: 'row', style: 'margin-top:8px;font-size:12.5px' }, onlyDues, 'Only families with dues'), items),
      detail));
    detail.append(h('div', { class: 'empty-pick' }, 'Pick a family on the left to see what they owe and receive a payment.'));

    async function pick(gid) { activeId = gid; drawList(); await loadFamily(gid); }

    async function loadFamily(gid) {
      const d = await api('payments.dues', { guardian_id: gid });
      const recent = (await api('payments.list', { guardian_id: gid })).slice(0, 5);
      const byMonth = new Map();
      d.children.forEach((k) => k.charges.forEach((c) => byMonth.set(c.period, { label: c.period_label, due: (byMonth.get(c.period) ? byMonth.get(c.period).due : 0) + c.due })));
      const periods = [...byMonth.keys()].sort((x, y) => x - y);
      const latest = periods[periods.length - 1];
      const curTotal = latest ? byMonth.get(latest).due : 0;
      const prevTotal = d.total - curTotal;
      const manual = h('input', { type: 'checkbox' });
      const amount = h('input', { type: 'number', min: 1, value: d.total || '' });
      const date = h('input', { type: 'date', value: todayISO() });
      const method = h('select', {}, methods.map((m) => h('option', { value: m }, m)));
      const ref = h('input', { placeholder: 'Slip / transaction no or note (optional)' });
      const note = h('input', { placeholder: 'Note (optional)' });
      const chInputs = [];
      const cards = d.children.map((k) => {
        const rows = k.charges.map((c) => {
          const inp = h('input', { type: 'number', min: 0, max: c.due, value: 0, style: 'width:110px' });
          chInputs.push({ c, inp });
          return h('tr', {}, h('td', {}, c.description), h('td', { class: 'muted' }, c.period_label), h('td', { class: 'right bad' }, num(c.due)),
            h('td', { class: 'right paynow' }, inp));
        });
        return h('div', { class: 'childcard' },
          h('div', { class: 'ch' }, h('b', {}, k.name), h('span', { class: 'bad' }, `Due ${money(k.due)}`)),
          h('table', { class: 'grid-table' },
            h('thead', {}, h('tr', {}, h('th', {}, 'Charge'), h('th', {}, 'Month'), h('th', { class: 'right' }, 'Due'), h('th', { class: 'right paynow' }, 'Pay now'))),
            h('tbody', {}, rows)));
      });
      const sumManual = () => chInputs.reduce((n, { inp }) => n + (Number(inp.value) || 0), 0);
      const cardsBox = h('div', {}, cards);
      manual.addEventListener('change', () => {
        cardsBox.querySelectorAll('.childcard').forEach((c) => c.classList.toggle('manual', manual.checked));
        if (!manual.checked) chInputs.forEach(({ inp }) => { inp.value = 0; });
        amount.disabled = manual.checked;
        amount.value = manual.checked ? '' : d.total || '';
      });
      chInputs.forEach(({ inp }) => inp.addEventListener('input', () => { amount.value = sumManual() || ''; showAfter(); }));

      const after = h('span', { class: 'after' });
      const showAfter = () => {
        const v = Number(manual.checked ? sumManual() : amount.value) || 0;
        const left = d.total - v;
        after.className = 'after ' + (left > 0 ? 'warn' : 'good');
        after.textContent = v ? (left > 0 ? 'Remaining after this payment: ' + money(left) : left === 0 ? 'Clears all dues' : 'Advance credit after payment: ' + money(-left)) : '';
      };
      amount.addEventListener('input', showAfter);
      const setAmount = (v) => { if (manual.checked) manual.click(); amount.value = v || ''; showAfter(); };
      const quick = h('div', { class: 'quick' }, h('span', { class: 'muted' }, 'Quick:'),
        h('button', { class: 'chip', onclick: () => setAmount(d.total) }, 'Full dues ' + num(d.total)),
        curTotal && prevTotal ? h('button', { class: 'chip', onclick: () => setAmount(curTotal) }, 'Latest month ' + num(curTotal)) : null,
        prevTotal && curTotal ? h('button', { class: 'chip', onclick: () => setAmount(prevTotal) }, 'Previous dues ' + num(prevTotal)) : null,
        h('button', { class: 'chip', onclick: () => setAmount('') }, 'Clear'));
      const submit = h('button', { class: 'btn primary', style: 'height:36px' }, 'Receive payment');
      submit.addEventListener('click', async () => {
        submit.disabled = true;
        try {
          const payload = { guardian_id: gid, amount: manual.checked ? sumManual() : amount.value, paid_on: date.value, method: method.value,
            reference: ref.value, note: '', challan_id: self.challanId || null };
          if (manual.checked) payload.allocations = chInputs.filter(({ inp }) => Number(inp.value) > 0).map(({ c, inp }) => ({ charge_id: c.id, amount: Number(inp.value) }));
          if (!(await confirmBox(`Receive ${money(payload.amount)} from ${d.guardian.name}?`, { okText: 'Receive' }))) return;
          const r = await api('payments.collect', payload);
          toast(`Receipt ${r.receipt_no} saved${r.advance ? ` — ${money(r.advance)} kept as advance credit` : ''}`, 'ok');
          self.challanId = null;
          const rec = await api('payments.html', { id: r.id });
          const fresh = await api('guardians.list', {});
          guardians.splice(0, guardians.length, ...fresh);
          drawList();
          await loadFamily(gid);
          previewHtml(rec.html, `Receipt ${r.receipt_no}`);
        } catch (e) { toast(e.message, 'err'); } finally { submit.disabled = false; }
      });
      const field = (label, el) => h('div', { class: 'field' }, h('label', {}, label), el);

      detail.replaceChildren(
        h('div', { class: 'famsummary' },
          h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Family'), h('div', { style: 'font-size:17px;font-weight:600' }, d.guardian.name), h('div', { class: 'muted' }, d.guardian.phone || '')),
          h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Total dues'), h('div', { class: `v ${d.total ? 'bad' : 'good'}` }, money(d.total))),
          h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Advance credit'), h('div', { class: 'v' }, money(d.advance)))),
        h('div', { class: 'paybar' },
          h('div', { class: 'pb-row' }, field('Amount', amount), field('Date', date), field('Method', method), (() => { const f = field('Reference / note', ref); f.classList.add('grow'); return f; })(), submit),
          h('div', { class: 'meta' },
            d.children.length ? h('label', { class: 'row', style: 'gap:8px;flex-wrap:nowrap', title: 'Otherwise the oldest dues are paid first' }, manual, 'Choose which charges to pay') : null,
            d.total ? quick : null, h('div', { class: 'spacer' }), after,
            h('button', { class: 'btn small', onclick: () => safe(async () => { const r = await api('guardians.statementHtml', { guardian_id: gid }); previewHtml(r.html, 'Statement'); }) }, 'Statement'))),
        d.children.length ? h('div', { class: 'two' },
          h('div', { class: 'card', style: 'margin:0' }, h('h3', {}, 'Dues by month'),
            h('table', { class: 'grid-table recent' }, h('tbody', {}, periods.map((p) => h('tr', {}, h('td', {}, byMonth.get(p).label), h('td', { class: 'right bad' }, money(byMonth.get(p).due))))))),
          h('div', { class: 'card', style: 'margin:0' }, h('h3', {}, 'Recent payments'),
            recent.length ? h('table', { class: 'grid-table recent' }, h('tbody', {}, recent.map((p) => h('tr', {},
              h('td', {}, fmtDate(p.paid_on)), h('td', { class: 'muted' }, p.receipt_no), h('td', {}, p.method),
              h('td', { class: 'right ' + (p.status === 'Active' ? 'good' : 'muted') }, (p.status === 'Active' ? '' : 'reversed ') + money(p.amount)))))) : h('div', { class: 'muted' }, 'No payments yet.'))) : null,
        d.children.length ? cardsBox : h('div', { class: 'card empty' }, 'No dues. A payment received now is kept as advance credit.'));
      showAfter();
      amount.focus();
    }

    drawList();
    if (self.preselect) {
      const gid = self.preselect; self.preselect = null;
      onlyDues.checked = false;
      if (guardians.find((g) => g.id === gid)) await pick(gid);
    }
  },

  async history(body) {
    const from = h('input', { type: 'date', value: `${todayISO().slice(0, 8)}01` });
    const to = h('input', { type: 'date', value: todayISO() });
    const q = h('input', { placeholder: 'Receipt no, guardian, reference…', style: 'width:260px' });
    const holder = h('div', {});
    const load = async () => {
      const rows = await api('payments.list', { from: from.value, to: to.value, q: q.value });
      const total = rows.filter((r) => r.status === 'Active').reduce((n, r) => n + r.amount, 0);
      holder.replaceChildren(h('div', { class: 'muted', style: 'margin-bottom:6px' }, `${rows.length} payment(s) · total received ${money(total)}`),
        dataTable({
          columns: [
            { label: 'Receipt', render: (p) => h('b', {}, p.receipt_no) },
            { label: 'Date', render: (p) => fmtDate(p.paid_on) },
            { label: 'Guardian', key: 'guardian_name' },
            { label: 'Method', render: (p) => `${p.method}${p.reference ? ` (${p.reference})` : ''}` },
            { label: 'Amount', money: true, key: 'amount' },
            { label: 'By', key: 'user_name' },
            { label: 'Status', render: (p) => badge(p.status === 'Active' ? 'Received' : 'Reversed', p.status === 'Active' ? 'good' : 'bad') },
            { label: '', render: (p) => h('div', { class: 'row end' },
              h('button', { class: 'btn small', onclick: () => safe(async () => { const r = await api('payments.html', { id: p.id }); previewHtml(r.html, `Receipt ${p.receipt_no}`); }) }, 'Receipt'),
              p.status === 'Active' && state.user.role === 'Admin' ? h('button', { class: 'btn small danger', onclick: async () => {
                const reason = await askReason(`Reverse ${p.receipt_no}`, 'Why is this payment being reversed?');
                if (!reason) return;
                await safe(async () => { await api('payments.reverse', { id: p.id, reason }); toast('Payment reversed — dues restored', 'ok'); load(); });
              } }, 'Reverse') : null) }
          ], rows, empty: 'No payments in this range.'
        }));
    };
    [from, to].forEach((x) => x.addEventListener('change', load));
    let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 220); });
    body.append(pageHeader('From', from, 'To', to, q), holder);
    await load();
  }
};
