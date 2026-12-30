import assert from 'node:assert/strict';
import test from 'node:test';
import { hideEmail } from '../public/js/secret.js';

test('почта на экране скрыта', () => {
  assert.equal(hideEmail('anna.smirnova@gmail.com'), 'an•••••@gmail.com');
  assert.equal(hideEmail('ab@mail.ru'), 'a•••••@mail.ru');
  assert.equal(hideEmail('мусор'), '•••••');
});
