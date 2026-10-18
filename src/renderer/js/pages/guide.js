Pages.guide = {
  title: 'User Guide',
  async render(root) {
    root.innerHTML = `
      <div class="page-header">
        <div>
          <p>Complete guide for Sky Link Institute Fee Management — what to do, and how to do it.</p>
        </div>
      </div>

      <div class="guide-layout">
        <aside class="guide-toc panel">
          <div class="section-title">Contents</div>
          <nav class="guide-toc-nav">
            <a href="#g-start">1. Getting Started</a>
            <a href="#g-setup">2. Initial Setup</a>
            <a href="#g-login">3. Login &amp; Password</a>
            <a href="#g-academic">4. Academic Setup</a>
            <a href="#g-students">5. Students</a>
            <a href="#g-fees">6. Fees &amp; Vouchers</a>
            <a href="#g-collect">7. Collection &amp; Bank</a>
            <a href="#g-reports">8. Reports</a>
            <a href="#g-admin">9. Administration</a>
            <a href="#g-clear">10. Clear Test Data</a>
            <a href="#g-tips">11. Tips &amp; Changes</a>
          </nav>
        </aside>

        <div class="guide-body">
          <section class="panel guide-section" id="g-start">
            <h3>1. Getting Started</h3>
            <p>This portal manages students, monthly fee vouchers, bank challans, payments, and reports for
              <strong>Sky Link Institute Of Technology Muzaffarabad</strong>.</p>
            <ol class="guide-steps">
              <li>Open the app → splash screen loads.</li>
              <li>First time: complete <strong>Initial Setup</strong> (2 steps).</li>
              <li>Next times: sign in with your username and password.</li>
              <li>Use the left sidebar to move between modules.</li>
            </ol>
          </section>

          <section class="panel guide-section" id="g-setup">
            <h3>2. Initial Setup (First Launch Only)</h3>
            <div class="alert alert-info">
              Setup runs only when no administrator exists. After setup, you will not see this screen again unless the database is fully deleted.
            </div>
            <p><strong>Step 1 — Institute</strong></p>
            <ul>
              <li>Confirm institute name, short code, phone, and address.</li>
              <li>These appear on fee challans and settings.</li>
            </ul>
            <p><strong>Step 2 — Admin &amp; Recovery</strong></p>
            <ul>
              <li>Create your administrator full name, username, and password.</li>
              <li>Set a <strong>recovery question &amp; answer</strong> for Forgot Password.</li>
              <li>Optional: load sample students/fees for practice (testing only).</li>
            </ul>
            <p>After setup you land on the Dashboard automatically.</p>
          </section>

          <section class="panel guide-section" id="g-login">
            <h3>3. Login &amp; Forgot Password</h3>
            <ul>
              <li><strong>Sign In:</strong> enter username + password.</li>
              <li><strong>Forgot Password:</strong> enter username → answer recovery question → set a new password.</li>
              <li>If recovery was never set, use the <strong>master recovery key</strong> (configured for administrators).</li>
              <li>Logged-in users can update password and recovery from <em>Administration → Settings</em>.</li>
            </ul>
          </section>

          <section class="panel guide-section" id="g-academic">
            <h3>4. Academic Setup</h3>
            <p>Path: <strong>Academic</strong> → Sessions / Classes</p>
            <ol class="guide-steps">
              <li>Create an <strong>Academic Session</strong> (e.g. 2025-2026) and mark it Active.</li>
              <li>Add <strong>Classes</strong> under that session (Nursery, Grade 1, …).</li>
              <li>Only Active session/classes are used for enrollment and fee generation.</li>
            </ol>
            <p class="muted">Changing the active session does not delete old data — closed sessions stay for history.</p>
          </section>

          <section class="panel guide-section" id="g-students">
            <h3>5. Students &amp; Enrollment</h3>
            <p>Path: <strong>Students</strong></p>
            <ul>
              <li><strong>Students:</strong> add student profile (name, father, phone, admission date).</li>
              <li><strong>Enrollment:</strong> place the student in a session + class.</li>
              <li>A student must be enrolled before fee vouchers can be generated.</li>
            </ul>
          </section>

          <section class="panel guide-section" id="g-fees">
            <h3>6. Fees, Discounts, Assignment &amp; Vouchers</h3>
            <p>Path: <strong>Fees</strong></p>
            <ol class="guide-steps">
              <li><strong>Fee Structures</strong> — define monthly components (tuition, etc.) per class.</li>
              <li><strong>Discounts</strong> — optional student-wise discount (fixed or %).</li>
              <li><strong>Fee Assignment</strong> — apply a structure to a class for a period.</li>
              <li><strong>Monthly Vouchers</strong> — generate fee vouchers for a month/year.</li>
              <li><strong>Print Challan</strong> — 3 copies on A4 landscape (Bank / School / Student).</li>
            </ol>
            <div class="alert alert-warning">
              <strong>Note:</strong> Editing a fee structure later does not rewrite already-generated vouchers.
              Generate new vouchers for future months after changes.
            </div>
          </section>

          <section class="panel guide-section" id="g-collect">
            <h3>7. Collection, Bank Verify &amp; Ledger</h3>
            <p>Path: <strong>Collection</strong></p>
            <ul>
              <li><strong>Collect Fee:</strong> record cash / bank / online / cheque payment (full or partial).</li>
              <li><strong>Bank Verify:</strong> after bank deposit, upload paid challan <em>image</em> → Verify &amp; Mark Paid.</li>
              <li><strong>Payments:</strong> list of all payment transactions (view challan image if attached).</li>
              <li><strong>Expenses:</strong> record school costs by category, date, amount, payee, and payment method; filter or export the records as CSV.</li>
              <li>Expenses can be edited or voided. Voided records remain in the audit history and are excluded from recorded expense totals.</li>
              <li><strong>Student Ledger:</strong> debit/credit history and outstanding balance.</li>
            </ul>
            <p>Arrears from unpaid prior months appear on the challan automatically when previous vouchers are unpaid.</p>
          </section>

          <section class="panel guide-section" id="g-reports">
            <h3>8. Reports</h3>
            <p>Path: <strong>Reports</strong></p>
            <ul>
              <li>Student lists, fee outstanding, collection summaries, discounts, class financial overview.</li>
              <li>Use filters (date / class / session) then export CSV where available.</li>
            </ul>
          </section>

          <section class="panel guide-section" id="g-admin">
            <h3>9. Administration (Administrator only)</h3>
            <ul>
              <li><strong>Users:</strong> create Accountant / Staff accounts and set roles.</li>
              <li><strong>Settings:</strong> institute profile, bank details for challan, late fee, prefixes, password &amp; recovery.</li>
              <li><strong>Audit Logs:</strong> who did what and when.</li>
              <li><strong>Backup &amp; Restore:</strong> a full database copy is saved on each fresh app launch. Use Back up now or Export database for another copy, or choose a local backup folder.</li>
              <li><strong>Google Drive:</strong> import your Google Desktop OAuth setup file once, connect your account in the browser, then backups upload to Drive automatically. Local backups continue if Google is offline.</li>
              <li><strong>Import database:</strong> select a valid backup and confirm replacement. A safety copy is saved first. All records and login accounts are replaced; sign in using an account from the imported backup.</li>
            </ul>
            <p>Challan bank name, account title, and phones come from Settings — update there to change printed challans.</p>
          </section>

          <section class="panel guide-section" id="g-clear">
            <h3>10. Remove All Data (Keep Setup)</h3>
            <div class="alert alert-danger">
              <strong>Warning:</strong> This permanently deletes students, fees, vouchers, payments, and related records.
              Administrator accounts and institute settings stay. Always take a <strong>Backup</strong> first.
            </div>
            <ol class="guide-steps">
              <li>Go to <strong>Administration → Backup &amp; Restore</strong>.</li>
              <li>Click <strong>Export database</strong> and save the file.</li>
              <li>In “Remove All Data”, type <code>DELETE DATA</code>.</li>
              <li>Enter the <strong>master recovery key</strong> (security hint).</li>
              <li>Confirm the warning → data is wiped → app reloads clean for live entry.</li>
            </ol>
          </section>

          <section class="panel guide-section" id="g-tips">
            <h3>11. Tips — What Changes What</h3>
            <table class="data guide-table">
              <thead>
                <tr><th>If you change…</th><th>What happens</th></tr>
              </thead>
              <tbody>
                <tr><td>Institute name / bank in Settings</td><td>New challans use the new details</td></tr>
                <tr><td>Fee structure amounts</td><td>Affects new vouchers only (not old ones)</td></tr>
                <tr><td>Student discount</td><td>Applies on next voucher generation / assignment</td></tr>
                <tr><td>Mark voucher Paid</td><td>Ledger updates; arrears drop for that student</td></tr>
                <tr><td>Close a session</td><td>History kept; use Active session for new work</td></tr>
                <tr><td>Clear all data</td><td>Operational data gone; setup &amp; admin remain</td></tr>
                <tr><td>Restore backup</td><td>Whole database replaced by that backup file</td></tr>
              </tbody>
            </table>
            <p class="muted" style="margin-top:14px">Need help day-to-day? Start from Dashboard counters, then follow Students → Fees → Collection in that order.</p>
          </section>
        </div>
      </div>
    `;

    root.querySelectorAll('.guide-toc-nav a').forEach((a) => {
      a.onclick = (e) => {
        e.preventDefault();
        const id = a.getAttribute('href')?.slice(1);
        const target = id ? document.getElementById(id) : null;
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      };
    });
  }
};
