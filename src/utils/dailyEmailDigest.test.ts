import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DAILY_EMAIL_DIGEST_CONFIG,
  appendDeliveryLog,
  buildDailyEmailAppsScript,
  buildPreviousDayAttendanceDigest,
  buildWebhookDigestPayload,
  composeDailyDigestEmail,
  evaluateAutoSendEligibility,
  evaluateDailyDigestSchedule,
  formatIndonesianFullDate,
  getYesterdayDateStr,
  isValidHttpsWebhookUrl,
  parseEmailInputList,
  resolveDigestRecipients,
  sanitizeAutoSendCountdown,
  sanitizeScheduleTime,
} from './dailyEmailDigest';
import { AdminAccount, AttendanceRecord, CompanyProfile, Worker } from './attendanceLogic';

const sampleWorkers: Worker[] = [
  {
    id: 'w1',
    code: 'WRK-001',
    name: 'Budi Santoso',
    role: 'Welder',
    department: 'Fabrikasi',
    bloodType: 'O',
    emergencyContact: '08123456789',
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    hourlyRate: 50000,
    helmetColor: 'Kuning',
    avatarUrl: '',
    faceFeatureToken: 'tok-1',
    active: true,
  },
  {
    id: 'w2',
    code: 'WRK-002',
    name: 'Agus <script>alert(1)</script>',
    role: 'Helper',
    department: 'Sipil',
    bloodType: 'A',
    emergencyContact: '08123456780',
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    hourlyRate: 40000,
    helmetColor: 'Kuning',
    avatarUrl: '',
    faceFeatureToken: 'tok-2',
    active: true,
  },
  {
    id: 'w3',
    code: 'WRK-003',
    name: 'Citra Dewi',
    role: 'HSE Officer',
    department: 'K3',
    bloodType: 'B',
    emergencyContact: '08123456781',
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    hourlyRate: 60000,
    helmetColor: 'Merah',
    avatarUrl: '',
    faceFeatureToken: 'tok-3',
    active: true,
  },
  {
    id: 'w4',
    code: 'WRK-004',
    name: 'Dedi Pratama',
    role: 'Operator Crane',
    department: 'Logistik',
    bloodType: 'AB',
    emergencyContact: '08123456782',
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    hourlyRate: 55000,
    helmetColor: 'Biru',
    avatarUrl: '',
    faceFeatureToken: 'tok-4',
    active: true,
  },
  {
    id: 'w5-inactive',
    code: 'WRK-005',
    name: 'Eko Nonaktif',
    role: 'Helper',
    department: 'Sipil',
    bloodType: 'O',
    emergencyContact: '08123456783',
    shiftStartTime: '08:00',
    shiftEndTime: '17:00',
    hourlyRate: 40000,
    helmetColor: 'Kuning',
    avatarUrl: '',
    faceFeatureToken: 'tok-5',
    active: false,
  },
];

const sampleCompany: CompanyProfile = {
  name: 'PT Rekayasa Konstruksi',
  subTitle: 'Divisi Infrastruktur',
  address: 'Cikarang',
  hotline: '021-12345',
  geofence: {
    lat: -6.2088,
    lng: 106.8456,
    radiusMeters: 200,
    locationName: 'Gerbang Utama Site A',
    strictEnforcement: true,
  },
};

test('getYesterdayDateStr handles normal days, month boundaries, and year boundaries', () => {
  assert.equal(getYesterdayDateStr(new Date(2026, 10, 27, 9, 0, 0)), '2026-11-26');
  assert.equal(getYesterdayDateStr(new Date(2026, 2, 1, 8, 0, 0)), '2026-02-28');
  assert.equal(getYesterdayDateStr(new Date(2024, 2, 1, 8, 0, 0)), '2024-02-29');
  assert.equal(getYesterdayDateStr(new Date(2026, 0, 1, 7, 30, 0)), '2025-12-31');
  assert.equal(formatIndonesianFullDate('2026-11-26'), 'Kamis, 26 November 2026');
});

test('buildPreviousDayAttendanceDigest classifies on-time, late, absent, and excused workers accurately', () => {
  const records: AttendanceRecord[] = [
    {
      id: 'rec-1',
      workerId: 'w1',
      workerCode: 'WRK-001',
      workerName: 'Budi Santoso',
      department: 'Fabrikasi',
      role: 'Welder',
      date: '2026-11-26',
      checkInTime: '07:52:00',
      status: 'Hadir',
      lateMinutes: 0,
      overtimeMinutes: 0,
      productiveHours: 8,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 98,
      latitude: -6.2088,
      longitude: 106.8456,
      isOfflineSync: false,
      anomalyFlags: [],
    },
    {
      id: 'rec-2',
      workerId: 'w2',
      workerCode: 'WRK-002',
      workerName: 'Agus <script>alert(1)</script>',
      department: 'Sipil',
      role: 'Helper',
      date: '2026-11-26',
      checkInTime: '08:35:00',
      status: 'Terlambat',
      lateMinutes: 25,
      overtimeMinutes: 0,
      productiveHours: 7.5,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 95,
      latitude: -6.2088,
      longitude: 106.8456,
      isOfflineSync: false,
      anomalyFlags: [],
    },
    {
      id: 'rec-3',
      workerId: 'w3',
      workerCode: 'WRK-003',
      workerName: 'Citra Dewi',
      department: 'K3',
      role: 'HSE Officer',
      date: '2026-11-26',
      checkInTime: '-',
      status: 'Sakit',
      lateMinutes: 0,
      overtimeMinutes: 0,
      productiveHours: 0,
      verificationMethod: 'Manual_Admin',
      biometricMatchScore: 0,
      latitude: -6.2088,
      longitude: 106.8456,
      isOfflineSync: false,
      anomalyFlags: [],
    },
    // Different day record must be ignored
    {
      id: 'rec-today',
      workerId: 'w4',
      workerCode: 'WRK-004',
      workerName: 'Dedi Pratama',
      department: 'Logistik',
      role: 'Operator Crane',
      date: '2026-11-27',
      checkInTime: '07:50:00',
      status: 'Hadir',
      lateMinutes: 0,
      overtimeMinutes: 0,
      productiveHours: 0,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 96,
      latitude: -6.2088,
      longitude: 106.8456,
      isOfflineSync: false,
      anomalyFlags: [],
    },
  ];

  const report = buildPreviousDayAttendanceDigest(sampleWorkers, records, '2026-11-26');
  assert.equal(report.totalWorkers, 4);
  assert.equal(report.onTimeWorkers.length, 1);
  assert.equal(report.lateWorkers.length, 1);
  assert.equal(report.lateWorkers[0].worker.id, 'w2');
  assert.equal(report.lateWorkers[0].lateMinutes, 25);
  assert.equal(report.excusedWorkers.length, 1);
  assert.equal(report.excusedWorkers[0].worker.id, 'w3');
  assert.equal(report.absentWorkers.length, 1);
  assert.equal(report.absentWorkers[0].id, 'w4');
  assert.equal(report.hasIssues, true);
});

test('evaluateDailyDigestSchedule enforces schedule time, dedup sent date, snooze, and sunday/zero-issue rules', () => {
  const reportWithIssues = buildPreviousDayAttendanceDigest(sampleWorkers, [], '2026-11-26');

  // Before 07:30 -> not due
  const before = evaluateDailyDigestSchedule({
    config: { ...DEFAULT_DAILY_EMAIL_DIGEST_CONFIG, scheduleTime: '07:30' },
    now: new Date(2026, 10, 27, 7, 15, 0),
    report: reportWithIssues,
  });
  assert.equal(before.isDue, false);
  assert.equal(before.reason, 'BEFORE_SCHEDULE_TIME');

  // At/after 07:30 -> due now
  const due = evaluateDailyDigestSchedule({
    config: { ...DEFAULT_DAILY_EMAIL_DIGEST_CONFIG, scheduleTime: '07:30' },
    now: new Date(2026, 10, 27, 7, 30, 0),
    report: reportWithIssues,
  });
  assert.equal(due.isDue, true);
  assert.equal(due.reason, 'DUE_NOW');

  // Already sent for 2026-11-26 -> never duplicate
  const alreadySent = evaluateDailyDigestSchedule({
    config: { ...DEFAULT_DAILY_EMAIL_DIGEST_CONFIG, lastSentReportDate: '2026-11-26' },
    now: new Date(2026, 10, 27, 9, 0, 0),
    report: reportWithIssues,
  });
  assert.equal(alreadySent.isDue, false);
  assert.equal(alreadySent.reason, 'ALREADY_SENT');

  // Snoozed for today -> not due
  const snoozed = evaluateDailyDigestSchedule({
    config: { ...DEFAULT_DAILY_EMAIL_DIGEST_CONFIG, lastSnoozedForDate: '2026-11-26' },
    now: new Date(2026, 10, 27, 9, 0, 0),
    report: reportWithIssues,
  });
  assert.equal(snoozed.isDue, false);
  assert.equal(snoozed.reason, 'SNOOZED_TODAY');

  // Skip Sunday (2026-11-22 is Sunday)
  const sundayReport = buildPreviousDayAttendanceDigest(sampleWorkers, [], '2026-11-22');
  const skippedSun = evaluateDailyDigestSchedule({
    config: { ...DEFAULT_DAILY_EMAIL_DIGEST_CONFIG, skipSundays: true },
    now: new Date(2026, 10, 23, 8, 0, 0),
    report: sundayReport,
  });
  assert.equal(skippedSun.isDue, false);
  assert.equal(skippedSun.reason, 'SKIPPED_SUNDAY');
});

test('resolveDigestRecipients merges active admins and extra emails while deduplicating and filtering invalid', () => {
  const admins: AdminAccount[] = [
    {
      id: 'a1',
      email: 'tjilam02@gmail.com',
      name: 'Owner',
      role: 'SUPER_ADMIN',
      active: true,
      addedAt: '2026-01-01',
    },
    {
      id: 'a2',
      email: 'hrd@company.co.id',
      name: 'HR',
      role: 'HR_MANAGER',
      active: true,
      addedAt: '2026-01-01',
    },
    {
      id: 'a3',
      email: 'inactive@company.co.id',
      name: 'Old Admin',
      role: 'HR_MANAGER',
      active: false,
      addedAt: '2026-01-01',
    },
    {
      id: 'a4',
      email: 'kiosk@company.co.id',
      name: 'Operator',
      role: 'SITE_OPERATOR',
      active: true,
      addedAt: '2026-01-01',
    },
  ];

  const emails = resolveDigestRecipients(
    {
      ...DEFAULT_DAILY_EMAIL_DIGEST_CONFIG,
      extraEmails: ['HRD@company.co.id', 'direktur@company.co.id', 'not-an-email'],
    },
    admins
  );
  assert.deepEqual(emails, [
    'tjilam02@gmail.com',
    'hrd@company.co.id',
    'direktur@company.co.id',
  ]);
});

test('composeDailyDigestEmail escapes HTML injection and formats subject, tables, and mailto URL', () => {
  const records: AttendanceRecord[] = [
    {
      id: 'rec-2',
      workerId: 'w2',
      workerCode: 'WRK-002',
      workerName: 'Agus <script>alert(1)</script>',
      department: 'Sipil',
      role: 'Helper',
      date: '2026-11-26',
      checkInTime: '08:35:00',
      status: 'Terlambat',
      lateMinutes: 25,
      overtimeMinutes: 0,
      productiveHours: 7.5,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: 95,
      latitude: -6.2088,
      longitude: 106.8456,
      isOfflineSync: false,
      anomalyFlags: [],
    },
  ];

  const report = buildPreviousDayAttendanceDigest(sampleWorkers, records, '2026-11-26');
  const email = composeDailyDigestEmail({
    report,
    companyProfile: sampleCompany,
    config: DEFAULT_DAILY_EMAIL_DIGEST_CONFIG,
    recipients: ['tjilam02@gmail.com'],
  });

  assert.match(email.subject, /3 Belum Absen, 1 Terlambat/);
  assert.equal(email.htmlBody.includes('<script>alert(1)</script>'), false);
  assert.equal(email.htmlBody.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), true);
  assert.match(email.plainTextBody, /PEKERJA BELUM ABSEN \(3\)/);
  assert.match(email.plainTextBody, /PEKERJA TERLAMBAT \(1\)/);
  assert.equal(email.mailtoUrl.startsWith('mailto:tjilam02%40gmail.com?subject='), true);
  assert.equal(sanitizeScheduleTime('7:05'), '07:05');
  assert.equal(sanitizeScheduleTime('99:99'), '07:30');
});

test('appendDeliveryLog prepends newest entry and caps history length cleanly', () => {
  const logs = Array.from({ length: 35 }, (_, i) => ({
    id: `log-${i}`,
    reportDate: '2026-11-20',
    sentAt: new Date().toISOString(),
    recipients: ['tjilam02@gmail.com'],
    absentCount: 1,
    lateCount: 0,
    onTimeCount: 5,
    excusedCount: 0,
    totalWorkers: 6,
    sentBy: 'Admin',
    method: 'GMAIL_API' as const,
    status: 'SENT' as const,
  }));
  const updated = appendDeliveryLog(logs, {
    ...logs[0],
    id: 'newest-log',
  });
  assert.equal(updated.length, 30);
  assert.equal(updated[0].id, 'newest-log');
});

test('isValidHttpsWebhookUrl strictly accepts HTTPS URLs and rejects insecure schemes', () => {
  assert.equal(
    isValidHttpsWebhookUrl('https://script.google.com/macros/s/AKfycb123/exec'),
    true
  );
  assert.equal(isValidHttpsWebhookUrl('http://script.google.com/macros/s/abc/exec'), false);
  assert.equal(isValidHttpsWebhookUrl('javascript:alert(1)'), false);
  assert.equal(isValidHttpsWebhookUrl('not-a-url'), false);
  assert.equal(isValidHttpsWebhookUrl(''), false);
  assert.equal(sanitizeAutoSendCountdown(2), 10);
  assert.equal(sanitizeAutoSendCountdown(15), 15);
  assert.equal(sanitizeAutoSendCountdown(120), 60);
});

test('evaluateAutoSendEligibility evaluates Gmail, Webhook 24/7, and Both auto-send modes cleanly', () => {
  const report = buildPreviousDayAttendanceDigest(sampleWorkers, [], '2026-11-26');
  const dueEval = evaluateDailyDigestSchedule({
    config: DEFAULT_DAILY_EMAIL_DIGEST_CONFIG,
    now: new Date(2026, 10, 27, 8, 0, 0),
    report,
  });

  // Disabled by default
  const disabled = evaluateAutoSendEligibility({
    config: DEFAULT_DAILY_EMAIL_DIGEST_CONFIG,
    scheduleEval: dueEval,
    recipients: ['tjilam02@gmail.com'],
    hasGmailToken: true,
  });
  assert.equal(disabled.shouldAutoTrigger, false);
  assert.equal(disabled.reason, 'AUTO_SEND_DISABLED');

  // Gmail mode with token -> READY_GMAIL
  const readyGmail = evaluateAutoSendEligibility({
    config: { ...DEFAULT_DAILY_EMAIL_DIGEST_CONFIG, autoSendEnabled: true, autoSendMode: 'GMAIL_APP' },
    scheduleEval: dueEval,
    recipients: ['tjilam02@gmail.com'],
    hasGmailToken: true,
  });
  assert.equal(readyGmail.shouldAutoTrigger, true);
  assert.equal(readyGmail.channel, 'GMAIL_AUTO');
  assert.equal(readyGmail.reason, 'READY_GMAIL');

  // Gmail mode without token -> NEEDS_GMAIL_TOKEN
  const needsToken = evaluateAutoSendEligibility({
    config: { ...DEFAULT_DAILY_EMAIL_DIGEST_CONFIG, autoSendEnabled: true, autoSendMode: 'GMAIL_APP' },
    scheduleEval: dueEval,
    recipients: ['tjilam02@gmail.com'],
    hasGmailToken: false,
  });
  assert.equal(needsToken.shouldAutoTrigger, false);
  assert.equal(needsToken.reason, 'NEEDS_GMAIL_TOKEN');

  // Webhook mode with valid HTTPS URL -> READY_WEBHOOK (works even without Gmail OAuth token)
  const readyWebhook = evaluateAutoSendEligibility({
    config: {
      ...DEFAULT_DAILY_EMAIL_DIGEST_CONFIG,
      autoSendEnabled: true,
      autoSendMode: 'WEBHOOK_24_7',
      webhookUrl: 'https://script.google.com/macros/s/AKfycb123/exec',
    },
    scheduleEval: dueEval,
    recipients: ['tjilam02@gmail.com'],
    hasGmailToken: false,
  });
  assert.equal(readyWebhook.shouldAutoTrigger, true);
  assert.equal(readyWebhook.channel, 'WEBHOOK_AUTO');
  assert.equal(readyWebhook.reason, 'READY_WEBHOOK');

  // Both mode with token + webhook -> READY_BOTH
  const readyBoth = evaluateAutoSendEligibility({
    config: {
      ...DEFAULT_DAILY_EMAIL_DIGEST_CONFIG,
      autoSendEnabled: true,
      autoSendMode: 'BOTH',
      webhookUrl: 'https://script.google.com/macros/s/AKfycb123/exec',
    },
    scheduleEval: dueEval,
    recipients: ['tjilam02@gmail.com'],
    hasGmailToken: true,
  });
  assert.equal(readyBoth.shouldAutoTrigger, true);
  assert.equal(readyBoth.channel, 'BOTH');
  assert.equal(readyBoth.reason, 'READY_BOTH');
});

test('buildWebhookDigestPayload and buildDailyEmailAppsScript generate structured automation artifacts', () => {
  const report = buildPreviousDayAttendanceDigest(sampleWorkers, [], '2026-11-26');
  const payload = buildWebhookDigestPayload({
    action: 'SEND_NOW',
    report,
    companyProfile: sampleCompany,
    config: DEFAULT_DAILY_EMAIL_DIGEST_CONFIG,
    recipients: ['tjilam02@gmail.com'],
  });
  assert.equal(payload.action, 'SEND_NOW');
  assert.equal(payload.summary.totalWorkers, 4);
  assert.equal(payload.summary.absentCount, 4);
  assert.equal(payload.absentWorkers.length, 4);

  const script = buildDailyEmailAppsScript({
    companyName: sampleCompany.name,
    recipients: ['tjilam02@gmail.com', 'hrd@company.co.id'],
    scheduleTime: '07:45',
  });
  assert.match(script, /atHour\(7\)/);
  assert.match(script, /nearMinute\(45\)/);
  assert.match(script, /tjilam02@gmail\.com/);
  assert.match(script, /MailApp\.sendEmail/);
});

test('parseEmailInputList parses multiple comma/semicolon/newline emails and supports custom-only recipients', () => {
  const parsed = parseEmailInputList('Bos@PT.com, hrd@pt.com; spv@pt.com\nBOS@pt.com invalid-email');
  assert.deepEqual(parsed.valid, ['bos@pt.com', 'hrd@pt.com', 'spv@pt.com']);
  assert.deepEqual(parsed.invalid, ['invalid-email']);

  const admins: AdminAccount[] = [
    {
      id: 'a1',
      email: 'tjilam02@gmail.com',
      name: 'Owner',
      role: 'SUPER_ADMIN',
      active: true,
      addedAt: '2026-01-01',
    },
  ];

  // When useCustomAdminSelection is true and selectedAdminEmails is empty, ONLY custom extraEmails receive the report
  const customOnly = resolveDigestRecipients(
    {
      ...DEFAULT_DAILY_EMAIL_DIGEST_CONFIG,
      useCustomAdminSelection: true,
      selectedAdminEmails: [],
      extraEmails: ['direktur@pt.com', 'manager@pt.com'],
    },
    admins,
    'tjilam02@gmail.com'
  );
  assert.deepEqual(customOnly, ['direktur@pt.com', 'manager@pt.com']);
});


