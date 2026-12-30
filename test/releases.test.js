import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location ??= { hostname: 'localhost', origin: '' };
const { readNotes, versionOf } = await import('../public/js/releases.js');

test('описание выпуска делится на разделы без приписки про подпись', () => {
  assert.deepEqual(readNotes('Новое:\r\n\r\n- Раз: **два**.\n- <b>три</b>\n\nПросто текст.\n\nУстановщик не подписан цифровой подписью: «Подробнее».'),
    [{ title: 'Новое', items: ['Раз: два.', '<b>три</b>'], notes: ['Просто текст.'] }]);
  assert.deepEqual(readNotes(null), []);
  assert.equal(versionOf({ tag_name: 'v1.7.1' }), '1.7.1');
  assert.equal(versionOf({ tag_name: 'v1"><img>' }), null);
});
