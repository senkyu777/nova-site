import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../server/app.js';
import { openDb } from '../server/db.js';

export const auth = (c) => `Nv1!${c.repeat(43)}`;

/** Настоящий сервер на временной базе. */
export async function start(t, { withMail = false, providers = {}, dataKey = '' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'nova-'));
  const db = await openDb(`file:${join(dir, 'test.db')}`);
  const inbox = [];
  const app = await createApp({
    db,
    mail: withMail ? async (to, subject, text) => void inbox.push({ to, subject, text, link: /http\S+/.exec(text)?.[0], code: /\b\d{6}\b/.exec(subject)?.[0] }) : null,
    providers,
    dataKey,
    siteUrl: 'https://nova.example',
    publicUrl: 'http://127.0.0.1',
  });
  t.after(async () => {
    await app.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const call = async (method, url, { token, body, headers = {} } = {}) => {
    const res = await app.inject({
      method, url,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
      ...(body === undefined ? {} : { payload: body }),
    });
    let json = null;
    try { json = res.json(); } catch { /* пустой ответ */ }
    return { status: res.statusCode, json, headers: res.headers, text: res.body };
  };
  const signUp = async (email, password = auth('a')) => (await call('POST', '/auth/v1/signup', { body: { email, password } })).json;
  return { app, db, inbox, call, signUp };
}
