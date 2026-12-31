import { API } from './config.js';
import { lang, t } from './lang.js';

const TEXTS = {
  invalid_credentials: t('Wrong email or password'),
  email_not_confirmed: t('First confirm your email with the link we sent you'),
  user_already_exists: t('There’s already an account with this email. Sign in to it'),
  email_address_invalid: t('Check the email address'),
  same_password: t('The new password is the same as the old one'),
  over_request_rate_limit: t('Too many attempts. Wait 15 minutes'),
  over_email_send_rate_limit: t('Too many emails were sent. Try again in an hour'),
  mail_disabled: t('Email isn’t set up on the server yet'),
  code_wrong: t('That code didn’t work. Check the digits in the email'),
  code_expired: t('That code has expired. Ask for a new one'),
  nick_long: t('A nickname can be up to 32 characters'),
  nick_invalid: t('A nickname needs 2 to 32 characters, without the @ sign'),
  nick_taken: t('This nickname is taken. Choose another one'),
  nick_unknown: t('Can’t sign in with this nickname. Check it or sign in with your email'),
  bad_picture: t('Use a PNG, JPEG or WebP picture'),
  last_login: t('This is your only way to sign in. Set a password first'),
  identity_taken: t('This profile is already linked to another Nova account'),
  flow_state_not_found: t('This sign-in has expired. Try again'),
  provider_email_needs_verification: t('The service hasn’t confirmed your email'),
  access_denied: t('Sign-in cancelled'),
};

export class ApiError extends Error {
  constructor(code, status) {
    super(TEXTS[code] ?? (status ? t('The server returned an error. Try again') : t('Can’t reach the server. Check your internet connection and try again')));
    this.code = code;
    this.status = status;
  }
}

// Сеанс живёт, пока открыта вкладка: на чужом компьютере он не останется.
// С галочкой «Запомнить меня» он лежит в localStorage и переживает закрытие браузера.
const KEY = 'nova-session';
let session = null;
let stays = false;
const read = (store) => {
  try { return JSON.parse(store().getItem(KEY)); } catch { return null; /* хранилище закрыто или запись повреждена */ }
};
session = read(() => sessionStorage);
if (!session) {
  session = read(() => localStorage);
  stays = session !== null;
}
/** Хранилище этого сеанса: рядом с ним лежит и профиль для шапки. */
export const storage = () => (stays ? localStorage : sessionStorage);
export const signedIn = () => session !== null;
/** remember не указан: сеанс продолжается там же, где лежал. */
export function keep(s, remember = stays) {
  session = s && { access: s.access_token, refresh: s.refresh_token };
  try {
    if (!session || remember !== stays) {
      sessionStorage.removeItem(KEY);
      localStorage.removeItem(KEY);
    }
    stays = Boolean(session) && remember;
    if (session) storage().setItem(KEY, JSON.stringify(session));
  } catch { /* вход продержится до обновления страницы */ }
  dispatchEvent(new Event('nova-session'));
}

// Запомненный сеанс общий для всех вкладок: выход и новый токен приходят из соседней.
globalThis.addEventListener?.('storage', (e) => {
  if (!stays || (e.key !== KEY && e.key !== null)) return;
  session = read(() => localStorage);
  if (session) return;
  stays = false;
  dispatchEvent(new Event('nova-session'));
  dispatchEvent(new Event('nova-left'));
});

async function send(method, path, body, token) {
  // Бесплатный сервер засыпает без посетителей, первый ответ может идти около минуты.
  const slow = setTimeout(() => dispatchEvent(new Event('nova-slow')), 4000);
  let res;
  let text;
  try {
    res = await fetch(API + path, {
      method,
      cache: 'no-store',
      signal: AbortSignal.timeout(100_000),
      headers: { 'accept-language': lang, ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    text = await res.text();
  } catch {
    throw new ApiError('network', 0);
  } finally {
    clearTimeout(slow);
  }
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* страница ошибки хостинга */ }
  if (!res.ok) throw new ApiError(data?.error_code ?? '', res.status);
  return data;
}

export const open = (method, path, body) => send(method, path, body);

/** Запрос от имени человека. Устаревший токен обновляется сам. */
export async function mine(method, path, body) {
  try {
    return await send(method, path, body, session?.access);
  } catch (e) {
    if (e.status !== 401 || !session?.refresh) throw e;
  }
  try {
    keep(await send('POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: session.refresh }));
  } catch (e) {
    if (e.status === 400) keep(null);
    throw e;
  }
  return send(method, path, body, session.access);
}
