// Описания выпусков с GitHub. Их текст вставляется только как текст, разметка из него не выполняется.
import { RELEASES } from './config.js';
import { englishNotes } from './releases-en.js';
import { lang, locale, t } from './lang.js';

export async function github(path) {
  const res = await fetch(`https://api.github.com/repos/${RELEASES}/${path}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`GitHub ответил ${res.status}`);
  return res.json();
}

export const versionOf = (release) => /^v(\d+(?:\.\d+){1,3})$/.exec(release?.tag_name)?.[1] ?? null;
export const dateOf = (release) => new Date(release.published_at).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }).replace(/\s*г\.$/, '');

/** Вид раздела по заголовку: от него зависит цвет. У прочих разделов цвета нет. */
export const kindOf = (title) => (/^(нов|добав|new\b|added\b|what['’]s new\b)/i.test(title) ? 'new' : /^(убра|удал|removed\b)/i.test(title) ? 'gone' : /^(исправ|fix(?:es|ed)?\b|bug fixes\b)/i.test(title) ? 'fixed' : '');

/** Разделы описания: [{ title, items, notes }]. Повторяющаяся приписка про подпись Windows не нужна. */
export function readNotes(body) {
  const parts = [{ title: '', items: [], notes: [] }];
  for (const raw of String(body ?? '').split(/\r?\n/)) {
    const line = raw.replace(/\*\*|`/g, '').trim();
    if (!line || line.startsWith('Установщик не подписан')) continue;
    const last = parts.at(-1);
    if (/^[-*] /.test(line)) last.items.push(line.slice(2));
    else if (/^#+ /.test(line) || /^[^.]{1,60}:$/.test(line)) parts.push({ title: line.replace(/^#+ |:$/g, ''), items: [], notes: [] });
    else last.notes.push(line);
  }
  return parts.filter((p) => p.items.length || p.notes.length);
}

const russian = (text) => /\p{Script=Cyrillic}/u.test(text);

/** Переводы привязаны к версии. Для новых выпусков берём только разделы на языке страницы. */
export function localizedNotes(release) {
  const parts = readNotes(release.body);
  const local = parts.filter(({ title, items, notes }) => {
    if (lang === 'ru') return title ? russian(title) : [...items, ...notes].some(russian);
    return ![title, ...items, ...notes].some(russian);
  });
  if (lang === 'en' && !local.length && parts.length) return readNotes(englishNotes[versionOf(release)]);
  return local;
}

export function notesLink(release) {
  return {
    href: `https://github.com/${RELEASES}/releases/tag/v${versionOf(release)}`,
    textContent: lang === 'en' && russian(release.body)
      ? 'Full release notes in Russian on GitHub' : t('Release notes on GitHub'),
  };
}