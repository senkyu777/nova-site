/** Ник для показа: без невидимых знаков и лишних пробелов. */
export const cleanNick = (raw) => String(raw ?? '').normalize('NFC').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, '').replace(/\s+/g, ' ').trim();

/** Ник для сравнения: «Nova» и «nova» один и тот же. Пусто, если для входа он не годится: знак @ бывает только в почте. */
export function nickKey(raw) {
  const nick = cleanNick(cleanNick(raw).normalize('NFKC').toLowerCase());
  const size = [...cleanNick(raw)].length;
  return size < 2 || size > 32 || nick.includes('@') ? '' : nick;
}

export const isNickTaken = (e) => /UNIQUE constraint failed: users\.nick_key/.test(String(e?.message));

/** Закрепляет ники, выбранные раньше. Одинаковый достаётся тому, чей аккаунт старше, у остальных он только для показа. */
export async function claimNicks(db) {
  for (const { id, nick, nick_key: old } of await db.all("SELECT id, nick, nick_key FROM users WHERE nick <> '' ORDER BY created, id")) {
    const key = nickKey(nick);
    if (key !== old) await db.run('UPDATE OR IGNORE users SET nick_key = ? WHERE id = ? AND nick = ?', key, id, nick);
  }
}
