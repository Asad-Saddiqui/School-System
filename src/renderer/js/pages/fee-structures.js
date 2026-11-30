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

Pages['fee-assignment'] = {
  title: 'Fee Assignment',
  async render(root) {
    const sessions = await Utils.api(window.api.sessions.list);
    root.innerHTML = `
      <div class="page-header">
        <div><p>Assign a fee structure to all active students in a class. Historical assignments are preserved.</p></div>
      </div>
      <div class="panel">
        <div class="form-row cols-4">
          <div class="form-group"><label>Session <span class="req">*</span></label>
            <select id="f-sid">${Utils.optionList(sessions, 'id', 'session_name')}</select></div>
          <div class="form-group"><label>Class <span class="req">*</span></label>
            <select id="f-cid"></select></div>
          <div class="form-group"><label>Fee Structure <span class="req">*</span></label>
            <select id="f-fs"></select></div>
          <div class="form-group"><label>Effective Date <span class="req">*</span></label>
            <input id="f-date" type="date" value="${Utils.today()}" /></div>
        </div>
        <div class="btn-group">
          <button class="btn btn-secondary" id="btn-preview">Preview</button>
          <button class="btn btn-primary" id="btn-assign" disabled>Confirm Assignment</button>
        </div>
      </div>
      <div id="preview"></div>
      <div class="section-title" style="margin-top:20px">Previous Assignments</div>
      <div id="history"></div>
    `;

    const sid = document.getElementById('f-sid');
    const cid = document.getElementById('f-cid');
    const fs = document.getElementById('f-fs');
    let previewData = null;

    const refreshDeps = async () => {
      const classes = await Utils.api(window.api.classes.list, { session_id: sid.value });
      cid.innerHTML = Utils.optionList(classes, 'id', 'class_name');
      await refreshStructures();
    };
    const refreshStructures = async () => {
      const list = await Utils.api(window.api.feeStructures.list, {
        session_id: sid.value, class_id: cid.value, status: 'Active'
      });
      fs.innerHTML = Utils.optionList(list, 'id', (x) => `${x.name} (${Utils.money(x.total_amount)})`);
    };
    sid.onchange = refreshDeps;
    cid.onchange = refreshStructures;
    await refreshDeps();

    const loadHistory = async () => {
      const rows = await Utils.api(window.api.feeAssignments.list, {
        session_id: sid.value || undefined
      });
      document.getElementById('history').innerHTML = Utils.table([
        { key: 'session_name', label: 'Session' },
        { key: 'class_name', label: 'Class' },
        { key: 'structure_name', label: 'Structure' },
        { key: 'effective_date', label: 'Effective' },
        { key: 'student_count', label: 'Students', num: true },
        { key: 'voucher_count', label: 'Vouchers', num: true },
        { key: 'assigned_by_name', label: 'Assigned By' }
      ], rows, (r) => `<button class="btn btn-danger btn-sm" data-del-asg="${r.id}">Delete</button>`);

      root.querySelectorAll('[data-del-asg]').forEach((b) => {
        b.onclick = () => {
          const row = rows.find((x) => x.id === Number(b.dataset.delAsg));
          if (!row) return;
          const hasVouchers = Number(row.voucher_count || 0) > 0;
          const modal = Components.openModal({
            title: `Delete Fee Assignment — ${row.class_name}`,
            body: `
              <div class="alert ${hasVouchers ? 'alert-warning' : 'alert-danger'}">
                <strong>${hasVouchers ? 'Linked vouchers will be kept.' : 'Confirm permanent deletion.'}</strong>
                <p style="margin:6px 0 0">${hasVouchers
                  ? `${row.voucher_count} voucher(s) were generated from this assignment. Deleting this fee assignment removes the assignment record and its ${row.student_count} student fee item(s), while preserving existing vouchers. Future voucher generation will not use this assignment.`
                  : `This will permanently delete the fee assignment "${Utils.esc(row.structure_name)}" for ${Utils.esc(row.class_name)} (${Utils.esc(row.session_name)}) and its ${row.student_count} student item(s).`}</p>
              </div>
              <div class="stat-grid">
                <div class="stat-card"><div class="label">Class</div><div class="value" style="font-size:1rem">${Utils.esc(row.class_name)}</div></div>
                <div class="stat-card"><div class="label">Effective Date</div><div class="value" style="font-size:1rem">${Utils.esc(row.effective_date)}</div></div>
                <div class="stat-card"><div class="label">Students</div><div class="value">${row.student_count}</div></div>
                <div class="stat-card"><div class="label">Vouchers</div><div class="value">${row.voucher_count || 0}</div></div>
              </div>
            `,
            footer: `<button class="btn btn-secondary" id="asg-cancel">Cancel</button>
                     <button class="btn btn-danger" id="asg-del">Delete Assignment</button>`
          });
          modal.el.querySelector('#asg-cancel').onclick = modal.close;
          modal.el.querySelector('#asg-del').onclick = async () => {
            const btn = modal.el.querySelector('#asg-del');
            btn.disabled = true;
            try {
              await Utils.api(window.api.feeAssignments.delete, row.id);
              Utils.toast('Fee assignment deleted');
              modal.close();
              document.getElementById('preview').innerHTML = '';
              document.getElementById('btn-assign').disabled = true;
              await loadHistory();
            } catch (e) {
              Utils.toast(e.message, 'error');
              btn.disabled = false;
            }
          };
        };
      });
    };

    document.getElementById('btn-preview').onclick = async () => {
      try {
        previewData = await Utils.api(window.api.feeAssignments.preview, {
          session_id: Number(sid.value),
          class_id: Number(cid.value),
          fee_structure_id: Number(fs.value)
        });
        document.getElementById('preview').innerHTML = `
          <div class="stat-grid">
            <div class="stat-card"><div class="label">Students Found</div><div class="value">${previewData.students_found}</div></div>
            <div class="stat-card"><div class="label">Gross Fee (Total)</div><div class="value">${Utils.money(previewData.total_gross)}</div></div>
            <div class="stat-card warning"><div class="label">Total Discounts</div><div class="value">${Utils.money(previewData.total_discounts)}</div></div>
            <div class="stat-card"><div class="label">Net Fee (Total)</div><div class="value">${Utils.money(previewData.total_net)}</div></div>
          </div>
          ${Utils.table([
            { key: 'student_code', label: 'ID' },
            { key: 'student_name', label: 'Name' },
            { key: 'gross_fee', label: 'Gross', num: true, render: (r) => Utils.money(r.gross_fee) },
            { key: 'discount_amount', label: 'Discount', num: true, render: (r) => Utils.money(r.discount_amount) },
            { key: 'net_fee', label: 'Net', num: true, render: (r) => Utils.money(r.net_fee) }
          ], previewData.students)}
        `;
        document.getElementById('btn-assign').disabled = previewData.students_found === 0;
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    document.getElementById('btn-assign').onclick = async () => {
      if (!Utils.confirmDialog('Confirm fee assignment? Previous assignments will not be overwritten.')) return;
      try {
        await Utils.api(window.api.feeAssignments.assign, {
          session_id: Number(sid.value),
          class_id: Number(cid.value),
          fee_structure_id: Number(fs.value),
          effective_date: document.getElementById('f-date').value
        });
        Utils.toast('Fees assigned successfully');
        document.getElementById('btn-assign').disabled = true;
        loadHistory();
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    await loadHistory();
  }
};
