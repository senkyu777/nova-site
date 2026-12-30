import assert from 'node:assert/strict';
import test from 'node:test';
import { createApp } from '../server/app.js';
import { createMails } from '../server/mails.js';
import { auth, start } from './helpers.js';

const KEY = 'k'.repeat(40);
const login = (call, options = {}) => call('POST', '/auth/v1/token?grant_type=password', { body: { email: 'a@mail.ru', password: auth('a') }, ...options });

test('почта в базе зашифрована, а вход и профиль работают', async (t) => {
  const { call, db, signUp } = await start(t, { dataKey: KEY });
  const { access_token: token } = await signUp('A@mail.ru');
  await signUp('b@mail.ru');
  for (const row of await db.all('SELECT * FROM users')) assert.ok(!JSON.stringify(row).includes('mail.ru'));
  assert.equal((await call('GET', '/auth/v1/user', { token })).json.email, 'a@mail.ru');
  assert.equal((await login(call)).json.user.email, 'a@mail.ru');
  assert.equal((await call('POST', '/auth/v1/signup', { body: { email: 'a@mail.ru', password: auth('a') } })).status, 422);
  assert.equal((await call('GET', '/auth/v1/settings')).json.nova.sealed, true);
});

test('открытая почта шифруется при запуске с ключом, аккаунт остаётся', async (t) => {
  const { app, call, db, signUp } = await start(t);
  const before = (await signUp('a@mail.ru')).refresh_token;
  await db.run("INSERT INTO identities SELECT 'google', '7', id, 'a@gmail.com' FROM users");
  await app.close();
  const next = await createApp({ db, dataKey: KEY });
  t.after(() => next.close());
  const { email, sealed } = await db.one('SELECT email, sealed FROM users');
  assert.ok(!email.includes('@') && sealed.length > 30);
  assert.ok(!(await db.one('SELECT email FROM identities')).email.includes('@'));
  const post = (url, payload) => next.inject({ method: 'POST', url, payload });
  assert.equal((await post('/auth/v1/token?grant_type=password', { email: 'a@mail.ru', password: auth('a') })).json().user.email, 'a@mail.ru');
  const token = (await post('/auth/v1/token?grant_type=refresh_token', { refresh_token: before })).json().access_token;
  const info = (await next.inject({ url: '/nova/summary', headers: { authorization: `Bearer ${token}` } })).json();
  assert.equal(info.linked.google, 'a@gmail.com');
  await next.sweep();
  assert.equal((await db.one('SELECT email FROM users')).email, email, 'повторный проход ничего не меняет');
  await assert.rejects(createApp({ db }), /DATA_KEY не задан/);
  await assert.rejects(createApp({ db, dataKey: 'x'.repeat(40) }), /DATA_KEY не подходит/);
  assert.throws(() => createMails('коротко'), /слишком короткий/);
});

test('о входе с незнакомого устройства приходит письмо', async (t) => {
  const { call, inbox, signUp } = await start(t, { withMail: true, dataKey: KEY });
  await signUp('a@mail.ru');
  await call('POST', inbox.pop().link.replace('http://127.0.0.1', ''), { body: {} });
  const agent = 'Mozilla/5.0 (Windows NT 10.0) Chrome/140 Safari/537.36';
  await login(call);
  assert.equal(inbox.length, 0, 'то же устройство');
  await login(call, { headers: { 'user-agent': agent } });
  const letter = inbox.pop();
  assert.equal(letter.to, 'a@mail.ru');
  assert.match(letter.text, /Device: Chrome, Windows[^]*account\.html#account/);
  await login(call, { headers: { 'user-agent': agent } });
  assert.equal(inbox.length, 0, 'второй раз устройство уже знакомо');
  await login(call, { headers: { 'user-agent': agent, apikey: 'k' } });
  assert.match(inbox.pop().text, /Устройство: Браузер Nova, Windows/);
});

test('язык писем и страниц', async (t) => {
  const { call, inbox } = await start(t, { withMail: true });
  const ask = (headers) => call('POST', '/auth/v1/signup', { body: { email: 'a@mail.ru', password: auth('a') }, headers });
  await ask({});
  assert.equal(inbox.at(-1).subject, 'Confirm your email for Nova');
  await ask({ 'accept-language': 'ru' });
  assert.equal(inbox.at(-1).subject, 'Подтвердите почту в Nova');
  const page = await call('GET', inbox.at(-1).link.replace('http://127.0.0.1', ''));
  assert.match(page.text, /lang="ru"[^]*Подтвердить/);
  assert.match((await call('GET', '/auth/v1/verify?token=x')).text, /no longer works/);
});
