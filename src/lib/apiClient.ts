import type {
  AdminAccount,
  AnomalyLog,
  AppUserRole,
  AttendanceRecord,
  CompanyProfile,
  RolePermission,
  Worker,
} from '../utils/attendanceLogic';
import type { DailyEmailDigestState } from '../utils/dailyEmailDigest';

export interface AuthUser {
  uid: string;
  id: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: AppUserRole;
  isSuperAdmin: boolean;
}

export interface ApiSyncResult {
  ok: boolean;
  error?: string;
}

export interface DatabaseHealthResponse {
  ok: boolean;
  configured: boolean;
  connected: boolean;
  schemaReady: boolean;
  latencyMs?: number;
  timezone: string;
  serverDateWita: string;
  serverTimeWita: string;
  counts: {
    admins: number;
    employees: number;
    attendances: number;
    leave_requests: number;
    fraud_logs: number;
    app_settings: number;
  };
  message: string;
}

export interface BackupFilePayload {
  backupVersion: string;
  exportedAt: string;
  exportedBy: string;
  timezone: string;
  backupDateWita: string;
  filename: string;
  counts: {
    admins: number;
    employees: number;
    attendances: number;
    leave_requests: number;
    fraud_logs: number;
    app_settings: number;
  };
  tables: {
    admins: Array<Record<string, unknown>>;
    employees: Array<Record<string, unknown>>;
    attendances: Array<Record<string, unknown>>;
    leave_requests: Array<Record<string, unknown>>;
    fraud_logs: Array<Record<string, unknown>>;
    app_settings: Array<Record<string, unknown>>;
  };
}

export const WITA_TIMEZONE = 'Asia/Makassar';

export function getWitaDateStr(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: WITA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value || '1970';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

async function apiFetch<T = unknown>(
  url: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T }> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  let data: unknown = {};
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await res.json();
    } catch {
      data = {};
    }
  } else {
    const text = await res.text().catch(() => '');
    const trimmed = text.trim();
    const isHtmlResponse =
      contentType.includes('text/html') ||
      /^<!doctype\s+html/i.test(trimmed) ||
      /^<html[\s>]/i.test(trimmed);

    if (isHtmlResponse) {
      const isWarmup = /Starting Server|Please wait while your application starts/i.test(trimmed);
      data = {
        ok: false,
        error: isWarmup
          ? 'Server preview sedang bersiap (Starting Server). Tunggu beberapa detik lalu muat ulang halaman dan coba lagi.'
          : `Server mengembalikan halaman HTML bukan data JSON (HTTP ${res.status}). Pastikan endpoint /api/* sudah aktif.`,
      };
    } else {
      data = { ok: res.ok, error: trimmed || `HTTP ${res.status}` };
    }
  }

  return { ok: res.ok, status: res.status, data: data as T };
}

function mapApiUserToAuthUser(raw: Record<string, unknown> | null | undefined): AuthUser | null {
  if (!raw || typeof raw.email !== 'string' || !raw.email) return null;
  const roleRaw = String(raw.role || 'SITE_OPERATOR');
  const role: AppUserRole =
    roleRaw === 'SUPER_ADMIN' || roleRaw === 'HR_MANAGER' || roleRaw === 'SITE_OPERATOR'
      ? roleRaw
      : 'SITE_OPERATOR';
  const id = String(raw.id || raw.uid || `adm-${raw.email}`);
  return {
    uid: id,
    id,
    email: raw.email,
    displayName: String(raw.name || raw.displayName || raw.email),
    photoURL: typeof raw.picture === 'string' && raw.picture ? raw.picture : undefined,
    role,
    isSuperAdmin: role === 'SUPER_ADMIN' || Boolean(raw.isSuperAdmin),
  };
}

// ============================================================================
// GOOGLE OAUTH 2.0 SESSION AUTHENTICATION (/api/auth/*)
// ============================================================================

export async function fetchCurrentAdminSession(): Promise<AuthUser | null> {
  try {
    const res = await apiFetch<{
      ok?: boolean;
      authenticated?: boolean;
      user?: Record<string, unknown> | null;
    }>('/api/auth/me', { method: 'GET' });
    if (!res.ok || !res.data?.authenticated) return null;
    return mapApiUserToAuthUser(res.data.user);
  } catch {
    return null;
  }
}

export function formatAuthError(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err) return err;
  return 'Gagal melakukan autentikasi Akun Google.';
}

/**
 * Initiates Google OAuth 2.0 login via /api/auth/google.
 * Opens Google's authorization URL directly in a popup (works cleanly inside iframes & Vercel),
 * and listens for postMessage from /api/auth/callback.
 */
export async function signInWithGoogleOAuth(): Promise<AuthUser> {
  const res = await apiFetch<{ ok?: boolean; url?: string; error?: string }>(
    '/api/auth/google?format=json',
    { method: 'GET' }
  );

  if (!res.ok || !res.data?.url) {
    throw new Error(
      res.data?.error ||
        'Gagal memulai Google OAuth 2.0. Pastikan GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET sudah diisi.'
    );
  }

  const authUrl = res.data.url;
  const width = 520;
  const height = 650;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));

  const popup = window.open(
    authUrl,
    'google_oauth_admin_login',
    `width=${width},height=${height},left=${left},top=${top},menubar=no,toolbar=no,status=no`
  );

  if (!popup) {
    // Fallback if popup is blocked and not inside a restricted iframe
    if (window.self === window.top) {
      window.location.href = authUrl;
      return new Promise<AuthUser>(() => {});
    }
    throw new Error(
      'Pop-up login diblokir oleh browser. Izinkan pop-up untuk situs ini lalu klik tombol Masuk kembali.'
    );
  }

  return new Promise<AuthUser>((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(pollTimer);
    };

    const onMessage = async (event: MessageEvent) => {
      if (settled) return;
      const data = event.data as {
        type?: string;
        user?: Record<string, unknown>;
        error?: string;
      } | null;

      if (!data || typeof data !== 'object') return;

      if (data.type === 'OAUTH_AUTH_SUCCESS') {
        settled = true;
        cleanup();
        const sessionUser =
          (await fetchCurrentAdminSession()) || mapApiUserToAuthUser(data.user);
        if (sessionUser) {
          resolve(sessionUser);
        } else {
          reject(new Error('Login Google berhasil, namun cookie sesi tidak terbaca. Muat ulang halaman.'));
        }
      } else if (data.type === 'OAUTH_AUTH_ERROR') {
        settled = true;
        cleanup();
        reject(new Error(data.error || 'Akses Ditolak: Akun Google Anda tidak terdaftar sebagai Admin'));
      }
    };

    window.addEventListener('message', onMessage);

    const pollTimer = window.setInterval(async () => {
      if (settled) return;
      if (popup.closed) {
        settled = true;
        cleanup();
        const sessionUser = await fetchCurrentAdminSession();
        if (sessionUser) {
          resolve(sessionUser);
        } else {
          reject(new Error('Proses login Google ditutup sebelum selesai.'));
        }
      }
    }, 500);
  });
}

export async function logoutAdminSession(): Promise<void> {
  try {
    await apiFetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // Ignore network errors on logout
  }
}

// ============================================================================
// DATABASE HEALTH (/api/health)
// ============================================================================

export async function fetchDatabaseHealth(): Promise<DatabaseHealthResponse> {
  try {
    const res = await apiFetch<DatabaseHealthResponse>('/api/health', { method: 'GET' });
    if (res.data && typeof res.data === 'object' && 'counts' in res.data) {
      return res.data;
    }
    return {
      ok: false,
      configured: false,
      connected: false,
      schemaReady: false,
      timezone: WITA_TIMEZONE,
      serverDateWita: getWitaDateStr(),
      serverTimeWita: `${getWitaDateStr()} WITA`,
      counts: { admins: 0, employees: 0, attendances: 0, leave_requests: 0, fraud_logs: 0, app_settings: 0 },
      message: 'Endpoint /api/health belum merespons.',
    };
  } catch (err) {
    return {
      ok: false,
      configured: false,
      connected: false,
      schemaReady: false,
      timezone: WITA_TIMEZONE,
      serverDateWita: getWitaDateStr(),
      serverTimeWita: `${getWitaDateStr()} WITA`,
      counts: { admins: 0, employees: 0, attendances: 0, leave_requests: 0, fraud_logs: 0, app_settings: 0 },
      message: err instanceof Error ? err.message : 'Gagal menghubungi server API.',
    };
  }
}

// ============================================================================
// PUBLIC KIOSK ATTENDANCE SCAN (/api/attendance/scan)
// ============================================================================

export async function submitPublicAttendanceScan(payload: {
  qr_code_token: string;
  lokasi_lat?: number | null;
  lokasi_lng?: number | null;
  recorded_by?: string;
  verification_method?: string;
  biometric_score?: number;
}): Promise<{ ok: boolean; action?: 'CHECK_IN' | 'CHECK_OUT'; message?: string; error?: string }> {
  try {
    const res = await apiFetch<{
      ok?: boolean;
      action?: 'CHECK_IN' | 'CHECK_OUT';
      message?: string;
      error?: string;
    }>('/api/attendance/scan', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      ok: Boolean(res.ok && res.data?.ok),
      action: res.data?.action,
      message: res.data?.message,
      error: res.data?.error,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal mengirim scan ke server.',
    };
  }
}

// ============================================================================
// PROTECTED ADMIN CRUD API (/api/admin/*)
// ============================================================================

export async function fetchWorkersFromApi(): Promise<Worker[]> {
  try {
    const res = await apiFetch<{ ok?: boolean; employees?: Worker[] }>('/api/admin/employees');
    if (res.ok && Array.isArray(res.data?.employees)) {
      return res.data.employees;
    }
    return [];
  } catch {
    return [];
  }
}

export async function syncWorkersToApi(workers: Worker[]): Promise<ApiSyncResult> {
  try {
    const res = await apiFetch<{ ok?: boolean; error?: string }>('/api/admin/employees', {
      method: 'POST',
      body: JSON.stringify({ workers }),
    });
    return { ok: Boolean(res.ok && res.data?.ok), error: res.data?.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Gagal menyimpan pekerja.' };
  }
}

export async function deleteWorkerFromApi(workerId: string): Promise<ApiSyncResult> {
  try {
    const res = await apiFetch<{ ok?: boolean; error?: string }>(
      `/api/admin/employees?id=${encodeURIComponent(workerId)}`,
      { method: 'DELETE' }
    );
    return { ok: Boolean(res.ok && res.data?.ok), error: res.data?.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Gagal menghapus pekerja.' };
  }
}

export async function fetchAttendancesFromApi(): Promise<AttendanceRecord[]> {
  try {
    const res = await apiFetch<{ ok?: boolean; attendances?: AttendanceRecord[] }>(
      '/api/admin/attendances'
    );
    if (res.ok && Array.isArray(res.data?.attendances)) {
      return res.data.attendances;
    }
    return [];
  } catch {
    return [];
  }
}

export async function syncAttendancesToApi(records: AttendanceRecord[]): Promise<ApiSyncResult> {
  try {
    const textOnlyRecords = records.map(({ faceSnapshot: _omittedPhoto, ...rest }) => rest);
    const res = await apiFetch<{ ok?: boolean; error?: string }>('/api/admin/attendances', {
      method: 'POST',
      body: JSON.stringify({ records: textOnlyRecords }),
    });
    return { ok: Boolean(res.ok && res.data?.ok), error: res.data?.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Gagal menyimpan presensi.' };
  }
}

export async function deleteAttendancesFromApi(ids: string[]): Promise<ApiSyncResult> {
  try {
    const res = await apiFetch<{ ok?: boolean; error?: string }>('/api/admin/attendances', {
      method: 'DELETE',
      body: JSON.stringify({ ids }),
    });
    return { ok: Boolean(res.ok && res.data?.ok), error: res.data?.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Gagal menghapus presensi.' };
  }
}

export async function fetchAdminAccountsFromApi(): Promise<AdminAccount[]> {
  try {
    const res = await apiFetch<{ ok?: boolean; admins?: AdminAccount[] }>(
      '/api/admin/records?resource=admins'
    );
    if (res.ok && Array.isArray(res.data?.admins)) {
      return res.data.admins;
    }
    return [];
  } catch {
    return [];
  }
}

export async function syncAdminAccountsToApi(accounts: AdminAccount[]): Promise<ApiSyncResult> {
  try {
    const res = await apiFetch<{ ok?: boolean; error?: string }>(
      '/api/admin/records?resource=admins',
      {
        method: 'POST',
        body: JSON.stringify({ admins: accounts }),
      }
    );
    return { ok: Boolean(res.ok && res.data?.ok), error: res.data?.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Gagal menyimpan akun admin.' };
  }
}

export async function deleteAdminAccountFromApi(adminId: string): Promise<ApiSyncResult> {
  try {
    const res = await apiFetch<{ ok?: boolean; error?: string }>(
      `/api/admin/records?resource=admins&id=${encodeURIComponent(adminId)}`,
      { method: 'DELETE' }
    );
    return { ok: Boolean(res.ok && res.data?.ok), error: res.data?.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Gagal menghapus admin.' };
  }
}

export async function fetchAllAppSettingsFromApi(): Promise<{
  company_profile?: CompanyProfile;
  role_permissions?: Record<AppUserRole, RolePermission>;
  daily_email_digest?: DailyEmailDigestState;
} | null> {
  try {
    const res = await apiFetch<{
      ok?: boolean;
      settings?: {
        company_profile?: CompanyProfile;
        role_permissions?: Record<AppUserRole, RolePermission>;
        daily_email_digest?: DailyEmailDigestState;
      };
    }>('/api/admin/records?resource=settings');
    if (res.ok && res.data?.settings) {
      return res.data.settings;
    }
    return null;
  } catch {
    return null;
  }
}

export async function saveAppSettingToApi(key: string, value: unknown): Promise<ApiSyncResult> {
  try {
    const res = await apiFetch<{ ok?: boolean; error?: string }>(
      '/api/admin/records?resource=settings',
      {
        method: 'POST',
        body: JSON.stringify({ key, value }),
      }
    );
    return { ok: Boolean(res.ok && res.data?.ok), error: res.data?.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.' };
  }
}

export async function saveFraudLogToApi(log: AnomalyLog): Promise<ApiSyncResult> {
  try {
    const res = await apiFetch<{ ok?: boolean; error?: string }>(
      '/api/admin/records?resource=fraud_logs',
      {
        method: 'POST',
        body: JSON.stringify(log),
      }
    );
    return { ok: Boolean(res.ok && res.data?.ok), error: res.data?.error };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Gagal menyimpan log audit.' };
  }
}

export async function sendAutomatedEmailViaApi(payload: {
  to: string | string[];
  subject: string;
  text: string;
  html: string;
  fromName?: string;
  replyTo?: string;
}): Promise<{
  ok: boolean;
  provider?: 'gmail_smtp' | 'resend';
  messageId?: string;
  code?: string;
  error?: string;
}> {
  try {
    const res = await apiFetch<{
      ok?: boolean;
      provider?: 'gmail_smtp' | 'resend';
      messageId?: string;
      code?: string;
      error?: string;
    }>('/api/admin/records?resource=send_email', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      ok: Boolean(res.ok && res.data?.ok),
      provider: res.data?.provider,
      messageId: res.data?.messageId,
      code: res.data?.code,
      error: res.data?.error || (!res.ok ? `Gagal mengirim email (HTTP ${res.status}).` : undefined),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi server pengirim email.',
    };
  }
}

export async function fetchFullBackupFromApi(): Promise<BackupFilePayload | null> {
  try {
    const res = await apiFetch<BackupFilePayload & { ok?: boolean }>('/api/admin/backup');
    if (res.ok && res.data?.tables) {
      return res.data;
    }
    return null;
  } catch {
    return null;
  }
}

export async function restoreFullBackupToApi(
  payload: BackupFilePayload
): Promise<{
  ok: boolean;
  message?: string;
  error?: string;
  restored?: Record<string, number>;
}> {
  try {
    const res = await apiFetch<{
      ok?: boolean;
      message?: string;
      error?: string;
      restored?: Record<string, number>;
    }>('/api/admin/restore', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      ok: Boolean(res.ok && res.data?.ok),
      message: res.data?.message,
      error: res.data?.error,
      restored: res.data?.restored,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal mengirim file pemulihan ke server.',
    };
  }
}

// ============================================================================
// CLIENT-SIDE UTF-8 CSV EXPORT HELPER (Zero-Cost Excel / Sheets Compatible)
// ============================================================================

export function buildUtf8AttendanceCsv(records: AttendanceRecord[]): string {
  const escapeCsv = (val: string | number | undefined | null): string => {
    const str = String(val ?? '');
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const headers = [
    'ID Presensi',
    'Tanggal (WITA)',
    'NIP / Kode',
    'Nama Pekerja',
    'Divisi',
    'Jabatan',
    'Jam Masuk',
    'Jam Pulang',
    'Status',
    'Terlambat (Menit)',
    'Jam Produktif',
    'Lembur (Menit)',
    'Admin / Petugas',
    'Catatan',
  ];

  const rows = records.map((r) => [
    r.id,
    r.date,
    r.workerCode,
    r.workerName,
    r.department,
    r.role,
    r.checkInTime || '-',
    r.checkOutTime || '-',
    r.status,
    r.lateMinutes || 0,
    r.productiveHours || 0,
    r.overtimeMinutes || 0,
    r.recordedBy || 'Petugas Pos Kios',
    r.notes || r.absenceReason || '',
  ]);

  const csvBody = [
    headers.map(escapeCsv).join(','),
    ...rows.map((row) => row.map(escapeCsv).join(',')),
  ].join('\r\n');

  // UTF-8 BOM so Microsoft Excel & Google Sheets open Indonesian characters cleanly
  return `\uFEFF${csvBody}`;
}
