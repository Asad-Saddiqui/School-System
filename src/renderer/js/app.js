const App = (() => {
  const NAV = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      roles: ['*'],
      page: 'dashboard'
    },
    {
      id: 'academic',
      label: 'Academic',
      roles: ['Administrator', 'Staff'],
      tabs: [
        { id: 'sessions', label: 'Sessions', page: 'sessions' },
        { id: 'classes', label: 'Classes', page: 'classes' }
      ]
    },
    {
      id: 'students-sec',
      label: 'Students',
      roles: ['Administrator', 'Staff', 'Accountant'],
      tabs: [
        { id: 'students', label: 'Students', page: 'students', roles: ['Administrator', 'Staff', 'Accountant'] },
        { id: 'enrollments', label: 'Enrollment', page: 'enrollments', roles: ['Administrator', 'Staff'] }
      ]
    },
    {
      id: 'fees',
      label: 'Fees',
      roles: ['Administrator', 'Accountant'],
      tabs: [
        { id: 'fee-structures', label: 'Fee Structures', page: 'fee-structures' },
        { id: 'discounts', label: 'Discounts', page: 'discounts' },
        { id: 'fee-assignment', label: 'Fee Assignment', page: 'fee-assignment' },
        { id: 'vouchers', label: 'Monthly Vouchers', page: 'vouchers' }
      ]
    },
    {
      id: 'collection',
      label: 'Collection',
      roles: ['Administrator', 'Accountant'],
      tabs: [
        { id: 'collection', label: 'Collect Fee', page: 'collection' },
        { id: 'payments', label: 'Payments', page: 'payments' },
        { id: 'ledger', label: 'Student Ledger', page: 'ledger' }
      ]
    },
    {
      id: 'reports',
      label: 'Reports',
      roles: ['*'],
      page: 'reports'
    },
    {
      id: 'administration',
      label: 'Administration',
      roles: ['Administrator'],
      tabs: [
        { id: 'users', label: 'Users', page: 'users' },
        { id: 'settings', label: 'Settings', page: 'settings' },
        { id: 'audit', label: 'Audit Logs', page: 'audit' },
        { id: 'backup', label: 'Backup & Restore', page: 'backup' }
      ]
    }
  ];

  let currentUser = null;
  let currentNavId = 'dashboard';
  let currentTabId = null;

  function canSeeRoles(roles) {
    if (!currentUser) return false;
    if (!roles || roles.includes('*')) return true;
    return roles.includes(currentUser.role);
  }

  function visibleTabs(item) {
    return (item.tabs || []).filter((t) => canSeeRoles(t.roles || item.roles));
  }

  function visibleNav() {
    return NAV.filter((item) => {
      if (!canSeeRoles(item.roles)) return false;
      if (item.tabs) return visibleTabs(item).length > 0;
      return true;
    });
  }

  function findNav(navId) {
    return NAV.find((n) => n.id === navId);
  }

  function buildNav() {
    const icons = {
      dashboard: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="8" height="8"/><rect x="13" y="3" width="8" height="8"/><rect x="3" y="13" width="8" height="8"/><rect x="13" y="13" width="8" height="8"/></svg>',
      academic: '<svg viewBox="0 0 24 24"><path d="M12 3l9 5-9 5-9-5 9-5z"/><path d="M5 10v5c0 1.5 3.1 3 7 3s7-1.5 7-3v-5"/><path d="M19 10v8"/></svg>',
      'students-sec': '<svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.5"/><path d="M3 19c0-3 2.7-5 6-5s6 2 6 5"/><circle cx="17" cy="9" r="2.5"/><path d="M21 19c0-2.2-1.8-4-4-4"/></svg>',
      fees: '<svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="0"/><path d="M3 10h18"/><path d="M8 15h4"/></svg>',
      collection: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 7v10M9.5 9.5c.6-1 1.5-1.5 2.5-1.5 1.4 0 2.5.9 2.5 2s-1.1 2-2.5 2h-1c-1.4 0-2.5.9-2.5 2s1.1 2 2.5 2c1 0 1.9-.5 2.5-1.5"/></svg>',
      reports: '<svg viewBox="0 0 24 24"><path d="M4 19V5M4 19h16"/><path d="M8 15v-4M12 15V8M16 15v-6"/></svg>',
      administration: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
    };
    const nav = document.getElementById('sidebar-nav');
    let html = '<div class="nav-section">';
    for (const item of visibleNav()) {
      const active = item.id === currentNavId;
      const icon = icons[item.id] || icons.dashboard;
      html += `<button class="nav-item ${active ? 'active' : ''}" data-nav="${item.id}"><span class="nav-icon">${icon}</span><span>${item.label}</span></button>`;
    }
    html += '</div>';
    nav.innerHTML = html;
    nav.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.onclick = () => navigate(btn.dataset.nav);
    });
  }

  async function renderPageInto(pageId, mount) {
    if (!Pages[pageId]) {
      mount.innerHTML = `<div class="error-state">Page not found: ${Utils.esc(pageId)}</div>`;
      return;
    }
    mount.innerHTML = '<div class="loading-state">Loading…</div>';
    await Pages[pageId].render(mount);
    Components.enhanceAll(mount);
  }

  async function navigate(navId, tabId) {
    const item = findNav(navId);
    if (!item || !canSeeRoles(item.roles)) {
      Utils.toast(`Page not found: ${navId}`, 'error');
      return;
    }

    currentNavId = navId;
    const tabs = visibleTabs(item);
    if (tabs.length) {
      const match = tabs.find((t) => t.id === tabId) || tabs[0];
      currentTabId = match.id;
    } else {
      currentTabId = null;
    }

    const titleEl = document.getElementById('page-title');
    titleEl.textContent = item.label;
    buildNav();

    const content = document.getElementById('content');
    content.innerHTML = '<div class="loading-state">Loading…</div>';

    try {
      if (tabs.length) {
        const activeIdx = Math.max(0, tabs.findIndex((t) => t.id === currentTabId));
        content.innerHTML = `
          <div class="section-screen">
            <div class="ui-tabs section-tabs" id="section-tabs">
              <div class="ui-tab-nav" role="tablist">
                ${tabs.map((t, i) =>
                  `<button type="button" class="ui-tab ${i === activeIdx ? 'active' : ''}" data-tab-id="${t.id}" role="tab">${Utils.esc(t.label)}</button>`
                ).join('')}
              </div>
              <div class="ui-tab-body">
                <div class="ui-tab-pane active" id="section-tab-mount"></div>
              </div>
            </div>
          </div>
        `;
        const mount = document.getElementById('section-tab-mount');
        const switchTab = async (tid) => {
          const tab = tabs.find((t) => t.id === tid) || tabs[0];
          currentTabId = tab.id;
          content.querySelectorAll('.ui-tab').forEach((b) => {
            b.classList.toggle('active', b.dataset.tabId === tab.id);
          });
          titleEl.textContent = `${item.label} · ${tab.label}`;
          await renderPageInto(tab.page, mount);
        };
        content.querySelectorAll('.ui-tab').forEach((btn) => {
          btn.onclick = () => switchTab(btn.dataset.tabId);
        });
        await switchTab(currentTabId);
      } else {
        await renderPageInto(item.page, content);
        titleEl.textContent = Pages[item.page]?.title || item.label;
      }
    } catch (e) {
      content.innerHTML = `<div class="error-state">${Utils.esc(e.message)}</div>`;
    }
  }

  async function showApp(user) {
    currentUser = user;
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    document.getElementById('user-badge').textContent = `${user.full_name} · ${user.role}`;
    buildNav();
    await navigate('dashboard');
  }

  function showLogin() {
    currentUser = null;
    document.getElementById('app-shell').classList.add('hidden');
    document.getElementById('login-screen').classList.remove('hidden');
  }

  async function init() {
    const minBtn = document.getElementById('win-min');
    const maxBtn = document.getElementById('win-max');
    const closeBtn = document.getElementById('win-close');
    if (minBtn) minBtn.onclick = () => window.api.window.minimize();
    if (maxBtn) {
      maxBtn.onclick = async () => {
        const maximized = await window.api.window.maximize();
        maxBtn.textContent = maximized ? '❐' : '☐';
      };
      window.api.window.onMaximized((maximized) => {
        maxBtn.textContent = maximized ? '❐' : '☐';
      });
    }
    if (closeBtn) closeBtn.onclick = () => window.api.window.close();

    document.getElementById('login-form').onsubmit = async (e) => {
      e.preventDefault();
      const err = document.getElementById('login-error');
      err.classList.add('hidden');
      try {
        const res = await Utils.api(window.api.login, {
          username: document.getElementById('login-username').value.trim(),
          password: document.getElementById('login-password').value
        });
        await showApp(res.user);
      } catch (ex) {
        err.textContent = ex.message;
        err.classList.remove('hidden');
      }
    };

    document.getElementById('btn-logout').onclick = async () => {
      try { await Utils.api(window.api.logout); } catch (_) {}
      showLogin();
    };

    try {
      const cur = await Utils.api(window.api.getCurrentUser);
      if (cur.user) await showApp(cur.user);
      else showLogin();
    } catch (_) {
      showLogin();
    }
  }

  return { init, navigate };
})();

document.addEventListener('DOMContentLoaded', () => App.init());
