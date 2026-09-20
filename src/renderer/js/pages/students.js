Pages.students = {
  title: 'Students',
  async render(root) {
    const sessions = await Utils.api(window.api.sessions.list);
    root.innerHTML = `
      <div class="page-header">
        <div><p>Search, filter and manage student records.</p></div>
        <button class="btn btn-primary" id="btn-add">+ Add Student</button>
      </div>
      <div class="panel">
        <div class="filter-bar">
          <div class="form-group grow"><label>Search</label>
            <input id="f-q" placeholder="ID, name, father, phone" /></div>
          <div class="form-group"><label>Session</label>
            <select id="f-session"><option value="">All</option>${Utils.optionList(sessions, 'id', 'session_name')}</select></div>
          <div class="form-group"><label>Class</label>
            <select id="f-class"><option value="">All</option></select></div>
          <div class="form-group"><label>Status</label>
            <select id="f-status"><option value="">All</option><option>Active</option><option>Inactive</option></select></div>
          <button class="btn btn-primary" id="btn-search">Search</button>
          <button class="btn btn-secondary" id="btn-reset">Reset</button>
          <button class="btn btn-secondary" id="btn-export">Export</button>
        </div>
      </div>
      <div id="list"></div>
    `;

    let lastRows = [];
    const classSelect = document.getElementById('f-class');
    const refreshClasses = async () => {
      const sid = document.getElementById('f-session').value;
      if (!sid) { classSelect.innerHTML = '<option value="">All</option>'; return; }
      const classes = await Utils.api(window.api.classes.list, { session_id: sid });
      classSelect.innerHTML = `<option value="">All</option>${Utils.optionList(classes, 'id', 'class_name')}`;
    };
    document.getElementById('f-session').onchange = refreshClasses;

    const load = async () => {
      const filters = {
        q: document.getElementById('f-q').value.trim() || undefined,
        session_id: document.getElementById('f-session').value || undefined,
        class_id: document.getElementById('f-class').value || undefined,
        status: document.getElementById('f-status').value || undefined
      };
      lastRows = await Utils.api(window.api.students.search, filters);
      document.getElementById('list').innerHTML = Utils.table(
        [
          { key: 'student_code', label: 'Student ID' },
          { key: 'student_name', label: 'Name' },
          { key: 'father_name', label: 'Father' },
          { key: 'phone', label: 'Phone' },
          { key: 'session_name', label: 'Session' },
          { key: 'class_name', label: 'Class' },
          { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
        ],
        lastRows,
        (r) => `<button class="btn btn-ghost btn-sm" data-edit="${r.id}">Edit</button>`
      );
      root.querySelectorAll('[data-edit]').forEach((b) => {
        b.onclick = async () => {
          const st = await Utils.api(window.api.students.get, Number(b.dataset.edit));
          openForm(st);
        };
      });
    };

    const openForm = async (row) => {
      const nextCode = row ? row.student_code : await Utils.api(window.api.students.nextId);
      const classes = await Utils.api(window.api.classes.list, {
        session_id: row?.enrollment?.session_id || sessions.find((s) => s.status === 'Active')?.id
      });
      const modal = Components.openModal({
        title: row ? 'Edit Student' : 'Add Student',
        wide: true,
        tabs: [
          {
            label: 'Personal',
            content: `
              <div class="form-row cols-3">
                <div class="form-group"><label>Student ID</label>
                  <input id="f-code" value="${Utils.esc(nextCode)}" readonly /></div>
                <div class="form-group"><label>Student Name <span class="req">*</span></label>
                  <input id="f-name" value="${Utils.esc(row?.student_name || '')}" /></div>
                <div class="form-group"><label>Father Name <span class="req">*</span></label>
                  <input id="f-father" value="${Utils.esc(row?.father_name || '')}" /></div>
              </div>
              <div class="form-row cols-3">
                <div class="form-group"><label>Date of Birth</label>
                  <input id="f-dob" type="date" value="${Utils.esc(row?.date_of_birth || '')}" /></div>
                <div class="form-group"><label>Gender</label>
                  <select id="f-gender">
                    <option value="">—</option>
                    ${['Male','Female','Other'].map((g) => `<option ${row?.gender===g?'selected':''}>${g}</option>`).join('')}
                  </select></div>
                <div class="form-group"><label>Admission Date <span class="req">*</span></label>
                  <input id="f-adm" type="date" value="${Utils.esc(row?.admission_date || Utils.today())}" /></div>
              </div>
              <div class="form-group"><label>Status</label>
                <select id="f-st"><option>Active</option><option ${row?.status==='Inactive'?'selected':''}>Inactive</option></select></div>
            `
          },
          {
            label: 'Contact',
            content: `
              <div class="form-row">
                <div class="form-group"><label>Phone</label>
                  <input id="f-phone" value="${Utils.esc(row?.phone || '')}" /></div>
                <div class="form-group"><label>Alternate Phone</label>
                  <input id="f-aphone" value="${Utils.esc(row?.alternate_phone || '')}" /></div>
              </div>
              <div class="form-group"><label>Address</label>
                <textarea id="f-addr">${Utils.esc(row?.address || '')}</textarea></div>
            `
          },
          {
            label: 'Academic',
            content: `
              <div class="form-row">
                <div class="form-group"><label>Session <span class="req">*</span></label>
                  <select id="f-sid">${Utils.optionList(sessions, 'id', 'session_name', row?.enrollment?.session_id || sessions.find(s=>s.status==='Active')?.id)}</select></div>
                <div class="form-group"><label>Class <span class="req">*</span></label>
                  <select id="f-cid">${Utils.optionList(classes, 'id', 'class_name', row?.enrollment?.class_id)}</select></div>
              </div>
              <div class="form-group"><label>Remarks</label>
                <textarea id="f-remarks">${Utils.esc(row?.remarks || '')}</textarea></div>
            `
          }
        ],
        footer: `<button class="btn btn-secondary" id="f-cancel">Cancel</button>
                 <button class="btn btn-primary" id="f-save">Save</button>`
      });

      const sidEl = modal.el.querySelector('#f-sid');
      const cidEl = modal.el.querySelector('#f-cid');
      sidEl.onchange = async () => {
        const cls = await Utils.api(window.api.classes.list, { session_id: sidEl.value });
        cidEl.innerHTML = Utils.optionList(cls, 'id', 'class_name');
      };

      modal.el.querySelector('#f-cancel').onclick = modal.close;
      modal.el.querySelector('#f-save').onclick = async () => {
        const data = {
          student_code: modal.el.querySelector('#f-code').value,
          student_name: modal.el.querySelector('#f-name').value.trim(),
          father_name: modal.el.querySelector('#f-father').value.trim(),
          date_of_birth: modal.el.querySelector('#f-dob').value || null,
          gender: modal.el.querySelector('#f-gender').value || null,
          phone: modal.el.querySelector('#f-phone').value.trim() || null,
          alternate_phone: modal.el.querySelector('#f-aphone').value.trim() || null,
          address: modal.el.querySelector('#f-addr').value.trim() || null,
          admission_date: modal.el.querySelector('#f-adm').value,
          session_id: Number(sidEl.value),
          class_id: Number(cidEl.value),
          status: modal.el.querySelector('#f-st').value,
          remarks: modal.el.querySelector('#f-remarks').value.trim() || null
        };
        if (!data.student_name || !data.father_name || !data.admission_date || !data.session_id || !data.class_id) {
          Utils.toast('Please fill required fields', 'error'); return;
        }
        try {
          if (row) await Utils.api(window.api.students.update, { id: row.id, ...data });
          else await Utils.api(window.api.students.create, data);
          Utils.toast('Student saved');
          modal.close();
          load();
        } catch (e) { Utils.toast(e.message, 'error'); }
      };
    };

    root.querySelector('#btn-add').onclick = () => openForm(null);
    root.querySelector('#btn-search').onclick = load;
    root.querySelector('#btn-reset').onclick = () => {
      document.getElementById('f-q').value = '';
      document.getElementById('f-session').value = '';
      document.getElementById('f-class').innerHTML = '<option value="">All</option>';
      document.getElementById('f-status').value = '';
      load();
    };
    root.querySelector('#btn-export').onclick = () => Utils.exportCsv('students.csv', lastRows, [
      'student_code', 'student_name', 'father_name', 'phone', 'session_name', 'class_name', 'status', 'admission_date'
    ]);
    await load();
  }
};

Pages.enrollments = {
  title: 'Enrollment',
  async render(root) {
    const sessions = await Utils.api(window.api.sessions.list);
    const students = await Utils.api(window.api.students.list, { status: 'Active' });
    root.innerHTML = `
      <div class="page-header">
        <div><p>Enroll or promote students across sessions while keeping history.</p></div>
        <div class="btn-group">
          <button class="btn btn-primary" id="btn-enroll">+ Enroll Student</button>
          <button class="btn btn-secondary" id="btn-promote">Promote Student</button>
        </div>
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
      const rows = await Utils.api(window.api.enrollments.list, { session_id });
      document.getElementById('list').innerHTML = Utils.table(
        [
          { key: 'student_code', label: 'Student ID' },
          { key: 'student_name', label: 'Name' },
          { key: 'session_name', label: 'Session' },
          { key: 'class_name', label: 'Class' },
          { key: 'enrollment_date', label: 'Date' },
          { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
        ],
        rows,
        (r) => `<button class="btn btn-ghost btn-sm" data-hist="${r.student_id}">History</button>`
      );
      root.querySelectorAll('[data-hist]').forEach((b) => {
        b.onclick = async () => {
          const hist = await Utils.api(window.api.enrollments.history, Number(b.dataset.hist));
          Components.openModal({
            title: 'Enrollment History',
            body: Utils.table([
              { key: 'session_name', label: 'Session' },
              { key: 'class_name', label: 'Class' },
              { key: 'enrollment_date', label: 'Date' },
              { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
            ], hist),
            footer: `<button class="btn btn-secondary" onclick="document.getElementById('modal-root').innerHTML=''">Close</button>`
          });
        };
      });
    };

    const enrollModal = (promote = false) => {
      const modal = Components.openModal({
        title: promote ? 'Promote Student' : 'Enroll Student',
        body: `
          <div class="form-group"><label>Student <span class="req">*</span></label>
            <select id="f-stu">${Utils.optionList(students, 'id', (s) => `${s.student_code} — ${s.student_name}`)}</select></div>
          <div class="form-row">
            <div class="form-group"><label>${promote ? 'New ' : ''}Session <span class="req">*</span></label>
              <select id="f-sid">${Utils.optionList(sessions, 'id', 'session_name')}</select></div>
            <div class="form-group"><label>${promote ? 'New ' : ''}Class <span class="req">*</span></label>
              <select id="f-cid"></select></div>
          </div>
          <div class="form-group"><label>Date</label>
            <input id="f-date" type="date" value="${Utils.today()}" /></div>
        `,
        footer: `<button class="btn btn-secondary" id="f-cancel">Cancel</button>
                 <button class="btn btn-primary" id="f-save">${promote ? 'Promote' : 'Enroll'}</button>`
      });
      const sid = modal.el.querySelector('#f-sid');
      const cid = modal.el.querySelector('#f-cid');
      const loadCls = async () => {
        const cls = await Utils.api(window.api.classes.list, { session_id: sid.value });
        cid.innerHTML = Utils.optionList(cls, 'id', 'class_name');
      };
      sid.onchange = loadCls;
      loadCls();
      modal.el.querySelector('#f-cancel').onclick = modal.close;
      modal.el.querySelector('#f-save').onclick = async () => {
        const data = {
          student_id: Number(modal.el.querySelector('#f-stu').value),
          enrollment_date: modal.el.querySelector('#f-date').value
        };
        try {
          if (promote) {
            await Utils.api(window.api.enrollments.promote, {
              ...data,
              new_session_id: Number(sid.value),
              new_class_id: Number(cid.value)
            });
          } else {
            await Utils.api(window.api.enrollments.create, {
              ...data,
              session_id: Number(sid.value),
              class_id: Number(cid.value)
            });
          }
          Utils.toast(promote ? 'Student promoted' : 'Student enrolled');
          modal.close();
          load();
        } catch (e) { Utils.toast(e.message, 'error'); }
      };
    };

    root.querySelector('#btn-enroll').onclick = () => enrollModal(false);
    root.querySelector('#btn-promote').onclick = () => enrollModal(true);
    root.querySelector('#btn-filter').onclick = load;
    await load();
  }
};
