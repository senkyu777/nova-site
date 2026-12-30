import assert from 'node:assert/strict';
import test from 'node:test';
import { countryOf, createSealer, deviceOf } from '../server/visits.js';
import { auth, start } from './helpers.js';

const login = async (call, email = 'a@mail.ru') => (await call('POST', '/auth/v1/token?grant_type=password', { body: { email, password: auth('a') } })).json.access_token;

test('сеансы видны хозяину, а в базе зашифрованы', async (t) => {
  const { call, db, signUp } = await start(t);
  const token = (await signUp('a@mail.ru')).access_token;
  const other = await login(call);
  const stranger = (await signUp('b@mail.ru')).access_token;
  const list = (await call('GET', '/nova/sessions', { token })).json;
  assert.equal(list.length, 2);
  assert.equal(list[0].current, true);
  assert.equal(list[0].ip, '127.0.0.1');
  assert.ok(Date.now() - list[0].at < 60_000);
  for (const { info } of await db.all('SELECT info FROM sessions')) {
    assert.ok(info.length > 40);
    assert.ok(!Buffer.from(info, 'base64').toString('latin1').includes('127.0.0.1'));
  }
  const url = `/nova/sessions?id=${list[1].id}`;
  await call('DELETE', url, { token: stranger });
  assert.equal((await call('GET', '/auth/v1/user', { token: other })).status, 200, 'чужой сеанс не закрыть');
  await call('DELETE', url, { token });
  assert.equal((await call('GET', '/auth/v1/user', { token: other })).status, 401);
  assert.equal((await call('GET', '/nova/sessions')).status, 401);
});

test('сеанс без сведений и продление', async (t) => {
  const { call, db, signUp } = await start(t);
  const s = await signUp('a@mail.ru');
  await db.run("UPDATE sessions SET info = ''");
  assert.deepEqual(Object.keys((await call('GET', '/nova/sessions', { token: s.access_token })).json[0]), ['id', 'current']);
  const next = (await call('POST', '/auth/v1/token?grant_type=refresh_token', { body: { refresh_token: s.refresh_token } })).json;
  const [row] = (await call('GET', '/nova/sessions', { token: next.access_token })).json;
  assert.equal(row.at, 0);
  assert.equal(row.ip, '127.0.0.1');
});

test('удаление: пароль, код из письма, неделя и отмена', async (t) => {
  const { app, call, db, inbox, signUp } = await start(t, { withMail: true });
  await signUp('a@mail.ru');
  await call('POST', inbox.pop().link.replace('http://127.0.0.1', ''), { body: {} });
  const token = await login(call);
  assert.equal((await call('POST', '/nova/delete', { token, body: { password: auth('b') } })).status, 400);
  const { id } = (await call('POST', '/nova/delete', { token, body: { password: auth('a') } })).json;
  const { code } = inbox.pop();
  const planned = async () => (await db.one('SELECT delete_at FROM users')).delete_at;
  assert.equal(await planned(), 0, 'одного пароля мало');
  assert.equal((await call('PUT', '/nova/delete', { token, body: { id, code: code === '000000' ? '000001' : '000000' } })).status, 400);
  assert.equal((await call('PUT', '/nova/twofa', { token, body: { id, code } })).status, 400, 'код годится только для удаления');
  const { at } = (await call('PUT', '/nova/delete', { token, body: { id, code } })).json;
  assert.ok(Math.abs(at - Date.now() - 7 * 864e5) < 60_000);
  assert.match(inbox.pop().link, /account\.html/);
  assert.equal((await call('GET', '/nova/summary', { token })).json.deleteAt, at);
  assert.equal((await call('DELETE', '/nova/delete', { token })).status, 204);
  await app.sweep();
  assert.equal(await planned(), 0);
});

test('шифр, страна и устройство', () => {
  const one = createSealer(['ключ']);
  const text = one.seal({ ip: '1.2.3.4' }, 'сеанс');
  assert.deepEqual(createSealer(['ключ']).open(text, 'сеанс'), { ip: '1.2.3.4' });
  assert.equal(one.open(text, 'другой'), null);
  assert.equal(createSealer(['другой']).open(text, 'сеанс'), null);
  assert.deepEqual(createSealer(['новый', 'ключ']).open(text, 'сеанс'), { ip: '1.2.3.4' }, 'после смены ключа старое читается');
  assert.equal(countryOf('8.8.8.8'), 'US');
  assert.equal(countryOf('127.0.0.1'), '');
  assert.equal(countryOf('мусор'), '');
  const agent = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140 Safari/537.36';
  assert.equal(deviceOf({ 'user-agent': `${agent} Edg/140` }), 'Edge, Windows');
  assert.equal(deviceOf({ 'user-agent': agent, apikey: 'k' }), 'Nova browser, Windows');
  assert.equal(deviceOf({}), 'Unknown app');
});
