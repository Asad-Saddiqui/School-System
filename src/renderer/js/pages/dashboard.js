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
      const today = new Date().toLocaleDateString(undefined, {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
      });

      root.innerHTML = `
        <div class="dash-hero">
          <h3>Welcome back</h3>
          <p>${Utils.esc(today)} · Overview of students and fee collection</p>
        </div>

        <div class="section-title">Student Overview</div>
        <div class="stat-grid">
          <div class="stat-card"><div class="label">Total Students</div><div class="value">${s.total}</div></div>
          <div class="stat-card"><div class="label">Active Students</div><div class="value">${s.active}</div></div>
          <div class="stat-card warning"><div class="label">Inactive Students</div><div class="value">${s.inactive}</div></div>
          <div class="stat-card info"><div class="label">New Admissions (This Month)</div><div class="value">${s.new_admissions}</div></div>
        </div>

        <div class="section-title">Fee Overview</div>
        <div class="stat-grid">
          <div class="stat-card"><div class="label">Total Assigned Fees</div><div class="value">${Utils.money(f.total_assigned)}</div></div>
          <div class="stat-card"><div class="label">Total Collected</div><div class="value">${Utils.money(f.total_collected)}</div></div>
          <div class="stat-card danger"><div class="label">Total Outstanding</div><div class="value">${Utils.money(f.total_outstanding)}</div></div>
          <div class="stat-card warning"><div class="label">Total Discounts</div><div class="value">${Utils.money(f.total_discounts)}</div></div>
          <div class="stat-card info"><div class="label">Current Month Collection</div><div class="value">${Utils.money(f.month_collected)}</div></div>
          <div class="stat-card warning"><div class="label">Current Month Outstanding</div><div class="value">${Utils.money(f.month_outstanding)}</div></div>
        </div>

        <div class="section-title">Quick Actions</div>
        <div class="quick-actions" id="quick-actions">
          <button class="quick-action" data-nav="students"><strong>Add Student</strong><span>New admission</span></button>
          <button class="quick-action" data-nav="sessions"><strong>Create Session</strong><span>Academic year</span></button>
          <button class="quick-action" data-nav="classes"><strong>Create Class</strong><span>Under a session</span></button>
          <button class="quick-action" data-nav="fee-structures"><strong>Fee Structure</strong><span>Configure fees</span></button>
          <button class="quick-action" data-nav="fee-assignment"><strong>Assign Fees</strong><span>To class students</span></button>
          <button class="quick-action" data-nav="vouchers"><strong>Monthly Vouchers</strong><span>Generate bills</span></button>
          <button class="quick-action" data-nav="collection"><strong>Collect Fee</strong><span>Record payment</span></button>
          <button class="quick-action" data-nav="reports"><strong>View Reports</strong><span>Analytics</span></button>
        </div>

        <div class="section-title">Analytics</div>
        <div class="charts-grid">
          <div class="panel chart-card"><h3>Students per Class</h3>${Components.barChart(charts.students_per_class)}</div>
          <div class="panel chart-card"><h3>Monthly Fee Collection</h3>${Components.barChart(charts.monthly_collection)}</div>
          <div class="panel chart-card"><h3>Paid vs Outstanding</h3>${Components.paidOutstandingChart(charts.paid_vs_outstanding)}</div>
          <div class="panel chart-card"><h3>Class-Wise Fee Collection</h3>${Components.barChart(charts.class_wise_collection)}</div>
        </div>
      `;

      root.querySelectorAll('[data-nav]').forEach((btn) => {
        btn.onclick = () => App.navigate(btn.dataset.nav);
      });
    } catch (e) {
      root.innerHTML = `<div class="error-state">${Utils.esc(e.message)}</div>`;
    }
  }
};
