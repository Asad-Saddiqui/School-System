pages.users = {
  title: 'Users & Admins',
  async render(root) {
    const users = await api('users.list');
    const admins = users.filter((u) => u.role === 'Admin' && u.status === 'Active').length;
    const edit = (u, presetRole) => formModal({
      title: u ? `Edit ${u.username}` : `New ${(presetRole || 'Staff') === 'Admin' ? 'admin' : 'staff user'}`, size: 'narrow',
      fields: [
        u ? { name: 'username', label: 'Username', value: u.username, disabled: true, wide: true } : { name: 'username', label: 'Username', required: true, wide: true },
        { name: 'full_name', label: 'Full name', value: u ? u.full_name : '', required: true, wide: true },
        { name: 'role', label: 'Role', type: 'select', value: u ? u.role : presetRole || 'Staff', wide: true,
          options: [{ value: 'Admin', label: 'Admin — everything (fees, expenses, users, settings)' }, { value: 'Staff', label: 'Staff — payments & challans only' }] },
        u ? { name: 'status', label: 'Status', type: 'select', value: u.status, options: [{ value: 'Active', label: 'Active' }, { value: 'Inactive', label: 'Inactive (cannot log in)' }], wide: true } : null,
        { name: 'password', label: u ? 'New password (leave empty to keep)' : 'Password (min 6 characters)', type: 'password', required: !u, wide: true }
      ].filter(Boolean),
      onSubmit: async (v) => {
        await api(u ? 'users.update' : 'users.create', { id: u && u.id, ...v });
        toast(u ? 'User saved' : 'User created', 'ok'); renderPage();
      }
    });
    const reset = (u) => formModal({
      title: `Reset password — ${u.username}`, size: 'narrow', submit: 'Set password',
      fields: [{ name: 'password', label: 'New password (min 6 characters)', type: 'password', required: true, wide: true }],
      onSubmit: async (v) => { await api('users.update', { id: u.id, full_name: u.full_name, role: u.role, status: u.status, password: v.password }); toast('Password changed', 'ok'); }
    });
    root.append(
      pageHeader(h('div', { class: 'muted' }, `${admins} active admin${admins === 1 ? '' : 's'} · ${users.length} user${users.length === 1 ? '' : 's'} in total. Every admin has full access; staff can only receive payments and print challans.`),
        h('div', { class: 'spacer' }),
        h('button', { class: 'btn', onclick: () => edit(null, 'Staff') }, '+ New staff'),
        h('button', { class: 'btn primary', onclick: () => edit(null, 'Admin') }, '+ New admin')),
      dataTable({
        columns: [
          { label: 'Username', render: (u) => h('div', {}, h('b', {}, u.username), u.id === state.user.id ? h('span', { class: 'muted' }, '  (you)') : null) },
          { label: 'Name', key: 'full_name' },
          { label: 'Role', render: (u) => badge(u.role, u.role === 'Admin' ? 'warn' : '') },
          { label: 'Status', render: (u) => badge(u.status, u.status === 'Active' ? 'good' : '') },
          { label: 'Last login', render: (u) => (u.last_login ? String(u.last_login).slice(0, 16) : h('span', { class: 'muted' }, 'never')) },
          { label: 'Created', render: (u) => fmtDate(u.created_at) },
          { label: '', render: (u) => h('div', { class: 'row end', style: 'flex-wrap:nowrap' },
            h('button', { class: 'btn small', onclick: () => edit(u) }, 'Edit'),
            h('button', { class: 'btn small', onclick: () => reset(u) }, 'Reset password'),
            u.id !== state.user.id ? h('button', { class: `btn small ${u.status === 'Active' ? 'danger' : ''}`, onclick: async () => {
              const to = u.status === 'Active' ? 'Inactive' : 'Active';
              if (!(await confirmBox(to === 'Inactive' ? `Block ${u.username} from logging in?` : `Allow ${u.username} to log in again?`, { danger: to === 'Inactive', okText: to === 'Inactive' ? 'Block' : 'Allow' }))) return;
              await safe(async () => { await api('users.update', { id: u.id, full_name: u.full_name, role: u.role, status: to }); renderPage(); });
            } }, u.status === 'Active' ? 'Block' : 'Allow') : null) }
        ], rows: users
      }));
  }
};
