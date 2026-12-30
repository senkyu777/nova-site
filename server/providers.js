import { createPrivateKey, sign } from 'node:crypto';

const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');

/** Apple вместо постоянного секрета принимает подпись, сделанную ключом разработчика. */
export function appleSecret({ team, keyId, key, clientId }, now = Math.floor(Date.now() / 1000)) {
  const body = `${b64({ alg: 'ES256', kid: keyId })}.${b64({ iss: team, iat: now, exp: now + 300, aud: 'https://appleid.apple.com', sub: clientId })}`;
  // В настройках Render перенос строки удобнее записать как \n.
  const pem = createPrivateKey(key.replace(/\\n/g, '\n'));
  return `${body}.${sign('sha256', Buffer.from(body), { key: pem, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
}

/** Сервисы входа, для которых заданы все ключи. */
export function providersFrom(env) {
  const list = {};
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    list.google = {
      clientId: env.GOOGLE_CLIENT_ID,
      secret: () => env.GOOGLE_CLIENT_SECRET,
      issuers: ['https://accounts.google.com', 'accounts.google.com'],
      authorize: 'https://accounts.google.com/o/oauth2/v2/auth',
      token: 'https://oauth2.googleapis.com/token',
      params: { scope: 'openid email profile', prompt: 'select_account' },
    };
  }
  const apple = { team: env.APPLE_TEAM_ID, keyId: env.APPLE_KEY_ID, key: env.APPLE_PRIVATE_KEY, clientId: env.APPLE_CLIENT_ID };
  if (Object.values(apple).every(Boolean)) {
    list.apple = {
      clientId: apple.clientId,
      secret: () => appleSecret(apple),
      issuers: ['https://appleid.apple.com'],
      authorize: 'https://appleid.apple.com/auth/authorize',
      token: 'https://appleid.apple.com/auth/token',
      // С почтой и именем Apple возвращает ответ только формой.
      params: { scope: 'name email', response_mode: 'form_post' },
    };
  }
  return list;
}

/** Меняет код сервиса на данные человека. Ответ приходит прямо от сервиса по HTTPS. */
export async function identify(provider, { code, redirect, nonce }) {
  const res = await fetch(provider.token, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
    headers: { accept: 'application/json' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: provider.clientId, client_secret: provider.secret() }),
  });
  if (!res.ok) throw new Error(`Сервис входа ответил ${res.status}`);
  const claims = JSON.parse(Buffer.from(String((await res.json()).id_token).split('.')[1], 'base64url').toString());
  const good = provider.issuers.includes(claims.iss) && claims.aud === provider.clientId && claims.nonce === nonce
    && claims.exp * 1000 > Date.now() && typeof claims.sub === 'string' && claims.sub;
  if (!good) throw new Error('Сервис входа прислал чужой или устаревший ответ');
  const email = String(claims.email ?? '').trim().toLowerCase();
  const verified = claims.email_verified === true || claims.email_verified === 'true';
  return {
    sub: claims.sub,
    email: verified ? email : '',
    // Только за эти адреса Google отвечает сам. Остальные могли давно сменить владельца.
    owner: verified && provider.issuers.includes('accounts.google.com') && (email.endsWith('@gmail.com') || Boolean(claims.hd)),
    name: String(claims.name ?? ''),
    picture: String(claims.picture ?? ''),
  };
}

const SIGNS = [['image/png', '89504e47'], ['image/jpeg', 'ffd8ff'], ['image/webp', '52494646']];
export const MAX_PICTURE = 60 * 1024;

/** Картинка по первым байтам. SVG и всё остальное не принимается. */
export function pictureOf(raw) {
  const type = raw.length <= MAX_PICTURE && SIGNS.find(([, s]) => raw.subarray(0, s.length / 2).toString('hex') === s)?.[0];
  if (!type || (type === 'image/webp' && raw.subarray(8, 12).toString() !== 'WEBP')) return null;
  return `data:${type};base64,${raw.toString('base64')}`;
}

/** Фото из Google. Другие адреса сервер не открывает. */
export async function googlePicture(address) {
  try {
    const url = new URL(address);
    if (url.protocol !== 'https:' || url.port || !/^lh\d\.googleusercontent\.com$/.test(url.hostname)) return null;
    url.pathname = url.pathname.replace(/=s\d+(-c)?$/, '=s256-c');
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(6000) });
    if (!res.ok || Number(res.headers.get('content-length') ?? 0) > MAX_PICTURE) return null;
    return pictureOf(Buffer.from(await res.arrayBuffer()));
  } catch {
    return null;
  }
}
