/* Small SVG/HTML chart kit (no libraries). Colours come from CSS variables (validated dark palette). */
const SVGNS = 'http://www.w3.org/2000/svg';
function sv(tag, attrs, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== undefined && v !== null) el.setAttribute(k, v);
  kids.flat().forEach((c) => { if (c) el.append(c.nodeType ? c : document.createTextNode(String(c))); });
  return el;
}
const SERIES = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)'];

/* ---------- tooltip ---------- */
const tipEl = (() => { const t = h('div', { class: 'tip' }); document.body.append(t); return t; })();
function showTip(html, ev) {
  tipEl.replaceChildren(...html);
  tipEl.style.display = 'block';
  const r = tipEl.getBoundingClientRect();
  let x = ev.clientX + 14; let y = ev.clientY + 14;
  if (x + r.width > innerWidth - 8) x = ev.clientX - r.width - 14;
  if (y + r.height > innerHeight - 8) y = ev.clientY - r.height - 14;
  tipEl.style.left = `${Math.max(8, x)}px`; tipEl.style.top = `${Math.max(8, y)}px`;
}
const hideTip = () => { tipEl.style.display = 'none'; };
const tipRow = (color, label, value) => h('div', { class: 'tiprow' }, color ? h('i', { style: `background:${color}` }) : null, h('span', {}, label), h('b', {}, value));

/* ---------- helpers ---------- */
function short(n) {
  const a = Math.abs(n);
  if (a >= 1e6) return `${+(n / 1e6).toFixed(1)}M`;
  if (a >= 1e3) return `${+(n / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k`;
  return String(Math.round(n));
}
function niceScale(max, ticks = 4) {
  if (max <= 0) return { max: 1, step: 1 };
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  return { max: step * ticks, step };
}
/** Draws into `box` now and again whenever its width changes. */
function responsive(box, draw) {
  let last = 0;
  const run = () => { const w = Math.floor(box.clientWidth); if (w > 40 && w !== last) { last = w; box.replaceChildren(draw(w)); } };
  requestAnimationFrame(run);
  if (window.ResizeObserver) new ResizeObserver(run).observe(box);
}
function legend(series) {
  if (series.length < 2) return null;
  return h('div', { class: 'legend' }, series.map((s) => h('span', {}, h('i', { style: `background:${s.color}` }), s.name)));
}
function topRounded(x, y, w, hgt, r = 4) {
  if (hgt <= 0) return '';
  const rr = Math.min(r, w / 2, hgt);
  return `M${x},${y + hgt} L${x},${y + rr} Q${x},${y} ${x + rr},${y} L${x + w - rr},${y} Q${x + w},${y} ${x + w},${y + rr} L${x + w},${y + hgt} Z`;
}

/* ---------- grouped vertical bars ---------- */
function barChart({ labels, series, height = 240, format = money }) {
  const box = h('div', { class: 'chartbox' });
  const wrap = h('div', {}, legend(series), box);
  responsive(box, (W) => {
    const m = { l: 46, r: 8, t: 10, b: 26 };
    const iw = W - m.l - m.r; const ih = height - m.t - m.b;
    const { max, step } = niceScale(Math.max(1, ...series.flatMap((s) => s.values)));
    const svg = sv('svg', { width: W, height, viewBox: `0 0 ${W} ${height}`, role: 'img', 'aria-label': 'bar chart' });
    for (let v = 0; v <= max; v += step) {
      const y = m.t + ih - (v / max) * ih;
      svg.append(sv('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, class: v === 0 ? 'axis' : 'grid' }), sv('text', { x: m.l - 6, y: y + 4, class: 'tick', 'text-anchor': 'end' }, short(v)));
    }
    const gw = iw / labels.length;
    const bw = Math.max(3, Math.min(22, (gw * 0.72 - (series.length - 1) * 2) / series.length));
    labels.forEach((lab, i) => {
      const gx = m.l + i * gw + (gw - (bw * series.length + (series.length - 1) * 2)) / 2;
      series.forEach((s, j) => {
        const hgt = (s.values[i] / max) * ih;
        if (hgt > 0) svg.append(sv('path', { d: topRounded(gx + j * (bw + 2), m.t + ih - hgt, bw, hgt), fill: s.color }));
      });
      if (labels.length <= 14 || i % 2 === 0) svg.append(sv('text', { x: m.l + i * gw + gw / 2, y: height - 8, class: 'tick', 'text-anchor': 'middle' }, lab));
      const hit = sv('rect', { x: m.l + i * gw, y: m.t, width: gw, height: ih, fill: 'transparent' });
      hit.addEventListener('mousemove', (ev) => showTip([h('div', { class: 'tiptitle' }, lab), ...series.map((s) => tipRow(s.color, s.name, format(s.values[i])))], ev));
      hit.addEventListener('mouseleave', hideTip);
      svg.append(hit);
    });
    return svg;
  });
  return wrap;
}

/* ---------- line / area over time ---------- */
function lineChart({ labels, tipLabels, series, height = 230, area = true, format = money }) {
  const box = h('div', { class: 'chartbox' });
  const wrap = h('div', {}, legend(series), box);
  responsive(box, (W) => {
    const m = { l: 46, r: 12, t: 10, b: 26 };
    const iw = W - m.l - m.r; const ih = height - m.t - m.b;
    const { max, step } = niceScale(Math.max(1, ...series.flatMap((s) => s.values)));
    const n = labels.length;
    const X = (i) => m.l + (n === 1 ? iw / 2 : (i / (n - 1)) * iw);
    const Y = (v) => m.t + ih - (v / max) * ih;
    const svg = sv('svg', { width: W, height, viewBox: `0 0 ${W} ${height}`, role: 'img', 'aria-label': 'line chart' });
    for (let v = 0; v <= max; v += step) {
      svg.append(sv('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: v === 0 ? 'axis' : 'grid' }), sv('text', { x: m.l - 6, y: Y(v) + 4, class: 'tick', 'text-anchor': 'end' }, short(v)));
    }
    const every = Math.ceil(n / 7);
    labels.forEach((lab, i) => { if (i % every === 0 || i === n - 1) svg.append(sv('text', { x: X(i), y: height - 8, class: 'tick', 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }, lab)); });
    series.forEach((s, k) => {
      const pts = s.values.map((v, i) => `${X(i)},${Y(v)}`);
      if (area && k === 0) svg.append(sv('path', { d: `M${X(0)},${Y(0)} L${pts.join(' L')} L${X(n - 1)},${Y(0)} Z`, fill: s.color, opacity: 0.14 }));
      svg.append(sv('path', { d: `M${pts.join(' L')}`, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    });
    const cross = sv('line', { y1: m.t, y2: m.t + ih, class: 'cross', style: 'display:none' });
    const dots = series.map((s) => sv('circle', { r: 4.5, fill: s.color, stroke: 'var(--surface)', 'stroke-width': 2, style: 'display:none' }));
    svg.append(cross, ...dots);
    const hit = sv('rect', { x: m.l, y: m.t, width: iw, height: ih, fill: 'transparent' });
    hit.addEventListener('mousemove', (ev) => {
      const r = svg.getBoundingClientRect();
      const i = Math.max(0, Math.min(n - 1, Math.round(((ev.clientX - r.left - m.l) / iw) * (n - 1))));
      cross.setAttribute('x1', X(i)); cross.setAttribute('x2', X(i)); cross.style.display = '';
      dots.forEach((d, k) => { d.setAttribute('cx', X(i)); d.setAttribute('cy', Y(series[k].values[i])); d.style.display = ''; });
      showTip([h('div', { class: 'tiptitle' }, (tipLabels || labels)[i]), ...series.map((s) => tipRow(s.color, s.name, format(s.values[i])))], ev);
    });
    hit.addEventListener('mouseleave', () => { cross.style.display = 'none'; dots.forEach((d) => { d.style.display = 'none'; }); hideTip(); });
    svg.append(hit);
    return svg;
  });
  return wrap;
}

/* ---------- donut + legend list ---------- */
function donut({ items, centerLabel = 'Total', format = money, size = 168 }) {
  const total = items.reduce((n, i) => n + i.value, 0);
  if (!total) return h('div', { class: 'empty' }, 'No data yet.');
  const svg = sv('svg', { width: size, height: size, viewBox: `0 0 ${size} ${size}`, role: 'img', 'aria-label': 'donut chart' });
  const cx = size / 2; const r = size / 2 - 12; const sw = 22;
  let ang = -Math.PI / 2;
  items.forEach((it, i) => {
    if (!it.value) return;
    const frac = it.value / total;
    const a2 = ang + frac * Math.PI * 2;
    const large = frac > 0.5 ? 1 : 0;
    const p = (a) => `${cx + r * Math.cos(a)},${cx + r * Math.sin(a)}`;
    const color = it.color || SERIES[i % SERIES.length];
    const path = frac >= 0.9999
      ? sv('circle', { cx, cy: cx, r, fill: 'none', stroke: color, 'stroke-width': sw })
      : sv('path', { d: `M${p(ang)} A${r},${r} 0 ${large} 1 ${p(a2)}`, fill: 'none', stroke: color, 'stroke-width': sw, 'stroke-linecap': 'butt' });
    path.addEventListener('mousemove', (ev) => showTip([tipRow(color, it.label, format(it.value)), h('div', { class: 'tiptitle' }, `${(frac * 100).toFixed(1)}% of ${format(total)}`)], ev));
    path.addEventListener('mouseleave', hideTip);
    svg.append(path);
    ang = a2;
  });
  svg.append(sv('text', { x: cx, y: cx - 2, class: 'dlabel', 'text-anchor': 'middle' }, centerLabel), sv('text', { x: cx, y: cx + 18, class: 'dvalue', 'text-anchor': 'middle' }, short(total)));
  const list = h('div', { class: 'dlist' }, items.map((it, i) => h('div', { class: 'drow' },
    h('i', { style: `background:${it.color || SERIES[i % SERIES.length]}` }), h('span', {}, it.label), h('b', {}, format(it.value)), h('em', {}, `${Math.round((it.value / total) * 100)}%`))));
  return h('div', { class: 'donutwrap' }, svg, list);
}

/* ---------- horizontal bars with direct value labels ---------- */
function hbars({ items, color = 'var(--s1)', format = money, max }) {
  if (!items.length) return h('div', { class: 'empty' }, 'No data yet.');
  const top = max || Math.max(1, ...items.map((i) => i.value));
  return h('div', { class: 'hbars' }, items.map((it, i) => {
    const c = it.color || (Array.isArray(color) ? color[i % color.length] : color);
    const row = h('div', { class: 'hrow' }, h('span', { class: 'hl', title: it.label }, it.label),
      h('div', { class: 'htrack' }, h('div', { class: 'hfill', style: `width:${Math.max(1.5, (it.value / top) * 100)}%;background:${c}` })),
      h('b', { class: 'hv' }, format(it.value)));
    row.addEventListener('mousemove', (ev) => showTip([tipRow(c, it.label, format(it.value)), ...(it.note ? [h('div', { class: 'tiptitle' }, it.note)] : [])], ev));
    row.addEventListener('mouseleave', hideTip);
    return row;
  }));
}

/* ---------- stacked status bar (status colours + icon + label, never colour alone) ---------- */
function statusBar(fs) {
  const parts = [
    { key: 'paid', label: 'Paid', icon: '✔', color: 'var(--good)' },
    { key: 'partial', label: 'Partly paid', icon: '◐', color: 'var(--warn)' },
    { key: 'unpaid', label: 'Unpaid', icon: '✖', color: 'var(--crit)' }
  ];
  const total = parts.reduce((n, p) => n + fs[p.key].n, 0);
  if (!total) return h('div', { class: 'empty' }, 'No challans yet.');
  return h('div', {},
    h('div', { class: 'stackbar' }, parts.filter((p) => fs[p.key].n).map((p) => {
      const seg = h('i', { style: `flex:${fs[p.key].n};background:${p.color}` });
      seg.addEventListener('mousemove', (ev) => showTip([tipRow(p.color, p.label, `${fs[p.key].n} challans`), h('div', { class: 'tiptitle' }, `Still due ${money(fs[p.key].amount)}`)], ev));
      seg.addEventListener('mouseleave', hideTip);
      return seg;
    })),
    h('div', { class: 'statuslist' }, parts.map((p) => h('div', { class: 'srow' },
      h('span', { class: 'sicon', style: `color:${p.color}` }, p.icon), h('span', {}, p.label), h('b', {}, `${fs[p.key].n}`), h('em', {}, fs[p.key].amount ? `${money(fs[p.key].amount)} due` : '—')))));
}

/* ---------- card with a Chart / Table switch (every chart has a table view) ---------- */
function chartCard({ title, sub, chart, table, wide = false }) {
  const body = h('div', { class: 'cc-body' }, chart);
  let showTable = false;
  const btn = h('button', { class: 'btn small ghost', title: 'Switch between chart and table', onclick: () => {
    showTable = !showTable;
    body.replaceChildren(showTable ? dataTable({ columns: table.columns, rows: table.rows, empty: 'No data yet.' }) : chart);
    btn.textContent = showTable ? 'Chart' : 'Table';
  } }, 'Table');
  return h('div', { class: `card chartcard ${wide ? 'wide' : ''}` },
    h('div', { class: 'cc-head' }, h('div', {}, h('h3', {}, title), sub ? h('div', { class: 'hint' }, sub) : null), table ? btn : null), body);
}
