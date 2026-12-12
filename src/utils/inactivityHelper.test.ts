import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KIOSK_IDLE_TIMEOUT_MS,
  KIOSK_IDLE_WARNING_MS,
  evaluateInactivityState,
  shouldThrottleActivity,
  formatCountdownMMSS,
  buildAutoLogoutSummary,
} from './inactivityHelper';

test('KIOSK_IDLE_TIMEOUT_MS defaults to exactly 5 minutes and warning to 60 seconds', () => {
  assert.equal(KIOSK_IDLE_TIMEOUT_MS, 5 * 60 * 1000);
  assert.equal(KIOSK_IDLE_WARNING_MS, 60 * 1000);
});

test('evaluateInactivityState transitions cleanly from active -> warning -> expired at 5 minutes', () => {
  const start = 1_000_000;

  const atStart = evaluateInactivityState(start, start);
  assert.equal(atStart.phase, 'active');
  assert.equal(atStart.remainingSeconds, 300);

  const justBeforeWarning = evaluateInactivityState(start, start + 239_999);
  assert.equal(justBeforeWarning.phase, 'active');
  assert.equal(justBeforeWarning.remainingSeconds, 61);

  const atWarningStart = evaluateInactivityState(start, start + 240_000);
  assert.equal(atWarningStart.phase, 'warning');
  assert.equal(atWarningStart.remainingSeconds, 60);

  const almostExpired = evaluateInactivityState(start, start + 299_500);
  assert.equal(almostExpired.phase, 'warning');
  assert.equal(almostExpired.remainingSeconds, 1);

  const atExactExpiry = evaluateInactivityState(start, start + 300_000);
  assert.equal(atExactExpiry.phase, 'expired');
  assert.equal(atExactExpiry.remainingMs, 0);
  assert.equal(atExactExpiry.remainingSeconds, 0);

  const pastExpiry = evaluateInactivityState(start, start + 450_000);
  assert.equal(pastExpiry.phase, 'expired');
  assert.equal(pastExpiry.remainingMs, 0);
});

test('shouldThrottleActivity throttles rapid events within window and allows updates afterwards', () => {
  assert.equal(shouldThrottleActivity(10_000, 10_500, 1000), true);
  assert.equal(shouldThrottleActivity(10_000, 10_999, 1000), true);
  assert.equal(shouldThrottleActivity(10_000, 11_000, 1000), false);
  assert.equal(shouldThrottleActivity(10_000, 15_000, 1000), false);
});

test('formatCountdownMMSS formats remaining durations cleanly and clamps negatives', () => {
  assert.equal(formatCountdownMMSS(300_000), '05:00');
  assert.equal(formatCountdownMMSS(60_000), '01:00');
  assert.equal(formatCountdownMMSS(59_001), '01:00');
  assert.equal(formatCountdownMMSS(59_000), '00:59');
  assert.equal(formatCountdownMMSS(5_000), '00:05');
  assert.equal(formatCountdownMMSS(100), '00:01');
  assert.equal(formatCountdownMMSS(0), '00:00');
  assert.equal(formatCountdownMMSS(-5000), '00:00');
});

test('buildAutoLogoutSummary generates tailored Indonesian security notices for admin and kiosk sessions', () => {
  const fixedDate = new Date(2026, 10, 24, 14, 5, 9);

  const adminSummary = buildAutoLogoutSummary(true, 'tjilam02@gmail.com', fixedDate);
  assert.equal(adminSummary.wasAdminSignedIn, true);
  assert.ok(adminSummary.title.includes('Admin'));
  assert.ok(adminSummary.description.includes('tjilam02@gmail.com'));
  assert.ok(adminSummary.description.includes('5 menit'));

  const kioskSummary = buildAutoLogoutSummary(false, null, fixedDate);
  assert.equal(kioskSummary.wasAdminSignedIn, false);
  assert.ok(kioskSummary.title.includes('Kios'));
  assert.ok(kioskSummary.description.includes('5 menit'));
});
