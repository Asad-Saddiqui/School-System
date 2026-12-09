pages.reports = {
  title: 'Reports',
  name: 'defaulters',
  async render(root) {
    const self = pages.reports;
    const sid = state.sessionId;
    const tabs = [['incomeExpense', 'Income & expenses'], ['expenses', 'Expenses'], ['defaulters', 'Defaulters'], ['classSummary', 'Class-wise summary'], ['collection', 'Collection'], ['discounts', 'Discounts given']];
    const body = h('div', {});
    root.append(tabsBar(tabs.map(([id, label]) => ({ id, label })), self.name, (t) => { self.name = t; renderPage(); }), body);

    const controls = [];
    const params = {};
    if (self.name === 'defaulters') {
      const classes = sid ? await api('classes.list', { session_id: sid }) : [];
      const cls = h('select', {}, h('option', { value: '' }, 'All classes'), classes.map((c) => h('option', { value: c.id }, c.name)));
      const min = h('input', { type: 'number', min: 0, placeholder: 'Min dues', style: 'width:120px' });
      controls.push(cls, min);
      params.get = () => ({ session_id: sid, class_id: cls.value ? Number(cls.value) : null, min_amount: min.value || 0 });
      [cls, min].forEach((x) => x.addEventListener('change', run));
    } else if (self.name === 'classSummary' || self.name === 'discounts' || self.name === 'incomeExpense') {
      const months = self.name === 'classSummary' ? await getMonths(sid) : [];
      const m = h('select', {}, h('option', { value: '' }, 'Whole session'), months.map((x) => h('option', { value: x.id }, x.label)));
      if (self.name === 'classSummary') controls.push(m);
      params.get = () => ({ session_id: sid, month_id: m.value ? Number(m.value) : null });
      m.addEventListener('change', run);
    } else {
      const from = h('input', { type: 'date', value: `${todayISO().slice(0, 8)}01` });
      const to = h('input', { type: 'date', value: todayISO() });
      controls.push('From', from, 'To', to);
      params.get = () => ({ from: from.value, to: to.value });
      [from, to].forEach((x) => x.addEventListener('change', run));
    }
    const holder = h('div', {});
    let last = null;
    const subtitle = () => `${currentSession() ? `Session ${currentSession().name} · ` : ''}Printed ${fmtDate(todayISO())}`;
    async function run() {
      last = await api('reports.run', { name: self.name, params: params.get() });
      const foot = {};
      for (const c of last.columns) if (c.sum) foot[c.key] = last.rows.reduce((n, r) => n + (Number(r[c.key]) || 0), 0);
      holder.replaceChildren(dataTable({
        columns: last.columns.map((c) => ({ label: c.label, key: c.key, money: c.money, right: c.right })), rows: last.rows,
        foot: Object.keys(foot).length ? foot : null, empty: 'Nothing to report for this selection.',
        onRow: self.name === 'defaulters' ? (r) => guardianView(r.guardian_id, run) : null
      }));
    }
    body.append(pageHeader(...controls, h('div', { class: 'spacer' }),
      h('button', { class: 'btn', onclick: () => last && exportCsv(`${self.name}-${todayISO()}`, last.columns, last.rows) }, 'Export Excel (CSV)'),
      h('button', { class: 'btn primary', onclick: () => safe(async () => {
        const r = await api('reports.html', { name: self.name, params: params.get(), subtitle: subtitle() });
        previewHtml(r.html, last ? last.title : 'Report');
      }) }, 'Print / PDF')), holder);
    await run();
  }
};
