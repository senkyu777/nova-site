import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';

test('запасной сайт собирается целиком, а вход ведёт на основной', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'nova-mirror-'));
  t.after(() => rmSync(dir, { recursive: true }));
  execFileSync(process.execPath, [new URL('../scripts/mirror.mjs', import.meta.url).pathname, dir]);
  const pages = readdirSync(dir).filter((f) => f.endsWith('.html'));
  assert.deepEqual(pages.sort(), ['help.html', 'index.html', 'privacy.html', 'updates.html']);
  for (const page of pages) {
    const html = readFileSync(join(dir, page), 'utf8');
    assert.match(html, /<meta http-equiv="content-security-policy"/, page);
    assert.doesNotMatch(html, /href="account\.html/, page);
    for (const [, link] of html.matchAll(/(?:href|src)="(?!https?:|data:|#|\.\/)([^"#?]+)/g)) assert.ok(existsSync(join(dir, link)), `${page}: ${link}`);
  }
  assert.match(readFileSync(join(dir, 'index.html'), 'utf8'), /href="https:\/\/nova-browser\.site\/account\.html"/);
  // Каждый модуль, который просят скрипты, есть на месте.
  for (const name of readdirSync(join(dir, 'js'), { recursive: true }).filter((f) => f.endsWith('.js'))) {
    const path = join(dir, 'js', name);
    for (const [, link] of readFileSync(path, 'utf8').matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)) assert.ok(existsSync(join(dirname(path), link)), `${name}: ${link}`);
  }
});
