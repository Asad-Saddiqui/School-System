const StudentUi = {
  kv(label, val) {
    return `
      <div class="preview-k">${Utils.esc(label)}</div>
      <div class="preview-v">${val ? Utils.esc(val) : '<span class="muted">—</span>'}</div>
    `;
  },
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
  async openPromoteModal(student, onDone) {
    try {
      const [sessions, history] = await Promise.all([
        Utils.api(window.api.sessions.list),
        Utils.api(window.api.enrollments.history, Number(student.id))
      ]);
      const enrolledSessionIds = new Set((history || []).map((h) => Number(h.session_id)));
      const availableSessions = (sessions || []).filter((s) => !enrolledSessionIds.has(Number(s.id)));
      const defaultSession = availableSessions.find((s) => s.status === 'Active') || availableSessions[0];
      const currentLabel = student.class_name
        ? `${student.class_name}${student.session_name ? ` · ${student.session_name}` : ''}`
        : 'No active enrollment';

      const modal = Components.openModal({
        title: `Promote Student — ${student.student_code}`,
        body: `
          <div class="preview-hero">
            <div class="preview-hero-main">
              <span class="code-pill">${Utils.esc(student.student_code)}</span>
              <h4>${Utils.esc(student.student_name)}</h4>
              <p>Father: ${Utils.esc(student.father_name || '—')}</p>
            </div>
            <div class="preview-hero-meta">
              <span class="badge badge-info">Current</span>
              <span class="cell-sub">${Utils.esc(currentLabel)}</span>
            </div>
          </div>
          ${availableSessions.length ? `
            <div class="form-row">
              <div class="form-group"><label>New Session <span class="req">*</span></label>
                <select id="pm-sid">${Utils.optionList(availableSessions, 'id', 'session_name', defaultSession?.id)}</select></div>
              <div class="form-group"><label>New Class <span class="req">*</span></label>
                <select id="pm-cid"></select></div>
            </div>
            <div id="pm-cls-warn" class="alert alert-warning hidden" style="margin-top:12px">
              No active classes found in this session. Create classes under Academic → Classes first.
            </div>
            <div class="form-group" style="margin-top:14px"><label>Promotion Date <span class="req">*</span></label>
              <input id="pm-date" type="date" value="${Utils.today()}" /></div>
          ` : `
            <div class="alert alert-warning">
              <strong>No target session available.</strong>
              <p style="margin:6px 0 0">This student is already enrolled in all existing academic sessions. Create a new session under Academic → Sessions first.</p>
            </div>
          `}
        `,
        footer: `
          <button class="btn btn-secondary" id="pm-cancel">Cancel</button>
          <button class="btn btn-primary" id="pm-save" ${availableSessions.length ? '' : 'disabled'}>Promote Student</button>
        `
      });

      modal.el.querySelector('#pm-cancel').onclick = modal.close;
      if (!availableSessions.length) return;

      const sid = modal.el.querySelector('#pm-sid');
      const cid = modal.el.querySelector('#pm-cid');
      const saveBtn = modal.el.querySelector('#pm-save');
      const warnEl = modal.el.querySelector('#pm-cls-warn');

      const loadCls = async () => {
        const cls = await Utils.api(window.api.classes.list, { session_id: sid.value, status: 'Active' });
        cid.innerHTML = Utils.optionList(cls, 'id', 'class_name');
        const empty = !cls.length;
        warnEl.classList.toggle('hidden', !empty);
        saveBtn.disabled = empty;
      };
      sid.onchange = loadCls;
      await loadCls();

      saveBtn.onclick = async () => {
        const dateVal = modal.el.querySelector('#pm-date').value;
        if (!sid.value || !cid.value || !dateVal) {
          Utils.toast('Please select new session, class and date', 'error');
          return;
        }
        saveBtn.disabled = true;
        try {
          await Utils.api(window.api.enrollments.promote, {
            student_id: Number(student.id),
            new_session_id: Number(sid.value),
            new_class_id: Number(cid.value),
            enrollment_date: dateVal
          });
          Utils.toast(`${student.student_name} promoted`);
          modal.close();
          if (typeof onDone === 'function') await onDone();
        } catch (e) {
          Utils.toast(e.message, 'error');
          saveBtn.disabled = false;
        }
      };
    } catch (e) {
      Utils.toast(e.message, 'error');
    }
  }
};

Pages.students = {
  title: 'Students',
  async render(root) {
    // Keep challan-generation logic preserved in code while hiding it from Students UI/UX
    const SHOW_STUDENTS_CHALLAN = false;
    const hideChallanAttr = SHOW_STUDENTS_CHALLAN ? '' : 'hidden';
    const hideChallanCls = SHOW_STUDENTS_CHALLAN ? '' : ' hidden';
    const sessions = await Utils.api(window.api.sessions.list);
    root.innerHTML = `
      <div class="page-header">
        <div><p>Search, filter and manage student records.</p></div>
        <div class="btn-group">
          <button class="btn btn-primary" id="btn-add">+ Add Student</button>
          <button class="btn btn-secondary${hideChallanCls}" id="btn-challan" ${hideChallanAttr}>Generate Active Challans</button>
        </div>
      </div>
      <div class="panel">
        <div class="filter-bar">
          <div class="form-group grow"><label>Search</label>
            <input id="f-q" placeholder="ID, student, father, guardian, phone" /></div>
          <div class="form-group"><label>Session</label>
            <select id="f-session"><option value="">All</option>${Utils.optionList(sessions, 'id', 'session_name')}</select></div>
          <div class="form-group"><label>Class</label>
            <select id="f-class"><option value="">All</option></select></div>
          <div class="form-group"><label>Status</label>
            <select id="f-status"><option value="">All</option><option>Active</option><option>Inactive</option></select></div>
          <div class="form-group${hideChallanCls}" id="f-month-wrap" ${hideChallanAttr}><label>Month</label>
            <select id="f-month"></select></div>
          <div class="form-group${hideChallanCls}" id="f-due-wrap" ${hideChallanAttr}><label>Due Date</label>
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
    const fMonth = document.getElementById('f-month');
    const refreshMonths = () => {
      const sid = document.getElementById('f-session').value;
      const s = sid ? sessions.find((x) => String(x.id) === String(sid)) : sessions;
      fMonth.innerHTML = Utils.monthOptions(s, fMonth.value);
    };
    refreshMonths();
    document.getElementById('f-session').onchange = () => { refreshClasses(); refreshMonths(); };

    const openPendingModal = async (studentId) => {
      try {
        const st = await Utils.api(window.api.students.get, studentId);
        const now = new Date();
        now.setDate(1);
        now.setMonth(now.getMonth() - 1);
        const modal = Components.openModal({
          title: `Add Previous / Pending Fee - ${st.student_name}`,
          body: `<p>Enter only the unpaid amount for this student and month. If a voucher already exists, check its remaining balance instead.</p>
            <div class="form-group"><label>Session</label><select id="pf-session">${Utils.optionList(sessions, 'id', 'session_name', st.enrollment?.session_id)}</select></div>
            <div class="form-group"><label>Month</label><select id="pf-month"></select></div>
            <div class="form-group"><label>Pending Amount (Rs.)</label><input id="pf-amount" type="number" min="0.01" step="0.01" /></div>
            <div class="form-group"><label>Due Date</label><input id="pf-due" type="date" value="${Utils.today()}" /></div>`,
          footer: `<button class="btn btn-secondary" id="pf-cancel">Cancel</button><button class="btn btn-primary" id="pf-save">Add Pending Fee</button>`
        });
        const pfSession = modal.el.querySelector('#pf-session');
        const pfMonth = modal.el.querySelector('#pf-month');
        const pfPrev = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const refreshPfMonths = (sel) => {
          const s = sessions.find((x) => String(x.id) === String(pfSession.value));
          pfMonth.innerHTML = Utils.monthOptions(s, sel);
        };
        refreshPfMonths(pfPrev);
        pfSession.onchange = () => refreshPfMonths(pfMonth.value);
        modal.el.querySelector('#pf-cancel').onclick = () => modal.close();
        modal.el.querySelector('#pf-save').onclick = async () => {
          const save = modal.el.querySelector('#pf-save');
          save.disabled = true;
          try {
            const value = (id) => modal.el.querySelector(id).value;
            await Utils.api(window.api.vouchers.addPending, {
              student_id: st.id, session_id: Number(value('#pf-session')),
              month: Utils.parseYM(value('#pf-month')).month, year: Utils.parseYM(value('#pf-month')).year,
              amount: Number(value('#pf-amount')), due_date: value('#pf-due')
            });
            modal.close();
            Utils.toast('Pending fee added. View it in Monthly Vouchers or Collection.');
          } catch (e) { Utils.toast(e.message, 'error'); save.disabled = false; }
        };
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    const openPreview = async (studentId) => {
      try {
        const [st, history, ledgerData, studentVouchers] = await Promise.all([
          Utils.api(window.api.students.get, studentId),
          Utils.api(window.api.enrollments.history, studentId),
          Utils.api(window.api.ledger.get, studentId),
          Utils.api(window.api.vouchers.list, { student_id: studentId })
        ]);
        if (!st) {
          Utils.toast('Student not found', 'error');
          return;
        }
        const g = st.guardian;
        const enr = st.enrollment;
        const sum = ledgerData?.summary || { total_payable: 0, total_paid: 0, outstanding: 0 };
        const activeVouchers = (studentVouchers || []).filter((v) => v.status !== 'Cancelled');
        const kv = StudentUi.kv;

        const modal = Components.openModal({
          title: `Student Preview — ${st.student_code}`,
          wide: true,
          body: `
            <div class="preview-hero">
              <div class="preview-hero-main">
                <span class="code-pill">${Utils.esc(st.student_code)}</span>
                <h4>${Utils.esc(st.student_name)}</h4>
                <p>Father: ${Utils.esc(st.father_name || '—')} · Admitted: ${Utils.esc(st.admission_date || '—')}</p>
              </div>
              <div class="preview-hero-meta">
                ${Utils.statusBadge(st.status)}
                <span class="cell-sub">${enr ? `${Utils.esc(enr.class_name)} · ${Utils.esc(enr.session_name)}` : 'No active enrollment'}</span>
              </div>
            </div>

            <div class="stat-grid">
              <div class="stat-card"><div class="label">Total Payable</div><div class="value">${Utils.money(sum.total_payable)}</div></div>
              <div class="stat-card success"><div class="label">Total Paid</div><div class="value">${Utils.money(sum.total_paid)}</div></div>
              <div class="stat-card danger"><div class="label">Outstanding</div><div class="value">${Utils.money(sum.outstanding)}</div></div>
              <div class="stat-card info"><div class="label">Active Vouchers</div><div class="value">${activeVouchers.length}</div></div>
            </div>

            <div class="preview-grid">
              <div class="preview-card">
                <h5>Personal &amp; Contact</h5>
                <div class="preview-kv">
                  ${kv('Date of Birth', st.date_of_birth)}
                  ${kv('Gender', st.gender)}
                  ${kv('Phone', st.phone)}
                  ${kv('Alt. Phone', st.alternate_phone)}
                  ${kv('Address', st.address)}
                  ${kv('Remarks', st.remarks)}
                </div>
              </div>
              <div class="preview-card">
                <h5>Guardian Details</h5>
                ${g ? `
                  <div class="preview-kv">
                    ${kv('Guardian', g.guardian_name)}
                    ${kv('Relation', g.relation_to_student)}
                    ${kv('Phone', g.phone)}
                    ${kv('Alt. Phone', g.alternate_phone)}
                    ${kv('CNIC', g.cnic)}
                    ${kv('Email', g.email)}
                    ${kv('Profession', g.profession)}
                    ${kv('Address', g.address)}
                  </div>
                ` : '<p class="muted" style="margin:0">No guardian linked to this student.</p>'}
              </div>
            </div>

            <div class="section-title">Enrollment History</div>
            ${history?.length ? Utils.table([
              { key: 'session_name', label: 'Session' },
              { key: 'class_name', label: 'Class' },
              { key: 'enrollment_date', label: 'Date' },
              { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
            ], history) : Utils.empty('No enrollment records')}

            <div class="section-title" style="margin-top:16px">Recent Fee Vouchers</div>
            ${studentVouchers?.length ? Utils.table([
              { key: 'voucher_number', label: 'Voucher #' },
              { key: 'fee_month', label: 'Month', render: (r) => `${Utils.monthName(r.fee_month)} ${r.fee_year}` },
              { key: 'total_payable', label: 'Payable', num: true, render: (r) => Utils.money(r.total_payable) },
              { key: 'paid_amount', label: 'Paid', num: true, render: (r) => Utils.money(r.paid_amount) },
              { key: 'remaining_balance', label: 'Balance', num: true, render: (r) => Utils.money(r.remaining_balance) },
              { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
            ], studentVouchers.slice(0, 6)) : Utils.empty('No vouchers generated yet')}
          `,
          footer: `
            ${App.canPromoteStudents() && st.status === 'Active' ? `<button class="btn btn-secondary" id="pv-promote">Promote</button>` : ''}
            ${App.canManageFees() ? `<button class="btn btn-secondary" id="pv-pending">Add Previous / Pending Fee</button>` : ''}
            <button class="btn btn-primary" id="pv-edit">Edit Student</button>
            <button class="btn btn-ghost" id="pv-close">Close</button>
          `
        });

        modal.el.querySelector('#pv-close').onclick = modal.close;
        modal.el.querySelector('#pv-edit').onclick = () => {
          modal.close();
          openForm(st);
        };
        const pvPromote = modal.el.querySelector('#pv-promote');
        if (pvPromote) {
          pvPromote.onclick = () => {
            modal.close();
            StudentUi.openPromoteModal({
              id: st.id,
              student_code: st.student_code,
              student_name: st.student_name,
              father_name: st.father_name,
              session_id: enr?.session_id,
              session_name: enr?.session_name,
              class_name: enr?.class_name
            }, load);
          };
        }
        const pvPending = modal.el.querySelector('#pv-pending');
        if (pvPending) {
          pvPending.onclick = () => {
            modal.close();
            openPendingModal(st.id);
          };
        }
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    const load = async () => {
      const filters = {
        q: document.getElementById('f-q').value.trim() || undefined,
        session_id: document.getElementById('f-session').value || undefined,
        class_id: document.getElementById('f-class').value || undefined,
        status: document.getElementById('f-status').value || undefined
      };
      lastRows = await Utils.api(window.api.students.search, filters);
      const activeCount = lastRows.filter((r) => r.status === 'Active').length;
      const inactiveCount = lastRows.length - activeCount;
      const summaryHtml = StudentUi.summaryBar(
        lastRows.length,
        'student',
        'students',
        `<span class="badge badge-active">Active: ${activeCount}</span>
         <span class="badge badge-inactive">Inactive: ${inactiveCount}</span>`
      );
      const tableHtml = Utils.table(
        [
          { key: 'student_code', label: 'Student ID', render: (r) => `<span class="code-pill">${Utils.esc(r.student_code)}</span>` },
          {
            key: 'student_name',
            label: 'Student',
            render: (r) => StudentUi.stackedCell(r.student_name, `Father: ${r.father_name || '—'}`)
          },
          {
            key: 'guardian_name',
            label: 'Guardian',
            render: (r) => StudentUi.stackedCell(
              r.guardian_name,
              [r.guardian_relation, r.guardian_phone].filter(Boolean).join(' · ') || 'Linked',
              'Not linked'
            )
          },
          {
            key: 'class_name',
            label: 'Class / Session',
            render: (r) => StudentUi.stackedCell(r.class_name, r.session_name, 'Not enrolled')
          },
          { key: 'phone', label: 'Phone', render: (r) => Utils.esc(r.phone || r.alternate_phone || '—') },
          { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
        ],
        lastRows,
        (r) => `<div class="table-actions">
          <button class="btn btn-secondary btn-sm" data-view="${r.id}">View</button>
          <button class="btn btn-ghost btn-sm" data-edit="${r.id}">Edit</button>
          ${App.canPromoteStudents() && r.status === 'Active' ? `<button class="btn btn-ghost btn-sm" data-promote="${r.id}">Promote</button>` : ''}
          ${App.canManageFees() ? `<button class="btn btn-ghost btn-sm" data-pending="${r.id}" title="Add Previous / Pending Fee">Pending Fee</button>` : ''}
          ${App.canDeleteStudents() ? `<button class="btn btn-danger btn-sm" data-del="${r.id}">Delete</button>` : ''}
        </div>`
      );
      document.getElementById('list').innerHTML = `${summaryHtml}<div class="students-table-wrap">${tableHtml}</div>`;
      root.querySelectorAll('[data-view]').forEach((b) => {
        b.onclick = () => openPreview(Number(b.dataset.view));
      });
      root.querySelectorAll('[data-promote]').forEach((b) => {
        b.onclick = () => {
          const stRow = lastRows.find((x) => x.id === Number(b.dataset.promote));
          if (stRow) StudentUi.openPromoteModal(stRow, load);
        };
      });
      root.querySelectorAll('[data-edit]').forEach((b) => {
        b.onclick = async () => {
          const st = await Utils.api(window.api.students.get, Number(b.dataset.edit));
          openForm(st);
        };
      });
      root.querySelectorAll('[data-del]').forEach((b) => {
        b.onclick = async () => {
          try {
            const summary = await Utils.api(window.api.students.deleteSummary, Number(b.dataset.del));
            const st = summary.student;
            const c = summary.counts;
            const hasFinancials = c.vouchers > 0 || c.payments > 0;
            const blockedForRole = hasFinancials && !App.isAdmin();

            const modal = Components.openModal({
              title: `Delete Student — ${st.student_code}`,
              wide: true,
              body: `
                <div class="alert ${hasFinancials ? 'alert-danger' : 'alert-warning'}">
                  <strong>${blockedForRole
                    ? 'Administrator approval required.'
                    : 'This permanently deletes the student record.'}</strong>
                  <p style="margin:6px 0 0">${blockedForRole
                    ? 'This student has existing fee vouchers or payments. Only an Administrator can permanently delete students with financial history. You can mark the student Inactive via Edit instead.'
                    : hasFinancials
                      ? 'Deleting this student will permanently remove their profile, enrollments, guardian link, discounts, fee assignment entries, fee vouchers, payments, and student ledger entries. Consider marking the student Inactive via Edit if you want to preserve financial records.'
                      : 'Deleting this student will permanently remove their profile, enrollment history, guardian link, discounts, and fee assignment entries.'}</p>
                </div>
                <div class="stat-grid">
                  <div class="stat-card"><div class="label">Student</div><div class="value" style="font-size:1rem">${Utils.esc(st.student_name)}</div></div>
                  <div class="stat-card"><div class="label">Enrollments</div><div class="value">${c.enrollments}</div></div>
                  <div class="stat-card"><div class="label">Fee Vouchers</div><div class="value">${c.vouchers}</div></div>
                  <div class="stat-card"><div class="label">Payments (${c.payments})</div><div class="value">${Utils.money(c.total_paid)}</div></div>
                </div>
              `,
              footer: `<button class="btn btn-secondary" id="del-cancel">Cancel</button>
                       <button class="btn btn-danger" id="del-confirm" ${blockedForRole ? 'disabled' : ''}>Delete Permanently</button>`
            });
            modal.el.querySelector('#del-cancel').onclick = modal.close;
            modal.el.querySelector('#del-confirm').onclick = async () => {
              const btn = modal.el.querySelector('#del-confirm');
              btn.disabled = true;
              try {
                await Utils.api(window.api.students.delete, st.id);
                Utils.toast(`Student ${st.student_code} deleted`);
                modal.close();
                await load();
              } catch (e) {
                Utils.toast(e.message, 'error');
                btn.disabled = false;
              }
            };
          } catch (e) { Utils.toast(e.message, 'error'); }
        };
      });
      root.querySelectorAll('[data-pending]').forEach((b) => {
        b.onclick = () => openPendingModal(Number(b.dataset.pending));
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
      if (!SHOW_STUDENTS_CHALLAN) return;
      const payload = {
        session_id: Number(document.getElementById('f-session').value) || undefined,
        class_id: Number(document.getElementById('f-class').value) || undefined,
        month: Utils.parseYM(fMonth.value).month,
        year: Utils.parseYM(fMonth.value).year,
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
    document.getElementById('f-q').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') load();
    });
    root.querySelector('#btn-reset').onclick = () => {
      document.getElementById('f-q').value = '';
      document.getElementById('f-session').value = '';
      document.getElementById('f-class').innerHTML = '<option value="">All</option>';
      document.getElementById('f-status').value = '';
      load();
    };
    root.querySelector('#btn-export').onclick = () => Utils.exportCsv('students.csv', lastRows, [
      'student_code', 'student_name', 'father_name', 'guardian_name', 'guardian_relation',
      'guardian_phone', 'phone', 'session_name', 'class_name', 'status', 'admission_date'
    ]);
    await load();
  }
};

Pages.guardians = {
  title: 'Guardians',
  async render(root) {
    root.innerHTML = `
      <div class="page-header">
        <div><p>Manage guardians, view complete family profiles, and print combined challans.</p></div>
        <button class="btn btn-primary" id="btn-add">+ Add Guardian</button>
      </div>
      <div class="panel">
        <div class="filter-bar">
          <div class="form-group grow"><label>Search</label>
            <input id="f-q" placeholder="Guardian name, phone, CNIC, profession, student" /></div>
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
    const dedupeStudents = (guardian) => [...new Map((guardian.students || []).map((student) => [
      Number(student.student_id),
      student
    ])).values()];

    const openPreview = async (guardianId) => {
      try {
        const guardian = await Utils.api(window.api.guardians.get, guardianId);
        if (!guardian) {
          Utils.toast('Guardian not found', 'error');
          return;
        }
        const linked = dedupeStudents(guardian);
        const activeLinked = linked.filter((s) => s.student_status === 'Active').length;
        const totalPaid = linked.reduce((sum, s) => sum + Number(s.paid || 0), 0);
        const totalOutstanding = linked.reduce((sum, s) => sum + Number(s.outstanding || 0), 0);
        const kv = StudentUi.kv;

        const modal = Components.openModal({
          title: `Guardian Preview — ${guardian.guardian_name}`,
          wide: true,
          body: `
            <div class="preview-hero">
              <div class="preview-hero-main">
                <span class="code-pill">GRD-${String(guardian.id).padStart(4, '0')}</span>
                <h4>${Utils.esc(guardian.guardian_name)}</h4>
                <p>${Utils.esc([guardian.relation_to_student || 'Guardian', guardian.profession].filter(Boolean).join(' · '))}</p>
              </div>
              <div class="preview-hero-meta">
                ${Utils.statusBadge(guardian.status)}
                <span class="cell-sub">${linked.length} ${linked.length === 1 ? 'linked student' : 'linked students'}</span>
              </div>
            </div>

            <div class="stat-grid">
              <div class="stat-card"><div class="label">Linked Students</div><div class="value">${linked.length}</div></div>
              <div class="stat-card success"><div class="label">Active Students</div><div class="value">${activeLinked}</div></div>
              <div class="stat-card info"><div class="label">Total Paid</div><div class="value">${Utils.money(totalPaid)}</div></div>
              <div class="stat-card danger"><div class="label">Outstanding</div><div class="value">${Utils.money(totalOutstanding)}</div></div>
            </div>

            <div class="preview-grid">
              <div class="preview-card">
                <h5>Contact &amp; Identity</h5>
                <div class="preview-kv">
                  ${kv('Phone', guardian.phone)}
                  ${kv('Alt. Phone', guardian.alternate_phone)}
                  ${kv('Email', guardian.email)}
                  ${kv('CNIC', guardian.cnic)}
                </div>
              </div>
              <div class="preview-card">
                <h5>Profile &amp; Address</h5>
                <div class="preview-kv">
                  ${kv('Relation', guardian.relation_to_student)}
                  ${kv('Profession', guardian.profession)}
                  ${kv('Status', guardian.status)}
                  ${kv('Address', guardian.address)}
                </div>
              </div>
            </div>

            <div class="section-title">Linked Students</div>
            <div class="students-table-wrap">
              ${linked.length ? Utils.table([
                { key: 'student_code', label: 'Student ID', render: (s) => `<span class="code-pill">${Utils.esc(s.student_code)}</span>` },
                {
                  key: 'student_name',
                  label: 'Student',
                  render: (s) => StudentUi.stackedCell(s.student_name, `Father: ${s.father_name || '—'}`)
                },
                {
                  key: 'class_name',
                  label: 'Class / Session',
                  render: (s) => StudentUi.stackedCell(s.class_name, s.session_name, 'Not enrolled')
                },
                { key: 'relation_to_student', label: 'Relation' },
                { key: 'outstanding', label: 'Outstanding', num: true, render: (s) => Utils.money(s.outstanding || 0) },
                { key: 'student_status', label: 'Status', render: (s) => Utils.statusBadge(s.student_status || 'Active') }
              ], linked) : Utils.empty('No students linked to this guardian')}
            </div>
          `,
          footer: `
            <button class="btn btn-secondary" id="gp-challans">Combined Challan</button>
            <button class="btn btn-primary" id="gp-edit">Edit Guardian</button>
            <button class="btn btn-ghost" id="gp-close">Close</button>
          `
        });

        modal.el.querySelector('#gp-close').onclick = modal.close;
        modal.el.querySelector('#gp-edit').onclick = () => {
          modal.close();
          openForm(guardian);
        };
        modal.el.querySelector('#gp-challans').onclick = () => {
          modal.close();
          openStudentsModal(guardian);
        };
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    const load = async () => {
      const filters = {
        q: document.getElementById('f-q').value.trim() || undefined,
        status: document.getElementById('f-status').value || undefined
      };
      lastRows = await Utils.api(window.api.guardians.list, filters);
      const rows = lastRows.map((r) => ({ ...r, student_count: r.student_count || r.students?.length || 0 }));
      const activeCount = rows.filter((r) => r.status === 'Active').length;
      const inactiveCount = rows.length - activeCount;
      const totalLinks = rows.reduce((sum, r) => sum + Number(r.student_count || 0), 0);
      const summaryHtml = StudentUi.summaryBar(
        rows.length,
        'guardian',
        'guardians',
        `<span class="badge badge-active">Active: ${activeCount}</span>
         <span class="badge badge-inactive">Inactive: ${inactiveCount}</span>
         <span class="badge badge-info">Linked Students: ${totalLinks}</span>`
      );
      const tableHtml = Utils.table([
        {
          key: 'guardian_name',
          label: 'Guardian',
          render: (r) => StudentUi.stackedCell(
            r.guardian_name,
            [r.relation_to_student || 'Guardian', r.profession].filter(Boolean).join(' · ')
          )
        },
        {
          key: 'phone',
          label: 'Contact',
          render: (r) => StudentUi.stackedCell(
            r.phone || r.alternate_phone,
            [r.phone && r.alternate_phone ? r.alternate_phone : '', r.email].filter(Boolean).join(' · ') || 'No alt contact',
            'No phone'
          )
        },
        {
          key: 'cnic',
          label: 'CNIC / Address',
          render: (r) => StudentUi.stackedCell(
            r.cnic,
            r.address || 'No address',
            r.address ? 'No CNIC' : '—'
          )
        },
        {
          key: 'student_count',
          label: 'Linked Students',
          render: (r) => r.student_count > 0
            ? `<div class="cell-stack">
                 <span><span class="code-pill">${r.student_count} ${r.student_count === 1 ? 'Student' : 'Students'}</span></span>
                 <span class="cell-sub">${Utils.esc(r.linked_student_names || '')}</span>
               </div>`
            : '<span class="muted">No students</span>'
        },
        { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
      ], rows, (r) => `
        <div class="table-actions">
          <button class="btn btn-secondary btn-sm" data-view="${r.id}">View</button>
          <button class="btn btn-ghost btn-sm" data-edit="${r.id}">Edit</button>
          <button class="btn btn-ghost btn-sm" data-students="${r.id}" title="View Linked Students & Print Combined Challan">Students</button>
        </div>
      `);
      document.getElementById('list').innerHTML = `${summaryHtml}<div class="students-table-wrap">${tableHtml}</div>`;

      root.querySelectorAll('[data-view]').forEach((b) => {
        b.onclick = () => openPreview(Number(b.dataset.view));
      });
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
      const students = dedupeStudents(guardian);
      const allSessions = await Utils.api(window.api.sessions.list);
      const totalOutstanding = students.reduce((sum, s) => sum + Number(s.outstanding || 0), 0);
      const modal = Components.openModal({
        title: `${guardian.guardian_name} — Linked Students`,
        wide: true,
        body: `
          <div class="preview-hero">
            <div class="preview-hero-main">
              <h4>${Utils.esc(guardian.guardian_name)}</h4>
              <p>${Utils.esc([guardian.relation_to_student, guardian.phone, guardian.cnic ? `CNIC: ${guardian.cnic}` : ''].filter(Boolean).join(' · '))}</p>
            </div>
            <div class="preview-hero-meta">
              ${Utils.statusBadge(guardian.status)}
              <span class="cell-sub">Total Outstanding: <strong>${Utils.money(totalOutstanding)}</strong></span>
            </div>
          </div>
          <div class="form-row cols-2">
            <div class="form-group"><label>Month</label>
              <select id="g-month">${Utils.monthOptions(allSessions)}</select></div>
            <div class="form-group"><label>Due Date</label>
              <input id="g-due" type="date" value="${Utils.today()}" /></div>
          </div>
          <div class="students-table-wrap" style="margin-top:12px">
            <div id="guardian-students-list"></div>
          </div>
        `,
        footer: `<button class="btn btn-secondary" id="g-close">Close</button>
                 <button class="btn btn-primary" id="g-print">Print Combined Challan</button>`
      });

      const renderLinks = () => {
        const list = students.length ? Utils.table([
          { key: 'student_code', label: 'Student ID', render: (s) => `<span class="code-pill">${Utils.esc(s.student_code)}</span>` },
          {
            key: 'student_name',
            label: 'Student',
            render: (s) => StudentUi.stackedCell(s.student_name, `Father: ${s.father_name || '—'}`)
          },
          {
            key: 'class_name',
            label: 'Class / Session',
            render: (s) => StudentUi.stackedCell(s.class_name, s.session_name, 'Not enrolled')
          },
          { key: 'relation_to_student', label: 'Relation' },
          { key: 'outstanding', label: 'Outstanding', num: true, render: (s) => Utils.money(s.outstanding || 0) },
          { key: 'student_status', label: 'Status', render: (s) => Utils.statusBadge(s.student_status || 'Active') }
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

        const { month, year } = Utils.parseYM(modal.el.querySelector('#g-month').value);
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
            for (const voucher of rows.filter((v) => v.status !== 'Cancelled')) {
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
    document.getElementById('f-q').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') load();
    });
    root.querySelector('#btn-reset').onclick = () => {
      document.getElementById('f-q').value = '';
      document.getElementById('f-status').value = '';
      load();
    };
    root.querySelector('#btn-export').onclick = () => Utils.exportCsv('guardians.csv', lastRows, [
      'guardian_name', 'relation_to_student', 'phone', 'alternate_phone',
      'email', 'cnic', 'profession', 'address', 'status', 'student_count', 'linked_student_names'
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
        <div><p>Enroll or promote individual students across sessions while keeping full enrollment history.</p></div>
        <div class="btn-group">
          <button class="btn btn-primary" id="btn-enroll">+ Enroll Student</button>
        </div>
      </div>
      <div class="panel">
        <div class="filter-bar">
          <div class="form-group grow"><label>Search</label>
            <input id="f-q" placeholder="Student ID, name, father, guardian, class" /></div>
          <div class="form-group"><label>Session</label>
            <select id="f-session"><option value="">All</option>${Utils.optionList(sessions, 'id', 'session_name')}</select></div>
          <div class="form-group"><label>Class</label>
            <select id="f-class"><option value="">All</option></select></div>
          <div class="form-group"><label>Status</label>
            <select id="f-status"><option value="">All</option>
              <option>Active</option><option>Promoted</option><option>Completed</option><option>Withdrawn</option>
            </select></div>
          <button class="btn btn-primary" id="btn-filter">Filter</button>
          <button class="btn btn-secondary" id="btn-reset">Reset</button>
          <button class="btn btn-secondary" id="btn-export">Export</button>
        </div>
      </div>
      <div id="list"></div>
    `;

    let lastRows = [];
    const classSel = document.getElementById('f-class');
    const refreshClasses = async () => {
      const sid = document.getElementById('f-session').value;
      if (!sid) { classSel.innerHTML = '<option value="">All</option>'; return; }
      const classes = await Utils.api(window.api.classes.list, { session_id: sid });
      classSel.innerHTML = `<option value="">All</option>${Utils.optionList(classes, 'id', 'class_name')}`;
    };
    document.getElementById('f-session').onchange = refreshClasses;

    const load = async () => {
      lastRows = await Utils.api(window.api.enrollments.list, {
        q: document.getElementById('f-q').value.trim() || undefined,
        session_id: document.getElementById('f-session').value || undefined,
        class_id: document.getElementById('f-class').value || undefined,
        status: document.getElementById('f-status').value || undefined
      });
      const activeCount = lastRows.filter((r) => r.status === 'Active').length;
      const promotedCount = lastRows.filter((r) => r.status === 'Promoted').length;
      const otherCount = lastRows.length - activeCount - promotedCount;
      const summaryHtml = StudentUi.summaryBar(
        lastRows.length,
        'enrollment',
        'enrollments',
        `<span class="badge badge-active">Active: ${activeCount}</span>
         <span class="badge badge-info">Promoted: ${promotedCount}</span>
         <span class="badge badge-inactive">Other: ${otherCount}</span>`
      );
      const tableHtml = Utils.table(
        [
          { key: 'student_code', label: 'Student ID', render: (r) => `<span class="code-pill">${Utils.esc(r.student_code)}</span>` },
          {
            key: 'student_name',
            label: 'Student',
            render: (r) => StudentUi.stackedCell(r.student_name, `Father: ${r.father_name || '—'}`)
          },
          {
            key: 'guardian_name',
            label: 'Guardian',
            render: (r) => StudentUi.stackedCell(r.guardian_name, r.guardian_phone || 'Linked', 'Not linked')
          },
          {
            key: 'class_name',
            label: 'Class / Session',
            render: (r) => StudentUi.stackedCell(
              r.class_code ? `${r.class_name} (${r.class_code})` : r.class_name,
              r.session_name
            )
          },
          {
            key: 'enrollment_date',
            label: 'Enrolled',
            render: (r) => StudentUi.stackedCell(r.enrollment_date, r.remarks || '—')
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
          <button class="btn btn-secondary btn-sm" data-hist="${r.student_id}">History</button>
          ${App.canPromoteStudents() && r.status === 'Active' && r.student_status !== 'Inactive'
            ? `<button class="btn btn-primary btn-sm" data-promote="${r.id}">Promote</button>` : ''}
        </div>`
      );
      document.getElementById('list').innerHTML = `${summaryHtml}<div class="students-table-wrap">${tableHtml}</div>`;
      root.querySelectorAll('[data-promote]').forEach((b) => {
        b.onclick = () => {
          const enrRow = lastRows.find((x) => x.id === Number(b.dataset.promote));
          if (!enrRow) return;
          StudentUi.openPromoteModal({
            id: enrRow.student_id,
            student_code: enrRow.student_code,
            student_name: enrRow.student_name,
            father_name: enrRow.father_name,
            session_id: enrRow.session_id,
            session_name: enrRow.session_name,
            class_name: enrRow.class_name
          }, load);
        };
      });
      root.querySelectorAll('[data-hist]').forEach((b) => {
        b.onclick = async () => {
          const hist = await Utils.api(window.api.enrollments.history, Number(b.dataset.hist));
          const first = hist[0] || lastRows.find((r) => Number(r.student_id) === Number(b.dataset.hist)) || {};
          const modal = Components.openModal({
            title: `Enrollment History — ${first.student_name || 'Student'}`,
            wide: true,
            body: `
              <div class="preview-hero">
                <div class="preview-hero-main">
                  ${first.student_code ? `<span class="code-pill">${Utils.esc(first.student_code)}</span>` : ''}
                  <h4>${Utils.esc(first.student_name || 'Student')}</h4>
                  <p>Father: ${Utils.esc(first.father_name || '—')}</p>
                </div>
                <div class="preview-hero-meta">
                  <span class="badge badge-info">${hist.length} ${hist.length === 1 ? 'record' : 'records'}</span>
                </div>
              </div>
              <div class="students-table-wrap">
                ${Utils.table([
                  { key: 'session_name', label: 'Session' },
                  {
                    key: 'class_name',
                    label: 'Class',
                    render: (r) => r.class_code ? `${Utils.esc(r.class_name)} (${Utils.esc(r.class_code)})` : Utils.esc(r.class_name)
                  },
                  { key: 'enrollment_date', label: 'Date' },
                  { key: 'remarks', label: 'Remarks', render: (r) => Utils.esc(r.remarks || '—') },
                  { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
                ], hist)}
              </div>
            `,
            footer: `<button class="btn btn-secondary" id="hist-close">Close</button>`
          });
          modal.el.querySelector('#hist-close').onclick = modal.close;
        };
      });
    };

    const enrollModal = () => {
      const modal = Components.openModal({
        title: 'Enroll Student',
        body: `
          <div class="form-group"><label>Student <span class="req">*</span></label>
            <select id="f-stu">${Utils.optionList(students, 'id', (s) => `${s.student_code} — ${s.student_name}`)}</select></div>
          <div class="form-row">
            <div class="form-group"><label>Session <span class="req">*</span></label>
              <select id="f-sid">${Utils.optionList(sessions, 'id', 'session_name')}</select></div>
            <div class="form-group"><label>Class <span class="req">*</span></label>
              <select id="f-cid"></select></div>
          </div>
          <div class="form-group"><label>Date</label>
            <input id="f-date" type="date" value="${Utils.today()}" /></div>
          <div class="form-group"><label>Remarks</label>
            <input id="f-remarks" placeholder="Optional note" /></div>
        `,
        footer: `<button class="btn btn-secondary" id="f-cancel">Cancel</button>
                 <button class="btn btn-primary" id="f-save">Enroll</button>`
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
        try {
          await Utils.api(window.api.enrollments.create, {
            student_id: Number(modal.el.querySelector('#f-stu').value),
            enrollment_date: modal.el.querySelector('#f-date').value,
            session_id: Number(sid.value),
            class_id: Number(cid.value),
            remarks: modal.el.querySelector('#f-remarks')?.value.trim() || null
          });
          Utils.toast('Student enrolled');
          modal.close();
          load();
        } catch (e) { Utils.toast(e.message, 'error'); }
      };
    };

    root.querySelector('#btn-enroll').onclick = enrollModal;
    root.querySelector('#btn-filter').onclick = load;
    document.getElementById('f-q').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') load();
    });
    root.querySelector('#btn-reset').onclick = () => {
      document.getElementById('f-q').value = '';
      document.getElementById('f-session').value = '';
      document.getElementById('f-class').innerHTML = '<option value="">All</option>';
      document.getElementById('f-status').value = '';
      load();
    };
    root.querySelector('#btn-export').onclick = () => Utils.exportCsv('enrollments.csv', lastRows, [
      'student_code', 'student_name', 'father_name', 'guardian_name', 'guardian_phone',
      'session_name', 'class_name', 'class_code', 'enrollment_date', 'status', 'remarks'
    ]);
    await load();
  }
};
