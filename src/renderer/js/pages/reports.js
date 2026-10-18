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
        <div><p>Protect your school records with automatic backups and a complete database export.</p></div>
      </div>
      <div class="panel backup-overview">
        <div>
          <div class="backup-kicker">AUTOMATIC PROTECTION</div>
          <h2>Every fresh start. A complete backup.</h2>
          <p class="muted">A new database copy is saved whenever the application starts, including after a forced close.</p>
        </div>
        <div class="btn-group backup-actions">
          <button class="btn btn-secondary" id="btn-backup-refresh">Refresh status</button>
          <button class="btn btn-primary" id="btn-backup-now">Back up now</button>
        </div>
      </div>
      <div id="backup-msg" class="alert hidden backup-inline-status" role="status" aria-live="polite"></div>
      <div id="backup-status" aria-live="polite"><div class="panel muted">Loading backup status...</div></div>

      <div class="backup-layout">
        <div class="panel">
          <div class="backup-section-head"><div><div class="backup-kicker">ON THIS COMPUTER</div><h3>Local backups</h3></div><span class="badge badge-active">Automatic</span></div>
          <p class="muted">Full database copies are saved here on every startup. You can also create a copy at any time.</p>
          <div class="backup-folder"><span class="backup-status-label">Backup folder</span><div class="backup-folder-path" id="backup-local-folder">Loading...</div></div>
          <div class="btn-group backup-actions">
            <button class="btn btn-secondary" id="btn-backup-local-folder">Choose folder</button>
            <button class="btn btn-ghost" id="btn-backup-open-local">Open folder</button>
          </div>
        </div>
        <div class="panel">
          <div class="backup-section-head"><div><div class="backup-kicker">CLOUD BACKUP</div><h3>Google Drive</h3></div><span id="backup-drive-badge" class="badge badge-inactive">Not connected</span></div>
          <p class="muted">Connect your Google account to upload a full database copy to Drive automatically with each backup.</p>
          <div class="backup-folder"><span class="backup-status-label">Google account</span><div class="backup-folder-path" id="backup-google-account">Loading...</div></div>
          <p class="field-hint" id="backup-google-help">Loading connection status...</p>
          <div class="btn-group backup-actions">
            <button class="btn btn-primary hidden" id="btn-google-connect">Connect Google account</button>
            <button class="btn btn-secondary" id="btn-google-configure">Import Google setup file</button>
            <button class="btn btn-ghost hidden" id="btn-google-disconnect">Disconnect account</button>
          </div>
          <details id="backup-google-setup">
            <summary class="backup-danger-toggle">First-time Google setup</summary>
            <ol class="alert-list">
              <li>In your Google Cloud project, enable the Google Drive API.</li>
              <li>Configure Google Auth Platform and create a Desktop app OAuth client.</li>
              <li>If the app is in testing, add your Google email as a test user.</li>
              <li>Download the client JSON file, import it here, then connect your Google account.</li>
            </ol>
            <button class="btn btn-ghost btn-sm" id="btn-google-help">Open Google setup guide</button>
          </details>
        </div>
      </div>
      <div class="backup-layout">
        <div class="panel">
          <div class="backup-kicker">PORTABLE COPY</div>
          <h3>Export database</h3>
          <p class="muted">Download the complete database as a .db file: students, fees, payments, expenses, users, and settings.</p>
          <button class="btn btn-primary" id="btn-backup">Export database</button>
        </div>
        <div class="panel">
          <div class="backup-kicker">REPLACE CURRENT RECORDS</div>
          <h3>Import database</h3>
          <p class="muted">Select a school database backup to replace all current records, accounts, and settings. A safety copy is saved first.</p>
          <div class="alert alert-warning">After import, sign in with an account from the imported database. You will confirm replacement after choosing a file.</div>
          <button class="btn btn-danger" id="btn-restore">Choose database to import</button>
        </div>
      </div>
      <div class="panel" id="backup-details"></div>

      <details class="panel danger-panel">
        <summary class="backup-danger-toggle">Danger zone: remove test data</summary>
        <p class="muted">Only use this to start fresh after testing. Importing a database does not require this step.</p>
        <div class="alert alert-danger">
          <strong>This permanently deletes operational records.</strong>
          <p>Students, guardians, classes, sessions, fees, vouchers, payments, expenses, ledger entries, audit logs, uploaded challan images, and non-administrator accounts will be removed. Administrator accounts and institute settings remain.</p>
        </div>
        <div class="form-row cols-2">
          <div class="form-group"><label for="clr-phrase">Type DELETE DATA to confirm <span class="req">*</span></label>
            <input id="clr-phrase" type="text" autocomplete="off" spellcheck="false" placeholder="DELETE DATA" /></div>
          <div class="form-group"><label for="clr-hint">Master key <span class="req">*</span></label>
            <input id="clr-hint" type="password" autocomplete="off" spellcheck="false" /></div>
        </div>
        <button class="btn btn-danger" id="btn-clear">Remove all test data</button>
        <div id="clr-msg" class="form-error hidden" role="alert"></div>
      </details>
    `;

    const query = (selector) => root.querySelector(selector);
    const dateTime = (value) => {
      if (!value) return 'No backup yet';
      const date = new Date(value);
      return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
    };
    const fileSize = (size) => Number.isFinite(size)
      ? `${(size / (1024 * 1024)).toLocaleString(undefined, { maximumFractionDigits: 2 })} MB` : '';
    const message = (text, type = 'success') => {
      const el = query('#backup-msg');
      el.className = `alert alert-${type} backup-inline-status`;
      el.textContent = text;
    };
    let busy = false;
    let googleConfigured = false;
    let googleConnected = false;
    let refreshTimer = null;
    const updateAvailability = () => {
      root.querySelectorAll('button').forEach((button) => { button.disabled = busy; });
      query('#btn-google-connect').disabled = busy || !googleConfigured || googleConnected;
      query('#btn-google-disconnect').disabled = busy || !googleConnected;
      root.setAttribute('aria-busy', String(busy));
    };
    const showStatus = (status) => {
      const last = status.lastBackup;
      const google = status.googleDrive || {};
      googleConfigured = Boolean(google.configured);
      googleConnected = Boolean(google.connected);
      const lastCopy = last?.path ? dateTime(last.at) : 'No backup yet';
      const lastDetail = last?.path
        ? `${last.reason === 'startup' ? 'Saved at application startup' : 'Complete database copy'}${fileSize(last.size) ? ` · ${fileSize(last.size)}` : ''}`
        : 'Use Back up now to save a copy.';
      const cloudLabel = !googleConnected ? 'Not connected'
        : last?.cloudError || google.lastError ? 'Needs attention'
        : google.lastUpload ? 'Uploaded to Google Drive' : 'Ready for backup';
      const uploadTime = google.lastUpload?.at || google.lastUpload?.uploadedAt;
      query('#backup-status').innerHTML = `
        <div class="backup-status-grid">
          <div class="backup-status-card"><div class="backup-status-label">Startup backup</div><div class="backup-status-value">Enabled</div><div class="backup-status-detail">Runs on every fresh application launch</div></div>
          <div class="backup-status-card"><div class="backup-status-label">Latest backup</div><div class="backup-status-value">${Utils.esc(lastCopy)}</div><div class="backup-status-detail">${Utils.esc(lastDetail)}</div></div>
          <div class="backup-status-card"><div class="backup-status-label">Google Drive</div><div class="backup-status-value">${Utils.esc(cloudLabel)}</div><div class="backup-status-detail">${Utils.esc(uploadTime ? dateTime(uploadTime) : googleConnected ? 'Uploads with each complete backup' : 'Connect an account to enable cloud backups')}</div></div>
        </div>
        ${status.lastError ? `<div class="alert alert-warning">${Utils.esc(status.lastError)}</div>` : ''}
        ${last?.cloudError || google.lastError ? `<div class="alert alert-warning">Google Drive: ${Utils.esc(last?.cloudError || google.lastError)} Local backups remain available.</div>` : ''}
        ${status.configWarning ? `<div class="alert alert-warning">${Utils.esc(status.configWarning)}</div>` : ''}`;
      query('#backup-local-folder').textContent = status.localFolder || 'No local folder available';
      query('#backup-google-account').textContent = googleConnected ? google.email || 'Google account connected' : 'No Google account connected';
      query('#backup-google-help').textContent = !googleConfigured
        ? 'First-time setup: import a Google Cloud Desktop OAuth client JSON file, then connect your account.'
        : googleConnected
          ? 'Each backup is uploaded to your connected Drive. A cloud failure does not interrupt local backups.'
          : 'Google setup is ready. Connect your account in the browser to enable automatic uploads.';
      const driveBadge = query('#backup-drive-badge');
      driveBadge.textContent = googleConnected ? 'Connected' : googleConfigured ? 'Ready to connect' : 'Setup required';
      driveBadge.className = `badge ${googleConnected ? 'badge-active' : 'badge-inactive'}`;
      query('#btn-google-connect').classList.toggle('hidden', !googleConfigured || googleConnected);
      query('#btn-google-disconnect').classList.toggle('hidden', !googleConnected);
      query('#btn-google-configure').classList.toggle('hidden', googleConnected);
      query('#btn-google-configure').textContent = googleConfigured ? 'Change Google setup file' : 'Import Google setup file';
      query('#backup-details').innerHTML = `
        <div class="section-title">Backup details</div>
        <dl class="backup-meta">
          <div><dt>Current database</dt><dd>${Utils.esc(status.databasePath || 'Unavailable')}</dd></div>
          <div><dt>Latest backup file</dt><dd>${Utils.esc(last?.path || 'No backup created yet')}</dd></div>
          ${uploadTime ? `<div><dt>Last Google Drive upload</dt><dd>${Utils.esc(dateTime(uploadTime))}</dd></div>` : ''}
          ${status.internalFolder ? `<div><dt>Additional safety copies</dt><dd>${Utils.esc(status.internalFolder)}</dd></div>` : ''}
        </dl>
        <p class="field-hint">Database backups contain all database records. Uploaded challan image files are stored separately; keep a copy of those files when moving to another computer.</p>`;
      updateAvailability();
      window.dispatchEvent(new Event('backup-updated'));
      clearTimeout(refreshTimer);
      if (status.busy) {
        refreshTimer = setTimeout(async () => {
          if (!query('#backup-status')) return;
          if (busy) {
            refreshTimer = setTimeout(() => {
              if (query('#backup-status')) refresh().catch(() => {});
            }, 3000);
            return;
          }
          try { await refresh(); }
          catch (_) { /* The refresh button is available if an ongoing backup cannot be checked. */ }
        }, 3000);
      }
    };
    const refresh = async () => showStatus(await Utils.api(window.api.backup.status));
    const action = async (button, label, fn) => {
      if (busy) return;
      busy = true;
      const original = button.textContent;
      button.textContent = label;
      updateAvailability();
      try { await fn(); }
      catch (e) { message(e.message, 'danger'); }
      finally {
        busy = false;
        if (button.textContent === label) button.textContent = original;
        updateAvailability();
      }
    };
    const applyResult = async (result) => {
      if (result.status) showStatus(result.status);
      else await refresh();
    };

    query('#btn-backup-refresh').onclick = (event) => action(event.currentTarget, 'Refreshing...', refresh);
    query('#btn-backup-now').onclick = (event) => action(event.currentTarget, 'Backing up...', async () => {
      const result = await Utils.api(window.api.backup.run);
      await applyResult(result);
      if (result.success === false || result.localError || result.cloudError) {
        message(result.localError || result.cloudError || result.status?.lastError || 'A backup destination needs attention. Check backup status.', 'warning');
      } else {
        message(result.cloudUpload?.success
          ? 'Complete database backed up locally and uploaded to Google Drive.'
          : 'Complete database backup saved locally.');
      }
    });
    query('#btn-backup-local-folder').onclick = (event) => action(event.currentTarget, 'Choosing...', async () => {
      const result = await Utils.api(window.api.backup.chooseFolder, 'local');
      if (result.cancelled) return;
      await applyResult(result);
      message('Local backup folder updated. Future backups will be saved there.');
    });
    query('#btn-backup-open-local').onclick = (event) => action(event.currentTarget, 'Opening...', () => Utils.api(window.api.backup.openFolder, 'local'));
    query('#btn-google-help').onclick = (event) => action(event.currentTarget, 'Opening guide...', () => Utils.api(window.api.backup.googleHelp));
    query('#btn-google-configure').onclick = (event) => action(event.currentTarget, 'Choosing setup file...', async () => {
      const result = await Utils.api(window.api.backup.googleConfigure);
      if (result.cancelled) return;
      await applyResult(result);
      message('Google setup imported. Connect your Google account to enable cloud backups.');
    });
    query('#btn-google-connect').onclick = (event) => action(event.currentTarget, 'Waiting for Google sign-in...', async () => {
      message('Complete Google sign-in in your browser. This may take a few minutes.', 'info');
      const result = await Utils.api(window.api.backup.googleConnect);
      if (result.cancelled) { message('Google sign-in cancelled. Local backups continue.', 'info'); return; }
      await applyResult(result);
      message('Google account connected. Back up now to upload a copy to Drive.');
    });
    query('#btn-google-disconnect').onclick = (event) => action(event.currentTarget, 'Disconnecting...', async () => {
      const result = await Utils.api(window.api.backup.googleDisconnect);
      await applyResult(result);
      message('Google account disconnected. Existing cloud copies are kept. Local automatic backups continue.');
    });
    query('#btn-backup').onclick = (event) => action(event.currentTarget, 'Exporting...', async () => {
      const res = await Utils.api(window.api.backup.create);
      if (res.cancelled) return;
      message(`Complete database exported to ${res.path}`);
      try { await refresh(); }
      catch (_) { /* The exported file remains saved if status refresh fails. */ }
    });
    query('#btn-restore').onclick = (event) => action(event.currentTarget, 'Choosing database...', async () => {
      const res = await Utils.api(window.api.backup.restore);
      if (res.cancelled) return;
      message('Database imported successfully. Returning to sign in...');
      root.querySelectorAll('button').forEach((button) => { button.disabled = true; });
      location.reload();
    });

    query('#btn-clear').onclick = async (event) => {
      if (busy) return;
      const button = event.currentTarget;
      const err = query('#clr-msg');
      err.classList.add('hidden');
      const phrase = query('#clr-phrase').value;
      const masterKey = query('#clr-hint').value;
      if (!phrase.trim() || !masterKey.trim()) {
        err.textContent = 'Enter the confirmation text and master key to continue.';
        err.classList.remove('hidden');
        return;
      }
      const ok = await Utils.confirmDialog(
        'This will permanently delete students, guardians, fees, payments, expenses, and other operational records, plus non-administrator accounts. Administrator accounts and institute settings will remain. Continue?'
      );
      if (!ok) return;
      await action(button, 'Removing data...', async () => {
        try {
          const res = await Utils.api(window.api.backup.clearData, { confirmPhrase: phrase, masterKey });
          Utils.toast(res.message || 'Test data removed');
          location.reload();
        } catch (e) {
          err.textContent = e.message;
          err.classList.remove('hidden');
          throw e;
        }
      });
    };
    try { await refresh(); }
    catch (e) {
      query('#backup-status').innerHTML = '<div class="alert alert-warning">Backup status is unavailable. Refresh status to try again.</div>';
      message(e.message, 'danger');
    }
  }
};
