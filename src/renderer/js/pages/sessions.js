pages.sessions = {
  title: 'Sessions',
  async render(root) {
    const reload = async () => { await reloadSessions(); renderPage(); };
    const list = await api('sessions.list');

    const edit = (s) => {
      const copyOpts = [{ value: '', label: 'Start empty' }, ...list.filter((x) => !s || x.id !== s.id).map((x) => ({ value: x.id, label: `Copy classes & fees from ${x.name}` }))];
      formModal({
        title: s ? `Edit session ${s.name}` : 'New session',
        fields: [
          { name: 'name', label: 'Session name', value: s ? s.name : '', required: true, placeholder: 'e.g. 2026-27' },
          { name: 'start_date', label: 'Start date (first month)', type: 'date', value: s ? s.start_date : '', required: true },
          { name: 'end_date', label: 'End date (last month)', type: 'date', value: s ? s.end_date : '', required: true },
          s ? null : { name: 'copy_from_id', label: 'Setup', type: 'select', options: copyOpts, value: list[0] ? list[0].id : '', hint: 'Copies classes, sections and fee structure. Students are moved later with Promotion.' }
        ].filter(Boolean),
        onSubmit: async (v) => {
          if (s) await api('sessions.update', { id: s.id, ...v });
          else {
            const r = await api('sessions.create', { ...v, copy_from_id: v.copy_from_id ? Number(v.copy_from_id) : null });
            state.sessionId = r.id; localStorage.setItem('sessionId', r.id);
          }
          toast('Session saved', 'ok');
          await reload();
        }
      });
    };

    const setStatus = async (s, status) => {
      const msg = status === 'Active'
        ? `Make ${s.name} the active session? The currently active session will be closed (its dues stay collectable).`
        : status === 'Closed' ? `Close ${s.name}? No new fees or challans can be generated for it. Dues stay collectable.` : `Re-open ${s.name}?`;
      if (!(await confirmBox(msg))) return;
      await safe(async () => { await api('sessions.setStatus', { id: s.id, status }); await reload(); });
    };

    const months = async (s) => {
      const ms = await getMonths(s.id);
      modal({ title: `${s.name} — months`, size: 'narrow', body: dataTable({
        columns: [{ label: '#', key: 'month_no' }, { label: 'Month', key: 'label' }], rows: ms }) });
    };

    root.append(
      pageHeader(h('div', { class: 'muted' }, 'A session is an academic year. Fees, classes and enrollments belong to a session.'), h('div', { class: 'spacer' }),
        h('button', { class: 'btn primary', onclick: () => edit(null) }, '+ New session')),
      dataTable({
        columns: [
          { label: 'Session', render: (s) => h('b', {}, s.name) },
          { label: 'Dates', render: (s) => `${fmtDate(s.start_date)} → ${fmtDate(s.end_date)}` },
          { label: 'Status', render: (s) => badge(s.status, s.status === 'Active' ? 'good' : s.status === 'Closed' ? 'warn' : '') },
          { label: 'Classes', key: 'classes', right: true },
          { label: 'Students', key: 'students', right: true },
          { label: '', render: (s) => h('div', { class: 'row end' },
            h('button', { class: 'btn small', onclick: () => months(s) }, 'Months'),
            h('button', { class: 'btn small', onclick: () => edit(s) }, 'Edit'),
            s.status !== 'Active' ? h('button', { class: 'btn small primary', onclick: () => setStatus(s, 'Active') }, 'Make active') : null,
            s.status === 'Active' ? h('button', { class: 'btn small', onclick: () => setStatus(s, 'Closed') }, 'Close') : null,
            h('button', { class: 'btn small danger', onclick: async () => {
              if (!(await confirmBox(`Delete session ${s.name}? This works only if it has no students or fees.`, { danger: true, okText: 'Delete' }))) return;
              await safe(async () => { await api('sessions.remove', { id: s.id }); toast('Session deleted', 'ok'); await reload(); });
            } }, 'Delete')) }
        ],
        rows: list, empty: 'No session yet. Create your first session (for example 2026-27).'
      }));
  }
};
