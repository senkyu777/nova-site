import { t } from './lang.js';
import { RELEASES } from './config.js';
import { dateOf, github, kindOf, localizedNotes, notesLink, versionOf } from './releases.js';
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

// ---------- Движение выключено в системе ----------

// Окошко снизу: крестик и кнопки убирают его навсегда, без ответа оно уходит само и приходит не больше трёх раз.
const SHOWN = 'nova-motion-asked';
function askMotion() {
  let times = 3;
  try {
    times = Number(localStorage.getItem(SHOWN) ?? 0);
    if (sessionStorage.getItem(SHOWN)) return;
    if (times < 3) { localStorage.setItem(SHOWN, String(times + 1)); sessionStorage.setItem(SHOWN, '1'); }
  } catch { return; }
  if (times >= 3) return;
  const el = (tag, props, ...kids) => { const node = Object.assign(document.createElement(tag), props); node.append(...kids); return node; };
  const box = el('div', { className: 'ask-motion', ariaLabel: t('Animations') });
  box.setAttribute('role', 'region');
  let timer = 0;
  const hide = () => { clearTimeout(timer); box.classList.remove('on'); setTimeout(() => box.remove(), 400); };
  const never = () => { try { localStorage.setItem(SHOWN, '3'); } catch { /* хранилище закрыто */ } hide(); };
  const wait = () => { clearTimeout(timer); timer = setTimeout(hide, 15000); };
  const star = $('.brand .star').cloneNode(true);
  box.append(
    star,
    el('p', {}, el('b', { textContent: t('Bring the page to life?') }), t('Animations are off in your system settings.')),
    el('button', { type: 'button', className: 'button', textContent: t('Turn on'), onclick: () => calm.choose(true) }),
    el('button', { type: 'button', className: 'close', ariaLabel: t('Close'), onclick: never }),
  );
  // Пока на окошке курсор или фокус, оно не исчезает.
  for (const name of ['pointerenter', 'focusin']) box.addEventListener(name, () => clearTimeout(timer));
  for (const name of ['pointerleave', 'focusout']) box.addEventListener(name, wait);
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape') never(); });
  document.body.append(box);
  requestAnimationFrame(() => requestAnimationFrame(() => box.classList.add('on')));
  wait();
}
if (calm.bySystem) setTimeout(askMotion, 1500);

// ---------- Вкладки ----------

const tabs = $$('.tab');
const places = [t('night-radio.example'), 'nova://home', t('article.example')];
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
  play.setAttribute('aria-label', music.playing ? t('Stop music') : t('Play music'));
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
  [t('Blocks ads and trackers'), t('Banners and trackers that follow you from site to site simply don’t load. The lists update once a day.'), 1, 1, 0],
  [t('Warns about dangerous sites'), t('If a site is known for scams, Nova stops you before you enter. Google gets only a small piece of a hash, not the address. You need your own Google key for this.'), 1, 1, 1],
  [t('Switches to HTTPS'), t('If a site has an encrypted version, that one opens. People on the same Wi-Fi can’t see what you read or write there.'), 1, 1, 1],
  [t('Asks before using your camera and microphone'), t('A site can’t see you, hear you or find out where you are until you allow it.'), 1, 1, 1],
  [t('Blocks pop-ups'), t('A site can’t open a new window on its own until you click something.'), 1, 1, 0],
  [t('Blocks third-party cookies'), t('Outside services on a page find it harder to recognise you across sites. This sometimes breaks signing in, so it’s off on the standard level.'), 1, 0, 0],
  [t('Asks before opening a site without HTTPS'), t('Nova asks whether to open a site where everything is sent unencrypted.'), 1, 0, 0],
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
    hint.textContent = on ? t(': on') : t(': off');
  });
  const about = [
    t('The tightest level: you’ll need to add some sites to the exceptions.'),
    t('Right for almost everyone: ads disappear and sites work.'),
    t('Ads stay, but nothing gets in the way of a site.'),
  ][n];
  $('#sum').textContent = `${t('{0} of {1} on.', RULES.filter((r) => r[n + 2]).length, RULES.length)} ${about}`;
}
levels.forEach((b, i) => b.addEventListener('click', () => level(i)));
level(1, true);

// ---------- Дороги вкладки ----------

const WAYS = {
  straight: t('Usually this is enough: fast and without stops. But sometimes the road ends halfway, and it isn’t the site’s fault.'),
  tunnel: t('One tab goes into its own tunnel and comes out in another country. The key to the tunnel is yours, Nova only keeps it. If the tunnel breaks, the tab waits instead of slipping outside.'),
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
  for (const b of $$('.parcel .plain')) b.textContent = $('#plain').value || t('Empty');
  for (const b of $$('.parcel .sealed')) b.textContent = text;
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
    $('[data-version]').textContent = t('Version {0}, {1} MB', versionOf(release), Math.round(file.size / 2 ** 20));
  }
  const version = versionOf(release);
  if (version) {
    $('#news-version').textContent = t('Version {0}', version) + ', ';
    $('#news-date').textContent = dateOf(release);
    const items = localizedNotes(release)
      .filter((p) => !p.title || ['new', 'fixed'].includes(kindOf(p.title)))
      .flatMap((p) => p.items.length ? p.items : p.notes).slice(0, 4);
    const list = $('#news-list');
    const rows = items.map((text) => Object.assign(document.createElement('li'), { textContent: text }));
    if (!rows.length) Object.assign(list.lastElementChild.querySelector('a'), notesLink(release));
    list.replaceChildren(...(rows.length ? rows : [list.lastElementChild]));
  }
} catch { /* останется последний проверенный выпуск */ }
