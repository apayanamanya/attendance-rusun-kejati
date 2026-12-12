import test from 'node:test';
import assert from 'node:assert/strict';
import {
  timeStringToMinutes,
  calculateLateMinutes,
  calculateProductiveHours,
  calculateDisciplineMetrics,
  detectAttendanceAnomaly,
  getDistanceInMeters,
  exportToCsv,
  Worker,
  AttendanceRecord,
  validateWorker,
  upsertWorker,
  addUniqueJobRole,
  formatDurationHoursMinutes,
  formatTimeDisplay,
  DEFAULT_SILHOUETTE_AVATAR,
  getWorkerAvatar,
  hasWorkerPhoto,
  buildDailyFieldRecap,
  ROLE_PERMISSIONS,
  AdminAccount,
  resolveAdminAccess,
  canModifyAdminAccount,
  parseWorkersFromSheetRows,
  formatCompactDuration,
  calculateWorkedMinutes,
  getIsoWeekDates,
  getMonthDates,
  buildPeriodTimecardReport,
  resolveWorkerSupervisorGroup,
  evaluateLateAlerts,
  resolveDefaultHelmetColor,
  resolveWorkerLeaderDisplay,
  extractLeaderOptions,
  parseScannerInputToWorker,
  buildDailyPrintSummary,
  expandDateRangeInclusive,
  buildAbsenceLeaveRecords,
  formatAbsenceReasonSummary,
  groupAbsenceLeaveEntries,
  upsertAttendanceRecords,
  purgeSeededDemoData,
  getPdfNonPresentStatusText,
  ABSENCE_CATEGORY_PRESETS,
  evaluateMissingCheckOutAlerts,
  sanitizeForFirestore,
  buildAdminInviteEmail,
  isOwnerSuperAdminEmail,
  ensureOwnerAdminAccount,
} from './attendanceLogic';

test('formatDurationHoursMinutes formats minutes to human readable Indonesian duration', () => {
  assert.equal(formatDurationHoursMinutes(696), '11 jam 36 menit');
  assert.equal(formatDurationHoursMinutes(60), '1 jam');
  assert.equal(formatDurationHoursMinutes(15), '15 menit');
  assert.equal(formatDurationHoursMinutes(125), '2 jam 5 menit');
  assert.equal(formatDurationHoursMinutes(0), '0 menit');
});

test('formatTimeDisplay formats 24-hour and 12-hour AM/PM correctly', () => {
  assert.equal(formatTimeDisplay('08:15:30', true), '08:15:30');
  assert.equal(formatTimeDisplay('08:15', true), '08:15');
  assert.equal(formatTimeDisplay('14:30', false), '02:30 PM');
  assert.equal(formatTimeDisplay('08:00', false), '08:00 AM');
  assert.equal(formatTimeDisplay('00:00', false), '12:00 AM');
  assert.equal(formatTimeDisplay('12:00', false), '12:00 PM');
});

test('timeStringToMinutes parses correctly', () => {
  assert.equal(timeStringToMinutes('08:00'), 480);
  assert.equal(timeStringToMinutes('08:15:30'), 495);
  assert.equal(timeStringToMinutes('00:00'), 0);
});

test('calculateLateMinutes handles on-time and grace period', () => {
  // Shift starts at 08:00, grace 10 mins (up to 08:10 is not late)
  assert.equal(calculateLateMinutes('07:55', '08:00', 10), 0);
  assert.equal(calculateLateMinutes('08:05', '08:00', 10), 0);
  assert.equal(calculateLateMinutes('08:10', '08:00', 10), 0);
  
  // Late arrivals
  assert.equal(calculateLateMinutes('08:15', '08:00', 10), 15);
  assert.equal(calculateLateMinutes('09:00', '08:00', 10), 60);
});

test('calculateProductiveHours computes duration, break deduction and overtime', () => {
  // Incomplete check-in (no check-out yet)
  const incomplete = calculateProductiveHours('08:00', undefined, '17:00');
  assert.equal(incomplete.productiveHours, 0);
  assert.equal(incomplete.overtimeMinutes, 0);
  assert.equal(incomplete.overtimeHours, 0);

  // Normal 8-hour workday (08:00 to 17:00 = 9 hours minus 1 hour break = 8 hours)
  const normal = calculateProductiveHours('08:00', '17:00', '17:00');
  assert.equal(normal.productiveHours, 8);
  assert.equal(normal.overtimeMinutes, 0);
  assert.equal(normal.overtimeHours, 0);

  // Overtime (08:00 to 19:30 = 11.5 hours minus 1h = 10.5h, overtime 150 mins = 2.5 hours)
  const overtime = calculateProductiveHours('08:00', '19:30', '17:00');
  assert.equal(overtime.productiveHours, 10.5);
  assert.equal(overtime.overtimeMinutes, 150);
  assert.equal(overtime.overtimeHours, 2.5);
});

test('calculateDisciplineMetrics calculates punctuality and discipline score correctly', () => {
  const records: AttendanceRecord[] = [
    {
      id: '1',
      workerId: 'w1',
      workerCode: 'EMP-101',
      workerName: 'Budi Santoso',
      department: 'Sipil',
      role: 'Mandor',
      date: '2026-11-12',
      checkInTime: '07:50',
      status: 'Hadir',
      lateMinutes: 0,
      overtimeMinutes: 0,
      productiveHours: 8,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 95,
      isOfflineSync: false,
      anomalyFlags: [],
    },
    {
      id: '2',
      workerId: 'w2',
      workerCode: 'EMP-102',
      workerName: 'Agus Pratama',
      department: 'Fabrikasi',
      role: 'Welder',
      date: '2026-11-12',
      checkInTime: '08:25',
      status: 'Terlambat',
      lateMinutes: 25,
      overtimeMinutes: 0,
      productiveHours: 7.5,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 92,
      isOfflineSync: false,
      anomalyFlags: [],
    },
  ];

  const metrics = calculateDisciplineMetrics(records, 2);
  assert.equal(metrics.totalPresent, 2);
  assert.equal(metrics.totalOnTime, 1);
  assert.equal(metrics.totalLate, 1);
  assert.equal(metrics.punctualityRate, 50); // 1 out of 2 present
  assert.ok(metrics.disciplineScore > 0);
  assert.equal(metrics.avgProductiveHours, 7.8);
});

test('detectAttendanceAnomaly detects low biometric score', () => {
  const mockWorker: Worker = {
    id: 'w1',
    code: 'EMP-101',
    name: 'Budi Santoso',
    role: 'Mandor',
    department: 'Sipil',
    bloodType: 'O+',
    emergencyContact: '08123456789',
    helmetColor: 'Putih',
    avatarUrl: '',
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    faceFeatureToken: 'token1',
    active: true,
  };

  const anomaly = detectAttendanceAnomaly({
    worker: mockWorker,
    currentTimeStr: '08:00',
    biometricScore: 55, // Low score < 75
    siteGeofence: { lat: -6.2, lng: 106.8, radiusMeters: 500 },
  });

  assert.ok(anomaly !== null);
  assert.equal(anomaly?.type, 'LOW_BIOMETRIC_SCORE');
  assert.equal(anomaly?.severity, 'CRITICAL');
});

test('detectAttendanceAnomaly detects duplicate scan within 3 minutes', () => {
  const mockWorker: Worker = {
    id: 'w1',
    code: 'EMP-101',
    name: 'Budi Santoso',
    role: 'Mandor',
    department: 'Sipil',
    bloodType: 'O+',
    emergencyContact: '08123456789',
    helmetColor: 'Putih',
    avatarUrl: '',
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    faceFeatureToken: 'token1',
    active: true,
  };

  const existingRecord: AttendanceRecord = {
    id: 'rec-1',
    workerId: 'w1',
    workerCode: 'EMP-101',
    workerName: 'Budi Santoso',
    department: 'Sipil',
    role: 'Mandor',
    date: '2026-11-12',
    checkInTime: '08:01',
    status: 'Hadir',
    lateMinutes: 0,
    overtimeMinutes: 0,
    productiveHours: 0,
    verificationMethod: 'QR+Biometrik',
    biometricMatchScore: 94,
    isOfflineSync: false,
    anomalyFlags: [],
  };

  const anomaly = detectAttendanceAnomaly({
    worker: mockWorker,
    lastRecordToday: existingRecord,
    currentTimeStr: '08:02', // Just 1 minute later
    biometricScore: 92,
    siteGeofence: { lat: -6.2, lng: 106.8, radiusMeters: 500 },
  });

  assert.ok(anomaly !== null);
  assert.equal(anomaly?.type, 'DUPLICATE_SCAN');
});

test('getDistanceInMeters calculates roughly accurate distance', () => {
  // Roughly 111 km per latitude degree
  const dist = getDistanceInMeters(-6.2000, 106.8000, -6.2010, 106.8000);
  assert.ok(dist >= 100 && dist <= 125);
});

test('exportToCsv produces valid CSV string with headers and quotes', () => {
  const records: AttendanceRecord[] = [
    {
      id: 'rec-1',
      workerId: 'w1',
      workerCode: 'EMP-101',
      workerName: 'Budi "Super" Santoso',
      department: 'Sipil',
      role: 'Mandor',
      date: '2026-11-12',
      checkInTime: '08:00',
      checkOutTime: '17:00',
      status: 'Hadir',
      lateMinutes: 0,
      overtimeMinutes: 0,
      productiveHours: 8,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 96,
      isOfflineSync: false,
      anomalyFlags: [],
    },
  ];

  const csv = exportToCsv(records);
  assert.ok(csv.includes('ID Presensi,Tanggal,Kode Pekerja'));
  assert.ok(csv.includes('"Budi ""Super"" Santoso"'));
  assert.ok(csv.includes('"EMP-101"'));
});

test('validateWorker validates required fields', () => {
  const invalid = validateWorker({ name: '', code: '' });
  assert.equal(invalid.valid, false);
  assert.ok(invalid.errors.length >= 2);

  const valid = validateWorker({
    name: 'Bambang',
    code: 'EMP-101',
    role: 'Mandor',
    department: 'Sipil',
  });
  assert.equal(valid.valid, true);
  assert.equal(valid.errors.length, 0);
});

test('upsertWorker inserts and updates existing worker without mutating original array', () => {
  const w1: Worker = {
    id: 'w-1',
    code: 'EMP-101',
    name: 'Budi',
    role: 'Welder',
    department: 'Baja',
    bloodType: 'O+',
    emergencyContact: '0812',
    helmetColor: 'Kuning',
    avatarUrl: '',
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    faceFeatureToken: 'token',
    active: true,
  };

  const initialList = [w1];
  // Update w1
  const updatedW1 = { ...w1, name: 'Budi Santoso (Senior)' };
  const listAfterUpdate = upsertWorker(initialList, updatedW1);
  assert.equal(listAfterUpdate.length, 1);
  assert.equal(listAfterUpdate[0].name, 'Budi Santoso (Senior)');
  assert.equal(initialList[0].name, 'Budi'); // Immutable

  // Insert new worker
  const w2: Worker = { ...w1, id: 'w-2', code: 'EMP-102', name: 'Agus' };
  const listAfterInsert = upsertWorker(listAfterUpdate, w2);
  assert.equal(listAfterInsert.length, 2);
  assert.equal(listAfterInsert[0].id, 'w-2');
});

test('addUniqueJobRole avoids duplicates case-insensitively', () => {
  const roles = ['Mandor Sipil', 'Welder 6G', 'Operator Crane'];
  const res1 = addUniqueJobRole(roles, 'Surveyor Lapangan');
  assert.equal(res1.length, 4);
  assert.ok(res1.includes('Surveyor Lapangan'));

  // Duplicate test
  const res2 = addUniqueJobRole(res1, 'welder 6g');
  assert.equal(res2.length, 4); // not added
});

test('getWorkerAvatar returns silhouette SVG when avatarUrl is empty or missing', () => {
  assert.equal(getWorkerAvatar(''), DEFAULT_SILHOUETTE_AVATAR);
  assert.equal(getWorkerAvatar('   '), DEFAULT_SILHOUETTE_AVATAR);
  assert.equal(getWorkerAvatar(undefined), DEFAULT_SILHOUETTE_AVATAR);
  assert.equal(getWorkerAvatar(null), DEFAULT_SILHOUETTE_AVATAR);
  assert.equal(getWorkerAvatar('https://example.com/photo.jpg'), 'https://example.com/photo.jpg');
});

test('buildDailyFieldRecap merges full worker list, flags missing scans as Alfa, and computes KPI counts', () => {
  const workers: Worker[] = [
    {
      id: 'w2',
      code: 'EMP-102',
      name: 'Agus Pratama',
      role: 'Welder',
      department: 'Fabrikasi',
      bloodType: 'B+',
      emergencyContact: '0812',
      helmetColor: 'Biru',
      avatarUrl: '',
      shiftStartTime: '08:00',
      shiftEndTime: '17:00',
      faceFeatureToken: 'tok2',
      active: true,
    },
    {
      id: 'w1',
      code: 'EMP-101',
      name: 'Budi Santoso',
      role: 'Mandor',
      department: 'Sipil',
      bloodType: 'O+',
      emergencyContact: '0811',
      helmetColor: 'Putih',
      avatarUrl: '',
      shiftStartTime: '08:00',
      shiftEndTime: '17:00',
      faceFeatureToken: 'tok1',
      active: true,
    },
    {
      id: 'w3',
      code: 'EMP-103',
      name: 'Cahyo Widodo',
      role: 'Helper',
      department: 'Sipil',
      bloodType: 'A-',
      emergencyContact: '0813',
      helmetColor: 'Kuning',
      avatarUrl: '',
      shiftStartTime: '08:00',
      shiftEndTime: '17:00',
      faceFeatureToken: 'tok3',
      active: true,
    },
  ];

  const records: AttendanceRecord[] = [
    {
      id: 'r1',
      workerId: 'w1',
      workerCode: 'EMP-101',
      workerName: 'Budi Santoso',
      department: 'Sipil',
      role: 'Mandor',
      date: '2026-11-12',
      checkInTime: '07:55:00',
      checkOutTime: '19:00:00',
      status: 'Hadir',
      lateMinutes: 0,
      overtimeMinutes: 120,
      overtimeHours: 2,
      productiveHours: 10,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 98,
      isOfflineSync: false,
      anomalyFlags: [],
    },
    {
      id: 'r2',
      workerId: 'w2',
      workerCode: 'EMP-102',
      workerName: 'Agus Pratama',
      department: 'Fabrikasi',
      role: 'Welder',
      date: '2026-11-12',
      checkInTime: '08:25:00',
      status: 'Terlambat',
      lateMinutes: 25,
      overtimeMinutes: 0,
      productiveHours: 7.5,
      verificationMethod: 'Manual_Admin',
      biometricMatchScore: 100,
      isOfflineSync: false,
      anomalyFlags: [],
    },
  ];

  const recap = buildDailyFieldRecap(records, workers, '2026-11-12');
  assert.equal(recap.totalWorkers, 3);
  assert.equal(recap.hadirCount, 2);
  assert.equal(recap.terlambatCount, 1);
  assert.equal(recap.lemburCount, 1);
  assert.equal(recap.alfaCount, 1);
  assert.equal(recap.rows[0].worker.code, 'EMP-101');
  assert.equal(recap.rows[0].verificationLabel, 'QR+Bio');
  assert.equal(recap.rows[1].verificationLabel, 'Manual');
  assert.equal(recap.rows[2].statusLabel, 'Alfa / Belum Scan');
});

test('hasWorkerPhoto returns false for empty or silhouette URL and true for real image', () => {
  assert.equal(hasWorkerPhoto(''), false);
  assert.equal(hasWorkerPhoto('   '), false);
  assert.equal(hasWorkerPhoto(undefined), false);
  assert.equal(hasWorkerPhoto(DEFAULT_SILHOUETTE_AVATAR), false);
  assert.equal(hasWorkerPhoto('https://example.com/foto.jpg'), true);
  assert.equal(hasWorkerPhoto('data:image/png;base64,abc123'), true);
});

test('resolveAdminAccess bootstraps first Google user and enforces admin whitelist + custom permissions', () => {
  // Bootstrap mode when adminAccounts is empty
  const bootstrap = resolveAdminAccess('Owner@Example.com', [], ROLE_PERMISSIONS);
  assert.equal(bootstrap.isAuthorized, true);
  assert.equal(bootstrap.isBootstrap, true);
  assert.equal(bootstrap.role, 'SUPER_ADMIN');
  assert.equal(bootstrap.permissions.canManageRoles, true);

  const admins: AdminAccount[] = [
    {
      id: 'adm-1',
      email: 'owner@example.com',
      name: 'Owner',
      role: 'SUPER_ADMIN',
      active: true,
      addedAt: '2026-11-17T00:00:00Z',
    },
    {
      id: 'adm-2',
      email: 'hr@example.com',
      name: 'HR Staff',
      role: 'HR_MANAGER',
      active: true,
      addedAt: '2026-11-17T00:00:00Z',
      customPermissions: { canManageRoles: true, canExportData: false },
    },
    {
      id: 'adm-3',
      email: 'inactive@example.com',
      name: 'Inactive Admin',
      role: 'SITE_OPERATOR',
      active: false,
      addedAt: '2026-11-17T00:00:00Z',
    },
  ];

  // Unregistered email rejected
  const unknown = resolveAdminAccess('stranger@example.com', admins, ROLE_PERMISSIONS);
  assert.equal(unknown.isAuthorized, false);
  assert.equal(unknown.reason, 'UNREGISTERED');

  // Inactive admin rejected
  const inactive = resolveAdminAccess('inactive@example.com', admins, ROLE_PERMISSIONS);
  assert.equal(inactive.isAuthorized, false);
  assert.equal(inactive.reason, 'INACTIVE');

  // Custom permission overrides merged with role defaults
  const hrAccess = resolveAdminAccess('HR@example.com', admins, ROLE_PERMISSIONS);
  assert.equal(hrAccess.isAuthorized, true);
  assert.equal(hrAccess.role, 'HR_MANAGER');
  assert.equal(hrAccess.permissions.canManageRoles, true);
  assert.equal(hrAccess.permissions.canExportData, false);
  assert.equal(hrAccess.permissions.canManageWorkers, true);
});

test('canModifyAdminAccount prevents removing or demoting the last active SUPER_ADMIN', () => {
  const oneSuperAdmin: AdminAccount[] = [
    {
      id: 'adm-1',
      email: 'owner@example.com',
      name: 'Owner',
      role: 'SUPER_ADMIN',
      active: true,
      addedAt: '2026-11-17T00:00:00Z',
    },
    {
      id: 'adm-2',
      email: 'hr@example.com',
      name: 'HR',
      role: 'HR_MANAGER',
      active: true,
      addedAt: '2026-11-17T00:00:00Z',
    },
  ];

  assert.equal(canModifyAdminAccount(oneSuperAdmin, 'adm-1', 'delete').allowed, false);
  assert.equal(canModifyAdminAccount(oneSuperAdmin, 'adm-1', 'deactivate').allowed, false);
  assert.equal(canModifyAdminAccount(oneSuperAdmin, 'adm-1', 'demote').allowed, false);
  assert.equal(canModifyAdminAccount(oneSuperAdmin, 'adm-2', 'delete').allowed, true);
});

test('parseWorkersFromSheetRows imports flexible columns and auto-generates EMP codes without forcing photos', () => {
  const rows = [
    {
      'Nama Lengkap': 'Slamet Riyadi',
      'Jabatan': 'Mandor Baja',
      'Divisi': 'Struktur & Baja',
      'Golongan Darah': 'A+',
      'Warna Helm': 'Putih',
      'Kontak Darurat': '08123456789',
      'Tarif Lembur/Jam': '35000',
    },
    {
      'Kode ID': 'EMP-205',
      'Nama': 'Darmawan',
      'Pekerjaan': 'Welder',
      'Departemen': 'Fabrikasi',
      'URL Foto': '',
    },
  ];

  const result = parseWorkersFromSheetRows(rows, []);
  assert.equal(result.imported.length, 2);
  assert.equal(result.skippedCount, 0);
  assert.equal(result.imported[0].code, 'EMP-101');
  assert.equal(result.imported[0].name, 'Slamet Riyadi');
  assert.equal(result.imported[0].helmetColor, 'Putih');
  assert.equal(result.imported[0].hourlyRate, undefined);
  assert.equal(result.imported[0].avatarUrl, '');
  assert.equal(result.imported[1].code, 'EMP-205');
});

test('calculateWorkedMinutes and formatCompactDuration compute start-to-end duration accurately', () => {
  assert.equal(calculateWorkedMinutes('07:55:00', '17:10:00'), 555);
  assert.equal(calculateWorkedMinutes('08:00', '08:00'), 0);
  assert.equal(calculateWorkedMinutes('08:00', undefined), 0);
  assert.equal(formatCompactDuration(555), '9j 15m');
  assert.equal(formatCompactDuration(480), '8j');
  assert.equal(formatCompactDuration(0), '-');
});

test('getIsoWeekDates and getMonthDates resolve exact calendar ranges', () => {
  const w47 = getIsoWeekDates('2026-W47');
  assert.equal(w47.startDate, '2026-11-16');
  assert.equal(w47.endDate, '2026-11-22');
  assert.equal(w47.dates.length, 7);

  const nov = getMonthDates('2026-11');
  assert.equal(nov.length, 30);
  assert.equal(nov[0], '2026-11-01');
  assert.equal(nov[29], '2026-11-30');
});

test('buildPeriodTimecardReport aggregates per-day check-in/out and total worked minutes across daily/weekly/monthly', () => {
  const workers: Worker[] = [
    {
      id: 'rw-1',
      code: 'EMP-101',
      name: 'Hendra Wijaya',
      role: 'Mandor Sipil',
      department: 'Sipil',
      bloodType: 'O+',
      emergencyContact: '0812',
      helmetColor: 'Putih',
      avatarUrl: '',
      shiftStartTime: '08:00',
      shiftEndTime: '17:00',
      faceFeatureToken: 'f1',
      active: true,
    },
  ];

  const records: AttendanceRecord[] = [
    {
      id: 'r-1',
      workerId: 'rw-1',
      workerCode: 'EMP-101',
      workerName: 'Hendra Wijaya',
      department: 'Sipil',
      role: 'Mandor Sipil',
      date: '2026-11-16',
      checkInTime: '07:55:00',
      checkOutTime: '17:10:00',
      status: 'Hadir',
      lateMinutes: 0,
      overtimeMinutes: 10,
      productiveHours: 8.2,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 95,
      isOfflineSync: false,
      anomalyFlags: [],
    },
    {
      id: 'r-2',
      workerId: 'rw-1',
      workerCode: 'EMP-101',
      workerName: 'Hendra Wijaya',
      department: 'Sipil',
      role: 'Mandor Sipil',
      date: '2026-11-17',
      checkInTime: '08:20:00',
      checkOutTime: '18:00:00',
      status: 'Terlambat',
      lateMinutes: 20,
      overtimeMinutes: 60,
      productiveHours: 8.7,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 93,
      isOfflineSync: false,
      anomalyFlags: [],
    },
  ];

  const weekly = buildPeriodTimecardReport({
    periodType: 'weekly',
    dateStr: '2026-11-17',
    weekStr: '2026-W47',
    monthStr: '2026-11',
    records,
    workers,
  });

  assert.equal(weekly.dates.length, 7);
  assert.equal(weekly.rows.length, 1);
  assert.equal(weekly.rows[0].presentDays, 2);
  assert.equal(weekly.rows[0].lateDays, 1);
  assert.equal(weekly.rows[0].dailyEntries['2026-11-16'].checkInTime, '07:55');
  assert.equal(weekly.rows[0].dailyEntries['2026-11-16'].checkOutTime, '17:10');
  assert.equal(weekly.rows[0].dailyEntries['2026-11-16'].workedMinutes, 555);
  assert.equal(weekly.rows[0].dailyEntries['2026-11-17'].workedMinutes, 580);
  assert.equal(weekly.rows[0].totalWorkedMinutes, 1135);
  assert.equal(weekly.rows[0].totalOvertimeMinutes, 70);
  assert.equal(weekly.rows[0].totalRegularMinutes, 1065);
  assert.equal(
    weekly.rows[0].totalRegularMinutes + weekly.rows[0].totalOvertimeMinutes,
    weekly.rows[0].totalWorkedMinutes
  );
  assert.equal(weekly.leaderGroups.length, 1);
  assert.equal(weekly.leaderGroups[0].groupName, 'Mandor');
  assert.equal(weekly.grandTotalRegularMinutes, 1065);
  assert.equal(weekly.grandTotalOvertimeMinutes, 70);
  assert.equal(weekly.grandTotalWorkedMinutes, 1135);
});

test('calculateDisciplineMetrics avoids JS floating-point noise on totalProductiveHours', () => {
  const makeRec = (id: string, hrs: number): AttendanceRecord => ({
    id,
    workerId: 'w1',
    workerCode: 'EMP-101',
    workerName: 'Tester',
    department: 'Sipil',
    role: 'Mandor',
    date: '2026-11-17',
    checkInTime: '08:00:00',
    status: 'Hadir',
    lateMinutes: 0,
    overtimeMinutes: 0,
    productiveHours: hrs,
    verificationMethod: 'QR+Biometrik',
    biometricMatchScore: 95,
    isOfflineSync: false,
    anomalyFlags: [],
  });

  // 0.1 + 0.2 in raw IEEE754 is 0.30000000000000004
  const metrics = calculateDisciplineMetrics([makeRec('1', 0.1), makeRec('2', 0.2)], 2);
  assert.equal(metrics.totalProductiveHours, 0.3);
});

test('buildPeriodTimecardReport separates workers into Mandor, Kepala Tukang, Supervisor / Staff with exact regular & overtime subtotals', () => {
  const workers: Worker[] = [
    {
      id: 'w-staff',
      code: 'EMP-103',
      name: 'Rizky',
      role: 'Petugas K3',
      department: 'HSE',
      bloodType: 'AB+',
      emergencyContact: '0813',
      helmetColor: 'Merah',
      avatarUrl: '',
      shiftStartTime: '08:00',
      shiftEndTime: '17:00',
      faceFeatureToken: 't3',
      active: true,
    },
    {
      id: 'w-tukang',
      code: 'EMP-102',
      name: 'Slamet',
      role: 'Welder 6G',
      department: 'Baja',
      bloodType: 'A+',
      emergencyContact: '0812',
      helmetColor: 'Kuning',
      avatarUrl: '',
      shiftStartTime: '08:00',
      shiftEndTime: '17:00',
      faceFeatureToken: 't2',
      active: true,
    },
    {
      id: 'w-mandor',
      code: 'EMP-101',
      name: 'Hendra',
      role: 'Mandor Sipil',
      department: 'Sipil',
      supervisorGroup: 'Mandor',
      bloodType: 'O+',
      emergencyContact: '0811',
      helmetColor: 'Putih',
      avatarUrl: '',
      shiftStartTime: '08:00',
      shiftEndTime: '17:00',
      faceFeatureToken: 't1',
      active: true,
    },
  ];

  const records: AttendanceRecord[] = [
    {
      id: 'r1',
      workerId: 'w-mandor',
      workerCode: 'EMP-101',
      workerName: 'Hendra',
      department: 'Sipil',
      role: 'Mandor Sipil',
      date: '2026-11-17',
      checkInTime: '08:00:00',
      checkOutTime: '18:00:00', // 600m span: 540m regular + 60m overtime
      status: 'Hadir',
      lateMinutes: 0,
      overtimeMinutes: 60,
      productiveHours: 9,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 95,
      isOfflineSync: false,
      anomalyFlags: [],
    },
    {
      id: 'r2',
      workerId: 'w-tukang',
      workerCode: 'EMP-102',
      workerName: 'Slamet',
      department: 'Baja',
      role: 'Welder 6G',
      date: '2026-11-17',
      checkInTime: '08:00:00',
      checkOutTime: '17:00:00', // 540m span: 540m regular + 0m overtime
      status: 'Hadir',
      lateMinutes: 0,
      overtimeMinutes: 0,
      productiveHours: 8,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 96,
      isOfflineSync: false,
      anomalyFlags: [],
    },
  ];

  const daily = buildPeriodTimecardReport({
    periodType: 'daily',
    dateStr: '2026-11-17',
    weekStr: '2026-W47',
    monthStr: '2026-11',
    records,
    workers,
  });

  assert.equal(resolveWorkerSupervisorGroup(workers[0]), 'Supervisor / Staff');
  assert.equal(resolveWorkerSupervisorGroup(workers[1]), 'Kepala Tukang');
  assert.equal(daily.leaderGroups.length, 3);
  assert.deepEqual(
    daily.leaderGroups.map((g) => g.groupName),
    ['Mandor', 'Kepala Tukang', 'Supervisor / Staff']
  );

  // Check Mandor subtotals
  assert.equal(daily.leaderGroups[0].subtotalRegularMinutes, 540);
  assert.equal(daily.leaderGroups[0].subtotalOvertimeMinutes, 60);
  assert.equal(daily.leaderGroups[0].subtotalWorkedMinutes, 600);

  // Check Grand Totals
  assert.equal(daily.grandTotalRegularMinutes, 1080);
  assert.equal(daily.grandTotalOvertimeMinutes, 60);
  assert.equal(daily.grandTotalWorkedMinutes, 1140);
});

test('evaluateLateAlerts triggers automatic dashboard alerts at configurable late threshold', () => {
  const baseWorker: Worker = {
    id: 'w1',
    code: 'EMP-101',
    name: 'Hendra',
    role: 'Mandor',
    department: 'Sipil',
    bloodType: 'O+',
    emergencyContact: '0812-3456-7890',
    helmetColor: 'Putih',
    avatarUrl: '',
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    faceFeatureToken: 'tok1',
    active: true,
  };
  const w2: Worker = { ...baseWorker, id: 'w2', code: 'EMP-102', name: 'Slamet' };
  const w3: Worker = { ...baseWorker, id: 'w3', code: 'EMP-103', name: 'Dedi' };

  const todayRecords: AttendanceRecord[] = [
    {
      id: 'r1',
      workerId: 'w1',
      workerCode: 'EMP-101',
      workerName: 'Hendra',
      department: 'Sipil',
      role: 'Mandor',
      date: '2026-11-17',
      checkInTime: '09:05:00', // 65 mins late (>= 60 threshold)
      status: 'Terlambat',
      lateMinutes: 65,
      overtimeMinutes: 0,
      productiveHours: 7,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 95,
      isOfflineSync: false,
      anomalyFlags: [],
    },
    {
      id: 'r2',
      workerId: 'w2',
      workerCode: 'EMP-102',
      workerName: 'Slamet',
      department: 'Sipil',
      role: 'Welder',
      date: '2026-11-17',
      checkInTime: '08:25:00', // 25 mins late (< 60 threshold)
      status: 'Terlambat',
      lateMinutes: 25,
      overtimeMinutes: 0,
      productiveHours: 8,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 95,
      isOfflineSync: false,
      anomalyFlags: [],
    },
  ];

  // Threshold 60 minutes (1 jam) at 09:15 -> alerts w1 (checked in 65m late) and w3 (not checked in, 75m overdue)
  const alerts1h = evaluateLateAlerts({
    workers: [baseWorker, w2, w3],
    todayRecords,
    thresholdMinutes: 60,
    currentTimeStr: '09:15',
  });

  assert.equal(alerts1h.length, 2);
  assert.equal(alerts1h[0].worker.id, 'w3');
  assert.equal(alerts1h[0].type, 'NOT_CHECKED_IN');
  assert.equal(alerts1h[0].lateMinutes, 75);
  assert.equal(alerts1h[1].worker.id, 'w1');
  assert.equal(alerts1h[1].type, 'CHECKED_IN_LATE');
  assert.equal(alerts1h[1].lateMinutes, 65);

  // Lower threshold to 20 minutes -> also catches w2!
  const alerts20m = evaluateLateAlerts({
    workers: [baseWorker, w2, w3],
    todayRecords,
    thresholdMinutes: 20,
    currentTimeStr: '09:15',
  });
  assert.equal(alerts20m.length, 3);
});

test('resolveDefaultHelmetColor enforces Kuning for Mandor and Putih for Staff/PM/Keuangan/QA/QC/Admin/Supervisor', () => {
  assert.equal(resolveDefaultHelmetColor('Mandor Sipil'), 'Kuning');
  assert.equal(resolveDefaultHelmetColor('Mandor Baja'), 'Kuning');
  assert.equal(resolveDefaultHelmetColor('Tukang Besi'), 'Kuning');

  const whiteRoles = [
    'Staff Proyek',
    'Staf Administrasi',
    'Project Manager',
    'Manajer Keuangan',
    'QA (Quality Assurance)',
    'QC (Quality Control)',
    'Admin Proyek',
    'Supervisor Lapangan',
  ];
  whiteRoles.forEach((role) => {
    assert.equal(resolveDefaultHelmetColor(role), 'Putih', `Expected Putih for ${role}`);
  });
});

test('resolveWorkerLeaderDisplay & extractLeaderOptions prioritize selectable leader names without duplicates', () => {
  const workers: Worker[] = [
    {
      id: 'w1',
      code: 'EMP-101',
      name: 'Hendra Wijaya',
      role: 'Mandor Sipil',
      department: 'Sipil',
      supervisorGroup: 'Mandor',
      leaderName: 'Hendra Wijaya',
      bloodType: 'O+',
      emergencyContact: '0811',
      helmetColor: 'Kuning',
      avatarUrl: '',
      shiftStartTime: '08:00',
      shiftEndTime: '17:00',
      faceFeatureToken: 't1',
      active: true,
    },
    {
      id: 'w2',
      code: 'EMP-102',
      name: 'Slamet Riyadi',
      role: 'Tukang Besi',
      department: 'Sipil',
      supervisorGroup: 'Kepala Tukang',
      leaderName: 'Hendra Wijaya',
      bloodType: 'A+',
      emergencyContact: '0812',
      helmetColor: 'Kuning',
      avatarUrl: '',
      shiftStartTime: '08:00',
      shiftEndTime: '17:00',
      faceFeatureToken: 't2',
      active: true,
    },
    {
      id: 'w3',
      code: 'EMP-103',
      name: 'Rizky Pratama',
      role: 'Supervisor Lapangan',
      department: 'QC',
      supervisorGroup: 'Supervisor / Staff',
      bloodType: 'B+',
      emergencyContact: '0813',
      helmetColor: 'Putih',
      avatarUrl: '',
      shiftStartTime: '08:00',
      shiftEndTime: '17:00',
      faceFeatureToken: 't3',
      active: true,
    },
  ];

  assert.equal(resolveWorkerLeaderDisplay(workers[1]), 'Hendra Wijaya');
  assert.equal(resolveWorkerLeaderDisplay(workers[2]), 'Supervisor / Staff');

  const options = extractLeaderOptions(workers, ['Pak Agus (PM)', 'Hendra Wijaya']);
  const names = options.map((o) => o.name);
  assert.ok(names.includes('Hendra Wijaya'));
  assert.ok(names.includes('Rizky Pratama'));
  assert.ok(names.includes('Pak Agus (PM)'));
  // Ensure deduplicated
  assert.equal(names.filter((n) => n === 'Hendra Wijaya').length, 1);
});

test('parseWorkersFromSheetRows auto-assigns Kuning for Mandor and Putih for white-helmet staff roles when Warna Helm is blank', () => {
  const rows = [
    {
      'Nama Lengkap': 'Pak Budi',
      'Jabatan': 'Mandor Sipil',
      'Divisi': 'Sipil',
      'Nama Ketua': 'Pak Budi',
    },
    {
      'Nama Lengkap': 'Ibu Sinta',
      'Jabatan': 'Manajer Keuangan',
      'Divisi': 'Keuangan',
    },
    {
      'Nama Lengkap': 'Mas Andi',
      'Jabatan': 'QC (Quality Control)',
      'Divisi': 'Quality Control',
    },
  ];

  const { imported } = parseWorkersFromSheetRows(rows, []);
  assert.equal(imported.length, 3);
  assert.equal(imported[0].helmetColor, 'Kuning');
  assert.equal(imported[0].leaderName, 'Pak Budi');
  assert.equal(imported[1].helmetColor, 'Putih');
  assert.equal(imported[2].helmetColor, 'Putih');
});

test('parseScannerInputToWorker parses JSON QR, plain code, noisy barcode-gun output, and manual name', () => {
  const workers: Worker[] = [
    {
      id: 'w-1',
      code: 'EMP-101',
      name: 'Hendra Wijaya',
      role: 'Mandor Sipil',
      department: 'Konstruksi Sipil',
      bloodType: 'O+',
      emergencyContact: '0812',
      helmetColor: 'Kuning',
      avatarUrl: '',
      shiftStartTime: '08:00',
      shiftEndTime: '17:00',
      faceFeatureToken: 'tok-1',
      active: true,
    },
  ];

  // Valid JSON QR payload from ID Card / Stiker Helm
  const jsonPayload = JSON.stringify({ code: 'EMP-101', id: 'w-1', name: 'Hendra Wijaya' });
  assert.equal(parseScannerInputToWorker(jsonPayload, workers)?.id, 'w-1');

  // Plain barcode / manual code
  assert.equal(parseScannerInputToWorker('emp-101', workers)?.id, 'w-1');

  // Resilient embedded EMP code when keyboard-wedge drops JSON quotes
  assert.equal(parseScannerInputToWorker('{code:EMP-101,id:w-1}', workers)?.id, 'w-1');

  // Manual name search
  assert.equal(parseScannerInputToWorker('Hendra', workers)?.id, 'w-1');

  // Unknown code
  assert.equal(parseScannerInputToWorker('EMP-999', workers), null);
});

test('buildDailyPrintSummary formats Indonesian date, filter summary, and clean PDF title', () => {
  const defaultSummary = buildDailyPrintSummary({
    dateStr: '2026-11-22',
    departmentFilter: 'ALL',
    statusFilter: 'ALL',
    searchQuery: '',
    totalRecordsCount: 5,
    filteredRecordsCount: 5,
  });
  assert.equal(defaultSummary.documentTitle, 'Ringkasan_Presensi_Harian_2026-11-22');
  assert.ok(defaultSummary.filterSummary.includes('Semua Divisi'));
  assert.ok(defaultSummary.filterSummary.includes('Semua Status'));
  assert.ok(defaultSummary.filterSummary.includes('5 dari 5'));

  const filteredSummary = buildDailyPrintSummary({
    dateStr: '2026-11-22',
    departmentFilter: 'Konstruksi Sipil',
    statusFilter: 'Terlambat',
    searchQuery: 'Hendra',
    totalRecordsCount: 10,
    filteredRecordsCount: 2,
  });
  assert.ok(filteredSummary.filterSummary.includes('Divisi: Konstruksi Sipil'));
  assert.ok(filteredSummary.filterSummary.includes('Status: Terlambat'));
  assert.ok(filteredSummary.filterSummary.includes('Pencarian: "Hendra"'));
  assert.ok(filteredSummary.filterSummary.includes('2 dari 10'));
});

test('expandDateRangeInclusive handles single-day, multi-day month crossing, and invalid ranges', () => {
  const single = expandDateRangeInclusive('2026-11-24', '2026-11-24');
  assert.equal(single.error, undefined);
  assert.deepEqual(single.dates, ['2026-11-24']);

  const multi = expandDateRangeInclusive('2026-11-29', '2026-12-02');
  assert.equal(multi.error, undefined);
  assert.deepEqual(multi.dates, ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']);

  const reversed = expandDateRangeInclusive('2026-11-26', '2026-11-24');
  assert.ok(reversed.error);
  assert.equal(reversed.dates.length, 0);

  const tooLong = expandDateRangeInclusive('2026-01-01', '2026-04-01', 30);
  assert.ok(tooLong.error);
});

test('buildAbsenceLeaveRecords validates reason and builds structured multi-day Cuti, Sakit, Izin, and Alfa records', () => {
  const worker: Worker = {
    id: 'w-leave-1',
    code: 'EMP-101',
    name: 'Hendra Wijaya',
    role: 'Mandor Sipil',
    department: 'Konstruksi Sipil',
    bloodType: 'O+',
    emergencyContact: '0812',
    helmetColor: 'Kuning',
    avatarUrl: '',
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    faceFeatureToken: 'tok-1',
    active: true,
  };

  // Blank reason rejected
  const invalid = buildAbsenceLeaveRecords({
    worker,
    status: 'Izin',
    category: 'Keperluan Keluarga',
    reason: '   ',
    startDate: '2026-11-24',
  });
  assert.ok(invalid.error);
  assert.equal(invalid.records.length, 0);

  // 3-day Cuti
  const cuti = buildAbsenceLeaveRecords({
    worker,
    status: 'Cuti',
    category: 'Cuti Tahunan',
    reason: 'Acara keluarga di luar kota',
    startDate: '2026-11-24',
    endDate: '2026-11-26',
    groupId: 'LEAVE-CUTI-TEST',
  });
  assert.equal(cuti.error, undefined);
  assert.equal(cuti.records.length, 3);
  assert.equal(cuti.records[0].date, '2026-11-24');
  assert.equal(cuti.records[2].date, '2026-11-26');
  assert.equal(cuti.records[0].leaveDurationDays, 3);
  assert.equal(cuti.records[0].absenceCategory, 'Cuti Tahunan');
  assert.equal(cuti.records[0].absenceReason, 'Acara keluarga di luar kota');
  assert.equal(cuti.records[0].checkInTime, '-');

  const cutiSummary = formatAbsenceReasonSummary(cuti.records[0]);
  assert.ok(cutiSummary.includes('[Cuti Tahunan]'));
  assert.ok(cutiSummary.includes('Acara keluarga di luar kota'));
  assert.ok(cutiSummary.includes('3 Hari'));

  // Sakit with doctor's note
  const sakit = buildAbsenceLeaveRecords({
    worker,
    status: 'Sakit',
    category: 'Demam / Flu / Tidak Enak Badan',
    reason: 'Demam 38.5C istirahat',
    startDate: '2026-11-27',
    hasDoctorNote: true,
    groupId: 'LEAVE-SAKIT-TEST',
    referenceTodayDate: '2026-11-27',
  });
  assert.equal(sakit.records.length, 1);
  assert.equal(sakit.records[0].hasDoctorNote, true);
  assert.ok(formatAbsenceReasonSummary(sakit.records[0]).includes('(Surat Dokter)'));

  // Group entries collapses the 3-day Cuti into 1 entry + keeps Sakit separate
  const grouped = groupAbsenceLeaveEntries([...cuti.records, ...sakit.records]);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].status, 'Sakit');
  assert.equal(grouped[1].status, 'Cuti');
  assert.equal(grouped[1].durationDays, 3);
  assert.equal(grouped[1].recordIds.length, 3);

  // Upsert replaces prior Alfa on same (workerId, date) without duplicating
  const alfa = buildAbsenceLeaveRecords({
    worker,
    status: 'Alfa',
    category: 'Belum Dapat Dihubungi',
    reason: 'Tidak masuk tanpa kabar',
    startDate: '2026-11-27',
    groupId: 'LEAVE-ALFA-TEST',
    referenceTodayDate: '2026-11-27',
  });
  const merged = upsertAttendanceRecords(alfa.records, sakit.records);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].status, 'Sakit');
});

test('purgeSeededDemoData removes seeded sample workers & fake attendance while preserving real production records', () => {
  const demoWorker: Worker = {
    id: 'rw-1',
    code: 'EMP-101',
    name: 'Hendra Wijaya',
    role: 'Mandor Sipil',
    department: 'Konstruksi Sipil',
    bloodType: 'O+',
    emergencyContact: '0812',
    helmetColor: 'Kuning',
    avatarUrl: '',
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    faceFeatureToken: 'tok',
    active: true,
  };
  const realWorker: Worker = {
    ...demoWorker,
    id: 'real-emp-99',
    code: 'EMP-201',
    name: 'Budi Hartono',
  };

  const fakeRecord: AttendanceRecord = {
    id: 'REC-20261124-EMP-101',
    workerId: 'rw-1',
    workerCode: 'EMP-101',
    workerName: 'Hendra Wijaya',
    department: 'Konstruksi Sipil',
    role: 'Mandor Sipil',
    date: '2026-11-24',
    checkInTime: '07:50:00',
    checkOutTime: '17:08:00',
    status: 'Hadir',
    lateMinutes: 0,
    overtimeMinutes: 0,
    productiveHours: 8,
    verificationMethod: 'QR+Biometrik',
    biometricMatchScore: 95,
    isOfflineSync: false,
    anomalyFlags: [],
    notes: 'Shift reguler sesuai jadwal',
  };

  const realRecord: AttendanceRecord = {
    ...fakeRecord,
    id: 'REC-20261124-9821',
    workerId: 'real-emp-99',
    workerCode: 'EMP-201',
    workerName: 'Budi Hartono',
    notes: 'Absen Masuk tepat waktu',
  };

  const cleaned = purgeSeededDemoData([demoWorker, realWorker], [fakeRecord, realRecord]);
  assert.equal(cleaned.removedWorkersCount, 1);
  assert.equal(cleaned.removedRecordsCount, 1);
  assert.equal(cleaned.workers.length, 1);
  assert.equal(cleaned.workers[0].id, 'real-emp-99');
  assert.equal(cleaned.records.length, 1);
  assert.equal(cleaned.records[0].id, 'REC-20261124-9821');
});

test('calculateDisciplineMetrics returns 0% when unscanned and penalizes absent expected workers', () => {
  const emptyMetrics = calculateDisciplineMetrics([], 10);
  assert.equal(emptyMetrics.punctualityRate, 0);
  assert.equal(emptyMetrics.disciplineScore, 0);
  assert.equal(emptyMetrics.totalAbsent, 10);

  const singleOnTime: AttendanceRecord = {
    id: 'rec-1',
    workerId: 'w-1',
    workerCode: 'EMP-001',
    workerName: 'Andi',
    department: 'Sipil',
    role: 'Tukang',
    date: '2026-11-24',
    checkInTime: '07:55:00',
    checkOutTime: '17:00:00',
    status: 'Hadir',
    lateMinutes: 0,
    overtimeMinutes: 0,
    productiveHours: 8,
    verificationMethod: 'QR+Biometrik',
    biometricMatchScore: 98,
    isOfflineSync: false,
    anomalyFlags: [],
    recordedBy: 'Admin Budi',
  };

  // 1 on-time out of 5 expected workers => 20% punctuality (not 100%)
  const partialMetrics = calculateDisciplineMetrics([singleOnTime], 5);
  assert.equal(partialMetrics.totalPresent, 1);
  assert.equal(partialMetrics.totalOnTime, 1);
  assert.equal(partialMetrics.punctualityRate, 20);
  assert.equal(partialMetrics.totalAbsent, 4);
});

test('getPdfNonPresentStatusText maps absence and leave labels cleanly for PDF cells', () => {
  assert.equal(getPdfNonPresentStatusText('Izin'), 'Izin');
  assert.equal(getPdfNonPresentStatusText('Sakit'), 'Sakit');
  assert.equal(getPdfNonPresentStatusText('Cuti'), 'Cuti');
  assert.equal(getPdfNonPresentStatusText('Alfa'), 'Absen');
  assert.equal(getPdfNonPresentStatusText('Alfa / Belum'), 'Absen');
  assert.equal(getPdfNonPresentStatusText('-'), 'Absen');
  assert.equal(getPdfNonPresentStatusText(undefined), 'Absen');
});

test('parseWorkersFromSheetRows extracts personalPhone and emergencyContact separately', () => {
  const { imported } = parseWorkersFromSheetRows(
    [
      {
        'Kode ID': 'EMP-501',
        'Nama Lengkap': 'Slamet Riyadi',
        'Jabatan': 'Teknisi Listrik',
        'Divisi': 'MEP',
        'Nomor Pribadi': '0811-2233-4455',
        'Nomor Darurat': '0819-8877-6655 (Istri)',
      },
    ],
    []
  );
  assert.equal(imported.length, 1);
  assert.equal(imported[0].personalPhone, '0811-2233-4455');
  assert.equal(imported[0].emergencyContact, '0819-8877-6655 (Istri)');
});

test('buildPeriodTimecardReport groups by department, omits times for Sakit/Izin/Cuti, and preserves recordedBy', () => {
  const workers: Worker[] = [
    {
      id: 'w-a',
      code: 'EMP-10',
      name: 'Budi',
      role: 'Teknisi',
      department: 'MEP',
      bloodType: 'O',
      personalPhone: '081211112222',
      emergencyContact: '081233334444',
      helmetColor: 'Biru',
      avatarUrl: '',
      shiftStartTime: '08:00',
      shiftEndTime: '17:00',
      faceFeatureToken: 'tok-a',
      active: true,
    },
    {
      id: 'w-b',
      code: 'EMP-11',
      name: 'Candra',
      role: 'Tukang',
      department: 'Sipil',
      bloodType: '',
      emergencyContact: '081255556666',
      helmetColor: 'Kuning',
      avatarUrl: '',
      shiftStartTime: '08:00',
      shiftEndTime: '17:00',
      faceFeatureToken: 'tok-b',
      active: true,
    },
  ];

  const { records: sakitRecords } = buildAbsenceLeaveRecords({
    worker: workers[1],
    status: 'Sakit',
    category: 'Demam / Flu',
    reason: 'Demam tinggi',
    startDate: '2026-11-24',
    recordedBy: 'Admin Personalia Rina',
  });
  assert.equal(sakitRecords[0].recordedBy, 'Admin Personalia Rina');

  const presentRecord: AttendanceRecord = {
    id: 'rec-a',
    workerId: 'w-a',
    workerCode: 'EMP-10',
    workerName: 'Budi',
    department: 'MEP',
    role: 'Teknisi',
    date: '2026-11-24',
    checkInTime: '07:50:00',
    checkOutTime: '17:05:00',
    status: 'Hadir',
    lateMinutes: 0,
    overtimeMinutes: 5,
    productiveHours: 8,
    verificationMethod: 'QR+Biometrik',
    biometricMatchScore: 100,
    isOfflineSync: false,
    anomalyFlags: [],
    recordedBy: 'Admin Dedi',
  };

  const report = buildPeriodTimecardReport({
    periodType: 'daily',
    dateStr: '2026-11-24',
    weekStr: '2026-W48',
    monthStr: '2026-11',
    records: [presentRecord, ...sakitRecords],
    workers,
  });

  assert.equal(report.departmentGroups.length, 2);
  assert.equal(report.departmentGroups[0].groupName, 'MEP');
  assert.equal(report.departmentGroups[1].groupName, 'Sipil');

  const budiEntry = report.departmentGroups[0].rows[0].dailyEntries['2026-11-24'];
  assert.equal(budiEntry.checkInTime, '07:50');
  assert.equal(budiEntry.recordedBy, 'Admin Dedi');

  const candraEntry = report.departmentGroups[1].rows[0].dailyEntries['2026-11-24'];
  assert.equal(candraEntry.statusLabel, 'Sakit');
  assert.equal(candraEntry.checkInTime, undefined);
  assert.equal(candraEntry.checkOutTime, undefined);
  assert.equal(candraEntry.recordedBy, 'Admin Personalia Rina');
});

test('buildAbsenceLeaveRecords and groupAbsenceLeaveEntries support Cuti Lainnya, Sakit proof attachment, and recordedBy', () => {
  assert.ok(ABSENCE_CATEGORY_PRESETS.Cuti.includes('Cuti Lainnya'));

  const worker: Worker = {
    id: 'w-proof',
    code: 'EMP-202',
    name: 'Rahmat Hidayat',
    role: 'Welder',
    department: 'Fabrikasi Baja',
    bloodType: 'B+',
    personalPhone: '081355557777',
    emergencyContact: '081399990000',
    helmetColor: 'Kuning',
    avatarUrl: '',
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    faceFeatureToken: 'tok-proof',
    active: true,
  };

  const { records: sickWithPdf } = buildAbsenceLeaveRecords({
    worker,
    status: 'Sakit',
    category: 'Rawat Jalan (Surat Dokter)',
    reason: 'Radang tenggorokan, istirahat 2 hari',
    startDate: '2026-11-24',
    endDate: '2026-11-25',
    hasDoctorNote: false,
    attachmentDataUrl: 'data:application/pdf;base64,JVBERi0xLjQK',
    attachmentFileName: 'surat-sakit-rahmat.pdf',
    attachmentMimeType: 'application/pdf',
    recordedBy: 'Admin Personalia Dewi',
    groupId: 'GRP-SAKIT-PDF',
  });

  assert.equal(sickWithPdf.length, 2);
  assert.equal(sickWithPdf[0].hasDoctorNote, true);
  assert.equal(sickWithPdf[0].attachmentFileName, 'surat-sakit-rahmat.pdf');
  assert.equal(sickWithPdf[0].recordedBy, 'Admin Personalia Dewi');

  const grouped = groupAbsenceLeaveEntries(sickWithPdf);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].recordedBy, 'Admin Personalia Dewi');
  assert.equal(grouped[0].attachmentFileName, 'surat-sakit-rahmat.pdf');
  assert.equal(grouped[0].attachmentMimeType, 'application/pdf');
  assert.equal(grouped[0].durationDays, 2);
});

test('future dates cannot be marked Absen (Alfa) or shown as Absen in daily/weekly/monthly timecard reports', () => {
  const worker: Worker = {
    id: 'w-future',
    code: 'EMP-301',
    name: 'Andi Saputra',
    role: 'Tukang Sipil',
    department: 'Konstruksi Sipil',
    bloodType: 'O+',
    emergencyContact: '081200001111',
    helmetColor: 'Kuning',
    avatarUrl: '',
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    faceFeatureToken: 'tok-future',
    active: true,
  };

  // Alfa on a future date must be rejected
  const futureAlfa = buildAbsenceLeaveRecords({
    worker,
    status: 'Alfa',
    category: 'Tanpa Keterangan',
    reason: 'Tes masa depan',
    startDate: '2026-11-26',
    referenceTodayDate: '2026-11-24',
  });
  assert.ok(futureAlfa.error);
  assert.equal(futureAlfa.records.length, 0);

  // Sakit starting on a future date must be rejected
  const futureSakit = buildAbsenceLeaveRecords({
    worker,
    status: 'Sakit',
    category: 'Demam / Flu',
    reason: 'Tes sakit masa depan',
    startDate: '2026-11-25',
    referenceTodayDate: '2026-11-24',
  });
  assert.ok(futureSakit.error);
  assert.equal(futureSakit.records.length, 0);

  // Scheduled future Cuti and Izin remain allowed
  const futureCuti = buildAbsenceLeaveRecords({
    worker,
    status: 'Cuti',
    category: 'Cuti Tahunan',
    reason: 'Cuti terencana minggu depan',
    startDate: '2026-11-28',
    endDate: '2026-11-29',
    referenceTodayDate: '2026-11-24',
  });
  assert.equal(futureCuti.error, undefined);
  assert.equal(futureCuti.records.length, 2);

  // Timecard report marks future empty dates as 'Belum Tanggalnya' -> '-' in PDF, never 'Absen'
  const weeklyReport = buildPeriodTimecardReport({
    periodType: 'weekly',
    dateStr: '2026-11-24',
    weekStr: '2026-W48', // 2026-11-23 .. 2026-11-29
    monthStr: '2026-11',
    records: futureCuti.records,
    workers: [worker],
    referenceTodayDate: '2026-11-24',
  });
  const row = weeklyReport.rows[0];
  assert.equal(row.dailyEntries['2026-11-23'].statusLabel, '-');
  assert.equal(getPdfNonPresentStatusText(row.dailyEntries['2026-11-23'].statusLabel), 'Absen');
  assert.equal(row.dailyEntries['2026-11-25'].statusLabel, 'Belum Tanggalnya');
  assert.equal(getPdfNonPresentStatusText(row.dailyEntries['2026-11-25'].statusLabel), '-');
  assert.equal(row.dailyEntries['2026-11-28'].statusLabel, 'Cuti');
  assert.equal(getPdfNonPresentStatusText(row.dailyEntries['2026-11-28'].statusLabel), 'Cuti');
});

test('evaluateMissingCheckOutAlerts flags only workers clocked in strictly > 12 hours without check-out', () => {
  const mkWorker = (id: string, code: string, name: string): Worker => ({
    id,
    code,
    name,
    role: 'Teknisi',
    department: 'MEP',
    bloodType: 'O+',
    emergencyContact: '0812000000',
    helmetColor: 'Kuning',
    avatarUrl: '',
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    faceFeatureToken: `tok-${id}`,
    active: true,
  });

  const w1 = mkWorker('w-over-same-day', 'EMP-401', 'Budi Santoso');
  const w2 = mkWorker('w-exact-12h', 'EMP-402', 'Candra Wijaya');
  const w3 = mkWorker('w-checked-out', 'EMP-403', 'Dedi Pratama');
  const w4 = mkWorker('w-prior-day', 'EMP-404', 'Eko Saputra');
  const w5 = mkWorker('w-sakit', 'EMP-405', 'Fajar Nugroho');

  // Reference "now": 2026-11-24 20:00:00 local time
  const now = new Date(2026, 10, 24, 20, 0, 0);

  const records: AttendanceRecord[] = [
    {
      // 13h 15m elapsed (> 12h) -> MUST FLAG
      id: 'rec-over-same-day',
      workerId: w1.id,
      workerCode: w1.code,
      workerName: w1.name,
      department: w1.department,
      role: w1.role,
      date: '2026-11-24',
      checkInTime: '06:45:00',
      status: 'Hadir',
      lateMinutes: 0,
      overtimeMinutes: 0,
      productiveHours: 0,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 98,
      anomalyFlags: [],
      isOfflineSync: false,
    },
    {
      // Exactly 12h 00m (720 min) -> NOT flagged (strictly > 12h)
      id: 'rec-exact-12h',
      workerId: w2.id,
      workerCode: w2.code,
      workerName: w2.name,
      department: w2.department,
      role: w2.role,
      date: '2026-11-24',
      checkInTime: '08:00:00',
      status: 'Hadir',
      lateMinutes: 0,
      overtimeMinutes: 0,
      productiveHours: 0,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 97,
      anomalyFlags: [],
      isOfflineSync: false,
    },
    {
      // Checked in 14h ago, BUT already checked out -> NOT flagged
      id: 'rec-checked-out',
      workerId: w3.id,
      workerCode: w3.code,
      workerName: w3.name,
      department: w3.department,
      role: w3.role,
      date: '2026-11-24',
      checkInTime: '06:00:00',
      checkOutTime: '19:30:00',
      status: 'Lembur',
      lateMinutes: 0,
      overtimeMinutes: 150,
      productiveHours: 13.5,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 96,
      anomalyFlags: [],
      isOfflineSync: false,
    },
    {
      // Overnight / prior-day check-in (yesterday 19:00 -> 25h elapsed) -> MUST FLAG first
      id: 'rec-prior-day',
      workerId: w4.id,
      workerCode: w4.code,
      workerName: w4.name,
      department: w4.department,
      role: w4.role,
      date: '2026-11-23',
      checkInTime: '19:00:00',
      status: 'Hadir',
      lateMinutes: 0,
      overtimeMinutes: 0,
      productiveHours: 0,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 95,
      anomalyFlags: [],
      isOfflineSync: false,
    },
    {
      // Non-present Sakit record from yesterday -> NEVER flagged
      id: 'rec-sakit',
      workerId: w5.id,
      workerCode: w5.code,
      workerName: w5.name,
      department: w5.department,
      role: w5.role,
      date: '2026-11-23',
      checkInTime: '-',
      status: 'Sakit',
      lateMinutes: 0,
      overtimeMinutes: 0,
      productiveHours: 0,
      verificationMethod: 'Manual_Admin',
      biometricMatchScore: 100,
      anomalyFlags: [],
      isOfflineSync: false,
    },
  ];

  const alerts = evaluateMissingCheckOutAlerts({
    records,
    workers: [w1, w2, w3, w4, w5],
    now,
  });

  assert.equal(alerts.length, 2);
  // Longest elapsed first (prior day 25h = 1500m)
  assert.equal(alerts[0].record.id, 'rec-prior-day');
  assert.equal(alerts[0].elapsedMinutes, 1500);
  assert.equal(alerts[0].overThresholdMinutes, 780);
  assert.equal(alerts[0].isPriorDay, true);
  assert.equal(alerts[0].worker?.id, w4.id);

  // Second: same-day 13h 15m = 795m
  assert.equal(alerts[1].record.id, 'rec-over-same-day');
  assert.equal(alerts[1].elapsedMinutes, 795);
  assert.equal(alerts[1].overThresholdMinutes, 75);
  assert.equal(alerts[1].isPriorDay, false);
  assert.equal(alerts[1].worker?.id, w1.id);
});

test('sanitizeForFirestore recursively removes undefined fields while preserving falsy primitives', () => {
  const adminDraft: AdminAccount = {
    id: 'adm-123',
    email: 'islamdarmawan02@gmail.com',
    name: 'Islam Darmawan',
    role: 'HR_MANAGER',
    active: true,
    addedAt: '2026-11-24T10:00:00.000Z',
    addedBy: 'tjilam02@gmail.com',
    customPermissions: undefined,
    inviteSentAt: undefined,
  };

  const sanitized = sanitizeForFirestore(adminDraft);
  assert.equal('customPermissions' in sanitized, false);
  assert.equal('inviteSentAt' in sanitized, false);
  assert.equal(sanitized.email, 'islamdarmawan02@gmail.com');
  assert.equal(sanitized.active, true);

  const nested = sanitizeForFirestore({
    flag: false,
    count: 0,
    empty: '',
    nullable: null,
    dropMe: undefined,
    child: {
      keep: 'ok',
      remove: undefined,
    },
    arr: ['a', undefined, { x: 1, y: undefined }],
  });

  assert.equal(nested.flag, false);
  assert.equal(nested.count, 0);
  assert.equal(nested.empty, '');
  assert.equal(nested.nullable, null);
  assert.equal('dropMe' in nested, false);
  assert.equal('remove' in nested.child, false);
  assert.equal(nested.arr.length, 2);
  assert.equal('y' in (nested.arr[1] as Record<string, unknown>), false);
});

test('buildAdminInviteEmail composes escaped HTML email, plain text, and mailto link with app URL', () => {
  const invite = buildAdminInviteEmail({
    adminAccount: {
      id: 'adm-2',
      email: ' IslamDarmawan02@Gmail.com ',
      name: 'Islam <Admin>',
      role: 'HR_MANAGER',
      active: true,
      addedAt: '2026-11-24T10:00:00.000Z',
    },
    companyName: 'PT Konstruksi Jaya',
    appUrl: 'https://example.app/',
    roleLabel: 'HR Manager (Personalia)',
    invitedByName: 'Muh. Islam',
    invitedByEmail: 'tjilam02@gmail.com',
  });

  assert.equal(invite.toEmail, 'islamdarmawan02@gmail.com');
  assert.match(invite.subject, /Undangan Akses Admin/);
  assert.match(invite.subject, /PT Konstruksi Jaya/);
  assert.match(invite.plainText, /https:\/\/example\.app\//);
  assert.match(invite.plainText, /islamdarmawan02@gmail\.com/);
  assert.match(invite.htmlBody, /Islam &lt;Admin&gt;/);
  assert.match(invite.htmlBody, /href="https:\/\/example\.app\/"/);
  assert.equal(invite.mailtoUrl.startsWith('mailto:islamdarmawan02%40gmail.com?subject='), true);
});

test('primary owner tjilam02@gmail.com is permanently guaranteed Super Admin access and protected from lockout', () => {
  assert.equal(isOwnerSuperAdminEmail('TJILAM02@GMAIL.COM'), true);
  assert.equal(isOwnerSuperAdminEmail('other@gmail.com'), false);

  // Even when Firestore only contains another user, owner still has full SUPER_ADMIN access
  const otherOnly: AdminAccount[] = [
    {
      id: 'adm-other',
      email: 'islamdarmawan02@gmail.com',
      name: 'Islam',
      role: 'SUPER_ADMIN',
      active: true,
      addedAt: '2026-11-24T00:00:00.000Z',
    },
  ];
  const brokenMatrix = {
    ...ROLE_PERMISSIONS,
    SUPER_ADMIN: { ...ROLE_PERMISSIONS.SUPER_ADMIN, canManageRoles: false },
  };

  const ownerAccess = resolveAdminAccess('tjilam02@gmail.com', otherOnly, brokenMatrix);
  assert.equal(ownerAccess.isAuthorized, true);
  assert.equal(ownerAccess.role, 'SUPER_ADMIN');
  assert.equal(ownerAccess.permissions.canManageRoles, true);
  assert.equal(ownerAccess.permissions.canManageWorkers, true);

  // Even if owner record was mistakenly marked inactive & SITE_OPERATOR, owner is still authorized
  const corruptedList: AdminAccount[] = [
    ...otherOnly,
    {
      id: 'adm-owner-corrupted',
      email: 'tjilam02@gmail.com',
      name: 'Owner',
      role: 'SITE_OPERATOR',
      active: false,
      addedAt: '2026-11-24T00:00:00.000Z',
    },
  ];
  const recoveredAccess = resolveAdminAccess('tjilam02@gmail.com', corruptedList, brokenMatrix);
  assert.equal(recoveredAccess.isAuthorized, true);
  assert.equal(recoveredAccess.role, 'SUPER_ADMIN');
  assert.equal(recoveredAccess.permissions.canManageRoles, true);

  // ensureOwnerAdminAccount repairs corrupted owner account in place without duplicating
  const repaired = ensureOwnerAdminAccount(corruptedList);
  assert.equal(repaired.changed, true);
  assert.equal(repaired.accounts.length, 2);
  assert.equal(repaired.ownerAccount.role, 'SUPER_ADMIN');
  assert.equal(repaired.ownerAccount.active, true);

  // Owner cannot be deleted, deactivated, or demoted even when another SUPER_ADMIN exists
  assert.equal(canModifyAdminAccount(repaired.accounts, repaired.ownerAccount.id, 'delete').allowed, false);
  assert.equal(canModifyAdminAccount(repaired.accounts, repaired.ownerAccount.id, 'deactivate').allowed, false);
  assert.equal(canModifyAdminAccount(repaired.accounts, repaired.ownerAccount.id, 'demote').allowed, false);
});



