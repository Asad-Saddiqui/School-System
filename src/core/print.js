// Pure HTML builders for everything that gets printed (challans, receipts, statements, reports).
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const money = (n, cur = 'Rs.') => `${cur} ${Number(n || 0).toLocaleString('en-US')}`;
const fmtDate = (iso) => {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d}-${names[Number(m) - 1]}-${y}`;
};

const BASE_CSS = `
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:"Segoe UI",Arial,sans-serif;color:#111;font-size:11px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  @page land{size:A4 landscape;margin:7mm}
  @page port{size:A4 portrait;margin:8mm}
  @page half{size:A5 portrait;margin:8mm}
  .sheet{page-break-after:always;break-after:page;position:relative}
  .sheet:last-child{page-break-after:auto;break-after:auto}
  .sheet.land{page:land}.sheet.port{page:port}.sheet.half{page:half}
  table{width:100%;border-collapse:collapse}
  .right{text-align:right}.muted{color:#555}.bold{font-weight:700}
  .lh{display:flex;align-items:center;justify-content:center;gap:10px}.lh img{height:42px;width:42px;object-fit:contain}.lh h1{margin:0}
`;

const fmtCode = (c) => (c ? `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}` : '');

function statusStamp(text, color) {
  return `<div class="stamp" style="color:${color};border-color:${color}">${esc(text)}</div>`;
}

// ---------------------------------------------------------------------------------------------
// Family challan: ONE table for the whole family. Children are columns (4 per band, the next
// children continue in a new band below), fee heads are rows, so nothing is repeated.
// ---------------------------------------------------------------------------------------------
const MONTH_IDX = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
const headLabel = (d) => String(d).replace(/\s+-\s+[A-Za-z]+\s+\d{4}$/, '').trim();
const periodKey = (label) => {
  const [m, y] = String(label).split(' ');
  return Number(y) * 12 + (MONTH_IDX[m] ?? 0);
};

function numberToWords(n) {
  n = Math.round(Number(n) || 0);
  if (n === 0) return 'Zero';
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen',
    'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const below100 = (x) => (x < 20 ? ones[x] : `${tens[Math.floor(x / 10)]}${x % 10 ? ` ${ones[x % 10]}` : ''}`);
  const below1000 = (x) => (x >= 100 ? `${ones[Math.floor(x / 100)]} Hundred${x % 100 ? ` ${below100(x % 100)}` : ''}` : below100(x));
  const parts = [];
  const crore = Math.floor(n / 10000000); n %= 10000000;
  const lakh = Math.floor(n / 100000); n %= 100000;
  const thousand = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(`${below1000(crore)} Crore`);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (n) parts.push(below1000(n));
  return parts.join(' ');
}

const logoTag = (settings, cls = 'logo') => (settings && settings.school_logo ? `<img class="${cls}" src="${settings.school_logo}" alt="">` : '');

/** Letterhead always comes from the current Settings, amounts always from the frozen challan. */
function letterhead(c, settings) {
  const s = c.snapshot.school || {};
  return {
    name: settings.school_name || s.name, address: settings.school_address ?? s.address, phone: settings.school_phone ?? s.phone,
    bank_name: settings.bank_name || s.bank_name, bank_account: settings.bank_account || s.bank_account, bank_note: settings.bank_note || s.bank_note,
    currency: settings.currency || s.currency || 'Rs.', logo: settings.school_logo || ''
  };
}

/**
 * ONE combined table for the whole family. Every amount is the sum over all children;
 * the children themselves are listed by name in a single "Students" row.
 */
function challanTable(c, s, school) {
  const kids = s.children;
  const t = s.totals;
  const cur = school.currency;
  const m = (v) => Number(v).toLocaleString('en-US');
  const rows = [];
  const row = (label, amount, cls = '', note = '') =>
    `<tr class="${cls}"><td class="lab">${label}${note ? `<span class="inote">${esc(note)}</span>` : ''}</td><td class="num">${amount}</td></tr>`;

  // fee heads, summed over every child
  const heads = [];
  for (const k of kids) for (const l of k.lines) { const hl = headLabel(l.description); if (!heads.includes(hl)) heads.push(hl); }
  for (const hl of heads) {
    const lines = kids.flatMap((k) => k.lines.filter((l) => headLabel(l.description) === hl));
    const count = new Set(kids.filter((k) => k.lines.some((l) => headLabel(l.description) === hl)).map((k) => k.student_id)).size;
    rows.push(row(esc(hl), m(lines.reduce((n, l) => n + l.amount, 0)), '', count > 1 ? `${count} students` : ''));
  }
  const disc = kids.reduce((n, k) => n + k.lines.reduce((x, l) => x + (l.discount || 0), 0), 0);
  if (disc) {
    const reasons = [...new Set(kids.flatMap((k) => k.lines.map((l) => l.discount_note).filter(Boolean)).flatMap((r) => r.split(', ')))];
    rows.push(row('Discount', `-${m(disc)}`, 'disc', reasons.join(', ')));
  }
  if (rows.length) rows.unshift(`<tr class="sec"><td colspan="2">Fees for ${esc(s.month_label)}</td></tr>`);

  // previous dues, one row per month, summed over every child
  const groups = new Map();
  for (const k of kids) {
    for (const p of k.prev) {
      const key = /opening/i.test(p.description) ? 'Previous balance' : p.period_label;
      if (!groups.has(key)) groups.set(key, { heads: new Set(), names: new Set(), sum: 0 });
      const g = groups.get(key);
      g.sum += p.due;
      g.names.add(k.name);
      if (!/opening/i.test(p.description)) g.heads.add(headLabel(p.description));
    }
  }
  const keys = [...groups.keys()].sort((a, b) => (a === 'Previous balance' ? -1 : b === 'Previous balance' ? 1 : periodKey(a) - periodKey(b)));
  if (keys.length) {
    rows.push('<tr class="sec prevsec"><td colspan="2">Previous dues</td></tr>');
    for (const key of keys) {
      const g = groups.get(key);
      const who = g.names.size < kids.length ? ` — ${[...g.names].join(', ')}` : ''; // say whose dues they are when not everyone's
      rows.push(row(esc(key), m(g.sum), 'prev', `${[...g.heads].join(', ')}${who}`));
    }
  }
  if (!rows.length) rows.push('<tr><td colspan="2" class="dash">Nothing to pay</td></tr>');
  return `<table class="mx"><thead><tr><th class="lab">Particulars</th><th class="amt">Amount (${esc(cur)})</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

/** Everything about the amount to pay, kept together at the bottom of the challan. */
function challanTotals(c, s, school) {
  const t = s.totals;
  const cur = school.currency;
  const m = (v) => `${esc(cur)} ${Number(v).toLocaleString('en-US')}`;
  return `<div class="foot">
    <table class="tot">
      <tr><td>Fees for ${esc(s.month_label)}</td><td class="r">${m(t.current)}</td></tr>
      <tr><td>Previous dues</td><td class="r">${m(t.previous)}</td></tr>
      ${t.adjusted ? `<tr class="adj"><td>Already paid / advance adjusted</td><td class="r">- ${m(t.adjusted)}</td></tr>` : ''}
      <tr class="grand"><td>TOTAL PAYABLE</td><td class="r">${m(t.total)}</td></tr>
      ${t.late_fee ? `<tr class="late"><td>After the due date (+ late fee ${m(t.late_fee)})</td><td class="r">${m(t.after_due_total)}</td></tr>` : ''}
    </table>
    <div class="words">Rupees ${esc(numberToWords(t.total))} only</div>
    <div class="sign"><span>Cashier / bank stamp</span><span>Guardian signature</span></div>
  </div>`;
}

function challanCopy(c, label, opts = {}) {
  const s = c.snapshot;
  const mode = opts.mode || 'solo'; // solo = 1 copy per portrait page, row = 3 copies side by side on a landscape page
  const school = opts.school || letterhead(c, {});
  const code = fmtCode(c.code || s.code);
  const stamp = c.status === 'Void' ? statusStamp('VOID', '#b91c1c') : '';
  const bank = school.bank_name || school.bank_account
    ? `<div class="bankbox"><span class="bt">Deposit in </span><b>${esc(school.bank_name || '')}</b>${school.bank_account ? ` &middot; ${esc(school.bank_account)}` : ''}</div>` : '';
  const t = s.totals;
  const students = `<div class="studentsrow"><span class="sl">Students:</span> ${s.children.map((k) =>
    `<b>${esc(k.name)}</b> <i>(${esc([k.class_name, k.section_name].filter(Boolean).join('-'))}${k.roll_no ? ` · Roll ${esc(k.roll_no)}` : ''})</i>`).join(', ')}</div>`;
  return `<div class="copy ${mode}">
    ${stamp}
    <div class="top">
      <div class="brand">${school.logo ? `<img class="logo" src="${school.logo}" alt="">` : ''}
        <div class="who"><div class="school">${esc(school.name)}</div>
          <div class="addr">${esc([school.address, school.phone].filter(Boolean).join('  |  '))}</div></div></div>
      <div class="rt"><div class="copytag">${esc(label)} COPY</div>
        <div class="codebox"><span class="cl">CODE</span><span class="cv">${esc(code)}</span></div></div>
    </div>
    <div class="titlebar"><span>FEE CHALLAN</span><span>${esc(s.month_label)}</span></div>
    <table class="kv">
      <tr><td>Challan no</td><td><b>${esc(c.challan_no)}</b></td><td>Session</td><td>${esc(s.session)}</td></tr>
      <tr><td>Guardian</td><td><b>${esc(s.guardian.name)}</b></td><td>Issued</td><td>${fmtDate(s.issue_date)}</td></tr>
      <tr><td>Phone</td><td>${esc(s.guardian.phone || '-')}</td><td>Due date</td><td><b>${fmtDate(s.due_date)}</b></td></tr>
    </table>
    ${students}
    ${challanTable(c, s, school)}
    ${bank}
    <div class="rules">
      <div>• Deposit the full amount in the bank on or before the due date.</div>
      <div>• Write / quote the challan code on the bank slip.</div>
      <div>• Return the stamped copy to the school office.</div>
      ${t.late_fee ? `<div>• After the due date a late fee of ${money(t.late_fee, school.currency)} is added.</div>` : ''}
      ${school.bank_note ? `<div>• ${esc(school.bank_note)}</div>` : ''}
    </div>
    ${challanTotals(c, s, school)}
    ${c.status === 'Void' && c.void_reason ? `<div class="voidnote">Void: ${esc(c.void_reason)}</div>` : ''}
  </div>`;
}

const CHALLAN_CSS = `
  .copy{position:relative;border:1.2px solid #12303f;padding:9px 11px;font-size:11px;background:#fff;line-height:1.3;display:flex;flex-direction:column}
  .copy.solo{min-height:270mm}
  .top{display:flex;justify-content:space-between;align-items:flex-start;gap:10px;border-bottom:2px solid #12303f;padding-bottom:6px}
  .brand{display:flex;align-items:center;gap:9px;min-width:0}
  img.logo{height:44px;width:44px;object-fit:contain;flex:none}
  .school{font-size:16px;font-weight:800;color:#12303f;line-height:1.15}
  .addr{font-size:9px;color:#555;margin-top:2px}
  .rt{display:flex;flex-direction:column;align-items:flex-end;gap:4px;flex:none}
  .copytag{border:1.2px solid #12303f;padding:1px 8px;font-size:9.5px;font-weight:800;letter-spacing:1px;white-space:nowrap}
  .codebox{border:1.5px solid #12303f;background:#f6f8f9;padding:2px 7px;display:flex;align-items:baseline;gap:6px;white-space:nowrap}
  .codebox .cl{font-size:7.5px;letter-spacing:1.2px;color:#555}
  .codebox .cv{font-family:Consolas,"Courier New",monospace;font-size:14px;font-weight:800;letter-spacing:1.2px}
  .titlebar{display:flex;justify-content:space-between;background:#12303f;color:#fff;padding:4px 10px;margin:7px 0;font-weight:700;letter-spacing:.8px;font-size:12px}
  table.kv{width:100%;font-size:10.5px;border-collapse:collapse;margin-bottom:6px}
  table.kv td{padding:2.5px 4px;border-bottom:1px solid #e3e6e8}
  table.kv td:nth-child(odd){color:#666;width:17%}
  .studentsrow{margin-bottom:7px;padding:5px 7px;background:#f6f8f9;border:1px solid #dde2e5;font-size:10.5px;line-height:1.45}
  .studentsrow .sl{font-size:8.5px;letter-spacing:1px;text-transform:uppercase;color:#666;margin-right:3px}
  .studentsrow i{font-style:normal;color:#555;font-size:9.5px}
  table.mx{width:100%;border-collapse:collapse;margin-bottom:6px;font-size:11px}
  table.mx th{background:#e8eef1;border:1px solid #9fb0b9;padding:4px 7px;font-weight:700;text-align:left}
  table.mx th.amt{text-align:right;width:28%}
  table.mx td{border:1px solid #cfd6da;padding:3px 7px}
  td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
  .dash{color:#999;text-align:center}
  .inote{font-size:.8em;color:#667;margin-left:6px;font-weight:400}
  tr.sec td{background:#12303f10;font-weight:700;font-size:9.5px;letter-spacing:.6px;text-transform:uppercase;color:#12303f;padding:2px 7px}
  tr.prevsec td{background:#fdf1d6;color:#7a4b00}
  tr.prev td.lab,tr.prev .inote{color:#7a4b00}
  tr.disc td{color:#0b7a2b}
  tr.disc .inote{color:#3a9a5b}
  .foot{margin-top:auto;padding-top:8px}
  table.tot{width:100%;border-collapse:collapse;font-size:11.5px}
  table.tot td{padding:3px 8px;border-bottom:1px solid #dfe4e7}
  table.tot td.r{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
  table.tot tr.adj td{color:#0b7a2b}
  table.tot tr.grand td{background:#12303f;color:#fff;font-size:15px;font-weight:800;padding:6px 8px;border-color:#12303f}
  table.tot tr.late td{font-size:10px;color:#7a1d1d;background:#fdf3f3}
  .bankbox{border:1px dashed #667;padding:3px 7px;margin-bottom:5px;font-size:10px}
  .bankbox .bt{font-size:8px;letter-spacing:1px;text-transform:uppercase;color:#666}
  .rules{font-size:9px;color:#444;line-height:1.5}
  .words{margin-top:5px;padding:3px 7px;border:1px solid #cfd6da;font-style:italic;font-size:10.5px}
  .sign{display:flex;justify-content:space-between;margin-top:20px;font-size:9px}
  .sign span{border-top:1px solid #333;padding-top:2px;min-width:36%;text-align:center}
  .voidnote{font-size:9px;color:#b91c1c;margin-top:4px}
  .stamp{position:absolute;top:44%;left:50%;transform:translate(-50%,-50%) rotate(-18deg);font-size:46px;font-weight:800;border:5px solid;padding:2px 18px;opacity:.2;pointer-events:none;white-space:nowrap}

  /* three copies side by side in ONE row of a landscape A4 page */
  .rowpage{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));height:196mm}
  .rowpage .slot{position:relative;overflow:hidden;padding:0 2.4mm}
  .rowpage .slot:first-child{padding-left:0}
  .rowpage .slot:last-child{padding-right:0}
  .rowpage .slot + .slot{border-left:1px dashed #889}
  .rowpage .slot + .slot::before{content:"\\2702";position:absolute;left:-5px;top:2px;font-size:9px;color:#778;background:#fff;padding:1px 0}
  .copy.row{font-size:9.6px;padding:6px 7px;height:100%}
  .copy.row .top{padding-bottom:5px;gap:6px}
  .copy.row img.logo{height:36px;width:36px}
  .copy.row .school{font-size:12.5px} .copy.row .addr{font-size:7.6px}
  .copy.row .copytag{font-size:8.2px;padding:1px 6px}
  .copy.row .codebox{padding:1px 5px;gap:4px} .copy.row .codebox .cv{font-size:11.5px;letter-spacing:.8px} .copy.row .codebox .cl{font-size:6.5px}
  .copy.row .titlebar{font-size:10px;padding:3px 8px;margin:6px 0}
  .copy.row table.kv{font-size:8.9px} .copy.row table.kv td{padding:2px 3px}
  .copy.row table.kv td:nth-child(odd){width:19%}
  .copy.row .studentsrow{padding:4px 6px;font-size:9.4px} .copy.row .studentsrow i{font-size:8.4px}
  .copy.row table.mx{font-size:9.6px} .copy.row table.mx th,.copy.row table.mx td{padding:2.5px 5px}
  .copy.row tr.sec td{font-size:8.2px}
  .copy.row table.tot{font-size:9.8px} .copy.row table.tot tr.grand td{font-size:13px}
  .copy.row .bankbox{font-size:8.6px} .copy.row .rules{font-size:8px} .copy.row .words{font-size:9px}
  .copy.row .sign{margin-top:18px;font-size:8.4px}
  .copy.row .stamp{font-size:28px;border-width:3px}
`;

/**
 * Height (px) one copy needs in the three-in-a-row layout. Numbers come from measuring real renders:
 * rows = fee heads + previous-dues months + discount row + advance row; chips = lines the students row needs.
 */
function estimateHeight(c) {
  const kids = c.snapshot.children;
  const heads = new Set(kids.flatMap((k) => k.lines.map((l) => headLabel(l.description))));
  const prev = new Set(kids.flatMap((k) => k.prev.map((p) => (/opening/i.test(p.description) ? 'Previous balance' : p.period_label))));
  const hasDisc = kids.some((k) => k.lines.some((l) => l.discount)) ? 1 : 0;
  const hasAdj = c.snapshot.totals.adjusted ? 1 : 0;
  const late = c.snapshot.totals.late_fee ? 1 : 0;
  // students row is plain text "Name (Class-Sec · Roll n), Name (...)": about 52 characters per line in a copy
  const chars = 10 + kids.reduce((n, k) => n + String(k.name).length + 18, 0);
  const lines = Math.ceil(chars / 52);
  return ROW_MODEL.base + ROW_MODEL.head * heads.size + ROW_MODEL.prev * prev.size + ROW_MODEL.disc * hasDisc + ROW_MODEL.adj * hasAdj + ROW_MODEL.late * late + ROW_MODEL.chip * (lines - 1);
}
const ROW_MODEL = { base: 430, head: 19, prev: 22, disc: 18, adj: 20, late: 32, chip: 12 };
const ROW_SLOT = 741; // px available for one copy (196mm)
const ROW_SAFETY = 25;
const fitsRow = (c) => estimateHeight(c) <= ROW_SLOT - ROW_SAFETY;

function challansDocument(list, settings, layoutOverride, forceMode) {
  const pref = layoutOverride || settings.challan_layout || 'three';
  const copies = ['BANK', 'PARENT', 'SCHOOL'];
  const sheets = [];
  for (const c of list) {
    const school = letterhead(c, settings);
    let mode = 'solo';
    if (forceMode) mode = forceMode;
    else if (c.status !== 'Void' && pref !== 'separate' && fitsRow(c)) mode = 'row';
    if (mode === 'row') {
      sheets.push(`<section class="sheet land"><div class="rowpage">${copies.map((l) => `<div class="slot">${challanCopy(c, l, { mode: 'row', school })}</div>`).join('')}</div></section>`);
    } else {
      for (const l of copies) sheets.push(`<section class="sheet port">${challanCopy(c, l, { mode: 'solo', school })}</section>`);
    }
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>Challans</title>
    <style>${BASE_CSS}${CHALLAN_CSS}</style></head><body>${sheets.join('')}</body></html>`;
}

function receiptDocument(p, settings) {
  const cur = settings.currency || 'Rs.';
  const kids = p.children.map((ch) => `
    <div class="rk"><div class="bold">${esc(ch.name)} <span class="muted">${esc(ch.code)}</span></div>
    <table>${ch.lines.map((l) => `<tr><td>${esc(l.description)}</td><td class="right">${money(l.amount, '').trim()}</td></tr>`).join('')}
    <tr class="sub"><td>Total</td><td class="right">${money(ch.total, '').trim()}</td></tr></table></div>`).join('');
  const stamp = p.status === 'Reversed' ? statusStamp('REVERSED', '#b91c1c') : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>Receipt ${esc(p.receipt_no)}</title>
  <style>${BASE_CSS}
    .r{border:1px solid #222;padding:12px;position:relative;font-size:12px}
    .r h1{font-size:16px;text-align:center}.r .sub2{text-align:center;font-size:10px;color:#555;margin-bottom:8px}
    .r h2{text-align:center;margin:6px 0;letter-spacing:1px;font-size:13px;border-top:1px solid #222;border-bottom:1px solid #222;padding:3px}
    .meta td{padding:2px 0}.rk{margin:8px 0;border:1px solid #bbb;padding:4px 6px}
    .rk td{padding:2px 4px;border-top:1px solid #eee}.rk .sub td{font-weight:700;border-top:1px solid #888}
    .tot td{padding:3px 4px}.tot .g td{font-size:14px;font-weight:700;border-top:2px solid #111;border-bottom:2px solid #111}
    .sign{display:flex;justify-content:space-between;margin-top:28px;font-size:10px}.sign span{border-top:1px solid #333;padding-top:2px;min-width:40%;text-align:center}
    .stamp{position:absolute;top:40%;left:50%;transform:translate(-50%,-50%) rotate(-18deg);font-size:38px;font-weight:800;border:4px solid;padding:2px 14px;opacity:.28}
  </style></head><body><section class="sheet half"><div class="r">${stamp}
    <div class="lh">${logoTag(settings)}<h1>${esc(settings.school_name)}</h1></div>
    <div class="sub2">${esc([settings.school_address, settings.school_phone].filter(Boolean).join(' | '))}</div>
    <h2>PAYMENT RECEIPT</h2>
    <table class="meta">
      <tr><td><b>Receipt No:</b> ${esc(p.receipt_no)}</td><td class="right"><b>Date:</b> ${fmtDate(p.paid_on)}</td></tr>
      <tr><td><b>Received from:</b> ${esc(p.guardian_name)}</td><td class="right"><b>Method:</b> ${esc(p.method)}${p.reference ? ` (${esc(p.reference)})` : ''}</td></tr>
    </table>
    ${kids || '<div class="muted" style="margin:8px 0">Held as advance credit.</div>'}
    <table class="tot">
      <tr class="g"><td>AMOUNT RECEIVED</td><td class="right">${money(p.amount, cur)}</td></tr>
      ${p.advance > 0 ? `<tr><td>Kept as advance credit</td><td class="right">${money(p.advance, cur)}</td></tr>` : ''}
      <tr><td>Remaining dues of this family</td><td class="right">${money(p.balance_due, cur)}</td></tr>
    </table>
    ${p.note ? `<div class="muted" style="margin-top:6px">Note: ${esc(p.note)}</div>` : ''}
    <div class="sign"><span>Received by${p.user_name ? ` (${esc(p.user_name)})` : ''}</span><span>Guardian</span></div>
  </div></section></body></html>`;
}

function expenseVoucherDocument(e, settings) {
  const cur = settings.currency || 'Rs.';
  const stamp = e.status === 'Void' ? statusStamp('VOID', '#b91c1c') : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(e.voucher_no)}</title><style>${BASE_CSS}
    .r{border:1px solid #222;padding:14px;position:relative;font-size:12px}
    .r h1{font-size:16px;text-align:center}.sub2{text-align:center;font-size:10px;color:#555;margin-bottom:8px}
    .r h2{text-align:center;margin:6px 0;letter-spacing:1px;font-size:13px;border-top:1px solid #222;border-bottom:1px solid #222;padding:3px}
    table.k td{padding:5px 4px;border-bottom:1px solid #ddd}table.k td:first-child{width:34%;color:#555}
    .amt{font-size:20px;font-weight:800;text-align:center;margin:12px 0;padding:8px;border:2px solid #111}
    .sign{display:flex;justify-content:space-between;margin-top:34px;font-size:10px}.sign span{border-top:1px solid #333;padding-top:2px;min-width:30%;text-align:center}
    .stamp{position:absolute;top:40%;left:50%;transform:translate(-50%,-50%) rotate(-18deg);font-size:38px;font-weight:800;border:4px solid;padding:2px 14px;opacity:.2}
  </style></head><body><section class="sheet half"><div class="r">${stamp}
    <div class="lh">${logoTag(settings)}<h1>${esc(settings.school_name)}</h1></div><div class="sub2">${esc([settings.school_address, settings.school_phone].filter(Boolean).join(' | '))}</div>
    <h2>EXPENSE VOUCHER</h2>
    <table class="k">
      <tr><td>Voucher no</td><td><b>${esc(e.voucher_no)}</b></td></tr>
      <tr><td>Date</td><td>${fmtDate(e.spent_on)}</td></tr>
      <tr><td>Category</td><td>${esc(e.head_name)}</td></tr>
      <tr><td>Paid to</td><td>${esc(e.paid_to || '-')}</td></tr>
      <tr><td>Method</td><td>${esc(e.method)}${e.reference ? ` (${esc(e.reference)})` : ''}</td></tr>
      <tr><td>Details</td><td>${esc(e.note || '-')}</td></tr>
    </table>
    <div class="amt">${money(e.amount, cur)}</div>
    <div class="sign"><span>Prepared by${e.user_name ? ` (${esc(e.user_name)})` : ''}</span><span>Approved by</span><span>Received by</span></div>
  </div></section></body></html>`;
}

function tableDocument(title, subtitle, columns, rows, settings) {
  const cur = settings.currency || 'Rs.';
  const cell = (col, r) => {
    const v = r[col.key];
    const text = col.money ? money(v, cur) : esc(v ?? '');
    return `<td class="${col.money || col.right ? 'right' : ''}">${text}</td>`;
  };
  const totals = columns.some((c) => c.sum)
    ? `<tfoot><tr>${columns.map((c, i) => `<td class="${c.money || c.right ? 'right' : ''}"><b>${
      c.sum ? (c.money ? money(rows.reduce((n, r) => n + (Number(r[c.key]) || 0), 0), cur) : rows.reduce((n, r) => n + (Number(r[c.key]) || 0), 0)) : (i === 0 ? 'Total' : '')
    }</b></td>`).join('')}</tr></tfoot>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${BASE_CSS}
    h1{font-size:16px}.sub{color:#555;margin:2px 0 10px}
    table.t th{background:#12303f;color:#fff;text-align:left;padding:4px 6px;font-size:10.5px}
    table.t td{padding:3px 6px;border-bottom:1px solid #ddd}
    table.t th.right{text-align:right}
    table.t tfoot td{border-top:2px solid #111}
  </style></head><body><section class="sheet port">
    <div class="lh" style="justify-content:flex-start">${logoTag(settings)}<h1>${esc(settings.school_name)} - ${esc(title)}</h1></div><div class="sub">${esc(subtitle || '')}</div>
    <table class="t"><thead><tr>${columns.map((c) => `<th class="${c.money || c.right ? 'right' : ''}">${esc(c.label)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${columns.map((c) => cell(c, r)).join('')}</tr>`).join('')}</tbody>${totals}</table>
  </section></body></html>`;
}

function statementDocument(st, settings) {
  const cols = [
    { key: 'date', label: 'Date' }, { key: 'type', label: 'Type' }, { key: 'ref', label: 'Ref' },
    { key: 'description', label: 'Description' }, { key: 'debit', label: 'Charge', money: true },
    { key: 'credit', label: 'Paid', money: true }, { key: 'balance', label: 'Balance', money: true }
  ];
  const sub = `Guardian: ${st.guardian.name}${st.guardian.phone ? ` (${st.guardian.phone})` : ''} - ${
    st.balance > 0 ? `Dues ${money(st.due, settings.currency)}` : st.balance < 0 ? `Advance ${money(st.advance, settings.currency)}` : 'No dues'}`;
  return tableDocument('Guardian Statement', sub, cols, st.entries, settings);
}

module.exports = { esc, money, fmtDate, challansDocument, receiptDocument, tableDocument, statementDocument, expenseVoucherDocument };
