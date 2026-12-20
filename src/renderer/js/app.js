/* App boot: setup / login screens, shell layout, navigation. */
const NAV = [
  { group: 'Overview' },
  { id: 'dashboard', label: 'Dashboard', ico: '▦' },
  { group: 'Setup', admin: true },
  { id: 'sessions', label: 'Sessions', ico: '◷', admin: true },
  { id: 'feesetup', label: 'Classes & Fees', ico: '☰', admin: true },
  { group: 'People' },
  { id: 'guardians', label: 'Guardians', ico: '☺' },
  { id: 'students', label: 'Students', ico: '✎' },
  { id: 'promotion', label: 'Promotion', ico: '⇧', admin: true },
  { group: 'Money' },
  { id: 'discounts', label: 'Discounts', ico: '％', admin: true },
  { id: 'challans', label: 'Fees & Challans', ico: '▤' },
  { id: 'payments', label: 'Payments', ico: '₨' },
  { id: 'expenses', label: 'Expenses', ico: '↗', admin: true },
  { group: 'System', admin: true },
  { id: 'reports', label: 'Reports', ico: '▥', admin: true },
  { id: 'users', label: 'Users & Admins', ico: '☻', admin: true },
  { id: 'settings', label: 'Settings', ico: '⚙' }
];

const app = $('#app');

function authScreen({ setup, brand = {} }) {
  const logo = h('div', { class: 'logo' }, h('img', { src: brand.logo || 'assets/logo.png', alt: '' }),
    h('h1', {}, setup ? 'Welcome — first-time setup' : brand.name || 'School System'),
    h('div', { class: 'muted' }, setup ? 'Create the school and the first Admin account.' : 'Log in to continue'));
  const fields = setup ? [
    { name: 'school_name', label: 'School name', required: true, value: '' },
    { name: 'full_name', label: 'Your full name', required: true },
    { name: 'username', label: 'Admin username', required: true },
    { name: 'password', label: 'Password (min 6 characters)', type: 'password', required: true },
    { name: 'password_confirm', label: 'Confirm password', type: 'password', required: true },
    { name: 'load_sample', label: 'Fill with sample data (demo families, fees, challans, payments)', type: 'checkbox', value: true }
  ] : [
    { name: 'username', label: 'Username', required: true },
    { name: 'password', label: 'Password', type: 'password', required: true }
  ];
  const controls = {};
  const grid = h('div', { class: 'fields' }, fields.map((f) => buildField(f, controls)));
  const btn = h('button', { class: 'btn primary', style: 'width:100%;margin-top:16px;padding:10px' }, setup ? 'Create & start' : 'Log in');
  const go = () => safe(async () => {
    btn.disabled = true;
    try {
      const v = readControls(fields, controls);
      const r = await api(setup ? 'auth.setup' : 'auth.login', v);
      state.user = r.user;
      await enterApp();
    } finally { btn.disabled = false; }
  });
  btn.addEventListener('click', go);
  grid.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  const where = h('div', { class: 'hint', style: 'margin-top:12px;text-align:center;word-break:break-all' });
  window.native.info().then((r) => { if (r.ok) where.textContent = `Data file: ${r.data.dbPath}`; });
  app.replaceChildren(h('div', { class: 'auth' }, h('div', { style: 'position:absolute;top:14px;right:18px' }, themePicker()), h('div', { class: 'box' }, logo, grid, btn, where)));
  setTimeout(() => { const f = grid.querySelector('input'); if (f) f.focus(); }, 30);
}

async function enterApp() {
  state.settings = await api('settings.get');
  await loadSessions();
  state.page = 'dashboard';
  renderShell();
}

function renderShell() {
  const admin = state.user.role === 'Admin';
  const nav = h('nav', { class: 'nav' });
  let skipGroup = false;
  for (const n of NAV) {
    if (n.group) {
      skipGroup = !!n.admin && !admin;
      if (!skipGroup) nav.append(h('div', { class: 'nav-group' }, n.group));
      continue;
    }
    if (skipGroup || (n.admin && !admin)) continue;
    nav.append(h('a', { 'data-page': n.id, onclick: () => go(n.id) }, h('span', { class: 'ico' }, n.ico), n.label));
  }
  const sessionSel = h('select', {
    id: 'session-select',
    onchange: (e) => { state.sessionId = Number(e.target.value); localStorage.setItem('sessionId', state.sessionId); renderPage(); }
  });
  const sidebar = h('aside', { class: 'sidebar' },
    h('div', { class: 'brand' }, h('img', { src: state.settings.school_logo || 'assets/logo.png', alt: '' }),
      h('div', {}, h('b', {}, state.settings.school_name || 'School System'), h('small', {}, 'Fee management'))),
    nav,
    h('div', { class: 'spacer' }),
    h('button', { class: 'btn ghost', style: 'margin-top:12px', onclick: logout }, 'Log out'));
  const main = h('div', { class: 'main' },
    h('div', { class: 'topbar' },
      h('h1', { id: 'page-title' }, ''),
      themePicker(),
      h('div', { class: 'session-pick' }, 'Session', sessionSel),
      h('div', { class: 'who' }, h('div', {}, state.user.full_name), h('div', {}, state.user.role))),
    h('div', { id: 'update-slot' }),
    h('div', { class: 'content', id: 'content' }));
  app.replaceChildren(h('div', { class: 'shell' }, sidebar, main));
  refreshSessionSelect();
  go('dashboard');
  window.native.updateLast().then((r) => { if (r.ok && r.data) showUpdateBanner(r.data); });
}

/* ---------- app updates ---------- */
let updateProgressHook = null;
function showUpdateBanner(info) {
  const slot = $('#update-slot');
  if (!slot) return;
  if (!info || !info.available || !state.user || state.user.role !== 'Admin') { slot.replaceChildren(); return; }
  const msg = h('div', {}, h('b', {}, `Version ${info.latest} is available`), h('span', { class: 'muted' }, ` (you have ${info.current})`),
    info.notes ? h('div', { class: 'muted', style: 'font-size:12.5px' }, info.notes) : null);
  const go_ = h('button', { class: 'btn small primary' }, info.canInstall ? 'Update now' : 'Open download page');
  const later = h('button', { class: 'btn small ghost', onclick: () => slot.replaceChildren() }, 'Later');
  go_.addEventListener('click', async () => {
    if (!info.canInstall) { window.native.updatePage(); return; }
    go_.disabled = true; later.disabled = true;
    const note = h('div', { class: 'muted', style: 'font-size:12.5px' }, 'Downloading…');
    msg.append(note);
    updateProgressHook = (p) => { if (p.total) note.textContent = `Downloading… ${Math.round((p.received / p.total) * 100)}%`; };
    const r = await window.native.updateInstall();
    updateProgressHook = null;
    if (!r.ok) { toast(r.error, 'err'); go_.disabled = false; later.disabled = false; note.remove(); return; }
    note.textContent = r.data.dryRun ? 'Downloaded and verified (test mode).' : 'Installing… the app will close and reopen by itself.';
  });
  slot.replaceChildren(h('div', { class: 'updatebar' }, msg, h('div', { class: 'spacer' }), go_, later));
}
window.native.onUpdate((info) => showUpdateBanner(info));
window.native.onUpdateProgress((p) => { if (updateProgressHook) updateProgressHook(p); });

function refreshSessionSelect() {
  const sel = $('#session-select');
  if (!sel) return;
  sel.replaceChildren(...(state.sessions.length
    ? state.sessions.map((s) => h('option', { value: s.id }, `${s.name}${s.status === 'Active' ? ' (active)' : s.status === 'Closed' ? ' (closed)' : ''}`))
    : [h('option', { value: '' }, 'No session')]));
  if (state.sessionId) sel.value = state.sessionId;
}

function go(page) {
  state.page = page;
  document.querySelectorAll('.nav a').forEach((a) => a.classList.toggle('active', a.dataset.page === page));
  renderPage();
}

let renderToken = 0;
async function renderPage() {
  const token = ++renderToken;
  const p = pages[state.page];
  const root = $('#content');
  if (!p || !root) return;
  $('#page-title').textContent = p.title;
  root.replaceChildren(h('div', { class: 'muted' }, 'Loading…'));
  const holder = h('div', {});
  try {
    await p.render(holder);
  } catch (e) {
    holder.replaceChildren(h('div', { class: 'card bad' }, e.message || String(e)));
  }
  if (token === renderToken) root.replaceChildren(holder);
}

/** Pages call this after they change data that the session picker or settings depend on. */
async function reloadSessions() {
  await loadSessions();
  refreshSessionSelect();
}

async function logout() {
  await api('auth.logout');
  state.user = null;
  boot();
}

async function boot() {
  try {
    const me = await api('auth.me');
    if (me.user) { state.user = me.user; await enterApp(); return; }
    const st = await api('auth.status');
    const brand = (await window.native.brand()).data || {};
    authScreen({ setup: st.needsSetup, brand });
  } catch (e) {
    app.replaceChildren(h('div', { class: 'auth' }, h('div', { class: 'box bad' }, e.message)));
  }
}
boot();
