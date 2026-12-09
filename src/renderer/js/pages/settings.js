pages.settings = {
  title: 'Settings',
  tab: 'school',
  async render(root) {
    const self = pages.settings;
    const admin = state.user.role === 'Admin';
    const tabs = admin
      ? [['school', 'School & challan'], ['rules', 'Fee rules'], ['updates', 'App updates'], ['backup', 'Backup & restore'], ['data', 'Sample / erase data'], ['audit', 'Activity log'], ['account', 'My account']]
      : [['account', 'My account']];
    if (!tabs.find(([id]) => id === self.tab)) self.tab = tabs[0][0];
    const body = h('div', {});
    root.append(tabsBar(tabs.map(([id, label]) => ({ id, label })), self.tab, (t) => { self.tab = t; renderPage(); }), body);
    const s = state.settings;

    const settingsForm = (title, fields, hint) => {
      const controls = {};
      const grid = h('div', { class: 'fields' }, fields.map((f) => buildField({ ...f, value: f.type === 'checkbox' ? s[f.name] === '1' : s[f.name] }, controls)));
      body.append(h('div', { class: 'card', style: 'max-width:820px' }, h('h3', {}, title), hint ? h('p', { class: 'muted', style: 'margin-bottom:10px' }, hint) : null, grid,
        h('div', { class: 'row end', style: 'margin-top:14px' }, h('button', { class: 'btn primary', onclick: () => safe(async () => {
          const v = readControls(fields, controls);
          for (const f of fields) if (f.type === 'checkbox') v[f.name] = v[f.name] ? '1' : '0';
          state.settings = await api('settings.save', v);
          toast('Settings saved', 'ok');
          if (fields.some((f) => f.name === 'school_name')) renderShell();
        }) }, 'Save'))));
    };

    if (self.tab === 'school') {
      const prev = h('div', { class: 'logoprev' }, s.school_logo ? h('img', { src: s.school_logo, alt: 'logo' }) : h('span', { class: 'muted', style: 'font-size:12px;text-align:center;padding:6px' }, 'No logo'));
      body.append(h('div', { class: 'card', style: 'max-width:820px' }, h('h3', {}, 'School logo'),
        h('p', { class: 'muted', style: 'margin-bottom:10px' }, 'Shown on the splash screen, login, sidebar, and printed challans, receipts, vouchers and reports. A square PNG with a transparent or white background looks best.'),
        h('div', { class: 'row', style: 'gap:16px' }, prev,
          h('div', { class: 'row' },
            h('button', { class: 'btn primary', onclick: () => safe(async () => {
              const r = await window.native.logoPick();
              if (!r.ok) throw new Error(r.error);
              if (!r.data.picked) return;
              state.settings = await api('settings.save', { school_logo: r.data.dataUrl });
              toast('Logo saved', 'ok'); renderShell(); go('settings');
            }) }, s.school_logo ? 'Change logo…' : 'Upload logo…'),
            s.school_logo ? h('button', { class: 'btn danger', onclick: () => safe(async () => {
              state.settings = await api('settings.save', { school_logo: '' });
              toast('Logo removed', 'ok'); renderShell(); go('settings');
            }) }, 'Remove') : null))));
      settingsForm('School details (printed on challans and receipts)', [
        { name: 'school_name', label: 'School name', required: true, wide: true },
        { name: 'school_address', label: 'Address', wide: true },
        { name: 'school_phone', label: 'Phone' },
        { name: 'currency', label: 'Currency symbol' },
        { name: 'bank_name', label: 'Bank name' },
        { name: 'bank_account', label: 'Account title / number' },
        { name: 'bank_note', label: 'Challan instructions', wide: true, hint: 'e.g. “Deposit in any branch and bring the bank copy to the school.”' },
        { name: 'challan_layout', label: 'Challan pages', type: 'select', options: [
          { value: 'three', label: 'All 3 copies side by side in one row (A4 landscape). Long challans use 2 or 1 per page automatically' },
          { value: 'auto', label: 'Two copies per page (A4 portrait)' },
          { value: 'separate', label: 'One copy per page' }] },
        { name: 'challan_show_nil', label: 'Show children with nothing to pay on the challan', type: 'checkbox' }
      ]);
    }
    if (self.tab === 'rules') {
      settingsForm('Fee rules', [
        { name: 'due_day', label: 'Challan due day of month (1–28)', type: 'number', min: 1, max: 28 },
        { name: 'student_prefix', label: 'Student code prefix' },
        { name: 'late_fee_enabled', label: 'Use late fee', type: 'checkbox' },
        { name: 'late_fee_amount', label: 'Late fee amount', type: 'number', min: 0 },
        { name: 'allow_advance', label: 'Allow advance payments (more than the total due)', type: 'checkbox' },
        { name: 'prorate_first_month', label: 'Pro-rate the first month for mid-month admissions', type: 'checkbox' },
        { name: 'sibling_discount_enabled', label: 'Automatic sibling discount (from the 2nd child)', type: 'checkbox' },
        { name: 'sibling_discount_percent', label: 'Sibling discount %', type: 'number', min: 0, max: 100, hint: 'Applies to fee heads marked “eligible”, e.g. Tuition.' }
      ], 'Changes affect fees generated from now on.');
    }
    if (self.tab === 'updates') {
      const info = (await window.native.info()).data;
      const result = h('div', { style: 'margin-top:12px' });
      const draw = (u) => {
        if (!u) { result.replaceChildren(); return; }
        result.replaceChildren(u.available
          ? h('div', { class: 'alertbar' }, h('div', {}, h('b', {}, `Version ${u.latest} is available`), h('span', { class: 'muted' }, ` — released ${u.released || ''}`),
            u.notes ? h('div', { class: 'muted' }, u.notes) : null), h('div', { class: 'spacer' }),
            h('button', { class: 'btn primary', onclick: () => showUpdateBanner(u) }, u.canInstall ? 'Update now…' : 'Show update'))
          : h('div', { class: 'good' }, `✔ You have the newest version (${u.current}). Checked ${new Date(u.checkedAt).toLocaleTimeString()}.`));
        showUpdateBanner(u);
      };
      const check = h('button', { class: 'btn primary' }, 'Check for updates now');
      check.addEventListener('click', async () => {
        check.disabled = true; check.textContent = 'Checking…';
        const r = await window.native.updateCheck();
        check.disabled = false; check.textContent = 'Check for updates now';
        if (!r.ok) { toast(r.error, 'err'); return; }
        draw(r.data);
      });
      body.append(h('div', { class: 'card', style: 'max-width:820px' }, h('h3', {}, 'App updates'),
        h('p', { class: 'muted' }, 'New versions are published on GitHub. The app looks for them when it starts, every 30 minutes while it is open, and whenever you come back to the window (GitHub may take up to 5 minutes to show a new version).'),
        h('div', { class: 'row', style: 'margin-top:10px' }, h('div', {}, h('div', { class: 'muted', style: 'font-size:12px' }, 'Installed version'), h('b', { style: 'font-size:20px' }, info.version)), h('div', { class: 'spacer' }), check),
        result,
        info.portable ? h('p', { class: 'hint', style: 'margin-top:10px' }, 'This is the portable version: it cannot install updates by itself. Download the new file from the update page.') : null));
      window.native.updateLast().then((r) => { if (r.ok && r.data) draw(r.data); });
      settingsForm('Automatic updates', [{ name: 'auto_update', label: 'Install a newer version automatically when the app starts', type: 'checkbox' }],
        'Your data (students, fees, payments, logo) is kept. If you prefer to choose the moment yourself, turn this off and use the “Update now” button.');
    }
    if (self.tab === 'backup') {
      const info = (await window.native.info()).data;
      body.append(h('div', { class: 'card', style: 'max-width:820px' }, h('h3', {}, 'Backup & restore'),
        h('p', { class: 'muted' }, 'All data lives in one file. The app also keeps an automatic copy every time it starts (last 15 are kept).'),
        h('div', { class: 'hint', style: 'margin:8px 0' }, `Data file: ${info.dbPath}`), h('div', { class: 'hint' }, `Automatic backups: ${info.backupDir}`), h('div', { class: 'hint' }, `Uploaded bank proofs (photos / PDFs): ${info.proofDir} — copy this folder together with the backup.`),
        h('div', { class: 'row', style: 'margin-top:14px' },
          h('button', { class: 'btn primary', onclick: () => safe(async () => { const r = await window.native.backupCreate(); if (!r.ok) throw new Error(r.error); if (r.data.saved) toast('Backup saved', 'ok'); }) }, 'Save a backup copy…'),
          h('button', { class: 'btn danger', onclick: async () => {
            if (!(await confirmBox('Restore from a backup file? Current data is replaced (a safety copy is kept automatically) and the app restarts.', { danger: true, okText: 'Choose file & restore' }))) return;
            await safe(async () => { const r = await window.native.backupRestore(); if (!r.ok) throw new Error(r.error); });
          } }, 'Restore from backup…'))));
    }
    if (self.tab === 'data') {
      const empty = !state.sessions.length;
      body.append(
        h('div', { class: 'card', style: 'max-width:820px' }, h('h3', {}, 'Sample data'),
          h('p', { class: 'muted' }, 'Fills an empty system with a demo school: session, classes, 8 families (one with 3 children), discounts, generated fees, challans and payments. Good for learning the app.'),
          h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'btn primary', disabled: !empty, onclick: () => safe(async () => {
            await api('sample.load');
            await reloadSessions(); toast('Sample data loaded', 'ok'); renderPage();
          }) }, 'Load sample data'), empty ? null : h('span', { class: 'hint' }, 'Available only when the system is empty.'))),
        h('div', { class: 'card', style: 'max-width:820px;border-color:var(--bad)' }, h('h3', { class: 'bad' }, 'Erase all data'),
          h('p', { class: 'muted' }, 'Removes every session, student, guardian, fee, challan, payment and user, then returns to the first-time setup. A copy of the current database is kept in the automatic backups folder.'),
          h('div', { class: 'row', style: 'margin-top:12px' }, h('button', { class: 'btn danger', onclick: () => formModal({
            title: 'Erase all data', size: 'narrow', submit: 'Erase everything',
            extra: h('p', { class: 'muted', style: 'margin-bottom:10px' }, 'This cannot be undone from inside the app. Type ERASE to confirm.'),
            fields: [{ name: 'word', label: 'Type ERASE', wide: true }],
            onSubmit: async (v) => {
              if (v.word.trim() !== 'ERASE') throw new Error('Type ERASE exactly to continue');
              const r = await window.native.reset();
              if (!r.ok) throw new Error(r.error);
              state.user = null; state.sessions = []; state.sessionId = null;
              toast('All data erased', 'ok'); boot();
            } }) }, 'Erase all data…'))));
    }
    if (self.tab === 'audit') {
      const q = h('input', { placeholder: 'Search activity…', style: 'width:260px' });
      const holder = h('div', {});
      const load = async () => {
        const rows = await api('audit.list', { q: q.value });
        holder.replaceChildren(dataTable({
          columns: [{ label: 'When', key: 'at', nowrap: true }, { label: 'User', key: 'user_name' }, { label: 'Action', key: 'action' }, { label: 'On', render: (r) => `${r.entity || ''}${r.entity_id ? ` #${r.entity_id}` : ''}` },
            { label: 'Details', render: (r) => h('span', { class: 'muted' }, r.detail || '') }], rows, empty: 'No activity yet.'
        }));
      };
      let t; q.addEventListener('input', () => { clearTimeout(t); t = setTimeout(load, 220); });
      body.append(pageHeader(q), holder);
      await load();
    }
    if (self.tab === 'account') {
      const controls = {};
      const fields = [
        { name: 'current', label: 'Current password', type: 'password', required: true },
        { name: 'password', label: 'New password (min 6)', type: 'password', required: true },
        { name: 'again', label: 'Repeat new password', type: 'password', required: true }
      ];
      body.append(h('div', { class: 'card', style: 'max-width:460px' }, h('h3', {}, `Signed in as ${state.user.username} (${state.user.role})`),
        h('div', { class: 'fields', style: 'grid-template-columns:1fr' }, fields.map((f) => buildField(f, controls))),
        h('div', { class: 'row end', style: 'margin-top:14px' }, h('button', { class: 'btn primary', onclick: () => safe(async () => {
          const v = readControls(fields, controls);
          if (v.password !== v.again) throw new Error('New passwords do not match');
          await api('auth.changePassword', { current: v.current, password: v.password });
          Object.values(controls).forEach((c) => { c.value = ''; });
          toast('Password changed', 'ok');
        }) }, 'Change password'))));
    }
  }
};
