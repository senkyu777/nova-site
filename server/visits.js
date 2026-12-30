import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isIP } from 'node:net';
import { Reader } from 'mmdb-lib';

/**
 * Шифр для сведений о входах. Ключ лежит не в базе, а в настройках сервера:
 * по украденной копии базы не узнать, кто и откуда входил.
 */
export function createSealer(secrets, purpose = 'nova-visits-v1') {
  // Шифрует первый ключ, а открывают все: после смены ключа прежние записи читаются.
  const keys = secrets.filter(Boolean).concat(secrets.some(Boolean) ? [] : [randomBytes(32)])
    .map((text) => Buffer.from(hkdfSync('sha256', text, '', purpose, 32)));
  return {
    // Номер сеанса входит в проверку: запись нельзя подставить другому сеансу.
    seal(data, id) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', keys[0], iv).setAAD(Buffer.from(id));
      const body = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
    },
    /** Метка, по которой нельзя узнать, что под ней. */
    mark: (text) => createHmac('sha256', keys[0]).update(text).digest('base64url'),
    open(text, id) {
      const raw = Buffer.from(text, 'base64');
      for (const key of keys) try {
        const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(id)).setAuthTag(raw.subarray(12, 28));
        return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString());
      } catch { /* сеанс старше этой записи, или ключ другой */ }
      return null;
    },
  };
}

let countries;
/** Страна по адресу. База лежит рядом с сервером, адреса никуда не отправляются. */
export function countryOf(ip) {
  try {
    countries ??= new Reader(readFileSync(createRequire(import.meta.url).resolve('@ip-location-db/geo-whois-asn-country-mmdb/geo-whois-asn-country.mmdb')));
    return (isIP(ip) && countries.get(ip)?.country_code) || '';
  } catch {
    return '';
  }
}

const APPS = [['Edge', /Edg\//], ['Opera', /OPR\//], ['Yandex Browser', /YaBrowser\//], ['Firefox', /Firefox\/|FxiOS\//], ['Chrome', /Chrome\/|CriOS\//], ['Safari', /Safari\//]];
const SYSTEMS = [['Windows', /Windows/], ['Android', /Android/], ['iPhone', /iPhone/], ['iPad', /iPad/], ['macOS', /Mac OS X/], ['Linux', /Linux/]];
/** Сама Nova отличается от сайта заголовком, который отправляет только она. */
export function deviceOf(headers) {
  const agent = String(headers['user-agent'] ?? '');
  const find = (list) => list.find(([, sign]) => sign.test(agent))?.[0];
  const app = headers.apikey ? 'Nova browser' : find(APPS) ?? 'Unknown app';
  const system = find(SYSTEMS);
  return system ? `${app}, ${system}` : app;
}
