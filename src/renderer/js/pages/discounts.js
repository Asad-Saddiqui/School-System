Pages.vouchers = {
  title: 'Monthly Vouchers',
  async render(root) {
    const sessions = await Utils.api(window.api.sessions.list);
    const now = new Date();
    root.innerHTML = `
      <div class="page-header">
        <div><p>Generate monthly fee vouchers and auto-print student challans.</p></div>
      </div>
      <div class="panel">
        <div class="form-row cols-4">
          <div class="form-group"><label>Session</label>
            <select id="f-sid">${Utils.optionList(sessions, 'id', 'session_name')}</select></div>
          <div class="form-group"><label>Class</label>
            <select id="f-cid"></select></div>
          <div class="form-group"><label>Month</label>
            <select id="f-month"></select></div>
          <div class="form-group"><label>Due Date</label>
            <input id="f-due" type="date" value="${Utils.today()}" /></div>
        </div>
        <div class="btn-group">
          <button class="btn btn-secondary" id="btn-preview">Preview</button>
          <button class="btn btn-primary" id="btn-gen" disabled>Generate Vouchers</button>
          <button class="btn btn-secondary" id="btn-gen-challans">Generate Active Challans</button>
          <button class="btn btn-secondary" id="btn-print-all">Print Challans</button>
        </div>
      </div>
      <div id="preview"></div>
      <div class="section-title" style="margin-top:20px">Recent Vouchers</div>
      <div id="list"></div>
    `;

    const sid = document.getElementById('f-sid');
    const cid = document.getElementById('f-cid');
    const refreshCls = async () => {
      const cls = await Utils.api(window.api.classes.list, { session_id: sid.value });
      cid.innerHTML = Utils.optionList(cls, 'id', 'class_name');
    };
    await refreshCls();

    const monthSel = document.getElementById('f-month');
    const refreshMonths = () => {
      const s = sessions.find((x) => String(x.id) === String(sid.value));
      monthSel.innerHTML = Utils.monthOptions(s, monthSel.value);
    };
    refreshMonths();
    const ym = () => Utils.parseYM(monthSel.value);

    const payload = () => ({
      session_id: Number(sid.value),
      class_id: Number(cid.value),
      month: ym().month,
      year: ym().year,
      due_date: document.getElementById('f-due').value
    });

    document.getElementById('btn-preview').onclick = async () => {
      try {
        const p = await Utils.api(window.api.vouchers.previewGenerate, payload());
        document.getElementById('preview').innerHTML = `
          <div class="stat-grid">
            <div class="stat-card"><div class="label">Total Students</div><div class="value">${p.total_students}</div></div>
            <div class="stat-card info"><div class="label">Already Generated</div><div class="value">${p.already_generated}</div></div>
            <div class="stat-card"><div class="label">New Vouchers</div><div class="value">${p.new_vouchers}</div></div>
            <div class="stat-card"><div class="label">Total Amount</div><div class="value">${Utils.money(p.total_amount)}</div></div>
            <div class="stat-card warning"><div class="label">Total Discount</div><div class="value">${Utils.money(p.total_discount)}</div></div>
            <div class="stat-card danger"><div class="label">Total Outstanding</div><div class="value">${Utils.money(p.total_outstanding)}</div></div>
          </div>
          ${Utils.table([
            { key: 'student_code', label: 'ID' },
            { key: 'student_name', label: 'Name' },
            { key: 'current_fee', label: 'Current Fee', num: true, render: (r) => Utils.money(r.current_fee) },
            { key: 'discount', label: 'Discount', num: true, render: (r) => Utils.money(r.discount) },
            { key: 'previous_balance', label: 'Prev. Bal.', num: true, render: (r) => Utils.money(r.previous_balance) },
            { key: 'total_payable', label: 'Payable', num: true, render: (r) => Utils.money(r.total_payable) }
          ], p.rows)}
        `;
        document.getElementById('btn-gen').disabled = p.new_vouchers === 0;
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    const generateAndOfferPrint = async (p, toastLabel, printPrompt) => {
      const res = await Utils.api(window.api.vouchers.generate, p);
      Utils.toast(`${toastLabel} ${res.count}`);
      document.getElementById('btn-gen').disabled = true;
      await loadList();
      if (res.count > 0 && Utils.confirmDialog(printPrompt)) {
        await Challan.printBatch({
          session_id: p.session_id,
          class_id: p.class_id,
          month: p.month,
          year: p.year
        });
      }
    };

    document.getElementById('btn-gen').onclick = async () => {
      if (!Utils.confirmDialog('Generate vouchers for the previewed students?')) return;
      try {
        await generateAndOfferPrint(payload(), 'Generated vouchers:', 'Print fee challans now?');
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    document.getElementById('btn-gen-challans').onclick = async () => {
      const p = payload();
      if (!p.session_id || !p.class_id) {
        Utils.toast('Please select a session and class before generating challans', 'error');
        return;
      }
      if (!p.due_date || !p.month || !p.year) {
        Utils.toast('Please select month, year and due date', 'error');
        return;
      }
      try {
        const preview = await Utils.api(window.api.vouchers.previewGenerate, p);
        if (preview.new_vouchers === 0) {
          Utils.toast('No active student challans are due for this selection', 'warning');
          return;
        }
        if (!Utils.confirmDialog(`Generate ${preview.new_vouchers} challans for active students in ${Utils.monthName(p.month)} ${p.year}?`)) {
          return;
        }
        await generateAndOfferPrint(p, 'Generated challans:', 'Print these challans now?');
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    document.getElementById('btn-print-all').onclick = async () => {
      try {
        await Challan.printBatch({
          session_id: Number(sid.value) || undefined,
          class_id: Number(cid.value) || undefined,
          month: ym().month,
          year: ym().year
        });
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    const loadList = async () => {
      const rows = await Utils.api(window.api.vouchers.list, {
        session_id: Number(sid.value) || undefined,
        class_id: Number(cid.value) || undefined,
        month: ym().month,
        year: ym().year
      });
      document.getElementById('list').innerHTML = Utils.table([
        { key: 'voucher_number', label: 'Voucher #' },
        { key: 'student_name', label: 'Student' },
        { key: 'class_name', label: 'Class' },
        { key: 'fee_month', label: 'Month', render: (r) => `${Utils.monthName(r.fee_month)} ${r.fee_year}` },
        { key: 'total_payable', label: 'Payable', num: true, render: (r) => Utils.money(r.total_payable) },
        { key: 'paid_amount', label: 'Paid', num: true, render: (r) => Utils.money(r.paid_amount) },
        { key: 'remaining_balance', label: 'Balance', num: true, render: (r) => Utils.money(r.remaining_balance) },
        { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
      ], rows.slice(0, 50), (r) =>
        `<button class="btn btn-ghost btn-sm" data-challan="${r.id}">Print Challan</button>`
      );
      root.querySelectorAll('[data-challan]').forEach((b) => {
        b.onclick = async () => {
          try { await Challan.printByVoucherId(Number(b.dataset.challan)); }
          catch (e) { Utils.toast(e.message, 'error'); }
        };
      });
    };
    sid.addEventListener('change', async () => { await refreshCls(); refreshMonths(); await loadList(); });
    cid.addEventListener('change', loadList);
    monthSel.addEventListener('change', loadList);
    await loadList();
  }
};

Pages.collection = {
  title: 'Collect Fee',
  async render(root) {
    root.innerHTML = `
      <div class="page-header">
        <div><p>Search vouchers and record full or partial payments.</p></div>
      </div>
      <div class="panel">
        <div class="filter-bar">
          <div class="form-group grow"><label>Search</label>
            <input id="f-q" placeholder="Voucher #, Student ID, Name, Phone" /></div>
          <button class="btn btn-primary" id="btn-search">Search</button>
        </div>
      </div>
      <div id="list"></div>
    `;

    const load = async () => {
      const rows = await Utils.api(window.api.vouchers.search, {
        q: document.getElementById('f-q').value.trim() || undefined
      });
      document.getElementById('list').innerHTML = Utils.table(
        [
          { key: 'voucher_number', label: 'Voucher #' },
          { key: 'student_code', label: 'Student ID' },
          { key: 'student_name', label: 'Name' },
          { key: 'class_name', label: 'Class' },
          { key: 'fee_month', label: 'Month', render: (r) => `${Utils.monthName(r.fee_month)} ${r.fee_year}` },
          { key: 'remaining_balance', label: 'Balance', num: true, render: (r) => Utils.money(r.remaining_balance) },
          { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
        ],
        rows,
        (r) => `
          <button class="btn btn-ghost btn-sm" data-challan="${r.id}">Challan</button>
          ${r.remaining_balance > 0
            ? `<button class="btn btn-secondary btn-sm" data-bank="${r.id}">Bank Verify</button>
               <button class="btn btn-primary btn-sm" data-pay="${r.id}">Collect</button>` : ''}
        `
      );
      root.querySelectorAll('[data-pay]').forEach((b) => {
        b.onclick = () => openCollect(Number(b.dataset.pay));
      });
      root.querySelectorAll('[data-bank]').forEach((b) => {
        b.onclick = () => openBankVerify(Number(b.dataset.bank));
      });
      root.querySelectorAll('[data-challan]').forEach((b) => {
        b.onclick = async () => {
          try { await Challan.printByVoucherId(Number(b.dataset.challan)); }
          catch (e) { Utils.toast(e.message, 'error'); }
        };
      });
    };

    const viewChallanImage = async (fileName) => {
      try {
        const img = await Utils.api(window.api.payments.getChallanImage, fileName);
        const m = Components.openModal({
          title: 'Paid Challan Image',
          wide: true,
          body: `<div class="challan-img-preview"><img src="${img.dataUrl}" alt="Paid challan" /></div>`,
          footer: `<button class="btn btn-secondary" id="f-close">Close</button>`
        });
        m.el.querySelector('#f-close').onclick = m.close;
      } catch (e) { Utils.toast(e.message, 'error'); }
    };

    const openBankVerify = async (id) => {
      const v = await Utils.api(window.api.vouchers.get, id);
      let selectedImage = null;
      const modal = Components.openModal({
        title: `Bank Challan Verify — ${v.voucher_number}`,
        wide: true,
        body: `
          <p class="muted" style="margin:0 0 12px">Bank mein jama hone ke baad paid challan ki <strong>image</strong> upload karein, verify karein, phir Paid mark hoga.</p>
          <div class="stat-grid">
            <div class="stat-card"><div class="label">Student</div><div class="value" style="font-size:1rem">${Utils.esc(v.student_name)}</div></div>
            <div class="stat-card"><div class="label">Fee Month</div><div class="value" style="font-size:1rem">${Utils.monthName(v.fee_month)} ${v.fee_year}</div></div>
            <div class="stat-card danger"><div class="label">Amount to Mark Paid</div><div class="value">${Utils.money(v.remaining_balance)}</div></div>
          </div>
          <div class="form-row cols-2">
            <div class="form-group"><label>Payment Date <span class="req">*</span></label>
              <input id="b-date" type="date" value="${Utils.today()}" /></div>
            <div class="form-group"><label>Bank Reference (optional)</label>
              <input id="b-ref" placeholder="Slip / transaction #" /></div>
          </div>
          <div class="challan-upload-box">
            <div class="challan-upload-actions">
              <button type="button" class="btn btn-primary" id="b-upload">Upload Challan Image</button>
              <span class="muted" id="b-file-label">No image selected</span>
            </div>
            <div class="challan-img-preview empty" id="b-preview">
              <span>Paid challan image preview</span>
            </div>
          </div>
        `,
        footer: `<button class="btn btn-secondary" id="f-cancel">Cancel</button>
                 <button class="btn btn-primary" id="f-verify" disabled>Verify &amp; Mark Paid</button>`
      });

      const preview = modal.el.querySelector('#b-preview');
      const fileLabel = modal.el.querySelector('#b-file-label');
      const verifyBtn = modal.el.querySelector('#f-verify');

      modal.el.querySelector('#b-upload').onclick = async () => {
        try {
          const res = await Utils.api(window.api.payments.pickChallanImage);
          if (res.cancelled) return;
          selectedImage = res.fileName;
          fileLabel.textContent = res.fileName;
          preview.classList.remove('empty');
          preview.innerHTML = `<img src="${res.dataUrl}" alt="Challan preview" />`;
          verifyBtn.disabled = false;
        } catch (e) { Utils.toast(e.message, 'error'); }
      };

      modal.el.querySelector('#f-cancel').onclick = modal.close;
      verifyBtn.onclick = async () => {
        if (!selectedImage) return Utils.toast('Please upload challan image first', 'warning');
        try {
          await Utils.api(window.api.payments.verifyBank, {
            voucher_id: id,
            payment_date: modal.el.querySelector('#b-date').value,
            reference_number: modal.el.querySelector('#b-ref').value.trim() || null,
            challan_image: selectedImage
          });
          Utils.toast('Challan verified — voucher marked Paid');
          modal.close();
          load();
        } catch (e) { Utils.toast(e.message, 'error'); }
      };
    };

    const openCollect = async (id) => {
      const v = await Utils.api(window.api.vouchers.get, id);
      const modal = Components.openModal({
        title: `Collect Fee — ${v.voucher_number}`,
        wide: true,
        body: `
          <div class="stat-grid">
            <div class="stat-card"><div class="label">Student</div><div class="value" style="font-size:1rem">${Utils.esc(v.student_name)}</div></div>
            <div class="stat-card"><div class="label">Father</div><div class="value" style="font-size:1rem">${Utils.esc(v.father_name)}</div></div>
            <div class="stat-card"><div class="label">Class / Session</div><div class="value" style="font-size:1rem">${Utils.esc(v.class_name)} · ${Utils.esc(v.session_name)}</div></div>
            <div class="stat-card"><div class="label">Fee Month</div><div class="value" style="font-size:1rem">${Utils.monthName(v.fee_month)} ${v.fee_year}</div></div>
          </div>
          <div class="stat-grid">
            <div class="stat-card"><div class="label">Gross / Current Fee</div><div class="value">${Utils.money(v.current_fee + v.discount)}</div></div>
            <div class="stat-card warning"><div class="label">Discount</div><div class="value">${Utils.money(v.discount)}</div></div>
            <div class="stat-card"><div class="label">Previous Balance</div><div class="value">${Utils.money(v.previous_balance)}</div></div>
            <div class="stat-card"><div class="label">Total Payable</div><div class="value">${Utils.money(v.total_payable)}</div></div>
            <div class="stat-card info"><div class="label">Already Paid</div><div class="value">${Utils.money(v.paid_amount)}</div></div>
            <div class="stat-card danger"><div class="label">Remaining</div><div class="value">${Utils.money(v.remaining_balance)}</div></div>
          </div>
          <div class="form-row cols-3">
            <div class="form-group"><label>Payment Amount <span class="req">*</span></label>
              <input id="p-amt" type="number" min="0.01" step="0.01" value="${v.remaining_balance}" /></div>
            <div class="form-group"><label>Method <span class="req">*</span></label>
              <select id="p-method">
                <option>Cash</option><option>Bank</option><option>Online Transfer</option><option>Cheque</option><option>Other</option>
              </select></div>
            <div class="form-group"><label>Payment Date <span class="req">*</span></label>
              <input id="p-date" type="date" value="${Utils.today()}" /></div>
          </div>
          <div class="form-row">
            <div class="form-group"><label>Reference Number</label><input id="p-ref" /></div>
            <div class="form-group"><label>Remarks</label><input id="p-remarks" /></div>
          </div>
          <div class="section-title">Payment History</div>
          ${Utils.table([
            { key: 'payment_date', label: 'Date' },
            { key: 'payment_method', label: 'Method' },
            { key: 'amount', label: 'Amount', num: true, render: (r) => Utils.money(r.amount) },
            { key: 'reference_number', label: 'Reference' },
            { key: 'collected_by_name', label: 'Collected By' },
            { key: 'remarks', label: 'Remarks' }
          ], v.payments, (r) => r.challan_image
            ? `<button class="btn btn-ghost btn-sm" data-img="${Utils.esc(r.challan_image)}">View Image</button>`
            : '')}
        `,
        footer: `<button class="btn btn-secondary" id="f-challan">Print Challan</button>
                 <button class="btn btn-secondary" id="f-cancel">Cancel</button>
                 <button class="btn btn-primary" id="f-save">Record Payment</button>`
      });
      modal.el.querySelectorAll('[data-img]').forEach((b) => {
        b.onclick = () => viewChallanImage(b.dataset.img);
      });
      modal.el.querySelector('#f-challan').onclick = async () => {
        try { await Challan.printByVoucherId(id); }
        catch (e) { Utils.toast(e.message, 'error'); }
      };
      modal.el.querySelector('#f-cancel').onclick = modal.close;
      modal.el.querySelector('#f-save').onclick = async () => {
        try {
          await Utils.api(window.api.payments.collect, {
            voucher_id: id,
            amount: Number(modal.el.querySelector('#p-amt').value),
            payment_method: modal.el.querySelector('#p-method').value,
            payment_date: modal.el.querySelector('#p-date').value,
            reference_number: modal.el.querySelector('#p-ref').value.trim() || null,
            remarks: modal.el.querySelector('#p-remarks').value.trim() || null
          });
          Utils.toast('Payment recorded');
          modal.close();
          load();
        } catch (e) { Utils.toast(e.message, 'error'); }
      };
    };

    root.querySelector('#btn-search').onclick = load;
    document.getElementById('f-q').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') load();
    });
    await load();
  }
};

Pages.payments = {
  title: 'Payments',
  async render(root) {
    root.innerHTML = `
      <div class="page-header"><div><p>All payment transactions.</p></div></div>
      <div class="filter-bar">
        <div class="form-group"><label>From</label><input id="f-from" type="date" /></div>
        <div class="form-group"><label>To</label><input id="f-to" type="date" /></div>
        <div class="form-group"><label>Method</label>
          <select id="f-method"><option value="">All</option>
            <option>Cash</option><option>Bank</option><option>Online Transfer</option><option>Cheque</option><option>Other</option>
          </select></div>
        <button class="btn btn-secondary" id="btn-filter">Filter</button>
        <button class="btn btn-secondary" id="btn-export">Export</button>
      </div>
      <div id="list"></div>
    `;
    let rows = [];
    const load = async () => {
      rows = await Utils.api(window.api.payments.list, {
        from_date: document.getElementById('f-from').value || undefined,
        to_date: document.getElementById('f-to').value || undefined,
        payment_method: document.getElementById('f-method').value || undefined
      });
      document.getElementById('list').innerHTML = Utils.table([
        { key: 'payment_date', label: 'Date' },
        { key: 'voucher_number', label: 'Voucher' },
        { key: 'student_code', label: 'Student ID' },
        { key: 'student_name', label: 'Name' },
        { key: 'payment_method', label: 'Method' },
        { key: 'amount', label: 'Amount', num: true, render: (r) => Utils.money(r.amount) },
        { key: 'reference_number', label: 'Reference' },
        { key: 'collected_by_name', label: 'Collected By' }
      ], rows, (r) => r.challan_image
        ? `<button class="btn btn-ghost btn-sm" data-img="${Utils.esc(r.challan_image)}">View Image</button>`
        : '');
      root.querySelectorAll('[data-img]').forEach((b) => {
        b.onclick = async () => {
          try {
            const img = await Utils.api(window.api.payments.getChallanImage, b.dataset.img);
            const m = Components.openModal({
              title: 'Paid Challan Image',
              wide: true,
              body: `<div class="challan-img-preview"><img src="${img.dataUrl}" alt="Paid challan" /></div>`,
              footer: `<button class="btn btn-secondary" id="f-close">Close</button>`
            });
            m.el.querySelector('#f-close').onclick = m.close;
          } catch (e) { Utils.toast(e.message, 'error'); }
        };
      });
    };
    root.querySelector('#btn-filter').onclick = load;
    root.querySelector('#btn-export').onclick = () => Utils.exportCsv('payments.csv', rows);
    await load();
  }
};

Pages.ledger = {
  title: 'Student Ledger',
  async render(root) {
    const students = await Utils.api(window.api.students.list, { status: 'Active' });
    root.innerHTML = `
      <div class="page-header"><div><p>Complete financial ledger for each student.</p></div></div>
      <div class="filter-bar">
        <div class="form-group grow"><label>Student</label>
          <select id="f-stu"><option value="">Select student…</option>
            ${Utils.optionList(students, 'id', (s) => `${s.student_code} — ${s.student_name}`)}</select></div>
        <button class="btn btn-primary" id="btn-load">Load Ledger</button>
      </div>
      <div id="summary"></div>
      <div id="list"></div>
    `;
    root.querySelector('#btn-load').onclick = async () => {
      const id = document.getElementById('f-stu').value;
      if (!id) return Utils.toast('Select a student', 'warning');
      try {
        const data = await Utils.api(window.api.ledger.get, Number(id));
        document.getElementById('summary').innerHTML = `
          <div class="stat-grid">
            <div class="stat-card"><div class="label">Student</div><div class="value" style="font-size:1rem">${Utils.esc(data.student.student_name)}</div></div>
            <div class="stat-card"><div class="label">Total Payable</div><div class="value">${Utils.money(data.summary.total_payable)}</div></div>
            <div class="stat-card"><div class="label">Total Paid</div><div class="value">${Utils.money(data.summary.total_paid)}</div></div>
            <div class="stat-card danger"><div class="label">Outstanding</div><div class="value">${Utils.money(data.summary.outstanding)}</div></div>
          </div>`;
        document.getElementById('list').innerHTML = Utils.table([
          { key: 'entry_date', label: 'Date' },
          { key: 'description', label: 'Description' },
          { key: 'debit', label: 'Debit', num: true, render: (r) => r.debit ? Utils.money(r.debit) : '—' },
          { key: 'credit', label: 'Credit', num: true, render: (r) => r.credit ? Utils.money(r.credit) : '—' },
          { key: 'balance', label: 'Balance', num: true, render: (r) => Utils.money(r.balance) },
          { key: 'reference_type', label: 'Reference' }
        ], data.entries);
      } catch (e) { Utils.toast(e.message, 'error'); }
    };
  }
};
