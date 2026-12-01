const ChallanUi = {
  stateBadge(item) {
    if (item.challan_state === 'ready') return `<span class="badge badge-info">Ready</span>`;
    if (item.challan_state === 'no_assignment') return `<span class="badge badge-warning">No Fee Assigned</span>`;
    if (item.challan_state === 'cancelled') return Utils.statusBadge('Cancelled');
    return Utils.statusBadge(item.voucher?.status || item.status || 'Unpaid');
  },

  async openVoucherModal(voucherId, onChanged) {
    try {
      const v = await Utils.api(window.api.vouchers.get, voucherId);
      if (!v) return Utils.toast('Voucher not found', 'error');
      const items = v.items || [];
      const payments = v.payments || [];
      const canCancel = v.status !== 'Cancelled' && Number(v.paid_amount || 0) === 0;

      const modal = Components.openModal({
        title: `Challan Details — ${v.voucher_number}`,
        wide: true,
        body: `
          <div class="preview-hero">
            <div class="preview-hero-main">
              <h3>${Utils.esc(v.student_name)}</h3>
              <div class="preview-hero-meta">${Utils.esc([v.student_code, v.class_name, v.session_name, `${Utils.monthName(v.fee_month)} ${v.fee_year}`].filter(Boolean).join(' • '))}</div>
            </div>
            <div class="preview-hero-meta">
              ${Utils.statusBadge(v.status)}
              <span class="card-note" style="margin:0">Due: ${Utils.esc(v.due_date)}</span>
            </div>
          </div>

          <div class="stat-grid" style="margin-top:14px">
            <div class="stat-card"><div class="label">Total Payable</div><div class="value">${Utils.money(v.total_payable)}</div></div>
            <div class="stat-card success"><div class="label">Paid Amount</div><div class="value">${Utils.money(v.paid_amount)}</div></div>
            <div class="stat-card ${Number(v.remaining_balance) > 0 ? 'danger' : 'success'}"><div class="label">Remaining Balance</div><div class="value">${Utils.money(v.remaining_balance)}</div></div>
            <div class="stat-card info"><div class="label">Prev. Balance</div><div class="value">${Utils.money(v.previous_balance || 0)}</div></div>
          </div>

          <div class="preview-card" style="margin-bottom:14px">
            <h5>Voucher Summary</h5>
            <div class="preview-kv">
              <span class="preview-k">Voucher #</span><span class="preview-v"><strong>${Utils.esc(v.voucher_number)}</strong></span>
              <span class="preview-k">Father Name</span><span class="preview-v">${Utils.esc(v.father_name || '—')}</span>
              <span class="preview-k">Current Fee</span><span class="preview-v">${Utils.money(v.current_fee)} (Discount: ${Utils.money(v.discount || 0)})</span>
              <span class="preview-k">Due Date</span><span class="preview-v">${Utils.esc(v.due_date)}</span>
            </div>
          </div>

          <div class="section-title">Fee Components</div>
          ${items.length ? Utils.table([
          { key: 'component_name', label: 'Component' },
          { key: 'frequency', label: 'Frequency' },
          { key: 'amount', label: 'Amount', num: true, render: (r) => Utils.money(r.amount) }
        ], items) : Utils.empty('No fee item breakdown saved.')}

          <div class="section-title" style="margin-top:14px">Payments Recorded (${payments.length})</div>
          ${payments.length ? Utils.table([
          { key: 'payment_date', label: 'Date' },
          { key: 'payment_method', label: 'Method' },
          { key: 'amount', label: 'Amount', num: true, render: (r) => Utils.money(r.amount) },
          { key: 'reference_number', label: 'Reference' },
          { key: 'collected_by_name', label: 'Collected By' }
        ], payments) : Utils.empty('No payments recorded for this challan yet.')}
        `,
        footer: `
          ${canCancel ? `<button class="btn btn-danger" id="vm-cancel-v">Cancel Voucher</button>` : ''}
          <button class="btn btn-secondary" id="vm-print">Print Challan</button>
          <button class="btn btn-primary" id="vm-close">Close</button>
        `
      });

      modal.el.querySelector('#vm-close').onclick = modal.close;
      modal.el.querySelector('#vm-print').onclick = async () => {
        try { await Challan.printByVoucherId(voucherId); }
        catch (e) { Utils.toast(e.message, 'error'); }
      };
      const cancelBtn = modal.el.querySelector('#vm-cancel-v');
      if (cancelBtn) {
        cancelBtn.onclick = () => {
          modal.close();
          ChallanUi.openCancelModal(v, onChanged);
        };
      }
    } catch (e) { Utils.toast(e.message, 'error'); }
  },

  openCancelModal(voucher, onCancelled) {
    const modal = Components.openModal({
      title: `Cancel Challan — ${voucher.voucher_number}`,
      body: `
        <div class="alert alert-warning">
          <strong>Confirm cancellation</strong>
          <p style="margin:6px 0 0">Cancel voucher <strong>${Utils.esc(voucher.voucher_number)}</strong> for <strong>${Utils.esc(voucher.student_name)}</strong> (${Utils.monthName(voucher.fee_month)} ${voucher.fee_year})? Remaining balance will be set to Rs. 0.00.</p>
        </div>
      `,
      footer: `
        <button class="btn btn-secondary" id="vc-back">Keep Voucher</button>
        <button class="btn btn-danger" id="vc-confirm">Cancel Voucher</button>
      `
    });
    modal.el.querySelector('#vc-back').onclick = modal.close;
    modal.el.querySelector('#vc-confirm').onclick = async () => {
      const btn = modal.el.querySelector('#vc-confirm');
      btn.disabled = true;
      try {
        await Utils.api(window.api.vouchers.cancel, voucher.id);
        Utils.toast(`Cancelled challan ${voucher.voucher_number}`);
        modal.close();
        if (onCancelled) await onCancelled();
      } catch (e) {
        Utils.toast(e.message, 'error');
        btn.disabled = false;
      }
    };
  },

  openSingleGenerateModal({ row, payload, sessionName, className, monthLabel, onGenerated }) {
    const modal = Components.openModal({
      title: `Generate Challan — ${row.student_name}`,
      wide: true,
      body: `
        <div class="preview-hero">
          <div class="preview-hero-main">
            <h3>${Utils.esc(row.student_name)}</h3>
            <div class="preview-hero-meta">${Utils.esc([row.student_code, className, sessionName, monthLabel].filter(Boolean).join(' • '))}</div>
          </div>
          <div><span class="badge badge-info">Ready to Generate</span></div>
        </div>

        <div class="stat-grid" style="margin-top:14px">
          <div class="stat-card"><div class="label">Current Month Fee</div><div class="value">${Utils.money(row.current_fee)}</div></div>
          <div class="stat-card warning"><div class="label">Discount</div><div class="value">${Utils.money(row.discount)}</div></div>
          <div class="stat-card info"><div class="label">Prev. Balance</div><div class="value">${Utils.money(row.previous_balance)}</div></div>
          <div class="stat-card danger"><div class="label">Total Payable</div><div class="value">${Utils.money(row.total_payable)}</div></div>
        </div>

        <div class="preview-card">
          <h5>Challan Details</h5>
          <div class="preview-kv">
            <span class="preview-k">Student</span><span class="preview-v">${Utils.esc(row.student_name)} (${Utils.esc(row.student_code)})</span>
            <span class="preview-k">Father Name</span><span class="preview-v">${Utils.esc(row.father_name || '—')}</span>
            <span class="preview-k">Fee Month</span><span class="preview-v"><strong>${Utils.esc(monthLabel)}</strong></span>
            <span class="preview-k">Due Date</span><span class="preview-v"><strong>${Utils.esc(payload.due_date)}</strong></span>
            <span class="preview-k">Fee Rate Date</span><span class="preview-v">${Utils.esc(row.effective_date || '—')}</span>
          </div>
        </div>
      `,
      footer: `
        <button class="btn btn-secondary" id="sg-cancel">Cancel</button>
        <button class="btn btn-secondary" id="sg-gen-only">Generate Only</button>
        <button class="btn btn-primary" id="sg-gen-print">Generate &amp; Print Challan</button>
      `
    });

    const runGenerate = async (andPrint) => {
      const b1 = modal.el.querySelector('#sg-gen-only');
      const b2 = modal.el.querySelector('#sg-gen-print');
      b1.disabled = true;
      b2.disabled = true;
      try {
        const res = await Utils.api(window.api.vouchers.generate, {
          ...payload,
          student_ids: [row.id]
        });
        Utils.toast(`Challan generated for ${row.student_name}`);
        modal.close();
        if (onGenerated) await onGenerated();
        if (andPrint && res.ids?.length) {
          await Challan.printByVoucherId(res.ids[0]);
        }
      } catch (e) {
        Utils.toast(e.message, 'error');
        b1.disabled = false;
        b2.disabled = false;
      }
    };

    modal.el.querySelector('#sg-cancel').onclick = modal.close;
    modal.el.querySelector('#sg-gen-only').onclick = () => runGenerate(false);
    modal.el.querySelector('#sg-gen-print').onclick = () => runGenerate(true);
  }
};

Pages.vouchers = {
  title: 'Monthly Vouchers & Challans',
  async render(root) {
    const sessions = await Utils.api(window.api.sessions.list);
    const activeSession = await FeeUi.pickDefaultSession(sessions);

    root.innerHTML = `
      <div class="page-header">
        <div><p>Select session, class, and month to generate student challans one by one, print, or cancel.</p></div>
      </div>
      <div class="panel assign-panel">
        <div class="voucher-top-bar">
          <div class="form-group"><label>Session</label>
            <select id="f-sid">${Utils.optionList(sessions, 'id', 'session_name', activeSession?.id)}</select></div>
          <div class="form-group"><label>Class / Grade</label>
            <select id="f-cid"></select></div>
          <div class="form-group"><label>Month</label>
            <div style="display:flex;gap:4px;align-items:center">
              <button type="button" class="btn btn-secondary" id="m-prev" title="Previous Month" style="padding:0 10px">&#8249;</button>
              <div style="flex:1;min-width:0"><select id="f-month"></select></div>
              <button type="button" class="btn btn-secondary" id="m-next" title="Next Month" style="padding:0 10px">&#8250;</button>
            </div>
          </div>
          <div class="form-group"><label>Due Date</label>
            <input id="f-due" type="date" value="${Utils.today()}" /></div>
          <button class="btn btn-secondary" id="btn-print-all">Print Challans</button>
        </div>
      </div>
      <div id="voucher-stats"></div>
      <div id="voucher-list"></div>
    `;

    const sid = document.getElementById('f-sid');
    const cid = document.getElementById('f-cid');
    const monthSel = document.getElementById('f-month');
    const mPrev = document.getElementById('m-prev');
    const mNext = document.getElementById('m-next');
    const dueEl = document.getElementById('f-due');
    const statsEl = document.getElementById('voucher-stats');
    const listEl = document.getElementById('voucher-list');

    let currentPreview = null;
    let currentAllList = null;
    let loadSeq = 0;

    const refreshCls = async () => {
      if (!sid.value) {
        cid.innerHTML = '<option value="">All Classes</option>';
        return;
      }
      const cls = await Utils.api(window.api.classes.list, { session_id: sid.value });
      const activeCls = cls.filter((c) => !c.status || c.status === 'Active');
      cid.innerHTML = `${Utils.optionList(activeCls, 'id', 'class_name')}<option value="">All Classes (View Only)</option>`;
    };

    const updateMonthNavButtons = () => {
      const idx = monthSel.selectedIndex;
      const total = monthSel.options.length;
      mPrev.disabled = idx <= 0 || total === 0;
      mNext.disabled = idx < 0 || idx >= total - 1;
    };

    const refreshMonths = () => {
      const s = sessions.find((x) => String(x.id) === String(sid.value));
      monthSel.innerHTML = Utils.monthOptions(s, monthSel.value);
      updateMonthNavButtons();
    };

    const ym = () => Utils.parseYM(monthSel.value);

    const payload = () => ({
      session_id: Number(sid.value),
      class_id: Number(cid.value),
      month: ym().month,
      year: ym().year,
      due_date: dueEl.value || Utils.today()
    });

    const goToAssignMissing = () => {
      FeeUi.pendingTarget = { session_id: Number(sid.value), class_id: Number(cid.value) };
      App.navigate('fees', 'fee-assignment');
    };

    const renderAllClassesView = () => {
      const rows = currentAllList || [];
      const activeRows = rows.filter((r) => r.status !== 'Cancelled');
      const totalPayable = activeRows.reduce((s, r) => s + Number(r.total_payable || 0), 0);
      const totalPaid = activeRows.reduce((s, r) => s + Number(r.paid_amount || 0), 0);
      const totalBal = activeRows.reduce((s, r) => s + Number(r.remaining_balance || 0), 0);

      statsEl.innerHTML = `
        <div class="stat-grid dash-student-grid">
          <div class="stat-card"><div class="label">Active Challans</div><div class="value">${activeRows.length}</div><div class="card-note">All classes · ${Utils.esc(monthSel.options[monthSel.selectedIndex]?.text || '')}</div></div>
          <div class="stat-card info"><div class="label">Total Billed</div><div class="value">${Utils.money(totalPayable)}</div><div class="card-note">Current + previous balance</div></div>
          <div class="stat-card success"><div class="label">Collected</div><div class="value">${Utils.money(totalPaid)}</div><div class="card-note">Recorded payments</div></div>
          <div class="stat-card ${totalBal > 0 ? 'danger' : 'success'}"><div class="label">Remaining</div><div class="value">${Utils.money(totalBal)}</div><div class="card-note">Select a class to generate new</div></div>
        </div>
      `;

        listEl.innerHTML = rows.length ? `<div class="students-table-wrap">${Utils.table([
          { key: 'voucher_number', label: 'Voucher #', render: (r) => `<span class="code-pill">${Utils.esc(r.voucher_number)}</span>` },
          { key: 'student_name', label: 'Student', render: (r) => FeeUi.stackedCell(r.student_name, [r.student_code, r.father_name].filter(Boolean).join(' • ')) },
          { key: 'class_name', label: 'Class' },
          { key: 'total_payable', label: 'Payable', num: true, render: (r) => Utils.money(r.total_payable) },
          { key: 'paid_amount', label: 'Paid', num: true, render: (r) => Utils.money(r.paid_amount) },
          { key: 'remaining_balance', label: 'Balance', num: true, render: (r) => `<strong>${Utils.money(r.remaining_balance)}</strong>` },
          { key: 'status', label: 'Status', render: (r) => Utils.statusBadge(r.status) }
      ], rows, (r) => {
        const canCancel = r.status !== 'Cancelled' && Number(r.paid_amount || 0) === 0;
        return `<div class="table-actions">
          <button class="btn btn-secondary btn-sm" data-view-v="${r.id}">View</button>
          ${r.status !== 'Cancelled' ? `<button class="btn btn-ghost btn-sm" data-challan="${r.id}">Print</button>` : ''}
          ${canCancel ? `<button class="btn btn-danger btn-sm" data-cancel-v="${r.id}">Cancel</button>` : ''}
        </div>`;
    })
  }</div> ` : Utils.empty('No challans found for this selection.');

      bindRowActions(rows);
    };

    const renderClassView = () => {
      const p = currentPreview;
      if (!p) {
        statsEl.innerHTML = '';
        listEl.innerHTML = Utils.empty('Select a session, class, and month.');
        return;
      }

      const monthText = monthSel.options[monthSel.selectedIndex]?.text || '';

      statsEl.innerHTML = `
  < div class="stat-grid dash-student-grid" >
          <div class="stat-card">
            <div class="label">Active Students</div>
            <div class="value">${p.total_students}</div>
            <div class="card-note">${p.already_generated} Generated · ${p.new_vouchers} Ready</div>
          </div>
          <div class="stat-card ${p.missing_assignment > 0 ? 'warning' : 'info'}">
            <div class="label">Ready to Generate</div>
            <div class="value">${p.new_vouchers}</div>
            <div class="card-note">${p.missing_assignment > 0 ? `${p.missing_assignment} missing fee assignment` : `Est. Payable: ${Utils.money(p.total_outstanding)}`}</div>
          </div>
          <div class="stat-card success">
            <div class="label">Collected (${Utils.esc(monthText)})</div>
            <div class="value">${Utils.money(p.generated_paid || 0)}</div>
            <div class="card-note">Out of ${Utils.money(p.generated_total || 0)} generated</div>
          </div>
          <div class="stat-card ${(p.generated_outstanding || 0) > 0 ? 'danger' : 'success'}">
            <div class="label">Remaining Balance</div>
            <div class="value">${Utils.money(p.generated_outstanding || 0)}</div>
            <div class="card-note">${p.already_generated} active challan${p.already_generated === 1 ? '' : 's'}</div>
          </div>
        </div >
  ${
    p.missing_assignment > 0 ? `<div class="alert alert-warning" style="display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:14px">
          <div><strong>${p.missing_assignment} active student${p.missing_assignment === 1 ? ' does' : 's do'} not have a Fee Assignment yet.</strong> Assign their fee before generating their challan.</div>
          <button class="btn btn-primary btn-sm" id="btn-assign-missing">Assign Missing Fees</button>
        </div>` : ''
}
`;

      const assignMissingBtn = document.getElementById('btn-assign-missing');
      if (assignMissingBtn) assignMissingBtn.onclick = goToAssignMissing;

      const allStudents = p.all_students || [];

    listEl.innerHTML = allStudents.length ? `<div class="students-table-wrap">${Utils.table([
      {
        key: 'voucher_number',
        label: 'Challan #',
        render: (r) => r.voucher?.voucher_number
          ? `<span class="code-pill">${Utils.esc(r.voucher.voucher_number)}</span>`
          : `<span class="muted">—</span>`
      },
      {
        key: 'student_name',
        label: 'Student',
        render: (r) => FeeUi.stackedCell(r.student_name, [r.student_code, r.father_name ? `Father: ${r.father_name}` : ''].filter(Boolean).join(' • '))
      },
      {
        key: 'current_fee',
        label: 'Month Fee',
        num: true,
        render: (r) => {
          if (r.challan_state === 'no_assignment') return '<span class="muted">Not assigned</span>';
          const fee = r.voucher ? r.voucher.current_fee : r.current_fee;
          const disc = r.voucher ? r.voucher.discount : r.discount;
          return FeeUi.stackedCell(Utils.money(fee || 0), Number(disc || 0) > 0 ? `Disc: -${Utils.money(disc)}` : 'Net monthly');
        }
      },
      {
        key: 'previous_balance',
        label: 'Prev. Bal.',
        num: true,
        render: (r) => r.challan_state === 'no_assignment'
          ? '<span class="muted">—</span>'
          : Utils.money(r.voucher ? r.voucher.previous_balance : r.previous_balance)
      },
      {
        key: 'total_payable',
        label: 'Payable / Paid',
        num: true,
        render: (r) => {
          if (r.challan_state === 'no_assignment') return '<span class="muted">—</span>';
          if (r.voucher) {
            return FeeUi.stackedCell(
              Utils.money(r.voucher.total_payable),
              `Paid: ${Utils.money(r.voucher.paid_amount)} • Bal: ${Utils.money(r.voucher.remaining_balance)}`
            );
          }
          return `<strong>${Utils.money(r.total_payable || 0)}</strong>`;
        }
      },
      {
        key: 'status',
        label: 'Status',
        render: (r) => ChallanUi.stateBadge(r)
      }
      ], allStudents, (r) => {
    if (r.challan_state === 'ready') {
      return `<button class="btn btn-primary btn-sm" data-gen-one="${r.id}">Generate Challan</button>`;
    }
    if (r.challan_state === 'no_assignment') {
      return `<button class="btn btn-secondary btn-sm" data-go-assign="${r.id}">Assign Fee</button>`;
    }
    if (r.challan_state === 'cancelled') {
      return `<button class="btn btn-secondary btn-sm" data-view-v="${r.voucher.id}">View</button>`;
    }
    const v = r.voucher;
    const canCancel = Number(v.paid_amount || 0) === 0;
    return `<div class="table-actions">
          <button class="btn btn-ghost btn-sm" data-challan="${v.id}">Print</button>
          <button class="btn btn-secondary btn-sm" data-view-v="${v.id}">View</button>
          ${canCancel ? `<button class="btn btn-danger btn-sm" data-cancel-v="${v.id}">Cancel</button>` : ''}
        </div>`;
      })}</div>` : Utils.empty('No active students found in this class.');

bindRowActions(allStudents.map((s) => s.voucher).filter(Boolean), allStudents);
    };

const bindRowActions = (vouchersList, allStudents = []) => {
  listEl.querySelectorAll('[data-view-v]').forEach((b) => {
    b.onclick = () => ChallanUi.openVoucherModal(Number(b.dataset.viewV), loadOverview);
  });
  listEl.querySelectorAll('[data-challan]').forEach((b) => {
    b.onclick = async () => {
      try { await Challan.printByVoucherId(Number(b.dataset.challan)); }
      catch (e) { Utils.toast(e.message, 'error'); }
    };
  });
  listEl.querySelectorAll('[data-cancel-v]').forEach((b) => {
    b.onclick = () => {
      const v = vouchersList.find((x) => Number(x.id) === Number(b.dataset.cancelV));
      if (v) ChallanUi.openCancelModal(v, loadOverview);
    };
  });
  listEl.querySelectorAll('[data-gen-one]').forEach((b) => {
    b.onclick = () => {
      const row = allStudents.find((s) => Number(s.id) === Number(b.dataset.genOne));
      if (!row) return;
      ChallanUi.openSingleGenerateModal({
        row,
        payload: payload(),
        sessionName: sid.options[sid.selectedIndex]?.text || '',
        className: cid.options[cid.selectedIndex]?.text || '',
        monthLabel: monthSel.options[monthSel.selectedIndex]?.text || '',
        onGenerated: loadOverview
      });
    };
  });
  listEl.querySelectorAll('[data-go-assign]').forEach((b) => {
    b.onclick = goToAssignMissing;
  });
};

const hydrateFallbackPreview = async (p, req) => {
  const [existingVouchers, activeEnrollments] = await Promise.all([
    Utils.api(window.api.vouchers.list, {
      session_id: req.session_id,
      class_id: req.class_id,
      month: req.month,
      year: req.year
    }),
    Utils.api(window.api.enrollments.list, {
      session_id: req.session_id,
      class_id: req.class_id,
      status: 'Active'
    })
  ]);

  const readyByStudent = new Map((p.rows || []).map((r) => [Number(r.id), r]));
  const voucherByStudent = new Map();
  for (const v of existingVouchers) {
    if (!voucherByStudent.has(Number(v.student_id)) || v.status !== 'Cancelled') {
      voucherByStudent.set(Number(v.student_id), v);
    }
  }

  const allStudents = [];
  const seen = new Set();
  let generatedTotal = 0;
  let generatedPaid = 0;
  let generatedOutstanding = 0;
  let missingAssignment = 0;
  let cancelledCount = 0;

  const pushVoucherRow = (base, v) => {
    if (v.status === 'Cancelled') {
      cancelledCount += 1;
      allStudents.push({ ...base, challan_state: 'cancelled', voucher: v });
      return;
    }
    generatedTotal += Number(v.total_payable || 0);
    generatedPaid += Number(v.paid_amount || 0);
    generatedOutstanding += Number(v.remaining_balance || 0);
    allStudents.push({ ...base, challan_state: 'generated', voucher: v });
  };

  for (const e of activeEnrollments) {
    const sidNum = Number(e.student_id);
    seen.add(sidNum);
    const base = {
      id: sidNum,
      student_code: e.student_code,
      student_name: e.student_name,
      father_name: e.father_name,
      guardian_name: e.guardian_name
    };
    const existing = voucherByStudent.get(sidNum);
    if (existing) pushVoucherRow(base, existing);
    else if (readyByStudent.has(sidNum)) allStudents.push({ ...readyByStudent.get(sidNum), challan_state: 'ready' });
    else {
      missingAssignment += 1;
      allStudents.push({ ...base, challan_state: 'no_assignment' });
    }
  }

  for (const v of existingVouchers) {
    const sidNum = Number(v.student_id);
    if (seen.has(sidNum)) continue;
    seen.add(sidNum);
    pushVoucherRow({ id: sidNum, student_code: v.student_code, student_name: v.student_name, father_name: v.father_name }, v);
  }

  return {
    ...p,
    missing_assignment: missingAssignment,
    cancelled_count: cancelledCount,
    generated_total: generatedTotal,
    generated_paid: generatedPaid,
    generated_outstanding: generatedOutstanding,
    all_students: allStudents
  };
};

const loadOverview = async () => {
  const seq = ++loadSeq;
  updateMonthNavButtons();
  const m = ym();
  if (!sid.value || !m.month || !m.year) {
    currentPreview = null;
    currentAllList = [];
    renderAllClassesView();
    return;
  }
  listEl.innerHTML = '<div class="loading-state">Loading…</div>';
  try {
    if (!cid.value) {
      currentPreview = null;
      const rows = await Utils.api(window.api.vouchers.list, {
        session_id: Number(sid.value),
        month: m.month,
        year: m.year
      });
      if (seq !== loadSeq) return;
      currentAllList = rows;
      renderAllClassesView();
    } else {
      currentAllList = null;
      const req = payload();
      let preview = await Utils.api(window.api.vouchers.previewGenerate, req);
      if (!Array.isArray(preview.all_students)) {
        preview = await hydrateFallbackPreview(preview, req);
      }
      if (seq !== loadSeq) return;
      currentPreview = preview;
      renderClassView();
    }
  } catch (e) {
    if (seq !== loadSeq) return;
    listEl.innerHTML = `<div class="error-state">${Utils.esc(e.message)}</div>`;
    Utils.toast(e.message, 'error');
  }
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

const stepMonth = (delta) => {
  const next = monthSel.selectedIndex + delta;
  if (next < 0 || next >= monthSel.options.length) return;
  monthSel.selectedIndex = next;
  monthSel.dispatchEvent(new Event('change', { bubbles: true }));
};

mPrev.onclick = () => stepMonth(-1);
mNext.onclick = () => stepMonth(1);

sid.addEventListener('change', async () => {
  await refreshCls();
  refreshMonths();
  await loadOverview();
});
cid.addEventListener('change', loadOverview);
monthSel.addEventListener('change', loadOverview);

await refreshCls();
refreshMonths();
await loadOverview();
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
