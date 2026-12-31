// Те же вычисления, что в Nova (src/main/cloud/crypto.ts). Менять только вместе:
// иначе аккаунт с сайта не подойдёт к браузеру.
import { scryptAsync } from './vendor/scrypt.js';

const bytes = (text) => new TextEncoder().encode(text);
const toB64 = (raw) => btoa(Array.from(raw, (b) => String.fromCharCode(b)).join(''));
const toB64url = (raw) => toB64(raw).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

async function derive(key, purpose) {
  const base = await crypto.subtle.importKey('raw', key, 'HKDF', false, ['deriveBits']);
  const params = { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: bytes(`nova-${purpose}`) };
  return new Uint8Array(await crypto.subtle.deriveBits(params, base, 256));
}

const stretch = (password, salt) => scryptAsync(bytes(password.normalize('NFKC')), salt, { N: 2 ** 17, r: 8, p: 1, dkLen: 32 });

/** auth уходит на сервер вместо пароля, wrap не покидает эту страницу. */
export async function passwordKeys(email, password) {
  const salt = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes(`nova:${email.trim().toLowerCase()}`)));
  const master = await stretch(password, salt);
  return { auth: `Nv1!${toB64url(await derive(master, 'auth'))}`, wrap: await derive(master, 'wrap') };
}

/** Ключ для входа по нику. Соль случайная, поэтому почту по ней не узнать, а данные он не открывает. */
export const nickAuth = async (salt, password) => `Nv1!${toB64url(await derive(await stretch(password, bytes(`nova-nick:${salt}`)), 'nick'))}`;
export async function newNickAuth(password) {
  const salt = toB64url(crypto.getRandomValues(new Uint8Array(32)));
  return { salt, password: await nickAuth(salt, password) };
}

const aes = (key, use) => crypto.subtle.importKey('raw', key, 'AES-GCM', false, [use]);

// Запись: версия, 12 байт iv, 16 байт метки, данные. WebCrypto держит метку в конце.
export async function seal(key, text, aad) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: bytes(aad) }, await aes(key, 'encrypt'), bytes(text)));
  return toB64(new Uint8Array([1, ...iv, ...out.slice(-16), ...out.slice(0, -16)]));
}
async function unseal(key, sealed, aad) {
  try {
    const raw = fromB64(sealed);
    if (raw[0] !== 1 || raw.length < 29) return null;
    const body = new Uint8Array([...raw.slice(29), ...raw.slice(13, 29)]);
    const out = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: raw.slice(1, 13), additionalData: bytes(aad) }, await aes(key, 'decrypt'), body);
    return new TextDecoder().decode(out);
  } catch {
    return null;
  }
}

const RECOVERY = 'r:';
const MARK = 'k:';
const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const byRecovery = (wrapped) => wrapped.filter((w) => w.startsWith(RECOVERY));
export const byPassword = (wrapped) => wrapped.filter((w) => !w.startsWith(RECOVERY) && !w.startsWith(MARK));

/** Ключ данных, открытый паролем. null, если пароль не подошёл. */
export async function openByPassword(wrap, wrapped) {
  for (const one of byPassword(wrapped)) {
    const root = await unseal(wrap, one, 'vault');
    if (root) return root;
  }
  return null;
}

/** То же ключом восстановления. */
export async function openByRecovery(text, wrapped) {
  const clean = text.toUpperCase().replace(/[\s-]/g, '').replace(/[IL]/g, '1').replace(/O/g, '0');
  if (clean.length !== 32 || [...clean].some((c) => !LETTERS.includes(c))) return null;
  const key = await derive(bytes(clean), 'recovery');
  for (const one of byRecovery(wrapped)) {
    const root = await unseal(key, one.slice(RECOVERY.length), 'recovery');
    if (root) return root;
  }
  return null;
}

/** Что хранится в облаке: ключ данных под паролями и под ключом восстановления. */
export async function pack(root, wraps, recovery) {
  const mark = MARK + toB64url(await derive(fromB64(root), 'mark')).slice(0, 22);
  return [...(await Promise.all(wraps.map((w) => seal(w, root, 'vault')))), ...recovery, mark];
}
