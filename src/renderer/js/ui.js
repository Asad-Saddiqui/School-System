/* Shared UI helpers: DOM builder, modals, forms, tables, formatting. */
const state = { user: null, sessions: [], sessionId: null, settings: {}, page: 'dashboard' };
const pages = {};

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (c) => {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) c.forEach(add);
    else el.append(c.nodeType ? c : document.createTextNode(String(c)));
  };
  kids.forEach(add);
  if (attrs && attrs.value !== undefined && tag === 'select') el.value = attrs.value;
  return el;
}
const $ = (sel, root = document) => root.querySelector(sel);

/* ---------- formatting ---------- */
const money = (n) => `${state.settings.currency || 'Rs.'} ${Number(n || 0).toLocaleString('en-US')}`;
const num = (n) => Number(n || 0).toLocaleString('en-US');
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function fmtDate(iso) {
  if (!iso) return '';
  const [y, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}-${MON[Number(m) - 1]}-${y}`;
}
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/* ---------- toasts ---------- */
function toast(msg, kind = '') {
  const t = h('div', { class: `toast ${kind}` }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), kind === 'err' ? 6500 : 3200);
}

/* ---------- API ---------- */
async function api(method, args) {
  const r = await window.native.call(method, args || {});
  if (!r.ok) throw new Error(r.error);
  return r.data;
}
/** Runs fn; shows any error as a toast. Returns undefined on failure. */
async function safe(fn) {
  try { return await fn(); } catch (e) { toast(e.message || String(e), 'err'); return undefined; }
}

/* ---------- modal ---------- */
function modal({ title, body, footer, size = '' }) {
  const overlay = h('div', { class: 'overlay' });
  const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  const box = h('div', { class: `modal ${size}` },
    h('header', {}, h('h2', {}, title), h('button', { class: 'x', onclick: close, title: 'Close' }, '×')),
    h('div', { class: 'body' }, body),
    footer ? h('footer', {}, footer) : null);
  overlay.append(box);
  overlay.addEventListener('mousedown', (e) => { if (e.target === overlay) overlay.dataset.down = '1'; else delete overlay.dataset.down; });
  overlay.addEventListener('mouseup', (e) => { if (e.target === overlay && overlay.dataset.down) close(); });
  document.body.append(overlay);
  return { close, el: box };
}

function confirmBox(message, { okText = 'Confirm', danger = false, title = 'Please confirm' } = {}) {
  return new Promise((resolve) => {
    const m = modal({
      title, size: 'narrow', body: h('p', {}, message),
      footer: [
        h('button', { class: 'btn', onclick: () => { m.close(); resolve(false); } }, 'Cancel'),
        h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onclick: () => { m.close(); resolve(true); } }, okText)
      ]
    });
  });
}

/* ---------- forms ---------- */
function buildField(f, controls) {
  let ctl;
  const val = f.value ?? '';
  if (f.type === 'select') {
    ctl = h('select', { disabled: f.disabled }, f.placeholder !== undefined ? h('option', { value: '' }, f.placeholder) : null,
      (f.options || []).map((o) => h('option', { value: o.value }, o.label)));
    ctl.value = String(val);
    if (ctl.value !== String(val)) ctl.value = f.placeholder !== undefined ? '' : (f.options[0] ? f.options[0].value : '');
  } else if (f.type === 'picker') {
    const all = f.options || [];
    const sel = h('select', { size: 5, style: 'width:100%' });
    const fill = (q) => {
      const keep = sel.value;
      sel.replaceChildren(...all.filter((o) => !q || o.label.toLowerCase().includes(q.toLowerCase())).slice(0, 200)
        .map((o) => h('option', { value: o.value }, o.label)));
      if (keep) sel.value = keep;
    };
    fill('');
    if (val) sel.value = String(val);
    const search = h('input', { placeholder: f.placeholder || 'Type to search…', oninput: (e) => fill(e.target.value) });
    ctl = h('div', { class: 'picker' }, search, sel);
    Object.defineProperty(ctl, 'value', { get: () => sel.value, set: (v) => { sel.value = v; } });
    sel.addEventListener('change', () => f.onChange && f.onChange(sel.value));
  } else if (f.type === 'textarea') {
    ctl = h('textarea', { rows: f.rows || 2, placeholder: f.placeholder }, val);
  } else if (f.type === 'checkbox') {
    ctl = h('input', { type: 'checkbox', checked: !!f.value });
  } else {
    ctl = h('input', {
      type: f.type || 'text', value: val, placeholder: f.placeholder, disabled: f.disabled,
      min: f.min, max: f.max, step: f.step, autocomplete: 'off'
    });
  }
  if (f.onChange && f.type !== 'picker') ctl.addEventListener('change', () => f.onChange(f.type === 'checkbox' ? ctl.checked : ctl.value));
  controls[f.name] = ctl;
  return h('div', { class: `field ${f.wide ? 'wide' : ''}` },
    f.type === 'checkbox'
      ? h('label', { class: 'row' }, ctl, f.label)
      : h('label', {}, f.label, f.required ? h('span', { class: 'req' }, ' *') : null),
    f.type === 'checkbox' ? null : ctl,
    f.hint ? h('div', { class: 'hint' }, f.hint) : null);
}

function readControls(fields, controls) {
  const out = {};
  for (const f of fields) {
    const c = controls[f.name];
    out[f.name] = f.type === 'checkbox' ? c.checked : c.value;
  }
  return out;
}

function formModal({ title, fields, submit = 'Save', size = '', onSubmit, extra }) {
  const controls = {};
  const grid = h('div', { class: 'fields' }, fields.map((f) => buildField(f, controls)));
  const body = h('div', {}, extra || null, grid);
  const btn = h('button', { class: 'btn primary' }, submit);
  const m = modal({ title, body, size, footer: [h('button', { class: 'btn', onclick: () => m.close() }, 'Cancel'), btn] });
  const go = async () => {
    btn.disabled = true;
    try {
      const keep = await onSubmit(readControls(fields, controls), m);
      if (keep !== false) m.close();
    } catch (e) {
      toast(e.message || String(e), 'err');
    } finally { btn.disabled = false; }
  };
  btn.addEventListener('click', go);
  body.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); go(); } });
  setTimeout(() => { const first = grid.querySelector('input:not([disabled]),select:not([disabled])'); if (first) first.focus(); }, 30);
  return { modal: m, controls, values: () => readControls(fields, controls) };
}

async function askReason(title, label = 'Reason') {
  return new Promise((resolve) => {
    let done = false;
    const fm = formModal({
      title, size: 'narrow', submit: 'Continue',
      fields: [{ name: 'reason', label, type: 'textarea', required: true, wide: true }],
      onSubmit: (v) => { if (!v.reason.trim()) throw new Error('Please write a reason'); done = true; resolve(v.reason.trim()); }
    });
    const orig = fm.modal.close;
    fm.modal.close = () => { orig(); if (!done) resolve(null); };
  });
}

/* ---------- tables ---------- */
function dataTable({ columns, rows, empty = 'Nothing to show yet.', foot, onRow }) {
  if (!rows.length) return h('div', { class: 'tablewrap' }, h('div', { class: 'empty' }, empty));
  const head = h('tr', {}, columns.map((c) => h('th', { class: `${c.right ? 'right' : ''} ${c.cls || ''}` }, c.label)));
  const body = rows.map((r, i) => {
    const tr = h('tr', { style: onRow ? 'cursor:pointer' : null }, columns.map((c) => {
      let v = c.render ? c.render(r, i) : r[c.key];
      if (c.money && !c.render) v = money(v);
      return h('td', { class: `${c.right || c.money ? 'right' : ''} ${c.nowrap ? 'nowrap' : ''} ${c.cls || ''}` }, v === null || v === undefined ? '' : v);
    }));
    if (onRow) tr.addEventListener('click', (e) => { if (!e.target.closest('button,a,input,select,label')) onRow(r); });
    return tr;
  });
  const tfoot = foot ? h('tfoot', {}, h('tr', {}, columns.map((c, i) => {
    const v = foot[c.key];
    return h('td', { class: c.right || c.money ? 'right' : '' }, v === undefined ? (i === 0 ? 'Total' : '') : (c.money ? money(v) : v));
  }))) : null;
  return h('div', { class: 'tablewrap' }, h('div', { class: 'scroll' },
    h('table', { class: 'grid-table' }, h('thead', {}, head), h('tbody', {}, body), tfoot)));
}

function tabsBar(items, active, onChange) {
  return h('div', { class: 'tabs' }, items.map((t) =>
    h('button', { class: t.id === active ? 'active' : '', onclick: () => onChange(t.id) }, t.label)));
}

const badge = (text, kind = '') => h('span', { class: `badge ${kind}` }, text);
const payBadge = (s) => badge(s, { Paid: 'good', Partial: 'warn', Unpaid: 'bad', Void: '' }[s] || '');

/* ---------- printing / export ---------- */
function previewHtml(html, title, extraControls) {
  const frame = h('iframe', { class: 'preview', srcdoc: html });
  const run = (mode) => safe(async () => {
    const r = await window.native.print(html, mode, title);
    if (!r.ok) throw new Error(r.error);
    if (mode === 'pdf' && r.data.saved) toast('PDF saved', 'ok');
    if (mode === 'print' && r.data.printed === false && r.data.reason && r.data.reason !== 'cancelled') toast(`Printing failed: ${r.data.reason}`, 'err');
  });
  modal({
    title, size: 'wide', body: [extraControls || null, frame],
    footer: [h('button', { class: 'btn', onclick: () => run('pdf') }, 'Save as PDF'),
      h('button', { class: 'btn primary', onclick: () => run('print') }, 'Print')]
  });
}

function toCsv(columns, rows) {
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  return [columns.map((c) => q(c.label)).join(','),
    ...rows.map((r) => columns.map((c) => q(r[c.key])).join(','))].join('\r\n');
}
async function exportCsv(name, columns, rows) {
  const r = await window.native.saveFile(`${name}.csv`, toCsv(columns, rows), 'csv');
  if (r.ok && r.data.saved) toast('File saved', 'ok');
}

/* ---------- shared data helpers ---------- */
const currentSession = () => state.sessions.find((s) => s.id === state.sessionId) || null;
async function loadSessions() {
  state.sessions = await api('sessions.list');
  const stored = Number(localStorage.getItem('sessionId'));
  if (!state.sessions.find((s) => s.id === state.sessionId)) {
    const pick = state.sessions.find((s) => s.id === stored) || state.sessions.find((s) => s.status === 'Active') || state.sessions[0];
    state.sessionId = pick ? pick.id : null;
  }
}
const monthsCache = {};
async function getMonths(sessionId) {
  if (!sessionId) return [];
  if (!monthsCache[sessionId]) monthsCache[sessionId] = await api('sessions.months', { session_id: sessionId });
  return monthsCache[sessionId];
}
const opts = (list, label = (x) => x.name, value = (x) => x.id) => list.map((x) => ({ value: value(x), label: label(x) }));
function noSession(root) {
  root.append(h('div', { class: 'card empty' }, 'Create a session first (Sessions page).'));
}
function pageHeader(...kids) { return h('div', { class: 'row', style: 'margin-bottom:14px' }, ...kids); }

/* ---------- themes ---------- */
const THEMES = [['dark', 'Dark'], ['light', 'Light'], ['sky', 'Sky Blue']];
const currentTheme = () => document.documentElement.dataset.theme || 'dark';
function applyTheme(t) {
  if (t === 'dark') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  try { localStorage.setItem('theme', t); } catch (_) { /* not saved */ }
}
function themePicker() {
  const sel = h('select', { title: 'Colour theme', onchange: (e) => { applyTheme(e.target.value); if (typeof renderPage === 'function' && state.user) renderPage(); } },
    THEMES.map(([v, l]) => h('option', { value: v }, l)));
  sel.value = currentTheme();
  return h('div', { class: 'theme-pick' }, 'Theme', sel);
}
