export const KIOSK_IDLE_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes
export const KIOSK_IDLE_WARNING_MS = 60 * 1000; // Warn during final 60 seconds
export const IDLE_ACTIVITY_THROTTLE_MS = 1000; // Throttle rapid mousemove/scroll resets

export const USER_ACTIVITY_EVENTS = [
  'pointerdown',
  'keydown',
  'touchstart',
  'wheel',
  'scroll',
  'mousemove',
] as const;

export type InactivityPhase = 'active' | 'warning' | 'expired';

export interface InactivityEvaluation {
  elapsedMs: number;
  remainingMs: number;
  remainingSeconds: number;
  phase: InactivityPhase;
}

export interface AutoLogoutSummary {
  title: string;
  description: string;
  wasAdminSignedIn: boolean;
  loggedOutAt: string;
}

/**
 * Evaluates inactivity state relative to the configured timeout and warning thresholds.
 */
export function evaluateInactivityState(
  lastActivityAt: number,
  now: number,
  timeoutMs: number = KIOSK_IDLE_TIMEOUT_MS,
  warningMs: number = KIOSK_IDLE_WARNING_MS
): InactivityEvaluation {
  const safeTimeout = Math.max(1000, timeoutMs);
  const safeWarning = Math.min(Math.max(0, warningMs), safeTimeout);
  const elapsedMs = Math.max(0, now - lastActivityAt);
  const remainingMs = Math.max(0, safeTimeout - elapsedMs);
  const remainingSeconds = remainingMs === 0 ? 0 : Math.ceil(remainingMs / 1000);

  let phase: InactivityPhase = 'active';
  if (remainingMs === 0) {
    phase = 'expired';
  } else if (remainingMs <= safeWarning) {
    phase = 'warning';
  }

  return {
    elapsedMs,
    remainingMs,
    remainingSeconds,
    phase,
  };
}

/**
 * Returns true if a high-frequency activity event (mousemove/scroll) should be throttled.
 */
export function shouldThrottleActivity(
  lastRecordedAt: number,
  now: number,
  throttleMs: number = IDLE_ACTIVITY_THROTTLE_MS
): boolean {
  if (throttleMs <= 0) return false;
  return now - lastRecordedAt < throttleMs;
}

/**
 * Formats remaining milliseconds into MM:SS countdown string (e.g., "00:59", "01:00", "00:00").
 */
export function formatCountdownMMSS(remainingMs: number): string {
  const safeMs = Math.max(0, remainingMs);
  const totalSeconds = safeMs === 0 ? 0 : Math.ceil(safeMs / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Builds clear Indonesian security notice metadata after automatic inactivity logout.
 */
export function buildAutoLogoutSummary(
  wasAdminSignedIn: boolean,
  adminEmail?: string | null,
  loggedOutAt: Date = new Date()
): AutoLogoutSummary {
  const timeStr = loggedOutAt.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  if (wasAdminSignedIn) {
    const emailLabel = adminEmail ? ` (${adminEmail})` : '';
    return {
      title: 'Sesi Admin & Kios Otomatis Keluar',
      description: `Akun Admin${emailLabel} telah dikeluarkan secara otomatis dan layar kios dikunci pada pukul ${timeStr} karena tidak ada interaksi selama 5 menit.`,
      wasAdminSignedIn: true,
      loggedOutAt: timeStr,
    };
  }

  return {
    title: 'Sesi Kios Dikunci Otomatis',
    description: `Layar terminal kios dikunci secara otomatis pada pukul ${timeStr} karena tidak terdeteksi interaksi pengguna selama 5 menit untuk mengamankan data presensi di tablet.`,
    wasAdminSignedIn: false,
    loggedOutAt: timeStr,
  };
}
