import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeAppPassword,
  normalizeRecipientList,
  sanitizeHeaderText,
} from './mailer.ts';

test('normalizeAppPassword strips spaces from 16-char Google App Passwords', () => {
  assert.equal(normalizeAppPassword(' abcd efgh ijkl mnop '), 'abcdefghijklmnop');
  assert.equal(normalizeAppPassword(undefined), '');
});

test('sanitizeHeaderText strips CRLF injection and quotes', () => {
  assert.equal(
    sanitizeHeaderText('PT. "Cipta"\r\nBcc: evil@example.com'),
    "PT. 'Cipta' Bcc: evil@example.com"
  );
});

test('normalizeRecipientList deduplicates, lowercases, and drops invalid addresses', () => {
  const result = normalizeRecipientList([
    'Admin@Example.com',
    'ragil@gmail.com',
    'admin@example.com',
    'not-an-email',
    '',
  ]);
  assert.deepEqual(result, ['admin@example.com', 'ragil@gmail.com']);

  const fromCsv = normalizeRecipientList('a@test.com; B@Test.com, invalid');
  assert.deepEqual(fromCsv, ['a@test.com', 'b@test.com']);
});
