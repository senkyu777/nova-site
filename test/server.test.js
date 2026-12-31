import assert from 'node:assert/strict';
import test from 'node:test';
import { auth, start } from './helpers.js';

const item = (id, time, data = 'x', kind = 'bookmark') => ({ id, kind, time, data });
const items = '/rest/v1/nova_items';
const pull = (rev = 0) => `${items}?select=id,kind,data,time,rev&rev=gt.${rev}&order=rev.asc&limit=500`;

test('регистрация, вход, обновление сеанса и выход', async (t) => {
  const { call, signUp } = await start(t);
  const s = await signUp('A@Mail.ru');
  assert.equal(s.user.email, 'a@mail.ru');
  assert.equal((await call('POST', '/auth/v1/signup', { body: { email: 'a@mail.ru', password: auth('b') } })).json.error_code, 'user_already_exists');
  assert.equal((await call('POST', '/auth/v1/token?grant_type=password', { body: { email: 'a@mail.ru', password: auth('b') } })).json.error_code, 'invalid_credentials');
  assert.equal((await call('POST', '/auth/v1/token?grant_type=password', { body: { email: 'a@mail.ru', password: auth('a') } })).status, 200);
  const next = (await call('POST', '/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: s.refresh_token } })).json;
  assert.equal((await call('GET', '/auth/v1/user', { token: s.access_token })).status, 401, 'старый токен больше не действует');
  assert.equal((await call('GET', '/auth/v1/user', { token: next.access_token })).status, 200);
  await call('POST', '/auth/v1/logout?scope=local', { token: next.access_token });
  assert.equal((await call('GET', '/auth/v1/user', { token: next.access_token })).status, 401);
  assert.equal((await call('POST', '/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: s.refresh_token } })).status, 400);
});

test('сервер не принимает настоящий пароль и плохую почту', async (t) => {
  const { call } = await start(t);
  assert.equal((await call('POST', '/auth/v1/signup', { body: { email: 'a@mail.ru', password: 'мой обычный пароль' } })).status, 422);
  for (const email of ['', 'a', 'a@b', 'a b@mail.ru', 'a@mail.ru\nBcc: x@y.ru', null, {}]) {
    assert.equal((await call('POST', '/auth/v1/signup', { body: { email, password: auth('a') } })).status, 400, String(email));
  }
});

test('в базе нет ни пароля, ни токенов', async (t) => {
  const { db, signUp } = await start(t);
  const s = await signUp('a@mail.ru');
  const dump = JSON.stringify([await db.all('SELECT * FROM users'), await db.all('SELECT * FROM sessions')]);
  for (const secret of [auth('a'), s.access_token, s.refresh_token]) assert.ok(!dump.includes(secret));
  assert.match(dump, /\$argon2id\$/);
});

test('подбор пароля останавливается, даже одновременными запросами', async (t) => {
  const { call, signUp } = await start(t);
  await signUp('a@mail.ru');
  const tries = await Promise.all(Array.from({ length: 14 }, () => call('POST', '/auth/v1/token?grant_type=password', { body: { email: 'a@mail.ru', password: auth('z') } })));
  assert.equal(tries.filter((r) => r.status === 400).length, 10);
  assert.equal((await call('POST', '/auth/v1/token?grant_type=password', { body: { email: 'a@mail.ru', password: auth('a') } })).status, 429);
});

test('чужие данные недоступны', async (t) => {
  const { call, signUp } = await start(t);
  const [a, b] = [await signUp('a@mail.ru'), await signUp('b@mail.ru')];
  await call('POST', items, { token: a.access_token, body: [item('1', 5)] });
  await call('POST', '/rest/v1/nova_vault', { token: a.access_token, body: { wrapped: ['ключ А'] } });
  const token = b.access_token;
  assert.deepEqual((await call('GET', pull(), { token })).json, []);
  assert.deepEqual((await call('GET', '/rest/v1/nova_vault?select=wrapped', { token })).json, []);
  assert.equal((await call('POST', items, { token, body: [{ ...item('1', 9), user_id: a.user.id }] })).status, 403);
  assert.equal((await call('DELETE', `${items}?user_id=eq.${a.user.id}`, { token })).status, 403);
  assert.equal((await call('PATCH', `/rest/v1/nova_vault?user_id=eq.${a.user.id}`, { token, body: { wrapped: ['x'] } })).status, 403);
  await call('POST', items, { token, body: [item('1', 9, 'моё')] });
  assert.equal((await call('GET', pull(), { token: a.access_token })).json[0].data, 'x');
  for (const [m, u] of [['GET', pull()], ['POST', items], ['DELETE', items], ['GET', '/nova/summary'], ['POST', '/rest/v1/rpc/nova_delete_me']]) {
    assert.equal((await call(m, u)).status, 401, u);
  }
});

test('поздняя правка побеждает, номера растут', async (t) => {
  const { call, signUp } = await start(t);
  const token = (await signUp('a@mail.ru')).access_token;
  await call('POST', items, { token, body: [item('1', 10, 'новое'), item('2', 10)] });
  await call('POST', items, { token, body: [item('1', 5, 'старое'), item('2', 11, 'правка')] });
  const rows = (await call('GET', pull(), { token })).json;
  assert.deepEqual(rows.map((r) => [r.id, r.data]), [['1', 'новое'], ['2', 'правка']]);
  assert.ok(rows[1].rev > rows[0].rev);
  assert.deepEqual((await call('GET', pull(rows[0].rev), { token })).json.map((r) => r.id), ['2']);
  assert.equal((await call('DELETE', items, { token })).status, 400, 'удаление без условий запрещено');
});

test('одновременные записи получают разные номера, место считается верно', async (t) => {
  const { call, signUp, db } = await start(t);
  const token = (await signUp('a@mail.ru')).access_token;
  await Promise.all([0, 1, 2, 3].map((n) => call('POST', items, { token, body: Array.from({ length: 50 }, (_, i) => item(`${n}-${i}`, 1, 'я'.repeat(n + 1), n ? 'bookmark' : 'history')) })));
  const rows = (await call('GET', pull(), { token })).json;
  assert.equal(rows.length, 200);
  assert.equal(new Set(rows.map((r) => r.rev)).size, 200);
  await call('DELETE', `${items}?kind=eq.history&time=lt.2`, { token });
  const s = (await call('GET', '/nova/summary', { token })).json;
  assert.deepEqual([s.kinds, s.bytes], [{ bookmark: 150 }, 50 * (2 + 3 + 4)]);
  assert.equal((await db.one('SELECT sum(length(data)) AS n FROM items')).n, s.bytes);
});

test('смена пароля требует старый и выводит другие устройства', async (t) => {
  const { call, signUp } = await start(t);
  const a = await signUp('a@mail.ru');
  const b = (await call('POST', '/auth/v1/token?grant_type=password', { body: { email: 'a@mail.ru', password: auth('a') } })).json;
  const token = a.access_token;
  assert.equal((await call('PUT', '/auth/v1/user', { token, body: { password: auth('n') } })).status, 400);
  assert.equal((await call('PUT', '/auth/v1/user', { token, body: { password: auth('a'), current_password: auth('a') } })).json.error_code, 'same_password');
  assert.equal((await call('PUT', '/auth/v1/user', { token, body: { password: auth('n'), current_password: auth('a') } })).status, 200);
  assert.equal((await call('GET', '/auth/v1/user', { token })).status, 200);
  assert.equal((await call('GET', '/auth/v1/user', { token: b.access_token })).status, 401);
});

test('удаление аккаунта стирает всё', async (t) => {
  const { app, call, signUp, db } = await start(t);
  const { access_token: token } = await signUp('a@mail.ru');
  await call('POST', items, { token, body: [item('1', 1)] });
  await call('POST', '/rest/v1/nova_vault', { token, body: { wrapped: ['k'] } });
  assert.equal((await call('POST', '/rest/v1/rpc/nova_delete_me', { token, body: {} })).status, 204);
  assert.equal((await call('GET', '/auth/v1/user', { token })).status, 401);
  await app.sweep();
  assert.equal((await db.one('SELECT count(*) AS n FROM items')).n, 1, 'неделю данные ещё можно вернуть');
  await db.run('UPDATE users SET delete_at = 1');
  await app.sweep();
  for (const table of ['users', 'sessions', 'items', 'vault', 'links']) assert.equal((await db.one(`SELECT count(*) AS n FROM ${table}`)).n, 0, table);
});

test('подтверждение почты: ссылка одноразовая, чужой пароль не подменяет первый', async (t) => {
  const { call, inbox } = await start(t, { withMail: true });
  const back = `http://127.0.0.1:5555/nova/${'x'.repeat(32)}`;
  const up = (c, to) => call('POST', `/auth/v1/signup?redirect_to=${encodeURIComponent(to)}`, { body: { email: 'a@mail.ru', password: auth(c) } });
  const login = (c) => call('POST', '/auth/v1/token?grant_type=password', { body: { email: 'a@mail.ru', password: auth(c) } });
  assert.equal((await up('a', back)).json.access_token, undefined);
  assert.equal((await login('a')).json.error_code, 'email_not_confirmed');
  await up('b', 'https://evil.example/');
  const path = inbox[0].link.replace('http://127.0.0.1', '');
  assert.equal((await call('GET', path)).status, 200);
  assert.equal((await login('a')).json.error_code, 'email_not_confirmed', 'открытие ссылки почтовой программой ничего не подтверждает');
  const done = await call('POST', path, { body: {} });
  assert.equal(done.status, 303);
  assert.ok(done.headers.location.startsWith(`${back}#access_token=`));
  assert.equal((await call('POST', path, { body: {} })).status, 410);
  assert.equal((await call('GET', inbox[1].link.replace('http://127.0.0.1', ''))).status, 410);
  assert.equal((await login('a')).status, 200);
});

test('сброс пароля: на посторонний адрес не ведёт, о существовании аккаунта молчит', async (t) => {
  const { call, inbox } = await start(t, { withMail: true });
  await call('POST', '/auth/v1/signup', { body: { email: 'a@mail.ru', password: auth('a') } });
  await call('POST', inbox[0].link.replace('http://127.0.0.1', ''), { body: {} });
  const ask = (email) => call('POST', '/auth/v1/recover?redirect_to=https%3A%2F%2Fevil.example', { body: { email } });
  assert.deepEqual((await ask('no@mail.ru')).json, (await ask('a@mail.ru')).json);
  while (inbox.length < 2) await new Promise((r) => setTimeout(r, 5));
  const { location } = (await call('POST', inbox[1].link.replace('http://127.0.0.1', ''), { body: {} })).headers;
  assert.ok(location.startsWith('https://nova.example/account.html#'));
  const token = new URLSearchParams(location.split('#')[1]).get('access_token');
  assert.equal((await call('PUT', '/auth/v1/user', { token, body: { password: auth('n') } })).status, 200);
  assert.equal((await call('PUT', '/auth/v1/user', { token, body: { password: auth('m') } })).status, 400, 'второй раз без старого пароля нельзя');
});

test('сайт отдаётся со строгой политикой безопасности', async (t) => {
  const { call } = await start(t);
  for (const page of ['/', '/account.html', '/privacy.html']) {
    const res = await call('GET', page);
    assert.equal(res.status, 200, page);
    assert.match(res.headers['content-security-policy'], /default-src 'self'/);
    assert.doesNotMatch(res.text, /<script(?![^>]*src=)|\sstyle=|\son\w+=/, 'встроенный код политика не пропустит');
  }
  assert.equal((await call('GET', '/../package.json')).status, 404);
});

test('на своём домене и старом адресе страницы обращаются к своему серверу', async () => {
  const { readFileSync } = await import('node:fs');
  const source = readFileSync(new URL('../public/js/config.js', import.meta.url), 'utf8').replaceAll('export ', '');
  const api = (origin) => new Function('location', `${source}; return API;`)(new URL(origin));
  const old = 'https://nova-browser-api.onrender.com';
  assert.equal(api('https://nova-browser.site'), '');
  assert.equal(api(old), '');
  assert.equal(api('https://senkyu777.github.io'), old);
});
