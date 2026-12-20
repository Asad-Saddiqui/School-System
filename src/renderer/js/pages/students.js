async function placementFields(sessionId, current = {}) {
  const classes = await api('classes.list', { session_id: sessionId });
  const sectionsOf = (cid) => (classes.find((c) => c.id === Number(cid)) || { sections: [] }).sections;
  return { classes, fields: (getCtl) => [
    { name: 'class_id', label: 'Class', type: 'select', options: opts(classes), value: current.class_id || (classes[0] && classes[0].id) || '', required: true,
      onChange: (v) => {
        const sel = getCtl('section_id');
        sel.replaceChildren(h('option', { value: '' }, 'No section'), ...sectionsOf(v).map((s) => h('option', { value: s.id }, s.name)));
        const first = sectionsOf(v)[0];
        sel.value = first ? first.id : '';
      } },
    { name: 'section_id', label: 'Section', type: 'select', placeholder: 'No section', options: opts(sectionsOf(current.class_id || (classes[0] && classes[0].id))),
      value: current.section_id || ((sectionsOf(current.class_id || (classes[0] && classes[0].id))[0] || {}).id) || '' }
  ] };
}

async function studentForm(student, { guardianId } = {}, onDone) {
  if (!state.sessionId && !student) return toast('Create a session first', 'err');
  const guardians = await api('guardians.list', {});
  const code = student ? null : (await api('students.nextCode')).code;
  let controls = {};
  let place = null;
  if (!student) place = await placementFields(state.sessionId);
  let newGuardian = !guardians.length;
  const gBox = h('div', { style: 'margin-bottom:16px' });
  const renderGuardianBox = () => {
    gBox.replaceChildren();
    if (newGuardian) {
      const ng = {};
      const grid = h('div', { class: 'fields' }, guardianFields({}).map((f) => buildField({ ...f, name: `g_${f.name}` }, ng)));
      gBox.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('b', {}, 'New guardian'), h('div', { class: 'spacer' }),
        guardians.length ? h('button', { class: 'btn small', onclick: () => { newGuardian = false; renderGuardianBox(); } }, 'Pick existing instead') : null), grid));
      gBox._ng = ng;
    } else {
      const picker = buildField({ name: 'guardian_id', label: 'Guardian (billing family)', type: 'picker', required: true, wide: true,
        options: opts(guardians, (x) => `${x.name}${x.phone ? ` · ${x.phone}` : ''}${x.students ? ` · ${x.students} child${x.students > 1 ? 'ren' : ''}` : ''}`),
        value: student ? student.guardian_id : guardianId || '' }, controls);
      gBox.append(picker, student ? null : h('button', { class: 'btn small', style: 'margin-top:6px', onclick: () => { newGuardian = true; renderGuardianBox(); } }, '+ New guardian'));
    }
  };
  const fields = [
    { name: 'name', label: 'Student name', value: student ? student.name : '', required: true },
    student ? { name: 'student_code', label: 'Student code', value: student.student_code, disabled: true } : { name: 'student_code', label: 'Student code', value: code },
    { name: 'dob', label: 'Date of birth', type: 'date', value: student ? student.dob || '' : '' },
    { name: 'gender', label: 'Gender', type: 'select', placeholder: '—', options: [{ value: 'Male', label: 'Male' }, { value: 'Female', label: 'Female' }], value: student ? student.gender || '' : '' },
    { name: 'b_form', label: 'B-Form / ID no', value: student ? student.b_form || '' : '' },
    { name: 'admission_date', label: 'Admission date', type: 'date', value: student ? student.admission_date : todayISO(),
      hint: 'Fees are charged from this month onward. A date in an earlier month makes those months show as previous dues.' }
  ];
  const fm = formModal({
    title: student ? `Edit student — ${student.name}` : 'Admit new student', size: 'wide', fields,
    extra: gBox, submit: student ? 'Save' : 'Admit student',
    onSubmit: async (v) => {
      let r = null;
      if (student) {
        const gid = controls.guardian_id ? controls.guardian_id.value : student.guardian_id;
        await api('students.save', { id: student.id, ...v, guardian_id: gid });
      } else {
        const payload = { ...v, session_id: state.sessionId, class_id: pl.class_id.value, section_id: pl.section_id.value, opening_dues: od.value };
        if (newGuardian) {
          const ng = gBox._ng;
          payload.new_guardian = Object.fromEntries(guardianFields({}).map((f) => [f.name, ng[`g_${f.name}`].value]));
        } else payload.guardian_id = controls.guardian_id.value;
        r = await api('students.save', payload);
      }
      toast(r && r.billed ? `Student saved — ${r.billed} fee line(s) created for the months already billed in this class` : 'Student saved', 'ok');
      if (onDone) onDone();
    }
  });
  const pl = {};
  let od = null;
  renderGuardianBox();
  if (!student) {
    const pf = place.fields((n) => pl[n]);
    const grid = h('div', { class: 'fields', style: 'margin-top:12px' }, pf.map((f) => buildField(f, pl)),
      h('div', { class: 'field wide' }, h('label', {}, `Opening dues (previous balance brought forward, ${state.settings.currency || 'Rs.'})`),
        (od = h('input', { type: 'number', min: 0, placeholder: '0' })),
        h('div', { class: 'hint' }, 'Only for students who already owe money from before this system. Shown as “Previous dues” on challans.')));
    fm.modal.el.querySelector('.body').append(h('div', {}, h('b', {}, `Placement in ${currentSession().name}`), grid));
  }
  controls = Object.assign(controls, fm.controls);
}

async function studentProfile(id, onChange) {
  const s = await api('students.get', { id });
  const sid = state.sessionId;
  const admin = state.user.role === 'Admin';
  const enr = s.enrollments.find((e) => e.session_id === sid);
  const refresh = () => { m.close(); studentProfile(id, onChange); if (onChange) onChange(); };
  const ledger = dataTable({
    columns: [
      { label: 'Month', render: (c) => periodText(c.period) },
      { label: 'Description', key: 'description' },
      { label: 'Amount', money: true, key: 'amount' },
      { label: 'Discount', right: true, render: (c) => (c.discount ? `-${num(c.discount)}` : '') },
      { label: 'Paid', money: true, key: 'paid' },
      { label: 'Due', right: true, render: (c) => h('span', { class: c.due > 0 ? 'bad' : 'good' }, num(c.due)) },
      { label: '', render: (c) => (admin && c.paid === 0 ? h('button', { class: 'btn small danger', onclick: async () => {
        const reason = await askReason('Void this charge');
        if (!reason) return;
        await safe(async () => { const r = await api('charges.void', { id: c.id, reason }); toast(r.challans_voided ? `Voided. ${r.challans_voided} challan(s) cancelled — reissue them.` : 'Charge voided', 'ok'); refresh(); });
      } }, 'Void') : '') }
    ], rows: s.charges, empty: 'No fee records yet.'
  });
  const body = h('div', {},
    h('div', { class: 'grid c4', style: 'margin-bottom:12px' },
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Code'), h('div', {}, s.student_code)),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Guardian'), h('div', {}, s.guardian_name)),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, `Class in ${currentSession() ? currentSession().name : ''}`), h('div', {}, enr ? `${enr.class_name}${enr.section_name ? `-${enr.section_name}` : ''} · Roll ${enr.roll_no || '-'} · ${enr.status}` : 'Not enrolled')),
      h('div', { class: 'stat' }, h('div', { class: 'k' }, 'Total dues'), h('div', { class: `v ${s.due ? 'bad' : 'good'}` }, money(s.due)))),
    h('h3', { style: 'margin:6px 0' }, 'Enrollment history'),
    dataTable({ columns: [{ label: 'Session', key: 'session_name' }, { label: 'Class', render: (e) => `${e.class_name}${e.section_name ? `-${e.section_name}` : ''}` },
      { label: 'Roll', key: 'roll_no' }, { label: 'Result', render: (e) => badge(e.status, e.status === 'Active' ? 'good' : '') }], rows: s.enrollments }),
    h('h3', { style: 'margin:6px 0' }, 'Fee ledger'), ledger);

  const actions = [];
  if (admin) {
    actions.push(h('button', { class: 'btn', onclick: () => { m.close(); studentForm(s, {}, () => { if (onChange) onChange(); }); } }, 'Edit'));
    if (!enr && sid) actions.push(h('button', { class: 'btn', onclick: async () => {
      const p = await placementFields(sid); const c = {};
      const fm = formModal({ title: `Enroll in ${currentSession().name}`, size: 'narrow', fields: [], submit: 'Enroll',
        onSubmit: async () => { await api('students.enroll', { student_id: s.id, session_id: sid, class_id: c.class_id.value, section_id: c.section_id.value }); toast('Enrolled', 'ok'); refresh(); } });
      fm.modal.el.querySelector('.body').append(h('div', { class: 'fields' }, p.fields((n) => c[n]).map((f) => buildField(f, c))));
    } }, 'Enroll in this session'));
    if (enr) {
      actions.push(h('button', { class: 'btn', onclick: async () => {
        const p = await placementFields(sid, enr); const c = {};
        const fm = formModal({ title: 'Move to another class / section', size: 'narrow', fields: [], submit: 'Move',
          extra: h('p', { class: 'muted', style: 'margin-bottom:10px' }, 'Fees already generated stay as they are. The new class fee applies from the next generation.'),
          onSubmit: async () => { await api('students.move', { student_id: s.id, session_id: sid, class_id: c.class_id.value, section_id: c.section_id.value }); toast('Moved', 'ok'); refresh(); } });
        fm.modal.el.querySelector('.body').append(h('div', { class: 'fields' }, p.fields((n) => c[n]).map((f) => buildField(f, c))));
      } }, 'Move class'));
      actions.push(enr.status === 'Withdrawn'
        ? h('button', { class: 'btn', onclick: () => safe(async () => { await api('students.reinstate', { student_id: s.id, session_id: sid }); toast('Reinstated', 'ok'); refresh(); }) }, 'Reinstate')
        : h('button', { class: 'btn', onclick: () => formModal({ title: 'Withdraw student', size: 'narrow', submit: 'Withdraw',
          extra: h('p', { class: 'muted', style: 'margin-bottom:10px' }, 'No fees are generated from the leaving month. Existing dues stay collectable.'),
          fields: [{ name: 'left_date', label: 'Leaving date', type: 'date', value: todayISO() }, { name: 'reason', label: 'Reason', wide: true }],
          onSubmit: async (v) => { await api('students.withdraw', { student_id: s.id, session_id: sid, ...v }); toast('Withdrawn', 'ok'); refresh(); } }) }, 'Withdraw'));
      actions.push(h('button', { class: 'btn', onclick: async () => {
        const months = await getMonths(sid);
        formModal({ title: 'Add a one-off charge', size: 'narrow', submit: 'Add charge',
          fields: [{ name: 'month_id', label: 'Month', type: 'select', options: opts(months, (x) => x.label) },
            { name: 'description', label: 'Description', required: true, placeholder: 'e.g. Book fee', wide: true },
            { name: 'amount', label: 'Amount', type: 'number', min: 1, required: true }],
          onSubmit: async (v) => { await api('charges.add', { student_id: s.id, session_id: sid, ...v }); toast('Charge added. Reissue the challan if one exists.', 'ok'); refresh(); } });
      } }, '+ Charge'));
    }
    actions.push(h('button', { class: 'btn danger', onclick: async () => {
      const n = s.charges.length;
      if (!(await confirmBox(`Delete ${s.name} permanently? ${n ? `${n} fee record${n === 1 ? '' : 's'} (${money(s.due)} still due) will be removed, and the family challans are updated. ` : ''}This cannot be undone. If the student only left the school, use Withdraw instead.`, { danger: true, okText: 'Delete student', title: 'Delete student' }))) return;
      await safe(async () => { await api('students.remove', { id: s.id }); toast(`${s.name} deleted`, 'ok'); m.close(); if (onChange) onChange(); });
    } }, 'Delete'));
  }
  actions.push(h('button', { class: 'btn primary', onclick: () => { m.close(); pages.payments.preselect = s.guardian_id; go('payments'); } }, 'Collect payment'));
  const m = modal({ title: `${s.name} ${s.status !== 'Active' ? `(${s.status})` : ''}`, size: 'wide', body, footer: actions });
}

function periodText(p) { return `${MON[(p % 100) - 1]} ${Math.floor(p / 100)}`; }

async function deleteStudent(s, done) {
  if (!(await confirmBox(`Delete ${s.name} permanently? Their fee records${s.due ? ` (${money(s.due)} still due)` : ''} are removed and the family challans are updated. This cannot be undone. If the student only left the school, use Withdraw instead.`, { danger: true, okText: 'Delete student', title: 'Delete student' }))) return;
  await safe(async () => { await api('students.remove', { id: s.id }); toast(`${s.name} deleted`, 'ok'); if (done) done(); });
}

pages.students = {
  title: 'Students',
  filters: { q: '', class_id: '', section_id: '', status: 'Active' },
  async render(root) {
    if (!state.sessionId) return noSession(root);
    const admin = state.user.role === 'Admin';
    const f = pages.students.filters;
    const classes = await api('classes.list', { session_id: state.sessionId });
    const search = h('input', { placeholder: 'Search name, code, guardian, phone…', style: 'width:280px', value: f.q });
    const classSel = h('select', {}, h('option', { value: '' }, 'All classes'), classes.map((c) => h('option', { value: c.id }, c.name)));
    const secSel = h('select', {}, h('option', { value: '' }, 'All sections'));
    const statusSel = h('select', {}, [['', 'Any status'], ['Active', 'Active'], ['Withdrawn', 'Withdrawn'], ['Graduated', 'Graduated']].map(([v, l]) => h('option', { value: v }, l)));
    classSel.value = f.class_id; statusSel.value = f.status;
    const fillSections = () => {
      const c = classes.find((x) => x.id === Number(classSel.value));
      secSel.replaceChildren(h('option', { value: '' }, 'All sections'), ...(c ? c.sections : []).map((s) => h('option', { value: s.id }, s.name)));
      secSel.value = f.section_id && c && c.sections.some((s) => s.id === Number(f.section_id)) ? f.section_id : '';
    };
    fillSections();
    const holder = h('div', {});
    const load = async () => {
      Object.assign(f, { q: search.value, class_id: classSel.value, section_id: secSel.value, status: statusSel.value });
      const rows = await api('students.list', { session_id: state.sessionId, q: f.q, class_id: f.class_id || null, section_id: f.section_id || null, status: f.status || null });
      holder.replaceChildren(h('div', { class: 'muted', style: 'margin-bottom:6px' }, `${rows.length} student${rows.length === 1 ? '' : 's'} in ${currentSession().name}`),
        dataTable({
          columns: [
            { label: 'Code', key: 'student_code' },
            { label: 'Student', render: (s) => h('b', {}, s.name) },
            { label: 'Class', render: (s) => `${s.class_name || ''}${s.section_name ? `-${s.section_name}` : ''}` },
            { label: 'Roll', key: 'roll_no' },
            { label: 'Guardian', key: 'guardian_name' },
            { label: 'Phone', key: 'guardian_phone' },
            { label: 'Status', render: (s) => badge(s.enrollment_status || s.status, s.enrollment_status === 'Active' ? 'good' : '') },
            { label: 'Dues', right: true, render: (s) => (s.due ? h('span', { class: 'bad' }, money(s.due)) : h('span', { class: 'muted' }, '—')) },
            admin ? { label: '', render: (s) => h('button', { class: 'btn small danger', onclick: () => deleteStudent(s, load) }, 'Delete') } : null
          ].filter(Boolean), rows, empty: 'No students match. Admit a student to begin.', onRow: (s) => studentProfile(s.id, load)
        }));
    };
    let t;
    search.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 200); });
    classSel.addEventListener('change', () => { f.section_id = ''; fillSections(); load(); });
    secSel.addEventListener('change', load);
    statusSel.addEventListener('change', load);
    root.append(pageHeader(search, classSel, secSel, statusSel, h('div', { class: 'spacer' }),
      admin ? h('button', { class: 'btn primary', onclick: () => studentForm(null, {}, load) }, '+ Admit student') : null), holder);
    await load();
  }
};
