// Язык сайта. Страницы и скрипты написаны по-английски, русский текст лежит в ru.js.
// Модуль ждёт словарь, поэтому всё, что его подключает, уже видит страницу на нужном языке.

export const lang = globalThis.document?.documentElement.lang === 'ru' ? 'ru' : 'en';
export const locale = lang === 'ru' ? 'ru-RU' : 'en-GB';
export const LANGS = { en: 'English', ru: 'Русский' };

const words = lang === 'ru' ? await import('./ru.js').then((m) => m.default, () => null) : null;

/** Текст на языке сайта. {0} и {1} заменяются значениями. */
export const t = (text, ...values) => (words?.[text] ?? text).replace(/\{(\d)\}/g, (all, i) => values[i] ?? all);

/** Переводит то, что уже записано на странице. Разметка в словаре только своя, из ru.js. */
function translate() {
  for (const el of document.querySelectorAll('title, h1, h2, p, li, noscript')) {
    const own = words[el.innerHTML.trim()];
    if (own) el.innerHTML = own;
  }
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const node = texts.currentNode;
    const own = words[node.nodeValue.trim()];
    if (own) node.nodeValue = node.nodeValue.replace(node.nodeValue.trim(), () => own);
  }
  for (const name of ['aria-label', 'title', 'content', 'value', 'placeholder']) {
    for (const el of document.querySelectorAll(`[${name}]`)) {
      const own = words[el.getAttribute(name)];
      if (own) el.setAttribute(name, own);
    }
  }
}
if (words) translate();
globalThis.document?.documentElement.classList.remove('wait');

/** Запоминает язык и открывает страницу заново, на том же месте. */
export function setLang(next) {
  if (next === lang) return;
  const url = new URL(location.href);
  try {
    localStorage.setItem('nova-lang', next);
    url.searchParams.delete('lang');
  } catch {
    url.searchParams.set('lang', next);
    return location.assign(url.href); // хранилище закрыто: язык останется только на этой странице
  }
  const tab = document.querySelector('[data-tab][aria-pressed="true"]')?.dataset.tab;
  if (tab) url.hash = tab;
  history.replaceState(null, '', url.href);
  location.reload();
}
