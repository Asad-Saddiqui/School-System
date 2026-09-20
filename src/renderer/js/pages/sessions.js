Pages.sessions = {
  title: 'Academic Sessions',
  async render(root) {
    root.innerHTML = `
      <div class="page-header">
        <div><p>Manage academic years. Only one session should be active.</p></div>
        <button class="btn btn-primary" id="btn-add">+ Create Session</button>
      </div>
      <div id="list">${Utils.empty('Loading…')}</div>
    `;
    const load = async () => {
      try {
        const rows = await Utils.api(window.api.sessions.list);
        document.getElementById('list').innerHTML = Utils.table(
          [
            { key: 'session_name', label: 'Session' },
            { key: 'start_date', label: 'Start' },
            { key: 'end_date', label: 'End' },
            { key: 'class_count', label: 'Classes', num: true },
            { key: 'student_count', label: 'Students', num: true },
            { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
          ],
          rows,
          (r) => `
            <button class="btn btn-ghost btn-sm" data-edit="${r.id}">Edit</button>
            ${r.status !== 'Active' ? `<button class="btn btn-secondary btn-sm" data-activate="${r.id}">Set Active</button>` : ''}
          `
        );
        root.querySelectorAll('[data-edit]').forEach((b) => {
          b.onclick = () => openForm(rows.find((x) => x.id === Number(b.dataset.edit)));
        });
        root.querySelectorAll('[data-activate]').forEach((b) => {
          b.onclick = async () => {
            if (!Utils.confirmDialog('Set this session as the only active session?')) return;
            try {
              await Utils.api(window.api.sessions.setActive, Number(b.dataset.activate));
              Utils.toast('Session activated');
              load();
            } catch (e) { Utils.toast(e.message, 'error'); }
          };
        });
      } catch (e) {
        document.getElementById('list').innerHTML = `<div class="error-state">${Utils.esc(e.message)}</div>`;
      }
    };

    const openForm = (row) => {
      const modal = Components.openModal({
        title: row ? 'Edit Session' : 'Create Session',
        body: `
          <div class="form-group"><label>Session Name <span class="req">*</span></label>
            <input id="f-name" value="${Utils.esc(row?.session_name || '')}" placeholder="2026-2027" /></div>
          <div class="form-row">
            <div class="form-group"><label>Start Date <span class="req">*</span></label>
              <input id="f-start" type="date" value="${Utils.esc(row?.start_date || '')}" /></div>
            <div class="form-group"><label>End Date <span class="req">*</span></label>
              <input id="f-end" type="date" value="${Utils.esc(row?.end_date || '')}" /></div>
          </div>
          <div class="form-group"><label>Status</label>
            <select id="f-status">
              <option value="Active" ${row?.status === 'Active' ? 'selected' : ''}>Active</option>
              <option value="Closed" ${row?.status === 'Closed' ? 'selected' : ''}>Closed</option>
            </select></div>
        `,
        footer: `
          <button class="btn btn-secondary" id="f-cancel">Cancel</button>
          <button class="btn btn-primary" id="f-save">Save</button>
        `
      });
      modal.el.querySelector('#f-cancel').onclick = modal.close;
      modal.el.querySelector('#f-save').onclick = async () => {
        const data = {
          session_name: modal.el.querySelector('#f-name').value.trim(),
          start_date: modal.el.querySelector('#f-start').value,
          end_date: modal.el.querySelector('#f-end').value,
          status: modal.el.querySelector('#f-status').value
        };
        if (!data.session_name || !data.start_date || !data.end_date) {
          Utils.toast('Please fill required fields', 'error'); return;
        }
        try {
          if (row) await Utils.api(window.api.sessions.update, { id: row.id, ...data });
          else await Utils.api(window.api.sessions.create, data);
          Utils.toast('Session saved');
          modal.close();
          load();
        } catch (e) { Utils.toast(e.message, 'error'); }
      };
    };

    root.querySelector('#btn-add').onclick = () => openForm(null);
    await load();
  }
};

Pages.classes = {
  title: 'Classes',
  async render(root) {
    const sessions = await Utils.api(window.api.sessions.list);
    root.innerHTML = `
      <div class="page-header">
        <div><p>Classes belong to an academic session.</p></div>
        <button class="btn btn-primary" id="btn-add">+ Create Class</button>
      </div>
      <div class="filter-bar">
        <div class="form-group">
          <label>Session</label>
          <select id="f-session"><option value="">All Sessions</option>${Utils.optionList(sessions, 'id', 'session_name')}</select>
        </div>
        <button class="btn btn-secondary" id="btn-filter">Filter</button>
      </div>
      <div id="list"></div>
    `;

    const load = async () => {
      const session_id = document.getElementById('f-session').value || undefined;
      const rows = await Utils.api(window.api.classes.list, { session_id });
      document.getElementById('list').innerHTML = Utils.table(
        [
          { key: 'class_name', label: 'Class' },
          { key: 'class_code', label: 'Code' },
          { key: 'session_name', label: 'Session' },
          { key: 'student_count', label: 'Students', num: true },
          { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
        ],
        rows,
        (r) => `
          <button class="btn btn-ghost btn-sm" data-view="${r.id}">Details</button>
          <button class="btn btn-ghost btn-sm" data-edit="${r.id}">Edit</button>
        `
      );
      root.querySelectorAll('[data-edit]').forEach((b) => {
        b.onclick = () => openForm(rows.find((x) => x.id === Number(b.dataset.edit)));
      });
      root.querySelectorAll('[data-view]').forEach((b) => {
        b.onclick = () => showDetails(Number(b.dataset.view));
      });
    };

    const openForm = (row) => {
      const modal = Components.openModal({
        title: row ? 'Edit Class' : 'Create Class',
        body: `
          <div class="form-group"><label>Session <span class="req">*</span></label>
            <select id="f-sid" ${row ? 'disabled' : ''}>${Utils.optionList(sessions, 'id', 'session_name', row?.session_id)}</select></div>
          <div class="form-row">
            <div class="form-group"><label>Class Name <span class="req">*</span></label>
              <input id="f-name" value="${Utils.esc(row?.class_name || '')}" placeholder="Grade 1" /></div>
            <div class="form-group"><label>Class Code <span class="req">*</span></label>
              <input id="f-code" value="${Utils.esc(row?.class_code || '')}" placeholder="G1" /></div>
          </div>
          <div class="form-group"><label>Status</label>
            <select id="f-status">
              <option value="Active" ${!row || row.status === 'Active' ? 'selected' : ''}>Active</option>
              <option value="Inactive" ${row?.status === 'Inactive' ? 'selected' : ''}>Inactive</option>
            </select></div>
        `,
        footer: `<button class="btn btn-secondary" id="f-cancel">Cancel</button>
                 <button class="btn btn-primary" id="f-save">Save</button>`
      });
      modal.el.querySelector('#f-cancel').onclick = modal.close;
      modal.el.querySelector('#f-save').onclick = async () => {
        const data = {
          class_name: modal.el.querySelector('#f-name').value.trim(),
          class_code: modal.el.querySelector('#f-code').value.trim(),
          session_id: Number(modal.el.querySelector('#f-sid').value),
          status: modal.el.querySelector('#f-status').value
        };
        if (!data.class_name || !data.class_code || !data.session_id) {
          Utils.toast('Please fill required fields', 'error'); return;
        }
        try {
          if (row) await Utils.api(window.api.classes.update, { id: row.id, ...data });
          else await Utils.api(window.api.classes.create, data);
          Utils.toast('Class saved');
          modal.close();
          load();
        } catch (e) { Utils.toast(e.message, 'error'); }
      };
    };

    const showDetails = async (id) => {
      try {
        const d = await Utils.api(window.api.classes.details, id);
        const t = d.totals;
        Components.openModal({
          title: `${d.class.class_name} — ${d.class.session_name}`,
          wide: true,
          body: `
            <div class="stat-grid">
              <div class="stat-card"><div class="label">Students</div><div class="value">${t.total_students}</div></div>
              <div class="stat-card"><div class="label">Assigned Fees</div><div class="value">${Utils.money(t.assigned_fees)}</div></div>
              <div class="stat-card warning"><div class="label">Discounts</div><div class="value">${Utils.money(t.total_discounts)}</div></div>
              <div class="stat-card"><div class="label">Collected</div><div class="value">${Utils.money(t.total_collected)}</div></div>
              <div class="stat-card danger"><div class="label">Outstanding</div><div class="value">${Utils.money(t.total_outstanding)}</div></div>
            </div>
            ${Utils.table([
              { key: 'student_name', label: 'Student' },
              { key: 'father_name', label: 'Father' },
              { key: 'phone', label: 'Phone' },
              { key: 'fee', label: 'Fee', num: true, render: (r) => Utils.money(r.fee) },
              { key: 'discount', label: 'Discount', num: true, render: (r) => Utils.money(r.discount) },
              { key: 'net_fee', label: 'Net Fee', num: true, render: (r) => Utils.money(r.net_fee) },
              { key: 'paid', label: 'Paid', num: true, render: (r) => Utils.money(r.paid) },
              { key: 'outstanding', label: 'Outstanding', num: true, render: (r) => Utils.money(r.outstanding) },
              { key: 'student_status', label: 'Status', render: (r) => Utils.statusBadge(r.student_status) }
            ], d.students)}
          `,
          footer: `<button class="btn btn-secondary" onclick="document.getElementById('modal-root').innerHTML=''">Close</button>`
        });
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    root.querySelector('#btn-add').onclick = () => openForm(null);
    root.querySelector('#btn-filter').onclick = load;
    await load();
  }
};
