import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import test from 'node:test';
import { appleSecret, pictureOf, providersFrom } from '../server/providers.js';
import { auth, start } from './helpers.js';

const providers = providersFrom({ GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'секрет' });
const site = 'https://nova.example/account.html';
const verifier = 'v'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
const login = (call, email, extra = {}) => call('POST', '/auth/v1/token?grant_type=password', { body: { email, password: auth('a'), ...extra } });

/** Проходит весь путь через поддельный Google, возвращает код для обмена. */
async function google(t, call, who, claims = {}) {
  const go = await call('GET', `/auth/v1/authorize?${new URLSearchParams({ provider: 'google', redirect_to: site, code_challenge: challenge, code_challenge_method: 's256' })}`);
  assert.equal(go.status, 302);
  const sent = new URL(go.headers.location).searchParams;
  const token = { iss: 'https://accounts.google.com', aud: 'id', exp: Date.now() / 1000 + 60, nonce: sent.get('nonce'), email_verified: true, ...who, ...claims };
  t.mock.method(globalThis, 'fetch', async () => Response.json({ id_token: `x.${b64(token)}.x` }));
  const back = await call('GET', `/auth/v1/callback?state=${sent.get('state')}&code=1`);
  t.mock.restoreAll();
  assert.equal((await call('GET', `/auth/v1/callback?state=${sent.get('state')}&code=1`)).status, 410, 'state одноразовый');
  return new URL(back.headers.location).searchParams;
}
const trade = (call, reply, v = verifier) => call('POST', '/auth/v1/token?grant_type=pkce', { body: { auth_code: reply.get('code'), code_verifier: v } });
const anna = { sub: '1', email: 'anna@gmail.com', name: 'Анна' };

test('ник и аватарка', async (t) => {
  const { call, signUp } = await start(t);
  const token = (await signUp('a@mail.ru')).access_token;
  const png = `data:image/png;base64,${Buffer.from('89504e470d0a1a0a00', 'hex').toString('base64')}`;
  assert.equal((await call('PUT', '/nova/profile', { token, body: { nick: '  Нова \u202e\n 1 ', avatar: png } })).status, 204);
  let s = (await call('GET', '/nova/summary', { token })).json;
  assert.deepEqual([s.nick, s.avatar], ['Нова 1', png]);
  assert.equal((await call('PUT', '/nova/profile', { token, body: { nick: 'я'.repeat(33) } })).json.error_code, 'nick_long');
  for (const bad of ['<svg onload=alert(1)>', 'x'.repeat(200)]) {
    assert.equal((await call('PUT', '/nova/profile', { token, body: { avatar: Buffer.from(bad).toString('base64') } })).json.error_code, 'bad_picture');
  }
  await call('PUT', '/nova/profile', { token, body: { avatar: null } });
  s = (await call('GET', '/nova/summary', { token })).json;
  assert.equal(s.avatar, '');
  assert.equal((await call('PUT', '/nova/profile', { body: { nick: 'x' } })).status, 401);
  assert.equal(pictureOf(Buffer.alloc(61 * 1024, 0xff)), null);
});

async function withTwofa(t) {
  const x = await start(t, { withMail: true });
  await x.signUp('a@mail.ru');
  const path = x.inbox.pop().link.replace('http://127.0.0.1', '');
  const page = await x.call('POST', path);
  const token = new URLSearchParams(new URL(page.headers.location ?? /https?:[^"]+access_token[^"]+/.exec(page.text)[0].replaceAll('&amp;', '&')).hash.slice(1)).get('access_token');
  const { id } = (await x.call('POST', '/nova/twofa', { token, body: {} })).json;
  assert.equal((await x.call('PUT', '/nova/twofa', { token, body: { id, code: x.inbox.pop().code } })).status, 204);
  return { ...x, token };
}

test('двухэтапный вход на сайте', async (t) => {
  const { call, inbox, token } = await withTwofa(t);
  const { mfa, access_token } = (await login(call, 'a@mail.ru', { code: true })).json;
  assert.ok(mfa && !access_token);
  const { code } = inbox.pop();
  const send = (c) => call('POST', '/nova/mfa', { body: { id: mfa, code: c } });
  assert.equal((await send(code === '000000' ? '111111' : '000000')).json.error_code, 'code_wrong');
  assert.ok((await send(`${code.slice(0, 3)} ${code.slice(3)}`)).json.access_token);
  assert.equal((await send(code)).json.error_code, 'code_expired', 'код одноразовый');
  const second = (await login(call, 'a@mail.ru', { code: true })).json.mfa;
  const right = inbox.pop().code;
  const wrong = right === '000000' ? '111111' : '000000';
  await Promise.all(Array.from({ length: 6 }, () => call('POST', '/nova/mfa', { body: { id: second, code: wrong } })));
  assert.equal((await call('POST', '/nova/mfa', { body: { id: second, code: right } })).json.error_code, 'code_expired', 'после пяти ошибок код закрыт');
  assert.equal((await call('POST', '/nova/twofa/off', { token, body: { password: auth('b') } })).json.error_code, 'invalid_credentials');
  assert.equal((await call('POST', '/nova/twofa/off', { token, body: { password: auth('a') } })).status, 204);
  assert.ok((await login(call, 'a@mail.ru')).json.access_token);
});

test('двухэтапный вход в Nova: ссылка разрешает один вход', async (t) => {
  const { call, inbox } = await withTwofa(t);
  assert.equal((await login(call, 'a@mail.ru')).json.error_code, 'email_not_confirmed');
  const path = inbox.pop().link.replace('http://127.0.0.1', '');
  assert.match((await call('GET', path)).text, /Allow/);
  assert.equal((await login(call, 'a@mail.ru')).json.error_code, 'email_not_confirmed', 'просмотр ссылки ничего не разрешает');
  assert.match((await call('POST', path)).text, /Sign-in allowed/);
  assert.ok((await login(call, 'a@mail.ru')).json.access_token);
  assert.equal((await login(call, 'a@mail.ru')).json.error_code, 'email_not_confirmed');
});

test('вход через Google создаёт аккаунт и находит его снова', async (t) => {
  const { call } = await start(t, { providers });
  const reply = await google(t, call, anna);
  assert.equal((await trade(call, await google(t, call, anna), 'чужой')).status, 400, 'без секрета вкладки код бесполезен');
  const s = (await trade(call, reply)).json;
  assert.equal(s.user.email, 'anna@gmail.com');
  assert.equal((await trade(call, reply)).status, 400, 'код одноразовый');
  assert.equal((await trade(call, await google(t, call, { ...anna, email: 'new@gmail.com' }))).json.user.id, s.user.id);
  const token = s.access_token;
  const info = (await call('GET', '/nova/summary', { token })).json;
  assert.equal(s.created, true, 'сайт предложит выбрать ник');
  assert.deepEqual([info.nick, info.password, info.linked], ['Анна', false, { google: 'anna@gmail.com' }]);
  for (const password of ['', auth('a')]) assert.notEqual((await login(call, 'anna@gmail.com', { password })).status, 200);
  assert.equal((await call('DELETE', '/nova/link?provider=google', { token })).json.error_code, 'last_login');
  assert.equal((await call('PUT', '/auth/v1/user', { token, body: { password: auth('a') } })).status, 200);
  assert.equal((await login(call, 'anna@gmail.com')).status, 200);
  assert.equal((await call('DELETE', '/nova/link?provider=google', { token })).status, 204);
});

test('Google не открывает чужой аккаунт с той же почтой', async (t) => {
  const { call, db, signUp } = await start(t, { providers });
  const token = (await signUp('anna@gmail.com')).access_token;
  assert.equal((await trade(call, await google(t, call, anna))).json.error_code, 'user_already_exists');
  const reply = await google(t, call, anna);
  assert.equal((await call('POST', '/nova/link', { token, body: { auth_code: reply.get('code'), code_verifier: verifier } })).status, 204);
  assert.equal((await trade(call, await google(t, call, anna))).status, 200);
  const b = (await signUp('b@mail.ru')).access_token;
  const again = await google(t, call, anna);
  assert.equal((await call('POST', '/nova/link', { token: b, body: { auth_code: again.get('code'), code_verifier: verifier } })).json.error_code, 'identity_taken');
  await db.run("UPDATE users SET verified = 1 WHERE email = 'b@mail.ru'");
  assert.equal((await trade(call, await google(t, call, { sub: '2', email: 'b@mail.ru' }))).json.error_code, 'user_already_exists', 'чужой домен Google не удостоверяет');
});

test('поддельные ответы и адреса возврата не принимаются', async (t) => {
  const { call } = await start(t, { providers });
  for (const bad of [{ aud: 'чужой' }, { nonce: 'x' }, { exp: 1 }, { iss: 'https://evil.example' }]) {
    assert.equal((await google(t, call, anna, bad)).get('error'), 'server_error');
  }
  assert.equal((await trade(call, await google(t, call, anna, { email_verified: false }))).json.error_code, 'provider_email_needs_verification');
  for (const redirect_to of ['https://evil.example/account.html', 'https://nova.example.evil.com/account.html']) {
    assert.equal((await call('GET', `/auth/v1/authorize?${new URLSearchParams({ provider: 'google', redirect_to, code_challenge: challenge, code_challenge_method: 's256' })}`)).status, 400);
  }
  assert.equal((await call('GET', '/auth/v1/authorize?provider=apple')).status, 400);
});

test('сброс по почте отвязывает Google того, кто занял чужой адрес', async (t) => {
  const { call, db, inbox, signUp } = await start(t, { withMail: true, providers });
  await signUp('a@mail.ru');
  inbox.pop();
  const { id } = await db.one("SELECT id FROM users WHERE email = 'a@mail.ru'");
  await db.batch([['UPDATE users SET confirmed = 1 WHERE id = ?', id], ["INSERT INTO identities VALUES ('google', '9', ?, 'evil@gmail.com')", id]]);
  await call('POST', '/auth/v1/recover', { body: { email: 'a@mail.ru' } });
  await call('POST', inbox.pop().link.replace('http://127.0.0.1', ''));
  assert.equal((await db.all('SELECT * FROM identities')).length, 0);
});

test('удаление просит пароль и стирает профиль', async (t) => {
  const { app, call, db, signUp } = await start(t, { providers });
  const token = (await signUp('a@mail.ru')).access_token;
  assert.equal((await call('POST', '/nova/delete', { token, body: {} })).status, 400);
  assert.equal((await call('POST', '/nova/delete', { token, body: { password: auth('a') } })).status, 200);
  const g = (await trade(call, await google(t, call, anna))).json.access_token;
  assert.equal((await call('POST', '/nova/delete', { token: g, body: {} })).status, 200);
  await db.run('UPDATE users SET delete_at = 1');
  await app.sweep();
  for (const table of ['users', 'identities', 'avatars', 'sessions']) assert.equal((await db.all(`SELECT * FROM ${table}`)).length, 0, table);
});

test('подпись для Apple проверяется её открытым ключом', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const key = privateKey.export({ type: 'pkcs8', format: 'pem' }).replace(/\n/g, '\\n');
  const [head, body, sign] = appleSecret({ team: 'T', keyId: 'K', key, clientId: 'app' }).split('.');
  assert.ok(verify('sha256', Buffer.from(`${head}.${body}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(sign, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(body, 'base64url')).sub, 'app');
});

test('код для просмотра паролей в Nova', async (t) => {
  const { call, inbox, token } = await withTwofa(t);
  assert.equal((await call('POST', '/nova/reveal', { body: {} })).status, 401);
  const ask = async () => ({ id: (await call('POST', '/nova/reveal', { token, body: {} })).json.id, ...inbox.pop() });
  const send = (id, code) => call('PUT', '/nova/reveal', { token, body: { id, code } });
  const wrong = (code) => (code === '000000' ? '111111' : '000000');
  const first = await ask();
  assert.match(JSON.stringify(first), /парол|passwords/);
  assert.doesNotMatch(JSON.stringify(first), /undefined/);
  assert.equal((await send(first.id, wrong(first.code))).json.error_code, 'code_wrong');
  assert.equal((await call('PUT', '/nova/delete', { token, body: { id: first.id, code: first.code } })).json.error_code, 'code_expired', 'код годится только для паролей');
  assert.equal((await send(first.id, first.code)).status, 204);
  assert.equal((await send(first.id, first.code)).json.error_code, 'code_expired', 'код одноразовый');
  const second = await ask();
  for (let i = 0; i < 5; i++) assert.equal((await send(second.id, wrong(second.code))).json.error_code, 'code_wrong');
  assert.equal((await send(second.id, second.code)).json.error_code, 'code_expired', 'попыток пять');
});
