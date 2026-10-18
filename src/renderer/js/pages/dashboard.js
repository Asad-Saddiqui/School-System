const Pages = {};

Pages.dashboard = {
  title: 'Dashboard',
  async render(root) {
    root.innerHTML = '<div class="loading-state">Loading dashboard…</div>';
    try {
      const [stats, charts] = await Promise.all([
        Utils.api(window.api.dashboard.stats),
        Utils.api(window.api.dashboard.charts)
      ]);
      const s = stats.students;
      const f = stats.fees;
      const expenses = stats.expenses;
      const netAfterExpenses = f.total_collected - (expenses?.total || 0);
      const today = new Date().toLocaleDateString(undefined, {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
      });
      const icon = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
      const icons = {
        receipt: icon('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 7h6M9 11h6M9 15h3"/>'),
        wallet: icon('<path d="M20 8H5a2 2 0 0 1 0-4h13v4M5 8H3v12h17V8Z"/><path d="M20 12h-6v4h6M16 14h.01"/>'),
        clock: icon('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
        discount: icon('<path d="M20 12 12 20 3 11V3h8l9 9Z"/><circle cx="7.5" cy="7.5" r="1"/>'),
        expense: icon('<path d="M3 7h18v14H3zM7 7V3h10v4M3 12h18M10 12v3h4v-3"/>'),
        trend: icon('<path d="m3 17 6-6 4 4 8-10M15 5h6v6"/>'),
        student: icon('<circle cx="10" cy="7" r="3"/><path d="M4 21v-3a6 6 0 0 1 12 0v3M19 8v6M16 11h6"/>'),
        guardians: icon('<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 4a3 3 0 0 1 0 6M21 21v-3a6 6 0 0 0-3-5"/>'),
        report: icon('<path d="M4 3h16v18H4zM8 16v-4M12 16V7M16 16v-6"/>'),
        arrow: icon('<path d="M4 12h16m-5-5 5 5-5 5"/>'),
        calendar: icon('<path d="M4 5h16v16H4zM8 3v4M16 3v4M4 10h16"/>')
      };
      const metric = (label, value, note, type, symbol) => `
        <div class="stat-card ${type}">
          <div class="stat-card-heading"><div class="label">${label}</div><span class="stat-icon">${icons[symbol]}</span></div>
          <div class="value">${Utils.money(value)}</div><div class="card-note">${note}</div>
        </div>`;
      const action = (label, note, nav, tab, symbol) => `
        <button class="quick-action" data-nav="${nav}"${tab ? ` data-tab="${tab}"` : ''}>
          <span class="quick-action-icon">${icons[symbol]}</span>
          <span class="quick-action-copy"><strong>${label}</strong><span>${note}</span></span>
          <span class="quick-action-arrow">${icons.arrow}</span>
        </button>`;

      root.innerHTML = `
        <div class="dash-hero">
          <div class="dash-hero-copy">
            <span class="dash-eyebrow">YOUR SCHOOL, CONNECTED</span>
            <h3>School at a glance</h3>
            <p>A clear view of students, fees, and everyday operations.</p>
          </div>
          <div class="dash-hero-actions">
            <span class="dash-date">${icons.calendar}${Utils.esc(today)}</span>
            <button class="btn btn-hero" data-nav="reports">Open Reports ${icons.arrow}</button>
          </div>
        </div>

        <div class="dash-section-heading">
          <div><div class="section-title">Financial Summary</div><p>All-time totals from non-cancelled vouchers and recorded expenses</p></div>
          <span class="dash-period">All time</span>
        </div>
        <div class="stat-grid dash-financial-grid">
          ${metric('Total Fee Billed', f.total_billed, 'Generated vouchers', 'info', 'receipt')}
          ${metric('Fee Collected', f.total_collected, 'Payments received', 'success', 'wallet')}
          ${metric('Fee Outstanding', f.total_outstanding, 'Unpaid balance', 'danger', 'clock')}
          ${metric('Discounts Given', f.total_discounts, 'On generated vouchers', 'warning', 'discount')}
          ${expenses ? `${metric('Total Expenses', expenses.total, 'Recorded operating costs', '', 'expense')}
          ${metric('Collected After Expenses', netAfterExpenses, 'Fees collected less expenses', netAfterExpenses >= 0 ? 'success' : 'danger', 'trend')}` : ''}
        </div>

        <div class="dash-section-heading">
          <div><div class="section-title">Student Overview</div><p>Current enrollment and recent admissions</p></div>
        </div>
        <div class="stat-grid dash-student-grid">
          <div class="stat-card"><div class="label">Total Students</div><div class="value">${Utils.esc(s.total)}</div><div class="card-note">All student records</div></div>
          <div class="stat-card success"><div class="label">Active Students</div><div class="value">${Utils.esc(s.active)}</div><div class="card-note">Currently enrolled</div></div>
          <div class="stat-card warning"><div class="label">Inactive Students</div><div class="value">${Utils.esc(s.inactive)}</div><div class="card-note">Inactive enrollment</div></div>
          <div class="stat-card info"><div class="label">New This Month</div><div class="value">${Utils.esc(s.new_admissions)}</div><div class="card-note">Recent admissions</div></div>
        </div>

        <div class="dash-section-heading">
          <div><div class="section-title">Quick Actions</div><p>Jump to common school tasks</p></div>
        </div>
        <div class="quick-actions" id="quick-actions">
          ${action('Add Student', 'New admission', 'students-sec', 'students', 'student')}
          ${action('Manage Guardians', 'Family links', 'students-sec', 'guardians', 'guardians')}
          ${action('Generate Vouchers', 'Monthly fee bills', 'fees', 'vouchers', 'receipt')}
          ${action('Collect Fee', 'Record a payment', 'collection', 'collection', 'wallet')}
          ${expenses ? action('Add Expense', 'Record school costs', 'collection', 'expenses', 'expense') : ''}
          ${action('View Reports', 'School analytics', 'reports', '', 'report')}
        </div>

        <div class="dash-section-heading">
          <div><div class="section-title">Trends &amp; Analytics</div><p>Recent fee collections and class activity</p></div>
        </div>
        <div class="charts-grid">
          <div class="panel chart-card"><div class="chart-heading"><h3>Students per Class</h3><span>Enrollment</span></div>${Components.barChart(charts.students_per_class)}</div>
          <div class="panel chart-card"><div class="chart-heading"><h3>Monthly Fee Collection</h3><span>Payments</span></div>${Components.barChart(charts.monthly_collection)}</div>
          <div class="panel chart-card"><div class="chart-heading"><h3>Paid vs Outstanding</h3><span>Fee balance</span></div>${Components.paidOutstandingChart(charts.paid_vs_outstanding)}</div>
          <div class="panel chart-card"><div class="chart-heading"><h3>Class-Wise Fee Collection</h3><span>By class</span></div>${Components.barChart(charts.class_wise_collection)}</div>
          ${charts.monthly_expenses ? `<div class="panel chart-card"><div class="chart-heading"><h3>Monthly Expenses</h3><span>Operating costs</span></div>${Components.barChart(charts.monthly_expenses)}</div>` : ''}
        </div>
      `;

      root.querySelectorAll('[data-nav]').forEach((btn) => {
        btn.onclick = () => App.navigate(btn.dataset.nav, btn.dataset.tab);
      });
    } catch (e) {
      root.innerHTML = `<div class="error-state">${Utils.esc(e.message)}</div>`;
    }
  }
};
