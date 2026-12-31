import { createClient } from '@libsql/client';

// Записи синхронизации зашифрованы на компьютере человека: сервер видит только
// их вид, размер и время изменения.
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    pass TEXT NOT NULL,
    confirmed INTEGER NOT NULL,
    created INTEGER NOT NULL,
    rev INTEGER NOT NULL DEFAULT 0,
    bytes INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    access TEXT NOT NULL UNIQUE,
    access_until INTEGER NOT NULL,
    refresh TEXT NOT NULL UNIQUE,
    refresh_until INTEGER NOT NULL,
    recovery_until INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)`,
  `CREATE TABLE IF NOT EXISTS links (
    token TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    redirect TEXT NOT NULL,
    until INTEGER NOT NULL,
    pass TEXT
  )`,
  `CREATE TABLE IF NOT EXISTS vault (user_id TEXT PRIMARY KEY, wrapped TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS items (
    user_id TEXT NOT NULL,
    id TEXT NOT NULL,
    kind TEXT NOT NULL,
    data TEXT NOT NULL,
    time INTEGER NOT NULL,
    rev INTEGER NOT NULL,
    PRIMARY KEY (user_id, id)
  )`,
  `CREATE INDEX IF NOT EXISTS items_rev ON items (user_id, rev)`,
  // Занятое место считает сама база, поэтому оно не разойдётся с записями.
  `CREATE TRIGGER IF NOT EXISTS items_add AFTER INSERT ON items BEGIN
    UPDATE users SET bytes = bytes + length(new.data) WHERE id = new.user_id; END`,
  `CREATE TRIGGER IF NOT EXISTS items_edit AFTER UPDATE OF data ON items BEGIN
    UPDATE users SET bytes = bytes + length(new.data) - length(old.data) WHERE id = new.user_id; END`,
  `CREATE TRIGGER IF NOT EXISTS items_drop AFTER DELETE ON items BEGIN
    UPDATE users SET bytes = bytes - length(old.data) WHERE id = old.user_id; END`,
];

const LATER = [
  `CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  // Метки знакомых устройств: о входе с нового приходит письмо.
  `CREATE TABLE IF NOT EXISTS known (user_id TEXT NOT NULL, mark TEXT NOT NULL, PRIMARY KEY (user_id, mark))`,
  `CREATE TABLE IF NOT EXISTS avatars (user_id TEXT PRIMARY KEY, data TEXT NOT NULL)`,
  // Google и Apple, привязанные к аккаунту.
  `CREATE TABLE IF NOT EXISTS identities (
    provider TEXT NOT NULL,
    sub TEXT NOT NULL,
    user_id TEXT NOT NULL,
    email TEXT NOT NULL,
    PRIMARY KEY (provider, sub)
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS identities_user ON identities (user_id, provider)`,
  // Начатый вход через сервис. Человек известен после возвращения, поле who.
  `CREATE TABLE IF NOT EXISTS oauth (
    id TEXT PRIMARY KEY,
    provider TEXT NOT NULL,
    nonce TEXT NOT NULL,
    redirect TEXT NOT NULL,
    challenge TEXT NOT NULL,
    until INTEGER NOT NULL,
    who TEXT
  )`,
  // Коды из писем и разрешённые входы.
  `CREATE TABLE IF NOT EXISTS codes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    purpose TEXT NOT NULL,
    code TEXT NOT NULL,
    until INTEGER NOT NULL,
    tries INTEGER NOT NULL DEFAULT 0
  )`,
  // Ник из неподтверждённой регистрации. Он закрепится, когда откроют ссылку из того же письма.
  `CREATE TABLE IF NOT EXISTS wishes (token TEXT PRIMARY KEY, user_id TEXT NOT NULL, data TEXT NOT NULL)`,
];

// Столбцы, которых не было в первой версии. verified: почту подтвердили письмом или через Google.
const COLUMNS = [
  "users ADD COLUMN nick TEXT NOT NULL DEFAULT ''",
  'users ADD COLUMN verified INTEGER NOT NULL DEFAULT 0',
  'users ADD COLUMN twofa INTEGER NOT NULL DEFAULT 0',
  // Когда удалить аккаунт. 0: не удалять.
  'users ADD COLUMN delete_at INTEGER NOT NULL DEFAULT 0',
  // Зашифрованные сведения о входе: устройство, адрес, страна и время.
  "sessions ADD COLUMN info TEXT NOT NULL DEFAULT ''",
  // Зашифрованная почта. В столбце email тогда лежит её отпечаток.
  "users ADD COLUMN sealed TEXT NOT NULL DEFAULT ''",
  // Ник без различий в регистре: по нему входят, у двух людей он не совпадёт. Пусто: по нику не войти.
  "users ADD COLUMN nick_key TEXT NOT NULL DEFAULT ''",
  // Соль и ключ для входа по нику. Они отдельные: соль для входа по почте выдала бы саму почту.
  "users ADD COLUMN nick_salt TEXT NOT NULL DEFAULT ''",
  "users ADD COLUMN nick_pass TEXT NOT NULL DEFAULT ''",
];

export async function openDb(url, authToken) {
  const client = createClient({ url, authToken, intMode: 'number' });
  await client.batch([...SCHEMA, ...LATER], 'write');
  for (const column of COLUMNS) {
    await client.execute(`ALTER TABLE ${column}`).catch((e) => {
      if (!/duplicate column/i.test(String(e?.message))) throw e;
    });
  }
  await client.execute("CREATE UNIQUE INDEX IF NOT EXISTS users_nick ON users (nick_key) WHERE nick_key <> ''");
  return {
    all: async (sql, ...args) => (await client.execute({ sql, args })).rows,
    one: async (sql, ...args) => (await client.execute({ sql, args })).rows[0] ?? null,
    run: async (sql, ...args) => (await client.execute({ sql, args })).rowsAffected,
    /** Всё или ничего. */
    batch: (list) => client.batch(list.map(([sql, ...args]) => ({ sql, args })), 'write'),
    close: () => client.close(),
  };
}
