const RELATIONS = ['Father', 'Mother', 'Brother', 'Uncle', 'Grandfather', 'Guardian', 'Other'].map((r) => ({ value: r, label: r }));

function guardianFields(g = {}) {
  return [
    { name: 'name', label: 'Guardian name', value: g.name || '', required: true },
    { name: 'relation', label: 'Relation to student', type: 'select', options: RELATIONS, value: g.relation || 'Father' },
    { name: 'phone', label: 'Phone', value: g.phone || '' },
    { name: 'phone2', label: 'Alternate phone', value: g.phone2 || '' },
    { name: 'cnic', label: 'CNIC', value: g.cnic || '', placeholder: '00000-0000000-0' },
    { name: 'address', label: 'Address', value: g.address || '' }
  ];
}

function guardianForm(g, onDone) {
  return formModal({
    title: g ? `Edit guardian — ${g.name}` : 'New guardian',
    fields: [...guardianFields(g || {}), g ? { name: 'status', label: 'Status', type: 'select', value: g.status, options: [{ value: 'Active', label: 'Active' }, { value: 'Inactive', label: 'Inactive' }] } : null].filter(Boolean),
    onSubmit: async (v) => { const r = await api('guardians.save', { id: g && g.id, ...v }); toast('Guardian saved', 'ok'); if (onDone) onDone(r.id); }
  });
}

async function guardianView(id, onChange) {
  const g = await api('guardians.get', { id, session_id: state.sessionId });
  const admin = state.user.role === 'Admin';
  const body = h('div', {},
    h('div', { class: 'grid c3', style: 'margin-bottom:12px' },
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Phone'), h('div', { style: 'font-size:16px' }, g.phone || '—')),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Total dues'), h('div', { class: `v ${g.due ? 'bad' : 'good'}` }, money(g.due))),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Advance credit'), h('div', { class: 'v' }, money(g.advance)))),
    h('div', { class: 'muted', style: 'margin-bottom:8px' }, [g.relation, g.cnic, g.address].filter(Boolean).join(' · ')),
    dataTable({
      columns: [
        { label: 'Code', key: 'student_code' },
        { label: 'Student', render: (s) => h('b', {}, s.name) },
        { label: 'Class (this session)', render: (s) => (s.enrollment ? `${s.enrollment.class_name}${s.enrollment.section_name ? `-${s.enrollment.section_name}` : ''}` : '—') },
        { label: 'Status', render: (s) => badge(s.status, s.status === 'Active' ? 'good' : '') },
        { label: 'Dues', money: true, key: 'due' },
        { label: '', render: (s) => h('button', { class: 'btn small', onclick: () => studentProfile(s.id) }, 'Open') }
      ], rows: g.students, empty: 'No students linked yet.'
    }));
  const close = () => m.close();
  const m = modal({
    title: `Family — ${g.name}`, size: 'wide', body,
    footer: [
      admin ? h('button', { class: 'btn', onclick: () => { close(); guardianForm(g, () => onChange && onChange()); } }, 'Edit') : null,
      admin ? h('button', { class: 'btn', onclick: () => { close(); studentForm(null, { guardianId: g.id }, () => onChange && onChange()); } }, '+ Add child') : null,
      admin ? h('button', { class: 'btn danger', onclick: () => deleteGuardian(g, () => { close(); if (onChange) onChange(); }) }, 'Delete family') : null,
      admin ? h('button', { class: 'btn', onclick: async () => {
        const all = (await api('guardians.list', {})).filter((x) => x.id !== g.id);
        formModal({
          title: `Merge ${g.name} into…`, size: 'narrow',
          extra: h('p', { class: 'muted', style: 'margin-bottom:10px' }, `All students, payments and history of ${g.name} will move to the guardian you pick. ${g.name} will be removed.`),
          fields: [{ name: 'to_id', label: 'Keep this guardian', type: 'picker', options: opts(all, (x) => `${x.name}${x.phone ? ` (${x.phone})` : ''}`), wide: true }],
          submit: 'Merge',
          onSubmit: async (v) => {
            if (!v.to_id) throw new Error('Pick the guardian to keep');
            await api('guardians.merge', { from_id: g.id, to_id: Number(v.to_id) });
            toast('Merged', 'ok'); close(); if (onChange) onChange();
          }
        });
      } }, 'Merge duplicate') : null,
      h('button', { class: 'btn', onclick: () => safe(async () => {
        const r = await api('guardians.statementHtml', { guardian_id: g.id });
        previewHtml(r.html, `Statement - ${g.name}`);
      }) }, 'Statement'),
      h('button', { class: 'btn primary', onclick: () => { close(); pages.payments.preselect = g.id; go('payments'); } }, 'Collect payment')
    ]
  });
}

/** Deletes a family (students, fee records, challans) after a clear warning. */
async function deleteGuardian(g, done) {
  const kids = g.students ? g.students.length : g.kids;
  const msg = `Delete ${g.name}${kids ? ` and their ${kids} student${kids === 1 ? '' : 's'}` : ''} permanently? All fee records, challans and bank proofs of this family are removed. This cannot be undone.`;
  if (!(await confirmBox(msg, { danger: true, okText: 'Delete family', title: 'Delete family' }))) return;
  await safe(async () => {
    const r = await api('guardians.remove', { id: g.id });
    (r.files || []).forEach((f) => window.native.proofDiscard(f));
    toast(`${g.name} deleted`, 'ok');
    if (done) done();
  });
}

pages.guardians = {
  title: 'Guardians',
  async render(root) {
    const admin = state.user.role === 'Admin';
    const search = h('input', { placeholder: 'Search guardian, phone, CNIC, child…', style: 'width:320px', value: pages.guardians.q || '' });
    const onlyDues = h('input', { type: 'checkbox', checked: !!pages.guardians.onlyDues });
    const holder = h('div', {});
    const load = async () => {
      pages.guardians.q = search.value; pages.guardians.onlyDues = onlyDues.checked;
      let rows = await api('guardians.list', { q: search.value });
      if (onlyDues.checked) rows = rows.filter((r) => r.due > 0);
      holder.replaceChildren(dataTable({
        columns: [
          { label: 'Guardian', render: (g) => h('b', {}, g.name) },
          { label: 'Relation', key: 'relation' },
          { label: 'Phone', key: 'phone' },
          { label: 'Children', key: 'students', right: true },
          { label: 'Dues', right: true, render: (g) => (g.due ? h('span', { class: 'bad' }, money(g.due)) : h('span', { class: 'muted' }, '—')) },
          { label: '', render: (g) => h('div', { class: 'row end' },
            h('button', { class: 'btn small', onclick: () => guardianView(g.id, load) }, 'Open'),
            admin ? h('button', { class: 'btn small danger', onclick: () => deleteGuardian({ ...g, kids: g.students }, load) }, 'Delete') : null,
            h('button', { class: 'btn small primary', onclick: () => { pages.payments.preselect = g.id; go('payments'); } }, 'Collect')) }
        ],
        rows, empty: 'No guardians found.', onRow: (g) => guardianView(g.id, load)
      }));
    };
    let t;
    search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 200); });
    onlyDues.addEventListener('change', load);
    root.append(pageHeader(search, h('label', { class: 'row' }, onlyDues, 'Only with dues'), h('div', { class: 'spacer' }),
      admin ? h('button', { class: 'btn primary', onclick: () => guardianForm(null, () => load()) }, '+ New guardian') : null), holder);
    await load();
  }
};
