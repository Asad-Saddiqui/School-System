Pages.students = {
  title: 'Students',
  async render(root) {
    const sessions = await Utils.api(window.api.sessions.list);
    root.innerHTML = `
      <div class="page-header">
        <div><p>Search, filter and manage student records.</p></div>
        <div class="btn-group">
          <button class="btn btn-primary" id="btn-add">+ Add Student</button>
          <button class="btn btn-secondary" id="btn-challan">Generate Active Challans</button>
        </div>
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
          <div class="form-group"><label>Month</label>
            <select id="f-month">${[1,2,3,4,5,6,7,8,9,10,11,12].map((m) => `<option value="${m}" ${m === new Date().getMonth()+1 ? 'selected' : ''}>${Utils.monthName(m)}</option>`).join('')}</select></div>
          <div class="form-group"><label>Year</label>
            <input id="f-year" type="number" value="${new Date().getFullYear()}" /></div>
          <div class="form-group"><label>Due Date</label>
            <input id="f-due" type="date" value="${Utils.today()}" /></div>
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
        (r) => `<button class="btn btn-ghost btn-sm" data-edit="${r.id}">Edit</button>
          ${App.canManageFees() ? `<button class="btn btn-secondary btn-sm" data-pending="${r.id}">Add Previous / Pending Fee</button>` : ''}`
      );
      root.querySelectorAll('[data-edit]').forEach((b) => {
        b.onclick = async () => {
          const st = await Utils.api(window.api.students.get, Number(b.dataset.edit));
          openForm(st);
        };
      });
      root.querySelectorAll('[data-pending]').forEach((b) => {
        b.onclick = async () => {
          try {
            const st = await Utils.api(window.api.students.get, Number(b.dataset.pending));
            const now = new Date();
            now.setDate(1);
            now.setMonth(now.getMonth() - 1);
            const modal = Components.openModal({
              title: `Add Previous / Pending Fee - ${st.student_name}`,
              body: `<p>Enter only the unpaid amount for this student and month. If a voucher already exists, check its remaining balance instead.</p>
                <div class="form-group"><label>Session</label><select id="pf-session">${Utils.optionList(sessions, 'id', 'session_name', st.enrollment?.session_id)}</select></div>
                <div class="form-row">
                  <div class="form-group"><label>Month</label><select id="pf-month">${Array.from({length:12}, (_,i) => `<option value="${i+1}" ${i === now.getMonth() ? 'selected' : ''}>${Utils.monthName(i+1)}</option>`).join('')}</select></div>
                  <div class="form-group"><label>Year</label><input id="pf-year" type="number" min="1900" max="9999" value="${now.getFullYear()}" /></div>
                </div>
                <div class="form-group"><label>Pending Amount (Rs.)</label><input id="pf-amount" type="number" min="0.01" step="0.01" /></div>
                <div class="form-group"><label>Due Date</label><input id="pf-due" type="date" value="${Utils.today()}" /></div>`,
              footer: `<button class="btn btn-secondary" id="pf-cancel">Cancel</button><button class="btn btn-primary" id="pf-save">Add Pending Fee</button>`
            });
            modal.el.querySelector('#pf-cancel').onclick = () => modal.close();
            modal.el.querySelector('#pf-save').onclick = async () => {
              const save = modal.el.querySelector('#pf-save');
              save.disabled = true;
              try {
                const value = (id) => modal.el.querySelector(id).value;
                await Utils.api(window.api.vouchers.addPending, {
                  student_id: st.id, session_id: Number(value('#pf-session')),
                  month: Number(value('#pf-month')), year: Number(value('#pf-year')),
                  amount: Number(value('#pf-amount')), due_date: value('#pf-due')
                });
                modal.close();
                Utils.toast('Pending fee added. View it in Monthly Vouchers or Collection.');
              } catch (e) { Utils.toast(e.message, 'error'); save.disabled = false; }
            };
          } catch (e) { Utils.toast(e.message, 'error'); }
        };
      });
    };

    const openForm = async (row) => {
      const guardiansList = await Utils.api(window.api.guardians.list, { status: 'Active' });
      const nextCode = row ? row.student_code : await Utils.api(window.api.students.nextId);
      const classes = await Utils.api(window.api.classes.list, {
        session_id: row?.enrollment?.session_id || sessions.find((s) => s.status === 'Active')?.id
      });
      const selectedGuardian = row?.guardian || null;

      const fillGuardianFields = (guardianId, modalEl) => {
        const guardian = guardiansList.find((g) => Number(g.id) === Number(guardianId));
        if (!guardian) {
          modalEl.querySelector('#f-g-name').value = '';
          modalEl.querySelector('#f-g-relation').value = 'Father';
          modalEl.querySelector('#f-g-phone').value = '';
          modalEl.querySelector('#f-g-alt-phone').value = '';
          modalEl.querySelector('#f-g-email').value = '';
          modalEl.querySelector('#f-g-cnic').value = '';
          modalEl.querySelector('#f-g-profession').value = '';
          modalEl.querySelector('#f-g-status').value = 'Active';
          modalEl.querySelector('#f-g-address').value = '';
          return;
        }
        modalEl.querySelector('#f-g-name').value = guardian.guardian_name || '';
        modalEl.querySelector('#f-g-relation').value = guardian.relation_to_student || 'Father';
        modalEl.querySelector('#f-g-phone').value = guardian.phone || '';
        modalEl.querySelector('#f-g-alt-phone').value = guardian.alternate_phone || '';
        modalEl.querySelector('#f-g-email').value = guardian.email || '';
        modalEl.querySelector('#f-g-cnic').value = guardian.cnic || '';
        modalEl.querySelector('#f-g-profession').value = guardian.profession || '';
        modalEl.querySelector('#f-g-status').value = guardian.status || 'Active';
        modalEl.querySelector('#f-g-address').value = guardian.address || '';
      };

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
          },
          {
            label: 'Guardian',
            content: `
              <div class="form-row cols-2">
                <div class="form-group"><label>Existing Guardian</label>
                  <select id="f-gid">
                    <option value="">Create new guardian</option>
                    ${Utils.optionList(guardiansList, 'id', (g) => `${g.guardian_name} — ${g.phone || 'No phone'}`, selectedGuardian?.id)}
                  </select>
                </div>
                <div class="form-group"><label>Relation to Student</label>
                  <input id="f-g-relation" value="${Utils.esc(selectedGuardian?.relation_to_student || 'Father')}" /></div>
              </div>
              <div class="form-row cols-2">
                <div class="form-group"><label>Guardian Name <span class="req">*</span></label>
                  <input id="f-g-name" value="${Utils.esc(selectedGuardian?.guardian_name || '')}" /></div>
                <div class="form-group"><label>Guardian Phone</label>
                  <input id="f-g-phone" value="${Utils.esc(selectedGuardian?.phone || '')}" /></div>
              </div>
              <div class="form-row cols-2">
                <div class="form-group"><label>Alternate Phone</label>
                  <input id="f-g-alt-phone" value="${Utils.esc(selectedGuardian?.alternate_phone || '')}" /></div>
                <div class="form-group"><label>Email</label>
                  <input id="f-g-email" type="email" value="${Utils.esc(selectedGuardian?.email || '')}" /></div>
              </div>
              <div class="form-row cols-2">
                <div class="form-group"><label>CNIC</label>
                  <input id="f-g-cnic" value="${Utils.esc(selectedGuardian?.cnic || '')}" /></div>
                <div class="form-group"><label>Profession</label>
                  <input id="f-g-profession" value="${Utils.esc(selectedGuardian?.profession || '')}" /></div>
              </div>
              <div class="form-row cols-2">
                <div class="form-group"><label>Guardian Status</label>
                  <select id="f-g-status">
                    <option ${selectedGuardian?.status !== 'Inactive' ? 'selected' : ''}>Active</option>
                    <option ${selectedGuardian?.status === 'Inactive' ? 'selected' : ''}>Inactive</option>
                  </select>
                </div>
                <div class="form-group"><label>Guardian Address</label>
                  <textarea id="f-g-address">${Utils.esc(selectedGuardian?.address || '')}</textarea>
                </div>
              </div>
            `
          }
        ],
        footer: `<button class="btn btn-secondary" id="f-cancel">Cancel</button>
                 <button class="btn btn-primary" id="f-save">Save</button>`
      });

      const sidEl = modal.el.querySelector('#f-sid');
      const cidEl = modal.el.querySelector('#f-cid');
      const guardianSelect = modal.el.querySelector('#f-gid');
      sidEl.onchange = async () => {
        const cls = await Utils.api(window.api.classes.list, { session_id: sidEl.value });
        cidEl.innerHTML = Utils.optionList(cls, 'id', 'class_name');
      };
      guardianSelect.onchange = () => {
        fillGuardianFields(guardianSelect.value, modal.el);
      };
      if (selectedGuardian) {
        guardianSelect.value = String(selectedGuardian.id || '');
        fillGuardianFields(guardianSelect.value, modal.el);
      }

      modal.el.querySelector('#f-cancel').onclick = modal.close;
      modal.el.querySelector('#f-save').onclick = async () => {
        const guardian = {
          guardian_id: modal.el.querySelector('#f-gid').value ? Number(modal.el.querySelector('#f-gid').value) : null,
          guardian_name: modal.el.querySelector('#f-g-name').value.trim(),
          relation_to_student: modal.el.querySelector('#f-g-relation').value.trim() || 'Father',
          phone: modal.el.querySelector('#f-g-phone').value.trim() || null,
          alternate_phone: modal.el.querySelector('#f-g-alt-phone').value.trim() || null,
          email: modal.el.querySelector('#f-g-email').value.trim() || null,
          cnic: modal.el.querySelector('#f-g-cnic').value.trim() || null,
          profession: modal.el.querySelector('#f-g-profession').value.trim() || null,
          address: modal.el.querySelector('#f-g-address').value.trim() || null,
          status: modal.el.querySelector('#f-g-status').value
        };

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
          remarks: modal.el.querySelector('#f-remarks').value.trim() || null,
          guardian
        };
        if (!data.student_name || !data.father_name || !data.admission_date || !data.session_id || !data.class_id) {
          Utils.toast('Please fill required fields', 'error'); return;
        }
        if (!guardian.guardian_name) {
          Utils.toast('Guardian name is required', 'error'); return;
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
    root.querySelector('#btn-challan').onclick = async () => {
      const payload = {
        session_id: Number(document.getElementById('f-session').value) || undefined,
        class_id: Number(document.getElementById('f-class').value) || undefined,
        month: Number(document.getElementById('f-month').value),
        year: Number(document.getElementById('f-year').value),
        due_date: document.getElementById('f-due').value
      };

      if (!payload.session_id) {
        Utils.toast('Please select a session before generating challans', 'error');
        return;
      }
      if (!payload.due_date || !payload.month || !payload.year) {
        Utils.toast('Please select month, year and due date', 'error');
        return;
      }

      try {
        const preview = await Utils.api(window.api.vouchers.previewGenerate, payload);
        if (preview.new_vouchers === 0) {
          Utils.toast('No active student challans are due for this selection', 'warning');
          return;
        }

        if (!Utils.confirmDialog(`Generate ${preview.new_vouchers} challans for active students in ${Utils.monthName(payload.month)} ${payload.year}?`)) {
          return;
        }

        const res = await Utils.api(window.api.vouchers.generate, payload);
        Utils.toast(`Generated ${res.count} challans`);
        if (Utils.confirmDialog('Print these challans now?')) {
          await Challan.printBatch({
            session_id: payload.session_id,
            class_id: payload.class_id,
            month: payload.month,
            year: payload.year
          });
        }
      } catch (e) {
        Utils.toast(e.message, 'error');
      }
    };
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

Pages.guardians = {
  title: 'Guardians',
  async render(root) {
    root.innerHTML = `
      <div class="page-header">
        <div><p>Manage guardians and link them to students.</p></div>
        <button class="btn btn-primary" id="btn-add">+ Add Guardian</button>
      </div>
      <div class="panel">
        <div class="filter-bar">
          <div class="form-group grow"><label>Search</label>
            <input id="f-q" placeholder="Name, phone, CNIC" /></div>
          <div class="form-group"><label>Status</label>
            <select id="f-status"><option value="">All</option><option>Active</option><option>Inactive</option></select></div>
          <button class="btn btn-primary" id="btn-search">Search</button>
          <button class="btn btn-secondary" id="btn-reset">Reset</button>
        </div>
      </div>
      <div id="list"></div>
    `;

    const load = async () => {
      const filters = {
        q: document.getElementById('f-q').value.trim() || undefined,
        status: document.getElementById('f-status').value || undefined
      };
      const rows = await Utils.api(window.api.guardians.list, filters);
      document.getElementById('list').innerHTML = Utils.table([
        { key: 'guardian_name', label: 'Guardian' },
        { key: 'relation_to_student', label: 'Relation' },
        { key: 'phone', label: 'Phone' },
        { key: 'cnic', label: 'CNIC' },
        { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) },
        { key: 'student_count', label: 'Students' }
      ], rows.map((r) => ({ ...r, student_count: r.student_count || r.students?.length || 0 })), (r) => `
        <div class="btn-group compact">
          <button class="btn btn-ghost btn-sm" data-edit="${r.id}">Edit</button>
          <button class="btn btn-secondary btn-sm" data-students="${r.id}">Students</button>
        </div>
      `);

      root.querySelectorAll('[data-edit]').forEach((b) => {
        b.onclick = async () => {
          const row = await Utils.api(window.api.guardians.get, Number(b.dataset.edit));
          openForm(row);
        };
      });

      root.querySelectorAll('[data-students]').forEach((b) => {
        b.onclick = async () => {
          const row = await Utils.api(window.api.guardians.get, Number(b.dataset.students));
          openStudentsModal(row);
        };
      });
    };

    const openStudentsModal = async (row) => {
      const guardian = row || await Utils.api(window.api.guardians.get, Number(row?.id));
      const students = [...new Map((guardian.students || []).map((student) => [
        Number(student.student_id),
        student
      ])).values()];
      const modal = Components.openModal({
        title: `${guardian.guardian_name} — Linked Students`,
        wide: true,
        body: `
          <div class="form-row cols-3">
            <div class="form-group"><label>Month</label>
              <select id="g-month">${[1,2,3,4,5,6,7,8,9,10,11,12].map((m) => `<option value="${m}" ${m === new Date().getMonth()+1 ? 'selected' : ''}>${Utils.monthName(m)}</option>`).join('')}</select></div>
            <div class="form-group"><label>Year</label>
              <input id="g-year" type="number" value="${new Date().getFullYear()}" /></div>
            <div class="form-group"><label>Due Date</label>
              <input id="g-due" type="date" value="${Utils.today()}" /></div>
          </div>
          <div class="panel" style="margin-top:12px">
            <div id="guardian-students-list"></div>
          </div>
        `,
        footer: `<button class="btn btn-secondary" id="g-close">Close</button>
                 <button class="btn btn-primary" id="g-print">Print Combined Challan</button>`
      });

      const renderLinks = () => {
        const list = students.length ? Utils.table([
          { key: 'student_code', label: 'Student ID' },
          { key: 'student_name', label: 'Student Name' },
          { key: 'session_name', label: 'Session' },
          { key: 'class_name', label: 'Class' },
          { key: 'relation_to_student', label: 'Relation' }
        ], students) : Utils.empty('No students linked to this guardian');
        modal.el.querySelector('#guardian-students-list').innerHTML = list;
      };

      renderLinks();

      modal.el.querySelector('#g-close').onclick = modal.close;
      modal.el.querySelector('#g-print').onclick = async () => {
        if (!students.length) {
          Utils.toast('No linked students found', 'warning');
          return;
        }

        const month = Number(modal.el.querySelector('#g-month').value);
        const year = Number(modal.el.querySelector('#g-year').value);
        if (!month || !year) {
          Utils.toast('Please choose month and year', 'error');
          return;
        }

        try {
          const challans = [];
          for (const student of students) {
            const rows = await Utils.api(window.api.vouchers.list, {
              student_id: Number(student.student_id || student.id),
              month,
              year
            });
            for (const voucher of rows) {
              challans.push(await Utils.api(window.api.vouchers.challan, Number(voucher.id)));
            }
          }

          if (!challans.length) {
            Utils.toast('No challans found for these linked students in the selected month/year', 'warning');
            return;
          }

          const guardianChallan = Challan.combineForGuardian(challans, guardian);
          await Challan.openPrint(guardianChallan);
        } catch (e) {
          Utils.toast(e.message, 'error');
        }
      };
    };

    const openForm = async (row) => {
      const modal = Components.openModal({
        title: row ? 'Edit Guardian' : 'Add Guardian',
        body: `
          <div class="form-row cols-2">
            <div class="form-group"><label>Guardian Name <span class="req">*</span></label>
              <input id="f-name" value="${Utils.esc(row?.guardian_name || '')}" /></div>
            <div class="form-group"><label>Relation to Student</label>
              <input id="f-relation" value="${Utils.esc(row?.relation_to_student || 'Father')}" /></div>
          </div>
          <div class="form-row cols-2">
            <div class="form-group"><label>Phone</label>
              <input id="f-phone" value="${Utils.esc(row?.phone || '')}" /></div>
            <div class="form-group"><label>Alternate Phone</label>
              <input id="f-alt-phone" value="${Utils.esc(row?.alternate_phone || '')}" /></div>
          </div>
          <div class="form-row cols-2">
            <div class="form-group"><label>Email</label>
              <input id="f-email" type="email" value="${Utils.esc(row?.email || '')}" /></div>
            <div class="form-group"><label>CNIC</label>
              <input id="f-cnic" value="${Utils.esc(row?.cnic || '')}" /></div>
          </div>
          <div class="form-row cols-2">
            <div class="form-group"><label>Profession</label>
              <input id="f-profession" value="${Utils.esc(row?.profession || '')}" /></div>
            <div class="form-group"><label>Status</label>
              <select id="f-status">
                <option ${row?.status !== 'Inactive' ? 'selected' : ''}>Active</option>
                <option ${row?.status === 'Inactive' ? 'selected' : ''}>Inactive</option>
              </select></div>
          </div>
          <div class="form-group"><label>Address</label>
            <textarea id="f-address">${Utils.esc(row?.address || '')}</textarea></div>
        `,
        footer: `<button class="btn btn-secondary" id="f-cancel">Cancel</button>
                 <button class="btn btn-primary" id="f-save">Save</button>`
      });

      modal.el.querySelector('#f-cancel').onclick = modal.close;
      modal.el.querySelector('#f-save').onclick = async () => {
        const payload = {
          id: row?.id,
          guardian_name: modal.el.querySelector('#f-name').value.trim(),
          relation_to_student: modal.el.querySelector('#f-relation').value.trim() || 'Father',
          phone: modal.el.querySelector('#f-phone').value.trim() || null,
          alternate_phone: modal.el.querySelector('#f-alt-phone').value.trim() || null,
          email: modal.el.querySelector('#f-email').value.trim() || null,
          cnic: modal.el.querySelector('#f-cnic').value.trim() || null,
          profession: modal.el.querySelector('#f-profession').value.trim() || null,
          address: modal.el.querySelector('#f-address').value.trim() || null,
          status: modal.el.querySelector('#f-status').value
        };

        if (!payload.guardian_name) {
          Utils.toast('Guardian name is required', 'error');
          return;
        }

        try {
          if (row) await Utils.api(window.api.guardians.update, payload);
          else await Utils.api(window.api.guardians.create, payload);
          Utils.toast('Guardian saved');
          modal.close();
          load();
        } catch (e) {
          Utils.toast(e.message, 'error');
        }
      };
    };

    root.querySelector('#btn-add').onclick = () => openForm(null);
    root.querySelector('#btn-search').onclick = load;
    root.querySelector('#btn-reset').onclick = () => {
      document.getElementById('f-q').value = '';
      document.getElementById('f-status').value = '';
      load();
    };
    load();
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
