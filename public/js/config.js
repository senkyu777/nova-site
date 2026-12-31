// Адрес сайта для людей и адрес сервера аккаунтов. Это один и тот же сервер.
const SITE = 'https://nova-browser.site';
const SERVER = 'https://nova-browser-api.onrender.com';

const together = ['localhost', '127.0.0.1'].includes(location.hostname) || [SITE, SERVER].includes(location.origin);
export const API = together ? '' : SERVER;
export const RELEASES = 'senkyu777/nova-browser';
