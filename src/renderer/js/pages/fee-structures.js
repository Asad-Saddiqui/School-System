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
          <strong>Excluded from monthly assignment:</strong>
          ${nonMonthly.map((c) => `${Utils.esc(c.component_name || c.name)} (${Utils.esc(c.frequency || 'Non-Monthly')}: ${Utils.money(c.amount || 0)})`).join(', ')}
        </div>`
      : '';
    return `
      <div class="preview-card" style="margin:14px 0">
        <h4>Monthly Components Included</h4>
        <div style="margin-top:6px">${monthlyPills}</div>
        ${excludedText}
      </div>`;
  },

  async openViewModal(id) {
    try {
      const data = await Utils.api(window.api.feeAssignments.get, id);
      const asg = data.assignment || {};
      const items = data.items || [];
      const components = data.components || [];
      const totals = data.totals || {};
      const sumField = (key) => items.reduce((sum, x) => sum + Number(x[key] || 0), 0);
      const studentCount = Number(totals.student_count ?? items.length);
      const totalGross = Number(totals.total_gross ?? sumField('gross_fee'));
      const totalDisc = Number(totals.total_discounts ?? sumField('discount_amount'));
      const totalNet = Number(totals.total_net ?? sumField('net_fee'));
      const voucherCount = Number(asg.voucher_count || 0);
      const monthly = components.filter((c) => !c.frequency || c.frequency === 'Monthly');
      const nonMonthly = components.filter((c) => c.frequency && c.frequency !== 'Monthly');

      const metaParts = [
        [asg.class_name, asg.class_code].filter(Boolean).join(' '),
        asg.session_name,
        asg.effective_date ? `Effective: ${asg.effective_date}` : '',
        asg.assigned_by_name ? `By: ${asg.assigned_by_name}` : ''
      ].filter(Boolean);

      const modal = Components.openModal({
        title: `Fee Assignment Details — ${asg.class_name || ''}`,
        wide: true,
        body: `
          <div class="preview-hero">
            <div class="preview-hero-main">
              <h3>${Utils.esc(asg.structure_name || 'Fee Structure')}</h3>
              <div class="preview-hero-meta">${Utils.esc(metaParts.join(' • '))}</div>
            </div>
            <div>
              <span class="badge ${voucherCount > 0 ? 'badge-success' : 'badge-neutral'}">${voucherCount} Voucher${voucherCount === 1 ? '' : 's'}</span>
            </div>
          </div>
          <div class="stat-grid" style="margin-top:14px">
            <div class="stat-card"><div class="label">Students</div><div class="value">${studentCount}</div></div>
            <div class="stat-card"><div class="label">Gross Monthly</div><div class="value">${Utils.money(totalGross)}</div></div>
            <div class="stat-card warning"><div class="label">Discounts</div><div class="value">${Utils.money(totalDisc)}</div></div>
            <div class="stat-card"><div class="label">Net Monthly</div><div class="value">${Utils.money(totalNet)}</div></div>
          </div>
          ${asg.notes ? `<div class="preview-card" style="margin-top:14px"><h4>Assignment Notes</h4><p style="margin:6px 0 0">${Utils.esc(asg.notes)}</p></div>` : ''}
          ${components.length ? AssignmentUi.componentSummaryHtml(monthly, nonMonthly) : ''}
          <div class="section-title" style="margin-top:16px">Assigned Students (${items.length})</div>
          ${Utils.table([
            { key: 'student_code', label: 'ID', render: (r) => `<span class="code-pill">${Utils.esc(r.student_code)}</span>` },
            { key: 'student_name', label: 'Student', render: (r) => FeeUi.stackedCell(r.student_name, r.father_name ? `Father: ${r.father_name}` : '') },
            { key: 'gross_fee', label: 'Gross', num: true, render: (r) => Utils.money(r.gross_fee || 0) },
            { key: 'discount_amount', label: 'Discount', num: true, render: (r) => AssignmentUi.discountText(r) },
            { key: 'net_fee', label: 'Net Fee', num: true, render: (r) => `<strong>${Utils.money(r.net_fee || 0)}</strong>` }
          ], items)}
        `,
        footer: `
          <button class="btn btn-secondary" id="asg-view-export">Export CSV</button>
          <button class="btn btn-primary" id="asg-view-close">Close</button>
        `
      });
      modal.el.querySelector('#asg-view-close').onclick = modal.close;
      modal.el.querySelector('#asg-view-export').onclick = () => {
        Utils.exportCsv(`fee-assignment-${asg.id || id}.csv`, items.map((x) => ({
          Student_ID: x.student_code,
          Student_Name: x.student_name,
          Father_Name: x.father_name || '',
          Gross_Fee: x.gross_fee || 0,
          Discount: x.discount_amount || 0,
          Discount_Reason: x.discount_reason || '',
          Net_Fee: x.net_fee || 0
        })));
      };
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  openDeleteModal(row, onDeleted) {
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
        if (onDeleted) await onDeleted();
      } catch (e) {
        Utils.toast(e.message, 'error');
        btn.disabled = false;
      }
    };
  }
};

Pages['fee-assignment'] = {
  title: 'Fee Assignment',
  async render(root) {
    const sessions = await Utils.api(window.api.sessions.list);
    const activeSession = sessions.find((s) => s.status === 'Active') || sessions[0];

    root.innerHTML = `
      <div class="page-header">
        <div><p>Preview monthly charges, choose active students to assign, and track assignment history.</p></div>
      </div>
      <div class="panel">
        <div class="form-row cols-4">
          <div class="form-group"><label>Session <span class="req">*</span></label>
            <select id="f-sid">${Utils.optionList(sessions, 'id', 'session_name', activeSession?.id)}</select></div>
          <div class="form-group"><label>Class <span class="req">*</span></label>
            <select id="f-cid"></select></div>
          <div class="form-group"><label>Fee Structure <span class="req">*</span></label>
            <select id="f-fs"></select></div>
          <div class="form-group"><label>Effective Date <span class="req">*</span></label>
            <input id="f-date" type="date" value="${Utils.today()}" /></div>
        </div>
        <div class="form-row" style="margin-top:6px">
          <div class="form-group"><label>Notes <span class="muted">(optional)</span></label>
            <input id="f-notes" type="text" maxlength="250" placeholder="e.g. Annual fee assignment, Mid-term admission batch" /></div>
        </div>
        <div class="btn-group">
          <button class="btn btn-secondary" id="btn-preview">Preview Students &amp; Totals</button>
          <button class="btn btn-primary" id="btn-assign" disabled>Confirm Assignment</button>
        </div>
      </div>
      <div id="preview"></div>
      <div class="section-title" style="margin-top:22px">Previous Assignments</div>
      <div class="filter-bar">
        <div class="form-group grow"><label>Search</label>
          <input id="h-q" placeholder="Structure, class, notes, or assigned by" /></div>
        <div class="form-group"><label>Class</label>
          <select id="h-cid"></select></div>
        <button class="btn btn-primary" id="h-filter">Filter</button>
        <button class="btn btn-secondary" id="h-reset">Reset</button>
        <button class="btn btn-secondary" id="h-export">Export</button>
      </div>
      <div id="history-summary"></div>
      <div id="history"></div>
    `;

    const sid = document.getElementById('f-sid');
    const cid = document.getElementById('f-cid');
    const fs = document.getElementById('f-fs');
    const fDate = document.getElementById('f-date');
    const fNotes = document.getElementById('f-notes');
    const hQ = document.getElementById('h-q');
    const hCid = document.getElementById('h-cid');
    const btnAssign = document.getElementById('btn-assign');
    const previewEl = document.getElementById('preview');

    let previewData = null;
    let selectedIds = new Set();
    let historyRows = [];

    const clearPreview = () => {
      previewData = null;
      selectedIds = new Set();
      previewEl.innerHTML = '';
      btnAssign.disabled = true;
    };

    const refreshStructures = async () => {
      clearPreview();
      if (!sid.value || !cid.value) {
        fs.innerHTML = Utils.optionList([], 'id', 'name');
        return;
      }
      const list = await Utils.api(window.api.feeStructures.list, {
        session_id: sid.value, class_id: cid.value, status: 'Active'
      });
      fs.innerHTML = Utils.optionList(list, 'id', (x) => {
        const monthly = Number(x.monthly_amount ?? x.total_amount ?? 0);
        const total = Number(x.total_amount ?? monthly);
        return total !== monthly
          ? `${x.name} — Monthly: ${Utils.money(monthly)} (Total: ${Utils.money(total)})`
          : `${x.name} — Monthly: ${Utils.money(monthly)}`;
      });
    };

    const refreshDeps = async () => {
      clearPreview();
      if (!sid.value) {
        cid.innerHTML = Utils.optionList([], 'id', 'class_name');
        fs.innerHTML = Utils.optionList([], 'id', 'name');
        return;
      }
      const classes = await Utils.api(window.api.classes.list, { session_id: sid.value });
      const activeClasses = classes.filter((c) => !c.status || c.status === 'Active');
      cid.innerHTML = Utils.optionList(activeClasses, 'id', 'class_name');
      await refreshStructures();
      await FeeUi.loadClassesForFilter(sid, hCid);
    };

    const selectedSummary = () => {
      const students = previewData?.students || [];
      const chosen = students.filter((s) => selectedIds.has(AssignmentUi.studentId(s)));
      return {
        chosen,
        count: chosen.length,
        gross: chosen.reduce((sum, s) => sum + Number(s.gross_fee || 0), 0),
        discount: chosen.reduce((sum, s) => sum + Number(s.discount_amount || 0), 0),
        net: chosen.reduce((sum, s) => sum + Number(s.net_fee || 0), 0)
      };
    };

    const updateSelectionStats = () => {
      const statsEl = document.getElementById('preview-stats');
      const countEl = document.getElementById('preview-sel-label');
      const students = previewData?.students || [];
      const sum = selectedSummary();
      if (statsEl) {
        statsEl.innerHTML = `
          <div class="stat-card"><div class="label">Selected Students</div><div class="value">${sum.count} / ${students.length}</div></div>
          <div class="stat-card"><div class="label">Gross Fee (Monthly)</div><div class="value">${Utils.money(sum.gross)}</div></div>
          <div class="stat-card warning"><div class="label">Total Discounts</div><div class="value">${Utils.money(sum.discount)}</div></div>
          <div class="stat-card"><div class="label">Net Fee (Monthly)</div><div class="value">${Utils.money(sum.net)}</div></div>
        `;
      }
      if (countEl) {
        const reassigning = sum.chosen.filter((s) => s.already_assigned).length;
        countEl.textContent = reassigning > 0
          ? `${sum.count} selected (${reassigning} already assigned will get new rate)`
          : `${sum.count} of ${students.length} selected`;
      }
      btnAssign.disabled = sum.count === 0;
    };

    const syncCheckboxes = () => {
      previewEl.querySelectorAll('.asg-pick').forEach((cb) => {
        cb.checked = selectedIds.has(Number(cb.dataset.stuId));
      });
      updateSelectionStats();
    };

    const renderPreview = () => {
      const students = previewData.students || [];
      if (!students.length) {
        previewEl.innerHTML = Utils.empty('No active students found in this class.');
        btnAssign.disabled = true;
        return;
      }

      const assignedCount = students.length - Number(previewData.unassigned_count ?? students.filter((s) => !s.already_assigned).length);
      previewEl.innerHTML = `
        ${AssignmentUi.componentSummaryHtml(previewData.monthly_components || [], previewData.non_monthly_components || [])}
        ${assignedCount > 0 ? `<div class="alert alert-warning" style="margin-bottom:12px">
          <strong>${assignedCount} student${assignedCount === 1 ? ' already has' : 's already have'} an active fee assignment.</strong>
          ${previewData.unassigned_count > 0
            ? `Unassigned students (${previewData.unassigned_count}) are pre-selected. Use the quick buttons below if you also want to update existing students.`
            : 'All students already have an assignment; confirming creates a new assignment from the effective date without deleting history.'}
        </div>` : ''}
        <div id="preview-stats" class="stat-grid"></div>
        <div class="table-summary-bar">
          <div class="btn-group" style="margin:0">
            <button class="btn btn-secondary btn-sm" id="pick-all">Select All (${students.length})</button>
            <button class="btn btn-secondary btn-sm" id="pick-unassigned">Only Unassigned (${previewData.unassigned_count ?? 0})</button>
            <button class="btn btn-secondary btn-sm" id="pick-none">Clear</button>
          </div>
          <div id="preview-sel-label" class="table-summary-text"></div>
        </div>
        <div class="students-table-wrap">
          ${Utils.table([
            {
              key: 'student_id',
              label: 'Pick',
              render: (r) => {
                const idVal = AssignmentUi.studentId(r);
                return `<input type="checkbox" class="asg-pick" data-stu-id="${idVal}" ${selectedIds.has(idVal) ? 'checked' : ''} />`;
              }
            },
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
              label: 'Previous Fee',
              render: (r) => r.already_assigned
                ? `<div class="cell-stack"><div><span class="badge badge-warning">Assigned</span></div><div class="cell-sub">Current: ${Utils.money(r.previous_net_fee || 0)}${r.previous_effective_date ? ` (${Utils.esc(r.previous_effective_date)})` : ''}</div></div>`
                : `<div class="cell-stack"><div><span class="badge badge-success">Unassigned</span></div><div class="cell-sub">No prior rate</div></div>`
            },
            { key: 'gross_fee', label: 'Gross', num: true, render: (r) => Utils.money(r.gross_fee || 0) },
            { key: 'discount_amount', label: 'Discount', num: true, render: (r) => AssignmentUi.discountText(r) },
            { key: 'net_fee', label: 'Net Fee', num: true, render: (r) => `<strong>${Utils.money(r.net_fee || 0)}</strong>` }
          ], students)}
        </div>
      `;

      previewEl.querySelectorAll('.asg-pick').forEach((cb) => {
        cb.onchange = () => {
          const idVal = Number(cb.dataset.stuId);
          if (cb.checked) selectedIds.add(idVal);
          else selectedIds.delete(idVal);
          updateSelectionStats();
        };
      });
      document.getElementById('pick-all').onclick = () => {
        selectedIds = new Set(students.map(AssignmentUi.studentId));
        syncCheckboxes();
      };
      document.getElementById('pick-unassigned').onclick = () => {
        selectedIds = new Set(students.filter((s) => !s.already_assigned).map(AssignmentUi.studentId));
        syncCheckboxes();
      };
      document.getElementById('pick-none').onclick = () => {
        selectedIds.clear();
        syncCheckboxes();
      };

      updateSelectionStats();
    };

    const loadHistory = async () => {
      historyRows = await Utils.api(window.api.feeAssignments.list, {
        session_id: sid.value || undefined,
        class_id: hCid.value || undefined,
        q: hQ.value.trim() || undefined
      });
      const totalStudents = historyRows.reduce((s, r) => s + Number(r.student_count || 0), 0);
      const totalNet = historyRows.reduce((s, r) => s + Number(r.total_net || 0), 0);
      const totalDisc = historyRows.reduce((s, r) => s + Number(r.total_discounts || 0), 0);
      const totalVouchers = historyRows.reduce((s, r) => s + Number(r.voucher_count || 0), 0);

      document.getElementById('history-summary').innerHTML = FeeUi.summaryBar(
        historyRows.length,
        'assignment',
        'assignments',
        `<span class="badge badge-neutral">Students: ${totalStudents}</span>
         <span class="badge badge-success">Net Monthly: ${Utils.money(totalNet)}</span>
         ${totalDisc > 0 ? `<span class="badge badge-warning">Discounts: ${Utils.money(totalDisc)}</span>` : ''}
         <span class="badge badge-neutral">Vouchers: ${totalVouchers}</span>`
      );

      document.getElementById('history').innerHTML = `<div class="students-table-wrap">${Utils.table([
        { key: 'structure_name', label: 'Structure / Notes', render: (r) => FeeUi.stackedCell(r.structure_name, r.notes || 'No notes') },
        { key: 'class_name', label: 'Class / Session', render: (r) => FeeUi.stackedCell(r.class_name, [r.class_code, r.session_name].filter(Boolean).join(' • ')) },
        { key: 'effective_date', label: 'Effective / By', render: (r) => FeeUi.stackedCell(r.effective_date, r.assigned_by_name ? `By: ${r.assigned_by_name}` : '') },
        { key: 'student_count', label: 'Students', num: true },
        {
          key: 'total_net',
          label: 'Net / Discounts',
          num: true,
          render: (r) => FeeUi.stackedCell(
            Utils.money(r.total_net || 0),
            `Gross: ${Utils.money(r.total_gross || 0)}${Number(r.total_discounts || 0) > 0 ? ` • Disc: -${Utils.money(r.total_discounts)}` : ''}`
          )
        },
        {
          key: 'voucher_count',
          label: 'Vouchers',
          num: true,
          render: (r) => {
            const count = Number(r.voucher_count || 0);
            return `<span class="badge ${count > 0 ? 'badge-success' : 'badge-neutral'}">${count}</span>`;
          }
        }
      ], historyRows, (r) => `
        <div class="table-actions">
          <button class="btn btn-secondary btn-sm" data-view-asg="${r.id}">View</button>
          <button class="btn btn-danger btn-sm" data-del-asg="${r.id}">Delete</button>
        </div>`)}</div>`;

      root.querySelectorAll('[data-view-asg]').forEach((b) => {
        b.onclick = () => AssignmentUi.openViewModal(Number(b.dataset.viewAsg));
      });
      root.querySelectorAll('[data-del-asg]').forEach((b) => {
        b.onclick = () => {
          const row = historyRows.find((x) => x.id === Number(b.dataset.delAsg));
          if (!row) return;
          AssignmentUi.openDeleteModal(row, async () => {
            clearPreview();
            await loadHistory();
          });
        };
      });
    };

    sid.onchange = async () => {
      await refreshDeps();
      await loadHistory();
    };
    cid.onchange = refreshStructures;
    fs.onchange = clearPreview;

    document.getElementById('btn-preview').onclick = async () => {
      if (!sid.value || !cid.value || !fs.value) {
        Utils.toast('Please select a session, class, and active fee structure', 'error');
        return;
      }
      try {
        previewData = await Utils.api(window.api.feeAssignments.preview, {
          session_id: Number(sid.value),
          class_id: Number(cid.value),
          fee_structure_id: Number(fs.value)
        });
        const students = previewData.students || [];
        const unassigned = Number(previewData.unassigned_count || 0);
        selectedIds = new Set(
          (unassigned > 0 && unassigned < students.length ? students.filter((s) => !s.already_assigned) : students)
            .map(AssignmentUi.studentId)
        );
        renderPreview();
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    btnAssign.onclick = () => {
      if (!previewData) return;
      if (!fDate.value) {
        Utils.toast('Effective date is required', 'error');
        return;
      }
      const sum = selectedSummary();
      if (!sum.count) {
        Utils.toast('Select at least one student to assign fees', 'error');
        return;
      }
      const reassignCount = sum.chosen.filter((s) => s.already_assigned).length;
      const sessionText = sid.options[sid.selectedIndex]?.text || '';
      const classText = cid.options[cid.selectedIndex]?.text || '';
      const structText = fs.options[fs.selectedIndex]?.text || '';
      const notesVal = fNotes.value.trim();

      const modal = Components.openModal({
        title: 'Confirm Fee Assignment',
        wide: true,
        body: `
          <div class="alert ${reassignCount > 0 ? 'alert-warning' : 'alert-danger'}" style="${reassignCount > 0 ? '' : 'background:#eff6ff;border-color:#bfdbfe;color:#1e3a8a'}">
            <strong>Historical assignments are preserved.</strong>
            <p style="margin:6px 0 0">
              This will create a fee assignment for <strong>${sum.count} selected student${sum.count === 1 ? '' : 's'}</strong>
              effective <strong>${Utils.esc(fDate.value)}</strong>${reassignCount > 0 ? ` (${reassignCount} already-assigned student${reassignCount === 1 ? '' : 's'} will receive this new rate for future vouchers)` : ''}.
            </p>
          </div>
          <div class="stat-grid">
            <div class="stat-card"><div class="label">Selected Students</div><div class="value">${sum.count}</div></div>
            <div class="stat-card"><div class="label">Gross Monthly</div><div class="value">${Utils.money(sum.gross)}</div></div>
            <div class="stat-card warning"><div class="label">Discounts</div><div class="value">${Utils.money(sum.discount)}</div></div>
            <div class="stat-card"><div class="label">Net Monthly</div><div class="value">${Utils.money(sum.net)}</div></div>
          </div>
          <div class="preview-card" style="margin-top:14px">
            <h4>Assignment Details</h4>
            <div class="preview-kv"><span>Session</span><strong>${Utils.esc(sessionText)}</strong></div>
            <div class="preview-kv"><span>Class</span><strong>${Utils.esc(classText)}</strong></div>
            <div class="preview-kv"><span>Fee Structure</span><strong>${Utils.esc(structText)}</strong></div>
            <div class="preview-kv"><span>Effective Date</span><strong>${Utils.esc(fDate.value)}</strong></div>
            ${notesVal ? `<div class="preview-kv"><span>Notes</span><strong>${Utils.esc(notesVal)}</strong></div>` : ''}
          </div>
        `,
        footer: `
          <button class="btn btn-secondary" id="asg-confirm-cancel">Cancel</button>
          <button class="btn btn-primary" id="asg-confirm-save">Confirm Assignment</button>
        `
      });

      modal.el.querySelector('#asg-confirm-cancel').onclick = modal.close;
      modal.el.querySelector('#asg-confirm-save').onclick = async () => {
        const saveBtn = modal.el.querySelector('#asg-confirm-save');
        saveBtn.disabled = true;
        try {
          await Utils.api(window.api.feeAssignments.assign, {
            session_id: Number(sid.value),
            class_id: Number(cid.value),
            fee_structure_id: Number(fs.value),
            effective_date: fDate.value,
            notes: notesVal || null,
            student_ids: Array.from(selectedIds)
          });
          Utils.toast('Fees assigned successfully');
          modal.close();
          fNotes.value = '';
          clearPreview();
          await loadHistory();
        } catch (e) {
          Utils.toast(e.message, 'error');
          saveBtn.disabled = false;
        }
      };
    };

    document.getElementById('h-filter').onclick = loadHistory;
    document.getElementById('h-reset').onclick = () => {
      hQ.value = '';
      hCid.value = '';
      loadHistory();
    };
    document.getElementById('h-export').onclick = () => {
      Utils.exportCsv('fee-assignments.csv', historyRows.map((r) => ({
        Session: r.session_name,
        Class: r.class_name,
        Class_Code: r.class_code || '',
        Structure: r.structure_name,
        Effective_Date: r.effective_date,
        Students: r.student_count,
        Gross_Total: r.total_gross || 0,
        Discounts: r.total_discounts || 0,
        Net_Total: r.total_net || 0,
        Vouchers: r.voucher_count || 0,
        Assigned_By: r.assigned_by_name || '',
        Notes: r.notes || ''
      })));
    };
    hCid.onchange = loadHistory;
    hQ.onkeydown = (e) => { if (e.key === 'Enter') loadHistory(); };

    await refreshDeps();
    await loadHistory();
  }
};
