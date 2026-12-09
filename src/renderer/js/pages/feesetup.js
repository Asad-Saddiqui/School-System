pages.feesetup = {
  title: 'Classes & Fees',
  tab: 'classes',
  async render(root) {
    if (!state.sessionId) return noSession(root);
    const self = pages.feesetup;
    const sid = state.sessionId;
    const session = currentSession();
    const body = h('div', {});
    root.append(
      h('div', { class: 'muted', style: 'margin-bottom:10px' }, `Working in session ${session.name}`),
      tabsBar([{ id: 'classes', label: 'Classes & sections' }, { id: 'heads', label: 'Fee heads' }, { id: 'structure', label: 'Fee structure' }], self.tab,
        (t) => { self.tab = t; renderPage(); }),
      body);
    const reload = () => renderPage();

    if (self.tab === 'classes') {
      const classes = await api('classes.list', { session_id: sid });
      const editClass = (c) => formModal({
        title: c ? 'Edit class' : 'New class', size: 'narrow',
        fields: [
          { name: 'name', label: 'Class name', value: c ? c.name : '', required: true, placeholder: 'e.g. Class 1' },
          { name: 'sort_order', label: 'Order (promotion goes to the next order)', type: 'number', value: c ? c.sort_order : '', hint: 'Leave empty to add at the end.' }
        ],
        onSubmit: async (v) => { await api('classes.save', { id: c && c.id, session_id: sid, ...v }); toast('Saved', 'ok'); reload(); }
      });
      const addSection = (c) => formModal({
        title: `New section in ${c.name}`, size: 'narrow', fields: [{ name: 'name', label: 'Section name', required: true, placeholder: 'A' }],
        onSubmit: async (v) => { await api('sections.save', { class_id: c.id, ...v }); reload(); }
      });
      body.append(
        pageHeader(h('div', { class: 'muted' }, 'Classes are listed in promotion order (top to bottom).'), h('div', { class: 'spacer' }),
          h('button', { class: 'btn primary', onclick: () => editClass(null) }, '+ New class')),
        dataTable({
          columns: [
            { label: 'Order', key: 'sort_order' },
            { label: 'Class', render: (c) => h('b', {}, c.name) },
            { label: 'Sections', render: (c) => h('div', { class: 'row' }, c.sections.map((s) =>
              h('span', { class: 'badge' }, `${s.name} (${s.students})`, h('a', { href: '#', style: 'margin-left:6px;color:var(--bad)', title: 'Delete section', onclick: async (e) => {
                e.preventDefault();
                if (!(await confirmBox(`Delete section ${s.name}?`, { danger: true, okText: 'Delete' }))) return;
                await safe(async () => { await api('sections.remove', { id: s.id }); reload(); });
              } }, '×'))), h('button', { class: 'btn small', onclick: () => addSection(c) }, '+ Section')) },
            { label: 'Students', key: 'students', right: true },
            { label: '', render: (c) => h('div', { class: 'row end' },
              h('button', { class: 'btn small', onclick: () => editClass(c) }, 'Edit'),
              h('button', { class: 'btn small danger', onclick: async () => {
                if (!(await confirmBox(`Delete class ${c.name}?`, { danger: true, okText: 'Delete' }))) return;
                await safe(async () => { await api('classes.remove', { id: c.id }); reload(); });
              } }, 'Delete')) }
          ],
          rows: classes, empty: 'No classes yet. Add your first class.'
        }));
    }

    if (self.tab === 'heads') {
      const heads = await api('heads.list');
      const edit = (hd) => formModal({
        title: hd ? 'Edit fee head' : 'New fee head', size: 'narrow',
        fields: [
          { name: 'name', label: 'Name', value: hd ? hd.name : '', required: true, placeholder: 'e.g. Lab Fee' },
          { name: 'kind', label: 'Charged', type: 'select', value: hd ? hd.kind : 'monthly',
            options: [{ value: 'monthly', label: 'Every month' }, { value: 'yearly', label: 'Once a year (in a chosen month)' }, { value: 'one-time', label: 'One time (admission)' }] },
          { name: 'sibling_eligible', label: 'Eligible for automatic sibling discount', type: 'checkbox', value: hd ? !!hd.sibling_eligible : false },
          { name: 'active', label: 'Active', type: 'checkbox', value: hd ? !!hd.active : true }
        ],
        onSubmit: async (v) => { await api('heads.save', { id: hd && hd.id, ...v }); toast('Saved', 'ok'); reload(); }
      });
      body.append(
        pageHeader(h('div', { class: 'muted' }, 'Fee heads are the kinds of fees you charge.'), h('div', { class: 'spacer' }),
          h('button', { class: 'btn primary', onclick: () => edit(null) }, '+ New fee head')),
        dataTable({
          columns: [
            { label: 'Name', render: (x) => h('b', {}, x.name) },
            { label: 'Charged', render: (x) => ({ monthly: 'Every month', yearly: 'Once a year', 'one-time': 'One time' }[x.kind]) },
            { label: 'Sibling discount', render: (x) => (x.sibling_eligible ? 'Yes' : '—') },
            { label: 'Status', render: (x) => badge(x.active ? 'Active' : 'Inactive', x.active ? 'good' : '') },
            { label: '', render: (x) => h('div', { class: 'row end' },
              h('button', { class: 'btn small', onclick: () => edit(x) }, 'Edit'),
              h('button', { class: 'btn small danger', onclick: async () => {
                if (!(await confirmBox(`Delete ${x.name}?`, { danger: true, okText: 'Delete' }))) return;
                await safe(async () => { await api('heads.remove', { id: x.id }); reload(); });
              } }, 'Delete')) }
          ], rows: heads
        }));
    }

    if (self.tab === 'structure') {
      const classes = await api('classes.list', { session_id: sid });
      if (!classes.length) { body.append(h('div', { class: 'card empty' }, 'Add classes first.')); return; }
      if (!classes.find((c) => c.id === self.classId)) self.classId = classes[0].id;
      const heads = (await api('heads.list')).filter((x) => x.active);
      const months = await getMonths(sid);
      const data = await api('structure.get', { session_id: sid, class_id: self.classId });
      const byHead = new Map(data.items.map((i) => [i.head_id, i]));
      const inputs = new Map();
      const sel = h('select', { onchange: (e) => { self.classId = Number(e.target.value); reload(); } },
        classes.map((c) => h('option', { value: c.id }, c.name)));
      sel.value = self.classId;
      const rows = heads.map((hd) => {
        const cur = byHead.get(hd.id);
        const amount = h('input', { type: 'number', min: 0, value: cur ? cur.amount : '', placeholder: '—', style: 'width:130px', class: 'right' });
        const month = hd.kind === 'yearly'
          ? h('select', {}, months.map((m) => h('option', { value: m.month_no }, m.label)))
          : null;
        if (month && cur) month.value = cur.month_no;
        inputs.set(hd.id, { amount, month });
        return h('tr', {}, h('td', {}, h('b', {}, hd.name)),
          h('td', { class: 'muted' }, { monthly: 'Every month', yearly: 'Once a year in', 'one-time': 'Once (first bill)' }[hd.kind]),
          h('td', {}, amount), h('td', {}, month || ''));
      });
      const save = () => safe(async () => {
        const items = [...inputs.entries()].map(([head_id, i]) => ({ head_id, amount: i.amount.value, month_no: i.month ? i.month.value : 1 }));
        await api('structure.save', { session_id: sid, class_id: self.classId, items });
        toast('Fee structure saved', 'ok'); reload();
      });
      const copy = () => {
        const others = classes.filter((c) => c.id !== self.classId);
        const checks = others.map((c) => h('label', { class: 'row' }, h('input', { type: 'checkbox', value: c.id }), c.name));
        const m = modal({ title: 'Copy this fee structure to…', size: 'narrow', body: h('div', {}, h('p', { class: 'muted', style: 'margin-bottom:8px' }, 'Saved structure of this class replaces the structure of the selected classes.'), checks),
          footer: [h('button', { class: 'btn', onclick: () => m.close() }, 'Cancel'), h('button', { class: 'btn primary', onclick: () => safe(async () => {
            const ids = checks.map((l) => l.querySelector('input')).filter((i) => i.checked).map((i) => Number(i.value));
            if (!ids.length) throw new Error('Select at least one class');
            await api('structure.copy', { session_id: sid, from_class_id: self.classId, to_class_ids: ids });
            toast('Copied', 'ok'); m.close();
          }) }, 'Copy')] });
      };
      body.append(
        pageHeader(h('div', { class: 'row' }, 'Class', sel), h('div', { class: 'spacer' }),
          h('div', { class: 'muted' }, `Monthly total: ${money(data.monthly_total)}`),
          h('button', { class: 'btn', onclick: copy }, 'Copy to other classes'),
          h('button', { class: 'btn primary', onclick: save }, 'Save structure')),
        h('div', { class: 'tablewrap' }, h('table', { class: 'grid-table' },
          h('thead', {}, h('tr', {}, h('th', {}, 'Fee head'), h('th', {}, 'Charged'), h('th', {}, 'Amount'), h('th', {}, 'Month'))),
          h('tbody', {}, rows))),
        h('div', { class: 'hint' }, 'Leave the amount empty if this class does not pay that fee. After saving, generate fees from “Fees & Challans”.'));
    }
  }
};
