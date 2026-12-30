import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isIP } from 'node:net';
import { Reader } from 'mmdb-lib';

/**
 * Шифр для сведений о входах. Ключ лежит не в базе, а в настройках сервера:
 * по украденной копии базы не узнать, кто и откуда входил.
 */
export function createSealer(secretText) {
  const key = Buffer.from(hkdfSync('sha256', secretText || randomBytes(32), '', 'nova-visits-v1', 32));
  return {
    // Номер сеанса входит в проверку: запись нельзя подставить другому сеансу.
    seal(data, id) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv).setAAD(Buffer.from(id));
      const body = Buffer.concat([cipher.update(JSON.stringify(data)), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64');
    },
    open(text, id) {
      try {
        const raw = Buffer.from(text, 'base64');
        const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12), { authTagLength: 16 }).setAAD(Buffer.from(id)).setAuthTag(raw.subarray(12, 28));
        return JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString());
      } catch {
        return null; // сеанс старше этой записи, или ключ сервера сменился
      }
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

const APPS = [['Edge', /Edg\//], ['Opera', /OPR\//], ['Яндекс Браузер', /YaBrowser\//], ['Firefox', /Firefox\/|FxiOS\//], ['Chrome', /Chrome\/|CriOS\//], ['Safari', /Safari\//]];
const SYSTEMS = [['Windows', /Windows/], ['Android', /Android/], ['iPhone', /iPhone/], ['iPad', /iPad/], ['macOS', /Mac OS X/], ['Linux', /Linux/]];
/** Сама Nova отличается от сайта заголовком, который отправляет только она. */
export function deviceOf(headers) {
  const agent = String(headers['user-agent'] ?? '');
  const find = (list) => list.find(([, sign]) => sign.test(agent))?.[0];
  const app = headers.apikey ? 'Браузер Nova' : find(APPS) ?? 'Неизвестная программа';
  const system = find(SYSTEMS);
  return system ? `${app}, ${system}` : app;
}
