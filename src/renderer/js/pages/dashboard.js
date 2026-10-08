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

      root.innerHTML = `
        <div class="dash-hero">
          <div>
            <h3>School at a glance</h3>
            <p>${Utils.esc(today)} · Students, fee performance, and operating expenses</p>
          </div>
          <button class="btn btn-hero" data-nav="reports">Open Reports</button>
        </div>

        <div class="dash-section-heading">
          <div><div class="section-title">Financial Summary</div><p>All-time totals from non-cancelled vouchers and recorded expenses</p></div>
          <span class="dash-period">ALL TIME</span>
        </div>
        <div class="stat-grid dash-financial-grid">
          <div class="stat-card info"><div class="label">Total Fee Billed</div><div class="value">${Utils.money(f.total_billed)}</div><div class="card-note">Generated vouchers</div></div>
          <div class="stat-card"><div class="label">Fee Collected</div><div class="value">${Utils.money(f.total_collected)}</div><div class="card-note">Payments received</div></div>
          <div class="stat-card danger"><div class="label">Fee Outstanding</div><div class="value">${Utils.money(f.total_outstanding)}</div><div class="card-note">Unpaid balance</div></div>
          <div class="stat-card warning"><div class="label">Discounts Given</div><div class="value">${Utils.money(f.total_discounts)}</div><div class="card-note">On generated vouchers</div></div>
          ${expenses ? `<div class="stat-card danger"><div class="label">Total Expenses</div><div class="value">${Utils.money(expenses.total)}</div><div class="card-note">Recorded operating costs</div></div>
          <div class="stat-card ${netAfterExpenses >= 0 ? '' : 'danger'}"><div class="label">Collected After Expenses</div><div class="value">${Utils.money(netAfterExpenses)}</div><div class="card-note">Fees collected less expenses</div></div>` : ''}
        </div>

        <div class="dash-section-heading">
          <div><div class="section-title">Student Overview</div><p>Current enrollment and recent admissions</p></div>
        </div>
        <div class="stat-grid dash-student-grid">
          <div class="stat-card"><div class="label">Total Students</div><div class="value">${s.total}</div></div>
          <div class="stat-card"><div class="label">Active Students</div><div class="value">${s.active}</div></div>
          <div class="stat-card warning"><div class="label">Inactive Students</div><div class="value">${s.inactive}</div></div>
          <div class="stat-card info"><div class="label">New This Month</div><div class="value">${s.new_admissions}</div></div>
        </div>

        <div class="dash-section-heading">
          <div><div class="section-title">Quick Actions</div><p>Jump to common school tasks</p></div>
        </div>
        <div class="quick-actions" id="quick-actions">
          <button class="quick-action" data-nav="students-sec" data-tab="students"><strong>Add Student</strong><span>New admission</span></button>
          <button class="quick-action" data-nav="students-sec" data-tab="guardians"><strong>Manage Guardians</strong><span>Family links</span></button>
          <button class="quick-action" data-nav="fees" data-tab="vouchers"><strong>Generate Vouchers</strong><span>Monthly fee bills</span></button>
          <button class="quick-action" data-nav="collection" data-tab="collection"><strong>Collect Fee</strong><span>Record a payment</span></button>
          ${expenses ? '<button class="quick-action" data-nav="collection" data-tab="expenses"><strong>Add Expense</strong><span>Record school costs</span></button>' : ''}
          <button class="quick-action" data-nav="reports"><strong>View Reports</strong><span>Analytics</span></button>
        </div>

        <div class="dash-section-heading">
          <div><div class="section-title">Trends &amp; Analytics</div><p>Recent fee collections and class activity</p></div>
        </div>
        <div class="charts-grid">
          <div class="panel chart-card"><h3>Students per Class</h3>${Components.barChart(charts.students_per_class)}</div>
          <div class="panel chart-card"><h3>Monthly Fee Collection</h3>${Components.barChart(charts.monthly_collection)}</div>
          <div class="panel chart-card"><h3>Paid vs Outstanding</h3>${Components.paidOutstandingChart(charts.paid_vs_outstanding)}</div>
          <div class="panel chart-card"><h3>Class-Wise Fee Collection</h3>${Components.barChart(charts.class_wise_collection)}</div>
          ${charts.monthly_expenses ? `<div class="panel chart-card"><h3>Monthly Expenses</h3>${Components.barChart(charts.monthly_expenses)}</div>` : ''}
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
