const Challan = (() => {
  function esc(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmt(n) {
    return Math.round(Number(n) || 0).toLocaleString();
  }

  function money(n, symbol = 'Rs.') {
    const s = String(symbol || 'Rs.').replace(/\.$/, '');
    return `${s}. ${fmt(n)}`;
  }

  function phones(school) {
    return [school.phone1, school.phone2].filter(Boolean).map((p) => {
      const d = String(p).replace(/\D/g, '');
      if (d.length === 11) return `${d.slice(0, 4)}-${d.slice(4)}`;
      return p;
    }).join(', ');
  }

  const FOOTNOTES = {
    'INSTITUTE COPY': 'Fee once paid is non-refundable & non-transferable.',
    'STUDENT COPY': 'Please preserve this student copy with bank verification stamp.',
    'BANK COPY': 'Bank copy to be retained for daily branch scroll & audit.'
  };

  function copyHtml(data, partNo, copyLabel) {
    const school = data.school || {};
    const p = data.particulars || {};
    const arrears = data.arrears || [];
    const guardianStudents = data.guardian_students || [];
    const cur = data.currency || 'Rs.';
    const ref = data.challan_ref || '';
    const badge = data.challan_badge || data.student_code || '';
    const voucherNo = data.voucher_number || ref;
    const schoolTitle = (school.name || 'School').toUpperCase();
    const addrLine = [
      school.address || '',
      school.reg_no ? `Regd. No. ${school.reg_no}` : ''
    ].filter(Boolean).join(' • ');

    const arrearRows = arrears.length
      ? arrears.map((r) => `
          <tr>
            <td class="font-sans">${esc(r.month_label)}</td>
            <td class="center status-unpaid">${esc(r.status || 'UNPAID')}</td>
            <td class="right mono bold">${fmt(r.arrear)}</td>
          </tr>`).join('')
      : `<tr><td colspan="3" class="center muted">No previous arrears</td></tr>`;

    return `
<section class="copy-col">
  <div class="copy-body">
    <div class="banner">
      <span class="part">${esc(ref || voucherNo)}</span>
      <span class="copy-title">${esc(copyLabel)}</span>
      <span class="ref">#${esc(badge)}</span>
    </div>

    <div class="masthead">
      <h2>${esc(schoolTitle)}</h2>
      <p class="addr">${esc(addrLine)}</p>
      <p class="ph">Ph: ${esc(phones(school) || '—')}</p>
    </div>

    <div class="bank-box">
      <div class="bank-top">
        <span class="bank-name">${esc(school.bank_name || 'Bank')}</span>
        <span class="bank-branch">${esc(school.bank_branch || '')}</span>
      </div>
      <div class="bank-grid">
        <span class="k">Account Title:</span>
        <span class="v upper">${esc(school.account_title || '')}</span>
        <span class="k">Account No:</span>
        <span class="v mono strong">${esc(school.account_number || '')}</span>
      </div>
    </div>

    ${guardianStudents.length ? `
    <table class="info-table guardian-students-table">
      <thead>
        <tr><th colspan="4">Linked Students — ${esc(data.father_name || '')}</th></tr>
        <tr><th>Student</th><th>Class</th><th>Due Date</th><th class="right">Amount</th></tr>
      </thead>
      <tbody>
        ${guardianStudents.map((student) => `
        <tr>
          <td><strong>${esc(student.student_name)}</strong><br><span class="muted">${esc(student.student_code)}</span></td>
          <td>${esc(student.class_name)}</td>
          <td>${esc(student.due_banner || student.due_date)}</td>
          <td class="right mono bold">${fmt(student.total)}</td>
        </tr>`).join('')}
      </tbody>
    </table>` : `
    <table class="info-table">
      <tr>
        <td class="lab">Student Name</td>
        <td class="val upper strong" colspan="3">${esc(data.student_name || '')}</td>
      </tr>
      <tr>
        <td class="lab">Father's Name</td>
        <td class="val" colspan="3">${esc(data.father_name || '')}</td>
      </tr>
      <tr>
        <td class="lab">Student ID</td>
        <td class="val mono strong">${esc(data.student_code || '')}</td>
        <td class="lab right-lab">Class:</td>
        <td class="val strong">${esc(data.class_name || '')}</td>
      </tr>
      <tr>
        <td class="lab">Fee Month</td>
        <td class="val strong">${esc(data.month_label || '')}</td>
        <td class="lab right-lab">Issue:</td>
        <td class="val mono small">${esc(data.issue_date || '')}</td>
      </tr>
    </table>`}

    <div class="due-banner">
      <span>DUE DATE:</span>
      <span class="due-date">${esc(data.due_banner || data.due_date || '')}</span>
    </div>

    <table class="fee-table">
      <thead>
        <tr>
          <th class="left">Fee Particulars</th>
          <th class="right">Amount (Rs.)</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Monthly Tuition Fee</td>
          <td class="right mono bold">${fmt(p.monthly_fee)}</td>
        </tr>
        <tr>
          <td class="muted">Discount / Concession</td>
          <td class="right mono muted">${fmt(p.discount)}</td>
        </tr>
        <tr>
          <td class="muted">Annual / Examination Fee</td>
          <td class="right mono muted">${fmt(p.annual_fee)}</td>
        </tr>
        <tr class="arrear-row">
          <td class="bold arrear-txt">Previous Arrears Balance</td>
          <td class="right mono strong arrear-txt">${fmt(p.arrear)}</td>
        </tr>
        <tr class="payable-row">
          <td class="upper strong">Payable within Due Date</td>
          <td class="right mono strong">${esc(money(p.payable || data.total, cur))}</td>
        </tr>
        ${Number(p.late_fee) > 0 ? `
        <tr class="late-row">
          <td class="muted italic">Late Fee Surcharge (+Rs ${fmt(p.late_fee)})</td>
          <td class="right mono bold">${esc(money(p.after_late, cur))}</td>
        </tr>` : `
        <tr class="late-row">
          <td class="muted italic">Late Fee Surcharge (+Rs 0)</td>
          <td class="right mono bold">${esc(money(p.payable || data.total, cur))}</td>
        </tr>`}
      </tbody>
    </table>

    <div class="arrears-block">
      <div class="arrears-head">
        <span>Arrears Breakdown</span>
        <span class="mono muted">${esc(data.arrears_range || '')}</span>
      </div>
      <table class="fee-table arrears-table">
        <thead>
          <tr>
            <th class="left">Month</th>
            <th class="center">Status</th>
            <th class="right">Arrear Amount</th>
          </tr>
        </thead>
        <tbody>${arrearRows}</tbody>
      </table>
    </div>

    <div class="total-box">
      <div class="total-top">
        <div>
          <span class="total-label">Total Payable Amount</span>
          <span class="total-amt">${esc(money(data.total, cur))}/-</span>
        </div>
        <div class="challan-badge">CHALLAN # ${esc(badge)}</div>
      </div>
      ${data.total_words ? `<p class="words">${esc(data.total_words)}</p>` : ''}
    </div>
  </div>

  <div class="sign-block">
    <div class="sign-grid">
      <div>
        <div class="stamp-box">Bank Stamp</div>
        <span>Stamp &amp; Date</span>
      </div>
      <div class="sign-line-wrap">
        <div class="sign-line"></div>
        <span>Cashier / Teller</span>
      </div>
      <div class="sign-line-wrap">
        <div class="sign-line"></div>
        <span>Authorized Officer</span>
      </div>
    </div>
    <p class="footnote">${esc(FOOTNOTES[copyLabel] || '')}</p>
  </div>
</section>`;
  }

  function styles() {
    return `<style>
*{box-sizing:border-box;margin:0;padding:0;border-radius:0!important}
body{font-family:Arial,Helvetica,sans-serif;background:#f1f5f9;color:#0f172a;font-size:11.5px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.no-print{display:block}
.toolbar{max-width:1360px;margin:10px auto 8px;padding:0 10px}
.toolbar-inner{background:#fff;border:1px solid #cbd5e1;padding:8px 10px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px}
.brand{display:flex;align-items:center;gap:8px}
.brand-mark{background:#0f172a;color:#fff;padding:5px 8px;font-family:ui-monospace,Consolas,monospace;font-weight:800;font-size:10px;letter-spacing:.06em}
.brand h1{font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.02em}
.brand .sub{font-size:10px;color:#475569;margin-top:1px}
.badge{display:inline-block;margin-left:6px;padding:2px 6px;font-size:9px;font-weight:800;background:#e2e8f0;border:1px solid #94a3b8;vertical-align:middle}
.actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.chip{background:#f8fafc;border:1px solid #cbd5e1;padding:5px 8px;font-size:11px}
.chip b{font-family:ui-monospace,Consolas,monospace}
.btn{border:1px solid #0f172a;padding:6px 10px;font-size:11px;font-weight:800;cursor:pointer;background:#0f172a;color:#fff}
.btn.light{background:#fff;color:#1e293b;border-color:#94a3b8}

.sheet-wrap{max-width:1360px;margin:0 auto 12px;padding:0 6px}
.challan-container{background:#fff;border:2px solid #0f172a;padding:4px}
.copies{display:grid;grid-template-columns:1fr 1fr 1fr;gap:0;min-height:185mm}
.copy-col{padding:6px 7px;display:flex;flex-direction:column;justify-content:space-between;border-right:1px dashed #94a3b8;min-height:185mm}
.copy-col:last-child{border-right:0}
.copy-body{flex:1 1 auto}

.banner{background:#0f172a;color:#fff;display:flex;align-items:center;justify-content:space-between;padding:5px 7px;margin-bottom:5px;border:1px solid #0f172a;gap:4px}
.banner .part{font-size:9px;font-family:ui-monospace,Consolas,monospace;font-weight:800;letter-spacing:.02em;white-space:nowrap}
.banner .copy-title{font-size:10.5px;font-weight:900;letter-spacing:.06em;text-transform:uppercase;text-align:center;flex:1}
.banner .ref{font-size:9.5px;font-family:ui-monospace,Consolas,monospace;color:#e2e8f0;font-weight:800;white-space:nowrap}

.masthead{text-align:center;border-bottom:2px solid #1e293b;padding-bottom:5px;margin-bottom:5px}
.masthead h2{font-size:11.5px;font-weight:900;line-height:1.2;text-transform:uppercase;letter-spacing:.01em}
.masthead .addr{font-size:8.5px;font-weight:800;color:#334155;text-transform:uppercase;margin-top:2px}
.masthead .ph{font-size:8.5px;color:#475569;font-weight:600;margin-top:2px}

.bank-box{border:1px solid #0f172a;padding:5px 6px;margin-bottom:5px;background:#f8fafc}
.bank-top{display:flex;justify-content:space-between;align-items:baseline;border-bottom:1px solid #cbd5e1;padding-bottom:3px;margin-bottom:4px;gap:4px}
.bank-name{font-size:9.5px;font-weight:900;text-transform:uppercase;letter-spacing:.02em}
.bank-branch{font-size:8px;font-weight:700;color:#475569;white-space:nowrap}
.bank-grid{display:grid;grid-template-columns:32% 68%;gap:2px 4px;font-size:9px;line-height:1.3}
.bank-grid .k{font-weight:700;color:#475569}
.bank-grid .v{font-weight:800;color:#0f172a}
.bank-grid .upper{text-transform:uppercase}
.bank-grid .mono,.mono{font-family:ui-monospace,Consolas,monospace}
.bank-grid .strong,.strong,.bold{font-weight:900}

.info-table,.fee-table{width:100%;border-collapse:collapse;margin-bottom:5px}
.info-table td{border:1px solid #cbd5e1;padding:4px 6px;font-size:9px;line-height:1.3}
.guardian-students-table th,.guardian-students-table td{border:1px solid #cbd5e1;padding:3px 4px;font-size:7.5px;line-height:1.2;vertical-align:top}
.guardian-students-table th{background:#f1f5f9;font-weight:800;text-align:left}
.guardian-students-table th.right{text-align:right}
.info-table .lab{background:#f1f5f9;font-weight:800;color:#334155;width:82px;white-space:nowrap}
.info-table .right-lab{width:44px;text-align:right}
.info-table .val{font-weight:700;color:#0f172a}
.info-table .upper{text-transform:uppercase}
.info-table .small{font-size:8.5px}

.due-banner{display:flex;align-items:center;justify-content:space-between;border:1.5px solid #0f172a;background:#fef3c7;padding:5px 7px;margin-bottom:5px}
.due-banner span:first-child{font-size:9px;font-weight:900;text-transform:uppercase;letter-spacing:.03em}
.due-date{font-family:ui-monospace,Consolas,monospace;font-weight:900;font-size:11px;color:#b91c1c;letter-spacing:.04em}

.fee-table th,.fee-table td{border:1px solid #1e293b;padding:4px 6px;font-size:9px;line-height:1.3}
.fee-table th{background:#e2e8f0;font-weight:800}
.fee-table .left,.left{text-align:left}
.fee-table .right,.right{text-align:right}
.fee-table .center,.center{text-align:center}
.fee-table .muted,.muted{color:#475569}
.italic{font-style:italic}
.arrear-row{background:#fff1f2}
.arrear-txt{color:#9f1239!important}
.payable-row{background:#f1f5f9;border-top:1.5px solid #0f172a}
.payable-row td{font-size:9px}
.late-row td{font-size:8.5px;padding-top:4px;padding-bottom:4px}
.status-unpaid{color:#b91c1c;font-weight:900;font-family:Arial,sans-serif}

.arrears-block{margin-bottom:5px}
.arrears-head{border:1px solid #0f172a;border-bottom:0;background:#f1f5f9;padding:3px 6px;display:flex;justify-content:space-between;align-items:center;font-size:8px;font-weight:900;text-transform:uppercase}
.arrears-table th,.arrears-table td{font-size:8.5px;padding:3px 5px}

.total-box{border:1.5px solid #020617;background:#f8fafc;padding:6px 7px;margin-bottom:6px}
.total-top{display:flex;justify-content:space-between;align-items:center;gap:6px}
.total-label{display:block;font-size:8px;font-weight:900;text-transform:uppercase;letter-spacing:.04em;color:#334155;margin-bottom:2px}
.total-amt{display:block;font-family:ui-monospace,Consolas,monospace;font-weight:900;font-size:13px;line-height:1.15;color:#020617}
.challan-badge{border:1px solid #0f172a;background:#fff;padding:4px 6px;font-size:8.5px;font-family:ui-monospace,Consolas,monospace;font-weight:800;white-space:nowrap}
.words{font-size:7.5px;font-weight:800;color:#475569;text-transform:uppercase;margin-top:3px;padding-top:3px;border-top:1px solid #cbd5e1;line-height:1.3}

.sign-block{border-top:1px solid #1e293b;padding-top:5px;margin-top:auto}
.sign-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;text-align:center;font-size:7.5px}
.stamp-box{height:28px;border:1px solid #94a3b8;background:#f8fafc;display:flex;align-items:center;justify-content:center;font-size:7px;font-weight:800;color:#64748b;text-transform:uppercase}
.sign-line-wrap{display:flex;flex-direction:column;justify-content:flex-end}
.sign-line{border-bottom:1px solid #0f172a;margin-bottom:2px;height:24px}
.sign-grid span{font-weight:700;color:#334155}
.footnote{font-size:6.5px;color:#64748b;text-align:center;margin-top:4px;text-transform:uppercase;letter-spacing:.02em;line-height:1.2}

@media print{
  body{background:#fff!important;margin:0!important;padding:0!important}
  .no-print{display:none!important}
  .sheet-wrap{max-width:none;margin:0;padding:0}
  .challan-container{box-shadow:none!important;border:1px solid #000!important;width:100%!important;max-width:100%!important;padding:0!important;margin:0!important}
  .copies{min-height:190mm}
  .copy-col{min-height:190mm;page-break-inside:avoid}
  @page{size:A4 landscape;margin:4mm}
}
</style>`;
  }

  function pageHtml(data) {
    const school = data.school || {};
    const shortCode = school.short_code || 'SLS-MZD';
    return `
<header class="no-print toolbar">
  <div class="toolbar-inner">
    <div class="brand">
      <div class="brand-mark">${esc(shortCode)}</div>
      <div>
        <h1>${esc((school.name || 'School').toUpperCase())}
          <span class="badge">BANK CHALLAN</span>
        </h1>
        <div class="sub">Automated 3-Part Fee Deposit Slip (Institute Copy • Student Copy • Bank Copy)</div>
      </div>
    </div>
    <div class="actions">
      <div class="chip">Challan No: <b>${esc(data.challan_ref || data.voucher_number || '')}</b></div>
      <button class="btn" id="btn-print">Print Challan (A4 Landscape)</button>
      <button class="btn light" id="btn-pdf">Download PDF</button>
    </div>
  </div>
</header>
<main class="sheet-wrap">
  <div class="challan-container" id="print-root">
    <div class="copies">
      ${copyHtml(data, 'PART-01', 'INSTITUTE COPY')}
      ${copyHtml(data, 'PART-02', 'STUDENT COPY')}
      ${copyHtml(data, 'PART-03', 'BANK COPY')}
    </div>
  </div>
</main>`;
  }

  function documentHtml(challans) {
    const list = Array.isArray(challans) ? challans : [challans];
    const pages = list.map((d, i) =>
      `${i > 0 ? '<div class="page-break"></div>' : ''}${pageHtml(d)}`
    ).join('');
    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Fee Challan</title>
  ${styles()}
  <style>.page-break{page-break-before:always;height:0}</style>
</head>
<body>
${pages}
<script>
  document.getElementById('btn-print')?.addEventListener('click', function () {
    window.print();
  });
  document.getElementById('btn-pdf')?.addEventListener('click', async function () {
    try {
      if (window.api && window.api.challan && window.api.challan.savePdf) {
        var html = '<!DOCTYPE html>' + document.documentElement.outerHTML;
        var res = await window.api.challan.savePdf(html);
        if (res && res.canceled) return;
        if (res && res.path) alert('PDF saved:\\n' + res.path);
        else alert('PDF saved');
      } else {
        window.print();
      }
    } catch (e) {
      alert(e.message || 'PDF failed');
    }
  });
</script>
</body>
</html>`;
  }

  function combineForGuardian(challans, guardian) {
    const list = Array.isArray(challans) ? challans : [challans];
    if (!list.length) throw new Error('No challans to combine');

    const first = list[0];
    const sum = (key) => list.reduce((total, challan) =>
      total + Number(challan.particulars?.[key] || 0), 0);
    const total = list.reduce((value, challan) => value + Number(challan.total || 0), 0);
    const dueDates = [...new Set(list.map((challan) => challan.due_banner || challan.due_date).filter(Boolean))];
    const combinedArrears = new Map();
    for (const challan of list) {
      for (const arrear of challan.arrears || []) {
        const current = combinedArrears.get(arrear.month_label) || {
          month_label: arrear.month_label,
          status: 'UNPAID',
          arrear: 0,
          paid: 0
        };
        current.arrear += Number(arrear.arrear || 0);
        current.paid += Number(arrear.paid || 0);
        if (current.paid > 0) current.status = 'PARTIAL';
        combinedArrears.set(arrear.month_label, current);
      }
    }
    const arrears = [...combinedArrears.values()];
    const studentNames = [...new Set(list.map((challan) => challan.class_name).filter(Boolean))];

    return {
      ...first,
      challan_ref: `G-${guardian.id}-${first.fee_month}-${first.fee_year}`,
      voucher_number: `Guardian ${guardian.guardian_name} — ${first.month_label}`,
      challan_badge: `GUARDIAN ${guardian.id}`,
      student_code: `${list.length} STUDENTS`,
      student_name: list.map((challan) => challan.student_name).join(', '),
      father_name: guardian.guardian_name,
      class_name: studentNames.join(', '),
      due_date: dueDates.length === 1 ? first.due_date : '',
      due_banner: dueDates.length === 1 ? dueDates[0] : 'VARIES — SEE STUDENT DETAILS',
      arrears,
      arrears_range: arrears.length
        ? `${arrears[0].month_label} - ${arrears[arrears.length - 1].month_label}`
        : '',
      particulars: {
        ...first.particulars,
        monthly_fee: sum('monthly_fee'),
        discount: sum('discount'),
        annual_fee: sum('annual_fee'),
        arrear: sum('arrear'),
        late_fee: sum('late_fee'),
        payable: total,
        after_late: list.reduce((value, challan) =>
          value + Number(challan.particulars?.after_late || challan.total || 0), 0)
      },
      total,
      total_words: '',
      guardian_students: list.map((challan) => ({
        student_name: challan.student_name,
        student_code: challan.student_code,
        class_name: challan.class_name,
        due_date: challan.due_date,
        due_banner: challan.due_banner,
        total: challan.total
      }))
    };
  }

  async function printByVoucherId(voucherId) {
    const data = await Utils.api(window.api.vouchers.challan, voucherId);
    await openPrint(data);
    return data;
  }

  async function printBatch(filters) {
    const rows = await Utils.api(window.api.vouchers.challanBatch, filters);
    if (!rows.length) throw new Error('No vouchers found to print');
    await openPrint(rows);
    return rows;
  }

  async function openPrint(data, { pdf = false } = {}) {
    const html = documentHtml(data);
    try {
      if (pdf) {
        if (!window.api?.challan?.savePdf) throw new Error('PDF API not available — restart app');
        const res = await window.api.challan.savePdf(html);
        if (res?.canceled) return;
        if (res?.path) Utils.toast(`PDF saved: ${res.path}`);
        else Utils.toast('PDF saved');
        return;
      }

      if (window.api?.challan?.open) {
        await window.api.challan.open(html);
        Utils.toast('Challan opened');
        return;
      }

      // Fallback: in-app overlay if IPC missing
      showInAppPreview(html);
    } catch (e) {
      console.error(e);
      Utils.toast(e.message || 'Unable to open challan', 'error');
      showInAppPreview(html);
    }
  }

  function showInAppPreview(html) {
    let host = document.getElementById('challan-overlay');
    if (!host) {
      host = document.createElement('div');
      host.id = 'challan-overlay';
      host.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,.55);display:flex;flex-direction:column;';
      document.body.appendChild(host);
    }
    host.innerHTML = `
      <div style="background:#0f172a;color:#fff;padding:10px 14px;display:flex;justify-content:space-between;align-items:center;flex-shrink:0">
        <strong>Fee Challan Preview</strong>
        <div style="display:flex;gap:8px">
          <button id="challan-ov-print" style="padding:6px 12px;font-weight:700;cursor:pointer">Print</button>
          <button id="challan-ov-close" style="padding:6px 12px;font-weight:700;cursor:pointer">Close</button>
        </div>
      </div>
      <iframe id="challan-frame" style="flex:1;width:100%;border:0;background:#fff"></iframe>
    `;
    host.style.display = 'flex';
    const frame = host.querySelector('#challan-frame');
    const doc = frame.contentDocument || frame.contentWindow.document;
    doc.open();
    doc.write(html);
    doc.close();
    host.querySelector('#challan-ov-close').onclick = () => { host.style.display = 'none'; host.innerHTML = ''; };
    host.querySelector('#challan-ov-print').onclick = () => {
      try { frame.contentWindow.focus(); frame.contentWindow.print(); }
      catch (_) { Utils.toast('Print failed', 'error'); }
    };
  }

  async function downloadPdf(data) {
    return openPrint(data, { pdf: true });
  }

  return { printByVoucherId, printBatch, openPrint, downloadPdf, documentHtml, combineForGuardian };
})();
