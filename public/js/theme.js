// Подключён до отрисовки, чтобы сохранённая тема не мигала.
try {
  document.documentElement.dataset.theme = localStorage.getItem('nova-theme') || 'dark';
} catch {
  document.documentElement.dataset.theme = 'dark';
}
// Язык: английский, пока человек не выбрал другой. Русская страница ждёт перевода, чтобы не мигать английской.
try {
  const asked = new URLSearchParams(location.search).get('lang');
  if (asked === 'en' || asked === 'ru') localStorage.setItem('nova-lang', asked);
  document.documentElement.lang = localStorage.getItem('nova-lang') === 'ru' ? 'ru' : 'en';
} catch {
  document.documentElement.lang = /[?&]lang=ru\b/.test(location.search) ? 'ru' : 'en';
}
if (document.documentElement.lang === 'ru') {
  document.documentElement.classList.add('wait');
  setTimeout(() => document.documentElement.classList.remove('wait'), 4000);
}
// Движение: как в системе, пока человек не выбрал на сайте сам.
let still = matchMedia('(prefers-reduced-motion: reduce)').matches;
try {
  const own = localStorage.getItem('nova-motion');
  if (own) still = own === 'off';
} catch { /* хранилище закрыто */ }
document.documentElement.classList.add(still ? 'calm' : 'moves');
// Заставка со звёздами: один раз за посещение.
try {
  if (!sessionStorage.getItem('nova-intro') && !still) {
    document.documentElement.classList.add('intro');
  }
  sessionStorage.setItem('nova-intro', '1');
} catch { /* хранилище закрыто */ }
