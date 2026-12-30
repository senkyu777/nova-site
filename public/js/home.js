import { RELEASES } from './config.js';
import { seal } from './crypto.js';
import { Contour } from './contour.js';
import { Music } from './music.js';
import { Sky } from './sky.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const press = (list, on) => list.forEach((b) => b.setAttribute('aria-pressed', String(b === on)));

// ---------- Темы ----------

const sky = new Sky($('#sky'), calm);
const contour = new Contour($('#t0 canvas'));
const themes = $$('#themes button');
const root = document.documentElement;
press(themes, themes.find((b) => b.dataset.set === root.dataset.theme));
themes.forEach((b) => b.addEventListener('click', () => {
  root.dataset.theme = b.dataset.set;
  try { localStorage.setItem('nova-theme', b.dataset.set); } catch { /* хранилище закрыто */ }
  press(themes, b);
  sky.recolor();
  contour.recolor();
}));

// ---------- Вкладки ----------

const tabs = $$('.tab');
const places = ['ночной-эфир.пример', 'nova://home', 'статья.пример'];
function open(i) {
  tabs.forEach((t, n) => {
    t.setAttribute('aria-selected', String(n === i));
    t.tabIndex = n === i ? 0 : -1;
    $(`#v${n}`).hidden = n !== i;
  });
  $('#where').textContent = places[i];
}
tabs.forEach((t, i) => {
  t.addEventListener('click', () => open(i));
  t.addEventListener('keydown', (e) => {
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    const n = (next + tabs.length) % tabs.length;
    open(n);
    tabs[n].focus();
  });
});

// ---------- Музыка и контур ----------

const music = new Music();
const play = $('#play');
let frame = 0;
function draw() {
  const bands = music.read();
  contour.draw(bands);
  // После паузы контур плавно затихает, потом кадры больше не считаются.
  frame = music.playing || contour.busy ? requestAnimationFrame(draw) : 0;
}
play.addEventListener('click', async () => {
  await music.toggle();
  play.setAttribute('aria-pressed', String(music.playing));
  play.setAttribute('aria-label', music.playing ? 'Остановить музыку' : 'Включить музыку');
  frame ||= requestAnimationFrame(draw);
});
const styles = $$('#styles button');
styles.forEach((b) => b.addEventListener('click', () => {
  press(styles, b);
  contour.style = b.dataset.style;
}));

// ---------- Уровни защиты: таблица из README Nova ----------

const RULES = [
  ['Блокировка рекламы и трекеров', 1, 1, 0],
  ['Предупреждения об опасных сайтах (нужен свой ключ Google)', 1, 1, 1],
  ['Переход на HTTPS', 1, 1, 1],
  ['Запрос доступа к камере и микрофону', 1, 1, 1],
  ['Блокировка всплывающих окон', 1, 1, 0],
  ['Блокировка сторонних cookie', 1, 0, 0],
  ['Вопрос перед открытием сайта без HTTPS', 1, 0, 0],
];
const levels = $$('#levels button');
const list = $('#rules');
const rows = RULES.map(([name]) => {
  const li = document.createElement('li');
  const hint = Object.assign(document.createElement('span'), { className: 'skip' });
  li.append($('.brand .star').cloneNode(true), name, hint);
  list.append(li);
  return { li, hint };
});
function level(n) {
  press(levels, levels[n]);
  rows.forEach(({ li, hint }, i) => {
    const on = RULES[i][n + 1] === 1;
    li.classList.toggle('no', !on);
    hint.textContent = on ? ': включено' : ': выключено';
  });
}
levels.forEach((b, i) => b.addEventListener('click', () => level(i)));
level(1);

// ---------- Шифрование: та же функция, что защищает данные аккаунта ----------

const key = crypto.getRandomValues(new Uint8Array(32));
let turn = 0;
async function encrypt() {
  const mine = ++turn;
  const text = await seal(key, JSON.stringify({ k: '1', v: $('#plain').value }), 'demo');
  if (mine === turn) $('#sealed').textContent = text;
}
$('#plain').addEventListener('input', encrypt);
if (crypto.subtle) encrypt();

// ---------- Последняя версия ----------

try {
  const res = await fetch(`https://api.github.com/repos/${RELEASES}/releases/latest`, { signal: AbortSignal.timeout(8000) });
  const release = res.ok ? await res.json() : null;
  const file = release?.assets?.find((a) => /^Nova-Setup-[\d.]+\.exe$/.test(a.name));
  if (file?.browser_download_url.startsWith(`https://github.com/${RELEASES}/releases/download/`)) {
    $$('[data-download]').forEach((a) => (a.href = file.browser_download_url));
    $('[data-version]').textContent = `Версия ${release.tag_name.replace(/^v/, '')}, ${Math.round(file.size / 2 ** 20)} МБ`;
  }
} catch { /* останется ссылка на страницу выпусков */ }
