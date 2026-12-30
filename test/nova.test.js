// Проверяет сервер и сайт настоящим кодом браузера. Нужна папка с исходниками Nova:
//   NOVA_SRC=C:\Nova npm test
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { build } from 'esbuild';
import * as web from '../public/js/crypto.js';
import { start } from './helpers.js';

const { NOVA_SRC } = process.env;
const skip = NOVA_SRC ? false : 'не задана NOVA_SRC';

async function nova() {
  const cloud = join(NOVA_SRC, 'src/main/cloud');
  const outfile = join(mkdtempSync(join(tmpdir(), 'nova-src-')), 'cloud.mjs');
  await build({
    stdin: {
      contents: `export * from './crypto'; export { Supabase, checkProject } from './supabase'; export { Sync } from './sync';`,
      resolveDir: cloud, loader: 'ts',
    },
    bundle: true, platform: 'node', format: 'esm', outfile, logLevel: 'error',
    plugins: [{
      name: 'memory-store',
      setup(b) {
        b.onResolve({ filter: /^\.\.\/store$/ }, () => ({ path: 'store', namespace: 'fake' }));
        b.onLoad({ filter: /.*/, namespace: 'fake' }, () => ({ contents: 'export class JsonStore { constructor(n, d) { this.data = d; } save() {} }' }));
      },
    }],
  });
  return import(pathToFileURL(outfile).href);
}

function device(N, url) {
  const box = new Map();
  const secrets = { has: (k) => !!box.get(k), get: async (k) => box.get(k) ?? '', set: async (k, v) => void box.set(k, v) };
  const project = N.checkProject(url, 'nova-self-hosted-server');
  assert.equal(typeof project, 'object', String(project));
  const cloud = new N.Supabase({ fetch }, secrets, () => project);
  const data = Object.fromEntries(['bookmark', 'history', 'setting', 'theme', 'password', 'extension'].map((k) => [k, new Map()]));
  const sources = Object.fromEntries(Object.entries(data).map(([k, map]) => [k, {
    deletes: k !== 'setting' && k !== 'history', intact: true,
    read: () => map,
    write: (items) => items.forEach((i) => {
      // Как в HistoryStore: отметка об очистке удаляет всё, что было раньше.
      if (i.key === '@cleared') map.forEach((v, key) => v.time < i.time && map.delete(key));
      else if (i.value === null) map.delete(i.key);
      else map.set(i.key, { value: i.value, time: i.time });
    }),
  }]));
  return { cloud, data, sync: new N.Sync(cloud, sources, () => Object.keys(data)) };
}

test('ключи на сайте и в Nova совпадают', { skip }, async () => {
  const N = await nova();
  for (const [email, password] of [['Me@Mail.ru ', 'correct horse battery'], ['я@почта.рф', 'пароль ﬁ с юникодом']]) {
    const [a, b] = [await N.passwordKeys(email, password), await web.passwordKeys(email, password)];
    assert.equal(a.auth, b.auth);
    assert.deepEqual(new Uint8Array(a.wrap), b.wrap);
  }
});

test('два компьютера с Nova синхронизируются через этот сервер', { skip }, async (t) => {
  const N = await nova();
  const { app, db } = await start(t);
  const url = await app.listen({ port: 0, host: '127.0.0.1' });
  const [one, two] = [device(N, url), device(N, url)];
  const email = 'me@mail.ru';

  // Аккаунт создан на сайте, ключ данных создаёт Nova при первом входе.
  const site = await web.passwordKeys(email, 'первый пароль');
  await fetch(`${url}/auth/v1/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: site.auth }) });
  const k1 = await N.passwordKeys(email, 'первый пароль');
  const user = await one.cloud.signIn(email, k1.auth);
  const recovery = N.createRecoveryKey();
  const keys = N.VaultKeys.create();
  await one.cloud.table('POST', 'nova_vault', { user_id: user.id, wrapped: keys.pack([k1.wrap], [keys.wrapForRecovery(recovery)]) }, 'resolution=ignore-duplicates,return=minimal');

  for (let i = 0; i < 1200; i++) one.data.bookmark.set(`https://site/${i}`, { value: { title: `Сайт ${i}` }, time: i + 1 });
  one.data.history.set('https://old', { value: 'old', time: 10 });
  assert.equal(await one.sync.run(keys, user.id), 0);

  await two.cloud.signIn(email, k1.auth);
  const vault = async (d) => (await d.cloud.table('GET', 'nova_vault?select=wrapped'))[0].wrapped;
  const keys2 = N.VaultKeys.unwrap(k1.wrap, await vault(two));
  assert.equal(await two.sync.run(keys2, user.id), 0);
  assert.equal(two.data.bookmark.size, 1200);

  // Правка, удаление и очистка истории.
  two.data.bookmark.delete('https://site/7');
  two.data.bookmark.set('https://site/8', { value: { title: 'Новое имя' }, time: 0 });
  two.sync.clearHistory();
  two.data.history.clear();
  await two.sync.run(keys2, user.id);
  await one.sync.run(keys, user.id);
  assert.equal(one.data.bookmark.has('https://site/7'), false);
  assert.equal(one.data.bookmark.get('https://site/8').value.title, 'Новое имя');
  assert.equal((await db.one("SELECT count(*) AS n FROM items WHERE kind = 'history'")).n, 1, 'осталась только отметка об очистке');
  assert.ok(!JSON.stringify(await db.all('SELECT * FROM items')).includes('site'), 'адреса зашифрованы');

  // Смена пароля на сайте: Nova открывает данные новым паролем и прежним ключом восстановления.
  const next = await web.passwordKeys(email, 'второй пароль');
  const before = await vault(one);
  const root = await web.openByPassword(site.wrap, before);
  assert.equal(root, keys.root.toString('base64'));
  assert.equal(await web.openByRecovery(recovery.toLowerCase(), before), root);
  const wrapped = await web.pack(root, [next.wrap], web.byRecovery(before));
  await one.cloud.table('PATCH', `nova_vault?user_id=eq.${user.id}`, { wrapped }, 'return=minimal');
  await one.cloud.setPassword(next.auth, k1.auth);
  const k2 = await N.passwordKeys(email, 'второй пароль');
  await two.cloud.signIn(email, k2.auth);
  const after = await vault(two);
  assert.ok(N.VaultKeys.unwrap(k2.wrap, after).root.equals(keys.root));
  assert.ok(N.VaultKeys.recover(recovery, after).root.equals(keys.root));
  assert.ok(keys.fits(after));
  assert.equal(N.VaultKeys.unwrap(k1.wrap, after), null);

  await one.cloud.deleteUser();
  assert.equal((await db.one('SELECT count(*) AS n FROM users WHERE delete_at > 0')).n, 1);
});
