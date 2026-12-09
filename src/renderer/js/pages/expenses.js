pages.expenses = {
  title: 'Expenses',
  tab: 'list',
  filters: { from: '', to: '', head_id: '', q: '' },
  async render(root) {
    const self = pages.expenses;
    const body = h('div', {});
    root.append(tabsBar([{ id: 'list', label: 'Expenses' }, { id: 'heads', label: 'Categories' }], self.tab, (t) => { self.tab = t; renderPage(); }), body);
    const heads = await api('expense.heads');

    if (self.tab === 'heads') {
      const edit = (hd) => formModal({
        title: hd ? 'Edit category' : 'New category', size: 'narrow',
        fields: [{ name: 'name', label: 'Category name', value: hd ? hd.name : '', required: true, wide: true },
          { name: 'active', label: 'Active', type: 'checkbox', value: hd ? !!hd.active : true }],
        onSubmit: async (v) => { await api('expense.headSave', { id: hd && hd.id, ...v }); toast('Saved', 'ok'); renderPage(); }
      });
      body.append(pageHeader(h('div', { class: 'muted' }, 'Categories group your spending in reports and on the dashboard.'), h('div', { class: 'spacer' }),
        h('button', { class: 'btn primary', onclick: () => edit(null) }, '+ New category')),
      dataTable({
        columns: [
          { label: 'Category', render: (x) => h('b', {}, x.name) },
          { label: 'Expenses', key: 'uses', right: true },
          { label: 'Total spent', money: true, key: 'total' },
          { label: 'Status', render: (x) => badge(x.active ? 'Active' : 'Inactive', x.active ? 'good' : '') },
          { label: '', render: (x) => h('div', { class: 'row end' },
            h('button', { class: 'btn small', onclick: () => edit(x) }, 'Edit'),
            h('button', { class: 'btn small danger', onclick: async () => {
              if (!(await confirmBox(`Delete ${x.name}?`, { danger: true, okText: 'Delete' }))) return;
              await safe(async () => { await api('expense.headRemove', { id: x.id }); renderPage(); });
            } }, 'Delete')) }
        ], rows: heads
      }));
      return;
    }

    const f = self.filters;
    if (!f.from) { f.from = `${todayISO().slice(0, 8)}01`; f.to = todayISO(); }
    const methods = await api('expenses.methods');
    const from = h('input', { type: 'date', value: f.from });
    const to = h('input', { type: 'date', value: f.to });
    const headSel = h('select', {}, h('option', { value: '' }, 'All categories'), heads.map((x) => h('option', { value: x.id }, x.name)));
    headSel.value = f.head_id;
    const q = h('input', { placeholder: 'Search voucher, paid to, details…', style: 'width:250px', value: f.q });
    const kpis = h('div', {});
    const holder = h('div', {});

    const form = (e) => formModal({
      title: e ? `Edit ${e.voucher_no}` : 'New expense', size: 'wide', submit: e ? 'Save changes' : 'Save expense',
      fields: [
        { name: 'spent_on', label: 'Date', type: 'date', value: e ? e.spent_on : todayISO(), required: true },
        { name: 'head_id', label: 'Category', type: 'select', value: e ? e.head_id : '', placeholder: 'Choose…', options: opts(heads.filter((x) => x.active || (e && x.id === e.head_id))), required: true },
        { name: 'amount', label: `Amount (${state.settings.currency || 'Rs.'})`, type: 'number', min: 1, value: e ? e.amount : '', required: true },
        { name: 'paid_to', label: 'Paid to', value: e ? e.paid_to || '' : '', placeholder: 'Person or shop' },
        { name: 'method', label: 'Method', type: 'select', value: e ? e.method : 'Cash', options: methods.map((m) => ({ value: m, label: m })) },
        { name: 'reference', label: 'Reference (cheque / slip no)', value: e ? e.reference || '' : '' },
        { name: 'note', label: 'Details', type: 'textarea', value: e ? e.note || '' : '', wide: true }
      ],
      onSubmit: async (v) => {
        const r = await api('expenses.save', { id: e && e.id, ...v });
        toast(`Saved ${r.voucher_no}`, 'ok'); load();
        if (!e) { const html = await api('expenses.html', { id: r.id }); previewHtml(html.html, `Voucher ${r.voucher_no}`); }
      }
    });

    const load = async () => {
      Object.assign(f, { from: from.value, to: to.value, head_id: headSel.value, q: q.value });
      const rows = await api('expenses.list', { from: f.from, to: f.to, head_id: f.head_id || null, q: f.q });
      const act = rows.filter((r) => r.status === 'Active');
      const total = act.reduce((n, r) => n + r.amount, 0);
      const byHead = new Map();
      act.forEach((r) => byHead.set(r.head_name, (byHead.get(r.head_name) || 0) + r.amount));
      const top = [...byHead.entries()].sort((x, y) => y[1] - x[1]);
      kpis.replaceChildren(h('div', { class: 'kpi-row', style: 'grid-template-columns:repeat(3,minmax(0,1fr))' },
        h('div', { class: 'stat out' }, h('div', { class: 'k' }, 'Total spent'), h('div', { class: 'v' }, money(total)), h('div', { class: 'sub' }, `${act.length} expense${act.length === 1 ? '' : 's'}`)),
        h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Biggest category'), h('div', { class: 'v', style: 'font-size:18px' }, top[0] ? top[0][0] : '—'), h('div', { class: 'sub' }, top[0] ? money(top[0][1]) : '')),
        h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Average per expense'), h('div', { class: 'v' }, money(act.length ? Math.round(total / act.length) : 0)))));
      holder.replaceChildren(dataTable({
        columns: [
          { label: 'Date', nowrap: true, render: (r) => fmtDate(r.spent_on) },
          { label: 'Voucher', nowrap: true, render: (r) => h('b', {}, r.voucher_no) },
          { label: 'Category', key: 'head_name' },
          { label: 'Paid to', key: 'paid_to' },
          { label: 'Method', render: (r) => `${r.method}${r.reference ? ` · ${r.reference}` : ''}` },
          { label: 'Details', render: (r) => h('span', { class: 'muted' }, r.note || '') },
          { label: 'Amount', right: true, nowrap: true, render: (r) => (r.status === 'Void' ? h('span', { class: 'muted', style: 'text-decoration:line-through' }, money(r.amount)) : h('b', {}, money(r.amount))) },
          { label: '', render: (r) => h('div', { class: 'row end', style: 'flex-wrap:nowrap' },
            r.status === 'Void' ? badge('Void') : null,
            h('button', { class: 'btn small', onclick: () => safe(async () => { const x = await api('expenses.html', { id: r.id }); previewHtml(x.html, `Voucher ${r.voucher_no}`); }) }, 'Voucher'),
            r.status === 'Active' ? h('button', { class: 'btn small', onclick: () => form(r) }, 'Edit') : null,
            r.status === 'Active' ? h('button', { class: 'btn small danger', onclick: async () => {
              const reason = await askReason(`Void ${r.voucher_no}`, 'Why is this expense being voided?');
              if (!reason) return;
              await safe(async () => { await api('expenses.void', { id: r.id, reason }); toast('Expense voided', 'ok'); load(); });
            } }, 'Void') : null) }
        ], rows, empty: 'No expenses in this range.'
      }));
    };
    [from, to, headSel].forEach((x) => x.addEventListener('change', load));
    let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 220); });
    body.append(pageHeader('From', from, 'To', to, headSel, q, h('div', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: () => { pages.reports.name = 'expenses'; go('reports'); } }, 'Report'),
      h('button', { class: 'btn primary', onclick: () => form(null) }, '+ Add expense')), kpis, holder);
    await load();
  }
};
