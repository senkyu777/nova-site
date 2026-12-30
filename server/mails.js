import { createHmac, hkdfSync } from 'node:crypto';
import { createSealer } from './visits.js';

/**
 * Почта в базе. С ключом DATA_KEY вместо адреса лежат отпечаток, по которому
 * аккаунт находится при входе, и зашифрованный адрес, который сервер открывает
 * для писем. Без ключа почта хранится как есть.
 * Настоящий адрес от отпечатка отличает знак @: в отпечатке его не бывает.
 */
export function createMails(dataKey = '') {
  if (dataKey && dataKey.length < 32) throw new Error('DATA_KEY слишком короткий: нужно не меньше 32 символов.');
  const sealer = dataKey ? createSealer([dataKey], 'nova-mail-v1') : null;
  const indexKey = dataKey ? Buffer.from(hkdfSync('sha256', dataKey, '', 'nova-mail-index-v1', 32)) : null;
  const index = (email) => (indexKey ? createHmac('sha256', indexKey).update(email).digest('base64url') : email);
  const seal = (email, id) => (sealer ? sealer.seal(email, id) : '');
  const open = (text, id) => {
    const email = sealer?.open(text, id);
    if (typeof email !== 'string') throw new Error('Почта в базе не открылась ключом DATA_KEY.');
    return email;
  };
  const identity = (who) => `${who.provider}:${who.sub}`;
  return {
    sealed: sealer !== null,
    index,
    seal,
    /** Строка из таблицы users с настоящей почтой вместо отпечатка. */
    read: (row) => row && { ...row, email: row.email.includes('@') ? row.email : open(row.sealed, row.id) },
    /** Почта в профиле Google или Apple: она нужна только для показа. */
    sealLinked: (who) => (sealer && who.email ? sealer.seal(who.email, identity(who)) : who.email),
    readLinked: (row) => (!row.email || row.email.includes('@') ? row.email : open(row.email, identity(row))),

    /** Чужим или потерянным ключом почту не открыть, поэтому сервер с ним не запустится. */
    async check(db) {
      const row = await db.one("SELECT value FROM meta WHERE name = 'key-check'");
      if (!row && sealer) {
        await db.run("INSERT INTO meta VALUES ('key-check', ?) ON CONFLICT DO NOTHING", sealer.seal('nova', 'key-check'));
        return this.check(db);
      }
      if (row && !sealer) throw new Error('Почта в базе зашифрована, а DATA_KEY не задан. Верните прежний ключ в Render: Environment.');
      if (row && sealer.open(row.value, 'key-check') !== 'nova') throw new Error('DATA_KEY не подходит к этой базе. Верните прежний ключ в Render: Environment.');
    },

    /** Шифрует то, что записано открыто. Каждая строка меняется целиком и только если открылась обратно. */
    async upgrade(db) {
      if (!sealer) return;
      for (const { id, email } of await db.all("SELECT id, email FROM users WHERE email LIKE '%@%'")) {
        const text = seal(email, id);
        if (open(text, id) !== email) throw new Error('Проверка шифра не прошла.');
        // Одинаковых отпечатков быть не может: вторая строка с той же почтой останется как есть.
        await db.run('UPDATE OR IGNORE users SET email = ?, sealed = ? WHERE id = ? AND email = ?', index(email), text, id, email);
      }
      for (const row of await db.all("SELECT provider, sub, email FROM identities WHERE email LIKE '%@%'")) {
        await db.run('UPDATE identities SET email = ? WHERE provider = ? AND sub = ?', this.sealLinked(row), row.provider, row.sub);
      }
    },
  };
}
