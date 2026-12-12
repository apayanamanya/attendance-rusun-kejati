import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getWitaDateString,
  getWitaTimeString,
  evaluateCheckInStatusWita,
  evaluateDuplicateScan,
  parseAdminEmailsEnv,
  isEmailAuthorizedAdmin,
} from './timezone.ts';

test('getWitaDateString and getWitaTimeString convert UTC timestamps to Asia/Makassar (UTC+8)', () => {
  // 2026-12-07T16:30:00Z is 2026-12-08 00:30:00 WITA (next calendar day in Asia/Makassar!)
  const utcEvening = new Date('2026-12-07T16:30:00.000Z');
  assert.equal(getWitaDateString(utcEvening), '2026-12-08');
  assert.equal(getWitaTimeString(utcEvening), '00:30:00');

  // 2026-12-07T00:05:15Z is 2026-12-07 08:05:15 WITA
  const utcMidnight = new Date('2026-12-07T00:05:15.000Z');
  assert.equal(getWitaDateString(utcMidnight), '2026-12-07');
  assert.equal(getWitaTimeString(utcMidnight), '08:05:15');
});

test('evaluateCheckInStatusWita applies 10-minute grace period cleanly', () => {
  assert.deepEqual(evaluateCheckInStatusWita('08:09:59', '08:00', 10), {
    status: 'Hadir',
    lateMinutes: 0,
  });
  assert.deepEqual(evaluateCheckInStatusWita('08:10:00', '08:00', 10), {
    status: 'Hadir',
    lateMinutes: 0,
  });
  assert.deepEqual(evaluateCheckInStatusWita('08:11:00', '08:00', 10), {
    status: 'Terlambat',
    lateMinutes: 11,
  });
});

test('evaluateDuplicateScan enforces 5-minute anti-duplicate interval before check-out', () => {
  const checkInIso = '2026-12-07T00:00:00.000Z';
  const checkInMs = new Date(checkInIso).getTime();

  // No previous scan -> CHECK_IN
  assert.equal(evaluateDuplicateScan(null, null, checkInMs).action, 'CHECK_IN');

  // 2 minutes after check-in -> DUPLICATE_TOO_SOON
  const tooSoon = evaluateDuplicateScan(checkInIso, null, checkInMs + 2 * 60 * 1000);
  assert.equal(tooSoon.action, 'DUPLICATE_TOO_SOON');
  if (tooSoon.action === 'DUPLICATE_TOO_SOON') {
    assert.equal(tooSoon.waitMinutesRemaining, 3);
  }

  // 4 minutes 59 seconds -> still DUPLICATE_TOO_SOON
  const almost5 = evaluateDuplicateScan(checkInIso, null, checkInMs + 299 * 1000);
  assert.equal(almost5.action, 'DUPLICATE_TOO_SOON');

  // Exactly 5 minutes -> CHECK_OUT allowed
  const allowed5 = evaluateDuplicateScan(checkInIso, null, checkInMs + 5 * 60 * 1000);
  assert.equal(allowed5.action, 'CHECK_OUT');
  if (allowed5.action === 'CHECK_OUT') {
    assert.equal(allowed5.workedMinutes, 5);
    assert.equal(allowed5.overtimeMinutes, 0);
  }

  // 9 hours after check-in -> CHECK_OUT with 60 min overtime
  const nineHours = evaluateDuplicateScan(checkInIso, null, checkInMs + 9 * 60 * 60 * 1000);
  assert.equal(nineHours.action, 'CHECK_OUT');
  if (nineHours.action === 'CHECK_OUT') {
    assert.equal(nineHours.productiveHours, 9);
    assert.equal(nineHours.overtimeMinutes, 60);
  }

  // Already checked out -> ALREADY_COMPLETED
  const done = evaluateDuplicateScan(
    checkInIso,
    '2026-12-07T09:00:00.000Z',
    checkInMs + 10 * 60 * 60 * 1000
  );
  assert.equal(done.action, 'ALREADY_COMPLETED');
});

test('isEmailAuthorizedAdmin validates case-insensitive trimmed emails against ADMIN_EMAILS or active DB admins', () => {
  const env = '  Owner@Company.COM , hr.manager@company.com ';
  assert.deepEqual(parseAdminEmailsEnv(env), ['owner@company.com', 'hr.manager@company.com']);

  // Env match (case-insensitive + whitespace)
  assert.deepEqual(isEmailAuthorizedAdmin(' OWNER@company.com ', env, []), {
    authorized: true,
    source: 'ENV',
  });

  // DB active match
  assert.deepEqual(
    isEmailAuthorizedAdmin('operator@site.id', env, [
      { email: 'Operator@Site.ID', active: true },
    ]),
    { authorized: true, source: 'DB' }
  );

  // DB inactive admin must be rejected
  assert.deepEqual(
    isEmailAuthorizedAdmin('inactive@site.id', env, [
      { email: 'inactive@site.id', active: false },
    ]),
    { authorized: false, source: 'NONE' }
  );

  // Unknown email rejected
  assert.deepEqual(isEmailAuthorizedAdmin('intruder@gmail.com', env, []), {
    authorized: false,
    source: 'NONE',
  });
});
