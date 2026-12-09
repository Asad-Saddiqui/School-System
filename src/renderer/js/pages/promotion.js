pages.promotion = {
  title: 'Promotion / Demotion',
  tab: 'promote',
  toId: '', classId: '',
  async render(root) {
    const self = pages.promotion;
    if (!state.sessionId) return noSession(root);
    const body = h('div', {});
    root.append(tabsBar([{ id: 'promote', label: 'Promote students' }, { id: 'history', label: 'History & undo' }], self.tab,
      (t) => { self.tab = t; renderPage(); }), body);

    if (self.tab === 'history') {
      const batches = await api('promotion.batches');
      body.append(dataTable({
        columns: [
          { label: 'When', render: (b) => String(b.created_at).slice(0, 16) },
          { label: 'From → To', render: (b) => `${b.from_name} → ${b.to_name}` },
          { label: 'Students', key: 'items', right: true },
          { label: 'By', key: 'user_name' },
          { label: 'Status', render: (b) => badge(b.undone ? 'Undone' : 'Applied', b.undone ? '' : 'good') },
          { label: '', render: (b) => h('div', { class: 'row end' },
            h('button', { class: 'btn small', onclick: async () => {
              const items = await api('promotion.items', { batch_id: b.id });
              modal({ title: `Batch #${b.id}`, size: 'wide', body: dataTable({ columns: [{ label: 'Code', key: 'student_code' }, { label: 'Student', key: 'student_name' }, { label: 'Action', key: 'action' }], rows: items }) });
            } }, 'View'),
            !b.undone ? h('button', { class: 'btn small danger', onclick: async () => {
              if (!(await confirmBox('Undo this promotion? Possible only while no fees exist in the new session for these students.', { danger: true, okText: 'Undo' }))) return;
              await safe(async () => { const r = await api('promotion.undo', { batch_id: b.id }); toast(`${r.reverted} students restored`, 'ok'); renderPage(); });
            } }, 'Undo') : null) }
        ], rows: batches, empty: 'No promotions done yet.'
      }));
      return;
    }

    const others = state.sessions.filter((s) => s.id !== state.sessionId && s.status !== 'Closed');
    if (!others.length) { body.append(h('div', { class: 'card empty' }, 'Create the next session first (Sessions → New session → copy classes & fees). Then come back here to move students into it.')); return; }
    if (!others.find((s) => String(s.id) === String(self.toId))) self.toId = others[0].id;
    const classes = await api('classes.list', { session_id: state.sessionId });
    const toSel = h('select', {}, others.map((s) => h('option', { value: s.id }, s.name)));
    toSel.value = self.toId;
    const clsSel = h('select', {}, h('option', { value: '' }, 'All classes'), classes.map((c) => h('option', { value: c.id }, c.name)));
    clsSel.value = self.classId;
    const holder = h('div', {});
    const loadBtn = () => { self.toId = toSel.value; self.classId = clsSel.value; renderPage(); };
    toSel.addEventListener('change', loadBtn); clsSel.addEventListener('change', loadBtn);
    body.append(pageHeader(h('div', { class: 'row' }, 'From', h('b', {}, currentSession().name), '→ To', toSel), clsSel), holder);

    const prev = await api('promotion.preview', { from_session_id: state.sessionId, to_session_id: Number(self.toId), class_id: self.classId || null });
    if (!prev.students.length) { holder.append(h('div', { class: 'card empty' }, 'No active students to move for this selection.')); return; }
    const toClasses = prev.toClasses;
    const rows = prev.students.map((s) => {
      const act = h('select', { disabled: s.already }, ['Promote', 'Demote', 'Detain', 'Withdraw', 'Graduate', 'Skip'].map((a) => h('option', { value: a }, a === 'Detain' ? 'Detain (same class)' : a)));
      act.value = s.already ? 'Skip' : s.action;
      const cls = h('select', {}, h('option', { value: '' }, '— choose —'), toClasses.map((c) => h('option', { value: c.id }, c.name)));
      const sec = h('select', {});
      const fillSec = () => {
        const c = toClasses.find((x) => x.id === Number(cls.value));
        sec.replaceChildren(h('option', { value: '' }, 'No section'), ...(c ? c.sections : []).map((x) => h('option', { value: x.id }, x.name)));
      };
      const setDefault = () => {
        const a = act.value;
        const id = a === 'Promote' ? s.to_class_id : a === 'Demote' ? s.prev_class_id : a === 'Detain' ? s.same_class_id : '';
        cls.value = id || ''; fillSec();
        const target = toClasses.find((x) => x.id === Number(cls.value));
        sec.value = target && target.id === s.to_class_id && s.to_section_id ? s.to_section_id : (target && target.sections.find((x) => x.name === s.section_name) || {}).id || '';
        const needs = ['Promote', 'Demote', 'Detain'].includes(a);
        cls.disabled = sec.disabled = !needs;
      };
      act.addEventListener('change', setDefault); cls.addEventListener('change', fillSec);
      setDefault();
      return { s, act, cls, sec };
    });
    const bulk = h('select', {}, h('option', { value: '' }, 'Set all to…'), ['Promote', 'Demote', 'Detain', 'Withdraw', 'Graduate', 'Skip'].map((a) => h('option', { value: a }, a)));
    bulk.addEventListener('change', () => { if (!bulk.value) return; rows.forEach((r) => { if (!r.s.already) { r.act.value = bulk.value; r.act.dispatchEvent(new Event('change')); } }); bulk.value = ''; });
    const apply = async () => {
      const items = rows.filter((r) => r.act.value !== 'Skip').map((r) => ({ student_id: r.s.student_id, action: r.act.value, to_class_id: r.cls.value, to_section_id: r.sec.value }));
      if (!items.length) return toast('Nothing selected', 'err');
      const missing = items.find((i) => ['Promote', 'Demote', 'Detain'].includes(i.action) && !i.to_class_id);
      if (missing) return toast('Choose a target class for every promoted / demoted / detained student', 'err');
      const dues = rows.filter((r) => r.act.value !== 'Skip' && r.s.due > 0).length;
      const target = others.find((o) => String(o.id) === String(self.toId));
      if (!(await confirmBox(`Move ${items.length} student(s) from ${currentSession().name} to ${target.name}? ${dues ? `${dues} of them have unpaid dues; the dues will travel with them. ` : ''}You can undo this until fees are generated in the new session.`, { okText: 'Apply' }))) return;
      await safe(async () => {
        const r = await api('promotion.apply', { from_session_id: state.sessionId, to_session_id: Number(self.toId), items });
        toast(Object.entries(r.counts).map(([k, v]) => `${v} ${k.toLowerCase()}d`).join(', ') || 'Done', 'ok');
        renderPage();
      });
    };
    holder.append(
      h('div', { class: 'row', style: 'margin-bottom:10px' }, bulk, h('div', { class: 'spacer' }), h('button', { class: 'btn primary', onclick: apply }, 'Apply promotion')),
      h('div', { class: 'tablewrap' }, h('div', { class: 'scroll' }, h('table', { class: 'grid-table' },
        h('thead', {}, h('tr', {}, ['Roll', 'Student', 'Now in', 'Dues', 'Action', 'New class', 'Section'].map((t) => h('th', {}, t)))),
        h('tbody', {}, rows.map((r) => h('tr', {},
          h('td', {}, r.s.roll_no || ''), h('td', {}, h('b', {}, r.s.name), h('div', { class: 'muted' }, r.s.student_code)),
          h('td', {}, `${r.s.class_name}${r.s.section_name ? `-${r.s.section_name}` : ''}`),
          h('td', { class: r.s.due ? 'bad' : 'muted' }, r.s.due ? money(r.s.due) : '—'),
          h('td', {}, r.act, r.s.already ? h('div', { class: 'hint' }, 'Already in new session') : null), h('td', {}, r.cls), h('td', {}, r.sec))))))));
  }
};
