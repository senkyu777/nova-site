import { reveal } from './motion.js';
import { dateOf, github, kindOf, localizedNotes, notesLink, versionOf } from './releases.js';

const list = document.getElementById('releases');
const el = (tag, props = {}, ...kids) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids);
  return node;
};

function article(version, release) {
  const star = document.querySelector('.brand .star').cloneNode(true);
  const parts = localizedNotes(release);
  return el('article', { className: 'release', id: `v${version}` }, star,
    el('h2', { textContent: version }), el('time', { dateTime: release.published_at.slice(0, 10), textContent: dateOf(release) }),
    ...(!parts.length ? [el('p', {}, el('a', notesLink(release)))] : []),
    ...parts.flatMap(({ title, items, notes }) => [
      ...(title ? [el('h3', { className: kindOf(title), textContent: title })] : []),
      ...(items.length ? [el('ul', { className: kindOf(title) }, ...items.map((text) => el('li', { textContent: text })))] : []),
      ...notes.map((text) => el('p', { textContent: text })),
    ]));
}

reveal([...list.children].map((x) => [x]));

// Старые выпуски уже на странице. Новые появляются сами, как только выходят на GitHub.
try {
  const known = list.firstElementChild.id.slice(1);
  const newer = (v) => v.localeCompare(known, 'en', { numeric: true }) > 0;
  const fresh = (await github('releases?per_page=30'))
    .filter((r) => !r.draft && !r.prerelease && versionOf(r) && newer(versionOf(r)))
    .sort((a, b) => versionOf(b).localeCompare(versionOf(a), 'en', { numeric: true }));
  list.prepend(...fresh.map((r) => article(versionOf(r), r)));
} catch { /* останутся выпуски, записанные на странице */ }
