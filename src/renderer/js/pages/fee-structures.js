Pages['fee-structures'] = {
  title: 'Fee Structures',
  async render(root) {
    const sessions = await Utils.api(window.api.sessions.list);
    root.innerHTML = `
      <div class="page-header">
        <div><p>Configure fee components per class and session. No amounts are hardcoded.</p></div>
        <button class="btn btn-primary" id="btn-add">+ Create Structure</button>
      </div>
      <div class="filter-bar">
        <div class="form-group"><label>Session</label>
          <select id="f-session"><option value="">All</option>${Utils.optionList(sessions, 'id', 'session_name')}</select></div>
        <button class="btn btn-secondary" id="btn-filter">Filter</button>
      </div>
      <div id="list"></div>
    `;

    const load = async () => {
      const session_id = document.getElementById('f-session').value || undefined;
      const rows = await Utils.api(window.api.feeStructures.list, { session_id });
      document.getElementById('list').innerHTML = Utils.table(
        [
          { key: 'name', label: 'Name' },
          { key: 'session_name', label: 'Session' },
          { key: 'class_name', label: 'Class' },
          { key: 'total_amount', label: 'Total', num: true, render: (r) => Utils.money(r.total_amount) },
          { key: 'effective_date', label: 'Effective' },
          { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
        ],
        rows,
        (r) => `<button class="btn btn-ghost btn-sm" data-view="${r.id}">Manage</button>`
      );
      root.querySelectorAll('[data-view]').forEach((b) => {
        b.onclick = () => manageStructure(Number(b.dataset.view));
      });
    };

    const manageStructure = async (id) => {
      const st = await Utils.api(window.api.feeStructures.get, id);
      const modal = Components.openModal({
        title: `Fee Structure — ${st.name}`,
        wide: true,
        body: `
          <p style="color:var(--text-muted);margin-bottom:12px">${Utils.esc(st.session_name)} · ${Utils.esc(st.class_name)} · Monthly: <strong>${Utils.money(st.monthly_total)}</strong> · Total: <strong>${Utils.money(st.total_amount)}</strong></p>
          <div id="comp-list"></div>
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

      const renderComps = () => {
        modal.el.querySelector('#comp-list').innerHTML = Utils.table(
          [
            { key: 'component_name', label: 'Component' },
            { key: 'amount', label: 'Amount', num: true, render: (r) => Utils.money(r.amount) },
            { key: 'frequency', label: 'Frequency' },
            { key: 'effective_date', label: 'Effective' },
            { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
          ],
          st.components,
          (r) => `<button class="btn btn-danger btn-sm" data-del="${r.id}">Remove</button>`
        );
        modal.el.querySelectorAll('[data-del]').forEach((b) => {
          b.onclick = async () => {
            if (!Utils.confirmDialog('Remove this component?')) return;
            await Utils.api(window.api.feeStructures.deleteComponent, Number(b.dataset.del));
            const updated = await Utils.api(window.api.feeStructures.get, id);
            st.components = updated.components;
            st.monthly_total = updated.monthly_total;
            st.total_amount = updated.total_amount;
            renderComps();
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
          const updated = await Utils.api(window.api.feeStructures.get, id);
          st.components = updated.components;
          renderComps();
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
        <div><p>Individual discounts (fixed or percentage) applied automatically to net fees.</p></div>
        <button class="btn btn-primary" id="btn-add">+ Add Discount</button>
      </div>
      <div id="list"></div>
    `;

    const load = async () => {
      const rows = await Utils.api(window.api.discounts.list, {});
      document.getElementById('list').innerHTML = Utils.table(
        [
          { key: 'student_code', label: 'Student ID' },
          { key: 'student_name', label: 'Name' },
          { key: 'session_name', label: 'Session' },
          { key: 'discount_type', label: 'Type' },
          { key: 'discount_value', label: 'Value', num: true, render: (r) =>
            r.discount_type === 'Percentage' ? `${r.discount_value}%` : Utils.money(r.discount_value) },
          { key: 'reason', label: 'Reason' },
          { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
        ],
        rows,
        (r) => r.status === 'Active'
          ? `<button class="btn btn-danger btn-sm" data-off="${r.id}">Deactivate</button>` : ''
      );
      root.querySelectorAll('[data-off]').forEach((b) => {
        b.onclick = async () => {
          if (!Utils.confirmDialog('Deactivate this discount?')) return;
          await Utils.api(window.api.discounts.deactivate, Number(b.dataset.off));
          Utils.toast('Discount deactivated');
          load();
        };
      });
    };

    root.querySelector('#btn-add').onclick = () => {
      const modal = Components.openModal({
        title: 'Add Student Discount',
        body: `
          <div class="form-group"><label>Student <span class="req">*</span></label>
            <select id="f-stu">${Utils.optionList(students, 'id', (s) => `${s.student_code} — ${s.student_name}`)}</select></div>
          <div class="form-group"><label>Session <span class="req">*</span></label>
            <select id="f-sid">${Utils.optionList(sessions, 'id', 'session_name')}</select></div>
          <div class="form-row">
            <div class="form-group"><label>Type <span class="req">*</span></label>
              <select id="f-type"><option value="Fixed">Fixed Amount</option><option value="Percentage">Percentage</option></select></div>
            <div class="form-group"><label>Value <span class="req">*</span></label>
              <input id="f-val" type="number" min="0" step="0.01" /></div>
          </div>
          <div class="form-group"><label>Effective Date <span class="req">*</span></label>
            <input id="f-date" type="date" value="${Utils.today()}" /></div>
          <div class="form-group"><label>Reason</label>
            <input id="f-reason" /></div>
        `,
        footer: `<button class="btn btn-secondary" id="f-cancel">Cancel</button>
                 <button class="btn btn-primary" id="f-save">Save</button>`
      });
      modal.el.querySelector('#f-cancel').onclick = modal.close;
      modal.el.querySelector('#f-save').onclick = async () => {
        try {
          await Utils.api(window.api.discounts.create, {
            student_id: Number(modal.el.querySelector('#f-stu').value),
            session_id: Number(modal.el.querySelector('#f-sid').value),
            discount_type: modal.el.querySelector('#f-type').value,
            discount_value: Number(modal.el.querySelector('#f-val').value),
            effective_date: modal.el.querySelector('#f-date').value,
            reason: modal.el.querySelector('#f-reason').value.trim() || null
          });
          Utils.toast('Discount saved');
          modal.close();
          load();
        } catch (e) { Utils.toast(e.message, 'error'); }
      };
    };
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
        { key: 'assigned_by_name', label: 'Assigned By' }
      ], rows);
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
