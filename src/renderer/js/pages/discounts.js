pages.discounts = {
  title: 'Discounts',
  async render(root) {
    if (!state.sessionId) return noSession(root);
    const sid = state.sessionId;
    const [list, classes, heads, months, reasons] = await Promise.all([
      api('discounts.list', { session_id: sid }), api('classes.list', { session_id: sid }), api('heads.list'),
      getMonths(sid), api('discounts.reasons')]);
    const reload = () => renderPage();
    const applyText = (a, head) => `${head}. ${a.updated} fee line(s) updated${a.challans_reissued ? `, ${a.challans_reissued} challan(s) reissued` : ''}${a.locked ? `, ${a.locked} already-paid fee(s) left unchanged` : ''}.`;

    const form = async (d) => {
      const students = await api('students.list', { session_id: sid });
      const guardians = await api('guardians.list', {});
      const monthOpts = [{ value: '', label: '—' }, ...months.map((m) => ({ value: m.month_no, label: m.label }))];
      const fm = formModal({
        title: d ? 'Edit discount' : 'New discount', size: 'wide', submit: 'Save discount',
        fields: [
          { name: 'scope', label: 'Applies to', type: 'select', value: d ? d.scope : 'student',
            options: [{ value: 'student', label: 'One student' }, { value: 'guardian', label: 'All children of a guardian (per child)' }, { value: 'class', label: 'A whole class' }],
            onChange: () => toggle() },
          { name: 'head_id', label: 'Fee head', type: 'select', value: d ? d.head_id || '' : '', placeholder: 'All fee heads', options: opts(heads.filter((x) => x.active)) },
          { name: 'student_id', label: 'Student', type: 'picker', options: opts(students, (s) => `${s.name} · ${s.student_code} · ${s.class_name || ''}`), value: d ? d.student_id : '' },
          { name: 'guardian_id', label: 'Guardian', type: 'picker', options: opts(guardians, (g) => `${g.name}${g.phone ? ` · ${g.phone}` : ''}`), value: d ? d.guardian_id : '' },
          { name: 'class_id', label: 'Class', type: 'select', options: opts(classes), value: d ? d.class_id : (classes[0] && classes[0].id) },
          { name: 'type', label: 'Type', type: 'select', value: d ? d.type : 'fixed', options: [{ value: 'fixed', label: `Fixed amount (${state.settings.currency})` }, { value: 'percent', label: 'Percent (%)' }] },
          { name: 'value', label: 'Value', type: 'number', min: 1, value: d ? d.value : '', required: true, hint: 'Fixed amounts are taken per child, per month.' },
          { name: 'reason', label: 'Reason', type: 'select', value: d ? d.reason : 'Other', options: reasons.map((r) => ({ value: r, label: r })) },
          { name: 'from_month_no', label: 'From month', type: 'select', options: monthOpts, value: d ? d.from_month_no || '' : '' },
          { name: 'to_month_no', label: 'To month', type: 'select', options: monthOpts, value: d ? d.to_month_no || '' : '', hint: 'Leave both empty for the whole session.' },
          { name: 'note', label: 'Note', value: d ? d.note || '' : '', wide: true }
        ],
        onSubmit: async (v) => {
          const r = await api('discounts.save', { id: d && d.id, session_id: sid, ...v });
          toast(applyText(r.applied, 'Discount saved'), 'ok'); reload();
        }
      });
      const toggle = () => {
        const sc = fm.controls.scope.value;
        for (const [k, el] of [['student_id', 'student'], ['guardian_id', 'guardian'], ['class_id', 'class']]) {
          fm.controls[k].closest('.field').style.display = sc === el ? '' : 'none';
        }
      };
      toggle();
    };

    const recalc = async () => {
      if (!(await confirmBox('Discounts are applied automatically when you save them. Use this only to re-check everything: unpaid fees of this session are re-priced with the current discounts and changed challans are reissued. Paid fees are never changed.', { okText: 'Re-check now' }))) return;
      await safe(async () => {
        const r = await api('fees.recalculate', { session_id: sid });
        toast(applyText(r, 'Done'), 'ok');
        reload();
      });
    };

    root.append(
      pageHeader(h('div', { class: 'muted' }, 'Saving a discount applies it right away to unpaid fees and reissues the affected challans. Order: fixed → percent → automatic sibling. A fee never goes below zero.'),
        h('div', { class: 'spacer' }),
        h('button', { class: 'btn', onclick: recalc }, 'Re-check all fees'),
        h('button', { class: 'btn primary', onclick: () => form(null) }, '+ New discount')),
      dataTable({
        columns: [
          { label: 'Who', render: (d) => (d.scope === 'student' ? `${d.student_name} (${d.student_code})` : d.scope === 'guardian' ? `Family: ${d.guardian_name}` : `Class: ${d.class_name}`) },
          { label: 'Fee head', render: (d) => d.head_name || 'All' },
          { label: 'Discount', render: (d) => h('b', {}, d.type === 'percent' ? `${d.value}%` : money(d.value)) },
          { label: 'Months', render: (d) => (d.from_label || d.to_label ? `${d.from_label || 'start'} → ${d.to_label || 'end'}` : 'Whole session') },
          { label: 'Reason', render: (d) => d.reason + (d.note ? ` — ${d.note}` : '') },
          { label: 'Status', render: (d) => badge(d.status, d.status === 'Active' ? 'good' : '') },
          { label: '', render: (d) => h('div', { class: 'row end' },
            h('button', { class: 'btn small', onclick: () => form(d) }, 'Edit'),
            h('button', { class: 'btn small', onclick: () => safe(async () => { const r = await api('discounts.setStatus', { id: d.id, status: d.status === 'Active' ? 'Ended' : 'Active' }); toast(applyText(r.applied, d.status === 'Active' ? 'Discount ended' : 'Discount active again'), 'ok'); reload(); }) }, d.status === 'Active' ? 'End' : 'Reactivate')) }
        ], rows: list, empty: 'No discounts in this session.'
      }));
  }
};
