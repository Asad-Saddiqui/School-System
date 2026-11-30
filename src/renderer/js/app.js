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
        { id: 'guardians', label: 'Guardians', page: 'guardians', roles: ['Administrator', 'Staff', 'Accountant'] },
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
        { id: 'expenses', label: 'Expenses', page: 'expenses' },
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
      id: 'guide',
      label: 'User Guide',
      roles: ['*'],
      page: 'guide'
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
  let schoolProfile = null;
  let navigationQueue = Promise.resolve();
  let navigationVersion = 0;
  let backupStatusTimer = null;

  async function refreshBackupStatus() {
    const badge = document.getElementById('backup-indicator');
    if (!badge) return;
    badge.classList.toggle('hidden', currentUser?.role !== 'Administrator');
    if (currentUser?.role !== 'Administrator') return;
    try {
      const status = await Utils.api(window.api.backup.status);
      const needsAttention = Boolean(status.lastError || status.lastBackup?.localError || status.lastBackup?.cloudError);
      badge.dataset.state = status.lastBackup && !needsAttention ? 'ok' : 'warning';
      badge.textContent = needsAttention ? 'Backup needs attention' : status.lastBackup ? 'Local backup saved' : 'Backup status';
      badge.title = needsAttention ? 'Open Backup & Restore to check backup status' : 'Open Backup & Restore';
    } catch (_) { badge.textContent = 'Check backups'; badge.dataset.state = 'warning'; }
  }

  function normalizeSchoolProfile(data) {
    const settings = data || {};
    const name = (settings.school_name || '').trim();
    const shortCode = (settings.school_short_code || '').trim();
    const tagline = shortCode ? `Code: ${shortCode}` : 'Fee Management';
    return {
      name: name || 'Sky Link Management',
      shortCode,
      tagline,
      address: (settings.school_address || '').trim(),
      phone: (settings.school_phone || '').trim(),
      phone2: (settings.school_phone_2 || '').trim()
    };
  }

  async function loadSchoolProfile() {
    try {
      const settings = await Utils.api(window.api.settings.get);
      schoolProfile = normalizeSchoolProfile(settings);
    } catch (_) {
      schoolProfile = normalizeSchoolProfile({
        school_name: 'Sky Link Management',
        school_short_code: 'SLIT',
        school_address: '',
        school_phone: ''
      });
    }
    const titleBar = document.getElementById('titlebar-school-name');
    const sidebarName = document.getElementById('sidebar-school-name');
    const sidebarTag = document.getElementById('sidebar-school-tag');
    if (titleBar) titleBar.textContent = schoolProfile.name;
    if (sidebarName) sidebarName.textContent = schoolProfile.name;
    if (sidebarTag) sidebarTag.textContent = schoolProfile.shortCode ? `Code: ${schoolProfile.shortCode}` : 'Fee Management';
    document.title = `${schoolProfile.name} | Sky Link Management`;
  }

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
      guide: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><circle cx="12" cy="8" r="0.8" fill="currentColor"/></svg>',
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

  function navigate(navId, tabId) {
    const version = ++navigationVersion;
    navigationQueue = navigationQueue.catch(() => {}).then(() => {
      if (version === navigationVersion) return navigateNow(navId, tabId);
    });
    return navigationQueue;
  }

  async function navigateNow(navId, tabId) {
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
    Components.closeOpenOverlay?.();
    content.setAttribute('aria-busy', 'true');
    content.innerHTML = '<div class="loading-state">Loading…</div>';

    try {
      if (tabs.length) {
        const activeIdx = Math.max(0, tabs.findIndex((t) => t.id === currentTabId));
        content.innerHTML = `
          <div class="section-screen">
            <div class="ui-tabs section-tabs" id="section-tabs">
              <div class="ui-tab-nav" role="tablist">
                ${tabs.map((t, i) =>
                  `<button type="button" class="ui-tab ${i === activeIdx ? 'active' : ''}" data-tab-id="${t.id}" role="tab" aria-selected="${i === activeIdx}" aria-controls="section-tab-mount">${Utils.esc(t.label)}</button>`
                ).join('')}
              </div>
              <div class="ui-tab-body">
                <div class="ui-tab-pane active" id="section-tab-mount" role="tabpanel"></div>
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
          btn.onclick = () => navigate(navId, btn.dataset.tabId);
        });
        await switchTab(currentTabId);
      } else {
        await renderPageInto(item.page, content);
        titleEl.textContent = Pages[item.page]?.title || item.label;
      }
    } catch (e) {
      content.innerHTML = `<div class="error-state">${Utils.esc(e.message)}</div>`;
    } finally {
      content.setAttribute('aria-busy', 'false');
    }
  }

  async function showApp(user) {
    currentUser = user;
    await loadSchoolProfile();
    document.getElementById('auth-bg')?.classList.add('hidden');
    document.getElementById('splash-screen')?.classList.add('hidden');
    document.getElementById('setup-screen')?.classList.add('hidden');
    document.getElementById('forgot-screen')?.classList.add('hidden');
    document.getElementById('forgot-user-screen')?.classList.add('hidden');
    document.getElementById('login-screen').classList.add('hidden');
    document.getElementById('app-shell').classList.remove('hidden');
    document.getElementById('user-badge').textContent = `${user.full_name} · ${user.role}`;
    buildNav();
    await refreshBackupStatus();
    clearInterval(backupStatusTimer);
    backupStatusTimer = setInterval(() => {
      if (!document.hidden) refreshBackupStatus();
    }, 30000);
    await navigate('dashboard');
  }

  function showAuthBg() {
    document.getElementById('auth-bg')?.classList.remove('hidden');
  }

  function hideAuthScreens() {
    ['setup-screen', 'login-screen', 'forgot-screen', 'forgot-user-screen', 'app-shell'].forEach((id) => {
      document.getElementById(id)?.classList.add('hidden');
    });
  }

  function showLogin() {
    currentUser = null;
    clearInterval(backupStatusTimer);
    document.getElementById('backup-indicator')?.classList.add('hidden');
    hideAuthScreens();
    showAuthBg();
    const el = document.getElementById('login-screen');
    el.classList.remove('hidden');
    el.classList.remove('auth-enter');
    void el.offsetWidth;
    el.classList.add('auth-enter');
    document.getElementById('login-error')?.classList.add('hidden');
  }

  function showSetup(status) {
    hideAuthScreens();
    showAuthBg();
    const el = document.getElementById('setup-screen');
    el.classList.remove('hidden');
    el.classList.remove('auth-enter');
    void el.offsetWidth;
    el.classList.add('auth-enter');
    const d = status.defaults || {};
    document.getElementById('su-school').value = d.school_name || '';
    document.getElementById('su-code').value = d.school_short_code || '';
    document.getElementById('su-address').value = d.school_address || '';
    document.getElementById('su-phone').value = d.school_phone || '';
    const qSel = document.getElementById('su-q');
    qSel.innerHTML = (status.recoveryQuestions || []).map((q) =>
      `<option value="${Utils.esc(q)}">${Utils.esc(q)}</option>`
    ).join('');
    const defaultName = d.school_name || 'Sky Link Management';
    const titleBar = document.getElementById('titlebar-school-name');
    const sidebarName = document.getElementById('sidebar-school-name');
    if (titleBar) titleBar.textContent = defaultName;
    if (sidebarName) sidebarName.textContent = defaultName;
    document.title = `${defaultName} | Sky Link Management`;
    setSetupStep(1);
  }

  function setSetupStep(step) {
    const s1 = document.getElementById('su-step-1');
    const s2 = document.getElementById('su-step-2');
    const d1 = document.getElementById('su-dot-1');
    const d2 = document.getElementById('su-dot-2');
    const onStep1 = step === 1;
    s1.classList.toggle('hidden', !onStep1);
    s2.classList.toggle('hidden', onStep1);
    d1.classList.toggle('active', true);
    d2.classList.toggle('active', !onStep1);
    document.getElementById('setup-error')?.classList.add('hidden');
    document.getElementById('setup-error-1')?.classList.add('hidden');
  }

  function showForgot() {
    hideAuthScreens();
    showAuthBg();
    const el = document.getElementById('forgot-screen');
    el.classList.remove('hidden');
    el.classList.remove('auth-enter');
    void el.offsetWidth;
    el.classList.add('auth-enter');
    document.getElementById('fg-step-user').classList.remove('hidden');
    document.getElementById('fg-step-reset').classList.add('hidden');
    document.getElementById('fg-submit').textContent = 'Continue';
    document.getElementById('forgot-form').dataset.step = 'user';
    document.getElementById('forgot-error').classList.add('hidden');
    document.getElementById('fg-brand-sub').textContent = 'Answer your recovery question';
    document.getElementById('fg-hint').classList.add('hidden');
    document.getElementById('fg-user').value = '';
    document.getElementById('fg-answer').value = '';
    document.getElementById('fg-pass').value = '';
    document.getElementById('fg-pass2').value = '';
  }

  function showForgotUser() {
    hideAuthScreens();
    showAuthBg();
    const el = document.getElementById('forgot-user-screen');
    el.classList.remove('hidden');
    el.classList.remove('auth-enter');
    void el.offsetWidth;
    el.classList.add('auth-enter');
    document.getElementById('fu-step-name').classList.remove('hidden');
    document.getElementById('fu-step-verify').classList.add('hidden');
    document.getElementById('fu-step-result').classList.add('hidden');
    document.getElementById('fu-submit').textContent = 'Continue';
    document.getElementById('forgot-user-form').dataset.step = 'name';
    document.getElementById('forgot-user-error').classList.add('hidden');
    document.getElementById('fu-brand-sub').textContent = 'Enter your full name to find your account';
    document.getElementById('fu-hint')?.classList.add('hidden');
    document.getElementById('fu-fullname').value = '';
    document.getElementById('fu-answer').value = '';
  }

  function runSplashThen(next) {
    const splash = document.getElementById('splash-screen');
    if (!splash) return next();
    splash.classList.remove('hidden', 'splash-exit');
    // Minimum showcase time for animations
    const minMs = 2800;
    const started = Date.now();
    const finish = () => {
      const wait = Math.max(0, minMs - (Date.now() - started));
      setTimeout(() => {
        splash.classList.add('splash-exit');
        setTimeout(() => {
          splash.classList.add('hidden');
          splash.setAttribute('aria-hidden', 'true');
          next();
        }, 700);
      }, wait);
    };
    // Allow CSS animations to paint first
    requestAnimationFrame(() => requestAnimationFrame(finish));
  }

  async function routeAfterSplash() {
    try {
      const status = await Utils.api(window.api.setup.status);
      if (status.needsSetup) {
        await loadSchoolProfile();
        showSetup(status);
        return;
      }
      const cur = await Utils.api(window.api.getCurrentUser);
      if (cur.user) await showApp(cur.user);
      else {
        await loadSchoolProfile();
        showLogin();
      }
    } catch (_) {
      await loadSchoolProfile();
      showLogin();
    }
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

    document.getElementById('btn-forgot').onclick = () => showForgot();
    document.getElementById('btn-back-login').onclick = () => showLogin();
    document.getElementById('btn-forgot-user').onclick = () => showForgotUser();
    document.getElementById('btn-back-login-2').onclick = () => showLogin();
    document.getElementById('btn-goto-forgot').onclick = () => showForgot();

    document.getElementById('forgot-form').onsubmit = async (e) => {
      e.preventDefault();
      const err = document.getElementById('forgot-error');
      err.classList.add('hidden');
      const form = document.getElementById('forgot-form');
      const step = form.dataset.step || 'user';
      try {
        if (step === 'user') {
          const username = document.getElementById('fg-user').value.trim();
          const data = await Utils.api(window.api.recoveryQuestion, username);
          document.getElementById('fg-question').textContent = data.question;
          document.getElementById('fg-answer-label').textContent =
            data.useMasterKey ? 'Master Recovery Key' : 'Your Answer';
          document.getElementById('fg-brand-sub').textContent = data.useMasterKey
            ? 'Use master recovery key'
            : 'Answer your recovery question';
          const hint = document.getElementById('fg-hint');
          if (data.hint) {
            hint.textContent = data.hint;
            hint.classList.remove('hidden');
          } else {
            hint.classList.add('hidden');
          }
          document.getElementById('fg-step-user').classList.add('hidden');
          document.getElementById('fg-step-reset').classList.remove('hidden');
          document.getElementById('fg-submit').textContent = 'Reset Password';
          form.dataset.step = 'reset';
          form.dataset.username = data.username;
        } else {
          await Utils.api(window.api.resetPassword, {
            username: form.dataset.username,
            answer: document.getElementById('fg-answer').value,
            newPassword: document.getElementById('fg-pass').value,
            confirmPassword: document.getElementById('fg-pass2').value
          });
          Utils.toast('Password reset successfully — please sign in');
          showLogin();
          document.getElementById('login-username').value = form.dataset.username || '';
        }
      } catch (ex) {
        err.textContent = ex.message;
        err.classList.remove('hidden');
      }
    };

    document.getElementById('forgot-user-form').onsubmit = async (e) => {
      e.preventDefault();
      const err = document.getElementById('forgot-user-error');
      err.classList.add('hidden');
      const form = document.getElementById('forgot-user-form');
      const step = form.dataset.step || 'name';
      try {
        if (step === 'name') {
          const fullName = document.getElementById('fu-fullname').value.trim();
          const data = await Utils.api(window.api.recoveryQuestionByName, fullName);
          document.getElementById('fu-question').textContent = data.question;
          document.getElementById('fu-answer-label').textContent =
            data.useMasterKey ? 'Master Recovery Key' : 'Your Answer';
          document.getElementById('fu-brand-sub').textContent = data.useMasterKey
            ? 'Use master recovery key to verify'
            : 'Answer your recovery question to verify';
          const hint = document.getElementById('fu-hint');
          if (data.hint) {
            hint.textContent = data.hint;
            hint.classList.remove('hidden');
          } else {
            hint.classList.add('hidden');
          }
          document.getElementById('fu-step-name').classList.add('hidden');
          document.getElementById('fu-step-verify').classList.remove('hidden');
          document.getElementById('fu-submit').textContent = 'Recover Username';
          form.dataset.step = 'verify';
          form.dataset.fullName = data.fullName;
        } else if (step === 'verify') {
          const result = await Utils.api(window.api.lookupUsername, {
            fullName: form.dataset.fullName,
            answer: document.getElementById('fu-answer').value
          });
          document.getElementById('fu-step-verify').classList.add('hidden');
          document.getElementById('fu-step-result').classList.remove('hidden');
          document.getElementById('fu-brand-sub').textContent = 'Your username has been found!';
          const box = document.getElementById('fu-result-box');
          const usernames = result.usernames || [];
          box.innerHTML = `
            <div class="result-icon">✓</div>
            <p class="result-label">${usernames.length > 1 ? 'Your usernames are:' : 'Your username is:'}</p>
            ${usernames.map(u => `<div class="result-username">${Utils.esc(u)}</div>`).join('')}
            <p class="result-hint">Use this username to sign in or reset your password.</p>
          `;
          document.getElementById('fu-submit').textContent = 'Sign In Now';
          form.dataset.step = 'done';
          form.dataset.recoveredUsername = usernames[0] || '';
        } else if (step === 'done') {
          showLogin();
          document.getElementById('login-username').value = form.dataset.recoveredUsername || '';
        }
      } catch (ex) {
        err.textContent = ex.message;
        err.classList.remove('hidden');
      }
    };

    document.getElementById('su-next').onclick = () => {
      const err = document.getElementById('setup-error-1');
      err.classList.add('hidden');
      const school = document.getElementById('su-school').value.trim();
      if (!school) {
        err.textContent = 'Institute name is required';
        err.classList.remove('hidden');
        return;
      }
      setSetupStep(2);
    };

    document.getElementById('su-back').onclick = () => setSetupStep(1);

    document.getElementById('setup-form').onsubmit = async (e) => {
      e.preventDefault();
      const err = document.getElementById('setup-error');
      err.classList.add('hidden');
      try {
        const res = await Utils.api(window.api.setup.complete, {
          school_name: document.getElementById('su-school').value.trim(),
          school_short_code: document.getElementById('su-code').value.trim(),
          school_address: document.getElementById('su-address').value.trim(),
          school_phone: document.getElementById('su-phone').value.trim(),
          admin_full_name: document.getElementById('su-fullname').value.trim(),
          admin_username: document.getElementById('su-user').value.trim(),
          admin_password: document.getElementById('su-pass').value,
          admin_password_confirm: document.getElementById('su-pass2').value,
          recovery_question: document.getElementById('su-q').value,
          recovery_answer: document.getElementById('su-a').value,
          load_sample_data: document.getElementById('su-sample').checked
        });
        Utils.toast('Setup complete');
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
    document.getElementById('backup-indicator').onclick = () => navigate('administration', 'backup');
    window.addEventListener('backup-updated', refreshBackupStatus);

    runSplashThen(() => { routeAfterSplash(); });
  }

  return {
    init,
    navigate,
    isAdmin: () => currentUser?.role === 'Administrator',
    canDeleteStudents: () => ['Administrator', 'Staff'].includes(currentUser?.role),
    canPromoteStudents: () => ['Administrator', 'Staff'].includes(currentUser?.role),
    canManageFees: () => ['Administrator', 'Accountant'].includes(currentUser?.role)
  };
})();

document.addEventListener('DOMContentLoaded', () => App.init());
