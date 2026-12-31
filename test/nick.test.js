import assert from 'node:assert/strict';
import test from 'node:test';
import { claimNicks, nickKey } from '../server/nicks.js';
import { newNickAuth, nickAuth, passwordKeys } from '../public/js/crypto.js';
import { auth, start } from './helpers.js';

const salt = 's'.repeat(43);
const up = (call, email, nick, c = 'a', n = 'n') => call('POST', '/auth/v1/signup', { body: { email, password: auth(c), nick, by_nick: { salt, password: auth(n) } } });
const enter = (call, body) => call('POST', '/auth/v1/token?grant_type=password', { body });
const asked = (call, nick) => call('POST', '/nova/salt', { body: { nick } });
const open = async (call, inbox) => new URLSearchParams(new URL((await call('POST', inbox.pop().link.replace('http://127.0.0.1', ''), { body: {} })).headers.location).hash.slice(1)).get('access_token');

test('ник для сравнения', () => {
  assert.equal(nickKey('  НоВа\u200b  1 '), 'нова 1');
  assert.equal(nickKey('ＡＢ'), 'ab');
  for (const bad of ['', 'я', 'a@b', 'a＠b', 'я'.repeat(33), null, {}.x]) assert.equal(nickKey(bad), '', String(bad));
});

test('регистрация с ником и вход по нему', async (t) => {
  const { call, db } = await start(t, { dataKey: 'k'.repeat(40) });
  assert.equal((await up(call, 'a@mail.ru', 'Серёга')).status, 200);
  assert.equal((await up(call, 'b@mail.ru', ' сЕРЁГА ')).json.error_code, 'nick_taken');
  assert.equal((await up(call, 'a@mail.ru', 'Серёга')).json.error_code, 'user_already_exists');
  for (const bad of ['', 'я', 'a@mail.ru']) assert.equal((await up(call, 'b@mail.ru', bad)).json.error_code, 'nick_invalid');
  assert.equal((await db.all('SELECT * FROM users')).length, 1);
  assert.deepEqual((await asked(call, 'серёга')).json, { salt }, 'вместе с солью не приходит ничего о человеке');
  assert.equal((await asked(call, 'никто')).json.error_code, 'nick_unknown');
  assert.equal((await enter(call, { nick: 'СЕРЁГА', password: auth('n') })).json.user.email, 'a@mail.ru');
  assert.equal((await enter(call, { email: 'a@mail.ru', password: auth('a') })).status, 200);
  for (const body of [{ nick: 'серёга', password: auth('a') }, { email: 'a@mail.ru', password: auth('n') }, { nick: 'никто', password: auth('n') }, { nick: '', password: '' }]) {
    assert.notEqual((await enter(call, body)).status, 200, 'ключи для почты и ника не заменяют друг друга');
  }
});

test('подбор по нику и по почте считается вместе', async (t) => {
  const { call } = await start(t);
  await up(call, 'a@mail.ru', 'Anna');
  await Promise.all(Array.from({ length: 10 }, (_, i) => enter(call, { ...(i % 2 ? { nick: 'anna' } : { email: 'a@mail.ru' }), password: auth('z') })));
  assert.equal((await enter(call, { nick: 'Anna', password: auth('n') })).status, 429);
  assert.equal((await enter(call, { email: 'a@mail.ru', password: auth('a') })).status, 429);
});

test('ник закрепляет только подтверждённая почта', async (t) => {
  const { call, inbox } = await start(t, { withMail: true });
  await up(call, 'a@mail.ru', 'Nova');
  const first = inbox.splice(0);
  assert.equal((await asked(call, 'nova')).status, 400);
  await up(call, 'b@mail.ru', 'nova');
  const b = await open(call, inbox);
  assert.deepEqual((({ nick, byNick }) => [nick, byNick])((await call('GET', '/nova/summary', { token: b })).json), ['nova', 'on']);
  const a = await open(call, first);
  assert.equal((await call('GET', '/nova/summary', { token: a })).json.nick, '', 'занятый ник сайт спросит заново');
  assert.equal((await call('PUT', '/nova/profile', { token: a, body: { nick: 'NOVA' } })).json.error_code, 'nick_taken');
  assert.equal((await call('PUT', '/nova/profile', { token: a, body: { nick: 'Nova 2' } })).status, 204);
  assert.equal((await enter(call, { nick: 'nova 2', password: auth('n') })).json.user.email, 'a@mail.ru');
});

test('повторная регистрация на чужую почту не подменяет ник и ключ', async (t) => {
  const { call, inbox } = await start(t, { withMail: true });
  await up(call, 'a@mail.ru', 'Anna', 'a', 'n');
  const own = inbox.splice(0);
  await up(call, 'a@mail.ru', 'Evil', 'e', 'x');
  await open(call, own);
  assert.equal((await enter(call, { nick: 'anna', password: auth('n') })).status, 200);
  assert.equal((await asked(call, 'evil')).status, 400);
});

test('старый аккаунт: ключ для ника нужен с паролем, смена пароля его заменяет', async (t) => {
  const { call, signUp } = await start(t);
  const token = (await signUp('a@mail.ru')).access_token;
  const state = async () => (await call('GET', '/nova/summary', { token })).json.byNick;
  await call('PUT', '/nova/profile', { token, body: { nick: 'Old' } });
  assert.equal(await state(), 'once');
  const ready = (c) => call('POST', '/nova/by-nick', { token, body: { password: auth(c), by_nick: { salt, password: auth('n') } } });
  assert.equal((await ready('z')).status, 400, 'одного украденного сеанса мало');
  assert.equal((await ready('a')).status, 204);
  assert.equal(await state(), 'on');
  const change = (from, to, more) => call('PUT', '/auth/v1/user', { token, body: { password: auth(to), current_password: auth(from), ...more } });
  await change('a', 'b', { by_nick: { salt, password: auth('m') } });
  assert.equal((await enter(call, { nick: 'old', password: auth('n') })).status, 400);
  assert.equal((await enter(call, { nick: 'old', password: auth('m') })).status, 200);
  await change('b', 'c');
  assert.equal(await state(), 'once');
  assert.equal((await enter(call, { nick: 'old', password: auth('m') })).status, 400, 'со старым паролем по нику не войти');
});

test('одинаковые старые ники: вход достаётся аккаунту старше', async (t) => {
  const { db } = await start(t);
  for (const [id, nick, at] of [['2', 'NOVA', 2], ['1', 'Nova', 1], ['3', 'x@y', 3]]) {
    await db.run('INSERT INTO users (id, email, pass, confirmed, created, nick) VALUES (?, ?, ?, 1, ?, ?)', id, `${id}@mail.ru`, 'x', at, nick);
  }
  await claimNicks(db);
  await claimNicks(db);
  assert.deepEqual((await db.all('SELECT nick, nick_key FROM users ORDER BY id')).map((r) => [r.nick, r.nick_key]), [['Nova', 'nova'], ['NOVA', ''], ['x@y', '']]);
});

test('ключ для ника не выводится из ключа почты', async () => {
  const one = await newNickAuth('пароль ﬁ');
  assert.match(one.password, /^Nv1![\w-]{43}$/);
  assert.equal(await nickAuth(one.salt, 'пароль fi'), one.password);
  assert.notEqual((await newNickAuth('пароль ﬁ')).password, one.password);
  assert.notEqual((await passwordKeys('a@mail.ru', 'пароль ﬁ')).auth, one.password);
});
