import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import Fastify from 'fastify';
import fastifyStatic from '@fastify/static';
import { hash, verify } from '@node-rs/argon2';
import { limiter } from './limits.js';

// Сервер отвечает на те же адреса, что и Supabase, но только на те, которыми
// пользуется Nova (src/main/cloud). Поэтому браузеру достаточно сменить адрес.

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const ACCESS_MS = HOUR;
const REFRESH_MS = 90 * DAY;
const LINK_MS = HOUR;
const MAX_BYTES = 50 * 1024 * 1024;
const MAX_PUSH = 200;
const KINDS = ['bookmark', 'history', 'setting', 'theme', 'password', 'extension'];

// Argon2id, 19 МБ памяти: рекомендация OWASP, подходит для сервера с 512 МБ.
const ARGON = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 };

// Пароль превращается в ключ ещё на компьютере. Сам пароль сервер не примет.
const AUTH = /^Nv1![A-Za-z0-9_-]{43}$/;
const EMAIL = /^[^\s@<>"',;:\\()[\]]{1,64}@[a-z0-9.-]{1,190}\.[a-z0-9-]{2,}$/;
const LOOPBACK = /^http:\/\/127\.0\.0\.1:\d{2,5}\/nova\/[\w-]{20,64}$/;

const sha = (text) => createHash('sha256').update(text).digest('base64url');
const secret = () => randomBytes(32).toString('base64url');
const isText = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;

class Refusal extends Error {
  constructor(statusCode, code, text) {
    super(text);
    this.statusCode = statusCode;
    this.code = code;
  }
}
const refuse = (status, code, text) => {
  throw new Refusal(status, code, text);
};

export async function createApp({ db, mail = null, siteUrl = '', publicUrl = '', trustProxy = false, logger = false }) {
  const app = Fastify({ logger, bodyLimit: 64 * 1024 });
  const nobody = await hash(secret(), ARGON);
  const site = siteUrl.replace(/\/$/, '');

  const wrongPassword = limiter(10, 15 * MIN);
  const wrongFromIp = limiter(60, 15 * MIN);
  const signUps = limiter(10, HOUR);
  const letters = limiter(3, HOUR);
  const lettersFromIp = limiter(15, HOUR);
  const requests = limiter(600, MIN);

  // Cloudflare перед Render сам ставит этот заголовок, подделать его снаружи нельзя.
  const ip = (req) => (trustProxy && req.headers['cf-connecting-ip']) || req.ip;

  app.setErrorHandler((e, req, reply) => {
    const status = e.statusCode >= 400 && e.statusCode < 500 ? e.statusCode : 500;
    if (status === 500) req.log.error(e);
    reply.code(status).send({ error_code: e instanceof Refusal ? e.code : status === 500 ? 'server_error' : 'bad_request', msg: status === 500 ? 'Ошибка сервера' : e.message });
  });

  app.addHook('onRequest', async (req, reply) => {
    reply.headers({
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'x-frame-options': 'DENY',
    });
    if (!/^\/(auth|rest|nova)\//.test(req.url)) return;
    // Cookie здесь не используются, поэтому запросы с других сайтов безопасны.
    reply.headers({
      'cache-control': 'no-store',
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization, content-type, apikey, prefer',
      'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE',
      'access-control-max-age': '86400',
    });
    if (req.method === 'OPTIONS') return reply.code(204).send();
    const from = ip(req);
    if (requests.blocked(from)) refuse(429, 'over_request_rate_limit', 'Слишком много запросов');
    requests.hit(from);
  });
  app.options('/*', async (req, reply) => reply.code(204).send());

  // ---------- Сеансы ----------

  async function openSession(user, recovery = false) {
    const [access, refresh] = [secret(), secret()];
    const now = Date.now();
    await db.run(
      'INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?, ?)',
      randomUUID(), user.id, sha(access), now + ACCESS_MS, sha(refresh), now + REFRESH_MS, recovery ? now + HOUR : 0,
    );
    return tokens(user, access, refresh);
  }
  const tokens = (user, access_token, refresh_token) => ({
    access_token,
    refresh_token,
    token_type: 'bearer',
    expires_in: ACCESS_MS / 1000,
    user: { id: user.id, email: user.email },
  });

  /** Проверяется до чтения тела запроса: чужие большие запросы не занимают память. */
  const signedIn = async (req) => {
    const token = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization ?? '')?.[1];
    const row = token && (await db.one(
      `SELECT s.id AS session, s.recovery_until, u.id, u.email, u.pass, u.created, u.bytes
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.access = ? AND s.access_until > ?`,
      sha(token), Date.now(),
    ));
    if (!row) refuse(401, 'bad_jwt', 'Войдите в аккаунт');
    req.me = row;
  };
  const mine = { onRequest: signedIn };

  // ---------- Почта ----------

  const cleanEmail = (raw) => {
    const email = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    if (!EMAIL.test(email)) refuse(400, 'email_address_invalid', 'Проверьте адрес почты');
    return email;
  };
  const cleanAuth = (raw) => {
    if (typeof raw !== 'string' || !AUTH.test(raw)) refuse(422, 'weak_password', 'Пароль должен прийти в виде ключа Nova');
    return raw;
  };
  const cleanRedirect = (raw) => {
    if (typeof raw === 'string' && LOOPBACK.test(raw)) return raw;
    return `${site || publicUrl}/account.html`;
  };

  // Каждое письмо подтверждает пароль, введённый вместе с ним: повторная
  // регистрация на чужую почту не подменит пароль из первого письма.
  async function sendLink(req, user, type, redirect, pass = null) {
    if (letters.blocked(user.email) || lettersFromIp.blocked(ip(req))) {
      refuse(429, 'over_email_send_rate_limit', 'Письма отправлялись слишком часто. Попробуйте через час');
    }
    letters.hit(user.email);
    lettersFromIp.hit(ip(req));
    const token = secret();
    await db.run('INSERT INTO links VALUES (?, ?, ?, ?, ?, ?)', sha(token), user.id, type, redirect, Date.now() + LINK_MS, pass);
    const link = `${publicUrl}/auth/v1/verify?token=${token}`;
    const [subject, text] = type === 'signup'
      ? ['Подтвердите почту в Nova', `Чтобы закончить регистрацию в Nova, откройте ссылку:\n\n${link}\n\nОна действует час. Если вы не создавали аккаунт, ничего не делайте.`]
      : ['Новый пароль для Nova', `Чтобы задать новый пароль, откройте ссылку:\n\n${link}\n\nОна действует час. Если вы об этом не просили, ничего не делайте: пароль останется прежним.`];
    await mail(user.email, subject, text);
  }

  // ---------- Вход ----------

  app.get('/auth/v1/settings', async () => ({
    external: { email: true, google: false, azure: false },
    nova: { mail: mail !== null },
  }));

  app.post('/auth/v1/signup', async (req) => {
    const email = cleanEmail(req.body?.email);
    const auth = cleanAuth(req.body?.password);
    if (signUps.blocked(ip(req))) refuse(429, 'over_request_rate_limit', 'Слишком много регистраций. Попробуйте позже');
    signUps.hit(ip(req));
    const redirect = cleanRedirect(req.query.redirect_to);
    const pass = await hash(auth, ARGON);
    const user = { id: randomUUID(), email };
    const added = await db.run(
      'INSERT INTO users (id, email, pass, confirmed, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT (email) DO NOTHING',
      user.id, email, pass, mail ? 0 : 1, Date.now(),
    );
    if (!added) {
      const old = await db.one('SELECT id, email, confirmed FROM users WHERE email = ?', email);
      if (!mail || !old || old.confirmed) refuse(422, 'user_already_exists', 'Аккаунт с этой почтой уже есть');
      user.id = old.id;
    }
    if (!mail) return openSession(user);
    await sendLink(req, user, 'signup', redirect, pass);
    return user;
  });

  app.post('/auth/v1/token', async (req) => {
    if (req.query.grant_type === 'refresh_token') {
      const refresh = String(req.body?.refresh_token ?? '');
      const row = await db.one(
        'SELECT s.id AS session, u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.refresh = ? AND s.refresh_until > ?',
        sha(refresh), Date.now(),
      );
      if (!row) refuse(400, 'refresh_token_not_found', 'Сеанс закончился');
      // Токен обновления остаётся прежним: если ответ потеряется, человек не вылетит из аккаунта.
      const access = secret();
      await db.run('UPDATE sessions SET access = ?, access_until = ?, refresh_until = ? WHERE id = ?',
        sha(access), Date.now() + ACCESS_MS, Date.now() + REFRESH_MS, row.session);
      return tokens(row, access, refresh);
    }
    if (req.query.grant_type !== 'password') refuse(400, 'unsupported_grant_type', 'Такой способ входа не поддерживается');

    const email = cleanEmail(req.body?.email);
    const auth = String(req.body?.password ?? '').slice(0, 100);
    if (wrongPassword.blocked(email) || wrongFromIp.blocked(ip(req))) {
      refuse(429, 'over_request_rate_limit', 'Слишком много попыток. Подождите 15 минут');
    }
    // Считаем до проверки: иначе одновременные запросы обошли бы предел.
    wrongPassword.hit(email);
    wrongFromIp.hit(ip(req));
    const user = await db.one('SELECT id, email, pass, confirmed FROM users WHERE email = ?', email);
    // Без аккаунта проверка длится столько же, поэтому по времени ответа его не найти.
    const ok = await verify(user?.pass ?? nobody, auth);
    if (!user || !ok) refuse(400, 'invalid_credentials', 'Неверная почта или пароль');
    wrongPassword.clear(email);
    if (!user.confirmed) refuse(400, 'email_not_confirmed', 'Сначала подтвердите почту по ссылке из письма');
    return openSession(user);
  });

  app.post('/auth/v1/recover', async (req) => {
    if (!mail) refuse(400, 'mail_disabled', 'Сброс пароля по почте не настроен на этом сервере');
    const email = cleanEmail(req.body?.email);
    const user = await db.one('SELECT id, email FROM users WHERE email = ? AND confirmed = 1', email);
    // Есть ли такой аккаунт, не сообщаем. Письмо уходит в фоне: время ответа тоже ничего не выдаёт.
    if (user) sendLink(req, user, 'recovery', cleanRedirect(req.query.redirect_to)).catch((e) => req.log.error(e));
    return {};
  });

  // Почтовые программы сами открывают ссылки из писем. Поэтому ссылка только
  // показывает кнопку, а срабатывает нажатие.
  const linkPage = (reply, title, body, target = '') => {
    let origin = '';
    try {
      origin = new URL(target).origin;
    } catch { /* ошибка или относительный адрес */ }
    return reply
      .header('content-security-policy', `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${origin}; frame-ancestors 'none'; base-uri 'none'`)
      .type('text/html; charset=utf-8')
      .send(`<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Nova</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#05070f;color:#e6ebfa;font:18px/1.5 'Segoe UI',system-ui,sans-serif;text-align:center}main{padding:24px;max-width:30em}h1{font-size:26px}button{font:inherit;font-weight:600;border:0;border-radius:14px;padding:14px 26px;background:#6c9dff;color:#05070f;cursor:pointer}</style>
<main><h1>${title}</h1>${body}</main></html>`);
  };
  const findLink = (token) => db.one(
    'SELECT l.type, l.redirect, l.pass, u.id, u.email FROM links l JOIN users u ON u.id = l.user_id WHERE l.token = ? AND l.until > ?',
    sha(String(token ?? '')), Date.now(),
  );
  const deadLink = (reply) => linkPage(reply.code(410), 'Ссылка больше не действует', '<p>Она устарела или уже использована. Запросите новую.</p>');

  app.get('/auth/v1/verify', async (req, reply) => {
    const link = await findLink(req.query.token);
    if (!link) return deadLink(reply);
    const signup = link.type === 'signup';
    return linkPage(reply, signup ? 'Подтвердите почту' : 'Новый пароль',
      `<form method="post"><button>${signup ? 'Подтвердить' : 'Продолжить'}</button></form>`, link.redirect);
  });
  app.addContentTypeParser('application/x-www-form-urlencoded', { parseAs: 'string' }, (req, body, done) => done(null, {}));
  app.post('/auth/v1/verify', async (req, reply) => {
    const link = await findLink(req.query.token);
    const used = link && (await db.run('DELETE FROM links WHERE token = ?', sha(String(req.query.token))));
    if (!used) return deadLink(reply);
    if (link.type === 'signup') {
      await db.batch([
        ['UPDATE users SET confirmed = 1, pass = ? WHERE id = ? AND confirmed = 0', link.pass, link.id],
        ['DELETE FROM links WHERE user_id = ?', link.id],
      ]);
    }
    const s = await openSession(link, link.type === 'recovery');
    const hashPart = new URLSearchParams({ access_token: s.access_token, refresh_token: s.refresh_token, expires_in: String(s.expires_in), type: link.type });
    return reply.redirect(`${link.redirect}#${hashPart}`, 303);
  });

  app.get('/auth/v1/user', mine, async ({ me }) => ({ id: me.id, email: me.email, created_at: new Date(me.created).toISOString() }));

  app.put('/auth/v1/user', mine, async (req) => {
    const { me } = req;
    const next = cleanAuth(req.body?.password);
    if (me.recovery_until < Date.now()) {
      if (wrongPassword.blocked(me.email)) refuse(429, 'over_request_rate_limit', 'Слишком много попыток. Подождите 15 минут');
      wrongPassword.hit(me.email);
      if (!(await verify(me.pass, String(req.body?.current_password ?? '')))) refuse(400, 'invalid_credentials', 'Текущий пароль не подошёл');
      wrongPassword.clear(me.email);
    }
    if (await verify(me.pass, next)) refuse(422, 'same_password', 'Новый пароль совпадает со старым');
    // Остальные устройства выходят: пароль часто меняют, когда его узнал кто-то ещё.
    await db.batch([
      ['UPDATE users SET pass = ? WHERE id = ?', await hash(next, ARGON), me.id],
      ['UPDATE sessions SET recovery_until = 0 WHERE id = ?', me.session],
      ['DELETE FROM sessions WHERE user_id = ? AND id <> ?', me.id, me.session],
      ['DELETE FROM links WHERE user_id = ?', me.id],
    ]);
    return { id: me.id, email: me.email };
  });

  app.post('/auth/v1/logout', mine, async (req, reply) => {
    if (req.query.scope === 'others') await db.run('DELETE FROM sessions WHERE user_id = ? AND id <> ?', req.me.id, req.me.session);
    else await db.run('DELETE FROM sessions WHERE id = ?', req.me.session);
    return reply.code(204).send();
  });

  // ---------- Данные. Чужие строки недоступны: user_id берётся только из сеанса ----------

  const eq = (value) => /^eq\.(.+)$/.exec(value ?? '')?.[1];
  const ownOnly = (req) => {
    const asked = eq(req.query.user_id);
    if (asked !== undefined && asked !== req.me.id) refuse(403, '42501', 'Это чужие данные');
  };
  const cleanVault = (raw) => {
    if (!Array.isArray(raw) || !raw.length || raw.length > 12 || !raw.every((w) => isText(w, 400))) refuse(400, 'bad_request', 'Неверный ключ данных');
    return JSON.stringify(raw);
  };

  app.get('/rest/v1/nova_vault', mine, async ({ me }) =>
    (await db.all('SELECT wrapped FROM vault WHERE user_id = ?', me.id)).map((r) => ({ wrapped: JSON.parse(r.wrapped) })));
  app.post('/rest/v1/nova_vault', mine, async (req, reply) => {
    await db.run('INSERT INTO vault VALUES (?, ?) ON CONFLICT (user_id) DO NOTHING', req.me.id, cleanVault(req.body?.wrapped));
    return reply.code(201).send();
  });
  app.patch('/rest/v1/nova_vault', mine, async (req, reply) => {
    ownOnly(req);
    await db.run('UPDATE vault SET wrapped = ? WHERE user_id = ?', cleanVault(req.body?.wrapped), req.me.id);
    return reply.code(204).send();
  });
  app.delete('/rest/v1/nova_vault', mine, async (req, reply) => {
    ownOnly(req);
    await db.run('DELETE FROM vault WHERE user_id = ?', req.me.id);
    return reply.code(204).send();
  });

  app.get('/rest/v1/nova_items', mine, async (req) => {
    const after = Number(/^gt\.(\d{1,15})$/.exec(req.query.rev ?? '')?.[1] ?? 0);
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 500, 1), 500);
    return db.all('SELECT id, kind, data, time, rev FROM items WHERE user_id = ? AND rev > ? ORDER BY rev LIMIT ?', req.me.id, after, limit);
  });

  const goodItem = (r) => r && isText(r.id, 64) && KINDS.includes(r.kind) && isText(r.data, 200_000) && Number.isSafeInteger(r.time) && r.time >= 0;

  app.post('/rest/v1/nova_items', { ...mine, bodyLimit: 16 * 1024 * 1024 }, async (req, reply) => {
    const { me } = req;
    const rows = Array.isArray(req.body) ? req.body : [req.body];
    if (!rows.length || rows.length > MAX_PUSH || !rows.every(goodItem)) refuse(400, 'bad_request', 'Неверные записи');
    if (rows.some((r) => r.user_id !== undefined && r.user_id !== me.id)) refuse(403, '42501', 'Это чужие данные');
    const size = rows.reduce((n, r) => n + r.data.length, 0);
    if (me.bytes + size > MAX_BYTES) refuse(413, 'quota', 'Место в облаке закончилось');
    // Номера выдаются в той же операции, что и запись: другое устройство не пропустит изменение.
    await db.batch([
      ['UPDATE users SET rev = rev + ? WHERE id = ?', rows.length, me.id],
      ...rows.map((r, i) => [
        `INSERT INTO items (user_id, id, kind, data, time, rev)
         SELECT id, ?, ?, ?, ?, rev - ? FROM users WHERE id = ?
         ON CONFLICT (user_id, id) DO UPDATE SET kind = excluded.kind, data = excluded.data, time = excluded.time, rev = excluded.rev
         WHERE excluded.time >= items.time`,
        r.id, r.kind, r.data, r.time, rows.length - 1 - i, me.id,
      ]),
    ]);
    return reply.code(201).send();
  });

  app.delete('/rest/v1/nova_items', mine, async (req, reply) => {
    ownOnly(req);
    const kind = eq(req.query.kind);
    const before = /^lt\.(\d{1,15})$/.exec(req.query.time ?? '')?.[1];
    if (kind === undefined && before === undefined) {
      // Стереть всё можно только с явным user_id, а не случайным запросом без условий.
      if (eq(req.query.user_id) === undefined) refuse(400, 'bad_request', 'Не указано, что удалить');
      await db.run('DELETE FROM items WHERE user_id = ?', req.me.id);
    } else {
      if (!KINDS.includes(kind) || before === undefined) refuse(400, 'bad_request', 'Не указано, что удалить');
      await db.run('DELETE FROM items WHERE user_id = ? AND kind = ? AND time < ?', req.me.id, kind, Number(before));
    }
    return reply.code(204).send();
  });

  app.post('/rest/v1/rpc/nova_delete_me', mine, async ({ me }, reply) => {
    await db.batch([
      ...['items', 'vault', 'sessions', 'links'].map((t) => [`DELETE FROM ${t} WHERE user_id = ?`, me.id]),
      ['DELETE FROM users WHERE id = ?', me.id],
    ]);
    return reply.code(204).send();
  });

  // ---------- Только для сайта ----------

  app.get('/nova/summary', mine, async ({ me }) => {
    const [kinds, devices] = await Promise.all([
      db.all('SELECT kind, count(*) AS n FROM items WHERE user_id = ? GROUP BY kind', me.id),
      db.one('SELECT count(*) AS n FROM sessions WHERE user_id = ? AND refresh_until > ?', me.id, Date.now()),
    ]);
    return { kinds: Object.fromEntries(kinds.map((k) => [k.kind, k.n])), bytes: me.bytes, limit: MAX_BYTES, sessions: devices.n };
  });
  app.get('/nova/health', async () => ({ ok: true }));

  const sweep = async () => {
    const now = Date.now();
    await db.batch([
      ['DELETE FROM sessions WHERE refresh_until < ?', now],
      ['DELETE FROM links WHERE until < ?', now],
    ]);
  };
  await sweep();
  const timer = setInterval(() => sweep().catch((e) => app.log.error(e)), 6 * HOUR);
  timer.unref();
  app.addHook('onClose', async () => clearInterval(timer));

  await app.register(fastifyStatic, {
    root: fileURLToPath(new URL('../public', import.meta.url)),
    setHeaders: (res, path) => {
      if (path.endsWith('.html')) {
        res.header('content-security-policy', "default-src 'self'; connect-src 'self' https://api.github.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
      }
    },
  });
  return app;
}
