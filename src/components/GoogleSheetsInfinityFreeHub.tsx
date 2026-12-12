import React, { useState, useEffect, useRef } from 'react';
import {
  Database,
  FileSpreadsheet,
  Download,
  Upload,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  LogOut,
  ShieldCheck,
  Lock,
  User as UserIcon,
  Clock,
  FileJson,
  Code2,
  X,
} from 'lucide-react';
import schemaSql from '../../schema.sql?raw';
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
import { exportAttendanceToExcel } from '../utils/exportUtils';
import {
  type AuthUser,
  type BackupFilePayload,
  type DatabaseHealthResponse,
  WITA_TIMEZONE,
  buildUtf8AttendanceCsv,
  fetchDatabaseHealth,
  fetchFullBackupFromApi,
  getWitaDateStr,
  logoutAdminSession,
  restoreFullBackupToApi,
} from '../lib/apiClient';

export interface RestoredLocalSnapshot {
  workers?: Worker[];
  attendanceRecords?: AttendanceRecord[];
  adminAccounts?: AdminAccount[];
  anomalies?: AnomalyLog[];
  companyProfile?: CompanyProfile;
  rolePermissions?: Record<AppUserRole, RolePermission>;
  dailyDigestState?: DailyEmailDigestState;
}

interface GoogleSheetsInfinityFreeHubProps {
  todayRecords: AttendanceRecord[];
  allRecords: AttendanceRecord[];
  workers: Worker[];
  companyProfile: CompanyProfile;
  adminUser?: AuthUser | null;
  adminRoleLabel?: string;
  isSuperAdmin?: boolean;
  adminAccounts?: AdminAccount[];
  anomalies?: AnomalyLog[];
  rolePermissions?: Record<AppUserRole, RolePermission>;
  dailyDigestState?: DailyEmailDigestState;
  onLogout?: () => void;
  onRestoreLocalSnapshot?: (snapshot: RestoredLocalSnapshot) => void;
}

function triggerFileDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function extractLocalSnapshotFromBackup(payload: BackupFilePayload): RestoredLocalSnapshot {
  const result: RestoredLocalSnapshot = {};
  const tables = payload.tables;

  if (Array.isArray(tables.employees) && tables.employees.length > 0) {
    result.workers = tables.employees
      .map((row): Worker | null => {
        const meta =
          row.metadata && typeof row.metadata === 'object'
            ? (row.metadata as Record<string, unknown>)
            : row;
        const id = String(row.id || meta.id || '').trim();
        const code = String(row.nip || meta.code || '').trim();
        const name = String(row.nama || meta.name || '').trim();
        if (!id || !code || !name) return null;
        return {
          ...(meta as unknown as Worker),
          id,
          code,
          name,
          role: String(row.jabatan || meta.role || 'Pekerja Lapangan'),
          department: String(row.divisi || meta.department || 'Umum'),
          active:
            row.status_aktif !== undefined
              ? Boolean(row.status_aktif)
              : meta.active !== false,
          bloodType: (String(meta.bloodType || 'O') as Worker['bloodType']) || 'O',
          emergencyContact: String(meta.emergencyContact || '-'),
        };
      })
      .filter((w): w is Worker => Boolean(w));
  }

  if (Array.isArray(tables.attendances) && tables.attendances.length > 0) {
    result.attendanceRecords = tables.attendances
      .map((row): AttendanceRecord | null => {
        const meta =
          row.metadata && typeof row.metadata === 'object'
            ? (row.metadata as Record<string, unknown>)
            : row;
        const id = String(row.id || meta.id || '').trim();
        const workerId = String(row.employee_id || meta.workerId || '').trim();
        const date = String(row.tanggal || meta.date || '').slice(0, 10);
        if (!id || !workerId || !date) return null;
        return {
          ...(meta as unknown as AttendanceRecord),
          id,
          workerId,
          workerCode: String(meta.workerCode || ''),
          workerName: String(meta.workerName || ''),
          department: String(meta.department || 'Umum'),
          role: String(meta.role || 'Pekerja'),
          date,
          checkInTime: String(meta.checkInTime || ''),
          checkOutTime: meta.checkOutTime ? String(meta.checkOutTime) : undefined,
          status: (String(row.status || meta.status || 'Hadir') as AttendanceRecord['status']),
          lateMinutes: Number(row.late_minutes ?? meta.lateMinutes ?? 0),
          productiveHours: Number(row.productive_hours ?? meta.productiveHours ?? 0),
          overtimeMinutes: Number(row.overtime_minutes ?? meta.overtimeMinutes ?? 0),
          overtimeHours: Number(meta.overtimeHours ?? 0),
          verificationMethod:
            (meta.verificationMethod as AttendanceRecord['verificationMethod']) || 'QR+Manual',
          biometricMatchScore: Number(meta.biometricMatchScore ?? 0),
          isOfflineSync: Boolean(meta.isOfflineSync),
          anomalyFlags: Array.isArray(meta.anomalyFlags)
            ? (meta.anomalyFlags as string[])
            : [],
          notes: row.notes ? String(row.notes) : meta.notes ? String(meta.notes) : undefined,
          recordedBy: row.recorded_by
            ? String(row.recorded_by)
            : meta.recordedBy
            ? String(meta.recordedBy)
            : undefined,
        };
      })
      .filter((r): r is AttendanceRecord => Boolean(r));
  }

  if (Array.isArray(tables.admins) && tables.admins.length > 0) {
    result.adminAccounts = tables.admins
      .map((row): AdminAccount | null => {
        const id = String(row.id || '').trim();
        const email = String(row.email || '').trim().toLowerCase();
        if (!id || !email) return null;
        const rawRole = String(row.role || 'SITE_OPERATOR');
        const role: AppUserRole =
          rawRole === 'SUPER_ADMIN' || rawRole === 'HR_MANAGER' || rawRole === 'SITE_OPERATOR'
            ? rawRole
            : 'SITE_OPERATOR';
        return {
          id,
          email,
          name: String(row.nama || row.name || email),
          role,
          active: row.active !== false,
          addedAt: String(row.created_at || row.addedAt || new Date().toISOString()),
          addedBy: row.added_by ? String(row.added_by) : row.addedBy ? String(row.addedBy) : 'Restore JSON',
          ...(row.custom_permissions && typeof row.custom_permissions === 'object'
            ? { customPermissions: row.custom_permissions as Partial<RolePermission> }
            : row.customPermissions && typeof row.customPermissions === 'object'
            ? { customPermissions: row.customPermissions as Partial<RolePermission> }
            : {}),
        };
      })
      .filter((a): a is AdminAccount => Boolean(a));
  }

  if (Array.isArray(tables.fraud_logs) && tables.fraud_logs.length > 0) {
    result.anomalies = tables.fraud_logs
      .map((row): AnomalyLog | null => {
        const id = String(row.id || '').trim();
        const description = String(row.description || '').trim();
        if (!id || !description) return null;
        return {
          id,
          timestamp: String(row.created_at || row.timestamp || new Date().toISOString()),
          workerId: String(row.employee_id || row.workerId || ''),
          workerCode: String(row.worker_code || row.workerCode || ''),
          workerName: String(row.worker_name || row.workerName || ''),
          type: (String(row.category || row.type || 'GEOFENCE_VIOLATION') as AnomalyLog['type']),
          severity: (String(row.severity || 'WARNING') as AnomalyLog['severity']),
          description,
          resolved: Boolean(row.resolved),
          resolvedBy: row.resolved_by ? String(row.resolved_by) : undefined,
          resolvedAt: row.resolved_at ? String(row.resolved_at) : undefined,
        };
      })
      .filter((l): l is AnomalyLog => Boolean(l));
  }

  if (Array.isArray(tables.app_settings)) {
    for (const st of tables.app_settings) {
      const key = String(st.key || '');
      if (key === 'company_profile' && st.value && typeof st.value === 'object') {
        result.companyProfile = st.value as CompanyProfile;
      } else if (key === 'role_permissions' && st.value && typeof st.value === 'object') {
        result.rolePermissions = st.value as Record<AppUserRole, RolePermission>;
      } else if (key === 'daily_email_digest' && st.value && typeof st.value === 'object') {
        result.dailyDigestState = st.value as DailyEmailDigestState;
      }
    }
  }

  return result;
}

export const GoogleSheetsInfinityFreeHub: React.FC<GoogleSheetsInfinityFreeHubProps> = ({
  todayRecords,
  allRecords,
  workers,
  companyProfile,
  adminUser = null,
  adminRoleLabel = 'Super Admin',
  isSuperAdmin = false,
  adminAccounts = [],
  anomalies = [],
  rolePermissions,
  dailyDigestState,
  onLogout,
  onRestoreLocalSnapshot,
}) => {
  // 1. Health state
  const [health, setHealth] = useState<DatabaseHealthResponse | null>(null);
  const [isCheckingHealth, setIsCheckingHealth] = useState(false);

  // 2. Action feedback & loading state
  const [activeAction, setActiveAction] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  // 3. Restore JSON modal state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingRestore, setPendingRestore] = useState<{
    filename: string;
    payload: BackupFilePayload;
    counts: {
      admins: number;
      employees: number;
      attendances: number;
      leave_requests: number;
      fraud_logs: number;
      app_settings: number;
    };
  } | null>(null);

  // 4. Collapsible SQL schema state
  const [isSchemaOpen, setIsSchemaOpen] = useState(false);
  const [copiedSql, setCopiedSql] = useState(false);

  const loadHealth = async (showFeedback = false) => {
    setIsCheckingHealth(true);
    try {
      const res = await fetchDatabaseHealth();
      setHealth(res);
      if (showFeedback) {
        setActionFeedback({
          type: res.ok ? 'success' : 'info',
          message: res.ok
            ? `Koneksi Neon Postgres aktif (${res.latencyMs ?? 0} ms) • Zona waktu ${res.timezone}.`
            : res.message,
        });
      }
    } finally {
      setIsCheckingHealth(false);
    }
  };

  useEffect(() => {
    void loadHealth(false);
  }, []);

  const handleLogoutClick = async () => {
    await logoutAdminSession();
    onLogout?.();
  };

  // Card 2: Export UTF-8 CSV (Excel / Google Sheets ready)
  const handleExportCsv = () => {
    setActiveAction('csv');
    setActionFeedback(null);
    try {
      const witaDate = getWitaDateStr();
      const csvContent = buildUtf8AttendanceCsv(allRecords);
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const filename = `rekap-presensi-${witaDate}.csv`;
      triggerFileDownload(blob, filename);
      setActionFeedback({
        type: 'success',
        message: `File CSV UTF-8 "${filename}" (${allRecords.length} baris presensi) berhasil diunduh dan siap dibuka di Excel / Google Sheets.`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal membuat file CSV.',
      });
    } finally {
      setActiveAction(null);
    }
  };

  // Card 2 Secondary: Export Multi-Sheet Excel (.xlsx)
  const handleExportExcel = () => {
    setActiveAction('xlsx');
    setActionFeedback(null);
    try {
      const witaDate = getWitaDateStr();
      const filename = `rekap-presensi-${witaDate}.xlsx`;
      exportAttendanceToExcel(allRecords, workers, anomalies, filename, companyProfile);
      setActionFeedback({
        type: 'success',
        message: `File Excel "${filename}" (${allRecords.length} presensi, ${workers.length} pekerja) berhasil diunduh.`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal membuat file Excel.',
      });
    } finally {
      setActiveAction(null);
    }
  };

  // Card 3: Full JSON Backup (Arsip Google Drive)
  const handleDownloadFullJsonBackup = async () => {
    setActiveAction('backup');
    setActionFeedback(null);
    try {
      const witaDate = getWitaDateStr();
      const filename = `backup-absensi-${witaDate}.json`;
      const serverBackup = await fetchFullBackupFromApi();

      let payload: BackupFilePayload;
      let sourceLabel = 'Neon Postgres';

      if (serverBackup && serverBackup.tables) {
        payload = {
          ...serverBackup,
          filename,
        };
      } else {
        sourceLabel = 'Snapshot Lokal (Browser)';
        const settingsRows: Array<Record<string, unknown>> = [
          { key: 'company_profile', value: companyProfile },
        ];
        if (rolePermissions) {
          settingsRows.push({ key: 'role_permissions', value: rolePermissions });
        }
        if (dailyDigestState) {
          settingsRows.push({ key: 'daily_email_digest', value: dailyDigestState });
        }

        const leaveRows = allRecords
          .filter((r) => ['Izin', 'Sakit', 'Cuti', 'Absen'].includes(r.status))
          .map((r) => ({
            id: `lv-${r.id}`,
            employee_id: r.workerId,
            tanggal_mulai: r.date,
            tanggal_selesai: r.date,
            jenis: r.status,
            kategori: r.absenceCategory || null,
            alasan: r.absenceReason || r.notes || null,
            has_doctor_note: Boolean(r.hasDoctorNote),
            attachment_name: r.attachmentFileName || null,
            recorded_by: r.recordedBy || adminUser?.email || 'Admin',
          }));

        payload = {
          backupVersion: 'neon-postgres-v1',
          exportedAt: new Date().toISOString(),
          exportedBy: adminUser?.email || 'admin',
          timezone: WITA_TIMEZONE,
          backupDateWita: witaDate,
          filename,
          counts: {
            admins: adminAccounts.length,
            employees: workers.length,
            attendances: allRecords.length,
            leave_requests: leaveRows.length,
            fraud_logs: anomalies.length,
            app_settings: settingsRows.length,
          },
          tables: {
            admins: adminAccounts.map((a) => ({
              id: a.id,
              email: a.email,
              nama: a.name,
              role: a.role,
              active: a.active,
              custom_permissions: a.customPermissions || null,
              added_by: a.addedBy || 'System',
              created_at: a.addedAt,
            })),
            employees: workers.map((w) => ({
              id: w.id,
              nip: w.code,
              nama: w.name,
              divisi: w.department,
              jabatan: w.role,
              qr_code_token: w.code,
              status_aktif: w.active,
              metadata: w,
            })),
            attendances: allRecords.map((r) => ({
              id: r.id,
              employee_id: r.workerId,
              tanggal: r.date,
              jam_masuk: r.checkInTime ? `${r.date}T${r.checkInTime.length === 5 ? `${r.checkInTime}:00` : r.checkInTime}+08:00` : null,
              jam_pulang: r.checkOutTime ? `${r.date}T${r.checkOutTime.length === 5 ? `${r.checkOutTime}:00` : r.checkOutTime}+08:00` : null,
              status: r.status,
              lokasi_lat: r.latitude ?? null,
              lokasi_lng: r.longitude ?? null,
              late_minutes: r.lateMinutes || 0,
              productive_hours: r.productiveHours || 0,
              overtime_minutes: r.overtimeMinutes || 0,
              recorded_by: r.recordedBy || null,
              notes: r.notes || null,
              metadata: r,
            })),
            leave_requests: leaveRows,
            fraud_logs: anomalies.map((a) => ({
              id: a.id,
              employee_id: a.workerId,
              worker_code: a.workerCode,
              worker_name: a.workerName,
              category: a.type,
              severity: a.severity,
              description: a.description,
              resolved: a.resolved,
              resolved_by: a.resolvedBy || null,
              resolved_at: a.resolvedAt || null,
              created_at: a.timestamp,
            })),
            app_settings: settingsRows,
          },
        };
      }

      const jsonText = JSON.stringify(payload, null, 2);
      const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8;' });
      triggerFileDownload(blob, filename);

      setActionFeedback({
        type: 'success',
        message: `Backup penuh "${filename}" berhasil diunduh dari ${sourceLabel} (${payload.counts.employees} pekerja, ${payload.counts.attendances} presensi, ${payload.counts.admins} admin). Unggah file ini ke Google Drive untuk arsip.`,
      });
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal membuat file backup JSON.',
      });
    } finally {
      setActiveAction(null);
    }
  };

  // Card 4: Select JSON file for Restore
  const handleRestoreFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setActionFeedback(null);
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText) as BackupFilePayload;
      if (!parsed || typeof parsed !== 'object' || !parsed.tables || typeof parsed.tables !== 'object') {
        throw new Error(
          'Struktur file JSON tidak valid. Gunakan file hasil "Backup Penuh JSON" (backup-absensi-YYYY-MM-DD.json).'
        );
      }

      const t = parsed.tables;
      setPendingRestore({
        filename: file.name,
        payload: parsed,
        counts: {
          admins: Array.isArray(t.admins) ? t.admins.length : 0,
          employees: Array.isArray(t.employees) ? t.employees.length : 0,
          attendances: Array.isArray(t.attendances) ? t.attendances.length : 0,
          leave_requests: Array.isArray(t.leave_requests) ? t.leave_requests.length : 0,
          fraud_logs: Array.isArray(t.fraud_logs) ? t.fraud_logs.length : 0,
          app_settings: Array.isArray(t.app_settings) ? t.app_settings.length : 0,
        },
      });
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal membaca file backup JSON.',
      });
    }
  };

  // Card 4: Execute Confirmed Restore
  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    setActiveAction('restore');
    setActionFeedback(null);
    const { payload, filename } = pendingRestore;

    try {
      const apiRes = await restoreFullBackupToApi(payload);
      const localSnapshot = extractLocalSnapshotFromBackup(payload);
      onRestoreLocalSnapshot?.(localSnapshot);

      setPendingRestore(null);
      await loadHealth(false);

      if (apiRes.ok) {
        setActionFeedback({
          type: 'success',
          message:
            apiRes.message ||
            `Database Neon Postgres & tampilan aplikasi berhasil dipulihkan dari "${filename}".`,
        });
      } else {
        setActionFeedback({
          type: 'info',
          message: `Data lokal aplikasi berhasil dipulihkan dari "${filename}". Info server Neon: ${
            apiRes.error || 'DATABASE_URL belum aktif di server ini.'
          }`,
        });
      }
    } catch (err) {
      setActionFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal memulihkan backup JSON.',
      });
    } finally {
      setActiveAction(null);
    }
  };

  // Collapsible Schema SQL copy
  const handleCopySql = () => {
    const copyFallback = () => {
      const ta = document.createElement('textarea');
      ta.value = schemaSql;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {
        // Ignore clipboard failure
      }
      document.body.removeChild(ta);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(schemaSql).catch(copyFallback);
    } else {
      copyFallback();
    }
    setCopiedSql(true);
    window.setTimeout(() => setCopiedSql(false), 2500);
  };

  const employeeCountDisplay = health?.connected ? health.counts.employees : workers.length;
  const attendanceCountDisplay = health?.connected ? health.counts.attendances : allRecords.length;
  const adminCountDisplay = health?.connected ? health.counts.admins : adminAccounts.length;

  return (
    <div className="space-y-6">
      {/* Header Banner + Admin Profile Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                VERCEL + NEON POSTGRES
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                ZERO BILLING / FREE TIER
              </span>
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">
              Pusat Database Neon Postgres &amp; Backup Data
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-2xl">
              Pantau koneksi database PostgreSQL serverless di Neon (zona waktu operasional WITA /{' '}
              <span className="font-mono">Asia/Makassar</span>), unduh rekap CSV/Excel tanpa biaya
              API, serta kelola cadangan penuh JSON untuk arsip Google Drive.
            </p>
          </div>

          {/* Right Admin Profile Card */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div className="flex items-center gap-3 bg-slate-50 dark:bg-slate-800 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700">
              <div className="w-9 h-9 rounded-full bg-indigo-600 text-white font-bold flex items-center justify-center text-xs overflow-hidden shrink-0">
                {adminUser?.photoURL ? (
                  <img
                    src={adminUser.photoURL}
                    alt={adminUser.displayName || 'Profil Admin'}
                    className="w-full h-full rounded-full object-cover"
                  />
                ) : (
                  <UserIcon className="w-4 h-4" />
                )}
              </div>
              <div className="text-left text-xs min-w-0">
                <div className="font-bold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <span className="truncate max-w-[160px]">
                    {adminUser?.displayName || 'Administrator'}
                  </span>
                  <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
                    {adminRoleLabel}
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 font-mono truncate max-w-[200px]">
                  {adminUser?.email || 'Sesi Admin Aktif'}
                </div>
              </div>
              {onLogout && (
                <button
                  type="button"
                  onClick={handleLogoutClick}
                  className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer shrink-0"
                  title="Logout Admin"
                  aria-label="Logout Admin"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Action Feedback Banner */}
        {actionFeedback && (
          <div
            role="status"
            className={`mt-4 p-3 rounded-xl text-xs flex items-center justify-between gap-2 ${
              actionFeedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                : actionFeedback.type === 'error'
                ? 'bg-red-50 dark:bg-red-950/60 text-red-800 dark:text-red-300 border border-red-200 dark:border-red-800'
                : 'bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {actionFeedback.type === 'error' ? (
                <AlertCircle className="w-4 h-4 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              )}
              <span>{actionFeedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionFeedback(null)}
              className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
              aria-label="Tutup notifikasi"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* 4-Card Functional Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Card 1: Status Database Neon Postgres */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="w-10 h-10 rounded-xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                <Database className="w-5 h-5" />
              </div>
              <span
                className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                  health?.ok
                    ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : health && !health.configured
                    ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                }`}
              >
                {isCheckingHealth
                  ? 'MEMERIKSA...'
                  : health?.ok
                  ? `TERHUBUNG (${health.latencyMs ?? 0} ms)`
                  : health && !health.configured
                  ? 'ENV BELUM DIATUR'
                  : 'OFFLINE / CEK KONEKSI'}
              </span>
            </div>

            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Status Database Neon Postgres
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {health?.message ||
                  'Memeriksa endpoint /api/health dan koneksi DATABASE_URL Neon Postgres.'}
              </p>
            </div>

            {/* Table Row Counts */}
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 text-center">
                <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  employees
                </div>
                <div className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {employeeCountDisplay}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 text-center">
                <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  attendances
                </div>
                <div className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {attendanceCountDisplay}
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80 text-center">
                <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                  admins
                </div>
                <div className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {adminCountDisplay}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 px-3 py-1.5 rounded-lg border border-slate-100 dark:border-slate-800">
              <span className="flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-indigo-500" />
                <span>Zona Waktu: {health?.timezone || WITA_TIMEZONE} (WITA)</span>
              </span>
              <span className="font-mono text-[10px]">
                {health?.serverTimeWita || `${getWitaDateStr()} WITA`}
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={isCheckingHealth}
            onClick={() => void loadHealth(true)}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${isCheckingHealth ? 'animate-spin' : ''}`} />
            <span>{isCheckingHealth ? 'Memeriksa Koneksi...' : 'Tes Koneksi & Refresh'}</span>
          </button>
        </div>

        {/* Card 2: Export Rekap Excel / CSV */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <FileSpreadsheet className="w-5 h-5" />
              </div>
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                CSV UTF-8 &amp; XLSX
              </span>
            </div>

            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Export Rekap Excel / CSV
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Unduh seluruh catatan presensi ke file <span className="font-mono">.csv</span>{' '}
                berformat UTF-8 BOM yang langsung rapi dibuka di Microsoft Excel maupun Google
                Sheets tanpa API berbayar.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  Total Catatan Presensi
                </div>
                <div className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {allRecords.length} baris
                </div>
              </div>
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700/80">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  Presensi Hari Ini
                </div>
                <div className="text-base font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5">
                  {todayRecords.length} pekerja
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              disabled={activeAction === 'csv'}
              onClick={handleExportCsv}
              className="flex-1 flex items-center justify-center gap-2 py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>Unduh Rekap CSV (UTF-8)</span>
            </button>
            <button
              type="button"
              disabled={activeAction === 'xlsx'}
              onClick={handleExportExcel}
              className="flex items-center justify-center gap-1.5 py-2.5 px-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>Excel (.xlsx)</span>
            </button>
          </div>
        </div>

        {/* Card 3: Backup Penuh JSON (Arsip Google Drive) */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <FileJson className="w-5 h-5" />
              </div>
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                ARSIP LENGKAP 6 TABEL
              </span>
            </div>

            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Backup Penuh JSON (Arsip Google Drive)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Unduh 1 file cadangan bertanggal (
                <span className="font-mono text-[11px]">
                  backup-absensi-{getWitaDateStr()}.json
                </span>
                ) berisi seluruh tabel database untuk disimpan rutin oleh Admin ke Google Drive.
              </p>
            </div>

            <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-100 dark:border-blue-900/50 text-[11px] text-blue-800 dark:text-blue-200 space-y-1">
              <div className="font-bold">Tabel tercakup dalam file arsip:</div>
              <div className="font-mono text-[10px] text-blue-700 dark:text-blue-300">
                admins • employees • attendances • leave_requests • fraud_logs • app_settings
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={activeAction === 'backup'}
            onClick={() => void handleDownloadFullJsonBackup()}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>
              {activeAction === 'backup'
                ? 'Menyiapkan File Backup...'
                : 'Unduh Backup Penuh (.json)'}
            </span>
          </button>
        </div>

        {/* Card 4: Restore Backup JSON (Super Admin) */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                <Upload className="w-5 h-5" />
              </div>
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 flex items-center gap-1">
                {isSuperAdmin ? (
                  <>
                    <ShieldCheck className="w-3 h-3" />
                    <span>SUPER ADMIN</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-3 h-3" />
                    <span>KHUSUS SUPER ADMIN</span>
                  </>
                )}
              </span>
            </div>

            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Restore Backup JSON (Super Admin)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Unggah file cadangan <span className="font-mono">.json</span> untuk memulihkan data
                pekerja, presensi, izin, log audit, dan pengaturan perusahaan ke database dengan
                dialog konfirmasi aman.
              </p>
            </div>

            <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/50 text-[11px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <span>
                {isSuperAdmin
                  ? 'Proses restore akan menampilkan pratinjau jumlah baris terlebih dahulu sebelum diterapkan ke Neon Postgres.'
                  : 'Hanya akun dengan peran Super Admin yang diizinkan menjalankan pemulihan database.'}
              </span>
            </div>
          </div>

          <div>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleRestoreFileSelected(e)}
              className="hidden"
              disabled={!isSuperAdmin || activeAction === 'restore'}
            />
            <button
              type="button"
              disabled={!isSuperAdmin || activeAction === 'restore'}
              onClick={() => fileInputRef.current?.click()}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-3 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Upload className="w-4 h-4" />
              <span>
                {activeAction === 'restore'
                  ? 'Memulihkan Database...'
                  : 'Pilih File Backup JSON untuk Restore'}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible SQL Schema Panel (schema.sql) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-5">
          <button
            type="button"
            onClick={() => setIsSchemaOpen((prev) => !prev)}
            className="flex items-center gap-3 text-left cursor-pointer group flex-1 min-w-0"
            aria-expanded={isSchemaOpen}
          >
            <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center justify-center shrink-0">
              <Code2 className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm text-slate-900 dark:text-white group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition">
                  Skema Database Neon Postgres (schema.sql)
                </h3>
                {isSchemaOpen ? (
                  <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Salin dan jalankan sekali di Neon SQL Editor untuk membuat tabel{' '}
                <span className="font-mono">admins</span>,{' '}
                <span className="font-mono">employees</span>,{' '}
                <span className="font-mono">attendances</span>,{' '}
                <span className="font-mono">leave_requests</span>,{' '}
                <span className="font-mono">fraud_logs</span>, dan{' '}
                <span className="font-mono">app_settings</span>.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={handleCopySql}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white text-xs font-bold transition cursor-pointer shrink-0"
          >
            {copiedSql ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400 dark:text-white" />
                <span>SQL Tersalin!</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Salin SQL</span>
              </>
            )}
          </button>
        </div>

        {isSchemaOpen && (
          <div className="border-t border-slate-200 dark:border-slate-800 bg-slate-950 p-4">
            <pre className="text-[11px] leading-relaxed font-mono text-emerald-300 overflow-x-auto max-h-96 whitespace-pre">
              {schemaSql}
            </pre>
          </div>
        )}
      </div>

      {/* Restore Confirmation Dialog Modal */}
      {pendingRestore && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="restore-backup-modal-title"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3
                    id="restore-backup-modal-title"
                    className="text-base font-extrabold text-slate-900 dark:text-white"
                  >
                    Konfirmasi Restore Backup JSON
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Data dari file cadangan akan digabung &amp; menimpa baris dengan ID yang sama.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                aria-label="Tutup dialog restore"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-3">
              <div>
                <span className="font-bold text-slate-500 dark:text-slate-400">Nama File: </span>
                <span className="font-mono font-bold text-slate-900 dark:text-white">
                  {pendingRestore.filename}
                </span>
              </div>
              {pendingRestore.payload.exportedAt && (
                <div>
                  <span className="font-bold text-slate-500 dark:text-slate-400">
                    Waktu Backup:{' '}
                  </span>
                  <span className="text-slate-800 dark:text-slate-200">
                    {pendingRestore.payload.exportedAt}
                  </span>
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center">
                  <div className="text-[10px] font-mono text-slate-500">employees</div>
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">
                    {pendingRestore.counts.employees}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center">
                  <div className="text-[10px] font-mono text-slate-500">attendances</div>
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">
                    {pendingRestore.counts.attendances}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center">
                  <div className="text-[10px] font-mono text-slate-500">admins</div>
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">
                    {pendingRestore.counts.admins}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center">
                  <div className="text-[10px] font-mono text-slate-500">leave_requests</div>
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">
                    {pendingRestore.counts.leave_requests}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center">
                  <div className="text-[10px] font-mono text-slate-500">fraud_logs</div>
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">
                    {pendingRestore.counts.fraud_logs}
                  </div>
                </div>
                <div className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-center">
                  <div className="text-[10px] font-mono text-slate-500">app_settings</div>
                  <div className="font-extrabold text-sm text-slate-900 dark:text-white">
                    {pendingRestore.counts.app_settings}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={activeAction === 'restore'}
                onClick={() => setPendingRestore(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={activeAction === 'restore'}
                onClick={() => void handleConfirmRestore()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold shadow-md transition cursor-pointer disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {activeAction === 'restore' ? 'Memulihkan...' : 'Ya, Pulihkan Database Sekarang'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
