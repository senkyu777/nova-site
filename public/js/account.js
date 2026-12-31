import { ApiError, keep, mine, open, signedIn } from './api.js';
import { ICONS, NAMES as SERVICES, comeBack, goTo } from './oauth.js';
import { shrink } from './picture.js';
import { drawFace, langButtons, remember } from './header.js';
import { lang, locale, t } from './lang.js';
import { calm, slider } from './motion.js';
import { hideEmail, hideIp, secret, secretEmail } from './secret.js';
import { byPassword, byRecovery, newNickAuth, nickAuth, openByPassword, openByRecovery, pack, passwordKeys } from './crypto.js';

const card = document.getElementById('card');
const MIN = 10;

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v !== undefined) el.setAttribute(k, v);
  }
  el.append(...kids.filter((x) => x !== null));
  return el;
}
let count = 0;
function field(label, name, props, hint) {
  const id = `f${++count}`;
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    h('input', { id, name, required: true, ...props, ...(hint ? { 'aria-describedby': `${id}h` } : {}) }),
    hint ? h('small', { id: `${id}h` }, hint) : null);
}
const email = (value = '') => field(t('Email'), 'email', { type: 'email', autocomplete: 'username', maxlength: 254, value });
const nickname = (value = '') => field(t('Nickname'), 'nick', { type: 'text', autocomplete: 'nickname', minlength: 2, maxlength: 32, pattern: '[^@]*', title: t('Without the @ sign'), spellcheck: 'false', value }, t('2 to 32 characters. You can sign in with it instead of your email.'));
const password = (label, name, fresh, hint) => field(label, name, { type: 'password', autocomplete: fresh ? 'new-password' : 'current-password', ...(fresh ? { minlength: MIN } : {}) }, hint);
const link = (text, onclick) => h('button', { class: 'link', type: 'button', onclick }, text);

function show(wide, ...kids) {
  card.classList.toggle('wide', wide);
  card.replaceChildren(...kids.filter(Boolean));
  if (!calm.matches) card.animate([{ opacity: 0, translate: '0 14px' }, { opacity: 1, translate: '0 0' }], { duration: 420, easing: 'cubic-bezier(.2, .7, .2, 1)' });
}

/** Форма: пока идёт работа, кнопка ждёт, ошибка появляется под ней. */
function form(button, work, fields, danger = false) {
  const go = h('button', { class: `button${danger ? ' danger' : ''}` }, button);
  const told = h('p', { class: 'told', role: 'status', hidden: true });
  const tell = (text, bad = false) => {
    told.textContent = text;
    told.hidden = !text;
    told.classList.toggle('bad', bad);
  };
  const slow = () => tell(t('The server is waking up. The first time can take up to a minute'));
  const el = h('form', {
    class: 'form',
    async onsubmit(e) {
      e.preventDefault();
      if (go.disabled) return;
      const values = Object.fromEntries(new FormData(el));
      go.disabled = true;
      go.textContent = t('Please wait…');
      tell('');
      addEventListener('nova-slow', slow);
      try {
        const text = await work(values);
        tell(text ?? '');
        if (text) el.reset();
      } catch (err) {
        tell(err instanceof ApiError || err instanceof Told ? err.message : t('Something went wrong. Try again'), true);
        if (!(err instanceof ApiError || err instanceof Told)) console.error(err);
      } finally {
        removeEventListener('nova-slow', slow);
        go.disabled = false;
        go.textContent = button;
      }
    },
  }, ...fields, go, told);
  return el;
}
class Told extends Error {}
const same = (a, b) => {
  if (a.length < MIN) throw new Told(t('Your password needs at least {0} characters', MIN));
  if (a !== b) throw new Told(t('The passwords don’t match'));
};
const vaultOf = async () => (await mine('GET', '/rest/v1/nova_vault?select=wrapped'))[0]?.wrapped ?? null;
const saveVault = (id, wrapped) => mine('PATCH', `/rest/v1/nova_vault?user_id=eq.${id}`, { wrapped });
const RECOVERY_HINT = t('Nova showed it once, the first time you signed in');

// ---------- Google и Apple ----------

let services = null;
/** Сервисы, включённые на сервере. Форма не ждёт ответа: он может идти долго. */
const enabled = () => (services ??= open('GET', '/auth/v1/settings').then(
  (s) => Object.keys(SERVICES).filter((name) => s.external[name]),
  () => { services = null; return []; },
));
const serviceButton = (name, text, link = false) => {
  const el = h('button', { class: 'service', type: 'button', onclick: () => goTo(name, link, staying) }, text);
  el.insertAdjacentHTML('afterbegin', ICONS[name]);
  return el;
};
function otherWays() {
  const box = h('div', { class: 'services', hidden: true });
  enabled().then((list) => {
    box.append(...list.map((name) => serviceButton(name, t('Sign in with {0}', SERVICES[name]))));
    box.hidden = !list.length;
  });
  return box;
}

/** Человек вернулся от сервиса: входим или привязываем. */
async function returned(reply) {
  show(false, h('p', { role: 'status' }, t('Signing you in…')));
  const saved = comeBack();
  let created = false;
  let problem = reply.has('error') ? new ApiError(reply.get('error'), 400) : null;
  if (!problem && !saved) problem = new ApiError('flow_state_not_found', 400);
  const body = { auth_code: reply.get('code'), code_verifier: saved?.verifier };
  if (saved?.link && signedIn()) {
    tab = 'safety';
    if (!problem) await mine('POST', '/nova/link', body).catch((e) => { problem = e; });
    return cabinet(false, problem?.message);
  }
  try {
    if (problem) throw problem;
    const reply = await open('POST', '/auth/v1/token?grant_type=pkce', body);
    keep(reply, saved.stay === true);
    created = reply.created === true;
  } catch (e) {
    const text = e.code === 'user_already_exists' ? t('There’s already an account with this email. Sign in with your password and link the service in your account') : e.message;
    return signIn('', text);
  }
  return cabinet(created, '', created);
}

// ---------- Вход ----------

const code = () => field(t('Code from the email'), 'code', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '\\s*\\d{3}\\s?\\d{3}\\s*', maxlength: 9, title: t('Six digits'), class: 'code' });

/** Вошли по почте в аккаунт, где вход по нику ещё не готов: готовим его, пока пароль под рукой. */
async function readyNick(login, auth, pass) {
  if (!login.includes('@')) return;
  try {
    if ((await mine('GET', '/nova/summary')).byNick === 'once') await mine('POST', '/nova/by-nick', { password: auth, by_nick: await newNickAuth(pass) });
  } catch (e) { console.error(e); /* войти это не мешает, получится в следующий раз */ }
}

function askCode(login, id, ready) {
  const input = code();
  show(false, h('h1', {}, t('Enter the code')), h('p', {}, login.includes('@')
    ? t('We sent a code to {0}. It works for 10 minutes. If you don’t see the email, check your spam folder.', hideEmail(login))
    : t('We sent a code to your email. It works for 10 minutes. If you don’t see the email, check your spam folder.')),
    form(t('Sign in'), async (v) => {
      keep(await open('POST', '/nova/mfa', { id, code: v.code }), staying);
      await ready();
      await cabinet();
    }, [input]),
    h('div', { class: 'links' }, link(t('Back to sign-in'), () => signIn(login))));
  input.querySelector('input').focus();
}

let staying = false;
/** Галочка общая для входа по паролю, с кодом и через Google. */
const rememberMe = () => {
  const box = h('input', { type: 'checkbox', checked: staying, 'aria-describedby': 'stay-hint', onchange: () => { staying = box.checked; } });
  return h('div', {}, h('label', { class: 'check' }, box, t('Remember me')),
    h('small', { id: 'stay-hint', class: 'hint' }, t('You’ll stay signed in in this browser. Don’t use this on a shared computer')));
};

function signIn(known = '', problem = '') {
  history.replaceState(null, '', location.pathname);
  show(false, h('h1', {}, t('Sign in to Nova')), problem ? h('p', { class: 'told bad', role: 'alert' }, problem) : null,
    form(t('Sign in'), async (v) => {
      const login = v.login.trim();
      const isEmail = login.includes('@');
      const auth = isEmail
        ? (await passwordKeys(login, v.password)).auth
        : await nickAuth((await open('POST', '/nova/salt', { nick: login })).salt, v.password);
      const reply = await open('POST', '/auth/v1/token?grant_type=password', { [isEmail ? 'email' : 'nick']: login, password: auth, code: true }).catch((e) => {
        throw e.code === 'invalid_credentials' && !isEmail ? new Told(t('Wrong nickname or password')) : e;
      });
      const ready = () => readyNick(login, auth, v.password);
      if (reply.mfa) return void askCode(login, reply.mfa, ready);
      keep(reply, staying);
      await ready();
      await cabinet();
    }, [field(t('Email or nickname'), 'login', { type: 'text', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', maxlength: 254, value: known }), password(t('Password'), 'password', false), rememberMe()]),
    otherWays(),
    h('div', { class: 'links' }, link(t('Create an account'), () => signUp()), link(t('Forgot your password?'), () => forgot())));
}

function signUp() {
  show(false, h('h1', {}, t('New account')),
    h('p', {}, t('It brings your bookmarks, passwords and themes to every computer where you use Nova.')),
    form(t('Create an account'), async (v) => {
      same(v.password, v.again);
      const { auth } = await passwordKeys(v.email, v.password);
      const reply = await open('POST', '/auth/v1/signup', { email: v.email, password: auth, nick: v.nick, by_nick: await newNickAuth(v.password) });
      if (!reply.access_token) return void letter(v.email, t('Confirm your email'), t('Open the link in the email and your account is ready.'));
      keep(reply, false);
      await cabinet(true);
    }, [
      nickname(),
      email(),
      password(t('Password'), 'password', true, t('At least {0} characters. It also encrypts your data, so don’t reuse a password from another site.', MIN)),
      password(t('Repeat the password'), 'again', true),
    ]),
    otherWays(),
    h('div', { class: 'links' }, link(t('I already have an account'), () => signIn()), h('a', { href: 'privacy.html', class: 'link' }, t('What data is stored'))));
}

const letter = (to, title, text) => show(false, h('h1', {}, title),
  h('p', {}, t('We sent an email to {0}. {1} If you don’t see it, check your spam folder.', to, text)),
  h('div', { class: 'links' }, link(t('Back to sign-in'), () => signIn(to))));

async function forgot() {
  show(false, h('h1', {}, t('Forgot your password?')),
    h('p', {}, t('We’ll send you a link to set a new one. To keep your cloud data, you’ll need your recovery key.')),
    form(t('Send the link'), async (v) => {
      await open('POST', '/auth/v1/recover', { email: v.email });
      letter(v.email, t('Check your email'), t('If that account exists, the email has a link to set a new password.'));
    }, [email()]),
    h('div', { class: 'links' }, link(t('Back to sign-in'), () => signIn())));
}

// ---------- Новый пароль по ссылке из письма ----------

async function reset() {
  const [user, vault] = await Promise.all([mine('GET', '/auth/v1/user'), vaultOf()]);
  const erase = h('input', { type: 'checkbox', name: 'erase' });
  const key = field(t('Recovery key'), 'key', { type: 'text', autocomplete: 'off', spellcheck: 'false' }, RECOVERY_HINT);
  const input = key.querySelector('input');
  erase.addEventListener('change', () => { input.disabled = erase.checked; });
  show(false, h('h1', {}, t('New password')), h('p', {}, user.email),
    form(t('Save password'), async (v) => {
      same(v.password, v.again);
      const next = await passwordKeys(user.email, v.password);
      const byNick = await newNickAuth(v.password);
      const setPassword = () => mine('PUT', '/auth/v1/user', { password: next.auth, by_nick: byNick }).catch((e) => {
        // Пароль уже сохранился в прошлый раз, а связь оборвалась позже.
        if (e.code !== 'same_password') throw e;
      });
      if (vault && !v.erase) {
        const root = await openByRecovery(v.key, vault);
        if (!root) throw new Told(t('That recovery key didn’t work'));
        // Сначала ключ данных, потом пароль: обрыв посередине не закроет доступ.
        const wrapped = await pack(root, [next.wrap], byRecovery(vault));
        await saveVault(user.id, [...byPassword(vault), ...wrapped]);
        await setPassword();
        await saveVault(user.id, wrapped);
      } else {
        await setPassword();
        if (vault) await eraseCloud(user.id);
      }
      await cabinet();
    }, [
      password(t('New password'), 'password', true, t('At least {0} characters', MIN)),
      password(t('Repeat the new password'), 'again', true),
      ...(vault ? [key, h('label', { class: 'check' }, erase, t('I don’t have the key: erase my cloud data. Nova will upload it again from a computer where you’re signed in'))] : []),
    ]));
}
async function eraseCloud(id) {
  await mine('DELETE', `/rest/v1/nova_items?user_id=eq.${id}`);
  await mine('DELETE', `/rest/v1/nova_vault?user_id=eq.${id}`);
}

// ---------- Кабинет ----------

const NAMES = { bookmark: t('Bookmarks'), password: t('Passwords'), theme: t('Your own themes'), history: t('History') };
const size = (n) => (n < 1024 ** 2 ? t('{0} KB', Math.ceil(n / 1024)) : t('{0} MB', (n / 1024 ** 2).toLocaleString(locale, { maximumFractionDigits: 1 })));

/** Раздел, который раскрывается по нажатию. */
const fold = (title, about, ...kids) => h('details', { class: 'part' }, h('summary', {}, h('h2', {}, title), h('p', {}, about)), ...kids);

/** Аватарка, ник и почта. */
function profile(user, info) {
  const title = h('h1', {}, info.nick || t('Your account'));
  const told = h('p', { class: 'told bad', role: 'alert', hidden: true });
  const face = h('span', { class: 'face' });
  const remove = link(t('Remove photo'), () => picture(null));
  const draw = () => {
    const me = { email: user.email, nick: info.nick, avatar: info.avatar };
    drawFace(face, me);
    remember(me);
    remove.hidden = !info.avatar;
  };
  const picture = async (avatar) => {
    told.hidden = true;
    pick.classList.add('busy');
    try {
      const data = avatar && (await shrink(avatar));
      await mine('PUT', '/nova/profile', { avatar: data });
      info.avatar = data ?? '';
      draw();
    } catch (e) {
      told.textContent = e instanceof ApiError ? e.message : t('Couldn’t open the picture. Use PNG, JPEG or WebP');
      told.hidden = false;
    }
    pick.classList.remove('busy');
  };
  const file = h('input', { type: 'file', accept: 'image/*', 'aria-label': t('Choose a picture'), onchange: () => {
    if (file.files[0]) picture(file.files[0]);
    file.value = '';
  } });
  const pick = h('label', { class: 'pick', title: t('Choose a picture') }, file, face);
  draw();
  const nick = nickname(info.nick);
  const hints = {
    on: t('2 to 32 characters. You can sign in with it instead of your email.'),
    once: t('To sign in with your nickname, first sign out and sign in once with your email.'),
    password: t('To sign in with your nickname, set a password under Protection.'),
    taken: t('Someone else already uses this nickname to sign in. Choose another one.'),
  };
  const hint = () => { nick.querySelector('small').textContent = hints[info.byNick] ?? hints.on; };
  hint();
  const save = form(t('Save'), async (v) => {
    await mine('PUT', '/nova/profile', { nick: v.nick });
    info.nick = v.nick.trim();
    if (info.byNick === 'taken') info.byNick = 'on';
    hint();
    title.textContent = info.nick || t('Your account');
    draw();
    nick.querySelector('input').defaultValue = info.nick;
    return t('Nickname saved');
  }, [nick]);
  save.classList.add('inline');
  const badge = h('span', { class: 'badge', hidden: !info.twofa }, t('Protected'));
  return {
    head: h('div', { class: 'me' }, pick, h('div', {}, h('div', { class: 'called' }, title, badge), secretEmail(user.email))),
    panel: h('section', { class: 'part' }, h('h2', {}, t('How you appear')), h('p', {}, t('Your nickname and photo appear at the top of the site.')),
      h('div', { class: 'links' }, link(t('Choose a photo'), () => file.click()), remove), told, save),
    language: h('section', { class: 'part' }, h('h2', {}, t('Site language')), langButtons()),
    safe: (on) => { badge.hidden = !on; },
  };
}

/** Привязанные Google и Apple. */
function linkedPart(info) {
  const rows = h('div', { class: 'rows' });
  const part = h('section', { class: 'part', hidden: true }, h('h2', {}, t('Linked services')),
    h('p', {}, t('Link an account to sign in without a password, here and in Nova.')), rows);
  enabled().then((list) => {
    const names = Object.keys(SERVICES).filter((name) => list.includes(name) || name in info.linked);
    part.hidden = !names.length;
    rows.append(...names.map((name) => {
      if (!(name in info.linked)) return serviceButton(name, t('Link {0}', SERVICES[name]), true);
      const row = h('div', { class: 'row' }, h('span', {}, h('b', {}, SERVICES[name]), secretEmail(info.linked[name])), link(t('Unlink'), async (e) => {
        const button = e.currentTarget;
        button.disabled = true;
        try {
          await mine('DELETE', `/nova/link?provider=${name}`);
          await cabinet();
        } catch (err) {
          button.disabled = false;
          row.append(h('p', { class: 'told bad', role: 'alert' }, err.message));
        }
      }));
      row.insertAdjacentHTML('afterbegin', ICONS[name]);
      return row;
    }));
  });
  return part;
}

/** Код из письма при входе по паролю. */
function twofaPart(user, info, safe) {
  if (!info.mail && !info.twofa) return null;
  const part = h('section', { class: 'part' });
  const draw = (on, ...kids) => {
    part.classList.toggle('safe', on);
    safe(on);
    part.replaceChildren(h('div', { class: 'called' }, h('h2', {}, t('Two-step sign-in')), h('span', { class: `badge${on ? '' : ' off'}` }, on ? t('On') : t('Off'))), ...kids);
  };
  if (!info.password) {
    draw(false, h('p', {}, t('It protects signing in with a password, and you don’t have one yet. Google itself protects signing in with Google.')));
    return part;
  }
  const off = () => draw(true, h('p', {}, t('After your password, the site asks for a code from an email, and Nova asks you to allow the sign-in with an emailed link.')),
    h('details', { class: 'quiet' }, h('summary', {}, t('Turn off')), form(t('Turn off'), async (v) => {
      const { auth } = await passwordKeys(user.email, v.password);
      await mine('POST', '/nova/twofa/off', { password: auth }).catch((e) => {
        throw e.code === 'invalid_credentials' ? new Told(t('That password didn’t work')) : e;
      });
      on();
    }, [password(t('Password'), 'password', false)])));
  const on = () => draw(false, h('p', {}, t('Even someone who knows your password can’t get in without the email sent to {0}.', hideEmail(user.email))),
    form(t('Turn on'), async () => {
      const { id } = await mine('POST', '/nova/twofa', {});
      draw(false, h('p', {}, t('We sent a code to {0}. Enter it to make sure our emails reach you.', hideEmail(user.email))),
        form(t('Confirm'), async (v) => {
          await mine('PUT', '/nova/twofa', { id, code: v.code });
          off();
        }, [code()]),
        h('div', { class: 'links' }, link(t('Cancel'), on)));
    }, []));
  (info.twofa ? off : on)();
  return part;
}

/** У вошедшего через Google или Apple пароля нет, но его можно задать. */
function firstPassword(user, vault) {
  return h('section', { class: 'part' }, h('h2', {}, t('Set a password')),
    h('p', {}, vault
      ? t('Then you can also sign in with your email. Enter the encryption password you chose in Nova: it becomes your account password too.')
      : t('Then you can also sign in with your email. When Nova asks you to choose an encryption password, enter this same one.')),
    form(t('Set a password'), async (v) => {
      if (!vault) same(v.next, v.again);
      const next = await passwordKeys(user.email, v.next);
      if (vault && !(await openByPassword(next.wrap, vault))) throw new Told(t('That encryption password didn’t work'));
      await mine('PUT', '/auth/v1/user', { password: next.auth, by_nick: await newNickAuth(v.next) });
      await cabinet();
    }, vault
      ? [password(t('Encryption password'), 'next', false)]
      : [password(t('New password'), 'next', true, t('At least {0} characters', MIN)), password(t('Repeat the new password'), 'again', true)]));
}

function changePassword(user) {
  return fold(t('Change password'), t('Your other devices will be signed out, and you’ll need to sign in on them again.'),
      form(t('Change password'), async (v) => {
        same(v.next, v.again);
        const [old, next] = [await passwordKeys(user.email, v.current), await passwordKeys(user.email, v.next)];
        const byNick = await newNickAuth(v.next);
        const vault = await vaultOf();
        const root = vault && (await openByPassword(old.wrap, vault));
        if (vault && !root) throw new Told(t('That current password didn’t work'));
        // Пока пароль меняется, подходят оба: обрыв связи не закроет доступ к данным.
        if (root) await saveVault(user.id, await pack(root, [old.wrap, next.wrap], byRecovery(vault)));
        try {
          await mine('PUT', '/auth/v1/user', { password: next.auth, current_password: old.auth, by_nick: byNick });
        } catch (e) {
          if (e.status && root) await saveVault(user.id, vault);
          throw e.code === 'invalid_credentials' ? new Told(t('That current password didn’t work')) : e;
        }
        if (root) await saveVault(user.id, await pack(root, [next.wrap], byRecovery(vault)));
        return t('Password changed');
      }, [password(t('Current password'), 'current', false), password(t('New password'), 'next', true), password(t('Repeat the new password'), 'again', true)]));
}

const TABS = { profile: t('Profile'), safety: t('Protection'), data: t('Data'), account: t('Account') };
let tab = 'profile';
/** Вкладки кабинета. Выбранная сохраняется, когда кабинет рисуется заново. */
function tabs(panels) {
  const buttons = Object.entries(TABS).map(([id, name]) => h('button', { type: 'button', 'data-tab': id, 'aria-controls': id, onclick: () => pick(id) }, name));
  const bar = h('div', { class: 'choice sections', role: 'group', 'aria-label': t('Account sections') }, ...buttons);
  const boxes = Object.entries(panels).map(([id, kids]) => h('div', { class: 'panel', id }, ...kids));
  const pick = (id, still = false) => {
    tab = id;
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.tab === id));
    for (const box of boxes) {
      box.hidden = box.id !== id;
      if (!box.hidden && !still && !calm.matches) box.animate([{ opacity: 0, translate: '0 10px' }, { opacity: 1, translate: '0 0' }], { duration: 300, easing: 'cubic-bezier(.2, .7, .2, 1)' });
    }
  };
  pick(tab, true);
  slider(bar, 'aria-pressed');
  return [bar, ...boxes];
}
// Пункты меню в шапке открывают вкладку и тогда, когда кабинет уже открыт.
addEventListener('hashchange', () => {
  const id = location.hash.slice(1);
  if (!Object.hasOwn(TABS, id)) return;
  history.replaceState(null, '', location.pathname);
  card.querySelector(`[data-tab="${id}"]`)?.click();
});

const when = (ms) => {
  const date = new Date(ms);
  const day = (d) => d.toLocaleDateString(locale, { day: 'numeric', month: 'long', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
  const name = day(date) === day(new Date()) ? t('today') : day(date) === day(new Date(Date.now() - 864e5)) ? t('yesterday') : day(date);
  return t('{0} at {1}', name, date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }));
};
const countryName = (code) => {
  try {
    return code ? new Intl.DisplayNames(lang, { type: 'region' }).of(code) : t('Country unknown');
  } catch {
    return t('Country unknown');
  }
};

/** Кто сейчас в аккаунте: устройство, страна, время и скрытый адрес. */
function sessionsPart(user, list) {
  const row = (s) => {
    const known = Boolean(s.device);
    const facts = h('span', {}, h('b', {}, s.device?.split(', ').map((x) => t(x)).join(', ') ?? t('Signed in before this list existed')),
      known ? `${countryName(s.country)}. ${s.at ? t('Signed in {0}', when(s.at)) : t('Sign-in time unknown')}` : t('Details will appear when the device connects again'),
      known && !s.current && s.seen - s.at > 60_000 ? h('small', {}, t('Last seen {0}', when(s.seen))) : null,
      s.ip ? secret(s.ip, hideIp(s.ip), t('IP address')) : null);
    return h('div', { class: 'row visit' }, facts, s.current
      ? h('span', { class: 'badge' }, t('This session'))
      : link(t('Close'), async (e) => {
        const button = e.currentTarget;
        button.disabled = true;
        try {
          await mine('DELETE', `/nova/sessions?id=${encodeURIComponent(s.id)}`);
          await cabinet();
        } catch (err) {
          button.disabled = false;
          button.textContent = err.message;
        }
      }));
  };
  return h('section', { class: 'part' }, h('h2', {}, t('Sessions')),
    h('p', {}, t('Where your account is open. These details are encrypted in the database. The country comes from the network address, so with a VPN it will be different.')),
    h('div', { class: 'rows' }, ...list.map(row)),
    h('div', { class: 'links' },
      link(t('Sign out here'), async () => {
        await mine('POST', '/auth/v1/logout?scope=local').catch(() => {});
        keep(null);
        signIn(user.email);
      }),
      list.length < 2 ? null : link(t('Sign out on other devices'), async (e) => {
        const button = e.currentTarget;
        button.disabled = true;
        try {
          await mine('POST', '/auth/v1/logout?scope=others');
          await cabinet();
        } catch (err) {
          button.disabled = false;
          button.textContent = err.message;
        }
      })));
}

const leaving = async () => {
  await cabinet();
  scrollTo({ top: 0 }); // срок и кнопка отмены вверху страницы
};
const stay = () => form(t('Keep my account'), async () => {
  await mine('DELETE', '/nova/delete');
  await cabinet();
}, []);

/** Удаление в три шага: пароль, код из письма и неделя, чтобы передумать. */
function removalPart(user, info) {
  if (info.deleteAt) return null; // об этом говорит полоса над кабинетом
  const steps = [info.password ? t('Enter your password') : t('Confirm that you understand'), ...(info.mail ? [t('Enter the code from the email')] : []), t('You can get the account back for a week, then your cloud data is erased for good')];
  const list = h('ol', { class: 'steps' }, ...steps.map((text) => h('li', {}, text)));
  const mark = (n) => [...list.children].forEach((li, i) => {
    li.classList.toggle('done', i < n);
    if (i === n) li.setAttribute('aria-current', 'step');
    else li.removeAttribute('aria-current');
  });
  const body = h('div');
  const first = () => {
    mark(0);
    body.replaceChildren(form(info.mail ? t('Send me a code') : t('Delete in a week'), async (v) => {
      const proof = info.password ? { password: (await passwordKeys(user.email, v.password)).auth } : {};
      const reply = await mine('POST', '/nova/delete', proof).catch((e) => {
        throw e.code === 'invalid_credentials' ? new Told(t('That password didn’t work')) : e;
      });
      if (!reply.id) return leaving();
      mark(1);
      body.replaceChildren(
        h('p', {}, t('We sent a code to {0}.', hideEmail(user.email))),
        form(t('Delete in a week'), async (c) => {
          await mine('PUT', '/nova/delete', { id: reply.id, code: c.code });
          await leaving();
        }, [code()], true),
        h('div', { class: 'links' }, link(t('Cancel'), first)));
      body.querySelector('input').focus();
    }, [info.password
      ? password(t('Password'), 'password', false)
      : h('label', { class: 'check' }, h('input', { type: 'checkbox', required: true }), t('Yes, delete my account and cloud data'))], true));
  };
  first();
  return fold(t('Delete account'), t('The data on your computers stays.'), list, body);
}

/** Без ника в кабинет не попасть. suggested: имя из Google, его можно оставить или сменить. */
function askNick(suggested, next) {
  const input = nickname(suggested);
  show(false, h('h1', {}, t('Choose a nickname')), h('p', {}, t('It appears at the top of the site and in Nova. You can change it later.')),
    form(t('Continue'), async (v) => {
      await mine('PUT', '/nova/profile', { nick: v.nick });
      await next();
    }, [input]));
  input.querySelector('input').focus();
}

async function cabinet(fresh = false, problem = '', naming = false) {
  const [user, info, visits] = await Promise.all([mine('GET', '/auth/v1/user'), mine('GET', '/nova/summary'), mine('GET', '/nova/sessions')]);
  if (naming || (!info.nick && !info.deleteAt)) return askNick(info.nick, () => cabinet(fresh, problem));
  const vault = info.password ? null : await vaultOf();
  const fact = (name, value) => h('div', {}, h('dt', {}, name), h('dd', {}, String(value)));
  const empty = !Object.keys(info.kinds).length;
  const me = profile(user, info);
  if (fresh) tab = 'data';
  const data = h('section', { class: 'part' }, h('h2', {}, t('Sync')),
      empty
        ? h('p', { class: fresh ? 'told' : '' }, fresh
          ? t('Your account is ready. Now sign in to it in Nova: «Настройки» (Settings), «Аккаунт» (Account). Nova will show you a recovery key. Save it.')
          : t('Nothing in the cloud yet. Sign in to your account in Nova: «Настройки» (Settings), «Аккаунт» (Account). Nova will show you a recovery key. Save it.'))
        : h('p', {}, t('The contents are encrypted. This only shows how many entries there are, including marks for deleted ones.')),
      h('dl', { class: 'facts' },
        ...(empty ? [] : Object.entries(NAMES).map(([k, name]) => fact(name, info.kinds[k] ?? 0))),
        fact(t('Space used'), `${size(info.bytes)}`)));
  show(true, problem ? h('p', { class: 'told bad', role: 'alert' }, problem) : null,
    info.deleteAt ? h('section', { class: 'part leaving', role: 'status' }, h('h2', {}, t('Your account will be deleted {0}', when(info.deleteAt))), h('p', {}, t('Until then everything works as usual, and you can change your mind.')), stay()) : null,
    me.head, ...tabs({
    profile: [me.panel, me.language],
    safety: [twofaPart(user, info, me.safe), linkedPart(info), info.password ? changePassword(user) : firstPassword(user, vault)],
    data: [data],
    account: [sessionsPart(user, visits), removalPart(user, info)].filter(Boolean),
  }));
}

// ---------- Начало ----------

// В соседней вкладке вышли из запомненного аккаунта.
addEventListener('nova-left', () => signIn());

async function begin() {
  const reply = new URLSearchParams(location.hash.slice(1));
  const answer = new URLSearchParams(location.search);
  const wantsNew = location.hash === '#new';
  // Пункты меню в шапке ведут сразу к нужному разделу.
  if (Object.hasOwn(TABS, location.hash.slice(1))) tab = location.hash.slice(1);
  if (location.hash || location.search) history.replaceState(null, '', location.pathname);
  if (reply.has('access_token')) keep(Object.fromEntries(reply), false);
  if (!answer.has('code') && !answer.has('error') && !signedIn()) return wantsNew ? signUp() : signIn();
  show(false, h('p', { role: 'status' }, t('Opening your account…')));
  try {
    if (answer.has('code') || answer.has('error')) await returned(answer);
    else await (reply.get('type') === 'recovery' ? reset() : cabinet(reply.get('type') === 'signup'));
  } catch (e) {
    if (e.status === 401 || e.status === 400) {
      keep(null);
      return signIn();
    }
    show(false, h('h1', {}, t('Couldn’t open your account')), h('p', {}, e.message), h('div', { class: 'links' }, link(t('Try again'), begin)));
  }
}
begin();
