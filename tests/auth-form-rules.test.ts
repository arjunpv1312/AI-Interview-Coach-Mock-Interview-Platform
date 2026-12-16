import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePasswordStrength,
  isValidAuthEmail,
  normalizeAuthEmail,
  sanitizeDisplayName,
  validateAuthFormSubmission,
} from '../src/lib/authFormRules';

test('normalizeAuthEmail, isValidAuthEmail, and sanitizeDisplayName normalize inputs safely', () => {
  assert.equal(normalizeAuthEmail('  Arjun@Domain.COM '), 'arjun@domain.com');
  assert.equal(isValidAuthEmail('arjun@domain.com'), true);
  assert.equal(isValidAuthEmail('notanemail'), false);
  assert.equal(isValidAuthEmail('missing@tld'), false);

  assert.equal(
    sanitizeDisplayName('  Arjun\n\t  PV\u0000  '),
    'Arjun PV'
  );
  assert.equal(sanitizeDisplayName('   '), 'Candidate');
  assert.equal(sanitizeDisplayName('A'.repeat(120)).length, 80);
});

test('evaluatePasswordStrength enforces minimum length warning before entropy scoring', () => {
  assert.equal(evaluatePasswordStrength('').score, 0);
  const tooShort = evaluatePasswordStrength('Ab1!');
  assert.equal(tooShort.score, 1);
  assert.match(tooShort.label, /At least 6 characters required/);

  assert.equal(evaluatePasswordStrength('abcdef').score, 1);
  assert.equal(evaluatePasswordStrength('Abcdefgh').score, 2);
  assert.equal(evaluatePasswordStrength('Abcdefg1').score, 3);
  assert.equal(evaluatePasswordStrength('Abcdefg1!').score, 4);
});

test('validateAuthFormSubmission enforces email format, length, mismatch, and passwordless demo rules', () => {
  assert.deepEqual(
    validateAuthFormSubmission({
      mode: 'login',
      email: 'bad-email',
      password: 'password123',
    }),
    {
      ok: false,
      error: 'Enter a valid email address (for example, name@domain.com).',
    }
  );

  assert.deepEqual(
    validateAuthFormSubmission({
      mode: 'login',
      email: 'user@example.com',
      password: '123',
    }),
    {
      ok: false,
      error: 'Password must be at least 6 characters long.',
    }
  );

  assert.deepEqual(
    validateAuthFormSubmission({
      mode: 'login',
      email: '  USER@Example.com ',
      password: '',
      passwordlessDemo: true,
    }),
    {
      ok: true,
      email: 'user@example.com',
    }
  );

  assert.deepEqual(
    validateAuthFormSubmission({
      mode: 'register',
      email: 'new@example.com',
      password: 'Secret12!',
      confirmPassword: 'Different!',
    }),
    {
      ok: false,
      error: 'Passwords do not match.',
    }
  );

  assert.deepEqual(
    validateAuthFormSubmission({
      mode: 'register',
      email: 'new@example.com',
      password: 'Secret12!',
      confirmPassword: 'Secret12!',
    }),
    {
      ok: true,
      email: 'new@example.com',
    }
  );
});
