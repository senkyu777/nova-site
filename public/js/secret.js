/** Почта для экрана: по снимку или трансляции её не прочитать. Длина имени тоже не видна. */
export function hideEmail(email) {
  const at = email.lastIndexOf('@');
  if (at < 1) return '•••••';
  return `${[...email.slice(0, at)].slice(0, at > 3 ? 2 : 1).join('')}•••••${email.slice(at)}`;
}

const EYE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/><path class="slash" d="M4 20 20 4"/></svg>';

/** Скрытая почта с кнопкой, которая её показывает. */
export function secretEmail(email) {
  const box = Object.assign(document.createElement('span'), { className: 'secret' });
  const text = document.createElement('span');
  const eye = Object.assign(document.createElement('button'), { type: 'button', innerHTML: EYE });
  let open = false;
  const draw = () => {
    text.textContent = open ? email : hideEmail(email);
    eye.setAttribute('aria-pressed', String(open));
    eye.title = open ? 'Скрыть почту' : 'Показать почту';
    eye.setAttribute('aria-label', 'Показать почту');
  };
  eye.addEventListener('click', () => { open = !open; draw(); });
  draw();
  box.append(text, eye);
  return box;
}
