import { ApiError, keep, mine, open, signedIn } from './api.js';
import { ICONS, NAMES as SERVICES, comeBack, goTo } from './oauth.js';
import { shrink } from './picture.js';
import { drawFace, remember } from './header.js';
import { calm } from './motion.js';
import { byPassword, byRecovery, openByPassword, openByRecovery, pack, passwordKeys } from './crypto.js';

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
const email = (value = '') => field('Почта', 'email', { type: 'email', autocomplete: 'username', maxlength: 254, value });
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
  const slow = () => tell('Сервер просыпается. Первый раз это занимает до минуты');
  const el = h('form', {
    class: 'form',
    async onsubmit(e) {
      e.preventDefault();
      if (go.disabled) return;
      const values = Object.fromEntries(new FormData(el));
      go.disabled = true;
      go.textContent = 'Подождите…';
      tell('');
      addEventListener('nova-slow', slow);
      try {
        const text = await work(values);
        tell(text ?? '');
        if (text) el.reset();
      } catch (err) {
        tell(err instanceof ApiError || err instanceof Told ? err.message : 'Что-то пошло не так. Попробуйте ещё раз', true);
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
  if (a.length < MIN) throw new Told(`В пароле должно быть не меньше ${MIN} символов`);
  if (a !== b) throw new Told('Пароли не совпадают');
};
const vaultOf = async () => (await mine('GET', '/rest/v1/nova_vault?select=wrapped'))[0]?.wrapped ?? null;
const saveVault = (id, wrapped) => mine('PATCH', `/rest/v1/nova_vault?user_id=eq.${id}`, { wrapped });
const RECOVERY_HINT = 'Nova показывала его один раз, при первом входе в аккаунт';

// ---------- Google и Apple ----------

let services = null;
/** Сервисы, включённые на сервере. Форма не ждёт ответа: он может идти долго. */
const enabled = () => (services ??= open('GET', '/auth/v1/settings').then(
  (s) => Object.keys(SERVICES).filter((name) => s.external[name]),
  () => { services = null; return []; },
));
const serviceButton = (name, text, link = false) => {
  const el = h('button', { class: 'service', type: 'button', onclick: () => goTo(name, link) }, text);
  el.insertAdjacentHTML('afterbegin', ICONS[name]);
  return el;
};
function otherWays() {
  const box = h('div', { class: 'services', hidden: true });
  enabled().then((list) => {
    box.append(...list.map((name) => serviceButton(name, `Войти через ${SERVICES[name]}`)));
    box.hidden = !list.length;
  });
  return box;
}

/** Человек вернулся от сервиса: входим или привязываем. */
async function returned(reply) {
  show(false, h('p', { role: 'status' }, 'Завершаю вход…'));
  const saved = comeBack();
  let problem = reply.has('error') ? new ApiError(reply.get('error'), 400) : null;
  if (!problem && !saved) problem = new ApiError('flow_state_not_found', 400);
  const body = { auth_code: reply.get('code'), code_verifier: saved?.verifier };
  if (saved?.link && signedIn()) {
    if (!problem) await mine('POST', '/nova/link', body).catch((e) => { problem = e; });
    return cabinet(false, problem?.message);
  }
  try {
    if (problem) throw problem;
    keep(await open('POST', '/auth/v1/token?grant_type=pkce', body));
  } catch (e) {
    const text = e.code === 'user_already_exists' ? 'Аккаунт с этой почтой уже есть. Войдите в него по паролю и привяжите сервис в кабинете' : e.message;
    return signIn('', text);
  }
  return cabinet();
}

// ---------- Вход ----------

const code = () => field('Код из письма', 'code', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '\\s*\\d{3}\\s?\\d{3}\\s*', maxlength: 9, title: 'Шесть цифр', class: 'code' });

function askCode(mail, id) {
  const input = code();
  show(false, h('h1', {}, 'Введите код'), h('p', {}, `Письмо с кодом отправлено на ${mail}. Он действует 10 минут. Если письма нет, проверьте папку «Спам».`),
    form('Войти', async (v) => {
      keep(await open('POST', '/nova/mfa', { id, code: v.code }));
      await cabinet();
    }, [input]),
    h('div', { class: 'links' }, link('Вернуться ко входу', () => signIn(mail))));
  input.querySelector('input').focus();
}

function signIn(mail = '', problem = '') {
  history.replaceState(null, '', location.pathname);
  show(false, h('h1', {}, 'Вход в Nova'), problem ? h('p', { class: 'told bad', role: 'alert' }, problem) : null,
    form('Войти', async (v) => {
      const { auth } = await passwordKeys(v.email, v.password);
      const reply = await open('POST', '/auth/v1/token?grant_type=password', { email: v.email, password: auth, code: true });
      if (reply.mfa) return void askCode(v.email, reply.mfa);
      keep(reply);
      await cabinet();
    }, [email(mail), password('Пароль', 'password', false)]),
    otherWays(),
    h('div', { class: 'links' }, link('Создать аккаунт', () => signUp()), link('Забыли пароль?', () => forgot())));
}

function signUp() {
  show(false, h('h1', {}, 'Новый аккаунт'),
    h('p', {}, 'С ним закладки, пароли и темы появятся на всех ваших компьютерах с Nova.'),
    form('Создать аккаунт', async (v) => {
      same(v.password, v.again);
      const { auth } = await passwordKeys(v.email, v.password);
      const reply = await open('POST', '/auth/v1/signup', { email: v.email, password: auth });
      if (!reply.access_token) return void letter(v.email, 'Подтвердите почту', 'Откройте ссылку из письма, и аккаунт заработает.');
      keep(reply);
      await cabinet(true);
    }, [
      email(),
      password('Пароль', 'password', true, `Не меньше ${MIN} символов. Он же шифрует ваши данные, поэтому не используйте пароль от других сайтов.`),
      password('Пароль ещё раз', 'again', true),
    ]),
    otherWays(),
    h('div', { class: 'links' }, link('Уже есть аккаунт', () => signIn()), h('a', { href: 'privacy.html', class: 'link' }, 'Какие данные хранятся')));
}

const letter = (to, title, text) => show(false, h('h1', {}, title),
  h('p', {}, `Письмо отправлено на ${to}. ${text} Если его нет, проверьте папку «Спам».`),
  h('div', { class: 'links' }, link('Вернуться ко входу', () => signIn(to))));

async function forgot() {
  show(false, h('h1', {}, 'Забыли пароль?'),
    h('p', {}, 'Пришлём ссылку для нового. Чтобы сохранить данные в облаке, понадобится ключ восстановления.'),
    form('Прислать ссылку', async (v) => {
      await open('POST', '/auth/v1/recover', { email: v.email });
      letter(v.email, 'Проверьте почту', 'Если такой аккаунт есть, в письме будет ссылка для нового пароля.');
    }, [email()]),
    h('div', { class: 'links' }, link('Вернуться ко входу', () => signIn())));
}

// ---------- Новый пароль по ссылке из письма ----------

async function reset() {
  const [user, vault] = await Promise.all([mine('GET', '/auth/v1/user'), vaultOf()]);
  const erase = h('input', { type: 'checkbox', name: 'erase' });
  const key = field('Ключ восстановления', 'key', { type: 'text', autocomplete: 'off', spellcheck: 'false' }, RECOVERY_HINT);
  const input = key.querySelector('input');
  erase.addEventListener('change', () => { input.disabled = erase.checked; });
  show(false, h('h1', {}, 'Новый пароль'), h('p', {}, user.email),
    form('Сохранить пароль', async (v) => {
      same(v.password, v.again);
      const next = await passwordKeys(user.email, v.password);
      const setPassword = () => mine('PUT', '/auth/v1/user', { password: next.auth }).catch((e) => {
        // Пароль уже сохранился в прошлый раз, а связь оборвалась позже.
        if (e.code !== 'same_password') throw e;
      });
      if (vault && !v.erase) {
        const root = await openByRecovery(v.key, vault);
        if (!root) throw new Told('Ключ восстановления не подошёл');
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
      password('Новый пароль', 'password', true, `Не меньше ${MIN} символов`),
      password('Новый пароль ещё раз', 'again', true),
      ...(vault ? [key, h('label', { class: 'check' }, erase, 'Ключа нет: стереть данные в облаке. Nova загрузит их заново с компьютера, где вы вошли')] : []),
    ]));
}
async function eraseCloud(id) {
  await mine('DELETE', `/rest/v1/nova_items?user_id=eq.${id}`);
  await mine('DELETE', `/rest/v1/nova_vault?user_id=eq.${id}`);
}

// ---------- Кабинет ----------

const NAMES = { bookmark: 'Закладки', password: 'Пароли', theme: 'Свои темы', history: 'История' };
const size = (n) => (n < 1024 ** 2 ? `${Math.ceil(n / 1024)} КБ` : `${(n / 1024 ** 2).toFixed(1).replace('.', ',')} МБ`);

/** Аватарка, ник и почта. */
function profile(user, info) {
  const title = h('h1', {}, info.nick || user.email);
  const told = h('p', { class: 'told bad', role: 'alert', hidden: true });
  const face = h('span', { class: 'face' });
  const remove = link('Убрать фото', () => picture(null));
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
      told.textContent = e instanceof ApiError ? e.message : 'Не удалось открыть картинку. Подойдёт PNG, JPEG или WebP';
      told.hidden = false;
    }
    pick.classList.remove('busy');
  };
  const file = h('input', { type: 'file', accept: 'image/*', 'aria-label': 'Выбрать аватарку', onchange: () => {
    if (file.files[0]) picture(file.files[0]);
    file.value = '';
  } });
  const pick = h('label', { class: 'pick', title: 'Выбрать аватарку' }, file, face);
  draw();
  const nick = field('Ник', 'nick', { type: 'text', autocomplete: 'nickname', maxlength: 32, value: info.nick, required: false });
  const save = form('Сохранить', async (v) => {
    await mine('PUT', '/nova/profile', { nick: v.nick });
    info.nick = v.nick.trim();
    title.textContent = info.nick || user.email;
    draw();
    nick.querySelector('input').defaultValue = info.nick;
    return 'Ник сохранён';
  }, [nick]);
  save.classList.add('inline');
  return [
    h('div', { class: 'me' }, pick, h('div', {}, title, info.nick ? h('p', {}, user.email) : null, h('div', { class: 'links' }, link('Выбрать фото', () => file.click()), remove))),
    told, save,
  ];
}

/** Привязанные Google и Apple. */
function linkedPart(info) {
  const rows = h('div', { class: 'rows' });
  const part = h('section', { class: 'part', hidden: true }, h('h2', {}, 'Вход через сервисы'),
    h('p', {}, 'Привяжите аккаунт, чтобы входить без пароля на сайте и в Nova.'), rows);
  enabled().then((list) => {
    const names = Object.keys(SERVICES).filter((name) => list.includes(name) || name in info.linked);
    part.hidden = !names.length;
    rows.append(...names.map((name) => {
      if (!(name in info.linked)) return serviceButton(name, `Привязать ${SERVICES[name]}`, true);
      const row = h('div', { class: 'row' }, h('span', {}, h('b', {}, SERVICES[name]), info.linked[name]), link('Отвязать', async (e) => {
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
function twofaPart(user, info) {
  if (!info.password || (!info.mail && !info.twofa)) return null;
  const part = h('section', { class: 'part' });
  const draw = (...kids) => part.replaceChildren(h('h2', {}, 'Двухэтапный вход'), ...kids);
  const off = () => draw(h('p', {}, 'Включён. После пароля сайт просит код из письма, а Nova — разрешить вход по ссылке из письма.'),
    form('Выключить', async (v) => {
      const { auth } = await passwordKeys(user.email, v.password);
      await mine('POST', '/nova/twofa/off', { password: auth }).catch((e) => {
        throw e.code === 'invalid_credentials' ? new Told('Пароль не подошёл') : e;
      });
      on();
    }, [password('Пароль', 'password', false)]));
  const on = () => draw(h('p', {}, `Даже зная пароль, чужой человек не войдёт без письма, которое придёт на ${user.email}.`),
    form('Включить', async () => {
      const { id } = await mine('POST', '/nova/twofa', {});
      draw(h('p', {}, `Код отправлен на ${user.email}. Введите его, чтобы убедиться, что письма доходят.`),
        form('Подтвердить', async (v) => {
          await mine('PUT', '/nova/twofa', { id, code: v.code });
          off();
        }, [code()]),
        h('div', { class: 'links' }, link('Отмена', on)));
    }, []));
  (info.twofa ? off : on)();
  return part;
}

/** У вошедшего через Google или Apple пароля нет, но его можно задать. */
function firstPassword(user, vault) {
  return h('section', { class: 'part' }, h('h2', {}, 'Задать пароль'),
    h('p', {}, vault
      ? 'Тогда входить можно будет и по почте. Введите пароль шифрования, который вы придумали в Nova: он станет и паролем аккаунта.'
      : 'Тогда входить можно будет и по почте. Когда Nova попросит придумать пароль шифрования, введите этот же.'),
    form('Задать пароль', async (v) => {
      if (!vault) same(v.next, v.again);
      const next = await passwordKeys(user.email, v.next);
      if (vault && !(await openByPassword(next.wrap, vault))) throw new Told('Пароль шифрования не подошёл');
      await mine('PUT', '/auth/v1/user', { password: next.auth });
      await cabinet();
    }, vault
      ? [password('Пароль шифрования', 'next', false)]
      : [password('Новый пароль', 'next', true, `Не меньше ${MIN} символов`), password('Новый пароль ещё раз', 'again', true)]));
}

function changePassword(user) {
  return h('section', { class: 'part' }, h('h2', {}, 'Сменить пароль'),
      h('p', {}, 'Остальные устройства выйдут из аккаунта, на них нужно будет войти заново.'),
      form('Сменить пароль', async (v) => {
        same(v.next, v.again);
        const [old, next] = [await passwordKeys(user.email, v.current), await passwordKeys(user.email, v.next)];
        const vault = await vaultOf();
        const root = vault && (await openByPassword(old.wrap, vault));
        if (vault && !root) throw new Told('Текущий пароль не подошёл');
        // Пока пароль меняется, подходят оба: обрыв связи не закроет доступ к данным.
        if (root) await saveVault(user.id, await pack(root, [old.wrap, next.wrap], byRecovery(vault)));
        try {
          await mine('PUT', '/auth/v1/user', { password: next.auth, current_password: old.auth });
        } catch (e) {
          if (e.status && root) await saveVault(user.id, vault);
          throw e.code === 'invalid_credentials' ? new Told('Текущий пароль не подошёл') : e;
        }
        if (root) await saveVault(user.id, await pack(root, [next.wrap], byRecovery(vault)));
        return 'Пароль изменён';
      }, [password('Текущий пароль', 'current', false), password('Новый пароль', 'next', true), password('Новый пароль ещё раз', 'again', true)]));
}

async function cabinet(fresh = false, problem = '') {
  const [user, info] = await Promise.all([mine('GET', '/auth/v1/user'), mine('GET', '/nova/summary')]);
  const vault = info.password ? null : await vaultOf();
  const fact = (name, value) => h('div', {}, h('dt', {}, name), h('dd', {}, String(value)));
  const empty = !Object.keys(info.kinds).length;
  show(true, problem ? h('p', { class: 'told bad', role: 'alert' }, problem) : null, ...profile(user, info),
    h('section', { class: 'part', id: 'data' }, h('h2', {}, 'Синхронизация'),
      empty
        ? h('p', { class: fresh ? 'told' : '' }, `${fresh ? 'Аккаунт создан. ' : 'В облаке пока пусто. '}Теперь войдите в него в Nova: «Настройки», «Аккаунт». Она покажет ключ восстановления, сохраните его.`)
        : h('p', {}, 'Содержимое зашифровано. Здесь видно только количество записей, включая отметки об удалённых.'),
      h('dl', { class: 'facts' },
        ...(empty ? [] : Object.entries(NAMES).map(([k, name]) => fact(name, info.kinds[k] ?? 0))),
        fact('Занято', `${size(info.bytes)}`), fact('Открытых сеансов', info.sessions))),
    linkedPart(info),
    h('div', { id: 'safety' }, twofaPart(user, info), info.password ? changePassword(user) : firstPassword(user, vault)),
    h('section', { class: 'part' }, h('h2', {}, 'Сеансы'),
      h('div', { class: 'links' },
        link('Выйти здесь', async () => {
          await mine('POST', '/auth/v1/logout?scope=local').catch(() => {});
          keep(null);
          signIn(user.email);
        }),
        link('Выйти на остальных устройствах', async (e) => {
          const button = e.currentTarget;
          button.disabled = true;
          try {
            await mine('POST', '/auth/v1/logout?scope=others');
            await cabinet();
          } catch (err) {
            button.disabled = false;
            button.textContent = err.message;
          }
        }))),
    h('section', { class: 'part' }, h('h2', {}, 'Удалить аккаунт'),
      h('p', {}, 'Почта и всё, что лежит в облаке, исчезнет сразу и навсегда. Данные на ваших компьютерах останутся.'),
      form('Удалить аккаунт', async (v) => {
        const proof = info.password ? { password: (await passwordKeys(user.email, v.password)).auth } : {};
        await mine('POST', '/nova/delete', proof).catch((e) => {
          throw e.code === 'invalid_credentials' ? new Told('Пароль не подошёл') : e;
        });
        keep(null);
        show(false, h('h1', {}, 'Аккаунт удалён'), h('p', {}, 'Данные на ваших компьютерах остались.'), h('div', { class: 'links' }, h('a', { class: 'link', href: './' }, 'На главную')));
      }, [info.password
        ? password('Пароль', 'password', false)
        : h('label', { class: 'check' }, h('input', { type: 'checkbox', required: true }), 'Да, удалить аккаунт и данные в облаке')], true)));
}

// ---------- Начало ----------

async function begin() {
  const reply = new URLSearchParams(location.hash.slice(1));
  const answer = new URLSearchParams(location.search);
  const wantsNew = location.hash === '#new';
  // Пункты меню в шапке ведут сразу к нужному разделу.
  const place = ['#data', '#safety'].includes(location.hash) ? location.hash : null;
  if (location.hash || location.search) history.replaceState(null, '', location.pathname);
  if (reply.has('access_token')) keep(Object.fromEntries(reply));
  if (!answer.has('code') && !answer.has('error') && !signedIn()) return wantsNew ? signUp() : signIn();
  show(false, h('p', { role: 'status' }, 'Открываю аккаунт…'));
  try {
    if (answer.has('code') || answer.has('error')) await returned(answer);
    else await (reply.get('type') === 'recovery' ? reset() : cabinet(reply.get('type') === 'signup'));
    if (place) document.querySelector(place)?.scrollIntoView();
  } catch (e) {
    if (e.status === 401 || e.status === 400) {
      keep(null);
      return signIn();
    }
    show(false, h('h1', {}, 'Не удалось открыть аккаунт'), h('p', {}, e.message), h('div', { class: 'links' }, link('Попробовать ещё раз', begin)));
  }
}
begin();
