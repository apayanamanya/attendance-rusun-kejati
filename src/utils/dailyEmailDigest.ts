import {
  AdminAccount,
  AttendanceRecord,
  CompanyProfile,
  Worker,
  formatDurationHoursMinutes,
  isAbsenceOrLeaveStatus,
  normalizeAdminEmail,
} from './attendanceLogic';

export type AutoSendChannelMode = 'GMAIL_APP' | 'WEBHOOK_24_7' | 'BOTH';

export interface DailyEmailDigestConfig {
  enabled: boolean;
  /** 24-hour local time in HH:mm format, e.g. "07:30" */
  scheduleTime: string;
  /** Selected admin emails from registry (empty = auto-use active SUPER_ADMIN & HR_MANAGER unless useCustomAdminSelection is true) */
  selectedAdminEmails: string[];
  /** True once user explicitly customizes registered admin checkboxes (allows unchecking all admins to send only to custom emails) */
  useCustomAdminSelection?: boolean;
  /** Any additional/custom recipient emails (e.g. Direktur, HRD, Mandor, Klien) */
  extraEmails: string[];
  includeAbsent: boolean;
  includeLate: boolean;
  includeExcusedSummary: boolean;
  skipSundays: boolean;
  skipWhenZeroIssues: boolean;
  /** YYYY-MM-DD of the previous-day report that has already been sent */
  lastSentReportDate: string | null;
  /** YYYY-MM-DD of the previous-day report snoozed for today */
  lastSnoozedForDate: string | null;
  /** Whether automatic dispatch is explicitly enabled by an authorized admin */
  autoSendEnabled?: boolean;
  /** Delivery channel when auto-send triggers */
  autoSendMode?: AutoSendChannelMode;
  /** Countdown seconds before auto-sending via Gmail while app is open (allows instant cancel) */
  autoSendCountdownSeconds?: number;
  /** Email of admin who explicitly authorized automatic sending */
  autoSendAuthorizedBy?: string | null;
  /** ISO timestamp when auto-send authorization was confirmed */
  autoSendAuthorizedAt?: string | null;
  /** Optional HTTPS Webhook URL (e.g. Google Apps Script Web App /exec) for 24/7 unattended sending */
  webhookUrl?: string;
  /** Last reportDate synced to the 24/7 webhook */
  webhookLastSyncedDate?: string | null;
}

export interface DailyEmailDeliveryLog {
  id: string;
  reportDate: string;
  sentAt: string;
  recipients: string[];
  absentCount: number;
  lateCount: number;
  onTimeCount: number;
  excusedCount: number;
  totalWorkers: number;
  sentBy: string;
  method: 'GMAIL_API' | 'GMAIL_AUTO' | 'WEBHOOK_AUTO' | 'MAILTO_FALLBACK';
  status: 'SENT' | 'PARTIAL' | 'FAILED';
  errorMessage?: string;
}

export interface DailyEmailDigestState {
  config: DailyEmailDigestConfig;
  history: DailyEmailDeliveryLog[];
}

export interface AutoSendEligibility {
  shouldAutoTrigger: boolean;
  channel: 'GMAIL_AUTO' | 'WEBHOOK_AUTO' | 'BOTH' | 'NONE';
  reason:
    | 'READY_GMAIL'
    | 'READY_WEBHOOK'
    | 'READY_BOTH'
    | 'NEEDS_GMAIL_TOKEN'
    | 'NEEDS_WEBHOOK_URL'
    | 'AUTO_SEND_DISABLED'
    | 'NOT_DUE'
    | 'NO_RECIPIENTS';
}

export interface LateWorkerDigestEntry {
  worker: Worker;
  record: AttendanceRecord;
  lateMinutes: number;
}

export interface WorkerRecordDigestEntry {
  worker: Worker;
  record: AttendanceRecord;
}

export interface DailyDigestReport {
  reportDate: string;
  formattedDateId: string;
  totalWorkers: number;
  onTimeWorkers: WorkerRecordDigestEntry[];
  lateWorkers: LateWorkerDigestEntry[];
  absentWorkers: Worker[];
  excusedWorkers: WorkerRecordDigestEntry[];
  hasIssues: boolean;
}

export interface DailyDigestScheduleEvaluation {
  isDue: boolean;
  reason:
    | 'DUE_NOW'
    | 'DISABLED'
    | 'NO_WORKERS'
    | 'ALREADY_SENT'
    | 'SNOOZED_TODAY'
    | 'SKIPPED_SUNDAY'
    | 'BEFORE_SCHEDULE_TIME'
    | 'NO_ISSUES_TO_REPORT';
  targetReportDate: string;
  scheduleTime: string;
}

export const DEFAULT_DAILY_EMAIL_DIGEST_CONFIG: DailyEmailDigestConfig = {
  enabled: true,
  scheduleTime: '07:30',
  selectedAdminEmails: [],
  useCustomAdminSelection: false,
  extraEmails: [],
  includeAbsent: true,
  includeLate: true,
  includeExcusedSummary: true,
  skipSundays: false,
  skipWhenZeroIssues: false,
  lastSentReportDate: null,
  lastSnoozedForDate: null,
  autoSendEnabled: false,
  autoSendMode: 'GMAIL_APP',
  autoSendCountdownSeconds: 10,
  autoSendAuthorizedBy: null,
  autoSendAuthorizedAt: null,
  webhookUrl: '',
  webhookLastSyncedDate: null,
};

export const DAILY_EMAIL_DIGEST_STORAGE_KEY = 'daily_email_digest_state_v1';
const MAX_DELIVERY_HISTORY_ITEMS = 30;

const INDONESIAN_DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmailAddress(email: string): boolean {
  return SIMPLE_EMAIL_REGEX.test(email.trim());
}

/**
 * Parses one or more emails separated by comma, semicolon, whitespace, or newline.
 */
export function parseEmailInputList(rawInput: string): {
  valid: string[];
  invalid: string[];
} {
  const tokens = String(rawInput || '')
    .split(/[\s,;]+/)
    .map((t) => normalizeAdminEmail(t))
    .filter(Boolean);

  const valid: string[] = [];
  const invalid: string[] = [];
  const seenValid = new Set<string>();
  const seenInvalid = new Set<string>();

  for (const token of tokens) {
    if (isValidEmailAddress(token)) {
      if (!seenValid.has(token)) {
        seenValid.add(token);
        valid.push(token);
      }
    } else if (!seenInvalid.has(token)) {
      seenInvalid.add(token);
      invalid.push(token);
    }
  }

  return { valid, invalid };
}

/**
 * Formats a Date into local YYYY-MM-DD without UTC timezone drift.
 */
export function formatLocalDateYYYYMMDD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Computes yesterday's local date (H-1) in YYYY-MM-DD format.
 */
export function getYesterdayDateStr(now: Date = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  return formatLocalDateYYYYMMDD(d);
}

/**
 * Parses YYYY-MM-DD into a local Date safely (noon avoids DST edge cases).
 */
export function parseLocalDateStr(dateStr: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day, 12, 0, 0, 0);
  if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) {
    return null;
  }
  return d;
}

/**
 * Formats YYYY-MM-DD into full Indonesian date string, e.g. "Kamis, 26 November 2026".
 */
export function formatIndonesianFullDate(dateStr: string): string {
  const d = parseLocalDateStr(dateStr);
  if (!d) return dateStr;
  return `${INDONESIAN_DAYS[d.getDay()]}, ${d.getDate()} ${INDONESIAN_MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * Sanitizes schedule time (HH:mm), defaulting to "07:30".
 */
export function sanitizeScheduleTime(raw: string): string {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((raw || '').trim());
  if (!match) return DEFAULT_DAILY_EMAIL_DIGEST_CONFIG.scheduleTime;
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

/**
 * Resolves the deduplicated list of valid recipient emails from selected/active admins and extra emails.
 */
export function resolveDigestRecipients(
  config: DailyEmailDigestConfig,
  adminAccounts: AdminAccount[],
  fallbackOwnerEmail?: string
): string[] {
  const activeAdmins = adminAccounts.filter((a) => a.active);
  const selectedSet = new Set(config.selectedAdminEmails.map(normalizeAdminEmail));

  const primaryAdminEmails = config.useCustomAdminSelection
    ? activeAdmins
        .map((a) => normalizeAdminEmail(a.email))
        .filter((email) => selectedSet.has(email))
    : selectedSet.size > 0
    ? activeAdmins
        .map((a) => normalizeAdminEmail(a.email))
        .filter((email) => selectedSet.has(email))
    : activeAdmins
        .filter((a) => a.role === 'SUPER_ADMIN' || a.role === 'HR_MANAGER')
        .map((a) => normalizeAdminEmail(a.email));

  const allCandidates = [
    ...primaryAdminEmails,
    ...config.extraEmails.map(normalizeAdminEmail),
  ];

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const email of allCandidates) {
    if (email && isValidEmailAddress(email) && !seen.has(email)) {
      seen.add(email);
      unique.push(email);
    }
  }

  if (unique.length === 0 && !config.useCustomAdminSelection && fallbackOwnerEmail) {
    const norm = normalizeAdminEmail(fallbackOwnerEmail);
    if (isValidEmailAddress(norm)) {
      unique.push(norm);
    }
  }

  return unique;
}

/**
 * Builds the previous-day (or chosen date) attendance summary classifying:
 * - Belum Absen / Tanpa Keterangan (no record or status 'Absen'/'Alpa')
 * - Terlambat (status 'Terlambat' or lateMinutes > 0)
 * - Hadir Tepat Waktu
 * - Izin / Sakit / Cuti / Dinas Luar / Libur (excused — NOT counted as belum absen)
 */
function isUnexcusedAbsentStatus(status: unknown): boolean {
  const s = String(status || '').trim().toLowerCase();
  return s === 'absen' || s === 'alpa' || s === 'alfa' || s === 'alpha';
}

export function buildPreviousDayAttendanceDigest(
  workers: Worker[],
  records: AttendanceRecord[],
  reportDate: string
): DailyDigestReport {
  const recordsOnDate = records.filter((r) => r.date === reportDate);

  // Map workerId (or workerCode fallback) to their most informative record on that date
  const recordByWorkerId = new Map<string, AttendanceRecord>();
  const recordByWorkerCode = new Map<string, AttendanceRecord>();

  for (const rec of recordsOnDate) {
    const existing = recordByWorkerId.get(rec.workerId);
    // Prefer an actual check-in/present record over an absence placeholder if both somehow exist
    if (
      !existing ||
      (isUnexcusedAbsentStatus(existing.status) && !isUnexcusedAbsentStatus(rec.status))
    ) {
      recordByWorkerId.set(rec.workerId, rec);
    }
    if (rec.workerCode) {
      const codeKey = rec.workerCode.trim().toUpperCase();
      const existingByCode = recordByWorkerCode.get(codeKey);
      if (
        !existingByCode ||
        (isUnexcusedAbsentStatus(existingByCode.status) && !isUnexcusedAbsentStatus(rec.status))
      ) {
        recordByWorkerCode.set(codeKey, rec);
      }
    }
  }

  const activeWorkers = workers.filter((w) => w.active !== false);

  const onTimeWorkers: WorkerRecordDigestEntry[] = [];
  const lateWorkers: LateWorkerDigestEntry[] = [];
  const absentWorkers: Worker[] = [];
  const excusedWorkers: WorkerRecordDigestEntry[] = [];

  for (const worker of activeWorkers) {
    const rec =
      recordByWorkerId.get(worker.id) ||
      recordByWorkerCode.get(worker.code.trim().toUpperCase());

    if (!rec) {
      absentWorkers.push(worker);
      continue;
    }

    const statusLower = String(rec.status || '').toLowerCase();
    if (isUnexcusedAbsentStatus(rec.status)) {
      absentWorkers.push(worker);
      continue;
    }

    if (
      isAbsenceOrLeaveStatus(rec.status) ||
      statusLower === 'dinas luar' ||
      statusLower === 'libur'
    ) {
      excusedWorkers.push({ worker, record: rec });
      continue;
    }

    const lateMinutes = Math.max(0, Math.round(Number(rec.lateMinutes) || 0));
    if (rec.status === 'Terlambat' || lateMinutes > 0) {
      lateWorkers.push({ worker, record: rec, lateMinutes });
    } else {
      onTimeWorkers.push({ worker, record: rec });
    }
  }

  // Sort absent alphabetically by department then name; sort late by longest delay first
  absentWorkers.sort(
    (a, b) => a.department.localeCompare(b.department) || a.name.localeCompare(b.name)
  );
  lateWorkers.sort(
    (a, b) => b.lateMinutes - a.lateMinutes || a.worker.name.localeCompare(b.worker.name)
  );
  onTimeWorkers.sort((a, b) => a.worker.name.localeCompare(b.worker.name));
  excusedWorkers.sort((a, b) => a.worker.name.localeCompare(b.worker.name));

  return {
    reportDate,
    formattedDateId: formatIndonesianFullDate(reportDate),
    totalWorkers: activeWorkers.length,
    onTimeWorkers,
    lateWorkers,
    absentWorkers,
    excusedWorkers,
    hasIssues: absentWorkers.length > 0 || lateWorkers.length > 0,
  };
}

/**
 * Evaluates whether the daily automatic email notification for yesterday (H-1) is currently due.
 */
export function evaluateDailyDigestSchedule(params: {
  config: DailyEmailDigestConfig;
  now?: Date;
  report: DailyDigestReport;
}): DailyDigestScheduleEvaluation {
  const now = params.now ?? new Date();
  const scheduleTime = sanitizeScheduleTime(params.config.scheduleTime);
  const targetReportDate = params.report.reportDate;

  if (!params.config.enabled) {
    return { isDue: false, reason: 'DISABLED', targetReportDate, scheduleTime };
  }

  if (params.report.totalWorkers === 0) {
    return { isDue: false, reason: 'NO_WORKERS', targetReportDate, scheduleTime };
  }

  if (params.config.lastSentReportDate === targetReportDate) {
    return { isDue: false, reason: 'ALREADY_SENT', targetReportDate, scheduleTime };
  }

  if (params.config.lastSnoozedForDate === targetReportDate) {
    return { isDue: false, reason: 'SNOOZED_TODAY', targetReportDate, scheduleTime };
  }

  if (params.config.skipSundays) {
    const parsed = parseLocalDateStr(targetReportDate);
    if (parsed && parsed.getDay() === 0) {
      return { isDue: false, reason: 'SKIPPED_SUNDAY', targetReportDate, scheduleTime };
    }
  }

  if (params.config.skipWhenZeroIssues && !params.report.hasIssues) {
    return { isDue: false, reason: 'NO_ISSUES_TO_REPORT', targetReportDate, scheduleTime };
  }

  const [schedHour, schedMinute] = scheduleTime.split(':').map(Number);
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const scheduleMinutes = schedHour * 60 + schedMinute;

  if (currentMinutes < scheduleMinutes) {
    return { isDue: false, reason: 'BEFORE_SCHEDULE_TIME', targetReportDate, scheduleTime };
  }

  return { isDue: true, reason: 'DUE_NOW', targetReportDate, scheduleTime };
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Composes HTML, plain-text, and mailto: content for the daily previous-day attendance digest email.
 */
export function composeDailyDigestEmail(params: {
  report: DailyDigestReport;
  companyProfile: CompanyProfile;
  config: DailyEmailDigestConfig;
  recipients: string[];
}): {
  subject: string;
  htmlBody: string;
  plainTextBody: string;
  mailtoUrl: string;
} {
  const { report, companyProfile, config, recipients } = params;
  const companyName = companyProfile.name || 'Perusahaan';
  const siteName = companyProfile.geofence?.locationName || 'Lokasi Proyek';

  const issueParts: string[] = [];
  if (config.includeAbsent) issueParts.push(`${report.absentWorkers.length} Belum Absen`);
  if (config.includeLate) issueParts.push(`${report.lateWorkers.length} Terlambat`);

  const subject = `[Ringkasan Presensi Harian] ${report.formattedDateId} — ${
    issueParts.length > 0 ? issueParts.join(', ') : `${report.totalWorkers} Pekerja`
  } (${companyName})`;

  const absentRowsHtml = report.absentWorkers
    .map(
      (w, i) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#475569;">${i + 1}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;font-weight:700;color:#0f172a;">${escapeHtml(w.name)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;font-family:monospace;color:#334155;">${escapeHtml(w.code)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#334155;">${escapeHtml(w.department)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#b91c1c;font-weight:700;">Belum Absen / Tanpa Keterangan</td>
      </tr>`
    )
    .join('');

  const lateRowsHtml = report.lateWorkers
    .map(
      (entry, i) => `
      <tr>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#475569;">${i + 1}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;font-weight:700;color:#0f172a;">${escapeHtml(entry.worker.name)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;font-family:monospace;color:#334155;">${escapeHtml(entry.worker.code)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#334155;">${escapeHtml(entry.worker.department)}</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;font-family:monospace;color:#0f172a;">${escapeHtml((entry.record.checkInTime || '-').substring(0, 5))} WIB</td>
        <td style="padding:8px 10px;border-bottom:1px solid #e2e8f0;font-size:12px;color:#b45309;font-weight:700;">+${escapeHtml(formatDurationHoursMinutes(entry.lateMinutes))}</td>
      </tr>`
    )
    .join('');

  const htmlBody = `
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:680px;margin:0 auto;color:#0f172a;background:#ffffff;border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;">
    <div style="background:#1e1b4b;color:#ffffff;padding:20px 24px;">
      <div style="font-size:11px;letter-spacing:0.08em;text-transform:uppercase;color:#a5b4fc;font-weight:700;">Laporan Otomatis Presensi Harian (H-1)</div>
      <h2 style="margin:6px 0 4px 0;font-size:18px;">${escapeHtml(companyName)}</h2>
      <div style="font-size:12px;color:#e0e7ff;">Tanggal Data: <strong>${escapeHtml(report.formattedDateId)}</strong> &bull; Lokasi: ${escapeHtml(siteName)}</div>
    </div>

    <div style="padding:20px 24px;">
      <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:18px;border-collapse:separate;border-spacing:8px 0;">
        <tr>
          <td style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:12px;text-align:center;">
            <div style="font-size:22px;font-weight:800;color:#dc2626;">${report.absentWorkers.length}</div>
            <div style="font-size:11px;font-weight:700;color:#991b1b;">Belum Absen</div>
          </td>
          <td style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:12px;text-align:center;">
            <div style="font-size:22px;font-weight:800;color:#d97706;">${report.lateWorkers.length}</div>
            <div style="font-size:11px;font-weight:700;color:#92400e;">Terlambat</div>
          </td>
          <td style="background:#ecfdf5;border:1px solid #a7f3d0;border-radius:10px;padding:12px;text-align:center;">
            <div style="font-size:22px;font-weight:800;color:#059669;">${report.onTimeWorkers.length}</div>
            <div style="font-size:11px;font-weight:700;color:#065f46;">Tepat Waktu</div>
          </td>
          ${
            config.includeExcusedSummary
              ? `<td style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:12px;text-align:center;">
                  <div style="font-size:22px;font-weight:800;color:#475569;">${report.excusedWorkers.length}</div>
                  <div style="font-size:11px;font-weight:700;color:#334155;">Izin/Sakit/Cuti</div>
                </td>`
              : ''
          }
        </tr>
      </table>

      ${
        config.includeAbsent
          ? `<div style="margin-bottom:20px;">
              <h3 style="margin:0 0 8px 0;font-size:14px;color:#b91c1c;">1. Daftar Pekerja Belum Absen (${report.absentWorkers.length})</h3>
              ${
                report.absentWorkers.length === 0
                  ? '<p style="font-size:12px;color:#059669;background:#ecfdf5;padding:10px 12px;border-radius:8px;margin:0;">Semua pekerja terjadwal telah melakukan absensi atau memiliki keterangan resmi.</p>'
                  : `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
                      <thead>
                        <tr style="background:#f8fafc;text-align:left;">
                          <th style="padding:8px 10px;font-size:11px;color:#64748b;border-bottom:1px solid #e2e8f0;">No</th>
                          <th style="padding:8px 10px;font-size:11px;color:#64748b;border-bottom:1px solid #e2e8f0;">Nama Pekerja</th>
                          <th style="padding:8px 10px;font-size:11px;color:#64748b;border-bottom:1px solid #e2e8f0;">Kode</th>
                          <th style="padding:8px 10px;font-size:11px;color:#64748b;border-bottom:1px solid #e2e8f0;">Divisi</th>
                          <th style="padding:8px 10px;font-size:11px;color:#64748b;border-bottom:1px solid #e2e8f0;">Status</th>
                        </tr>
                      </thead>
                      <tbody>${absentRowsHtml}</tbody>
                    </table>`
              }
            </div>`
          : ''
      }

      ${
        config.includeLate
          ? `<div style="margin-bottom:18px;">
              <h3 style="margin:0 0 8px 0;font-size:14px;color:#b45309;">2. Daftar Pekerja Terlambat (${report.lateWorkers.length})</h3>
              ${
                report.lateWorkers.length === 0
                  ? '<p style="font-size:12px;color:#059669;background:#ecfdf5;padding:10px 12px;border-radius:8px;margin:0;">Tidak ada pekerja yang terlambat pada tanggal ini.</p>'
                  : `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden;">
                      <thead>
                        <tr style="background:#f8fafc;text-align:left;">
                          <th style="padding:8px 10px;font-size:11px;color:#64748b;border-bottom:1px solid #e2e8f0;">No</th>
                          <th style="padding:8px 10px;font-size:11px;color:#64748b;border-bottom:1px solid #e2e8f0;">Nama Pekerja</th>
                          <th style="padding:8px 10px;font-size:11px;color:#64748b;border-bottom:1px solid #e2e8f0;">Kode</th>
                          <th style="padding:8px 10px;font-size:11px;color:#64748b;border-bottom:1px solid #e2e8f0;">Divisi</th>
                          <th style="padding:8px 10px;font-size:11px;color:#64748b;border-bottom:1px solid #e2e8f0;">Jam Masuk</th>
                          <th style="padding:8px 10px;font-size:11px;color:#64748b;border-bottom:1px solid #e2e8f0;">Keterlambatan</th>
                        </tr>
                      </thead>
                      <tbody>${lateRowsHtml}</tbody>
                    </table>`
              }
            </div>`
          : ''
      }

      <div style="font-size:11px;color:#64748b;border-top:1px solid #e2e8f0;padding-top:12px;">
        Ringkasan ini disusun otomatis dari data presensi tanggal <strong>${escapeHtml(report.formattedDateId)}</strong> (${report.totalWorkers} total pekerja terdaftar).
      </div>
    </div>
  </div>`;

  const lines: string[] = [
    `RINGKASAN PRESENSI HARIAN (H-1) — ${companyName}`,
    `Tanggal Data: ${report.formattedDateId}`,
    `Lokasi: ${siteName}`,
    `Total Pekerja: ${report.totalWorkers} | Belum Absen: ${report.absentWorkers.length} | Terlambat: ${report.lateWorkers.length} | Tepat Waktu: ${report.onTimeWorkers.length} | Izin/Sakit/Cuti: ${report.excusedWorkers.length}`,
    '',
  ];

  if (config.includeAbsent) {
    lines.push(`1. PEKERJA BELUM ABSEN (${report.absentWorkers.length}):`);
    if (report.absentWorkers.length === 0) {
      lines.push('   - Nihil (semua hadir atau memiliki keterangan resmi)');
    } else {
      report.absentWorkers.forEach((w, idx) => {
        lines.push(`   ${idx + 1}. ${w.name} (${w.code}) - ${w.department}`);
      });
    }
    lines.push('');
  }

  if (config.includeLate) {
    lines.push(`2. PEKERJA TERLAMBAT (${report.lateWorkers.length}):`);
    if (report.lateWorkers.length === 0) {
      lines.push('   - Nihil (tidak ada keterlambatan)');
    } else {
      report.lateWorkers.forEach((entry, idx) => {
        lines.push(
          `   ${idx + 1}. ${entry.worker.name} (${entry.worker.code}) - ${entry.worker.department} | Masuk ${(entry.record.checkInTime || '-').substring(0, 5)} WIB (+${formatDurationHoursMinutes(entry.lateMinutes)})`
        );
      });
    }
  }

  const plainTextBody = lines.join('\n');
  const toParam = encodeURIComponent(recipients.join(','));
  const mailtoUrl = `mailto:${toParam}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(plainTextBody)}`;

  return {
    subject,
    htmlBody,
    plainTextBody,
    mailtoUrl,
  };
}

/**
 * Appends a new delivery log while bounding history length for compact storage.
 */
export function appendDeliveryLog(
  history: DailyEmailDeliveryLog[],
  entry: DailyEmailDeliveryLog
): DailyEmailDeliveryLog[] {
  return [entry, ...history.filter((h) => h.id !== entry.id)].slice(0, MAX_DELIVERY_HISTORY_ITEMS);
}

/**
 * Validates that a custom webhook URL uses HTTPS with a valid hostname.
 */
export function isValidHttpsWebhookUrl(rawUrl?: string | null): boolean {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' && parsed.hostname.includes('.');
  } catch {
    return false;
  }
}

/**
 * Clamps auto-send countdown seconds between 5 and 60 seconds (default 10s).
 */
export function sanitizeAutoSendCountdown(seconds?: number): number {
  const n = Math.round(Number(seconds));
  if (!Number.isFinite(n) || n < 5) return 10;
  return Math.min(60, n);
}

/**
 * Evaluates whether automatic daily email sending can trigger immediately when due.
 */
export function evaluateAutoSendEligibility(params: {
  config: DailyEmailDigestConfig;
  scheduleEval: DailyDigestScheduleEvaluation;
  recipients: string[];
  hasGmailToken: boolean;
}): AutoSendEligibility {
  const { config, scheduleEval, recipients, hasGmailToken } = params;

  if (!scheduleEval.isDue) {
    return { shouldAutoTrigger: false, channel: 'NONE', reason: 'NOT_DUE' };
  }

  if (!config.autoSendEnabled) {
    return { shouldAutoTrigger: false, channel: 'NONE', reason: 'AUTO_SEND_DISABLED' };
  }

  if (recipients.length === 0) {
    return { shouldAutoTrigger: false, channel: 'NONE', reason: 'NO_RECIPIENTS' };
  }

  const mode: AutoSendChannelMode = config.autoSendMode || 'GMAIL_APP';
  const hasWebhook = isValidHttpsWebhookUrl(config.webhookUrl);

  if (mode === 'GMAIL_APP') {
    if (hasGmailToken) {
      return { shouldAutoTrigger: true, channel: 'GMAIL_AUTO', reason: 'READY_GMAIL' };
    }
    return { shouldAutoTrigger: false, channel: 'NONE', reason: 'NEEDS_GMAIL_TOKEN' };
  }

  if (mode === 'WEBHOOK_24_7') {
    if (hasWebhook) {
      return { shouldAutoTrigger: true, channel: 'WEBHOOK_AUTO', reason: 'READY_WEBHOOK' };
    }
    return { shouldAutoTrigger: false, channel: 'NONE', reason: 'NEEDS_WEBHOOK_URL' };
  }

  // mode === 'BOTH'
  if (hasGmailToken && hasWebhook) {
    return { shouldAutoTrigger: true, channel: 'BOTH', reason: 'READY_BOTH' };
  }
  if (hasGmailToken) {
    return { shouldAutoTrigger: true, channel: 'GMAIL_AUTO', reason: 'READY_GMAIL' };
  }
  if (hasWebhook) {
    return { shouldAutoTrigger: true, channel: 'WEBHOOK_AUTO', reason: 'READY_WEBHOOK' };
  }
  return { shouldAutoTrigger: false, channel: 'NONE', reason: 'NEEDS_GMAIL_TOKEN' };
}

export interface WebhookDigestPayload {
  action: 'SEND_NOW' | 'SYNC_SNAPSHOT';
  sentAt: string;
  reportDate: string;
  formattedDateId: string;
  companyName: string;
  siteName: string;
  recipients: string[];
  subject: string;
  htmlBody: string;
  plainTextBody: string;
  summary: {
    totalWorkers: number;
    absentCount: number;
    lateCount: number;
    onTimeCount: number;
    excusedCount: number;
  };
  absentWorkers: Array<{ code: string; name: string; department: string }>;
  lateWorkers: Array<{
    code: string;
    name: string;
    department: string;
    checkInTime: string;
    lateMinutes: number;
  }>;
}

/**
 * Builds the JSON payload sent to a 24/7 Google Apps Script / Automation Email Webhook.
 */
export function buildWebhookDigestPayload(params: {
  action: 'SEND_NOW' | 'SYNC_SNAPSHOT';
  report: DailyDigestReport;
  companyProfile: CompanyProfile;
  config: DailyEmailDigestConfig;
  recipients: string[];
}): WebhookDigestPayload {
  const { action, report, companyProfile, config, recipients } = params;
  const composed = composeDailyDigestEmail({
    report,
    companyProfile,
    config,
    recipients,
  });

  return {
    action,
    sentAt: new Date().toISOString(),
    reportDate: report.reportDate,
    formattedDateId: report.formattedDateId,
    companyName: companyProfile.name || 'Perusahaan',
    siteName: companyProfile.geofence?.locationName || 'Lokasi Proyek',
    recipients,
    subject: composed.subject,
    htmlBody: composed.htmlBody,
    plainTextBody: composed.plainTextBody,
    summary: {
      totalWorkers: report.totalWorkers,
      absentCount: report.absentWorkers.length,
      lateCount: report.lateWorkers.length,
      onTimeCount: report.onTimeWorkers.length,
      excusedCount: report.excusedWorkers.length,
    },
    absentWorkers: report.absentWorkers.map((w) => ({
      code: w.code,
      name: w.name,
      department: w.department,
    })),
    lateWorkers: report.lateWorkers.map((entry) => ({
      code: entry.worker.code,
      name: entry.worker.name,
      department: entry.worker.department,
      checkInTime: (entry.record.checkInTime || '-').substring(0, 5),
      lateMinutes: entry.lateMinutes,
    })),
  };
}

/**
 * Sends a structured daily digest payload to an HTTPS Google Apps Script or automation webhook.
 * Uses text/plain content-type so Google Apps Script Web Apps accept the POST without CORS preflight failures.
 */
export async function sendDigestToWebhook(
  webhookUrl: string,
  payload: WebhookDigestPayload
): Promise<{ ok: boolean; status?: number; message?: string }> {
  if (!isValidHttpsWebhookUrl(webhookUrl)) {
    throw new Error('URL Webhook tidak valid. Wajib menggunakan alamat HTTPS (contoh: https://script.google.com/macros/s/.../exec).');
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 12000);

  try {
    const res = await fetch(webhookUrl.trim(), {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Webhook menolak permintaan (${res.status}): ${errText.slice(0, 160)}`);
    }

    let message = 'Webhook berhasil memproses pengiriman email.';
    try {
      const text = await res.text();
      if (text) {
        const parsed = JSON.parse(text);
        if (parsed?.message) message = String(parsed.message);
      }
    } catch {
      // Non-JSON 200 OK response is valid for simple webhooks
    }

    return { ok: true, status: res.status, message };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error('Koneksi ke Webhook melebihi batas waktu (12 detik).');
    }
    // Google Apps Script redirects sometimes trigger opaque CORS errors in browsers even when delivered;
    // retry once with no-cors ONLY for script.google.com if TypeError occurs.
    if (
      err instanceof TypeError &&
      webhookUrl.trim().startsWith('https://script.google.com/macros/s/')
    ) {
      await fetch(webhookUrl.trim(), {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
      });
      return {
        ok: true,
        message: 'Permintaan terkirim ke Google Apps Script Webhook (mode kompatibel browser).',
      };
    }
    throw err;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Generates a ready-to-deploy Google Apps Script (Code.gs) that runs 24/7 on Google's servers
 * to send daily previous-day attendance emails automatically even when the app/browser is closed.
 */
export function buildDailyEmailAppsScript(params: {
  companyName: string;
  recipients: string[];
  scheduleTime: string;
}): string {
  const safeTime = sanitizeScheduleTime(params.scheduleTime);
  const [hourStr, minuteStr] = safeTime.split(':');
  const hour = Number(hourStr);
  const minute = Number(minuteStr);
  const companyEscaped = JSON.stringify(params.companyName || 'Perusahaan');
  const recipientsJson = JSON.stringify(params.recipients);

  return `/**
 * Google Apps Script — Pengirim Email Otomatis Harian 24/7 (H-1)
 * Perusahaan: ${params.companyName || 'Perusahaan'}
 * Jadwal Otomatis: Setiap hari pukul ${safeTime} WIB (berjalan di server Google walau aplikasi ditutup)
 *
 * CARA PASANG (1x saja):
 * 1. Buka https://script.google.com → New Project → tempel seluruh kode ini.
 * 2. Klik Deploy → New deployment → Web app → Execute as: Me → Who has access: Anyone → Deploy.
 * 3. Salin URL Web App (.../exec) lalu tempel ke kolom "URL Webhook Otomatis 24/7" di aplikasi.
 * 4. Pilih fungsi "setupJadwalHarianOtomatis" di toolbar lalu klik Run (izinkan akses Gmail).
 */

var DEFAULT_RECIPIENTS = ${recipientsJson};
var COMPANY_NAME = ${companyEscaped};

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var data = JSON.parse(raw);
    var props = PropertiesService.getScriptProperties();

    // Simpan snapshot ringkasan H-1 terbaru untuk jadwal otomatis harian
    props.setProperty('LATEST_DIGEST_JSON', JSON.stringify(data));

    if (data.action === 'SEND_NOW') {
      var sentTo = sendDigestPayload(data);
      props.setProperty('LAST_SENT_REPORT_DATE', data.reportDate || '');
      return jsonResponse({ ok: true, message: 'Email otomatis terkirim ke: ' + sentTo.join(', ') });
    }

    return jsonResponse({ ok: true, message: 'Snapshot presensi tersimpan untuk jadwal harian.' });
  } catch (err) {
    return jsonResponse({ ok: false, message: String(err) });
  }
}

function kirimRingkasanHarianOtomatis() {
  var props = PropertiesService.getScriptProperties();
  var raw = props.getProperty('LATEST_DIGEST_JSON');
  if (!raw) return;

  var data = JSON.parse(raw);
  var lastSent = props.getProperty('LAST_SENT_REPORT_DATE');
  if (data.reportDate && lastSent === data.reportDate) {
    return; // Cegah pengiriman ganda untuk tanggal data yang sama
  }

  sendDigestPayload(data);
  if (data.reportDate) {
    props.setProperty('LAST_SENT_REPORT_DATE', data.reportDate);
  }
}

function sendDigestPayload(data) {
  var recipients = (data.recipients && data.recipients.length > 0)
    ? data.recipients
    : DEFAULT_RECIPIENTS;
  if (!recipients || recipients.length === 0) {
    throw new Error('Daftar email penerima kosong.');
  }
  var subject = data.subject || ('[Ringkasan Presensi Harian] ' + COMPANY_NAME);
  var plainBody = data.plainTextBody || 'Ringkasan presensi harian terlampir.';
  var htmlBody = data.htmlBody || plainBody;

  recipients.forEach(function(email) {
    MailApp.sendEmail({
      to: email,
      subject: subject,
      body: plainBody,
      htmlBody: htmlBody,
      name: COMPANY_NAME + ' — Presensi Otomatis'
    });
  });
  return recipients;
}

function setupJadwalHarianOtomatis() {
  // Hapus trigger lama agar tidak dobel
  ScriptApp.getProjectTriggers().forEach(function(t) {
    if (t.getHandlerFunction() === 'kirimRingkasanHarianOtomatis') {
      ScriptApp.deleteTrigger(t);
    }
  });

  ScriptApp.newTrigger('kirimRingkasanHarianOtomatis')
    .timeBased()
    .everyDays(1)
    .atHour(${hour})
    .nearMinute(${minute})
    .create();
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
`;
}

