// Applies the saved theme before the page is drawn (no flash).
try {
  const t = localStorage.getItem('theme');
  if (t === 'light' || t === 'sky') document.documentElement.dataset.theme = t;
} catch (_) { /* default: dark */ }
