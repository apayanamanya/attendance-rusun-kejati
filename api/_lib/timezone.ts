export const APP_TIMEZONE = 'Asia/Makassar'; // WITA (UTC+8)
export const MIN_CHECKOUT_INTERVAL_MINUTES = 5;

/**
 * Returns YYYY-MM-DD strictly in Asia/Makassar (WITA) timezone.
 */
export function getWitaDateString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const y = parts.find((p) => p.type === 'year')?.value || '1970';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

/**
 * Returns HH:mm:ss (24-hour) strictly in Asia/Makassar (WITA) timezone.
 */
export function getWitaTimeString(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const hh = parts.find((p) => p.type === 'hour')?.value || '00';
  const mm = parts.find((p) => p.type === 'minute')?.value || '00';
  const ss = parts.find((p) => p.type === 'second')?.value || '00';
  return `${hh === '24' ? '00' : hh}:${mm}:${ss}`;
}

/**
 * Parses HH:mm or HH:mm:ss into total minutes since midnight.
 */
export function parseTimeToMinutes(timeStr: string): number {
  const match = /^(\d{1,2}):(\d{2})/.exec((timeStr || '').trim());
  if (!match) return 8 * 60;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Computes attendance status and lateness in minutes using WITA wall-clock time.
 */
export function evaluateCheckInStatusWita(
  checkInTimeWita: string,
  shiftStartTime: string = '08:00',
  toleranceMinutes: number = 10
): { status: 'Hadir' | 'Terlambat'; lateMinutes: number } {
  const actualMin = parseTimeToMinutes(checkInTimeWita);
  const shiftMin = parseTimeToMinutes(shiftStartTime);
  const diff = actualMin - shiftMin;
  if (diff > toleranceMinutes) {
    return { status: 'Terlambat', lateMinutes: diff };
  }
  return { status: 'Hadir', lateMinutes: 0 };
}

export type ScanDecision =
  | { action: 'CHECK_IN' }
  | { action: 'CHECK_OUT'; workedMinutes: number; productiveHours: number; overtimeMinutes: number }
  | { action: 'DUPLICATE_TOO_SOON'; waitSecondsRemaining: number; waitMinutesRemaining: number }
  | { action: 'ALREADY_COMPLETED' };

/**
 * Enforces anti-duplicate scan rules:
 * - First scan of the WITA day records jam_masuk.
 * - Second scan records jam_pulang ONLY if >= 5 minutes have elapsed since jam_masuk.
 * - Further scans on the same day are rejected as already completed.
 */
export function evaluateDuplicateScan(
  jamMasukIso: string | null | undefined,
  jamPulangIso: string | null | undefined,
  nowMs: number = Date.now(),
  minCheckoutMinutes: number = MIN_CHECKOUT_INTERVAL_MINUTES
): ScanDecision {
  if (!jamMasukIso) {
    return { action: 'CHECK_IN' };
  }
  if (jamPulangIso) {
    return { action: 'ALREADY_COMPLETED' };
  }

  const checkInMs = new Date(jamMasukIso).getTime();
  if (!Number.isFinite(checkInMs)) {
    return { action: 'CHECK_IN' };
  }

  const elapsedMs = Math.max(0, nowMs - checkInMs);
  const minIntervalMs = Math.max(1, minCheckoutMinutes) * 60 * 1000;

  if (elapsedMs < minIntervalMs) {
    const remainingMs = minIntervalMs - elapsedMs;
    const waitSecondsRemaining = Math.ceil(remainingMs / 1000);
    const waitMinutesRemaining = Math.ceil(remainingMs / 60000);
    return {
      action: 'DUPLICATE_TOO_SOON',
      waitSecondsRemaining,
      waitMinutesRemaining,
    };
  }

  const workedMinutes = Math.max(1, Math.round(elapsedMs / 60000));
  const productiveHours = Number((workedMinutes / 60).toFixed(2));
  const standardMinutes = 8 * 60;
  const overtimeMinutes = Math.max(0, workedMinutes - standardMinutes);

  return {
    action: 'CHECK_OUT',
    workedMinutes,
    productiveHours,
    overtimeMinutes,
  };
}

/**
 * Normalizes an email address (trim whitespace + lowercase).
 */
export function normalizeEmail(email: string | null | undefined): string {
  return (email || '').trim().toLowerCase();
}

/**
 * Parses comma-separated ADMIN_EMAILS env variable into normalized unique emails.
 */
export function parseAdminEmailsEnv(rawEnv: string | undefined): string[] {
  if (!rawEnv) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of rawEnv.split(/[,\n;]+/)) {
    const clean = normalizeEmail(part);
    if (clean && clean.includes('@') && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

/**
 * Validates whether a Google email is authorized via ADMIN_EMAILS or active DB admins.
 */
export function isEmailAuthorizedAdmin(
  candidateEmail: string | null | undefined,
  adminEmailsEnv: string | undefined,
  dbActiveAdmins: Array<{ email: string; active?: boolean }>
): { authorized: boolean; source: 'ENV' | 'DB' | 'NONE' } {
  const target = normalizeEmail(candidateEmail);
  if (!target || !target.includes('@')) {
    return { authorized: false, source: 'NONE' };
  }

  const envList = parseAdminEmailsEnv(adminEmailsEnv);
  if (envList.includes(target)) {
    return { authorized: true, source: 'ENV' };
  }

  const inDb = dbActiveAdmins.some(
    (a) => a.active !== false && normalizeEmail(a.email) === target
  );
  if (inDb) {
    return { authorized: true, source: 'DB' };
  }

  return { authorized: false, source: 'NONE' };
}
