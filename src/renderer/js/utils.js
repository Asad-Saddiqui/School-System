const Utils = (() => {
  function money(n, symbol = 'Rs.') {
    const v = Number(n) || 0;
    return `${symbol} ${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function esc(str) {
    if (str == null) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function today() {
    return new Date().toISOString().slice(0, 10);
  }

  function monthName(m) {
    return ['', 'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December'][Number(m)] || m;
  }

  function statusBadge(status) {
    const map = {
      Active: 'badge-active',
      Inactive: 'badge-inactive',
      Closed: 'badge-closed',
      Paid: 'badge-paid',
      Unpaid: 'badge-unpaid',
      'Partially Paid': 'badge-partial',
      Overdue: 'badge-overdue',
      Cancelled: 'badge-cancelled',
      Recorded: 'badge-active',
      Voided: 'badge-cancelled',
      Promoted: 'badge-info',
      Completed: 'badge-info',
      Withdrawn: 'badge-inactive'
    };
    const cls = map[status] || 'badge-info';
    return `<span class="badge ${cls}">${esc(status)}</span>`;
  }

  async function api(fn, ...args) {
    const result = await fn(...args);
    if (!result) throw new Error('No response from main process');
    if (!result.ok) throw new Error(result.error || 'Request failed');
    return result.data;
  }

  function toast(message, type = 'success') {
    const root = document.getElementById('toast-root');
    const el = document.createElement('div');
    el.className = `toast ${type === 'error' ? 'error' : type === 'warning' ? 'warning' : ''}`;
    el.textContent = message;
    root.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  function confirmDialog(message) {
    return window.confirm(message);
  }

  function exportCsv(filename, rows, columns) {
    if (!rows?.length) {
      toast('Nothing to export', 'warning');
      return;
    }
    const cols = columns || Object.keys(rows[0]);
    const lines = [cols.join(',')];
    for (const row of rows) {
      lines.push(cols.map((c) => {
        const v = row[c] == null ? '' : String(row[c]);
        return `"${v.replace(/"/g, '""')}"`;
      }).join(','));
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
    toast('Exported successfully');
  }

  function optionList(items, valueKey, labelKey, selected) {
    return (items || []).map((item) => {
      const v = item[valueKey];
      const label = typeof labelKey === 'function' ? labelKey(item) : item[labelKey];
      return `<option value="${esc(v)}" ${String(v) === String(selected) ? 'selected' : ''}>${esc(label)}</option>`;
    }).join('');
  }

  function empty(msg = 'No records found') {
    return `<div class="empty-state"><strong>${esc(msg)}</strong><p>Try adjusting filters or add a new record.</p></div>`;
  }

  function table(columns, rows, rowActions) {
    if (!rows?.length) return empty();
    const head = columns.map((c) => `<th class="${c.num ? 'num' : ''}">${esc(c.label)}</th>`).join('')
      + (rowActions ? '<th></th>' : '');
    const body = rows.map((row) => {
      const cells = columns.map((c) => {
        let val = c.render ? c.render(row) : esc(row[c.key]);
        return `<td class="${c.num ? 'num' : ''}">${val}</td>`;
      }).join('');
      const actions = rowActions ? `<td>${rowActions(row)}</td>` : '';
      return `<tr>${cells}${actions}</tr>`;
    }).join('');
    return `<div class="table-wrap"><table class="data"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  return {
    money, esc, today, monthName, statusBadge, api, toast, confirmDialog,
    exportCsv, optionList, empty, table
  };
})();
