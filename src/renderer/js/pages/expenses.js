Pages.expenses = {
  title: 'Expenses',
  async render(root) {
    const categories = [
      'Salaries', 'Utilities', 'Rent', 'Supplies', 'Repairs & Maintenance',
      'Transport', 'Cleaning', 'Internet', 'Other'
    ];
    const methods = ['Cash', 'Bank', 'Online Transfer', 'Cheque', 'Other'];
    let rows = [];

    root.innerHTML = `
      <div class="page-header">
        <div><p>Record, review, and export school operating expenses.</p></div>
        <div class="btn-group">
          <button class="btn btn-secondary" id="btn-export">Export CSV</button>
          <button class="btn btn-primary" id="btn-add">+ Add Expense</button>
        </div>
      </div>
      <div class="panel">
        <div class="filter-bar">
          <div class="form-group grow"><label>Search</label>
            <input id="f-q" placeholder="Category, description, payee, reference" /></div>
          <div class="form-group"><label>From</label><input id="f-from" type="date" /></div>
          <div class="form-group"><label>To</label><input id="f-to" type="date" /></div>
          <div class="form-group"><label>Payment Method</label>
            <select id="f-method"><option value="">All</option>${methods.map((method) =>
              `<option value="${method}">${method}</option>`).join('')}</select></div>
          <div class="form-group"><label>Status</label>
            <select id="f-status"><option value="All">All</option><option>Recorded</option><option>Voided</option></select></div>
          <button class="btn btn-secondary" id="btn-filter">Filter</button>
          <button class="btn btn-ghost" id="btn-reset">Reset</button>
        </div>
      </div>
      <div id="expense-summary"></div>
      <div id="expense-list"></div>
    `;

    const formBody = (expense) => `
      <div class="form-row cols-2">
        <div class="form-group"><label>Category <span class="req">*</span></label>
          <input id="e-category" list="expense-categories" maxlength="100" required
            value="${Utils.esc(expense?.category || '')}" placeholder="e.g. Utilities" />
          <datalist id="expense-categories">${categories.map((category) =>
            `<option value="${Utils.esc(category)}"></option>`).join('')}</datalist>
        </div>
        <div class="form-group"><label>Expense Date <span class="req">*</span></label>
          <input id="e-date" type="date" required value="${Utils.esc(expense?.expense_date || Utils.today())}" /></div>
      </div>
      <div class="form-group"><label>Description <span class="req">*</span></label>
        <input id="e-description" maxlength="500" required value="${Utils.esc(expense?.description || '')}"
          placeholder="What was purchased or paid for?" /></div>
      <div class="form-row cols-3">
        <div class="form-group"><label>Amount <span class="req">*</span></label>
          <input id="e-amount" type="number" min="0.01" max="999999999999.99" step="0.01" required
            value="${expense ? Utils.esc(expense.amount) : ''}" /></div>
        <div class="form-group"><label>Paid To / Vendor</label>
          <input id="e-payee" maxlength="200" value="${Utils.esc(expense?.payee || '')}" /></div>
        <div class="form-group"><label>Payment Method <span class="req">*</span></label>
          <select id="e-method">${methods.map((method) =>
            `<option value="${method}" ${expense?.payment_method === method ? 'selected' : ''}>${method}</option>`
          ).join('')}</select></div>
      </div>
      <div class="form-row cols-2">
        <div class="form-group"><label>Reference Number</label>
          <input id="e-reference" maxlength="100" value="${Utils.esc(expense?.reference_number || '')}" /></div>
        <div class="form-group"><label>Notes</label>
          <input id="e-notes" maxlength="1000" value="${Utils.esc(expense?.notes || '')}" /></div>
      </div>
    `;

    const openForm = (expense = null) => {
      const modal = Components.openModal({
        title: expense ? 'Edit Expense' : 'Add Expense',
        body: formBody(expense),
        footer: `<button class="btn btn-secondary" id="e-cancel">Cancel</button>
          <button class="btn btn-primary" id="e-save">${expense ? 'Save Changes' : 'Create Expense'}</button>`
      });
      modal.el.querySelector('#e-cancel').onclick = modal.close;
      modal.el.querySelector('#e-save').onclick = async () => {
        const data = {
          category: modal.el.querySelector('#e-category').value,
          description: modal.el.querySelector('#e-description').value,
          expense_date: modal.el.querySelector('#e-date').value,
          amount: modal.el.querySelector('#e-amount').value,
          payee: modal.el.querySelector('#e-payee').value,
          payment_method: modal.el.querySelector('#e-method').value,
          reference_number: modal.el.querySelector('#e-reference').value,
          notes: modal.el.querySelector('#e-notes').value
        };
        if (!data.category.trim() || !data.description.trim() || !data.expense_date || !data.amount) {
          Utils.toast('Please complete the required expense fields', 'error');
          return;
        }
        try {
          if (expense) {
            await Utils.api(window.api.expenses.update, { id: expense.id, ...data });
            Utils.toast('Expense updated');
          } else {
            await Utils.api(window.api.expenses.create, data);
            Utils.toast('Expense recorded');
          }
          modal.close();
          await load();
        } catch (e) {
          Utils.toast(e.message, 'error');
        }
      };
    };

    const load = async () => {
      try {
        rows = await Utils.api(window.api.expenses.list, {
          q: document.getElementById('f-q').value.trim() || undefined,
          from_date: document.getElementById('f-from').value || undefined,
          to_date: document.getElementById('f-to').value || undefined,
          payment_method: document.getElementById('f-method').value || undefined,
          status: document.getElementById('f-status').value
        });

        const recorded = rows.filter((row) => row.status === 'Recorded');
        const voidedCount = rows.length - recorded.length;
        const total = recorded.reduce((sum, row) => sum + Number(row.amount || 0), 0);
        document.getElementById('expense-summary').innerHTML = `
          <div class="stat-grid">
            <div class="stat-card"><div class="label">Recorded Expenses</div><div class="value">${recorded.length}</div></div>
            <div class="stat-card danger"><div class="label">Recorded Amount</div><div class="value">${Utils.money(total)}</div></div>
            <div class="stat-card warning"><div class="label">Voided Records</div><div class="value">${voidedCount}</div></div>
          </div>
        `;
        document.getElementById('expense-list').innerHTML = Utils.table([
          { key: 'expense_date', label: 'Date' },
          { key: 'category', label: 'Category' },
          { key: 'description', label: 'Description' },
          { key: 'payee', label: 'Paid To' },
          { key: 'payment_method', label: 'Method' },
          { key: 'amount', label: 'Amount', num: true, render: (row) => Utils.money(row.amount) },
          { key: 'reference_number', label: 'Reference' },
          { key: 'status', label: 'Status', render: (row) => Utils.statusBadge(row.status) },
          { key: 'created_by_name', label: 'Entered By' }
        ], rows, (row) => row.status === 'Recorded' ? `
          <div class="btn-group compact">
            <button class="btn btn-ghost btn-sm" data-edit="${row.id}">Edit</button>
            <button class="btn btn-secondary btn-sm" data-void="${row.id}">Void</button>
          </div>
        ` : '<span class="muted">No actions</span>');

        root.querySelectorAll('[data-edit]').forEach((button) => {
          button.onclick = () => openForm(rows.find((row) => row.id === Number(button.dataset.edit)));
        });
        root.querySelectorAll('[data-void]').forEach((button) => {
          button.onclick = async () => {
            const expense = rows.find((row) => row.id === Number(button.dataset.void));
            if (!expense || !Utils.confirmDialog(`Void this ${Utils.money(expense.amount)} ${expense.category} expense? It will remain in the audit history but be excluded from totals.`)) return;
            try {
              await Utils.api(window.api.expenses.void, expense.id);
              Utils.toast('Expense voided');
              await load();
            } catch (e) {
              Utils.toast(e.message, 'error');
            }
          };
        });
      } catch (e) {
        document.getElementById('expense-list').innerHTML =
          `<div class="error-state">${Utils.esc(e.message)}</div>`;
      }
    };

    root.querySelector('#btn-add').onclick = () => openForm();
    root.querySelector('#btn-filter').onclick = load;
    root.querySelector('#btn-reset').onclick = () => {
      document.getElementById('f-q').value = '';
      document.getElementById('f-from').value = '';
      document.getElementById('f-to').value = '';
      document.getElementById('f-method').value = '';
      document.getElementById('f-status').value = 'All';
      load();
    };
    root.querySelector('#btn-export').onclick = () => Utils.exportCsv('expenses.csv', rows, [
      'expense_date', 'category', 'description', 'payee', 'amount',
      'payment_method', 'reference_number', 'notes', 'status', 'created_by_name'
    ]);
    document.getElementById('f-q').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') load();
    });
    await load();
  }
};
