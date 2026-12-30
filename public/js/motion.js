// Анимации страницы. Без них всё остаётся на месте и видно: они только добавляются сверху.
const system = matchMedia('(prefers-reduced-motion: reduce)');
const own = () => { try { return localStorage.getItem('nova-motion'); } catch { return null; } };
/** Спокойный вид: без движения, но с мягкими проявлениями. Класс до отрисовки ставит theme.js. */
class Calm extends EventTarget {
  get matches() { return document.documentElement.classList.contains('calm'); }
  /** Движение выключено в системе, а на сайте человек ещё не выбирал. */
  get bySystem() { return system.matches && !own(); }
  /** Сценки готовятся при загрузке, поэтому страница открывается заново. */
  choose(moving) {
    try { localStorage.setItem('nova-motion', moving ? 'on' : 'off'); } catch { return; }
    location.reload();
  }
}
export const calm = new Calm();
system.addEventListener('change', () => {
  if (own()) return;
  document.documentElement.classList.toggle('calm', system.matches);
  document.documentElement.classList.toggle('moves', !system.matches);
  calm.dispatchEvent(new Event('change'));
});
const OUT = 'cubic-bezier(.2, .7, .2, 1)';

const make = (tag, className) => {
  const el = document.createElement(tag);
  el.className = className;
  el.setAttribute('aria-hidden', 'true');
  return el;
};

/** Блик один раз проходит по надписи: окно с яркой копией едет вправо, а копия внутри стоит на месте. */
export function shine(title, delay) {
  if (calm.matches) return;
  const box = make('span', 'shine');
  const copy = document.createElement('span');
  copy.textContent = title.textContent;
  box.append(copy);
  title.append(box);
  const [w, band] = [title.offsetWidth, box.offsetWidth];
  const timing = { duration: 1500, delay, easing: 'linear', fill: 'both' };
  const at = (x) => `translateX(${x}px)`;
  copy.animate([{ transform: at(band) }, { transform: at(-w) }], timing);
  box.animate([{ transform: at(-band) }, { transform: at(w) }], timing).finished.then(() => box.remove(), () => box.remove());
}

/** Пятно света внутри кнопки идёт за курсором. */
export function spotlight(button) {
  const spot = make('i', 'spot');
  button.append(spot);
  button.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const r = button.getBoundingClientRect();
    spot.style.transform = `translate(${e.clientX - r.left}px, ${e.clientY - r.top}px)`;
  });
}

/** Выделение выбранной кнопки переезжает к новой. */
export function slider(group, attribute) {
  const pill = make('i', 'pill');
  group.prepend(pill);
  group.classList.add('slides');
  let last = null;
  const place = (move) => {
    const on = group.querySelector(`[${attribute}='true']`);
    if (!on) return;
    const now = { x: on.offsetLeft, y: on.offsetTop, w: on.offsetWidth, h: on.offsetHeight };
    Object.assign(pill.style, { left: `${now.x}px`, top: `${now.y}px`, width: `${now.w}px`, height: `${now.h}px` });
    if (move && last && now.w && !calm.matches) {
      pill.animate([
        { transform: `translate(${last.x - now.x}px, ${last.y - now.y}px) scale(${last.w / now.w}, ${last.h / now.h})` },
        { transform: 'none' },
      ], { duration: 380, easing: OUT });
    }
    last = now;
  };
  new MutationObserver(() => place(true)).observe(group, { subtree: true, attributeFilter: [attribute] });
  const resized = new ResizeObserver(() => place(false));
  for (const button of group.querySelectorAll('button')) resized.observe(button);
  resized.observe(group);
}

/** Блоки ниже экрана проявляются один раз, соседние по очереди. */
export function reveal(groups) {
  const order = new Map();
  const seen = new IntersectionObserver((entries) => {
    let n = 0;
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      seen.unobserve(target);
      target.style.opacity = '';
      const delay = order.get(target) === null ? 0 : n++ * 70;
      const from = calm.matches ? '0 0' : '0 26px';
      target.animate([{ opacity: 0, translate: from }, { opacity: 1, translate: '0 0' }], { duration: 750, delay, easing: OUT, fill: 'backwards' });
    }
  }, { rootMargin: '0px 0px -8% 0px' });
  for (const list of groups) {
    for (const el of list) {
      if (el.getBoundingClientRect().top < innerHeight) continue;
      order.set(el, list.length > 1 ? list : null);
      el.style.opacity = '0';
      seen.observe(el);
    }
  }
}

/** Бесконечные анимации останавливаются, когда раздел ушёл с экрана. */
export function pauseAway(...sections) {
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) target.classList.toggle('away', !isIntersecting);
  });
  sections.forEach((s) => seen.observe(s));
}

/** Новая тема расходится кругом от нажатой кнопки. */
export function wave(button, change) {
  if (calm.matches || !document.startViewTransition) return change();
  const root = document.documentElement;
  const r = button.getBoundingClientRect();
  const [x, y] = [r.left + r.width / 2, r.top + r.height / 2];
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  // Обычные переходы цвета на это время выключены: снимок новой темы должен быть готов сразу.
  root.classList.add('swap');
  const view = document.startViewTransition(change);
  view.ready.then(() => {
    root.animate({ clipPath: [`circle(0 at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] },
      { duration: 700, easing: 'cubic-bezier(.4, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' });
  }).catch(() => { /* переход прервала следующая тема */ });
  view.finished.finally(() => root.classList.remove('swap'));
}

const NOISE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
let mixing = 0;
/** Символы коротко перемешиваются и складываются в новый текст. */
export function scramble(el, text) {
  cancelAnimationFrame(mixing);
  if (calm.matches) return void (el.textContent = text);
  const began = performance.now();
  const step = (now) => {
    const ready = Math.floor(Math.min(1, Math.max(0, (now - began) / 420)) * text.length);
    let out = text.slice(0, ready);
    for (let i = ready; i < text.length; i++) out += NOISE[Math.floor(Math.random() * 64)];
    el.textContent = out;
    if (ready < text.length) mixing = requestAnimationFrame(step);
  };
  mixing = requestAnimationFrame(step);
}

/** Короткая вспышка на месте звёздочки. */
export function flash(li, delay) {
  if (calm.matches) return;
  li.querySelector('.flash').animate(
    [{ opacity: 0, scale: 0.2 }, { opacity: 1, scale: 1, offset: 0.3 }, { opacity: 0, scale: 1.6 }],
    { duration: 700, delay, easing: 'ease-out' },
  );
}

/** Помечает блок, когда он впервые показался: сценка внутри начинает двигаться. */
export function wake(blocks) {
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      target.classList.add('seen');
      seen.unobserve(target);
    }
  }, { rootMargin: '0px 0px -18% 0px' });
  blocks.forEach((b) => seen.observe(b));
}

/** Полоска разделов показывает, какой из них сейчас на экране. */
export function follow(dock) {
  const links = [...dock.querySelectorAll('a')];
  const sections = links.map((a) => document.querySelector(a.hash));
  const visible = new Set();
  slider(dock, 'aria-current');
  const seen = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) visible[isIntersecting ? 'add' : 'delete'](target);
    const now = links[sections.findIndex((s) => visible.has(s))];
    if (!now || now.ariaCurrent === 'true') return;
    for (const a of links) a.toggleAttribute('aria-current', false);
    now.setAttribute('aria-current', 'true');
    // На телефоне полоска прокручивается сама, страница при этом не двигается.
    dock.scrollTo({ left: now.offsetLeft - (dock.clientWidth - now.offsetWidth) / 2, behavior: calm.matches ? 'auto' : 'smooth' });
  }, { rootMargin: '-35% 0px -60% 0px' });
  sections.forEach((s) => seen.observe(s));
}
