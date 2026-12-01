const FeeUi = {
  stackedCell(title, sub, emptyText = '—') {
    if (!title) return `<span class="muted">${Utils.esc(emptyText)}</span>`;
    return `
      <div class="cell-stack">
        <span class="cell-title">${Utils.esc(title)}</span>
        <span class="cell-sub">${Utils.esc(sub || '—')}</span>
      </div>`;
  },
  summaryBar(count, singular, plural, pillsHtml) {
    if (!count) return '';
    return `
      <div class="table-summary-bar">
        <span>Showing <strong>${count}</strong> ${count === 1 ? singular : plural}</span>
        <div class="table-summary-pills">${pillsHtml}</div>
      </div>`;
  },
  async loadClassesForFilter(sessionSelect, classSelect) {
    const sid = sessionSelect.value;
    if (!sid) {
      classSelect.innerHTML = '<option value="">All</option>';
      return;
    }
    const classes = await Utils.api(window.api.classes.list, { session_id: sid });
    classSelect.innerHTML = `<option value="">All</option>${Utils.optionList(classes, 'id', 'class_name')}`;
  },
  async pickDefaultSession(sessions) {
    if (!sessions?.length) return null;
    const active = sessions.find((s) => s.status === 'Active');
    if (active) {
      const cls = await Utils.api(window.api.classes.list, { session_id: active.id });
      if (cls.some((c) => !c.status || c.status === 'Active')) return active;
    }
    for (const s of sessions) {
      const cls = await Utils.api(window.api.classes.list, { session_id: s.id });
      if (cls.some((c) => !c.status || c.status === 'Active')) return s;
    }
    return active || sessions[0];
  }
};

Pages['fee-structures'] = {
  title: 'Fee Structures',
  async render(root) {
    const sessions = await Utils.api(window.api.sessions.list);
    root.innerHTML = `
      <div class="page-header">
        <div><p>Configure class-wise fee components per academic session.</p></div>
        <button class="btn btn-primary" id="btn-add">+ Create Structure</button>
      </div>
      <div class="panel">
        <div class="filter-bar">
          <div class="form-group grow"><label>Search</label>
            <input id="f-q" placeholder="Structure name, class, component" /></div>
          <div class="form-group"><label>Session</label>
            <select id="f-session"><option value="">All</option>${Utils.optionList(sessions, 'id', 'session_name')}</select></div>
          <div class="form-group"><label>Class</label>
            <select id="f-class"><option value="">All</option></select></div>
          <div class="form-group"><label>Status</label>
            <select id="f-status"><option value="">All</option><option>Active</option><option>Inactive</option></select></div>
          <button class="btn btn-primary" id="btn-filter">Filter</button>
          <button class="btn btn-secondary" id="btn-reset">Reset</button>
          <button class="btn btn-secondary" id="btn-export">Export</button>
        </div>
      </div>
      <div id="list"></div>
    `;

    let lastRows = [];
    const sessionEl = document.getElementById('f-session');
    const classEl = document.getElementById('f-class');
    sessionEl.onchange = () => FeeUi.loadClassesForFilter(sessionEl, classEl);

    const load = async () => {
      lastRows = await Utils.api(window.api.feeStructures.list, {
        q: document.getElementById('f-q').value.trim() || undefined,
        session_id: sessionEl.value || undefined,
        class_id: classEl.value || undefined,
        status: document.getElementById('f-status').value || undefined
      });
      const activeCount = lastRows.filter((r) => r.status === 'Active').length;
      const inactiveCount = lastRows.length - activeCount;
      const summaryHtml = FeeUi.summaryBar(
        lastRows.length,
        'fee structure',
        'fee structures',
        `<span class="badge badge-active">Active: ${activeCount}</span>
         <span class="badge badge-inactive">Inactive: ${inactiveCount}</span>`
      );
      const tableHtml = Utils.table(
        [
          {
            key: 'name',
            label: 'Structure',
            render: (r) => FeeUi.stackedCell(r.name, `Effective: ${r.effective_date}`)
          },
          {
            key: 'class_name',
            label: 'Class / Session',
            render: (r) => FeeUi.stackedCell(
              r.class_code ? `${r.class_name} (${r.class_code})` : r.class_name,
              r.session_name
            )
          },
          {
            key: 'monthly_amount',
            label: 'Monthly Fee',
            num: true,
            render: (r) => `<strong>${Utils.money(r.monthly_amount)}</strong>`
          },
          {
            key: 'total_amount',
            label: 'Components / Total',
            render: (r) => FeeUi.stackedCell(
              `${r.component_count || 0} active · ${Utils.money(r.total_amount)}`,
              `Assignments: ${r.assignment_count || 0}`
            )
          },
          { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
        ],
        lastRows,
        (r) => `<div class="table-actions">
          <button class="btn btn-secondary btn-sm" data-view="${r.id}">Manage</button>
          <button class="btn btn-ghost btn-sm" data-edit="${r.id}">Edit</button>
        </div>`
      );
      document.getElementById('list').innerHTML = `${summaryHtml}<div class="students-table-wrap">${tableHtml}</div>`;
      root.querySelectorAll('[data-view]').forEach((b) => {
        b.onclick = () => manageStructure(Number(b.dataset.view));
      });
      root.querySelectorAll('[data-edit]').forEach((b) => {
        b.onclick = () => {
          const row = lastRows.find((x) => x.id === Number(b.dataset.edit));
          if (row) openEditStructure(row);
        };
      });
    };

    const openEditStructure = (row) => {
      const modal = Components.openModal({
        title: `Edit Fee Structure — ${row.name}`,
        body: `
          <div class="form-group"><label>Structure Name <span class="req">*</span></label>
            <input id="es-name" value="${Utils.esc(row.name)}" /></div>
          <div class="form-row">
            <div class="form-group"><label>Effective Date <span class="req">*</span></label>
              <input id="es-date" type="date" value="${Utils.esc(row.effective_date)}" /></div>
            <div class="form-group"><label>Status</label>
              <select id="es-status">
                <option ${row.status !== 'Inactive' ? 'selected' : ''}>Active</option>
                <option ${row.status === 'Inactive' ? 'selected' : ''}>Inactive</option>
              </select></div>
          </div>
        `,
        footer: `<button class="btn btn-secondary" id="es-cancel">Cancel</button>
                 <button class="btn btn-primary" id="es-save">Save Changes</button>`
      });
      modal.el.querySelector('#es-cancel').onclick = modal.close;
      modal.el.querySelector('#es-save').onclick = async () => {
        try {
          await Utils.api(window.api.feeStructures.update, {
            id: row.id,
            name: modal.el.querySelector('#es-name').value.trim(),
            effective_date: modal.el.querySelector('#es-date').value,
            status: modal.el.querySelector('#es-status').value
          });
          Utils.toast('Fee structure updated');
          modal.close();
          await load();
        } catch (e) { Utils.toast(e.message, 'error'); }
      };
    };

    const manageStructure = async (id) => {
      let st = await Utils.api(window.api.feeStructures.get, id);
      const modal = Components.openModal({
        title: `Fee Structure — ${st.name}`,
        wide: true,
        body: `
          <div class="preview-hero">
            <div class="preview-hero-main">
              <h4>${Utils.esc(st.name)}</h4>
              <p>${Utils.esc(st.class_name)} · ${Utils.esc(st.session_name)} · Effective: ${Utils.esc(st.effective_date)}</p>
            </div>
            <div class="preview-hero-meta">${Utils.statusBadge(st.status)}</div>
          </div>
          <div id="fs-stats"></div>
          <div class="students-table-wrap" id="comp-list"></div>
          <hr style="border-color:var(--border);margin:16px 0" />
          <div class="section-title">Add Component</div>
          <div class="form-row cols-4">
            <div class="form-group"><label>Name</label><input id="c-name" placeholder="Tuition Fee" /></div>
            <div class="form-group"><label>Amount</label><input id="c-amt" type="number" min="0" step="0.01" /></div>
            <div class="form-group"><label>Frequency</label>
              <select id="c-freq">
                <option>Monthly</option><option>Quarterly</option><option>Half-Yearly</option><option>Yearly</option><option>One-Time</option>
              </select></div>
            <div class="form-group"><label>Effective</label><input id="c-date" type="date" value="${Utils.today()}" /></div>
          </div>
        `,
        footer: `
          <button class="btn btn-secondary" id="f-close">Close</button>
          <button class="btn btn-primary" id="c-add">Add Component</button>
        `
      });

      const refreshStructure = async () => {
        st = await Utils.api(window.api.feeStructures.get, id);
        renderComps();
      };

      const openEditComponent = (comp) => {
        const em = Components.openModal({
          title: `Edit Component — ${comp.component_name}`,
          body: `
            <div class="form-row">
              <div class="form-group"><label>Name <span class="req">*</span></label>
                <input id="ec-name" value="${Utils.esc(comp.component_name)}" /></div>
              <div class="form-group"><label>Amount <span class="req">*</span></label>
                <input id="ec-amt" type="number" min="0" step="0.01" value="${Utils.esc(comp.amount)}" /></div>
            </div>
            <div class="form-row cols-3">
              <div class="form-group"><label>Frequency</label>
                <select id="ec-freq">
                  ${['Monthly', 'Quarterly', 'Half-Yearly', 'Yearly', 'One-Time'].map((f) =>
                    `<option ${comp.frequency === f ? 'selected' : ''}>${f}</option>`).join('')}
                </select></div>
              <div class="form-group"><label>Effective Date</label>
                <input id="ec-date" type="date" value="${Utils.esc(comp.effective_date)}" /></div>
              <div class="form-group"><label>Status</label>
                <select id="ec-status">
                  <option ${comp.status !== 'Inactive' ? 'selected' : ''}>Active</option>
                  <option ${comp.status === 'Inactive' ? 'selected' : ''}>Inactive</option>
                </select></div>
            </div>
          `,
          footer: `<button class="btn btn-secondary" id="ec-cancel">Cancel</button>
                   <button class="btn btn-primary" id="ec-save">Save Component</button>`
        });
        em.el.querySelector('#ec-cancel').onclick = () => { em.close(); manageStructure(id); };
        em.el.querySelector('#ec-save').onclick = async () => {
          try {
            await Utils.api(window.api.feeStructures.updateComponent, {
              id: comp.id,
              component_name: em.el.querySelector('#ec-name').value.trim(),
              amount: Number(em.el.querySelector('#ec-amt').value),
              frequency: em.el.querySelector('#ec-freq').value,
              effective_date: em.el.querySelector('#ec-date').value,
              status: em.el.querySelector('#ec-status').value
            });
            Utils.toast('Component updated');
            em.close();
            await manageStructure(id);
            await load();
          } catch (e) { Utils.toast(e.message, 'error'); }
        };
      };

      const renderComps = () => {
        const activeItems = (st.components || []).filter((c) => c.status === 'Active').length;
        modal.el.querySelector('#fs-stats').innerHTML = `
          <div class="stat-grid">
            <div class="stat-card"><div class="label">Monthly Fee</div><div class="value">${Utils.money(st.monthly_total)}</div></div>
            <div class="stat-card info"><div class="label">Total (All Freq.)</div><div class="value">${Utils.money(st.total_amount)}</div></div>
            <div class="stat-card success"><div class="label">Active Items</div><div class="value">${activeItems}</div></div>
            <div class="stat-card"><div class="label">Total Items</div><div class="value">${(st.components || []).length}</div></div>
          </div>
        `;
        modal.el.querySelector('#comp-list').innerHTML = Utils.table(
          [
            { key: 'component_name', label: 'Component' },
            { key: 'frequency', label: 'Frequency', render: (r) => `<span class="badge badge-info">${Utils.esc(r.frequency)}</span>` },
            { key: 'amount', label: 'Amount', num: true, render: (r) => Utils.money(r.amount) },
            { key: 'effective_date', label: 'Effective' },
            { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
          ],
          st.components,
          (r) => `<div class="table-actions">
            <button class="btn btn-ghost btn-sm" data-cedit="${r.id}">Edit</button>
            <button class="btn btn-danger btn-sm" data-del="${r.id}">Remove</button>
          </div>`
        );
        modal.el.querySelectorAll('[data-cedit]').forEach((b) => {
          b.onclick = () => {
            const comp = st.components.find((x) => x.id === Number(b.dataset.cedit));
            if (comp) openEditComponent(comp);
          };
        });
        modal.el.querySelectorAll('[data-del]').forEach((b) => {
          b.onclick = async () => {
            if (!Utils.confirmDialog('Remove this component?')) return;
            await Utils.api(window.api.feeStructures.deleteComponent, Number(b.dataset.del));
            await refreshStructure();
            Utils.toast('Component removed');
          };
        });
      };
      renderComps();

      modal.el.querySelector('#f-close').onclick = () => { modal.close(); load(); };
      modal.el.querySelector('#c-add').onclick = async () => {
        try {
          await Utils.api(window.api.feeStructures.addComponent, {
            fee_structure_id: id,
            component_name: modal.el.querySelector('#c-name').value.trim(),
            amount: Number(modal.el.querySelector('#c-amt').value),
            frequency: modal.el.querySelector('#c-freq').value,
            effective_date: modal.el.querySelector('#c-date').value
          });
          await refreshStructure();
          modal.el.querySelector('#c-name').value = '';
          modal.el.querySelector('#c-amt').value = '';
          Utils.toast('Component added');
        } catch (e) { Utils.toast(e.message, 'error'); }
      };
    };

    const openCreate = async () => {
      const modal = Components.openModal({
        title: 'Create Fee Structure',
        body: `
          <div class="form-group"><label>Name <span class="req">*</span></label>
            <input id="f-name" placeholder="Grade 1 Monthly Fees" /></div>
          <div class="form-row">
            <div class="form-group"><label>Session <span class="req">*</span></label>
              <select id="f-sid">${Utils.optionList(sessions, 'id', 'session_name')}</select></div>
            <div class="form-group"><label>Class <span class="req">*</span></label>
              <select id="f-cid"></select></div>
          </div>
          <div class="form-group"><label>Effective Date <span class="req">*</span></label>
            <input id="f-date" type="date" value="${Utils.today()}" /></div>
        `,
        footer: `<button class="btn btn-secondary" id="f-cancel">Cancel</button>
                 <button class="btn btn-primary" id="f-save">Create</button>`
      });
      const sid = modal.el.querySelector('#f-sid');
      const cid = modal.el.querySelector('#f-cid');
      const loadCls = async () => {
        const cls = await Utils.api(window.api.classes.list, { session_id: sid.value });
        cid.innerHTML = Utils.optionList(cls, 'id', 'class_name');
      };
      sid.onchange = loadCls;
      await loadCls();
      modal.el.querySelector('#f-cancel').onclick = modal.close;
      modal.el.querySelector('#f-save').onclick = async () => {
        try {
          const res = await Utils.api(window.api.feeStructures.create, {
            name: modal.el.querySelector('#f-name').value.trim(),
            session_id: Number(sid.value),
            class_id: Number(cid.value),
            effective_date: modal.el.querySelector('#f-date').value,
            components: []
          });
          Utils.toast('Structure created');
          modal.close();
          await load();
          manageStructure(res.id);
        } catch (e) { Utils.toast(e.message, 'error'); }
      };
    };

    root.querySelector('#btn-add').onclick = openCreate;
    root.querySelector('#btn-filter').onclick = load;
    document.getElementById('f-q').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') load();
    });
    root.querySelector('#btn-reset').onclick = () => {
      document.getElementById('f-q').value = '';
      sessionEl.value = '';
      classEl.innerHTML = '<option value="">All</option>';
      document.getElementById('f-status').value = '';
      load();
    };
    root.querySelector('#btn-export').onclick = () => Utils.exportCsv('fee-structures.csv', lastRows, [
      'name', 'session_name', 'class_name', 'class_code',
      'monthly_amount', 'total_amount', 'component_count', 'assignment_count', 'effective_date', 'status'
    ]);
    await load();
  }
};

Pages.discounts = {
  title: 'Student Discounts',
  async render(root) {
    const sessions = await Utils.api(window.api.sessions.list);
    const students = await Utils.api(window.api.students.list, { status: 'Active' });
    root.innerHTML = `
      <div class="page-header">
        <div><p>Individual concessions (fixed or percentage) applied automatically to student fee assignments.</p></div>
        <button class="btn btn-primary" id="btn-add">+ Add Discount</button>
      </div>
      <div class="panel">
        <div class="filter-bar">
          <div class="form-group grow"><label>Search</label>
            <input id="f-q" placeholder="Student ID, name, father, guardian, reason" /></div>
          <div class="form-group"><label>Session</label>
            <select id="f-session"><option value="">All</option>${Utils.optionList(sessions, 'id', 'session_name')}</select></div>
          <div class="form-group"><label>Class</label>
            <select id="f-class"><option value="">All</option></select></div>
          <div class="form-group"><label>Status</label>
            <select id="f-status"><option value="">All</option><option>Active</option><option>Inactive</option></select></div>
          <button class="btn btn-primary" id="btn-filter">Filter</button>
          <button class="btn btn-secondary" id="btn-reset">Reset</button>
          <button class="btn btn-secondary" id="btn-export">Export</button>
        </div>
      </div>
      <div id="list"></div>
    `;

    let lastRows = [];
    const sessionEl = document.getElementById('f-session');
    const classEl = document.getElementById('f-class');
    sessionEl.onchange = () => FeeUi.loadClassesForFilter(sessionEl, classEl);

    const openDiscountForm = (row = null) => {
      const isEdit = Boolean(row);
      const modal = Components.openModal({
        title: isEdit ? `Edit Discount — ${row.student_code}` : 'Add Student Discount',
        body: `
          ${isEdit ? `
            <div class="preview-hero">
              <div class="preview-hero-main">
                <span class="code-pill">${Utils.esc(row.student_code)}</span>
                <h4>${Utils.esc(row.student_name)}</h4>
                <p>Session: ${Utils.esc(row.session_name)}${row.class_name ? ` · Class: ${Utils.esc(row.class_name)}` : ''}</p>
              </div>
              <div class="preview-hero-meta">${Utils.statusBadge(row.status)}</div>
            </div>
          ` : `
            <div class="form-group"><label>Student <span class="req">*</span></label>
              <select id="f-stu">${Utils.optionList(students, 'id', (s) => `${s.student_code} — ${s.student_name}`)}</select></div>
            <div class="form-group"><label>Session <span class="req">*</span></label>
              <select id="f-sid">${Utils.optionList(sessions, 'id', 'session_name')}</select></div>
          `}
          <div class="form-row">
            <div class="form-group"><label>Type <span class="req">*</span></label>
              <select id="f-type">
                <option value="Fixed" ${row?.discount_type === 'Fixed' ? 'selected' : ''}>Fixed Amount</option>
                <option value="Percentage" ${row?.discount_type === 'Percentage' ? 'selected' : ''}>Percentage</option>
              </select></div>
            <div class="form-group"><label>Value <span class="req">*</span></label>
              <input id="f-val" type="number" min="0" step="0.01" value="${row ? Utils.esc(row.discount_value) : ''}" /></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label>Effective Date <span class="req">*</span></label>
              <input id="f-date" type="date" value="${Utils.esc(row?.effective_date || Utils.today())}" /></div>
            ${isEdit ? `
              <div class="form-group"><label>Status</label>
                <select id="f-st">
                  <option ${row.status !== 'Inactive' ? 'selected' : ''}>Active</option>
                  <option ${row.status === 'Inactive' ? 'selected' : ''}>Inactive</option>
                </select></div>
            ` : `
              <div class="form-group"><label>Reason</label>
                <input id="f-reason" placeholder="Sibling, Merit, Staff child..." /></div>
            `}
          </div>
          ${isEdit ? `
            <div class="form-group"><label>Reason</label>
              <input id="f-reason" value="${Utils.esc(row.reason || '')}" /></div>
          ` : ''}
        `,
        footer: `<button class="btn btn-secondary" id="f-cancel">Cancel</button>
                 <button class="btn btn-primary" id="f-save">${isEdit ? 'Save Changes' : 'Save'}</button>`
      });
      modal.el.querySelector('#f-cancel').onclick = modal.close;
      modal.el.querySelector('#f-save').onclick = async () => {
        try {
          if (isEdit) {
            await Utils.api(window.api.discounts.update, {
              id: row.id,
              discount_type: modal.el.querySelector('#f-type').value,
              discount_value: Number(modal.el.querySelector('#f-val').value),
              effective_date: modal.el.querySelector('#f-date').value,
              status: modal.el.querySelector('#f-st').value,
              reason: modal.el.querySelector('#f-reason').value.trim() || null
            });
            Utils.toast('Discount updated');
          } else {
            await Utils.api(window.api.discounts.create, {
              student_id: Number(modal.el.querySelector('#f-stu').value),
              session_id: Number(modal.el.querySelector('#f-sid').value),
              discount_type: modal.el.querySelector('#f-type').value,
              discount_value: Number(modal.el.querySelector('#f-val').value),
              effective_date: modal.el.querySelector('#f-date').value,
              reason: modal.el.querySelector('#f-reason').value.trim() || null
            });
            Utils.toast('Discount saved');
          }
          modal.close();
          await load();
        } catch (e) { Utils.toast(e.message, 'error'); }
      };
    };

    const load = async () => {
      lastRows = await Utils.api(window.api.discounts.list, {
        q: document.getElementById('f-q').value.trim() || undefined,
        session_id: sessionEl.value || undefined,
        class_id: classEl.value || undefined,
        status: document.getElementById('f-status').value || undefined
      });
      const activeCount = lastRows.filter((r) => r.status === 'Active').length;
      const inactiveCount = lastRows.length - activeCount;
      const summaryHtml = FeeUi.summaryBar(
        lastRows.length,
        'discount',
        'discounts',
        `<span class="badge badge-active">Active: ${activeCount}</span>
         <span class="badge badge-inactive">Inactive: ${inactiveCount}</span>`
      );
      const tableHtml = Utils.table(
        [
          { key: 'student_code', label: 'Student ID', render: (r) => `<span class="code-pill">${Utils.esc(r.student_code)}</span>` },
          {
            key: 'student_name',
            label: 'Student',
            render: (r) => FeeUi.stackedCell(r.student_name, `Father: ${r.father_name || '—'}`)
          },
          {
            key: 'class_name',
            label: 'Class / Session',
            render: (r) => FeeUi.stackedCell(
              r.class_name || 'Not enrolled',
              r.session_name
            )
          },
          {
            key: 'discount_value',
            label: 'Discount',
            render: (r) => FeeUi.stackedCell(
              r.discount_type === 'Percentage' ? `${r.discount_value}%` : Utils.money(r.discount_value),
              r.discount_type === 'Percentage' ? 'Percentage' : 'Fixed Amount'
            )
          },
          {
            key: 'reason',
            label: 'Reason / Effective',
            render: (r) => FeeUi.stackedCell(
              r.reason || 'No reason noted',
              `Effective: ${r.effective_date}`
            )
          },
          {
            key: 'status',
            label: 'Status',
            render: (r) => `
              <div class="cell-stack">
                <span>${Utils.statusBadge(r.status)}</span>
                ${r.student_status === 'Inactive' ? '<span class="cell-sub">Student inactive</span>' : ''}
              </div>`
          }
        ],
        lastRows,
        (r) => `<div class="table-actions">
          <button class="btn btn-secondary btn-sm" data-edit="${r.id}">Edit</button>
          ${r.status === 'Active' ? `<button class="btn btn-danger btn-sm" data-off="${r.id}">Deactivate</button>` : ''}
        </div>`
      );
      document.getElementById('list').innerHTML = `${summaryHtml}<div class="students-table-wrap">${tableHtml}</div>`;
      root.querySelectorAll('[data-edit]').forEach((b) => {
        b.onclick = () => {
          const row = lastRows.find((x) => x.id === Number(b.dataset.edit));
          if (row) openDiscountForm(row);
        };
      });
      root.querySelectorAll('[data-off]').forEach((b) => {
        b.onclick = async () => {
          if (!Utils.confirmDialog('Deactivate this discount?')) return;
          await Utils.api(window.api.discounts.deactivate, Number(b.dataset.off));
          Utils.toast('Discount deactivated');
          await load();
        };
      });
    };

    root.querySelector('#btn-add').onclick = () => openDiscountForm(null);
    root.querySelector('#btn-filter').onclick = load;
    document.getElementById('f-q').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') load();
    });
    root.querySelector('#btn-reset').onclick = () => {
      document.getElementById('f-q').value = '';
      sessionEl.value = '';
      classEl.innerHTML = '<option value="">All</option>';
      document.getElementById('f-status').value = '';
      load();
    };
    root.querySelector('#btn-export').onclick = () => Utils.exportCsv('discounts.csv', lastRows, [
      'student_code', 'student_name', 'father_name', 'guardian_name', 'session_name',
      'class_name', 'discount_type', 'discount_value', 'reason', 'effective_date', 'status'
    ]);
    await load();
  }
};

const AssignmentUi = {
  studentId(row) {
    return Number(row.student_id ?? row.id);
  },

  discountText(row) {
    const amt = Number(row.discount_amount || 0);
    if (amt <= 0) return '—';
    const meta = [row.discount_type, row.discount_reason].filter(Boolean).join(' • ');
    return FeeUi.stackedCell(`-${Utils.money(amt)}`, meta || 'Applied discount');
  },

  componentSummaryHtml(monthly = [], nonMonthly = []) {
    const monthlyPills = monthly.length
      ? monthly.map((c) => {
        const label = c.component_name || c.name || 'Component';
        return `<span class="badge badge-neutral" style="margin:2px 4px 2px 0">${Utils.esc(label)}: ${Utils.money(c.amount || 0)}</span>`;
      }).join('')
      : '<span class="muted">No monthly components</span>';
    const excludedText = nonMonthly.length
      ? `<div class="alert alert-warning" style="margin:10px 0 0">
          <strong>Not included in monthly assignment:</strong>
          ${nonMonthly.map((c) => `${Utils.esc(c.component_name || c.name)} (${Utils.esc(c.frequency || 'Non-Monthly')}: ${Utils.money(c.amount || 0)})`).join(', ')}
        </div>`
      : '';
    return `
      <div class="preview-card" style="margin:0 0 14px">
        <h5>Monthly Grade Fee Breakdown</h5>
        <div style="margin-top:4px">${monthlyPills}</div>
        ${excludedText}
      </div>`;
  },

  openStudentModal({ student, previewData, sessionId, classId, feeStructureId, sessionName, className, onAssigned }) {
    const monthly = previewData.monthly_components || [];
    const nonMonthly = previewData.non_monthly_components || [];
    const structure = previewData.structure || {};
    const discDesc = Number(student.discount_amount || 0) > 0
      ? `${Utils.money(student.discount_amount)} (${student.discount_type}${student.discount_type === 'Percentage' ? ` ${student.discount_value}%` : ''}${student.discount_reason ? ` — ${student.discount_reason}` : ''})`
      : 'None';
    const monthlyText = monthly.length
      ? monthly.map((c) => `${c.component_name}: ${Utils.money(c.amount)}`).join(' · ')
      : 'None';
    const priorText = student.already_assigned
      ? `${Utils.money(student.previous_net_fee || 0)}${student.previous_structure_name ? ` (${student.previous_structure_name})` : ''}${student.previous_effective_date ? ` · ${student.previous_effective_date}` : ''}`
      : 'Not assigned yet';

    const modal = Components.openModal({
      title: `${student.already_assigned ? 'Update' : 'Generate'} Fee Assignment — ${student.student_name}`,
      wide: true,
      body: `
        <div class="preview-hero">
          <div class="preview-hero-main">
            <h3>${Utils.esc(student.student_name)}</h3>
            <div class="preview-hero-meta">${Utils.esc([student.student_code, className, sessionName].filter(Boolean).join(' • '))}</div>
          </div>
          <div>
            <span class="badge ${student.already_assigned ? 'badge-success' : 'badge-danger'}">
              ${student.already_assigned ? `Assigned: ${Utils.money(student.previous_net_fee || 0)}` : 'Not Assigned'}
            </span>
          </div>
        </div>

        <div class="stat-grid" style="margin-top:14px">
          <div class="stat-card"><div class="label">Grade Monthly Fee</div><div class="value">${Utils.money(student.gross_fee || 0)}</div></div>
          <div class="stat-card warning"><div class="label">Active Discount</div><div class="value">${Utils.money(student.discount_amount || 0)}</div></div>
          <div class="stat-card success"><div class="label">Net Monthly Fee</div><div class="value">${Utils.money(student.net_fee || 0)}</div></div>
        </div>

        <div class="preview-grid">
          <div class="preview-card">
            <h5>Student Details</h5>
            <div class="preview-kv">
              <span class="preview-k">Student ID</span><span class="preview-v">${Utils.esc(student.student_code)}</span>
              <span class="preview-k">Student Name</span><span class="preview-v">${Utils.esc(student.student_name)}</span>
              <span class="preview-k">Father Name</span><span class="preview-v">${Utils.esc(student.father_name || '—')}</span>
              <span class="preview-k">Guardian</span><span class="preview-v">${Utils.esc(student.guardian_name || '—')}</span>
              <span class="preview-k">Class / Grade</span><span class="preview-v">${Utils.esc(className || '—')}</span>
              <span class="preview-k">Session</span><span class="preview-v">${Utils.esc(sessionName || '—')}</span>
            </div>
          </div>
          <div class="preview-card">
            <h5>Fee &amp; Assignment Details</h5>
            <div class="preview-kv">
              <span class="preview-k">Structure</span><span class="preview-v"><strong>${Utils.esc(structure.name || '—')}</strong></span>
              <span class="preview-k">Components</span><span class="preview-v">${Utils.esc(monthlyText)}</span>
              ${nonMonthly.length ? `<span class="preview-k">Excluded</span><span class="preview-v">${Utils.esc(nonMonthly.map((c) => `${c.component_name} (${c.frequency})`).join(', '))}</span>` : ''}
              <span class="preview-k">Discount</span><span class="preview-v">${Utils.esc(discDesc)}</span>
              <span class="preview-k">Current Rate</span><span class="preview-v">${Utils.esc(priorText)}</span>
            </div>
          </div>
        </div>

        <div class="form-row" style="margin-top:6px">
          <div class="form-group">
            <label>Effective Date <span class="req">*</span></label>
            <input id="m-asg-date" type="date" value="${Utils.today()}" />
          </div>
          <div class="form-group" style="display:flex;align-items:flex-end">
            <div class="alert alert-info" style="margin:0;width:100%;padding:9px 12px;font-size:0.82rem">
              Saves fee rate for <strong>${Utils.esc(student.student_name)}</strong> only; past vouchers remain unchanged.
            </div>
          </div>
        </div>
      `,
      footer: `
        <button class="btn btn-secondary" id="m-asg-cancel">Cancel</button>
        <button class="btn btn-primary" id="m-asg-save">${student.already_assigned ? 'Update Fee Assignment' : 'Generate Fee Assignment'}</button>
      `
    });

    modal.el.querySelector('#m-asg-cancel').onclick = modal.close;
    modal.el.querySelector('#m-asg-save').onclick = async () => {
      const effDate = modal.el.querySelector('#m-asg-date').value;
      if (!effDate) {
        Utils.toast('Effective date is required', 'error');
        return;
      }
      const saveBtn = modal.el.querySelector('#m-asg-save');
      saveBtn.disabled = true;
      try {
        await Utils.api(window.api.feeAssignments.assign, {
          session_id: Number(sessionId),
          class_id: Number(classId),
          fee_structure_id: Number(feeStructureId),
          effective_date: effDate,
          student_ids: [AssignmentUi.studentId(student)]
        });
        Utils.toast(`Fee assignment saved for ${student.student_name}`);
        modal.close();
        if (onAssigned) await onAssigned();
      } catch (e) {
        Utils.toast(e.message, 'error');
        saveBtn.disabled = false;
      }
    };
  }
};

Pages['fee-assignment'] = {
  title: 'Fee Assignment',
  async render(root) {
    const sessions = await Utils.api(window.api.sessions.list);
    const pendingTarget = FeeUi.pendingTarget || null;
    FeeUi.pendingTarget = null;
    const defaultSession = (pendingTarget?.session_id && sessions.find((s) => Number(s.id) === Number(pendingTarget.session_id)))
      || await FeeUi.pickDefaultSession(sessions);

    root.innerHTML = `
      <div class="page-header">
        <div><p>Select a session and grade to view class fees and generate student fee assignments one by one.</p></div>
      </div>
      <div class="panel assign-panel">
        <div class="filter-bar">
          <div class="form-group"><label>Session</label>
            <select id="f-sid">${Utils.optionList(sessions, 'id', 'session_name', defaultSession?.id)}</select></div>
          <div class="form-group"><label>Class / Grade</label>
            <select id="f-cid"></select></div>
          <div class="form-group grow"><label>Fee Structure</label>
            <select id="f-fs"></select></div>
          <div class="form-group grow"><label>Search Student</label>
            <input id="f-q" placeholder="ID, student, father, guardian" /></div>
          <div class="form-group"><label>Status</label>
            <select id="f-status">
              <option value="">All Students</option>
              <option value="unassigned">Not Assigned</option>
              <option value="assigned">Assigned</option>
            </select></div>
        </div>
      </div>
      <div id="asg-content"></div>
    `;

    const sid = document.getElementById('f-sid');
    const cid = document.getElementById('f-cid');
    const fs = document.getElementById('f-fs');
    const qInput = document.getElementById('f-q');
    const statusSel = document.getElementById('f-status');
    const contentEl = document.getElementById('asg-content');

    let currentPreview = null;
    let fallbackStudents = null;

    const filterStudents = (list) => {
      const q = qInput.value.trim().toLowerCase();
      const st = statusSel.value;
      return list.filter((row) => {
        if (st === 'assigned' && !row.already_assigned) return false;
        if (st === 'unassigned' && row.already_assigned) return false;
        if (!q) return true;
        return [row.student_code, row.student_name, row.father_name, row.guardian_name]
          .some((v) => String(v || '').toLowerCase().includes(q));
      });
    };

    const renderView = () => {
      const sessionName = sid.options[sid.selectedIndex]?.text || '';
      const className = cid.options[cid.selectedIndex]?.text || '';

      if (fallbackStudents) {
        const filtered = filterStudents(fallbackStudents);
        contentEl.innerHTML = `
          <div class="stat-grid dash-student-grid">
            <div class="stat-card warning"><div class="label">Grade Monthly Fee</div><div class="value" style="font-size:1.15rem">Not Set</div><div class="card-note">No active fee structure</div></div>
            <div class="stat-card"><div class="label">Active Students</div><div class="value">${fallbackStudents.length}</div><div class="card-note">${Utils.esc(className || 'Selected grade')}</div></div>
            <div class="stat-card"><div class="label">Assigned</div><div class="value">0</div><div class="card-note">Create a fee structure first</div></div>
            <div class="stat-card"><div class="label">Net Monthly Total</div><div class="value">${Utils.money(0)}</div><div class="card-note">—</div></div>
          </div>
          <div class="alert alert-warning" style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px">
            <div><strong>No Active Fee Structure for ${Utils.esc(className || 'this grade')}.</strong> Create or activate a fee structure before assigning student fees.</div>
            <button class="btn btn-primary btn-sm" id="btn-go-structures">Open Fee Structures</button>
          </div>
          ${filtered.length ? `<div class="students-table-wrap">${Utils.table([
            { key: 'student_code', label: 'ID', render: (r) => `<span class="code-pill">${Utils.esc(r.student_code)}</span>` },
            { key: 'student_name', label: 'Student', render: (r) => FeeUi.stackedCell(r.student_name, [r.father_name ? `Father: ${r.father_name}` : '', r.guardian_name ? `Guardian: ${r.guardian_name}` : ''].filter(Boolean).join(' • ')) },
            { key: 'status', label: 'Fee Status', render: () => `<span class="badge badge-warning">No Structure</span>` }
          ], filtered)}</div>` : Utils.empty('No active students found in this class.')}
        `;
        const goBtn = document.getElementById('btn-go-structures');
        if (goBtn) goBtn.onclick = () => App.navigate('fees', 'fee-structures');
        return;
      }

      if (!currentPreview) {
        contentEl.innerHTML = Utils.empty('Select a session and class to view students.');
        return;
      }

      const students = currentPreview.students || [];
      const filtered = filterStudents(students);
      const assignedCount = Number(currentPreview.assigned_count ?? students.filter((s) => s.already_assigned).length);
      const unassignedCount = Number(currentPreview.unassigned_count ?? (students.length - assignedCount));
      const discountedCount = students.filter((s) => Number(s.discount_amount || 0) > 0).length;
      const monthlyComps = currentPreview.monthly_components || [];

      contentEl.innerHTML = `
        <div class="stat-grid dash-student-grid">
          <div class="stat-card">
            <div class="label">Grade Monthly Fee</div>
            <div class="value">${Utils.money(currentPreview.gross_fee_per_student || 0)}</div>
            <div class="card-note">${Utils.esc(currentPreview.structure?.name || '')} · ${monthlyComps.length} component${monthlyComps.length === 1 ? '' : 's'}</div>
          </div>
          <div class="stat-card info">
            <div class="label">Active Students</div>
            <div class="value">${students.length}</div>
            <div class="card-note">${assignedCount} Assigned · ${unassignedCount} Not Assigned</div>
          </div>
          <div class="stat-card warning">
            <div class="label">Total Discounts</div>
            <div class="value">${Utils.money(currentPreview.total_discounts || 0)}</div>
            <div class="card-note">${discountedCount} student${discountedCount === 1 ? '' : 's'} with discount</div>
          </div>
          <div class="stat-card success">
            <div class="label">Net Monthly Total</div>
            <div class="value">${Utils.money(currentPreview.total_net || 0)}</div>
            <div class="card-note">Gross ${Utils.money(currentPreview.total_gross || 0)}</div>
          </div>
        </div>
        ${AssignmentUi.componentSummaryHtml(monthlyComps, currentPreview.non_monthly_components || [])}
        ${FeeUi.summaryBar(
          filtered.length,
          'student',
          'students',
          `<span class="badge badge-success">Assigned: ${assignedCount}</span>
           <span class="badge ${unassignedCount > 0 ? 'badge-danger' : 'badge-neutral'}">Not Assigned: ${unassignedCount}</span>`
        )}
        ${filtered.length ? `<div class="students-table-wrap">${Utils.table([
          { key: 'student_code', label: 'ID', render: (r) => `<span class="code-pill">${Utils.esc(r.student_code)}</span>` },
          {
            key: 'student_name',
            label: 'Student',
            render: (r) => FeeUi.stackedCell(
              r.student_name,
              [r.father_name ? `Father: ${r.father_name}` : '', r.guardian_name ? `Guardian: ${r.guardian_name}` : ''].filter(Boolean).join(' • ')
            )
          },
          {
            key: 'already_assigned',
            label: 'Assignment Status',
            render: (r) => r.already_assigned
              ? `<div class="cell-stack"><div><span class="badge badge-success">Assigned</span></div><div class="cell-sub">Current: ${Utils.money(r.previous_net_fee || 0)}${r.previous_effective_date ? ` (${Utils.esc(r.previous_effective_date)})` : ''}</div></div>`
              : `<div class="cell-stack"><div><span class="badge badge-danger">Not Assigned</span></div><div class="cell-sub">Needs assignment</div></div>`
          },
          { key: 'gross_fee', label: 'Grade Fee', num: true, render: (r) => Utils.money(r.gross_fee || 0) },
          { key: 'discount_amount', label: 'Discount', num: true, render: (r) => AssignmentUi.discountText(r) },
          { key: 'net_fee', label: 'Net Fee', num: true, render: (r) => `<strong>${Utils.money(r.net_fee || 0)}</strong>` }
        ], filtered, (r) => {
          const idVal = AssignmentUi.studentId(r);
          return `<button class="btn ${r.already_assigned ? 'btn-secondary' : 'btn-primary'} btn-sm" data-assign-stu="${idVal}">${r.already_assigned ? 'Update Fee' : 'Assign Fee'}</button>`;
        })}</div>` : Utils.empty(students.length ? 'No students match your search filter.' : 'No active students found in this class.')}
      `;

      contentEl.querySelectorAll('[data-assign-stu]').forEach((btn) => {
        btn.onclick = () => {
          const student = students.find((s) => AssignmentUi.studentId(s) === Number(btn.dataset.assignStu));
          if (!student) return;
          AssignmentUi.openStudentModal({
            student,
            previewData: currentPreview,
            sessionId: sid.value,
            classId: cid.value,
            feeStructureId: fs.value,
            sessionName,
            className,
            onAssigned: loadClassOverview
          });
        };
      });
    };

    const loadClassOverview = async () => {
      currentPreview = null;
      fallbackStudents = null;
      if (!sid.value || !cid.value) {
        renderView();
        return;
      }
      if (!fs.value) {
        try {
          const rows = await Utils.api(window.api.enrollments.list, {
            session_id: Number(sid.value),
            class_id: Number(cid.value),
            status: 'Active'
          });
          fallbackStudents = rows.map((r) => ({ ...r, id: r.student_id }));
          renderView();
        } catch (e) { Utils.toast(e.message, 'error'); }
        return;
      }
      try {
        currentPreview = await Utils.api(window.api.feeAssignments.preview, {
          session_id: Number(sid.value),
          class_id: Number(cid.value),
          fee_structure_id: Number(fs.value)
        });
        renderView();
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    const refreshStructures = async () => {
      if (!sid.value || !cid.value) {
        fs.innerHTML = Utils.optionList([], 'id', 'name');
        await loadClassOverview();
        return;
      }
      const list = await Utils.api(window.api.feeStructures.list, {
        session_id: sid.value, class_id: cid.value, status: 'Active'
      });
      fs.innerHTML = Utils.optionList(list, 'id', (x) => {
        const monthly = Number(x.monthly_amount ?? x.total_amount ?? 0);
        return `${x.name} (${Utils.money(monthly)}/mo)`;
      });
      await loadClassOverview();
    };

    const refreshDeps = async (preferredClassId) => {
      if (!sid.value) {
        cid.innerHTML = Utils.optionList([], 'id', 'class_name');
        fs.innerHTML = Utils.optionList([], 'id', 'name');
        await loadClassOverview();
        return;
      }
      const classes = await Utils.api(window.api.classes.list, { session_id: sid.value });
      const activeClasses = classes.filter((c) => !c.status || c.status === 'Active');
      cid.innerHTML = Utils.optionList(activeClasses, 'id', 'class_name', preferredClassId);
      await refreshStructures();
    };

    sid.onchange = () => refreshDeps();
    cid.onchange = refreshStructures;
    fs.onchange = loadClassOverview;
    qInput.oninput = renderView;
    statusSel.onchange = renderView;

    await refreshDeps(pendingTarget?.class_id);
  }
};
