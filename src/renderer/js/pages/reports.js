Pages.reports = {
  title: 'Reports Center',
  async render(root) {
    const sessions = await Utils.api(window.api.sessions.list);
    root.innerHTML = `
      <div class="page-header"><div><p>All reports are generated dynamically from database records.</p></div></div>
      <div class="panel">
        <div class="form-row cols-4">
          <div class="form-group"><label>Report</label>
            <select id="f-report">
              <optgroup label="Student Reports">
                <option value="stu:by_class">Students by Class</option>
                <option value="stu:by_session">Students by Session</option>
                <option value="stu:active">Active Students</option>
                <option value="stu:inactive">Inactive Students</option>
                <option value="stu:new_admissions">New Admissions</option>
                <option value="stu:enrollment_history">Enrollment History</option>
              </optgroup>
              <optgroup label="Fee Reports">
                <option value="fee:monthly">Monthly Fee Collection</option>
                <option value="fee:class_wise">Class-Wise Fee Report</option>
                <option value="fee:student_fee">Student Fee Report</option>
              </optgroup>
              <optgroup label="Collection Reports">
                <option value="col:daily">Daily Collection</option>
                <option value="col:payment_method">Payment Method Report</option>
              </optgroup>
              <optgroup label="Other">
                <option value="discount">Discount Report</option>
                <option value="class_fin">Class Financial Dashboard</option>
              </optgroup>
            </select>
          </div>
          <div class="form-group"><label>Session</label>
            <select id="f-sid"><option value="">All</option>${Utils.optionList(sessions, 'id', 'session_name')}</select></div>
          <div class="form-group"><label>Class</label>
            <select id="f-cid"><option value="">All</option></select></div>
          <div class="form-group"><label>Year</label>
            <input id="f-year" type="number" placeholder="Optional" /></div>
        </div>
        <div class="form-row cols-4">
          <div class="form-group"><label>Month</label>
            <select id="f-month"><option value="">All</option>
              ${[1,2,3,4,5,6,7,8,9,10,11,12].map((m) => `<option value="${m}">${Utils.monthName(m)}</option>`).join('')}
            </select></div>
          <div class="form-group"><label>From Date</label><input id="f-from" type="date" /></div>
          <div class="form-group"><label>To Date</label><input id="f-to" type="date" /></div>
          <div class="form-group"><label>Payment Method</label>
            <select id="f-method"><option value="">All</option>
              <option>Cash</option><option>Bank</option><option>Online Transfer</option><option>Cheque</option><option>Other</option>
            </select></div>
        </div>
        <div class="btn-group">
          <button class="btn btn-primary" id="btn-run">Generate</button>
          <button class="btn btn-secondary" id="btn-export">Export CSV</button>
        </div>
      </div>
      <div id="summary"></div>
      <div id="result"></div>
    `;

    const sid = document.getElementById('f-sid');
    const cid = document.getElementById('f-cid');
    sid.onchange = async () => {
      if (!sid.value) { cid.innerHTML = '<option value="">All</option>'; return; }
      const cls = await Utils.api(window.api.classes.list, { session_id: sid.value });
      cid.innerHTML = `<option value="">All</option>${Utils.optionList(cls, 'id', 'class_name')}`;
    };

    let lastRows = [];
    let lastCols = [];

    const filters = () => ({
      session_id: sid.value || undefined,
      class_id: cid.value || undefined,
      year: document.getElementById('f-year').value || undefined,
      month: document.getElementById('f-month').value || undefined,
      from_date: document.getElementById('f-from').value || undefined,
      to_date: document.getElementById('f-to').value || undefined,
      payment_method: document.getElementById('f-method').value || undefined
    });

    document.getElementById('btn-run').onclick = async () => {
      const key = document.getElementById('f-report').value;
      const f = filters();
      document.getElementById('summary').innerHTML = '';
      try {
        let rows = [];
        let columns = [];

        if (key.startsWith('stu:')) {
          const type = key.split(':')[1];
          rows = await Utils.api(window.api.reports.students, type, f);
          columns = rows[0] ? Object.keys(rows[0]).map((k) => ({ key: k, label: k.replace(/_/g, ' ') })) : [];
        } else if (key.startsWith('fee:')) {
          const type = key.split(':')[1];
          rows = await Utils.api(window.api.reports.fees, type, f);
          columns = rows[0] ? Object.keys(rows[0]).map((k) => ({
            key: k, label: k.replace(/_/g, ' '),
            num: ['total_fees','total_discounts','total_collected','total_outstanding','gross_fees','discounts','net_fees','collected','outstanding','gross_fee','discount','net_fee','paid'].includes(k),
            render: ['total_fees','total_discounts','total_collected','total_outstanding','gross_fees','discounts','net_fees','collected','outstanding','gross_fee','discount','net_fee','paid'].includes(k)
              ? (r) => Utils.money(r[k]) : undefined
          })) : [];
        } else if (key.startsWith('col:')) {
          const type = key.split(':')[1];
          rows = await Utils.api(window.api.reports.collection, type, f);
          columns = rows[0] ? Object.keys(rows[0]).map((k) => ({
            key: k, label: k.replace(/_/g, ' '),
            num: k !== 'date' && k !== 'payment_method' && k !== 'transactions',
            render: (k !== 'date' && k !== 'payment_method' && k !== 'transactions') ? (r) => Utils.money(r[k]) : undefined
          })) : [];
        } else if (key === 'discount') {
          rows = await Utils.api(window.api.reports.discounts, f);
          columns = [
            { key: 'student_code', label: 'Student ID' },
            { key: 'student_name', label: 'Student' },
            { key: 'class', label: 'Class' },
            { key: 'original_fee', label: 'Original Fee', num: true, render: (r) => Utils.money(r.original_fee) },
            { key: 'discount_type', label: 'Type' },
            { key: 'discount', label: 'Discount', num: true, render: (r) => Utils.money(r.discount) },
            { key: 'net_fee', label: 'Net Fee', num: true, render: (r) => Utils.money(r.net_fee) }
          ];
          const total = rows.reduce((s, r) => s + (Number(r.discount) || 0), 0);
          document.getElementById('summary').innerHTML = `
            <div class="stat-card warning" style="max-width:240px;margin-bottom:14px">
              <div class="label">Total Discounts</div><div class="value">${Utils.money(total)}</div>
            </div>`;
        } else if (key === 'class_fin') {
          if (!f.class_id) { Utils.toast('Select a class for financial dashboard', 'warning'); return; }
          const data = await Utils.api(window.api.reports.classFinancial, f);
          document.getElementById('summary').innerHTML = `
            <div class="stat-grid">
              <div class="stat-card"><div class="label">Students</div><div class="value">${data.summary.total_students}</div></div>
              <div class="stat-card"><div class="label">Gross Fees</div><div class="value">${Utils.money(data.summary.gross_fees)}</div></div>
              <div class="stat-card warning"><div class="label">Discounts</div><div class="value">${Utils.money(data.summary.total_discounts)}</div></div>
              <div class="stat-card"><div class="label">Net Fees</div><div class="value">${Utils.money(data.summary.net_fees)}</div></div>
              <div class="stat-card"><div class="label">Collected</div><div class="value">${Utils.money(data.summary.total_collected)}</div></div>
              <div class="stat-card danger"><div class="label">Outstanding</div><div class="value">${Utils.money(data.summary.total_outstanding)}</div></div>
            </div>`;
          rows = data.students;
          columns = [
            { key: 'student_code', label: 'ID' },
            { key: 'student_name', label: 'Student' },
            { key: 'father_name', label: 'Father' },
            { key: 'gross', label: 'Gross', num: true, render: (r) => Utils.money(r.gross) },
            { key: 'discount', label: 'Discount', num: true, render: (r) => Utils.money(r.discount) },
            { key: 'net', label: 'Net', num: true, render: (r) => Utils.money(r.net) },
            { key: 'paid', label: 'Paid', num: true, render: (r) => Utils.money(r.paid) },
            { key: 'outstanding', label: 'Outstanding', num: true, render: (r) => Utils.money(r.outstanding) }
          ];
        }

        lastRows = rows;
        lastCols = columns.map((c) => c.key);
        document.getElementById('result').innerHTML = Utils.table(columns, rows);
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    document.getElementById('btn-export').onclick = () => {
      Utils.exportCsv('report.csv', lastRows, lastCols);
    };
  }
};

Pages.users = {
  title: 'Users',
  async render(root) {
    root.innerHTML = `
      <div class="page-header">
        <div><p>Role-based user accounts: Administrator, Accountant, Staff.</p></div>
        <button class="btn btn-primary" id="btn-add">+ Add User</button>
      </div>
      <div id="list"></div>
    `;
    const load = async () => {
      try {
        const rows = await Utils.api(window.api.users.list);
        document.getElementById('list').innerHTML = Utils.table(
          [
            { key: 'username', label: 'Username' },
            { key: 'full_name', label: 'Full Name' },
            { key: 'role', label: 'Role' },
            { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) },
            { key: 'created_at', label: 'Created' }
          ],
          rows,
          (r) => `<button class="btn btn-ghost btn-sm" data-edit="${r.id}">Edit</button>`
        );
        root.querySelectorAll('[data-edit]').forEach((b) => {
          b.onclick = () => openForm(rows.find((x) => x.id === Number(b.dataset.edit)));
        });
      } catch (e) {
        document.getElementById('list').innerHTML = `<div class="error-state">${Utils.esc(e.message)}</div>`;
      }
    };
    const openForm = (row) => {
      const modal = Components.openModal({
        title: row ? 'Edit User' : 'Add User',
        body: `
          <div class="form-group"><label>Username <span class="req">*</span></label>
            <input id="f-user" value="${Utils.esc(row?.username || '')}" ${row ? 'readonly' : ''} /></div>
          <div class="form-group"><label>Full Name <span class="req">*</span></label>
            <input id="f-name" value="${Utils.esc(row?.full_name || '')}" /></div>
          <div class="form-group"><label>Role <span class="req">*</span></label>
            <select id="f-role">
              ${['Administrator','Accountant','Staff'].map((r) =>
                `<option ${row?.role===r?'selected':''}>${r}</option>`).join('')}
            </select></div>
          <div class="form-group"><label>Status</label>
            <select id="f-status"><option>Active</option>
              <option ${row?.status==='Inactive'?'selected':''}>Inactive</option></select></div>
          <div class="form-group"><label>${row ? 'New Password (optional)' : 'Password *'}</label>
            <input id="f-pass" type="password" /></div>
        `,
        footer: `<button class="btn btn-secondary" id="f-cancel">Cancel</button>
                 <button class="btn btn-primary" id="f-save">Save</button>`
      });
      modal.el.querySelector('#f-cancel').onclick = modal.close;
      modal.el.querySelector('#f-save').onclick = async () => {
        try {
          const data = {
            username: modal.el.querySelector('#f-user').value.trim(),
            full_name: modal.el.querySelector('#f-name').value.trim(),
            role: modal.el.querySelector('#f-role').value,
            status: modal.el.querySelector('#f-status').value,
            password: modal.el.querySelector('#f-pass').value || undefined
          };
          if (row) await Utils.api(window.api.users.update, { id: row.id, ...data });
          else await Utils.api(window.api.users.create, data);
          Utils.toast('User saved');
          modal.close();
          load();
        } catch (e) { Utils.toast(e.message, 'error'); }
      };
    };
    root.querySelector('#btn-add').onclick = () => openForm(null);
    await load();
  }
};

Pages.settings = {
  title: 'Settings',
  async render(root) {
    let settings = {};
    try { settings = await Utils.api(window.api.settings.get); }
    catch (e) { root.innerHTML = `<div class="error-state">${Utils.esc(e.message)}</div>`; return; }

    root.innerHTML = `
      <div class="page-header"><div><p>Application and financial behavior settings.</p></div></div>
      <div class="settings-split">
        <div class="panel">
          <div class="section-title">School Profile</div>
          <div class="form-group"><label>School Name</label>
            <input id="s-name" value="${Utils.esc(settings.school_name || '')}" /></div>
          <div class="form-group"><label>Currency Symbol</label>
            <input id="s-cur" value="${Utils.esc(settings.currency_symbol || 'Rs.')}" /></div>
          <div class="form-group"><label>Student ID Prefix</label>
            <input id="s-stu" value="${Utils.esc(settings.student_id_prefix || 'STU-')}" /></div>
          <div class="form-group"><label>Voucher Prefix</label>
            <input id="s-vouch" value="${Utils.esc(settings.voucher_prefix || 'FV-')}" /></div>
          <div class="form-row">
            <div class="form-group"><label>Carry Forward Balance</label>
              <select id="s-carry">
                <option value="true" ${settings.carry_forward_balance==='true'?'selected':''}>Enabled</option>
                <option value="false" ${settings.carry_forward_balance!=='true'?'selected':''}>Disabled</option>
              </select></div>
            <div class="form-group"><label>Allow Overpayment</label>
              <select id="s-over">
                <option value="false" ${settings.allow_overpayment!=='true'?'selected':''}>No</option>
                <option value="true" ${settings.allow_overpayment==='true'?'selected':''}>Yes</option>
              </select></div>
          </div>
          <div class="section-title" style="margin-top:8px">Challan / Bank Details</div>
          <div class="form-row">
            <div class="form-group"><label>School Short Code</label>
              <input id="s-scode" value="${Utils.esc(settings.school_short_code || 'SLIT-MZD')}" /></div>
            <div class="form-group"><label>Registration No.</label>
              <input id="s-reg" value="${Utils.esc(settings.school_reg_no || '')}" /></div>
          </div>
          <div class="form-group"><label>School Address</label>
            <input id="s-addr" value="${Utils.esc(settings.school_address || '')}" /></div>
          <div class="form-row">
            <div class="form-group"><label>Phone 1</label>
              <input id="s-ph1" value="${Utils.esc(settings.school_phone || '')}" /></div>
            <div class="form-group"><label>Phone 2</label>
              <input id="s-ph2" value="${Utils.esc(settings.school_phone_2 || '')}" /></div>
          </div>
          <div class="form-group"><label>Bank Name</label>
            <input id="s-bank" value="${Utils.esc(settings.bank_name || '')}" /></div>
          <div class="form-group"><label>Bank Branch</label>
            <input id="s-branch" value="${Utils.esc(settings.bank_branch || '')}" /></div>
          <div class="form-group"><label>Account Title</label>
            <input id="s-acct" value="${Utils.esc(settings.account_title || '')}" /></div>
          <div class="form-group"><label>Account Number</label>
            <input id="s-acno" value="${Utils.esc(settings.account_number || '')}" /></div>
          <div class="form-row">
            <div class="form-group"><label>Late Fee Enabled</label>
              <select id="s-late">
                <option value="false" ${settings.late_fee_enabled!=='true'?'selected':''}>No</option>
                <option value="true" ${settings.late_fee_enabled==='true'?'selected':''}>Yes</option>
              </select></div>
            <div class="form-group"><label>Late Fee Amount</label>
              <input id="s-lateamt" type="number" min="0" step="1" value="${Utils.esc(settings.late_fee_amount || '0')}" /></div>
          </div>
          <button class="btn btn-primary" id="btn-save">Save Settings</button>
        </div>
        <div class="panel">
          <div class="section-title">Change Password</div>
          <div class="form-group"><label>Current Password</label><input id="p-cur" type="password" /></div>
          <div class="form-group"><label>New Password</label><input id="p-new" type="password" /></div>
          <button class="btn btn-secondary" id="btn-pass">Update Password</button>

          <div class="section-title" style="margin-top:20px">Password Recovery</div>
          <p class="muted" style="margin:0 0 12px">Used for Forgot Password on the sign-in screen.</p>
          <div class="form-group"><label>Recovery Question</label>
            <select id="r-q">
              <option value="What is the name of your first school?">What is the name of your first school?</option>
              <option value="What city were you born in?">What city were you born in?</option>
              <option value="What is your favorite teacher's name?">What is your favorite teacher's name?</option>
              <option value="What is your mother's maiden name?">What is your mother's maiden name?</option>
              <option value="What was the name of your first pet?">What was the name of your first pet?</option>
            </select>
          </div>
          <div class="form-group"><label>Answer</label><input id="r-a" type="text" placeholder="Your secret answer" /></div>
          <button class="btn btn-secondary" id="btn-recovery">Save Recovery</button>
        </div>
      </div>
    `;
    document.getElementById('btn-save').onclick = async () => {
      try {
        await Utils.api(window.api.settings.update, {
          school_name: document.getElementById('s-name').value,
          currency_symbol: document.getElementById('s-cur').value,
          student_id_prefix: document.getElementById('s-stu').value,
          voucher_prefix: document.getElementById('s-vouch').value,
          carry_forward_balance: document.getElementById('s-carry').value,
          allow_overpayment: document.getElementById('s-over').value,
          school_short_code: document.getElementById('s-scode').value,
          school_reg_no: document.getElementById('s-reg').value,
          school_address: document.getElementById('s-addr').value,
          school_phone: document.getElementById('s-ph1').value,
          school_phone_2: document.getElementById('s-ph2').value,
          bank_name: document.getElementById('s-bank').value,
          bank_branch: document.getElementById('s-branch').value,
          account_title: document.getElementById('s-acct').value,
          account_number: document.getElementById('s-acno').value,
          late_fee_enabled: document.getElementById('s-late').value,
          late_fee_amount: document.getElementById('s-lateamt').value
        });
        Utils.toast('Settings saved');
      } catch (e) { Utils.toast(e.message, 'error'); }
    };
    document.getElementById('btn-pass').onclick = async () => {
      try {
        await Utils.api(window.api.changePassword, {
          currentPassword: document.getElementById('p-cur').value,
          newPassword: document.getElementById('p-new').value
        });
        Utils.toast('Password updated');
      } catch (e) { Utils.toast(e.message, 'error'); }
    };
    document.getElementById('btn-recovery').onclick = async () => {
      try {
        await Utils.api(window.api.updateRecovery, {
          question: document.getElementById('r-q').value,
          answer: document.getElementById('r-a').value
        });
        Utils.toast('Recovery question saved');
        document.getElementById('r-a').value = '';
      } catch (e) { Utils.toast(e.message, 'error'); }
    };
  }
};

Pages.audit = {
  title: 'Audit Logs',
  async render(root) {
    root.innerHTML = `
      <div class="page-header"><div><p>Track important system actions.</p></div></div>
      <div class="filter-bar">
        <div class="form-group grow"><label>Search</label><input id="f-q" /></div>
        <div class="form-group"><label>From</label><input id="f-from" type="date" /></div>
        <div class="form-group"><label>To</label><input id="f-to" type="date" /></div>
        <button class="btn btn-secondary" id="btn-filter">Filter</button>
      </div>
      <div id="list"></div>
    `;
    const load = async () => {
      try {
        const rows = await Utils.api(window.api.audit.list, {
          q: document.getElementById('f-q').value.trim() || undefined,
          from_date: document.getElementById('f-from').value || undefined,
          to_date: document.getElementById('f-to').value || undefined
        });
        document.getElementById('list').innerHTML = Utils.table([
          { key: 'created_at', label: 'Date/Time' },
          { key: 'username', label: 'User' },
          { key: 'action', label: 'Action' },
          { key: 'module', label: 'Module' },
          { key: 'record_id', label: 'Record' }
        ], rows);
      } catch (e) {
        document.getElementById('list').innerHTML = `<div class="error-state">${Utils.esc(e.message)}</div>`;
      }
    };
    root.querySelector('#btn-filter').onclick = load;
    await load();
  }
};

Pages.backup = {
  title: 'Backup & Restore',
  async render(root) {
    root.innerHTML = `
      <div class="page-header">
        <div><p>Backup, restore, or safely clear test data while keeping your initial setup.</p></div>
      </div>

      <div class="guide-grid">
        <div class="panel">
          <div class="section-title">Database Backup</div>
          <p class="muted" style="margin:0 0 14px">Save a full copy of the SQLite database to any folder. Use this before major changes.</p>
          <button class="btn btn-primary" id="btn-backup">Backup Database</button>
        </div>

        <div class="panel">
          <div class="section-title">Restore Database</div>
          <div class="alert alert-warning">
            <strong>Warning:</strong> Restore replaces the <em>entire</em> current database with a backup file.
            Your live students, vouchers, and payments will be overwritten. This cannot be undone easily —
            a safety copy is saved automatically as <code>.pre-restore.bak</code>.
          </div>
          <button class="btn btn-danger" id="btn-restore">Restore Database</button>
        </div>
      </div>

      <div class="panel danger-panel" style="margin-top:16px">
        <div class="section-title">Remove All Data (Keep Initial Setup)</div>
        <div class="alert alert-danger">
          <strong>Danger — Permanent delete</strong>
          <ul class="alert-list">
            <li>Deletes students, guardians, enrollments, classes, and sessions</li>
            <li>Deletes fee structures, discounts, vouchers, payments, expenses, and ledger</li>
            <li>Deletes audit logs and uploaded bank challan images</li>
            <li>Removes non-administrator user accounts</li>
            <li><strong>Keeps:</strong> administrator accounts, institute settings, and initial setup</li>
          </ul>
          <p style="margin:10px 0 0">Use this only to wipe <strong>test / sample data</strong> before going live. Take a backup first.</p>
        </div>

        <div class="form-row cols-2" style="margin-top:14px">
          <div class="form-group">
            <label>Type <code>DELETE DATA</code> to confirm <span class="req">*</span></label>
            <input id="clr-phrase" type="text" autocomplete="off" spellcheck="false" placeholder="DELETE DATA" />
            <span class="field-hint">Must match exactly: DELETE DATA</span>
          </div>
          <div class="form-group">
            <label>Master key <span class="req">*</span></label>
            <input id="clr-hint" type="text" autocomplete="off" spellcheck="false" placeholder="ats2723" />
            <span class="field-hint">Default master key: <strong>ats2723</strong></span>
          </div>
        </div>
        <button class="btn btn-danger" id="btn-clear">Remove All Data</button>
        <div id="clr-msg" class="form-error hidden" style="margin-top:12px"></div>
      </div>
    `;

    document.getElementById('btn-backup').onclick = async () => {
      try {
        const res = await Utils.api(window.api.backup.create);
        if (res.cancelled) return;
        Utils.toast(`Backup saved: ${res.path}`);
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    document.getElementById('btn-restore').onclick = async () => {
      const ok = await Utils.confirmDialog(
        'Restore will replace ALL current data with the selected backup. Continue?'
      );
      if (!ok) return;
      try {
        const res = await Utils.api(window.api.backup.restore);
        if (res.cancelled) return;
        Utils.toast('Database restored. Reloading…');
        setTimeout(() => location.reload(), 800);
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    document.getElementById('btn-clear').onclick = async () => {
      const err = document.getElementById('clr-msg');
      err.classList.add('hidden');
      const phrase = document.getElementById('clr-phrase').value;
      const masterKey = document.getElementById('clr-hint').value;

      if (!phrase.trim() || !masterKey.trim()) {
        err.textContent = 'Dono fields zaroori hain: DELETE DATA aur master key ats2723';
        err.classList.remove('hidden');
        return;
      }

      const ok = await Utils.confirmDialog(
        'This will permanently delete students, guardians, fees, payments, expenses, and other operational records, plus non-administrator accounts. Administrator accounts and institute settings will remain. Continue?'
      );
      if (!ok) return;

      try {
        const res = await Utils.api(window.api.backup.clearData, {
          confirmPhrase: phrase,
          masterKey
        });
        Utils.toast(res.message || 'Data cleared');
        document.getElementById('clr-phrase').value = '';
        document.getElementById('clr-hint').value = '';
        setTimeout(() => location.reload(), 900);
      } catch (e) {
        err.textContent = e.message;
        err.classList.remove('hidden');
        Utils.toast(e.message, 'error');
      }
    };
  }
};
