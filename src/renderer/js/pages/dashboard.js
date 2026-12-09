pages.dashboard = {
  title: 'Dashboard',
  async render(root) {
    if (!state.sessionId) {
      root.append(h('div', { class: 'card' },
        h('h3', {}, 'Let’s get started'),
        h('p', { class: 'muted' }, 'Follow these steps once: '),
        h('ol', { style: 'margin:10px 0 0 20px; line-height:1.9' },
          h('li', {}, 'Create a Session (Sessions page).'),
          h('li', {}, 'Add Classes & Sections, then set the Fee structure (Classes & Fees).'),
          h('li', {}, 'Add Guardians and Students.'),
          h('li', {}, 'Generate fees and challans for a month, then collect payments.')),
        state.user.role === 'Admin' ? h('div', { style: 'margin-top:14px' }, h('button', { class: 'btn primary', onclick: () => go('sessions') }, 'Create first session')) : null));
      return;
    }
    const d = await api('dashboard.summary', { session_id: state.sessionId });
    const admin = d.show_expenses;
    const net = d.income - d.expense;
    const netMonth = d.this_month - d.expense_month;
    const kpi = (cls, label, value, vcls = '', sub = '') => h('div', { class: `stat ${cls}` }, h('div', { class: 'k' }, label), h('div', { class: `v ${vcls}` }, value), sub ? h('div', { class: 'sub' }, sub) : null);
    const session = currentSession();

    if (d.proofs_pending) {
      root.append(h('div', { class: 'alertbar' }, h('b', {}, `${d.proofs_pending} bank proof${d.proofs_pending > 1 ? 's' : ''} waiting to be verified`), h('div', { class: 'spacer' }),
        h('button', { class: 'btn small', onclick: () => { pages.challans.pay = 'Proof'; go('challans'); } }, 'Review now')));
    }

    root.append(
      h('div', { class: 'kpi-row' },
        kpi('in', 'Received today', money(d.today), 'good', admin ? `Spent today ${money(d.expense_today)}` : ''),
        kpi('in', 'Received this month', money(d.this_month), 'good'),
        admin ? kpi('out', 'Expenses this month', money(d.expense_month), '') : kpi('', 'Families with dues', num(d.defaulters), d.defaulters ? 'bad' : ''),
        admin ? kpi('', 'Net this month', money(netMonth), netMonth >= 0 ? 'good' : 'bad', netMonth >= 0 ? 'Surplus' : 'Deficit') : kpi('', 'Students', num(d.students), '', `${num(d.guardians)} families`)),
      h('div', { class: 'kpi-row' },
        kpi('in', `Fees received · ${session.name}`, money(d.income), 'good', `Billed ${money(d.billed)}`),
        admin ? kpi('out', `Expenses · ${session.name}`, money(d.expense)) : kpi('', 'Billed this session', money(d.billed)),
        admin ? kpi('', `Net · ${session.name}`, money(net), net >= 0 ? 'good' : 'bad', net >= 0 ? 'Surplus' : 'Deficit') : kpi('', 'Collected (this session)', money(d.collected), 'good'),
        kpi('warn', 'Outstanding dues', money(d.pending_total), d.pending_total ? 'warn' : 'good', `${num(d.defaulters)} families · ${num(d.students)} students`)));

    // ---- charts ----
    const labels = d.months.map((m) => m.label);
    const cashSeries = [{ name: 'Fees received', color: 'var(--s1)', values: d.months.map((m) => m.income) }];
    if (admin) cashSeries.push({ name: 'Expenses', color: 'var(--s2)', values: d.months.map((m) => m.expense) });
    const cashTable = { columns: [{ label: 'Month', key: 'month' }, { label: 'Fees received', key: 'income', money: true }, ...(admin ? [{ label: 'Expenses', key: 'expense', money: true }, { label: 'Net', key: 'net', money: true }] : [])],
      rows: d.months.map((m) => ({ month: m.full, income: m.income, expense: m.expense, net: m.income - m.expense })) };

    const statusTable = d.feeStatus ? { columns: [{ label: 'Status', key: 'label' }, { label: 'Challans', key: 'n', right: true }, { label: 'Still due', key: 'amount', money: true }],
      rows: [['Paid', 'paid'], ['Partly paid', 'partial'], ['Unpaid', 'unpaid']].map(([label, k]) => ({ label, n: d.feeStatus[k].n, amount: d.feeStatus[k].amount })) } : null;

    root.append(h('div', { class: 'dash-grid c3' },
      chartCard({ title: admin ? 'Money in vs money out' : 'Fees received', sub: `By calendar month, ${session.name}`, chart: barChart({ labels, series: cashSeries }), table: cashTable }),
      chartCard({ title: 'Fee status', sub: d.feeStatus ? `Challans of ${d.feeStatus.label}` : 'No challans yet', chart: d.feeStatus ? statusBar(d.feeStatus) : h('div', { class: 'empty' }, 'Generate challans to see this.'), table: statusTable })));

    const dayLabels = d.days.map((x) => `${Number(x.date.slice(8))} ${MON[Number(x.date.slice(5, 7)) - 1]}`);
    const daySeries = [{ name: 'Fees received', color: 'var(--s1)', values: d.days.map((x) => x.income) }];
    if (admin) daySeries.push({ name: 'Expenses', color: 'var(--s2)', values: d.days.map((x) => x.expense) });
    const dayTable = { columns: [{ label: 'Date', key: 'date' }, { label: 'Fees received', key: 'income', money: true }, ...(admin ? [{ label: 'Expenses', key: 'expense', money: true }] : [])], rows: d.days.slice().reverse() };
    const methodItems = d.methods.map((m, i) => ({ label: m.label, value: m.value, color: SERIES[i % SERIES.length] }));
    root.append(h('div', { class: 'dash-grid c3' },
      chartCard({ title: 'Last 30 days', sub: 'Daily money in' + (admin ? ' and out' : ''), chart: lineChart({ labels: dayLabels, tipLabels: d.days.map((x) => fmtDate(x.date)), series: daySeries }), table: dayTable }),
      chartCard({ title: 'How fees are paid', sub: `Received in ${session.name}`, chart: donut({ items: methodItems, centerLabel: 'Received' }), table: { columns: [{ label: 'Method', key: 'label' }, { label: 'Amount', key: 'value', money: true }], rows: d.methods } })));

    const exp = d.expenseByHead.slice(0, 7);
    const rest = d.expenseByHead.slice(7).reduce((n, x) => n + x.value, 0);
    const expItems = rest ? [...exp, { label: 'Other categories', value: rest }] : exp;
    const clsRows = d.classes.map((c) => ({ label: c.class_name, collected: c.collected, pending: c.pending, net: c.net, students: c.students }));
    const row3 = [
      admin ? chartCard({ title: 'Where the money goes', sub: `Expenses by category, ${session.name}`, chart: hbars({ items: expItems, color: 'var(--s2)' }), table: { columns: [{ label: 'Category', key: 'label' }, { label: 'Spent', key: 'value', money: true }], rows: d.expenseByHead } }) : null,
      chartCard({ title: 'Classes: collected vs pending', sub: 'Fees billed to each class this session',
        chart: barChart({ labels: clsRows.map((c) => c.label), series: [{ name: 'Collected', color: 'var(--s1)', values: clsRows.map((c) => c.collected) }, { name: 'Pending', color: 'var(--s4)', values: clsRows.map((c) => Math.max(c.pending, 0)) }] }),
        table: { columns: [{ label: 'Class', key: 'label' }, { label: 'Students', key: 'students', right: true }, { label: 'Net billed', key: 'net', money: true }, { label: 'Collected', key: 'collected', money: true }, { label: 'Pending', key: 'pending', money: true }], rows: clsRows } })
    ].filter(Boolean);
    root.append(h('div', { class: 'dash-grid' }, row3));

    const defaulterCard = h('div', { class: 'card chartcard' }, h('div', { class: 'cc-head' }, h('div', {}, h('h3', {}, 'Largest dues'), h('div', { class: 'hint' }, 'Families that owe the most')),
      h('button', { class: 'btn small ghost', onclick: () => { pages.reports.name = 'defaulters'; go('reports'); } }, 'All')),
    d.topDefaulters.length ? hbars({ items: d.topDefaulters.map((x) => ({ label: x.guardian, value: x.due, note: `${x.children} · oldest ${x.oldest}` })), color: 'var(--s4)' }) : h('div', { class: 'empty' }, 'No dues. 🎉'));
    const recentCard = h('div', { class: 'card chartcard' }, h('div', { class: 'cc-head' }, h('div', {}, h('h3', {}, 'Latest activity'), h('div', { class: 'hint' }, 'Newest payments' + (admin ? ' and expenses' : '')))),
      h('table', { class: 'mini' }, h('tbody', {},
        d.recent.map((p) => h('tr', {}, h('td', {}, h('span', { class: 'good' }, '▲ '), p.guardian_name), h('td', { class: 'muted' }, fmtDate(p.paid_on)), h('td', { class: 'right good' }, `+${money(p.amount)}`))),
        d.recentExpenses.map((e) => h('tr', {}, h('td', {}, h('span', { style: 'color:var(--s2)' }, '▼ '), `${e.head_name}${e.paid_to ? ` · ${e.paid_to}` : ''}`), h('td', { class: 'muted' }, fmtDate(e.spent_on)), h('td', { class: 'right', style: 'color:var(--s2)' }, `−${money(e.amount)}`))))),
      !d.recent.length && !d.recentExpenses.length ? h('div', { class: 'empty' }, 'Nothing yet.') : null);
    root.append(h('div', { class: 'dash-grid' }, defaulterCard, recentCard));

    root.append(h('div', { class: 'dash-grid' },
      chartCard({ title: 'Students per class', sub: `Active in ${session.name}`, chart: hbars({ items: d.byClass, color: 'var(--s3)', format: num }), table: { columns: [{ label: 'Class', key: 'label' }, { label: 'Students', key: 'value', right: true }], rows: d.byClass } }),
      h('div', { class: 'card chartcard' }, h('h3', {}, 'Quick actions'), h('div', { class: 'row', style: 'margin-top:8px' },
        h('button', { class: 'btn primary', onclick: () => go('payments') }, 'Collect payment'),
        h('button', { class: 'btn', onclick: () => go('challans') }, 'Fees & challans'),
        admin ? h('button', { class: 'btn', onclick: () => go('expenses') }, 'Add expense') : null,
        h('button', { class: 'btn', onclick: () => go('students') }, 'Students')))));
  }
};
