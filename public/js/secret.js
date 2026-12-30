import { t } from './lang.js';

/** Почта для экрана: по снимку или трансляции её не прочитать. Длина имени тоже не видна. */
export function hideEmail(email) {
  const at = email.lastIndexOf('@');
  if (at < 1) return '•••••';
  return `${[...email.slice(0, at)].slice(0, at > 3 ? 2 : 1).join('')}•••••${email.slice(at)}`;
}

const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/><path class="slash" d="M4 20 20 4"/></svg>';

/** Адрес сети: видно только начало. */
export function hideIp(ip) {
  const v6 = ip.includes(':');
  return `${ip.split(v6 ? ':' : '.')[0]}${v6 ? ':••••:••••' : '.•••.•••.•••'}`;
}

/** Скрытая почта или адрес с кнопкой, которая их показывает. */
export function secret(value, hidden, what) {
  const box = Object.assign(document.createElement('span'), { className: 'secret' });
  const text = document.createElement('span');
  const eye = Object.assign(document.createElement('button'), { type: 'button', innerHTML: EYE });
  let open = false;
  const draw = () => {
    text.textContent = open ? value : hidden;
    eye.setAttribute('aria-pressed', String(open));
    eye.title = open ? t('Hide {0}', what) : t('Show {0}', what);
    eye.setAttribute('aria-label', t('Show {0}', what));
  };
  eye.addEventListener('click', () => { open = !open; draw(); });
  draw();
  box.append(text, eye);
  return box;
}

export const secretEmail = (email) => secret(email, hideEmail(email), t('email'));
