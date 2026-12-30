// Описания выпусков с GitHub. Их текст вставляется только как текст, разметка из него не выполняется.
import { RELEASES } from './config.js';
import { lang, locale } from './lang.js';

export async function github(path) {
  const res = await fetch(`https://api.github.com/repos/${RELEASES}/${path}`, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`GitHub ответил ${res.status}`);
  return res.json();
}

export const versionOf = (release) => /^v(\d+(?:\.\d+){1,3})$/.exec(release?.tag_name)?.[1] ?? null;
export const dateOf = (release) => new Date(release.published_at).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }).replace(/\s*г\.$/, '');

/** Описания на GitHub написаны по-русски: на английской странице это нужно знать программам чтения с экрана. */
export const notesLang = lang === 'ru' ? '' : 'ru';

/** Вид раздела по заголовку: от него зависит цвет. У прочих разделов цвета нет. */
export const kindOf = (title) => (/^(нов|добав)/i.test(title) ? 'new' : /^(убра|удал)/i.test(title) ? 'gone' : /^исправ/i.test(title) ? 'fixed' : '');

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
