// Адрес сервера аккаунтов. Если Render выдал другой адрес, замените его здесь.
const SERVER = 'https://nova-browser-api.onrender.com';

const together = ['localhost', '127.0.0.1'].includes(location.hostname) || location.origin === SERVER;
export const API = together ? '' : SERVER;
export const RELEASES = 'senkyu777/nova-browser';
