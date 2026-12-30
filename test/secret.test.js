import assert from 'node:assert/strict';
import test from 'node:test';
import { hideEmail, hideIp } from '../public/js/secret.js';

test('почта на экране скрыта', () => {
  assert.equal(hideEmail('anna.smirnova@gmail.com'), 'an•••••@gmail.com');
  assert.equal(hideEmail('ab@mail.ru'), 'a•••••@mail.ru');
  assert.equal(hideEmail('мусор'), '•••••');
});

test('адрес сети на экране скрыт', () => {
  assert.equal(hideIp('93.184.216.34'), '93.•••.•••.•••');
  assert.equal(hideIp('2001:db8::1'), '2001:••••:••••');
});
