import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import ru from '../public/js/ru.js';

const root = new URL('../public/', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const pages = readdirSync(root).filter((f) => f.endsWith('.html'));
const scripts = readdirSync(new URL('js/', root)).filter((f) => f.endsWith('.js') && f !== 'ru.js');
// Имена и знаки, одинаковые на обоих языках.
const same = /^(Nova|z|Ae7jeKCaIfpidByXqr|Google|Apple|nova:\/\/home|[\d.]+|[^\p{L}]*)$/u;

test('на каждую английскую фразу со страниц есть русская', () => {
  for (const page of pages) {
    let html = read(page).replace(/<!--[^]*?-->/g, '');
    // Абзацы со ссылками переводятся целиком.
    html = html.replace(/<(title|h1|h2|p|li|noscript)(?: [^>]*)?>([^]*?)<\/\1>/g, (all, tag, inner) => (Object.hasOwn(ru, inner.trim()) ? '' : all));
    for (const [, text] of html.matchAll(/>([^<]+)</g)) {
      const phrase = text.trim();
      assert.ok(same.test(phrase) || Object.hasOwn(ru, phrase), `${page}: ${phrase}`);
    }
    for (const [, name, text] of html.matchAll(/ (aria-label|title|placeholder)="([^"]+)"/g)) assert.ok(Object.hasOwn(ru, text), `${page}, ${name}: ${text}`);
    assert.match(html, /<html lang="en">/);
  }
});

test('каждая фраза из скриптов переведена, а подстановки на месте', () => {
  for (const file of scripts) {
    for (const [, phrase] of read(`js/${file}`).matchAll(/\bt\('((?:[^'\\]|\\.)+)'/g)) assert.ok(Object.hasOwn(ru, phrase), `${file}: ${phrase}`);
  }
  const marks = (s) => [...s.matchAll(/\{\d\}|<a href="[^"]*">/g)].map(String).sort().join();
  for (const [en, own] of Object.entries(ru)) assert.equal(marks(en), marks(own), en);
});

test('на английских страницах не осталось русского, кроме названий кнопок Nova в кавычках', () => {
  for (const page of pages) assert.doesNotMatch(read(page).replace(/«[^»]*»/g, ''), /[а-яё]/i, page);
});
