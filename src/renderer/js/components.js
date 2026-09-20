const Components = (() => {
  let portalRoot = null;
  let openOverlay = null; // { type, wrap, panel, close }

  function ensurePortal() {
    if (portalRoot && document.body.contains(portalRoot)) return portalRoot;
    portalRoot = document.createElement('div');
    portalRoot.id = 'ui-portal';
    portalRoot.className = 'ui-portal';
    document.body.appendChild(portalRoot);
    return portalRoot;
  }

  function closeOpenOverlay() {
    if (!openOverlay) return;
    openOverlay.close();
    openOverlay = null;
  }

  function placeFixedPanel(anchor, panel, preferredHeight = 280) {
    const rect = anchor.getBoundingClientRect();
    const margin = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const spaceBelow = vh - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openUp = spaceBelow < preferredHeight && spaceAbove > spaceBelow;
    const maxH = Math.max(160, Math.min(preferredHeight, openUp ? spaceAbove : spaceBelow));
    const width = Math.max(rect.width, 180);
    let left = rect.left;
    if (left + width > vw - 8) left = Math.max(8, vw - width - 8);
    if (left < 8) left = 8;

    panel.style.position = 'fixed';
    panel.style.left = `${left}px`;
    panel.style.width = `${width}px`;
    panel.style.zIndex = '5000';
    panel.style.maxHeight = `${maxH}px`;
    panel.classList.toggle('ss-up', openUp);

    if (openUp) {
      panel.style.top = 'auto';
      panel.style.bottom = `${vh - rect.top + margin}px`;
    } else {
      panel.style.bottom = 'auto';
      panel.style.top = `${rect.bottom + margin}px`;
    }
  }

  /* ========== Searchable Select ========== */
  function enhanceSelects(root = document) {
    const selects = root.querySelectorAll('select:not([data-ss-ready])');
    selects.forEach((select) => wrapSelect(select));
  }

  function wrapSelect(select) {
    if (select.dataset.ssReady === '1') return;
    select.dataset.ssReady = '1';

    const wrap = document.createElement('div');
    wrap.className = 'ss-wrap';
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);
    select.classList.add('ss-native');

    const display = document.createElement('button');
    display.type = 'button';
    display.className = 'ss-display';
    display.setAttribute('aria-haspopup', 'listbox');

    const panel = document.createElement('div');
    panel.className = 'ss-panel';
    panel.innerHTML = `
      <div class="ss-search-row">
        <input type="text" class="ss-search" placeholder="Search…" autocomplete="off" />
      </div>
      <div class="ss-options custom-scroll" role="listbox"></div>
      <div class="ss-empty hidden">No matches</div>
    `;

    wrap.appendChild(display);

    const search = panel.querySelector('.ss-search');
    const optionsEl = panel.querySelector('.ss-options');
    const emptyEl = panel.querySelector('.ss-empty');

    function selectedLabel() {
      const opt = select.options[select.selectedIndex];
      return opt ? opt.textContent : 'Select…';
    }

    function syncDisplay() {
      const label = selectedLabel();
      const isPlaceholder = !select.value;
      display.innerHTML = `<span class="${isPlaceholder ? 'ss-placeholder' : ''}">${Utils.esc(label || 'Select…')}</span><span class="ss-caret">▾</span>`;
      display.disabled = select.disabled;
      wrap.classList.toggle('is-disabled', select.disabled);
    }

    function buildOptions(filter = '') {
      const q = filter.trim().toLowerCase();
      optionsEl.innerHTML = '';
      let shown = 0;
      Array.from(select.options).forEach((opt, idx) => {
        const text = opt.textContent || '';
        if (q && !text.toLowerCase().includes(q) && !(opt.value || '').toLowerCase().includes(q)) {
          return;
        }
        shown += 1;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ss-option' + (opt.selected ? ' is-selected' : '');
        btn.dataset.index = String(idx);
        btn.dataset.value = opt.value;
        btn.textContent = text || '—';
        if (opt.disabled) btn.disabled = true;
        btn.onclick = (e) => {
          e.preventDefault();
          e.stopPropagation();
          select.selectedIndex = idx;
          select.dispatchEvent(new Event('change', { bubbles: true }));
          syncDisplay();
          close();
        };
        optionsEl.appendChild(btn);
      });
      emptyEl.classList.toggle('hidden', shown > 0);
    }

    function reposition() {
      if (!wrap.classList.contains('is-open')) return;
      placeFixedPanel(display, panel, 280);
    }

    function onScrollOrResize() {
      if (wrap.classList.contains('is-open')) reposition();
    }

    function open() {
      if (select.disabled) return;
      closeOpenOverlay();
      wrap.classList.add('is-open');
      search.value = '';
      buildOptions('');
      ensurePortal().appendChild(panel);
      panel.style.display = 'flex';
      reposition();
      openOverlay = { type: 'select', wrap, panel, close };
      window.addEventListener('resize', onScrollOrResize);
      document.addEventListener('scroll', onScrollOrResize, true);
      setTimeout(() => search.focus(), 0);
    }

    function close() {
      wrap.classList.remove('is-open');
      panel.style.display = 'none';
      if (panel.parentNode) panel.parentNode.removeChild(panel);
      window.removeEventListener('resize', onScrollOrResize);
      document.removeEventListener('scroll', onScrollOrResize, true);
      if (openOverlay && openOverlay.wrap === wrap) openOverlay = null;
    }

    display.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (wrap.classList.contains('is-open')) close();
      else open();
    };

    search.addEventListener('input', () => buildOptions(search.value));
    search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        close();
        display.focus();
      }
      if (e.key === 'Enter') {
        const first = optionsEl.querySelector('.ss-option:not(:disabled)');
        if (first) first.click();
      }
    });

    const mo = new MutationObserver(() => {
      syncDisplay();
      if (wrap.classList.contains('is-open')) buildOptions(search.value);
    });
    mo.observe(select, { childList: true, subtree: true, attributes: true });

    select.addEventListener('change', syncDisplay);
    syncDisplay();
  }

  /* ========== Date Picker ========== */
  const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];

  function parseISODate(str) {
    if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
    const [y, m, d] = str.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return dt;
  }

  function toISODate(dt) {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const d = String(dt.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatDisplay(iso) {
    const dt = parseISODate(iso);
    if (!dt) return '';
    const d = String(dt.getDate()).padStart(2, '0');
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    return `${d}/${m}/${dt.getFullYear()}`;
  }

  function enhanceDates(root = document) {
    const inputs = root.querySelectorAll('input[type="date"]:not([data-dp-ready])');
    inputs.forEach((input) => wrapDate(input));
  }

  function wrapDate(input) {
    if (input.dataset.dpReady === '1') return;
    input.dataset.dpReady = '1';

    const wrap = document.createElement('div');
    wrap.className = 'dp-wrap';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    input.classList.add('dp-native');

    const display = document.createElement('button');
    display.type = 'button';
    display.className = 'dp-display';
    display.setAttribute('aria-haspopup', 'dialog');

    const panel = document.createElement('div');
    panel.className = 'dp-panel';

    wrap.appendChild(display);

    let viewYear;
    let viewMonth;

    function syncDisplay() {
      const iso = input.value;
      const label = formatDisplay(iso);
      display.innerHTML = `
        <span class="${label ? '' : 'dp-placeholder'}">${Utils.esc(label || 'dd/mm/yyyy')}</span>
        <span class="dp-icon" aria-hidden="true">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <rect x="3" y="5" width="18" height="16" rx="0"/><path d="M3 10h18M8 3v4M16 3v4"/>
          </svg>
        </span>`;
      display.disabled = input.disabled || input.readOnly;
      wrap.classList.toggle('is-disabled', display.disabled);
    }

    function renderCalendar() {
      const selected = parseISODate(input.value);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const first = new Date(viewYear, viewMonth, 1);
      const startPad = first.getDay();
      const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
      const prevDays = new Date(viewYear, viewMonth, 0).getDate();

      let cells = '';
      const totalCells = Math.ceil((startPad + daysInMonth) / 7) * 7;
      for (let i = 0; i < totalCells; i++) {
        let dayNum;
        let cellYear = viewYear;
        let cellMonth = viewMonth;
        let muted = false;
        if (i < startPad) {
          dayNum = prevDays - startPad + i + 1;
          cellMonth = viewMonth - 1;
          if (cellMonth < 0) { cellMonth = 11; cellYear -= 1; }
          muted = true;
        } else if (i >= startPad + daysInMonth) {
          dayNum = i - startPad - daysInMonth + 1;
          cellMonth = viewMonth + 1;
          if (cellMonth > 11) { cellMonth = 0; cellYear += 1; }
          muted = true;
        } else {
          dayNum = i - startPad + 1;
        }
        const iso = toISODate(new Date(cellYear, cellMonth, dayNum));
        const isSel = selected && iso === toISODate(selected);
        const isToday = iso === toISODate(today);
        cells += `<button type="button" class="dp-day${muted ? ' is-muted' : ''}${isSel ? ' is-selected' : ''}${isToday ? ' is-today' : ''}" data-iso="${iso}">${dayNum}</button>`;
      }

      panel.innerHTML = `
        <div class="dp-header">
          <button type="button" class="dp-nav" data-nav="-1" aria-label="Previous month">‹</button>
          <div class="dp-title">${MONTHS[viewMonth]} ${viewYear}</div>
          <button type="button" class="dp-nav" data-nav="1" aria-label="Next month">›</button>
        </div>
        <div class="dp-weekdays">${WEEKDAYS.map((d) => `<span>${d}</span>`).join('')}</div>
        <div class="dp-grid">${cells}</div>
        <div class="dp-footer">
          <button type="button" class="dp-link" data-act="clear">Clear</button>
          <button type="button" class="dp-link" data-act="today">Today</button>
        </div>
      `;

      panel.querySelectorAll('[data-nav]').forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const delta = Number(btn.dataset.nav);
          viewMonth += delta;
          if (viewMonth < 0) { viewMonth = 11; viewYear -= 1; }
          if (viewMonth > 11) { viewMonth = 0; viewYear += 1; }
          renderCalendar();
          reposition();
        };
      });
      panel.querySelectorAll('.dp-day').forEach((btn) => {
        btn.onclick = (e) => {
          e.stopPropagation();
          input.value = btn.dataset.iso;
          input.dispatchEvent(new Event('change', { bubbles: true }));
          input.dispatchEvent(new Event('input', { bubbles: true }));
          syncDisplay();
          close();
        };
      });
      panel.querySelector('[data-act="clear"]').onclick = (e) => {
        e.stopPropagation();
        input.value = '';
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.dispatchEvent(new Event('input', { bubbles: true }));
        syncDisplay();
        close();
      };
      panel.querySelector('[data-act="today"]').onclick = (e) => {
        e.stopPropagation();
        input.value = toISODate(new Date());
        input.dispatchEvent(new Event('change', { bubbles: true }));
        input.dispatchEvent(new Event('input', { bubbles: true }));
        syncDisplay();
        close();
      };
    }

    function reposition() {
      if (!wrap.classList.contains('is-open')) return;
      placeFixedPanel(display, panel, 340);
      panel.style.width = '280px';
    }

    function onScrollOrResize() {
      if (wrap.classList.contains('is-open')) reposition();
    }

    function open() {
      if (input.disabled || input.readOnly) return;
      closeOpenOverlay();
      const base = parseISODate(input.value) || new Date();
      viewYear = base.getFullYear();
      viewMonth = base.getMonth();
      wrap.classList.add('is-open');
      renderCalendar();
      ensurePortal().appendChild(panel);
      panel.style.display = 'block';
      reposition();
      openOverlay = { type: 'date', wrap, panel, close };
      window.addEventListener('resize', onScrollOrResize);
      document.addEventListener('scroll', onScrollOrResize, true);
    }

    function close() {
      wrap.classList.remove('is-open');
      panel.style.display = 'none';
      if (panel.parentNode) panel.parentNode.removeChild(panel);
      window.removeEventListener('resize', onScrollOrResize);
      document.removeEventListener('scroll', onScrollOrResize, true);
      if (openOverlay && openOverlay.wrap === wrap) openOverlay = null;
    }

    display.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (wrap.classList.contains('is-open')) close();
      else open();
    };

    input.addEventListener('change', syncDisplay);
    syncDisplay();
  }

  /* Outside click / Escape */
  document.addEventListener('click', (e) => {
    if (!openOverlay) return;
    const { wrap, panel } = openOverlay;
    if (wrap.contains(e.target) || panel.contains(e.target)) return;
    closeOpenOverlay();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeOpenOverlay();
  });

  /* ========== Tabs ========== */
  function tabs(items, { active = 0, onChange } = {}) {
    const id = `tabs-${Math.random().toString(36).slice(2, 8)}`;
    const nav = items.map((item, i) =>
      `<button type="button" class="ui-tab ${i === active ? 'active' : ''}" data-tab="${i}" role="tab">${Utils.esc(item.label)}</button>`
    ).join('');
    const panes = items.map((item, i) =>
      `<div class="ui-tab-pane ${i === active ? 'active' : ''}" data-pane="${i}" role="tabpanel">${item.content || ''}</div>`
    ).join('');
    return `
      <div class="ui-tabs" id="${id}">
        <div class="ui-tab-nav" role="tablist">${nav}</div>
        <div class="ui-tab-body">${panes}</div>
      </div>
    `;
  }

  function bindTabs(root, onChange) {
    const host = typeof root === 'string' ? document.querySelector(root) : root;
    if (!host) return;
    const shell = host.classList?.contains('ui-tabs') ? host : host.querySelector('.ui-tabs');
    if (!shell) return;
    shell.querySelectorAll('.ui-tab').forEach((btn) => {
      btn.onclick = () => {
        const idx = Number(btn.dataset.tab);
        shell.querySelectorAll('.ui-tab').forEach((t) => t.classList.toggle('active', t === btn));
        shell.querySelectorAll('.ui-tab-pane').forEach((p) => p.classList.toggle('active', Number(p.dataset.pane) === idx));
        if (typeof onChange === 'function') onChange(idx, btn);
      };
    });
    return shell;
  }

  /* ========== Modal ========== */
  function openModal({ title, body, footer, wide, tabs: tabItems }) {
    closeOpenOverlay();
    const root = document.getElementById('modal-root');
    const bodyHtml = tabItems?.length
      ? tabs(tabItems)
      : body;
    root.innerHTML = `
      <div class="modal-overlay" id="modal-overlay">
        <div class="modal ${wide ? 'wide' : ''}${tabItems?.length ? ' has-tabs' : ''}">
          <div class="modal-header">
            <h3>${Utils.esc(title)}</h3>
            <button class="btn btn-ghost btn-sm" id="modal-close">✕</button>
          </div>
          <div class="modal-body custom-scroll">${bodyHtml}</div>
          <div class="modal-footer" id="modal-footer">${footer || ''}</div>
        </div>
      </div>
    `;
    const close = () => {
      closeOpenOverlay();
      root.innerHTML = '';
    };
    root.querySelector('#modal-close').onclick = close;
    root.querySelector('#modal-overlay').addEventListener('click', (e) => {
      if (e.target.id === 'modal-overlay') close();
    });
    const modal = root.querySelector('.modal');
    if (tabItems?.length) bindTabs(modal);
    enhanceSelects(modal);
    enhanceDates(modal);
    return { close, el: modal, footerEl: root.querySelector('#modal-footer') };
  }

  function enhanceAll(root = document) {
    enhanceSelects(root);
    enhanceDates(root);
  }

  function barChart(data) {
    if (!data?.length) return '<div class="empty-state">No chart data</div>';
    const max = Math.max(...data.map((d) => Number(d.value) || 0), 1);
    return `<div class="bar-chart">${data.map((d) => {
      const h = Math.max(4, Math.round((Number(d.value) / max) * 100));
      return `<div class="bar-col">
        <div class="bar-val">${Utils.esc(d.value)}</div>
        <div class="bar" style="height:${h}%"></div>
        <div class="bar-label" title="${Utils.esc(d.label)}">${Utils.esc(d.label)}</div>
      </div>`;
    }).join('')}</div>`;
  }

  function paidOutstandingChart(data) {
    const paid = Number(data?.find((d) => d.label === 'Collected')?.value) || 0;
    const out = Number(data?.find((d) => d.label === 'Outstanding')?.value) || 0;
    const total = paid + out || 1;
    const paidPct = Math.round((paid / total) * 100);
    const outPct = 100 - paidPct;
    return `
      <div class="pie-legend">
        <div class="pie-legend-item"><span><span class="dot" style="background:var(--primary)"></span>Collected</span><strong>${Utils.money(paid)}</strong></div>
        <div class="pie-legend-item"><span><span class="dot" style="background:var(--warning)"></span>Outstanding</span><strong>${Utils.money(out)}</strong></div>
      </div>
      <div class="progress-bar">
        <span class="paid" style="width:${paidPct}%"></span>
        <span class="out" style="width:${outPct}%"></span>
      </div>
    `;
  }

  return {
    openModal, barChart, paidOutstandingChart,
    enhanceSelects, enhanceDates, enhanceAll,
    tabs, bindTabs, closeOpenOverlay
  };
})();
