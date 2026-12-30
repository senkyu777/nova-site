// Подключён до отрисовки, чтобы сохранённая тема не мигала.
try {
  document.documentElement.dataset.theme = localStorage.getItem('nova-theme') || 'dark';
} catch {
  document.documentElement.dataset.theme = 'dark';
}
// Заставка со звёздами: один раз за посещение.
try {
  if (!sessionStorage.getItem('nova-intro') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    document.documentElement.classList.add('intro');
  }
  sessionStorage.setItem('nova-intro', '1');
} catch { /* хранилище закрыто */ }
