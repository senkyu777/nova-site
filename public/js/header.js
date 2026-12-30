// Аватарка с меню в шапке. Пока человек не вошёл, на её месте обычная ссылка «Аккаунт».
import { keep, mine, signedIn, storage } from './api.js';
import { LANGS, lang, setLang, t } from './lang.js';
import { calm, wave } from './motion.js';
import { hideEmail } from './secret.js';

const KEY = 'nova-me';
const THEMES = { dark: t('Dark'), light: t('Light'), space: t('Space'), sunset: t('Sunset'), forest: t('Forest'), ocean: t('Ocean') };
const root = document.documentElement;
const top = document.querySelector('.top');
const nav = top.querySelector('nav') ?? top.appendChild(Object.assign(document.createElement('nav'), { ariaLabel: t('Account') }));
const enter = nav.querySelector('[href="account.html"]');
const onAccountPage = document.getElementById('card') !== null;

const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};

/** Фото, а без него первая буква ника или почты. */
export function drawFace(face, { avatar, nick, email }) {
  face.replaceChildren(avatar ? el('img', { src: avatar, alt: '' }) : ([...(nick || email || '')][0] ?? '').toUpperCase());
}

const face = el('span', { className: 'face' });
const name = el('span', { className: 'name' });
const button = el('button', { type: 'button', className: 'who' }, face, name);
const title = el('b');
const email = el('small');
const item = (text, href) => el('a', { href, textContent: text, onclick: () => open(false) });
const swatches = el('div', { className: 'swatches' }, ...Object.entries(THEMES).map(([id, text]) => {
  const dot = el('i');
  dot.dataset.theme = id;
  const b = el('button', { type: 'button', title: text, ariaLabel: t('Theme: {0}', text), onclick: () => pickTheme(b, id) }, dot);
  b.dataset.id = id;
  return b;
}));
const leave = el('button', { type: 'button', className: 'leave', textContent: t('Sign out'), onclick: signOut });
const menu = el('div', { className: 'menu', id: 'account-menu', hidden: true },
  el('p', {}, title, email),
  item(t('Account settings'), 'account.html'),
  item(t('My data'), 'account.html#data'),
  item(t('Protection'), 'account.html#safety'),
  swatches, leave);
button.setAttribute('aria-controls', menu.id);
const box = el('div', { className: 'account', hidden: true }, button, menu);
nav.append(box);

// Анимации можно включить или выключить на любой странице, даже вопреки настройке системы.
const motion = el('button', { type: 'button', onclick: () => calm.choose(calm.matches) });
const nameMotion = () => { motion.textContent = calm.matches ? t('Turn animations on') : t('Turn animations off'); };
nameMotion();
calm.addEventListener('change', nameMotion);
document.querySelector('.foot span')?.after(motion);

/** Кнопки выбора языка. Они есть в шапке каждой страницы и в кабинете. */
export function langButtons(short = false) {
  const group = el('div', { className: short ? 'langs' : 'choice', role: 'group', ariaLabel: t('Site language') });
  group.append(...Object.entries(LANGS).map(([id, name]) => {
    const b = el('button', { type: 'button', lang: id, title: name, textContent: short ? id.toUpperCase() : name, onclick: () => setLang(id) });
    if (short) b.setAttribute('aria-label', name);
    b.setAttribute('aria-pressed', String(id === lang));
    return b;
  }));
  return group;
}
nav.append(langButtons(true));

function open(yes) {
  button.setAttribute('aria-expanded', String(yes));
  if (yes === !menu.hidden) return;
  menu.hidden = !yes;
  if (!yes) return;
  markTheme();
  if (!calm.matches) menu.animate([{ opacity: 0, translate: '0 -8px', scale: 0.97 }, { opacity: 1, translate: '0 0', scale: 1 }], { duration: 220, easing: 'cubic-bezier(.2, .7, .2, 1)' });
}
open(false);
button.addEventListener('click', () => open(menu.hidden));
document.addEventListener('pointerdown', (e) => { if (!box.contains(e.target)) open(false); });
box.addEventListener('focusout', (e) => { if (e.relatedTarget && !box.contains(e.relatedTarget)) open(false); });
box.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || menu.hidden) return;
  open(false);
  button.focus();
});

const markTheme = () => {
  for (const b of swatches.children) b.setAttribute('aria-pressed', String(b.dataset.id === root.dataset.theme));
};
function pickTheme(from, id) {
  if (id === root.dataset.theme) return;
  wave(from, () => {
    root.dataset.theme = id;
    try { localStorage.setItem('nova-theme', id); } catch { /* хранилище закрыто */ }
    markTheme();
    // На главной вместе с темой меняются звёзды и пример окна.
    dispatchEvent(new Event('nova-theme'));
  });
}

async function signOut() {
  leave.disabled = true;
  await mine('POST', '/auth/v1/logout?scope=local').catch(() => { /* сеанс закончится сам */ });
  leave.disabled = false;
  open(false);
  keep(null);
  if (onAccountPage) location.reload();
}

/** Запоминает профиль до закрытия вкладки, чтобы шапка не ждала сервер. */
export function remember(me) {
  try { storage().setItem(KEY, JSON.stringify(me)); } catch { /* покажем без запоминания */ }
  draw(me);
}
function draw(me) {
  drawFace(face, me);
  name.textContent = title.textContent = me.nick || t('Account');
  email.textContent = hideEmail(me.email);
  button.setAttribute('aria-label', t('Account: {0}', name.textContent));
  box.hidden = false;
  if (enter) enter.hidden = true;
}

addEventListener('nova-session', () => {
  if (signedIn()) return;
  try { sessionStorage.removeItem(KEY); localStorage.removeItem(KEY); } catch { /* хранилище закрыто */ }
  box.hidden = true;
  if (enter) enter.hidden = false;
});

if (signedIn()) {
  let me = null;
  try { me = JSON.parse(storage().getItem(KEY)); } catch { /* повреждённая запись */ }
  if (me) draw(me);
  // Страница аккаунта загружает профиль сама и передаёт его сюда.
  else if (!onAccountPage) {
    Promise.all([mine('GET', '/auth/v1/user'), mine('GET', '/nova/summary')])
      .then(([user, info]) => remember({ email: user.email, nick: info.nick, avatar: info.avatar }))
      .catch((e) => { if (e.status === 401) keep(null); });
  }
}
