export interface Worker {
  id: string;
  code: string; // e.g. EMP-101
  name: string;
  role: string; // Jabatan e.g. Mandor, Welder, Electrician, Operator Alat Berat
  department: string; // e.g. Proyek Sipil, Fabrikasi Baja, Logistik & Gudang, HSE / K3
  bloodType: string; // A+, B+, O+, AB+
  personalPhone?: string; // Nomor HP / WhatsApp pribadi pekerja
  emergencyContact: string; // Nama & No. Telp darurat keluarga/kerabat
  helmetColor: 'Kuning' | 'Putih' | 'Biru' | 'Merah' | 'Hijau';
  avatarUrl: string;
  shiftStartTime: string; // e.g. "08:00"
  shiftEndTime: string; // e.g. "17:00"
  faceFeatureToken: string;
  active: boolean;
  hourlyRate?: number;
  supervisorGroup?: string; // e.g. Mandor, Kepala Tukang, Supervisor / Staff
  leaderName?: string; // Nama ketua / pimpinan langsung yang dipilih
}

export const DEFAULT_SUPERVISOR_GROUPS = [
  'Mandor',
  'Kepala Tukang',
  'Supervisor / Staff',
];

/**
 * Resolves standard K3 helmet color based on role:
 * - Mandor -> Kuning
 * - Staff, Project Manager, Manajer Keuangan, QA, QC, Admin, Supervisor -> Putih
 * - Safety / K3 -> Merah
 * - Operator / Mekanik / Teknisi / Elektrikal -> Biru
 * - Logistik / Lingkungan -> Hijau
 */
export function resolveDefaultHelmetColor(
  role?: string,
  supervisorGroup?: string
): Worker['helmetColor'] {
  const roleLower = (role || '').trim().toLowerCase();
  const groupLower = (supervisorGroup || '').trim().toLowerCase();

  // Mandor selalu helm Kuning
  if (roleLower.includes('mandor') || roleLower.includes('foreman')) {
    return 'Kuning';
  }

  // Staff, Project Manager, Manajer Keuangan, QA, QC, Admin, Supervisor -> Putih
  if (
    roleLower.includes('staff') ||
    roleLower.includes('staf') ||
    roleLower.includes('project manager') ||
    roleLower.includes('manajer proyek') ||
    roleLower.includes('manajer keuangan') ||
    roleLower.includes('manajer') ||
    roleLower.includes('manager') ||
    roleLower.includes('keuangan') ||
    roleLower.includes('finance') ||
    /\bqa\b/.test(roleLower) ||
    /\bqc\b/.test(roleLower) ||
    roleLower.includes('quality') ||
    roleLower.includes('admin') ||
    roleLower.includes('supervisor') ||
    roleLower.includes('engineer') ||
    roleLower.includes('drafter') ||
    roleLower.includes('surveyor')
  ) {
    return 'Putih';
  }

  if (roleLower.includes('safety') || /\bk3\b/.test(roleLower) || roleLower.includes('hse')) {
    return 'Merah';
  }

  if (
    roleLower.includes('operator') ||
    roleLower.includes('mekanik') ||
    roleLower.includes('elektrikal') ||
    roleLower.includes('teknisi') ||
    roleLower.includes('crane') ||
    roleLower.includes('excavator')
  ) {
    return 'Biru';
  }

  if (roleLower.includes('logistik') || roleLower.includes('gudang') || roleLower.includes('lingkungan')) {
    return 'Hijau';
  }

  if (groupLower.includes('supervisor') || groupLower.includes('staff')) {
    return 'Putih';
  }

  return 'Kuning';
}

/**
 * Resolves a worker's leader/supervisor group cleanly, falling back to role-based inference when unset.
 */
export function resolveWorkerSupervisorGroup(worker: Partial<Worker>): string {
  const explicit = (worker.supervisorGroup || '').trim();
  if (explicit) return explicit;

  const roleLower = (worker.role || '').toLowerCase();
  if (roleLower.includes('mandor') || roleLower.includes('foreman')) {
    return 'Mandor';
  }
  if (
    roleLower.includes('supervisor') ||
    roleLower.includes('staff') ||
    roleLower.includes('staf') ||
    roleLower.includes('project manager') ||
    roleLower.includes('manajer') ||
    roleLower.includes('manager') ||
    roleLower.includes('keuangan') ||
    roleLower.includes('finance') ||
    roleLower.includes('inspector') ||
    roleLower.includes('safety') ||
    roleLower.includes('k3') ||
    roleLower.includes('drafter') ||
    roleLower.includes('surveyor') ||
    roleLower.includes('quality') ||
    /\bqa\b/.test(roleLower) ||
    /\bqc\b/.test(roleLower) ||
    roleLower.includes('admin')
  ) {
    return 'Supervisor / Staff';
  }
  return 'Kepala Tukang';
}

/**
 * Resolves display label for a worker's leader in reports & lists.
 * Prefers the assigned leader's Name (leaderName) when chosen; falls back to supervisorGroup category.
 */
export function resolveWorkerLeaderDisplay(worker: Partial<Worker>): string {
  const leader = (worker.leaderName || '').trim();
  if (leader) return leader;
  return resolveWorkerSupervisorGroup(worker);
}

export interface LeaderNameOption {
  name: string;
  roleLabel: string;
  category: string;
  isWorker: boolean;
}

/**
 * Builds a deduplicated list of selectable Leader options displaying their Names (and role hints).
 */
export function extractLeaderOptions(
  workers: Worker[],
  customLeaderNames: string[] = []
): LeaderNameOption[] {
  const seen = new Set<string>();
  const options: LeaderNameOption[] = [];

  const addOption = (name: string, roleLabel: string, category: string, isWorker: boolean) => {
    const clean = name.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    options.push({ name: clean, roleLabel, category, isWorker });
  };

  // 1. Workers whose role/group is a leadership or staff role come first
  workers.forEach((w) => {
    if (w.active === false) return;
    const r = (w.role || '').toLowerCase();
    const g = (w.supervisorGroup || '').toLowerCase();
    const isLeaderCandidate =
      r.includes('mandor') ||
      r.includes('kepala') ||
      r.includes('supervisor') ||
      r.includes('project manager') ||
      r.includes('manajer') ||
      r.includes('manager') ||
      r.includes('admin') ||
      r.includes('staff') ||
      r.includes('qa') ||
      r.includes('qc') ||
      r.includes('k3') ||
      r.includes('safety') ||
      g.includes('mandor') ||
      g.includes('kepala') ||
      g.includes('supervisor');
    if (isLeaderCandidate) {
      addOption(w.name, w.role, resolveWorkerSupervisorGroup(w), true);
    }
  });

  // 2. Custom saved leader names
  customLeaderNames.forEach((name) => {
    addOption(name, 'Ketua / Pimpinan Proyek', 'Mandor / Pimpinan', false);
  });

  // 3. Any leaderName already assigned on existing workers
  workers.forEach((w) => {
    if (w.leaderName && w.leaderName.trim()) {
      addOption(w.leaderName, 'Ketua Terdaftar', resolveWorkerSupervisorGroup(w), false);
    }
  });

  // 4. Remaining active workers (so user can pick any registered worker's name if desired)
  workers.forEach((w) => {
    if (w.active === false) return;
    addOption(w.name, w.role, resolveWorkerSupervisorGroup(w), true);
  });

  return options;
}

/**
 * Default neutral user silhouette SVG (No Profile Photo) as an inline Data URI
 */
export const DEFAULT_SILHOUETTE_AVATAR =
  "data:image/svg+xml;utf8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 128 128'%3E%3Crect width='128' height='128' fill='%23e2e8f0'/%3E%3Ccircle cx='64' cy='46' r='24' fill='%2364748b'/%3E%3Cpath d='M22 120c0-23.2 18.8-40 42-40s42 16.8 42 40v8H22v-8z' fill='%2364748b'/%3E%3C/svg%3E";

/**
 * Returns worker avatar URL or fallback silhouette when empty
 */
export function getWorkerAvatar(avatarUrl?: string | null): string {
  if (!avatarUrl || !avatarUrl.trim()) {
    return DEFAULT_SILHOUETTE_AVATAR;
  }
  return avatarUrl.trim();
}

/**
 * Returns true only when worker has an actual uploaded/linked photo (not empty and not default silhouette).
 */
export function hasWorkerPhoto(avatarUrl?: string | null): boolean {
  const trimmed = (avatarUrl || '').trim();
  if (!trimmed) return false;
  if (trimmed === DEFAULT_SILHOUETTE_AVATAR || trimmed.startsWith('data:image/svg+xml')) {
    return false;
  }
  return true;
}

export interface CompanyProfile {
  name: string;
  subTitle: string;
  address: string;
  hotline: string;
  logoUrl?: string;
  geofence: {
    lat: number;
    lng: number;
    radiusMeters: number;
    locationName: string;
    strictEnforcement?: boolean;
  };
}

/**
 * Validates worker payload before saving
 */
export function validateWorker(worker: Partial<Worker>): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  if (!worker.name || !worker.name.trim()) errors.push('Nama pekerja wajib diisi');
  if (!worker.code || !worker.code.trim()) errors.push('Kode ID pekerja wajib diisi');
  if (!worker.role || !worker.role.trim()) errors.push('Pekerjaan / Jabatan wajib dipilih');
  if (!worker.department || !worker.department.trim()) errors.push('Departemen / Divisi wajib dipilih');
  return { valid: errors.length === 0, errors };
}

/**
 * Pure function to add or update a worker in an immutable list
 */
export function upsertWorker(workers: Worker[], worker: Worker): Worker[] {
  const index = workers.findIndex(w => w.id === worker.id);
  if (index >= 0) {
    const updated = [...workers];
    updated[index] = { ...worker };
    return updated;
  }
  return [worker, ...workers];
}

/**
 * Adds a new unique job/role to the roles list
 */
export function addUniqueJobRole(existingRoles: string[], newRole: string): string[] {
  const trimmed = newRole.trim();
  if (!trimmed) return existingRoles;
  const exists = existingRoles.some(r => r.toLowerCase() === trimmed.toLowerCase());
  if (exists) return existingRoles;
  return [...existingRoles, trimmed];
}

export type AttendanceStatus = 'Hadir' | 'Terlambat' | 'Izin' | 'Sakit' | 'Cuti' | 'Alfa' | 'Lembur';

export interface AttendanceRecord {
  id: string;
  workerId: string;
  workerCode: string;
  workerName: string;
  department: string;
  role: string;
  date: string; // YYYY-MM-DD
  checkInTime: string; // HH:mm:ss
  checkOutTime?: string; // HH:mm:ss
  status: AttendanceStatus;
  lateMinutes: number;
  overtimeMinutes: number;
  overtimeHours?: number; // Calculated decimal overtime hours (e.g. 2.5)
  productiveHours: number;
  verificationMethod: 'QR+Biometrik' | 'QR+Manual' | 'Manual_Admin';
  biometricMatchScore: number; // 0 to 100
  faceSnapshot?: string;
  latitude?: number;
  longitude?: number;
  isOfflineSync: boolean;
  syncedAt?: string;
  notes?: string;
  recordedBy?: string; // Nama admin/petugas yang melakukan scan QR/barcode atau input presensi
  anomalyFlags: string[];
  /** Structured absence/leave metadata for Izin, Sakit, Cuti, and Alfa */
  absenceCategory?: string;
  absenceReason?: string;
  leaveStartDate?: string; // YYYY-MM-DD
  leaveEndDate?: string; // YYYY-MM-DD
  leaveDurationDays?: number;
  hasDoctorNote?: boolean;
  leaveGroupId?: string;
  attachmentDataUrl?: string; // Foto atau PDF bukti surat sakit (Data URL)
  attachmentFileName?: string;
  attachmentMimeType?: string;
}

/**
 * Formats a given number of minutes into Indonesian human-readable "X jam Y menit" or "Y menit".
 */
export function formatDurationHoursMinutes(minutes: number): string {
  if (!minutes || minutes <= 0) return '0 menit';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs > 0 && mins > 0) {
    return `${hrs} jam ${mins} menit`;
  }
  if (hrs > 0) {
    return `${hrs} jam`;
  }
  return `${mins} menit`;
}

/**
 * Formats time string based on 24-Hour (HH:mm) or 12-Hour (hh:mm AM/PM) format.
 */
export function formatTimeDisplay(timeStr?: string, is24Hour: boolean = true): string {
  if (!timeStr) return '-';
  const clean = timeStr.trim();
  const parts = clean.split(':');
  if (parts.length < 2) return clean;
  let hours = parseInt(parts[0], 10);
  const minutes = parts[1].padStart(2, '0');
  const seconds = parts[2] ? parts[2].substring(0, 2) : '';

  if (isNaN(hours)) return clean;

  if (is24Hour) {
    const hh = String(hours).padStart(2, '0');
    return seconds ? `${hh}:${minutes}:${seconds}` : `${hh}:${minutes}`;
  }

  const ampm = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12;
  hours = hours ? hours : 12; // hour 0 is 12 AM
  const hh12 = String(hours).padStart(2, '0');
  return seconds ? `${hh12}:${minutes}:${seconds} ${ampm}` : `${hh12}:${minutes} ${ampm}`;
}

export type AnomalyType = 
  | 'DUPLICATE_SCAN' 
  | 'LOW_BIOMETRIC_SCORE' 
  | 'GEOFENCE_VIOLATION' 
  | 'UNUSUAL_TIME' 
  | 'SUSPECTED_PROXY';

export interface AnomalyLog {
  id: string;
  timestamp: string;
  workerId: string;
  workerName: string;
  workerCode: string;
  type: AnomalyType;
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  description: string;
  resolved: boolean;
  resolvedBy?: string;
  resolvedAt?: string;
}

export type AppUserRole = 'SUPER_ADMIN' | 'HR_MANAGER' | 'SITE_OPERATOR';

export interface RolePermission {
  canScan: boolean;
  canEditAttendance: boolean;
  canExportData: boolean;
  canManageWorkers: boolean;
  canManageRoles: boolean;
  canResolveAnomalies: boolean;
  canConfigureGoogleSheets: boolean;
}

export const ROLE_PERMISSIONS: Record<AppUserRole, RolePermission> = {
  SUPER_ADMIN: {
    canScan: true,
    canEditAttendance: true,
    canExportData: true,
    canManageWorkers: true,
    canManageRoles: true,
    canResolveAnomalies: true,
    canConfigureGoogleSheets: true,
  },
  HR_MANAGER: {
    canScan: true,
    canEditAttendance: true,
    canExportData: true,
    canManageWorkers: true,
    canManageRoles: false,
    canResolveAnomalies: true,
    canConfigureGoogleSheets: true,
  },
  SITE_OPERATOR: {
    canScan: true,
    canEditAttendance: false,
    canExportData: false,
    canManageWorkers: false,
    canManageRoles: false,
    canResolveAnomalies: false,
    canConfigureGoogleSheets: false,
  },
};

/**
 * Parses "HH:mm", "HH:mm:ss", "hh:mm AM/PM" to total minutes from midnight.
 */
export function timeStringToMinutes(timeStr: string): number {
  if (!timeStr) return 0;
  const clean = timeStr.trim();
  const isPM = /pm/i.test(clean);
  const isAM = /am/i.test(clean);
  const timeOnly = clean.replace(/[^\d:]/g, '');
  const parts = timeOnly.split(':').map(Number);
  let hours = parts[0] || 0;
  const minutes = parts[1] || 0;

  if (isPM && hours < 12) {
    hours += 12;
  } else if (isAM && hours === 12) {
    hours = 0;
  }
  return hours * 60 + minutes;
}

/**
 * Calculates how many minutes an employee was late based on shift start and grace period.
 */
export function calculateLateMinutes(
  checkInTimeStr: string,
  shiftStartTimeStr: string = '08:00',
  graceMinutes: number = 10
): number {
  const checkInMin = timeStringToMinutes(checkInTimeStr);
  const shiftStartMin = timeStringToMinutes(shiftStartTimeStr);
  const threshold = shiftStartMin + graceMinutes;

  if (checkInMin > threshold) {
    return checkInMin - shiftStartMin;
  }
  return 0;
}

/**
 * Calculates productive working hours and overtime minutes.
 * Standard workday is 8 hours (with 1 hour break).
 * Supports both 24-hour and 12-hour/evening overtime formats.
 */
export function calculateProductiveHours(
  checkInTime: string,
  checkOutTime?: string,
  shiftEndTime: string = '17:00'
): { productiveHours: number; overtimeMinutes: number; overtimeHours: number } {
  if (!checkOutTime) {
    return { productiveHours: 0, overtimeMinutes: 0, overtimeHours: 0 };
  }

  const checkInMin = timeStringToMinutes(checkInTime);
  let checkOutMin = timeStringToMinutes(checkOutTime);
  const shiftEndMin = timeStringToMinutes(shiftEndTime);

  // If check-in is morning (e.g. 07:00 = 420 mins) and checkout is given as "10:00" without PM,
  // in Indonesian context ("check in jam 7 pagi lalu check out jam 10 berarti lembur") this represents 10 malam / 22:00
  if (checkInMin <= 480 && checkOutMin === 600) {
    checkOutMin = 22 * 60; // 1320 mins (22:00)
  }

  // If check-out is past midnight (e.g. check-in 07:00, check-out 01:00 = 60 vs 420)
  if (checkOutMin < checkInMin) {
    // Overnight shift: add 24 hours (1440 mins)
    checkOutMin += 1440;
  }

  const totalDurationMin = checkOutMin - checkInMin;
  if (totalDurationMin <= 0) {
    return { productiveHours: 0, overtimeMinutes: 0, overtimeHours: 0 };
  }

  // Deduct 60 mins break if shift spans over 5 hours (300 mins)
  const breakDeduction = totalDurationMin >= 300 ? 60 : 0;
  const netWorkingMinutes = Math.max(0, totalDurationMin - breakDeduction);
  const productiveHours = Number((netWorkingMinutes / 60).toFixed(1));

  let overtimeMinutes = 0;
  if (checkOutMin > shiftEndMin) {
    overtimeMinutes = checkOutMin - shiftEndMin;
  }

  const overtimeHours = Number((overtimeMinutes / 60).toFixed(2));

  return { productiveHours, overtimeMinutes, overtimeHours };
}

/**
 * Computes discipline metrics and rate from a list of records.
 */
export function calculateDisciplineMetrics(records: AttendanceRecord[], expectedWorkersCount: number = 0) {
  const totalRecords = records.length;
  const totalPresent = records.filter(r => r.status === 'Hadir' || r.status === 'Terlambat' || r.status === 'Lembur').length;
  const totalLate = records.filter(r => r.status === 'Terlambat').length;
  const totalOnTime = records.filter(r => r.status === 'Hadir' || r.status === 'Lembur').length;
  const totalPermission = records.filter(r => r.status === 'Izin' || r.status === 'Sakit' || r.status === 'Cuti').length;
  const totalAbsent = Math.max(0, (expectedWorkersCount || totalRecords) - (totalPresent + totalPermission));

  // Punctuality rate must reflect unscanned/absent workers against expected headcount
  // so 0 scans = 0% and partial attendance never falsely displays 100%.
  const punctualityDenominator =
    expectedWorkersCount > 0 ? Math.max(expectedWorkersCount, totalPresent) : totalPresent;
  const punctualityRate =
    totalPresent > 0 && punctualityDenominator > 0
      ? Math.min(100, Math.round((totalOnTime / punctualityDenominator) * 100))
      : 0;

  // Discipline score = (On-time * 100 + Late * 65 + Permission * 50) / Max possible score
  const totalCount = expectedWorkersCount > 0 ? Math.max(expectedWorkersCount, totalRecords) : totalRecords || 1;
  const scoreNumerator = (totalOnTime * 100) + (totalLate * 65) + (totalPermission * 50);
  const disciplineScore =
    totalRecords === 0 ? 0 : Math.min(100, Math.round(scoreNumerator / totalCount));

  const totalProductiveHours = Number(
    records.reduce((sum, r) => sum + (r.productiveHours || 0), 0).toFixed(1)
  );
  const avgProductiveHours = totalPresent > 0 ? Number((totalProductiveHours / totalPresent).toFixed(1)) : 0;
  const totalOvertimeHours = Number((records.reduce((sum, r) => sum + (r.overtimeMinutes || 0), 0) / 60).toFixed(1));

  return {
    totalExpected: expectedWorkersCount || totalRecords,
    totalPresent,
    totalOnTime,
    totalLate,
    totalPermission,
    totalAbsent,
    punctualityRate,
    disciplineScore,
    totalProductiveHours,
    avgProductiveHours,
    totalOvertimeHours
  };
}

/**
 * Geolocation distance calculation using Haversine formula (in meters).
 */
export function getDistanceInMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  const R = 6371e3; // Earth radius in meters
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * Checks for attendance anomalies (duplicate scan within cooldown, low biometric match, geofence mismatch, off-hours scan).
 */
export function detectAttendanceAnomaly(params: {
  worker: Worker;
  lastRecordToday?: AttendanceRecord;
  currentTimeStr: string;
  biometricScore: number;
  coords?: { lat: number; lng: number };
  siteGeofence: { lat: number; lng: number; radiusMeters: number };
}): AnomalyLog | null {
  const { worker, lastRecordToday, currentTimeStr, biometricScore, coords, siteGeofence } = params;

  // 1. Biometric verification score check
  if (biometricScore < 75) {
    return {
      id: `ANOM-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      timestamp: new Date().toISOString(),
      workerId: worker.id,
      workerName: worker.name,
      workerCode: worker.code,
      type: 'LOW_BIOMETRIC_SCORE',
      severity: biometricScore < 60 ? 'CRITICAL' : 'WARNING',
      description: `Skor kemiripan biometrik wajah hanya ${biometricScore}% (Standar min. 75%). Dugaan joki absen atau foto palsu.`,
      resolved: false,
    };
  }

  // 2. Duplicate punch check within 3 minutes
  if (lastRecordToday) {
    const currentMin = timeStringToMinutes(currentTimeStr);
    const lastCheckInMin = timeStringToMinutes(lastRecordToday.checkInTime);
    const diff = Math.abs(currentMin - lastCheckInMin);

    if (diff < 3 && !lastRecordToday.checkOutTime) {
      return {
        id: `ANOM-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        timestamp: new Date().toISOString(),
        workerId: worker.id,
        workerName: worker.name,
        workerCode: worker.code,
        type: 'DUPLICATE_SCAN',
        severity: 'WARNING',
        description: `Pemindaian ganda terdeteksi dalam kurun waktu ${diff} menit dari presensi pertama (${lastRecordToday.checkInTime}).`,
        resolved: false,
      };
    }
  }

  // 3. Geofence radius violation check (if coordinates provided)
  if (coords && coords.lat && coords.lng) {
    const distance = getDistanceInMeters(coords.lat, coords.lng, siteGeofence.lat, siteGeofence.lng);
    if (distance > siteGeofence.radiusMeters) {
      return {
        id: `ANOM-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        timestamp: new Date().toISOString(),
        workerId: worker.id,
        workerName: worker.name,
        workerCode: worker.code,
        type: 'GEOFENCE_VIOLATION',
        severity: 'CRITICAL',
        description: `Posisi berada di luar radius proyek/kios (${distance}m dari pusat lokasi, batas maks ${siteGeofence.radiusMeters}m).`,
        resolved: false,
      };
    }
  }

  // 4. Unusual off-hours check (e.g. check-in before 05:00 or after 22:00)
  const currentMin = timeStringToMinutes(currentTimeStr);
  if (currentMin < 300 || currentMin > 1320) {
    return {
      id: `ANOM-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      timestamp: new Date().toISOString(),
      workerId: worker.id,
      workerName: worker.name,
      workerCode: worker.code,
      type: 'UNUSUAL_TIME',
      severity: 'WARNING',
      description: `Waktu pemindaian di luar jam kerja normal (${currentTimeStr}). Perlu verifikasi supervisor lapangan.`,
      resolved: false,
    };
  }

  return null;
}

/**
 * Formats minutes into Indonesian duration string e.g. "1 jam 25 menit" or "35 menit"
 */
export function formatMinutesIndonesian(minutes: number): string {
  if (minutes <= 0) return '0 menit';
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours > 0 && remainingMinutes > 0) {
    return `${hours} jam ${remainingMinutes} menit`;
  }
  if (hours > 0) {
    return `${hours} jam`;
  }
  return `${remainingMinutes} menit`;
}

/**
 * Generates CSV string for exporting attendance records.
 */
export function exportToCsv(records: AttendanceRecord[]): string {
  const headers = [
    'ID Presensi',
    'Tanggal',
    'Kode Pekerja',
    'Nama Pekerja',
    'Divisi/Departemen',
    'Jabatan',
    'Jam Masuk',
    'Jam Keluar',
    'Status',
    'Keterlambatan (menit)',
    'Jam Produktif',
    'Lembur (menit)',
    'Metode Validasi',
    'Skor Biometrik (%)',
    'Admin / Petugas',
    'Anomali',
    'Status Sinkronisasi',
  ];

  const rows = records.map(r => [
    `"${r.id}"`,
    `"${r.date}"`,
    `"${r.workerCode}"`,
    `"${r.workerName.replace(/"/g, '""')}"`,
    `"${r.department}"`,
    `"${r.role}"`,
    `"${r.checkInTime}"`,
    `"${r.checkOutTime || '-'}"`,
    `"${r.status}"`,
    r.lateMinutes,
    r.productiveHours,
    r.overtimeMinutes,
    `"${r.verificationMethod}"`,
    `${r.biometricMatchScore}%`,
    `"${(r.recordedBy || '-').replace(/"/g, '""')}"`,
    `"${(r.anomalyFlags || []).join('; ') || 'Normal'}"`,
    `"${r.isOfflineSync ? 'Disinkronkan dari Offline' : 'Online Langsung'}"`,
  ]);

  return [headers.join(','), ...rows.map(row => row.join(','))].join('\r\n');
}

/**
 * Formats data row for Google Sheets integration
 */
export function formatRecordForGoogleSheets(record: AttendanceRecord): Record<string, any> {
  return {
    timestamp: new Date().toISOString(),
    recordId: record.id,
    date: record.date,
    workerCode: record.workerCode,
    workerName: record.workerName,
    department: record.department,
    role: record.role,
    checkInTime: record.checkInTime,
    checkOutTime: record.checkOutTime || '-',
    status: record.status,
    lateMinutes: record.lateMinutes,
    productiveHours: record.productiveHours,
    overtimeMinutes: record.overtimeMinutes,
    biometricScore: `${record.biometricMatchScore}%`,
    recordedBy: record.recordedBy || '-',
    anomaly: record.anomalyFlags.length > 0 ? record.anomalyFlags.join(', ') : 'Normal',
  };
}

export interface DailyFieldRecapRow {
  worker: Worker;
  record?: AttendanceRecord;
  statusLabel: AttendanceStatus | 'Alfa / Belum Scan';
  checkInTime?: string;
  checkOutTime?: string;
  lateMinutes: number;
  overtimeMinutes: number;
  overtimeHours: number;
  verificationLabel: string;
  recordedBy?: string;
}

export interface DailyFieldRecapSummary {
  dateStr: string;
  totalWorkers: number;
  hadirCount: number;
  terlambatCount: number;
  lemburCount: number;
  izinSakitCutiCount: number;
  alfaCount: number;
  rows: DailyFieldRecapRow[];
}

/**
 * Merges full worker roster with daily attendance records for a specific YYYY-MM-DD date,
 * sorted by worker code for physical field attendance recap printing.
 */
export function buildDailyFieldRecap(
  records: AttendanceRecord[],
  workers: Worker[],
  dateStr: string
): DailyFieldRecapSummary {
  const dailyRecords = records.filter((r) => r.date === dateStr);
  const recordByWorkerId = new Map<string, AttendanceRecord>();
  const recordByWorkerCode = new Map<string, AttendanceRecord>();

  dailyRecords.forEach((r) => {
    if (r.workerId && !recordByWorkerId.has(r.workerId)) {
      recordByWorkerId.set(r.workerId, r);
    }
    if (r.workerCode && !recordByWorkerCode.has(r.workerCode)) {
      recordByWorkerCode.set(r.workerCode, r);
    }
  });

  const sortedWorkers = [...workers].sort((a, b) => a.code.localeCompare(b.code));

  let hadirCount = 0;
  let terlambatCount = 0;
  let lemburCount = 0;
  let izinSakitCutiCount = 0;
  let alfaCount = 0;

  const rows: DailyFieldRecapRow[] = sortedWorkers.map((worker) => {
    const rec = recordByWorkerId.get(worker.id) || recordByWorkerCode.get(worker.code);
    if (!rec) {
      alfaCount += 1;
      return {
        worker,
        statusLabel: 'Alfa / Belum Scan',
        lateMinutes: 0,
        overtimeMinutes: 0,
        overtimeHours: 0,
        verificationLabel: '-',
      };
    }

    const overtimeMinutes = rec.overtimeMinutes || Math.round((rec.overtimeHours || 0) * 60);
    const overtimeHours =
      rec.overtimeHours !== undefined ? rec.overtimeHours : Number((overtimeMinutes / 60).toFixed(1));

    if (rec.status === 'Hadir') {
      hadirCount += 1;
    } else if (rec.status === 'Terlambat') {
      hadirCount += 1;
      terlambatCount += 1;
    } else if (rec.status === 'Lembur') {
      hadirCount += 1;
      lemburCount += 1;
    } else if (rec.status === 'Izin' || rec.status === 'Sakit' || rec.status === 'Cuti') {
      izinSakitCutiCount += 1;
    } else {
      alfaCount += 1;
    }

    if (rec.status !== 'Lembur' && overtimeMinutes > 0) {
      lemburCount += 1;
    }

    const verificationLabel =
      rec.verificationMethod === 'QR+Biometrik'
        ? 'QR+Bio'
        : rec.verificationMethod === 'QR+Manual'
        ? 'QR+Man'
        : 'Manual';

    return {
      worker,
      record: rec,
      statusLabel: rec.status,
      checkInTime: isAbsenceOrLeaveStatus(rec.status) ? undefined : rec.checkInTime,
      checkOutTime: isAbsenceOrLeaveStatus(rec.status) ? undefined : rec.checkOutTime,
      lateMinutes: rec.lateMinutes || 0,
      overtimeMinutes,
      overtimeHours,
      verificationLabel,
      recordedBy: rec.recordedBy,
    };
  });

  return {
    dateStr,
    totalWorkers: sortedWorkers.length,
    hadirCount,
    terlambatCount,
    lemburCount,
    izinSakitCutiCount,
    alfaCount,
    rows,
  };
}

export interface AdminAccount {
  id: string;
  email: string;
  name: string;
  role: AppUserRole;
  active: boolean;
  addedAt: string;
  addedBy?: string;
  inviteSentAt?: string;
  customPermissions?: Partial<RolePermission>;
}

export function normalizeAdminEmail(email?: string | null): string {
  return (email || '').trim().toLowerCase();
}

/**
 * Recursively strips any `undefined` object properties or array items so
 * Firebase Firestore `setDoc` never rejects payloads with
 * "Unsupported field value: undefined".
 */
export function sanitizeForFirestore<T>(value: T): T {
  if (value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (typeof value === 'object' && Object.prototype.toString.call(value) === '[object Object]') {
    const cleaned: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        cleaned[k] = sanitizeForFirestore(v);
      }
    }
    return cleaned as T;
  }
  return value;
}

function escapeHtmlBasic(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface AdminInviteEmailPayload {
  toEmail: string;
  subject: string;
  htmlBody: string;
  plainText: string;
  mailtoUrl: string;
}

export function buildAdminInviteEmail(params: {
  adminAccount: AdminAccount;
  companyName: string;
  appUrl: string;
  roleLabel: string;
  invitedByName?: string;
  invitedByEmail?: string;
}): AdminInviteEmailPayload {
  const toEmail = normalizeAdminEmail(params.adminAccount.email);
  const recipientName = params.adminAccount.name?.trim() || toEmail.split('@')[0] || 'Admin';
  const company = params.companyName?.trim() || 'Sistem Presensi Proyek';
  const appUrl = (params.appUrl || '').trim();
  const inviterDisplay = params.invitedByName?.trim() || params.invitedByEmail?.trim() || 'Super Admin';

  const subject = `Undangan Akses Admin (${params.roleLabel}) - ${company}`;

  const plainText = [
    `Halo ${recipientName},`,
    '',
    `Anda telah ditambahkan sebagai ${params.roleLabel} pada sistem absensi ${company} oleh ${inviterDisplay}.`,
    '',
    'Cara Masuk Sebagai Admin:',
    `1. Buka tautan aplikasi: ${appUrl}`,
    '2. Klik tombol "Login Admin (Google)" di pojok kanan atas.',
    `3. Masuk menggunakan Akun Google: ${toEmail}`,
    '',
    'Jika tautan belum bisa dibuka karena akses terbatas, hubungi Super Admin untuk memastikan email Anda juga sudah ditambahkan pada menu Share aplikasi.',
    '',
    `Terima kasih,`,
    `Tim Admin ${company}`,
  ].join('\n');

  const safeRecipient = escapeHtmlBasic(recipientName);
  const safeCompany = escapeHtmlBasic(company);
  const safeRole = escapeHtmlBasic(params.roleLabel);
  const safeInviter = escapeHtmlBasic(inviterDisplay);
  const safeEmail = escapeHtmlBasic(toEmail);
  const safeUrl = escapeHtmlBasic(appUrl);

  const htmlBody = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; color: #0f172a; line-height: 1.6;">
      <div style="background: #1e1b4b; color: #ffffff; padding: 20px 24px; border-radius: 12px 12px 0 0;">
        <div style="font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: #a5b4fc; font-weight: 700;">Undangan Administrator</div>
        <h2 style="margin: 6px 0 0 0; font-size: 20px; font-weight: 800;">${safeCompany}</h2>
      </div>
      <div style="border: 1px solid #e2e8f0; border-top: none; padding: 24px; border-radius: 0 0 12px 12px; background: #ffffff;">
        <p style="margin-top: 0;">Halo <strong>${safeRecipient}</strong>,</p>
        <p>Anda telah didaftarkan sebagai <strong>${safeRole}</strong> pada sistem presensi <strong>${safeCompany}</strong> oleh <strong>${safeInviter}</strong>.</p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 16px; margin: 16px 0;">
          <div style="font-size: 12px; color: #475569; margin-bottom: 4px;">Akun Google Terdaftar:</div>
          <div style="font-family: monospace; font-size: 14px; font-weight: 700; color: #312e81;">${safeEmail}</div>
          <div style="font-size: 12px; color: #475569; margin-top: 8px;">Peran Akses: <strong>${safeRole}</strong></div>
        </div>
        <p style="margin-bottom: 8px;"><strong>Langkah Masuk ke Dashboard Admin:</strong></p>
        <ol style="padding-left: 18px; margin-top: 0; color: #334155;">
          <li>Buka aplikasi melalui tombol di bawah ini.</li>
          <li>Klik <strong>Login Admin (Google)</strong> di pojok kanan atas.</li>
          <li>Pilih Akun Google <strong>${safeEmail}</strong>.</li>
        </ol>
        ${
          safeUrl
            ? `<div style="margin: 22px 0; text-align: center;">
          <a href="${safeUrl}" style="display: inline-block; background: #4f46e5; color: #ffffff; text-decoration: none; font-weight: 700; padding: 12px 24px; border-radius: 10px; font-size: 14px;">Buka Aplikasi &amp; Login Admin</a>
        </div>
        <p style="font-size: 12px; color: #64748b; word-break: break-all;">Atau salin tautan berikut: <a href="${safeUrl}" style="color: #4f46e5;">${safeUrl}</a></p>`
            : ''
        }
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 20px 0;" />
        <p style="font-size: 11px; color: #64748b; margin-bottom: 0;">Email ini dikirim melalui sistem manajemen presensi ${safeCompany}.</p>
      </div>
    </div>
  `.trim();

  const mailtoUrl = `mailto:${encodeURIComponent(toEmail)}?subject=${encodeURIComponent(
    subject
  )}&body=${encodeURIComponent(plainText)}`;

  return {
    toEmail,
    subject,
    htmlBody,
    plainText,
    mailtoUrl,
  };
}

export const OWNER_SUPER_ADMIN_EMAILS: readonly string[] = ['tjilam02@gmail.com'];

export function isOwnerSuperAdminEmail(email?: string | null): boolean {
  const normalized = normalizeAdminEmail(email);
  if (!normalized) return false;
  return OWNER_SUPER_ADMIN_EMAILS.includes(normalized);
}

export const FULL_SUPER_ADMIN_PERMISSIONS: RolePermission = {
  canScan: true,
  canEditAttendance: true,
  canExportData: true,
  canManageWorkers: true,
  canManageRoles: true,
  canResolveAnomalies: true,
  canConfigureGoogleSheets: true,
};

/**
 * Ensures the primary app owner email is always present as an active SUPER_ADMIN
 * in the admin registry without creating duplicate entries.
 */
export function ensureOwnerAdminAccount(
  adminAccounts: AdminAccount[],
  ownerEmail: string = OWNER_SUPER_ADMIN_EMAILS[0],
  ownerName?: string | null
): { accounts: AdminAccount[]; ownerAccount: AdminAccount; changed: boolean } {
  const normalizedOwner = normalizeAdminEmail(ownerEmail);
  const existingIdx = adminAccounts.findIndex(
    (a) => normalizeAdminEmail(a.email) === normalizedOwner
  );

  if (existingIdx >= 0) {
    const existing = adminAccounts[existingIdx];
    const needsRepair =
      existing.role !== 'SUPER_ADMIN' ||
      !existing.active ||
      Boolean(existing.customPermissions && Object.values(existing.customPermissions).some((v) => !v));

    if (!needsRepair) {
      return { accounts: adminAccounts, ownerAccount: existing, changed: false };
    }

    const repaired: AdminAccount = {
      ...existing,
      email: normalizedOwner,
      name: existing.name?.trim() || ownerName?.trim() || 'Super Admin (Pemilik)',
      role: 'SUPER_ADMIN',
      active: true,
    };
    delete repaired.customPermissions;

    const next = [...adminAccounts];
    next[existingIdx] = repaired;
    return { accounts: next, ownerAccount: repaired, changed: true };
  }

  const created: AdminAccount = {
    id: 'adm-owner-primary',
    email: normalizedOwner,
    name: ownerName?.trim() || 'Super Admin (Pemilik)',
    role: 'SUPER_ADMIN',
    active: true,
    addedAt: new Date().toISOString(),
    addedBy: 'Sistem (Pemilik Utama)',
  };

  return {
    accounts: [created, ...adminAccounts],
    ownerAccount: created,
    changed: true,
  };
}

export interface ResolvedAdminAccess {
  isAuthorized: boolean;
  isBootstrap: boolean;
  reason?: 'NOT_SIGNED_IN' | 'UNREGISTERED' | 'INACTIVE';
  role: AppUserRole;
  permissions: RolePermission;
  matchedAccount: AdminAccount | null;
}

const NO_PERMISSIONS: RolePermission = {
  canScan: true,
  canEditAttendance: false,
  canExportData: false,
  canManageWorkers: false,
  canManageRoles: false,
  canResolveAnomalies: false,
  canConfigureGoogleSheets: false,
};

/**
 * Resolves effective role & granular permissions for a signed-in Google email.
 * The primary app owner (OWNER_SUPER_ADMIN_EMAILS) is permanently guaranteed full
 * SUPER_ADMIN access and can never be locked out by stale/missing cloud records.
 * If adminAccounts is empty, the first signed-in Google user bootstraps as SUPER_ADMIN.
 */
export function resolveAdminAccess(
  email: string | null | undefined,
  adminAccounts: AdminAccount[],
  rolePermissions: Record<AppUserRole, RolePermission>
): ResolvedAdminAccess {
  const normalized = normalizeAdminEmail(email);
  if (!normalized) {
    return {
      isAuthorized: false,
      isBootstrap: false,
      reason: 'NOT_SIGNED_IN',
      role: 'SITE_OPERATOR',
      permissions: NO_PERMISSIONS,
      matchedAccount: null,
    };
  }

  // Primary app creator / owner is ALWAYS an authorized SUPER_ADMIN with full permissions
  if (isOwnerSuperAdminEmail(normalized)) {
    const matchedOwner =
      adminAccounts.find((a) => normalizeAdminEmail(a.email) === normalized) || null;
    return {
      isAuthorized: true,
      isBootstrap: false,
      role: 'SUPER_ADMIN',
      permissions: { ...FULL_SUPER_ADMIN_PERMISSIONS },
      matchedAccount: matchedOwner
        ? { ...matchedOwner, role: 'SUPER_ADMIN', active: true }
        : {
            id: 'adm-owner-primary',
            email: normalized,
            name: 'Super Admin (Pemilik)',
            role: 'SUPER_ADMIN',
            active: true,
            addedAt: new Date().toISOString(),
            addedBy: 'Sistem (Pemilik Utama)',
          },
    };
  }

  if (adminAccounts.length === 0) {
    return {
      isAuthorized: true,
      isBootstrap: true,
      role: 'SUPER_ADMIN',
      permissions: { ...rolePermissions.SUPER_ADMIN, canManageRoles: true },
      matchedAccount: null,
    };
  }

  const matched = adminAccounts.find((a) => normalizeAdminEmail(a.email) === normalized) || null;
  if (!matched) {
    return {
      isAuthorized: false,
      isBootstrap: false,
      reason: 'UNREGISTERED',
      role: 'SITE_OPERATOR',
      permissions: NO_PERMISSIONS,
      matchedAccount: null,
    };
  }

  if (!matched.active) {
    return {
      isAuthorized: false,
      isBootstrap: false,
      reason: 'INACTIVE',
      role: matched.role,
      permissions: NO_PERMISSIONS,
      matchedAccount: matched,
    };
  }

  const basePerms = rolePermissions[matched.role] || rolePermissions.SITE_OPERATOR;
  const effectivePerms: RolePermission = {
    ...basePerms,
    ...(matched.customPermissions || {}),
    ...(matched.role === 'SUPER_ADMIN' ? { canManageRoles: true } : {}),
  };

  return {
    isAuthorized: true,
    isBootstrap: false,
    role: matched.role,
    permissions: effectivePerms,
    matchedAccount: matched,
  };
}

/**
 * Ensures the primary owner and at least one active SUPER_ADMIN remain
 * before deleting, deactivating, or demoting.
 */
export function canModifyAdminAccount(
  adminAccounts: AdminAccount[],
  targetId: string,
  action: 'delete' | 'deactivate' | 'demote'
): { allowed: boolean; reason?: string } {
  const target = adminAccounts.find((a) => a.id === targetId);
  if (!target) {
    return { allowed: false, reason: 'Akun admin tidak ditemukan.' };
  }

  if (isOwnerSuperAdminEmail(target.email)) {
    const verb =
      action === 'delete' ? 'menghapus' : action === 'deactivate' ? 'menonaktifkan' : 'menurunkan peran';
    return {
      allowed: false,
      reason: `Tidak dapat ${verb} akun Pemilik / Super Admin Utama (${target.email}).`,
    };
  }

  if (target.role !== 'SUPER_ADMIN' || !target.active) {
    return { allowed: true };
  }

  const otherActiveSuperAdmins = adminAccounts.filter(
    (a) => a.id !== targetId && a.role === 'SUPER_ADMIN' && a.active
  );

  if (otherActiveSuperAdmins.length === 0) {
    const verb =
      action === 'delete' ? 'menghapus' : action === 'deactivate' ? 'menonaktifkan' : 'menurunkan peran';
    return {
      allowed: false,
      reason: `Tidak dapat ${verb} Super Admin aktif terakhir. Tambahkan atau aktifkan Super Admin lain terlebih dahulu.`,
    };
  }

  return { allowed: true };
}

function normalizeHelmetColor(raw?: string): Worker['helmetColor'] {
  const val = (raw || '').trim().toLowerCase();
  if (val.includes('putih') || val === 'white') return 'Putih';
  if (val.includes('biru') || val === 'blue') return 'Biru';
  if (val.includes('merah') || val === 'red') return 'Merah';
  if (val.includes('hijau') || val === 'green') return 'Hijau';
  return 'Kuning';
}

function pickCell(row: Record<string, unknown>, aliases: string[]): string {
  const entries = Object.entries(row);
  for (const alias of aliases) {
    const found = entries.find(([k]) =>
      k.toLowerCase().replace(/[^a-z0-9]/g, '').includes(alias)
    );
    if (found && found[1] !== undefined && found[1] !== null) {
      const str = String(found[1]).trim();
      if (str) return str;
    }
  }
  return '';
}

/**
 * Parses rows imported from Excel/CSV into validated Worker objects,
 * auto-generating sequential EMP codes and defaulting missing avatars to '' (silhouette).
 */
export function parseWorkersFromSheetRows(
  rows: Record<string, unknown>[],
  existingWorkers: Worker[]
): { imported: Worker[]; skippedCount: number; errors: string[] } {
  const imported: Worker[] = [];
  const errors: string[] = [];
  let skippedCount = 0;

  let nextNumericSuffix = 101;
  const usedCodes = new Set<string>();
  existingWorkers.forEach((w) => {
    usedCodes.add(w.code.toUpperCase());
    const match = w.code.match(/(\d+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num >= nextNumericSuffix) nextNumericSuffix = num + 1;
    }
  });

  rows.forEach((row, index) => {
    const rowNum = index + 2;
    const name = pickCell(row, ['namalengkap', 'namapekerja', 'nama', 'name', 'karyawan']);
    if (!name) {
      // Skip completely empty rows silently if all cells blank
      const hasAnyValue = Object.values(row).some((v) => String(v ?? '').trim() !== '');
      if (hasAnyValue) {
        skippedCount += 1;
        errors.push(`Baris ${rowNum}: Nama pekerja kosong.`);
      }
      return;
    }

    let code = pickCell(row, ['kodeid', 'kode', 'code', 'nik', 'idpekerja', 'nip']).toUpperCase();
    if (!code) {
      while (usedCodes.has(`EMP-${nextNumericSuffix}`)) {
        nextNumericSuffix += 1;
      }
      code = `EMP-${nextNumericSuffix}`;
      nextNumericSuffix += 1;
    }
    usedCodes.add(code);

    const role = pickCell(row, ['jabatan', 'pekerjaan', 'posisi', 'role', 'job']) || 'Pekerja Lapangan';
    const department =
      pickCell(row, ['divisi', 'departemen', 'department', 'bagian', 'unit']) || 'Konstruksi Sipil';
    const bloodType = pickCell(row, ['golongandarah', 'goldarah', 'darah', 'blood']) || '';
    const rawHelmet = pickCell(row, ['warnahelm', 'helm', 'helmet']);
    const explicitLeaderGroup = pickCell(row, [
      'kelompokketua',
      'ketua',
      'pimpinan',
      'atasan',
      'leadergroup',
      'supervisorgroup',
    ]);
    const explicitLeaderName = pickCell(row, ['namaketua', 'leadername', 'ketuatim']);
    const personalPhone = pickCell(row, [
      'nomorpribadi',
      'nopribadi',
      'hppribadi',
      'teleponpribadi',
      'telppribadi',
      'personalphone',
      'whatsapp',
      'nowa',
      'nohp',
      'hp',
    ]);
    const emergencyContact =
      pickCell(row, [
        'nomordarurat',
        'nodarurat',
        'kontakdarurat',
        'darurat',
        'emergencycontact',
        'emergency',
        'kontak',
        'telepon',
        'telp',
        'phone',
      ]) || '-';
    const shiftStartTime = pickCell(row, ['jammasuk', 'shiftmasuk', 'masuk', 'start']) || '08:00';
    const shiftEndTime = pickCell(row, ['jampulang', 'shiftpulang', 'pulang', 'end']) || '17:00';
    const avatarUrl = pickCell(row, ['urlfoto', 'foto', 'avatar', 'photo']);

    const existing = existingWorkers.find(
      (w) => w.code.toUpperCase() === code || w.name.toLowerCase() === name.toLowerCase()
    );

    const resolvedLeaderGroup =
      explicitLeaderGroup ||
      existing?.supervisorGroup ||
      resolveWorkerSupervisorGroup({ role });

    const helmetColor = rawHelmet
      ? normalizeHelmetColor(rawHelmet)
      : resolveDefaultHelmetColor(role, resolvedLeaderGroup);

    const workerObj: Worker = {
      id: existing?.id || `w-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`,
      code,
      name,
      role,
      department,
      supervisorGroup: resolvedLeaderGroup,
      leaderName: explicitLeaderName || existing?.leaderName || undefined,
      bloodType,
      personalPhone: personalPhone || existing?.personalPhone || '',
      emergencyContact,
      helmetColor,
      avatarUrl,
      shiftStartTime,
      shiftEndTime,
      faceFeatureToken: existing?.faceFeatureToken || `face_${code.toLowerCase()}_token`,
      active: true,
    };

    const validation = validateWorker(workerObj);
    if (!validation.valid) {
      skippedCount += 1;
      errors.push(`Baris ${rowNum}: ${validation.errors.join(', ')}`);
      return;
    }

    imported.push(workerObj);
  });

  return { imported, skippedCount, errors };
}

export function formatCompactDuration(minutes: number): string {
  if (!minutes || minutes <= 0) return '-';
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hrs > 0 && mins > 0) return `${hrs}j ${mins}m`;
  if (hrs > 0) return `${hrs}j`;
  return `${mins}m`;
}

export function calculateWorkedMinutes(checkInTime?: string, checkOutTime?: string): number {
  if (!checkInTime || !checkOutTime) return 0;
  const startMin = timeStringToMinutes(checkInTime);
  const endMin = timeStringToMinutes(checkOutTime);
  if (endMin <= startMin) return 0;
  return endMin - startMin;
}

function formatYmdUtc(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getCurrentIsoWeekStr(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getIsoWeekDates(isoWeekStr: string): {
  startDate: string;
  endDate: string;
  dates: string[];
} {
  const match = isoWeekStr.match(/^(\d{4})-W(\d{2})$/);
  if (!match) {
    return getIsoWeekDates(getCurrentIsoWeekStr());
  }
  const year = parseInt(match[1], 10);
  const week = parseInt(match[2], 10);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1Monday = new Date(jan4.getTime() - (jan4Day - 1) * 86400000);
  const targetMonday = new Date(week1Monday.getTime() + (week - 1) * 7 * 86400000);

  const dates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(targetMonday.getTime() + i * 86400000);
    dates.push(formatYmdUtc(cur));
  }
  return { startDate: dates[0], endDate: dates[6], dates };
}

export function getMonthDates(monthStr: string): string[] {
  const match = monthStr.match(/^(\d{4})-(\d{2})$/);
  const now = new Date();
  const year = match ? parseInt(match[1], 10) : now.getFullYear();
  const monthIdx = match ? parseInt(match[2], 10) - 1 : now.getMonth();
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
  const dates: string[] = [];
  for (let day = 1; day <= daysInMonth; day++) {
    dates.push(`${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
  }
  return dates;
}

const SHORT_DAYS_ID = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export function formatShortDateHeaderId(dateStr: string): string {
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return dateStr;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const dayName = SHORT_DAYS_ID[d.getUTCDay()];
  return `${dayName} ${String(parts[2]).padStart(2, '0')}/${String(parts[1]).padStart(2, '0')}`;
}

export interface TimecardDailyEntry {
  date: string;
  dayShortLabel: string;
  checkInTime?: string;
  checkOutTime?: string;
  regularMinutes: number;
  overtimeMinutes: number;
  totalWorkedMinutes: number;
  workedMinutes: number; // Alias of totalWorkedMinutes for backward compatibility
  lateMinutes: number;
  statusLabel: AttendanceStatus | 'Alfa / Belum' | 'Belum Tanggalnya' | '-';
  verificationMethod?: AttendanceRecord['verificationMethod'];
  recordedBy?: string;
}

export interface WorkerPeriodTimecard {
  worker: Worker;
  leaderGroup: string;
  dailyEntries: Record<string, TimecardDailyEntry>;
  presentDays: number;
  lateDays: number;
  leaveDays: number;
  totalRegularMinutes: number;
  totalOvertimeMinutes: number;
  totalWorkedMinutes: number;
  totalLateMinutes: number;
}

export interface LeaderGroupTimecardSection {
  groupName: string;
  rows: WorkerPeriodTimecard[];
  subtotalPresentDays: number;
  subtotalLateDays: number;
  subtotalRegularMinutes: number;
  subtotalOvertimeMinutes: number;
  subtotalWorkedMinutes: number;
}

export interface PeriodTimecardReport {
  periodType: 'daily' | 'weekly' | 'monthly';
  periodLabel: string;
  dates: string[];
  workersCount: number;
  rows: WorkerPeriodTimecard[];
  leaderGroups: LeaderGroupTimecardSection[];
  departmentGroups: LeaderGroupTimecardSection[];
  grandTotalRegularMinutes: number;
  grandTotalOvertimeMinutes: number;
  grandTotalWorkedMinutes: number;
}

export function getLocalTodayDateStr(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function buildPeriodTimecardReport(params: {
  periodType: 'daily' | 'weekly' | 'monthly';
  dateStr: string;
  weekStr: string;
  monthStr: string;
  records: AttendanceRecord[];
  workers: Worker[];
  referenceTodayDate?: string;
}): PeriodTimecardReport {
  const { periodType, dateStr, weekStr, monthStr, records, workers, referenceTodayDate } = params;
  const todayRef = (referenceTodayDate || getLocalTodayDateStr()).trim();

  let dates: string[] = [];
  let periodLabel = dateStr;

  if (periodType === 'daily') {
    dates = [dateStr];
    const parts = dateStr.split('-').map(Number);
    if (parts.length === 3 && !parts.some(isNaN)) {
      const local = new Date(parts[0], parts[1] - 1, parts[2]);
      periodLabel = local.toLocaleDateString('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    }
  } else if (periodType === 'weekly') {
    const weekInfo = getIsoWeekDates(weekStr);
    dates = weekInfo.dates;
    periodLabel = `Minggu ${weekStr} (${weekInfo.startDate} s/d ${weekInfo.endDate})`;
  } else {
    dates = getMonthDates(monthStr);
    const parts = monthStr.split('-').map(Number);
    if (parts.length === 2 && !parts.some(isNaN)) {
      const local = new Date(parts[0], parts[1] - 1, 1);
      periodLabel = local.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    } else {
      periodLabel = monthStr;
    }
  }

  const dateSet = new Set(dates);
  const sortedWorkers = [...workers].sort((a, b) => a.code.localeCompare(b.code));

  // Index records by `${workerKey}__${date}`
  const recordByWorkerIdAndDate = new Map<string, AttendanceRecord>();
  const recordByWorkerCodeAndDate = new Map<string, AttendanceRecord>();
  records.forEach((r) => {
    if (!dateSet.has(r.date)) return;
    if (r.workerId && !recordByWorkerIdAndDate.has(`${r.workerId}__${r.date}`)) {
      recordByWorkerIdAndDate.set(`${r.workerId}__${r.date}`, r);
    }
    if (r.workerCode && !recordByWorkerCodeAndDate.has(`${r.workerCode}__${r.date}`)) {
      recordByWorkerCodeAndDate.set(`${r.workerCode}__${r.date}`, r);
    }
  });

  let grandTotalRegularMinutes = 0;
  let grandTotalOvertimeMinutes = 0;
  let grandTotalWorkedMinutes = 0;

  const rows: WorkerPeriodTimecard[] = sortedWorkers.map((worker) => {
    const leaderGroup = resolveWorkerLeaderDisplay(worker);
    const dailyEntries: Record<string, TimecardDailyEntry> = {};
    let presentDays = 0;
    let lateDays = 0;
    let leaveDays = 0;
    let totalRegularMinutes = 0;
    let totalOvertimeMinutes = 0;
    let totalWorkedMinutes = 0;
    let totalLateMinutes = 0;

    dates.forEach((d) => {
      const rec =
        recordByWorkerIdAndDate.get(`${worker.id}__${d}`) ||
        recordByWorkerCodeAndDate.get(`${worker.code}__${d}`);

      const dayShortLabel =
        periodType === 'monthly'
          ? d.slice(8, 10)
          : formatShortDateHeaderId(d);

      if (!rec) {
        const isFutureDate = Boolean(todayRef && d > todayRef);
        dailyEntries[d] = {
          date: d,
          dayShortLabel,
          regularMinutes: 0,
          overtimeMinutes: 0,
          totalWorkedMinutes: 0,
          workedMinutes: 0,
          lateMinutes: 0,
          statusLabel: isFutureDate
            ? 'Belum Tanggalnya'
            : periodType === 'daily'
            ? 'Alfa / Belum'
            : '-',
        };
        return;
      }

      const isPresent =
        rec.status === 'Hadir' || rec.status === 'Terlambat' || rec.status === 'Lembur';
      const isLeave =
        rec.status === 'Izin' || rec.status === 'Sakit' || rec.status === 'Cuti';

      if (isPresent) presentDays += 1;
      if (rec.status === 'Terlambat') lateDays += 1;
      if (isLeave) leaveDays += 1;

      const spanMinutes = calculateWorkedMinutes(rec.checkInTime, rec.checkOutTime);
      let overtimeMinutes = 0;
      let regularMinutes = 0;
      let dayTotalMinutes = 0;

      if (spanMinutes > 0) {
        const shiftEndMin = timeStringToMinutes(worker.shiftEndTime || '17:00');
        const checkOutMin = timeStringToMinutes(rec.checkOutTime || '');
        const rawOvertime =
          rec.overtimeMinutes && rec.overtimeMinutes > 0
            ? rec.overtimeMinutes
            : checkOutMin > shiftEndMin
            ? checkOutMin - shiftEndMin
            : Math.round((rec.overtimeHours || 0) * 60);

        overtimeMinutes = Math.min(spanMinutes, Math.max(0, rawOvertime));
        regularMinutes = Math.max(0, spanMinutes - overtimeMinutes);
        dayTotalMinutes = regularMinutes + overtimeMinutes;
      } else {
        regularMinutes = Math.max(0, Math.round((rec.productiveHours || 0) * 60));
        overtimeMinutes = Math.max(
          0,
          rec.overtimeMinutes || Math.round((rec.overtimeHours || 0) * 60)
        );
        dayTotalMinutes = regularMinutes + overtimeMinutes;
      }

      const lateMinutes = rec.lateMinutes || 0;

      totalRegularMinutes += regularMinutes;
      totalOvertimeMinutes += overtimeMinutes;
      totalWorkedMinutes += dayTotalMinutes;
      totalLateMinutes += lateMinutes;

      const hasClockTime = isPresent && Boolean(rec.checkInTime && rec.checkInTime !== '-');

      dailyEntries[d] = {
        date: d,
        dayShortLabel,
        checkInTime: hasClockTime && rec.checkInTime ? rec.checkInTime.substring(0, 5) : undefined,
        checkOutTime:
          hasClockTime && rec.checkOutTime && rec.checkOutTime !== '-'
            ? rec.checkOutTime.substring(0, 5)
            : undefined,
        regularMinutes,
        overtimeMinutes,
        totalWorkedMinutes: dayTotalMinutes,
        workedMinutes: dayTotalMinutes,
        lateMinutes,
        statusLabel: rec.status,
        verificationMethod: rec.verificationMethod,
        recordedBy: rec.recordedBy,
      };
    });

    grandTotalRegularMinutes += totalRegularMinutes;
    grandTotalOvertimeMinutes += totalOvertimeMinutes;
    grandTotalWorkedMinutes += totalWorkedMinutes;

    return {
      worker,
      leaderGroup,
      dailyEntries,
      presentDays,
      lateDays,
      leaveDays,
      totalRegularMinutes,
      totalOvertimeMinutes,
      totalWorkedMinutes,
      totalLateMinutes,
    };
  });

  // Group worker rows by supervisor/leader group in canonical order (backward compatibility)
  const groupMap = new Map<string, WorkerPeriodTimecard[]>();
  rows.forEach((row) => {
    const arr = groupMap.get(row.leaderGroup) || [];
    arr.push(row);
    groupMap.set(row.leaderGroup, arr);
  });

  const preferredOrder = [...DEFAULT_SUPERVISOR_GROUPS];
  const orderedGroupNames = Array.from(groupMap.keys()).sort((a, b) => {
    const idxA = preferredOrder.findIndex((p) => p.toLowerCase() === a.toLowerCase());
    const idxB = preferredOrder.findIndex((p) => p.toLowerCase() === b.toLowerCase());
    if (idxA >= 0 && idxB >= 0) return idxA - idxB;
    if (idxA >= 0) return -1;
    if (idxB >= 0) return 1;
    return a.localeCompare(b);
  });

  const leaderGroups: LeaderGroupTimecardSection[] = orderedGroupNames.map((groupName) => {
    const groupRows = groupMap.get(groupName) || [];
    return {
      groupName,
      rows: groupRows,
      subtotalPresentDays: groupRows.reduce((s, r) => s + r.presentDays, 0),
      subtotalLateDays: groupRows.reduce((s, r) => s + r.lateDays, 0),
      subtotalRegularMinutes: groupRows.reduce((s, r) => s + r.totalRegularMinutes, 0),
      subtotalOvertimeMinutes: groupRows.reduce((s, r) => s + r.totalOvertimeMinutes, 0),
      subtotalWorkedMinutes: groupRows.reduce((s, r) => s + r.totalWorkedMinutes, 0),
    };
  });

  // Group worker rows by Division (department) for division-separated attendance reports
  const deptMap = new Map<string, WorkerPeriodTimecard[]>();
  rows.forEach((row) => {
    const deptName = (row.worker.department || 'Umum').trim() || 'Umum';
    const arr = deptMap.get(deptName) || [];
    arr.push(row);
    deptMap.set(deptName, arr);
  });

  const departmentGroups: LeaderGroupTimecardSection[] = Array.from(deptMap.keys())
    .sort((a, b) => a.localeCompare(b, 'id-ID'))
    .map((deptName) => {
      const deptRows = deptMap.get(deptName) || [];
      return {
        groupName: deptName,
        rows: deptRows,
        subtotalPresentDays: deptRows.reduce((s, r) => s + r.presentDays, 0),
        subtotalLateDays: deptRows.reduce((s, r) => s + r.lateDays, 0),
        subtotalRegularMinutes: deptRows.reduce((s, r) => s + r.totalRegularMinutes, 0),
        subtotalOvertimeMinutes: deptRows.reduce((s, r) => s + r.totalOvertimeMinutes, 0),
        subtotalWorkedMinutes: deptRows.reduce((s, r) => s + r.totalWorkedMinutes, 0),
      };
    });

  return {
    periodType,
    periodLabel,
    dates,
    workersCount: sortedWorkers.length,
    rows,
    leaderGroups,
    departmentGroups,
    grandTotalRegularMinutes,
    grandTotalOvertimeMinutes,
    grandTotalWorkedMinutes,
  };
}

export interface LateAlertItem {
  worker: Worker;
  type: 'NOT_CHECKED_IN' | 'CHECKED_IN_LATE';
  lateMinutes: number;
  checkInTime?: string;
  shiftStartTime: string;
  deadlineTime: string;
}

function formatMinutesToClock(totalMins: number): string {
  const clamped = ((totalMins % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Evaluates workers who have exceeded the configurable late threshold (e.g. 60 minutes = 1 hour),
 * covering both workers who checked in late and active workers who have not checked in past the deadline.
 */
export function evaluateLateAlerts(params: {
  workers: Worker[];
  todayRecords: AttendanceRecord[];
  thresholdMinutes: number;
  currentTimeStr: string;
  defaultShiftStart?: string;
}): LateAlertItem[] {
  const {
    workers,
    todayRecords,
    thresholdMinutes,
    currentTimeStr,
    defaultShiftStart = '08:00',
  } = params;

  const safeThreshold = Math.max(1, Math.round(thresholdMinutes));
  const currentMin = timeStringToMinutes(currentTimeStr);

  const recordByWorkerId = new Map<string, AttendanceRecord>();
  const recordByWorkerCode = new Map<string, AttendanceRecord>();
  todayRecords.forEach((r) => {
    if (r.workerId && !recordByWorkerId.has(r.workerId)) {
      recordByWorkerId.set(r.workerId, r);
    }
    if (r.workerCode && !recordByWorkerCode.has(r.workerCode)) {
      recordByWorkerCode.set(r.workerCode, r);
    }
  });

  const alerts: LateAlertItem[] = [];

  workers.forEach((worker) => {
    if (worker.active === false) return;

    const shiftStart = worker.shiftStartTime || defaultShiftStart;
    const shiftStartMin = timeStringToMinutes(shiftStart);
    const deadlineMin = shiftStartMin + safeThreshold;
    const deadlineTime = formatMinutesToClock(deadlineMin);

    const rec = recordByWorkerId.get(worker.id) || recordByWorkerCode.get(worker.code);

    if (rec) {
      if (rec.status === 'Izin' || rec.status === 'Sakit' || rec.status === 'Cuti') {
        return;
      }
      if (rec.status !== 'Alfa' && rec.checkInTime) {
        const checkInMin = timeStringToMinutes(rec.checkInTime);
        const derivedLate = Math.max(0, checkInMin - shiftStartMin);
        const lateMinutes = Math.max(rec.lateMinutes || 0, derivedLate);
        if (lateMinutes >= safeThreshold) {
          alerts.push({
            worker,
            type: 'CHECKED_IN_LATE',
            lateMinutes,
            checkInTime: rec.checkInTime,
            shiftStartTime: shiftStart,
            deadlineTime,
          });
        }
        return;
      }
    }

    // Worker has not checked in yet (or marked Alfa): alert once current time >= shiftStart + threshold
    if (currentMin >= deadlineMin) {
      const overdueMinutes = currentMin - shiftStartMin;
      alerts.push({
        worker,
        type: 'NOT_CHECKED_IN',
        lateMinutes: overdueMinutes,
        shiftStartTime: shiftStart,
        deadlineTime,
      });
    }
  });

  return alerts.sort((a, b) => b.lateMinutes - a.lateMinutes);
}

export const MISSING_CHECKOUT_THRESHOLD_MINUTES = 12 * 60; // 720 minutes (12 hours)

export interface MissingCheckOutAlertItem {
  record: AttendanceRecord;
  worker?: Worker;
  elapsedMinutes: number;
  overThresholdMinutes: number;
  checkInTime: string;
  checkInDate: string;
  isPriorDay: boolean;
}

/**
 * Flags active attendance records where a worker has been clocked in for strictly more than
 * `thresholdMinutes` (default: 720 min = 12 hours) without a recorded check-out.
 * Works across both same-day shifts and forgotten overnight/prior-day check-ins.
 */
export function evaluateMissingCheckOutAlerts(params: {
  records: AttendanceRecord[];
  workers: Worker[];
  now?: Date;
  thresholdMinutes?: number;
}): MissingCheckOutAlertItem[] {
  const {
    records,
    workers,
    now = new Date(),
    thresholdMinutes = MISSING_CHECKOUT_THRESHOLD_MINUTES,
  } = params;

  const safeThreshold = Math.max(1, Math.round(thresholdMinutes));
  const todayStr = getLocalTodayDateStr(now);
  const workerById = new Map<string, Worker>();
  const workerByCode = new Map<string, Worker>();
  workers.forEach((w) => {
    if (w.id) workerById.set(w.id, w);
    if (w.code) workerByCode.set(w.code.toUpperCase(), w);
  });

  const seenRecordIds = new Set<string>();
  const alerts: MissingCheckOutAlertItem[] = [];

  (records || []).forEach((rec) => {
    if (!rec || !rec.id || seenRecordIds.has(rec.id)) return;
    if (isAbsenceOrLeaveStatus(rec.status)) return;

    const rawCheckOut = (rec.checkOutTime || '').trim();
    if (rawCheckOut && rawCheckOut !== '-' && rawCheckOut !== '--:--') return;

    const rawCheckIn = (rec.checkInTime || '').trim();
    if (!rawCheckIn || rawCheckIn === '-' || rawCheckIn === '--:--') return;

    const dateParts = (rec.date || '').trim().split('-').map(Number);
    if (dateParts.length !== 3 || dateParts.some(isNaN)) return;

    const timeParts = rawCheckIn.split(':').map(Number);
    if (timeParts.length < 2 || isNaN(timeParts[0]) || isNaN(timeParts[1])) return;

    const checkInDateObj = new Date(
      dateParts[0],
      dateParts[1] - 1,
      dateParts[2],
      timeParts[0],
      timeParts[1],
      timeParts[2] && !isNaN(timeParts[2]) ? timeParts[2] : 0
    );
    if (isNaN(checkInDateObj.getTime())) return;

    const elapsedMinutes = Math.floor((now.getTime() - checkInDateObj.getTime()) / 60000);
    if (elapsedMinutes > safeThreshold) {
      seenRecordIds.add(rec.id);
      const worker =
        workerById.get(rec.workerId) ||
        (rec.workerCode ? workerByCode.get(rec.workerCode.toUpperCase()) : undefined);

      alerts.push({
        record: rec,
        worker,
        elapsedMinutes,
        overThresholdMinutes: elapsedMinutes - safeThreshold,
        checkInTime: rawCheckIn,
        checkInDate: rec.date,
        isPriorDay: rec.date < todayStr,
      });
    }
  });

  return alerts.sort((a, b) => b.elapsedMinutes - a.elapsedMinutes);
}

/**
 * Parses raw input from a USB/Bluetooth 2D QR Barcode Gun, camera QR decoder, or manual code input
 * into a matching Worker. Supports full JSON QR payloads, shifted/noisy keyboard-wedge strings containing
 * a worker code, exact EMP codes/IDs, and worker name lookup.
 */
export function parseScannerInputToWorker(rawInput: string, workers: Worker[]): Worker | null {
  if (!rawInput || !rawInput.trim() || workers.length === 0) return null;
  const trimmed = rawInput.trim();

  // 1. Try standard JSON payload generated by IdCardStickerGenerator
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && (parsed.code || parsed.id)) {
      const match = workers.find(
        (w) =>
          (parsed.id && w.id === String(parsed.id)) ||
          (parsed.code && w.code.toUpperCase() === String(parsed.code).toUpperCase())
      );
      if (match) return match;
    }
  } catch {
    // Not valid JSON — continue to exact & resilient matching
  }

  const upper = trimmed.toUpperCase();

  // 2. Exact worker code or ID match
  const exactMatch = workers.find(
    (w) => w.code.toUpperCase() === upper || w.id.toUpperCase() === upper
  );
  if (exactMatch) return exactMatch;

  // 3. Embedded code match (handles keyboard-wedge scanners that drop quotes or wrap prefixes/suffixes)
  const embeddedCodeMatch = workers.find(
    (w) => w.code.trim().length >= 3 && upper.includes(w.code.trim().toUpperCase())
  );
  if (embeddedCodeMatch) return embeddedCodeMatch;

  // 4. Partial worker name match for manual typing
  const nameMatch = workers.find((w) => w.name.toUpperCase().includes(upper));
  return nameMatch || null;
}

export interface DailyPrintSummary {
  dateStr: string;
  formattedDate: string;
  filterSummary: string;
  documentTitle: string;
}

/**
 * Builds clean header metadata and suggested PDF print filename for AttendanceDashboard's one-click print view.
 */
export function buildDailyPrintSummary(params: {
  dateStr: string;
  departmentFilter: string;
  statusFilter: string;
  searchQuery: string;
  totalRecordsCount: number;
  filteredRecordsCount: number;
}): DailyPrintSummary {
  const {
    dateStr,
    departmentFilter,
    statusFilter,
    searchQuery,
    totalRecordsCount,
    filteredRecordsCount,
  } = params;

  let formattedDate = dateStr;
  const parts = dateStr.split('-').map(Number);
  if (parts.length === 3 && !parts.some(isNaN)) {
    const localDate = new Date(parts[0], parts[1] - 1, parts[2]);
    formattedDate = localDate.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }

  const filterParts: string[] = [];
  filterParts.push(departmentFilter && departmentFilter !== 'ALL' ? `Divisi: ${departmentFilter}` : 'Semua Divisi');
  filterParts.push(statusFilter && statusFilter !== 'ALL' ? `Status: ${statusFilter}` : 'Semua Status');
  if (searchQuery && searchQuery.trim()) {
    filterParts.push(`Pencarian: "${searchQuery.trim()}"`);
  }
  filterParts.push(`Menampilkan ${filteredRecordsCount} dari ${totalRecordsCount} catatan`);

  const safeDateSlug = dateStr.replace(/[^0-9-]/g, '') || 'harian';

  return {
    dateStr,
    formattedDate,
    filterSummary: filterParts.join(' • '),
    documentTitle: `Ringkasan_Presensi_Harian_${safeDateSlug}`,
  };
}

export type AbsenceLeaveStatus = 'Izin' | 'Sakit' | 'Cuti' | 'Alfa';

export const ABSENCE_CATEGORY_PRESETS: Record<AbsenceLeaveStatus, string[]> = {
  Izin: [
    'Keperluan Keluarga',
    'Urusan Administrasi / Dokumen',
    'Acara Adat / Duka',
    'Tugas Luar / Dinas Lapangan',
    'Keperluan Mendesak Lainnya',
  ],
  Sakit: [
    'Demam / Flu / Tidak Enak Badan',
    'Rawat Jalan (Surat Dokter)',
    'Rawat Inap / Rumah Sakit',
    'Cedera / Kecelakaan Kerja (K3)',
    'Keluhan Kesehatan Lainnya',
  ],
  Cuti: [
    'Cuti Tahunan',
    'Cuti Menikah',
    'Cuti Melahirkan / Pendampingan Istri',
    'Cuti Keluarga Berduka',
    'Cuti Ibadah / Keagamaan',
    'Cuti Khusus / Besar',
    'Cuti Lainnya',
  ],
  Alfa: [
    'Tanpa Keterangan (Mangkir)',
    'Kendala Transportasi / Cuaca',
    'Belum Dapat Dihubungi',
    'Batal Masuk / Pulang Tanpa Izin',
    'Alasan Absen Lainnya',
  ],
};

export function isAbsenceOrLeaveStatus(status: AttendanceStatus): status is AbsenceLeaveStatus {
  return status === 'Izin' || status === 'Sakit' || status === 'Cuti' || status === 'Alfa';
}

/**
 * Returns the clean Indonesian status word to print directly inside PDF time/day cells
 * whenever a worker is absent, on permission, sick, or on leave (never prints clock times or --:--).
 */
export function getPdfNonPresentStatusText(status?: string | null): string {
  if (status === 'Belum Tanggalnya') {
    return '-';
  }
  if (!status || status === '-' || status === 'Alfa' || status === 'Alfa / Belum' || status === 'Alfa / Belum Scan') {
    return 'Absen';
  }
  if (status === 'Sakit') return 'Sakit';
  if (status === 'Izin') return 'Izin';
  if (status === 'Cuti') return 'Cuti';
  return 'Absen';
}

/**
 * Formats YYYY-MM-DD into short Indonesian date (e.g. "24 Nov 2026").
 */
export function formatShortIndonesianDate(dateStr?: string): string {
  if (!dateStr) return '-';
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some(isNaN)) return dateStr;
  const localDate = new Date(parts[0], parts[1] - 1, parts[2]);
  return localDate.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * Formats an inclusive date range in Indonesian (e.g. "24 Nov 2026 s/d 26 Nov 2026").
 */
export function formatDateRangeIndonesian(startDateStr?: string, endDateStr?: string): string {
  if (!startDateStr) return '-';
  if (!endDateStr || endDateStr === startDateStr) {
    return formatShortIndonesianDate(startDateStr);
  }
  return `${formatShortIndonesianDate(startDateStr)} s/d ${formatShortIndonesianDate(endDateStr)}`;
}

/**
 * Expands an inclusive YYYY-MM-DD date range into individual calendar date strings.
 */
export function expandDateRangeInclusive(
  startDateStr: string,
  endDateStr: string,
  maxDays: number = 60
): { dates: string[]; error?: string } {
  const startParts = (startDateStr || '').trim().split('-').map(Number);
  const endParts = (endDateStr || '').trim().split('-').map(Number);

  if (
    startParts.length !== 3 ||
    startParts.some(isNaN) ||
    endParts.length !== 3 ||
    endParts.some(isNaN)
  ) {
    return { dates: [], error: 'Format tanggal mulai / selesai tidak valid.' };
  }

  const start = new Date(startParts[0], startParts[1] - 1, startParts[2]);
  const end = new Date(endParts[0], endParts[1] - 1, endParts[2]);

  if (end.getTime() < start.getTime()) {
    return { dates: [], error: 'Tanggal selesai tidak boleh lebih awal dari tanggal mulai.' };
  }

  const dates: string[] = [];
  const cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  while (cursor.getTime() <= end.getTime()) {
    const y = cursor.getFullYear();
    const m = String(cursor.getMonth() + 1).padStart(2, '0');
    const d = String(cursor.getDate()).padStart(2, '0');
    dates.push(`${y}-${m}-${d}`);
    if (dates.length > maxDays) {
      return {
        dates: [],
        error: `Rentang waktu maksimal ${maxDays} hari dalam satu kali pengajuan.`,
      };
    }
    cursor.setDate(cursor.getDate() + 1);
  }

  return { dates };
}

export interface BuildAbsenceLeaveInput {
  worker: Worker;
  status: AbsenceLeaveStatus;
  category: string;
  reason: string;
  startDate: string;
  endDate?: string;
  hasDoctorNote?: boolean;
  attachmentDataUrl?: string;
  attachmentFileName?: string;
  attachmentMimeType?: string;
  geofence?: { lat: number; lng: number };
  recordedBy?: string;
  groupId?: string;
  referenceTodayDate?: string;
}

/**
 * Validates and builds one or more daily AttendanceRecord entries for Izin, Sakit, Cuti, or Alfa
 * across an inclusive date range with structured category, reason, and duration metadata.
 */
export function buildAbsenceLeaveRecords(input: BuildAbsenceLeaveInput): {
  records: AttendanceRecord[];
  error?: string;
} {
  const {
    worker,
    status,
    category,
    reason,
    startDate,
    endDate,
    hasDoctorNote = false,
    attachmentDataUrl,
    attachmentFileName,
    attachmentMimeType,
    geofence,
    recordedBy,
    groupId,
    referenceTodayDate,
  } = input;

  if (!worker) {
    return { records: [], error: 'Pilih pekerja terlebih dahulu.' };
  }

  const trimmedReason = (reason || '').trim();
  if (!trimmedReason) {
    return {
      records: [],
      error: `Alasan ${status.toLowerCase()} wajib diisi agar tercatat jelas di laporan.`,
    };
  }

  const effectiveEndDate = (endDate || startDate || '').trim();
  const { dates, error } = expandDateRangeInclusive(startDate, effectiveEndDate);
  if (error || dates.length === 0) {
    return { records: [], error: error || 'Tanggal tidak valid.' };
  }

  const todayRef = (referenceTodayDate || getLocalTodayDateStr()).trim();
  if (status === 'Alfa' && dates.some((d) => d > todayRef)) {
    return {
      records: [],
      error: `Tidak dapat mencatat Absen (Alfa) untuk tanggal yang belum tiba. Maksimal tanggal hari ini (${formatShortIndonesianDate(todayRef)}).`,
    };
  }
  if (status === 'Sakit' && dates[0] > todayRef) {
    return {
      records: [],
      error: `Tanggal mulai Sakit tidak boleh di masa depan. Maksimal tanggal hari ini (${formatShortIndonesianDate(todayRef)}).`,
    };
  }

  const cleanCategory =
    (category || '').trim() || ABSENCE_CATEGORY_PRESETS[status][0] || status;
  const durationDays = dates.length;
  const resolvedGroupId = groupId || `LEAVE-${status.toUpperCase()}-${Date.now()}`;
  const effectiveHasDoctorNote = status === 'Sakit' ? Boolean(hasDoctorNote || attachmentDataUrl) : undefined;
  const doctorLabel =
    status === 'Sakit'
      ? effectiveHasDoctorNote
        ? attachmentFileName
          ? ` • Surat Dokter: ${attachmentFileName}`
          : ' • Surat Dokter: Ada'
        : ' • Tanpa Surat Dokter'
      : '';
  const rangeLabel =
    durationDays > 1
      ? ` (${formatDateRangeIndonesian(dates[0], dates[dates.length - 1])} • ${durationDays} Hari)`
      : '';
  const summaryNote = `[${cleanCategory}] ${trimmedReason}${doctorLabel}${rangeLabel}${
    recordedBy ? ` — dicatat oleh ${recordedBy}` : ''
  }`;

  const records: AttendanceRecord[] = dates.map((dateStr, idx) => ({
    id: `${resolvedGroupId}-${idx + 1}`,
    workerId: worker.id,
    workerCode: worker.code,
    workerName: worker.name,
    department: worker.department,
    role: worker.role,
    date: dateStr,
    checkInTime: '-',
    checkOutTime: undefined,
    status,
    lateMinutes: 0,
    overtimeMinutes: 0,
    overtimeHours: 0,
    productiveHours: 0,
    verificationMethod: 'Manual_Admin',
    biometricMatchScore: 100,
    latitude: geofence?.lat,
    longitude: geofence?.lng,
    isOfflineSync: false,
    notes: summaryNote,
    recordedBy: recordedBy?.trim() || 'Admin HRD',
    anomalyFlags: status === 'Alfa' ? [`Absen/Alfa: ${cleanCategory}`] : [],
    absenceCategory: cleanCategory,
    absenceReason: trimmedReason,
    leaveStartDate: dates[0],
    leaveEndDate: dates[dates.length - 1],
    leaveDurationDays: durationDays,
    hasDoctorNote: effectiveHasDoctorNote,
    leaveGroupId: resolvedGroupId,
    attachmentDataUrl: status === 'Sakit' && attachmentDataUrl ? attachmentDataUrl : undefined,
    attachmentFileName: status === 'Sakit' && attachmentFileName ? attachmentFileName : undefined,
    attachmentMimeType: status === 'Sakit' && attachmentMimeType ? attachmentMimeType : undefined,
  }));

  return { records };
}

/**
 * Formats a human-readable Indonesian reason summary for an attendance record
 * (used consistently in dashboard tables, leave lists, print views, and PDF exports).
 */
export function formatAbsenceReasonSummary(record: AttendanceRecord): string {
  if (isAbsenceOrLeaveStatus(record.status)) {
    const parts: string[] = [];
    if (record.absenceCategory) {
      parts.push(`[${record.absenceCategory}]`);
    }
    if (record.absenceReason) {
      parts.push(record.absenceReason);
    } else if (record.notes) {
      parts.push(record.notes);
    }
    if (record.status === 'Sakit' && typeof record.hasDoctorNote === 'boolean') {
      parts.push(record.hasDoctorNote ? '(Surat Dokter)' : '(Tanpa Surat Dokter)');
    }
    if (
      record.leaveDurationDays &&
      record.leaveDurationDays > 1 &&
      record.leaveStartDate &&
      record.leaveEndDate
    ) {
      parts.push(
        `• ${formatDateRangeIndonesian(record.leaveStartDate, record.leaveEndDate)} (${record.leaveDurationDays} Hari)`
      );
    }
    if (parts.length > 0) {
      return parts.join(' ');
    }
  }

  if (record.anomalyFlags && record.anomalyFlags.length > 0) {
    return record.anomalyFlags.join('; ');
  }
  return record.notes || 'Normal';
}

export interface GroupedAbsenceLeaveEntry {
  groupKey: string;
  recordIds: string[];
  workerId: string;
  workerCode: string;
  workerName: string;
  department: string;
  role: string;
  status: AbsenceLeaveStatus;
  category: string;
  reason: string;
  startDate: string;
  endDate: string;
  durationDays: number;
  hasDoctorNote?: boolean;
  recordedBy?: string;
  attachmentDataUrl?: string;
  attachmentFileName?: string;
  attachmentMimeType?: string;
  dates: string[];
}

/**
 * Groups multi-day Izin/Sakit/Cuti/Alfa records by leaveGroupId (or single record ID)
 * so HRD sees one clean entry per leave/absence submission with exact date range & reason.
 */
export function groupAbsenceLeaveEntries(allRecords: AttendanceRecord[]): GroupedAbsenceLeaveEntry[] {
  const grouped = new Map<string, GroupedAbsenceLeaveEntry>();

  allRecords.forEach((r) => {
    if (!isAbsenceOrLeaveStatus(r.status)) return;
    const key = r.leaveGroupId || r.id;
    const existing = grouped.get(key);

    if (!existing) {
      grouped.set(key, {
        groupKey: key,
        recordIds: [r.id],
        workerId: r.workerId,
        workerCode: r.workerCode,
        workerName: r.workerName,
        department: r.department,
        role: r.role,
        status: r.status,
        category: r.absenceCategory || r.status,
        reason: r.absenceReason || r.notes || 'Tidak ada keterangan tambahan',
        startDate: r.leaveStartDate || r.date,
        endDate: r.leaveEndDate || r.date,
        durationDays: r.leaveDurationDays || 1,
        hasDoctorNote: r.hasDoctorNote,
        recordedBy: r.recordedBy || 'Admin HRD',
        attachmentDataUrl: r.attachmentDataUrl,
        attachmentFileName: r.attachmentFileName,
        attachmentMimeType: r.attachmentMimeType,
        dates: [r.date],
      });
    } else {
      existing.recordIds.push(r.id);
      if (!existing.dates.includes(r.date)) {
        existing.dates.push(r.date);
        existing.dates.sort();
      }
      if (r.date < existing.startDate) existing.startDate = r.date;
      if (r.date > existing.endDate) existing.endDate = r.date;
      existing.durationDays = Math.max(existing.durationDays, existing.dates.length);
      if (!existing.recordedBy && r.recordedBy) existing.recordedBy = r.recordedBy;
      if (!existing.attachmentDataUrl && r.attachmentDataUrl) {
        existing.attachmentDataUrl = r.attachmentDataUrl;
        existing.attachmentFileName = r.attachmentFileName;
        existing.attachmentMimeType = r.attachmentMimeType;
      }
    }
  });

  return Array.from(grouped.values()).sort((a, b) => {
    if (b.startDate !== a.startDate) return b.startDate.localeCompare(a.startDate);
    return a.workerName.localeCompare(b.workerName);
  });
}

/**
 * Upserts one or more incoming attendance records into existing records,
 * replacing any prior entry for the same record ID or the same (workerId, date) pair.
 */
export function upsertAttendanceRecords(
  existing: AttendanceRecord[],
  incoming: AttendanceRecord[]
): AttendanceRecord[] {
  if (!incoming || incoming.length === 0) return existing;

  const incomingIds = new Set(incoming.map((r) => r.id));
  const incomingWorkerDates = new Set(incoming.map((r) => `${r.workerId}::${r.date}`));

  const kept = existing.filter(
    (r) => !incomingIds.has(r.id) && !incomingWorkerDates.has(`${r.workerId}::${r.date}`)
  );

  return [...incoming, ...kept];
}

const LEGACY_SEEDED_WORKER_IDS = new Set([
  'w-1',
  'w-2',
  'w-3',
  'w-4',
  'w-5',
  'w-6',
  'w-7',
  'w-8',
]);

const SEEDED_SAMPLE_WORKER_MAP: Record<string, string> = {
  'rw-1': 'Hendra Wijaya',
  'rw-2': 'Slamet Riyadi',
  'rw-3': 'Dedi Kurniawan',
  'rw-4': 'Rizky Pratama',
  'rw-5': 'Agus Santoso',
};

const SEEDED_SAMPLE_RECORD_ID_PATTERN = /^REC-\d{8}-EMP-10[1-5]$/;

/**
 * Removes legacy seeded demo workers and auto-generated sample attendance records
 * from localStorage on production startup while preserving 100% of real user-entered data.
 */
export function purgeSeededDemoData(
  workers: Worker[],
  records: AttendanceRecord[]
): {
  workers: Worker[];
  records: AttendanceRecord[];
  removedWorkersCount: number;
  removedRecordsCount: number;
} {
  const removedWorkerIds = new Set<string>();

  const cleanedWorkers = (workers || []).filter((w) => {
    if (LEGACY_SEEDED_WORKER_IDS.has(w.id)) {
      removedWorkerIds.add(w.id);
      return false;
    }
    const expectedDemoName = SEEDED_SAMPLE_WORKER_MAP[w.id];
    if (expectedDemoName && w.name.trim().toLowerCase() === expectedDemoName.toLowerCase()) {
      removedWorkerIds.add(w.id);
      return false;
    }
    return true;
  });

  const cleanedRecords = (records || []).filter((r) => {
    if (removedWorkerIds.has(r.workerId)) return false;
    const isSeededPattern =
      SEEDED_SAMPLE_RECORD_ID_PATTERN.test(r.id) &&
      (r.notes === 'Shift reguler sesuai jadwal' ||
        (typeof r.notes === 'string' && r.notes.startsWith('Kerja + Lembur (')));
    if (isSeededPattern) return false;
    return true;
  });

  return {
    workers: cleanedWorkers,
    records: cleanedRecords,
    removedWorkersCount: (workers || []).length - cleanedWorkers.length,
    removedRecordsCount: (records || []).length - cleanedRecords.length,
  };
}




