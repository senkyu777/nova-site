// Письма и страницы, на которые ведут их ссылки. Сама Nova пока только на русском, поэтому ей отвечаем по-русски.

export const langOf = (req) => {
  if (['en', 'ru'].includes(req.query?.lang)) return req.query.lang;
  return req.headers.apikey || /^ru\b/i.test(req.headers['accept-language'] ?? '') ? 'ru' : 'en';
};
const day = (at, lang) => new Date(at).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const time = (at) => new Date(at).toISOString().slice(11, 16);
const country = (code, lang) => (code ? new Intl.DisplayNames(lang, { type: 'region' }).of(code) : '');

const CODE = {
  en: { login: 'Your Nova sign-in code', enable: 'Your code to turn on two-step sign-in for Nova', delete: 'Your code to delete your Nova account', reveal: 'Your code to view saved passwords in Nova' },
  ru: { login: 'Код для входа в Nova', enable: 'Код, чтобы включить двухэтапный вход в Nova', delete: 'Код, чтобы удалить аккаунт Nova', reveal: 'Код, чтобы посмотреть сохранённые пароли в Nova' },
};

/** Каждое письмо: [тема, текст]. */
export const LETTERS = {
  en: {
    signup: (link) => ['Confirm your email for Nova', `To finish signing up for Nova, open this link:\n\n${link}\n\nIt works for one hour. If you didn’t create an account, you can ignore this email.`],
    recovery: (link) => ['A new password for Nova', `To set a new password, open this link:\n\n${link}\n\nIt works for one hour. If you didn’t ask for this, ignore this email and your password will stay the same.`],
    code: (purpose, code) => [`${code} is your Nova code`, `${CODE.en[purpose]}: ${code}\n\nIt works for 10 minutes. Don’t share it with anyone. If you didn’t ask for it, change your password: someone else may know it.`],
    allow: (link) => ['Allow a sign-in to Nova?', `Someone entered your password in the Nova browser. If it was you, open the link, press “Allow”, then sign in to Nova again:\n\n${link}\n\nThe link works for 10 minutes. If it wasn’t you, don’t allow it, and change your password.`],
    removal: (at, page) => ['Your Nova account will be deleted', `Your Nova account and your data in the cloud will be deleted on ${day(at, 'en')}.\n\nIf you change your mind or didn’t ask for this, sign in and press “Keep my account”:\n${page}`],
    visit: ({ device, country: code, at }, page) => ['New sign-in to your Nova account', `Someone signed in to your account from a device we haven’t seen before.\n\nDevice: ${device}\nCountry: ${country(code, 'en') || 'unknown'}\nTime: ${day(at, 'en')}, ${time(at)} UTC\n\nIf it was you, there’s nothing to do. If not, close that session and change your password:\n${page}`],
  },
  ru: {
    signup: (link) => ['Подтвердите почту в Nova', `Чтобы закончить регистрацию в Nova, откройте ссылку:\n\n${link}\n\nОна действует час. Если вы не создавали аккаунт, ничего не делайте.`],
    recovery: (link) => ['Новый пароль для Nova', `Чтобы задать новый пароль, откройте ссылку:\n\n${link}\n\nОна действует час. Если вы об этом не просили, ничего не делайте: пароль останется прежним.`],
    code: (purpose, code) => [`${code} — код для Nova`, `${CODE.ru[purpose]}: ${code}\n\nОн действует 10 минут. Никому его не говорите. Если вы его не просили, смените пароль: его, возможно, узнал кто-то ещё.`],
    allow: (link) => ['Разрешить вход в Nova?', `Кто-то ввёл ваш пароль в браузере Nova. Если это вы, откройте ссылку, нажмите «Разрешить», а потом войдите в Nova ещё раз:\n\n${link}\n\nСсылка действует 10 минут. Если это не вы, ничего не разрешайте и смените пароль.`],
    removal: (at, page) => ['Аккаунт Nova будет удалён', `Ваш аккаунт Nova и данные в облаке будут удалены ${day(at, 'ru')}.\n\nЕсли вы передумали или этого не просили, войдите и нажмите «Оставить аккаунт»:\n${page}`],
    visit: ({ device, country: code, at }, page) => ['Новый вход в аккаунт Nova', `В ваш аккаунт вошли с устройства, которого мы раньше не видели.\n\nУстройство: ${device.replace('Nova browser', 'Браузер Nova').replace('Yandex Browser', 'Яндекс Браузер').replace('Unknown app', 'Неизвестная программа')}\nСтрана: ${country(code, 'ru') || 'неизвестна'}\nВремя: ${day(at, 'ru')}, ${time(at)} по UTC\n\nЕсли это вы, ничего делать не нужно. Если нет, закройте этот сеанс и смените пароль:\n${page}`],
  },
};

/** Страницы со ссылок: [заголовок, текст или кнопка]. */
const press = (text) => `<form method="post"><button>${text}</button></form>`;
export const PAGES = {
  en: {
    refused: ['You can’t sign in this way', '<p>Go back to the Nova site and try again.</p>'],
    missing: ['You can’t sign in this way', '<p>This sign-in method isn’t set up.</p>'],
    stale: ['This sign-in has expired', '<p>Go back and try again.</p>'],
    dead: ['This link no longer works', '<p>It has expired or was already used. Ask for a new one.</p>'],
    allow: ['Allow the sign-in?', `<p>Someone entered your password in the Nova browser. Allow it only if it was you.</p>${press('Allow')}`],
    allowed: ['Sign-in allowed', '<p>Go back to Nova and sign in again within 10 minutes.</p>'],
    signup: ['Confirm your email', press('Confirm')],
    recovery: ['New password', press('Continue')],
  },
  ru: {
    refused: ['Так войти нельзя', '<p>Вернитесь на сайт Nova и попробуйте ещё раз.</p>'],
    missing: ['Так войти нельзя', '<p>Этот способ входа не настроен.</p>'],
    stale: ['Вход устарел', '<p>Вернитесь и попробуйте ещё раз.</p>'],
    dead: ['Ссылка больше не действует', '<p>Она устарела или уже использована. Запросите новую.</p>'],
    allow: ['Разрешить вход?', `<p>Кто-то ввёл ваш пароль в браузере Nova. Разрешайте, только если это вы.</p>${press('Разрешить')}`],
    allowed: ['Вход разрешён', '<p>Вернитесь в Nova и войдите ещё раз в течение 10 минут.</p>'],
    signup: ['Подтвердите почту', press('Подтвердить')],
    recovery: ['Новый пароль', press('Продолжить')],
  },
};
