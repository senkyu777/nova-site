import { RELEASES } from './config.js';
import { dateOf, github, readNotes, versionOf } from './releases.js';
import { seal } from './crypto.js';
import { Contour } from './contour.js';
import { calm, flash, follow, pauseAway, reveal, scramble, shine, slider, spotlight, wake, wave } from './motion.js';
import { Music } from './music.js';
import { Sky } from './sky.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const press = (list, on) => list.forEach((b) => b.setAttribute('aria-pressed', String(b === on)));

// ---------- Темы ----------

const sky = new Sky($('#sky'), calm);
const contour = new Contour($('#t0 canvas'));
const themes = $$('#themes button');
const root = document.documentElement;
press(themes, themes.find((b) => b.dataset.set === root.dataset.theme));
addEventListener('nova-theme', () => {
  press(themes, themes.find((b) => b.dataset.set === root.dataset.theme));
  sky.recolor();
  contour.recolor();
});
themes.forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.set === root.dataset.theme) return;
  try { localStorage.setItem('nova-theme', b.dataset.set); } catch { /* хранилище закрыто */ }
  wave(b, () => {
    root.dataset.theme = b.dataset.set;
    press(themes, b);
    sky.recolor();
    contour.recolor();
  });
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
const aura = $('#aura');
let frame = 0;
let beat = 0;
function draw() {
  const bands = music.read();
  contour.draw(bands);
  // Сияние под окном вспыхивает на басах и медленно гаснет.
  const bass = Math.max(0, (bands[0] + bands[1] + bands[2] + bands[3]) / 4 - 0.35) / 0.65;
  beat = calm.matches ? 0 : Math.max(bass, beat * 0.93);
  aura.style.opacity = String(0.5 + beat * 0.5);
  aura.style.transform = `scale(${1 + beat * 0.05})`;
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

// Название, пояснение и три уровня: строгий, обычный, минимальный.
const RULES = [
  ['Блокировка рекламы и трекеров', 'Баннеры и счётчики, которые следят за вами с сайта на сайт, просто не загружаются. Списки обновляются раз в сутки.', 1, 1, 0],
  ['Предупреждения об опасных сайтах', 'Если сайт замечен в обмане, Nova остановит вас до входа. В Google уходит только кусочек хеша, а не адрес. Для этого нужен свой ключ Google.', 1, 1, 1],
  ['Переход на HTTPS', 'Если у сайта есть шифрованная версия, откроется она. Соседи по Wi-Fi не увидят, что вы там читаете и пишете.', 1, 1, 1],
  ['Запрос доступа к камере и микрофону', 'Сайт не увидит вас, не услышит и не узнает, где вы, пока вы сами не разрешите.', 1, 1, 1],
  ['Блокировка всплывающих окон', 'Сайт не откроет новое окно сам, пока вы ни на что не нажали.', 1, 1, 0],
  ['Блокировка сторонних cookie', 'Чужим сервисам на странице труднее узнавать вас на разных сайтах. Иногда из-за этого ломается вход, поэтому на обычном уровне блокировка выключена.', 1, 0, 0],
  ['Вопрос перед открытием сайта без HTTPS', 'Nova спросит, открывать ли сайт, где всё передаётся без шифрования.', 1, 0, 0],
];
const levels = $$('#levels button');
const list = $('#rules');
const rows = RULES.map(([name, about], i) => {
  const li = document.createElement('li');
  const hint = Object.assign(document.createElement('span'), { className: 'skip' });
  const spark = Object.assign(document.createElement('i'), { className: 'flash' });
  const more = Object.assign(document.createElement('details'), { name: 'rule', open: i === 0 });
  const summary = document.createElement('summary');
  summary.append(name, hint);
  more.append(summary, Object.assign(document.createElement('p'), { textContent: about }));
  li.append(spark, $('.brand .star').cloneNode(true), more);
  list.append(li);
  return { li, hint };
});
function level(n, first = false) {
  press(levels, levels[n]);
  $('#guard').dataset.level = n;
  let lit = 0;
  rows.forEach(({ li, hint }, i) => {
    const on = RULES[i][n + 2] === 1;
    if (on && !first && li.classList.contains('no')) flash(li, lit++ * 90);
    li.classList.toggle('no', !on);
    hint.textContent = on ? ': включено' : ': выключено';
  });
  $('#sum').textContent = `Включено ${RULES.filter((r) => r[n + 2]).length} из ${RULES.length}. ${[
    'Самый закрытый уровень: некоторые сайты придётся добавить в исключения.',
    'Подходит почти всем: реклама исчезает, сайты работают.',
    'Реклама остаётся, зато сайты точно ничего не заметят.',
  ][n]}`;
}
levels.forEach((b, i) => b.addEventListener('click', () => level(i)));
level(1, true);

// ---------- Дороги вкладки ----------

const WAYS = {
  straight: 'Обычно её хватает: быстро и без остановок. Но бывает, что она обрывается на полпути, и сайт тут ни при чём.',
  tunnel: 'Одна вкладка уходит в свой туннель и выходит в другой стране. Ключ от туннеля ваш, Nova его только хранит. Если он оборвётся, вкладка подождёт, а не выскочит наружу.',
  stars: $('#about').textContent,
};
const ways = $$('#way button');
ways.forEach((b) => b.addEventListener('click', () => {
  press(ways, b);
  $('#ways').dataset.way = b.dataset.way;
  $('#about').textContent = WAYS[b.dataset.way];
}));

// ---------- Шифрование: та же функция, что защищает данные аккаунта ----------

const key = crypto.getRandomValues(new Uint8Array(32));
let turn = 0;
async function encrypt() {
  const mine = ++turn;
  const text = await seal(key, JSON.stringify({ k: '1', v: $('#plain').value }), 'demo');
  if (mine !== turn) return;
  scramble($('#sealed'), text);
  $('#parcel').textContent = $('#plain').value || 'Пусто';
  $('#parcel-sealed').textContent = text;
}
$('#plain').addEventListener('input', encrypt);
if (crypto.subtle) encrypt();

// ---------- Движение ----------

shine($('.pitch h1'), root.classList.contains('intro') ? 1900 : 500);
$$('[data-download]').forEach(spotlight);
slider($('.tabs'), 'aria-selected');
for (const group of ['#themes', '#styles', '#levels', '#way']) slider($(group), 'aria-pressed');
reveal([
  ...$$('.band h2, .split > div > p, .split .choice, .page, .cipher, .map, .group > h3, .group > p, .last .flare, .last .get, .last .note').map((el) => [el]),
  $$('.guard li'),
  ...$$('.cards').map((c) => [...c.children]),
  $$('.trip li'),
  [$('#news-list')],
]);
pauseAway($('.hero'), $('#ways'), $('.trip'), $('.last'));
wake($$('.cards li'));
follow($('#dock'));

// ---------- Последняя версия ----------

try {
  const release = await github('releases/latest');
  const file = release.assets?.find((a) => /^Nova-Setup-[\d.]+\.exe$/.test(a.name));
  if (file?.browser_download_url.startsWith(`https://github.com/${RELEASES}/releases/download/`)) {
    $$('[data-download]').forEach((a) => (a.href = file.browser_download_url));
    $('[data-version]').textContent = `Версия ${versionOf(release)}, ${Math.round(file.size / 2 ** 20)} МБ`;
  }
  // У маленьких выпусков с исправлениями новостей мало, для них на странице остаётся прошлый большой.
  const items = readNotes(release.body).filter((p) => /^новое/i.test(p.title)).flatMap((p) => p.items).slice(0, 4);
  if (versionOf(release) && items.length > 1) {
    $('#news-version').textContent = `Версия ${versionOf(release)}`;
    $('#news-date').textContent = dateOf(release);
    $('#news-list').replaceChildren(...items.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
  }
} catch { /* останется ссылка на страницу выпусков */ }
