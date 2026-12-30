import './lang.js';

/** Ссылка на вопрос сразу открывает ответ. */
function show() {
  const ask = document.getElementById(location.hash.slice(1));
  if (ask?.tagName !== 'DETAILS') return;
  ask.open = true;
  ask.scrollIntoView({ block: 'start' });
}
show();
addEventListener('hashchange', show);
