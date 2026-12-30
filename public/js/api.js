import { API } from './config.js';

const TEXTS = {
  invalid_credentials: 'Неверная почта или пароль',
  email_not_confirmed: 'Сначала подтвердите почту по ссылке из письма',
  user_already_exists: 'Аккаунт с этой почтой уже есть. Войдите в него',
  email_address_invalid: 'Проверьте адрес почты',
  same_password: 'Новый пароль совпадает со старым',
  over_request_rate_limit: 'Слишком много попыток. Подождите 15 минут',
  over_email_send_rate_limit: 'Письма отправлялись слишком часто. Попробуйте через час',
  mail_disabled: 'Сброс пароля по почте пока не настроен',
};

export class ApiError extends Error {
  constructor(code, status) {
    super(TEXTS[code] ?? (status ? 'Сервер ответил ошибкой. Попробуйте ещё раз' : 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз'));
    this.code = code;
    this.status = status;
  }
}

// Сеанс живёт, пока открыта вкладка: на чужом компьютере он не останется.
const KEY = 'nova-session';
let session = null;
try { session = JSON.parse(sessionStorage.getItem(KEY)); } catch { /* повреждённая запись */ }
export const signedIn = () => session !== null;
export function keep(s) {
  session = s && { access: s.access_token, refresh: s.refresh_token };
  try {
    if (session) sessionStorage.setItem(KEY, JSON.stringify(session));
    else sessionStorage.removeItem(KEY);
  } catch { /* вход продержится до обновления страницы */ }
}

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
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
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
