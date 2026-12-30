import { mkdirSync } from 'node:fs';
import { createApp } from './app.js';
import { openDb } from './db.js';
import { createMailer } from './mail.js';
import { providersFrom } from './providers.js';

const { env } = process;
const port = Number(env.PORT) || 3000;
const onRender = env.RENDER === 'true';

// Диск бесплатного сервера стирается при каждом перезапуске: без Turso аккаунты пропали бы.
if (onRender && !env.TURSO_DATABASE_URL) {
  console.error('Не задан TURSO_DATABASE_URL. Добавьте его в Render: Environment.');
  process.exit(1);
}
if (!env.TURSO_DATABASE_URL) mkdirSync('data', { recursive: true });

const db = await openDb(env.TURSO_DATABASE_URL || 'file:data/nova.db', env.TURSO_AUTH_TOKEN);
const app = await createApp({
  db,
  mail: createMailer({ key: env.BREVO_API_KEY, from: env.MAIL_FROM }),
  siteUrl: env.SITE_URL ?? '',
  providers: providersFrom(env),
  // С этим ключом шифруется почта. Потерять его нельзя: без него аккаунты не открыть.
  dataKey: env.DATA_KEY,
  // Сведения о сеансах зашифрованы и без него: ключом доступа к базе, которого в самой базе нет.
  visitKey: env.TURSO_AUTH_TOKEN,
  publicUrl: env.RENDER_EXTERNAL_URL || `http://localhost:${port}`,
  trustProxy: onRender,
  // В журнал не попадают адреса запросов: в ссылках из писем есть токен.
  logger: { level: 'warn' },
});
await app.listen({ port, host: onRender ? '0.0.0.0' : '127.0.0.1' });
console.log(`Nova: http://localhost:${port}`);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => app.close().then(() => process.exit(0)));
