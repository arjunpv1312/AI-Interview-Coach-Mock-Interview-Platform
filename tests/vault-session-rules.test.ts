import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INACTIVITY_WARNING_WINDOW_MS,
  REMEMBER_SESSION_MAX_AGE_MS,
  computeInactivityStatus,
  isRememberedSessionValid,
  resolveNextColorMode,
  resolveThemeForUser,
} from '../src/lib/vaultSessionRules';

test('isRememberedSessionValid validates 7-day persistent session boundaries and rejects corrupt timestamps', () => {
  const now = 1_750_000_000_000;
  assert.equal(isRememberedSessionValid(now - 1000, now), true);
  assert.equal(
    isRememberedSessionValid(now - REMEMBER_SESSION_MAX_AGE_MS + 1, now),
    true
  );
  assert.equal(
    isRememberedSessionValid(now - REMEMBER_SESSION_MAX_AGE_MS, now),
    false
  );
  assert.equal(isRememberedSessionValid(now + 1000, now), false);
  assert.equal(isRememberedSessionValid(Number.NaN, now), false);
});

test('computeInactivityStatus surfaces final warning countdown and exact timeout expiry', () => {
  const timeoutMs = 15 * 60 * 1000;
  const lastActivity = 1_000_000;

  assert.deepEqual(
    computeInactivityStatus(lastActivity, lastActivity + 60_000, timeoutMs),
    { expired: false, remainingSeconds: null }
  );

  // Within the final 60s warning window
  const status45s = computeInactivityStatus(
    lastActivity,
    lastActivity + timeoutMs - (INACTIVITY_WARNING_WINDOW_MS - 15_000),
    timeoutMs
  );
  assert.deepEqual(status45s, { expired: false, remainingSeconds: 45 });

  // Sub-second remainder rounds up to 1s cleanly without showing 0s while unlocked
  assert.deepEqual(
    computeInactivityStatus(lastActivity, lastActivity + timeoutMs - 200, timeoutMs),
    { expired: false, remainingSeconds: 1 }
  );

  assert.deepEqual(
    computeInactivityStatus(lastActivity, lastActivity + timeoutMs, timeoutMs),
    { expired: true, remainingSeconds: 0 }
  );
});

test('resolveThemeForUser and resolveNextColorMode normalize theme variants and toggle cleanly', () => {
  assert.deepEqual(
    resolveThemeForUser(
      { colorMode: 'light', themePreference: 'horizon-chronos' },
      'dark'
    ),
    { colorMode: 'light', themePreference: 'horizon-chronos' }
  );
  assert.deepEqual(
    resolveThemeForUser({ themePreference: 'unknown-theme' as never }, 'dark'),
    { colorMode: 'dark', themePreference: 'obsidian-violet' }
  );
  assert.equal(resolveNextColorMode('dark'), 'light');
  assert.equal(resolveNextColorMode('light'), 'dark');
});
