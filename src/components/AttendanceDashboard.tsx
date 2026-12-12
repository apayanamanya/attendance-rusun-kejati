import React, { useState, useEffect, useRef } from 'react';
import {
  Users,
  CheckCircle2,
  Clock,
  AlertTriangle,
  UserCheck,
  Search,
  PlusCircle,
  HardHat,
  ShieldCheck,
  Calendar,
  MessageSquare,
  Printer,
  FileDown,
  Loader2,
  X,
  CalendarRange,
  ClipboardList,
  Trash2,
  Eye,
  FileText,
  Download,
  Paperclip,
} from 'lucide-react';
import {
  Worker,
  AttendanceRecord,
  calculateDisciplineMetrics,
  CompanyProfile,
  formatDurationHoursMinutes,
  formatTimeDisplay,
  hasWorkerPhoto,
  evaluateLateAlerts,
  evaluateMissingCheckOutAlerts,
  MISSING_CHECKOUT_THRESHOLD_MINUTES,
  timeStringToMinutes,
  buildDailyPrintSummary,
  AbsenceLeaveStatus,
  ABSENCE_CATEGORY_PRESETS,
  isAbsenceOrLeaveStatus,
  buildAbsenceLeaveRecords,
  formatAbsenceReasonSummary,
  formatDateRangeIndonesian,
  formatShortIndonesianDate,
  groupAbsenceLeaveEntries,
  getPdfNonPresentStatusText,
  GroupedAbsenceLeaveEntry,
} from '../utils/attendanceLogic';
import {
  exportDailyFieldAttendancePDF,
  exportDailyDashboardOverviewPDF,
  exportAbsenceLeaveReportPDF,
} from '../utils/exportUtils';
import { triggerPrintAfterRender } from '../utils/printHelper';
import { playWarningChime } from '../utils/audioChime';
import { SearchableDepartmentSelect } from './SearchableDepartmentSelect';
import { DashboardPrintLayout } from './DashboardPrintLayout';
import { AbsenceLeaveModal } from './AbsenceLeaveModal';

interface AttendanceDashboardProps {
  workers: Worker[];
  todayRecords: AttendanceRecord[];
  allRecords?: AttendanceRecord[];
  onManualAttendance: (record: AttendanceRecord) => void;
  onBatchManualAttendance?: (records: AttendanceRecord[], toastMessage?: string) => void;
  onDeleteAttendanceRecords?: (recordIds: string[], toastMessage?: string) => void;
  onCheckOutWorker: (recordId: string) => void;
  onSendWhatsApp: (
    worker: Worker,
    lateMinutes: number,
    timeStr: string,
    options?: {
      isNotCheckedIn?: boolean;
      deadlineTime?: string;
      isMissingCheckOut?: boolean;
      checkInDate?: string;
    }
  ) => void;
  companyProfile: CompanyProfile;
  canEditAttendance?: boolean;
  canExportData?: boolean;
  activeAdminName?: string;
}

const LATE_THRESHOLD_STORAGE_KEY = 'late_alert_threshold_minutes_v1';
const SHIFT_CONFIG_STORAGE_KEY = 'shift_schedule_config_v1';

export const AttendanceDashboard: React.FC<AttendanceDashboardProps> = ({
  workers,
  todayRecords,
  allRecords,
  onManualAttendance,
  onBatchManualAttendance,
  onDeleteAttendanceRecords,
  onCheckOutWorker,
  onSendWhatsApp,
  companyProfile,
  canEditAttendance = true,
  canExportData = true,
  activeAdminName = 'Admin HRD',
}) => {
  const resolvedAdminName = (activeAdminName || 'Admin HRD').trim() || 'Admin HRD';
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDept, setSelectedDept] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [showManualModal, setShowManualModal] = useState(false);
  const [showShiftScheduleModal, setShowShiftScheduleModal] = useState(false);
  const [is24HourFormat, setIs24HourFormat] = useState(true);

  // Shift & Overtime schedule state (persisted)
  const [savedShift] = useState(() => {
    try {
      const raw = localStorage.getItem(SHIFT_CONFIG_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });
  const [regularShiftStart, setRegularShiftStart] = useState<string>(savedShift?.regularShiftStart || '08:00');
  const [regularShiftEnd, setRegularShiftEnd] = useState<string>(savedShift?.regularShiftEnd || '17:00');
  const [overtimeShiftStart, setOvertimeShiftStart] = useState<string>(savedShift?.overtimeShiftStart || '17:00');
  const [overtimeShiftEnd, setOvertimeShiftEnd] = useState<string>(savedShift?.overtimeShiftEnd || '22:00');
  const [graceMinutes, setGraceMinutes] = useState<number>(savedShift?.graceMinutes ?? 15);
  const [scheduleNotice, setScheduleNotice] = useState<string | null>(null);

  // Customizable automatic late alert threshold (default 60 minutes = 1 jam)
  const [lateAlertThresholdMinutes, setLateAlertThresholdMinutes] = useState<number>(() => {
    const raw = localStorage.getItem(LATE_THRESHOLD_STORAGE_KEY);
    const num = Number(raw);
    return Number.isFinite(num) && num >= 1 ? num : 60;
  });
  const [customThresholdHours, setCustomThresholdHours] = useState<number>(() => Math.floor(lateAlertThresholdMinutes / 60));
  const [customThresholdMins, setCustomThresholdMins] = useState<number>(() => lateAlertThresholdMinutes % 60);
  const [showThresholdPopover, setShowThresholdPopover] = useState(false);
  const [contactedWorkerIds, setContactedWorkerIds] = useState<Record<string, boolean>>({});
  const [printJobPhase, setPrintJobPhase] = useState<'idle' | 'rendering' | 'printing'>('idle');
  const [printJobId, setPrintJobId] = useState<number>(0);
  const [printTriggeredAt, setPrintTriggeredAt] = useState<string>('');
  const [isExportingOverviewPdf, setIsExportingOverviewPdf] = useState(false);
  const [overviewPdfNotice, setOverviewPdfNotice] = useState<{
    type: 'success' | 'error';
    text: string;
    showDirectDownload?: boolean;
  } | null>(null);
  const printSheetRef = useRef<HTMLDivElement | null>(null);
  const pendingPrintMetaRef = useRef<{ documentTitle: string; recordCount: number }>({
    documentTitle: 'Ringkasan_Presensi_Harian',
    recordCount: 0,
  });
  const [nowTick, setNowTick] = useState<Date>(() => new Date());
  const [currentTimeStr, setCurrentTimeStr] = useState<string>(() => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  });
  const [acknowledgedMissingCheckOutIds, setAcknowledgedMissingCheckOutIds] = useState<Record<string, boolean>>({});
  const notifiedAlertKeysRef = React.useRef<Set<string>>(new Set());
  const notifiedMissingCheckOutRef = React.useRef<Set<string>>(new Set());

  // Absence / Leave modal, attachment preview & directory state
  const [showAbsenceLeaveModal, setShowAbsenceLeaveModal] = useState(false);
  const [absenceModalInitialWorkerId, setAbsenceModalInitialWorkerId] = useState<string | undefined>(undefined);
  const [absenceModalInitialStatus, setAbsenceModalInitialStatus] = useState<AbsenceLeaveStatus>('Izin');
  const [leaveFilterStatus, setLeaveFilterStatus] = useState<'ALL' | AbsenceLeaveStatus>('ALL');
  const [previewAttachmentEntry, setPreviewAttachmentEntry] = useState<GroupedAbsenceLeaveEntry | null>(null);
  const [isExportingAbsencePdf, setIsExportingAbsencePdf] = useState(false);

  // Manual modal form state
  const [manualWorkerId, setManualWorkerId] = useState(workers[0]?.id || '');
  const [manualWorkerSearch, setManualWorkerSearch] = useState('');
  const [showManualWorkerDropdown, setShowManualWorkerDropdown] = useState(false);
  const [manualStatus, setManualStatus] = useState<AttendanceRecord['status']>('Hadir');
  const [manualCheckInTime, setManualCheckInTime] = useState('08:00');
  const [manualCheckOutTime, setManualCheckOutTime] = useState('17:00');
  const [manualOvertimeHours, setManualOvertimeHours] = useState<number>(0);
  const [manualNotes, setManualNotes] = useState('Presensi manual oleh admin HRD');
  const [manualAbsenceCategory, setManualAbsenceCategory] = useState<string>(ABSENCE_CATEGORY_PRESETS.Izin[0]);
  const [manualCustomCategory, setManualCustomCategory] = useState('');
  const [manualLeaveStartDate, setManualLeaveStartDate] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [manualLeaveEndDate, setManualLeaveEndDate] = useState<string>(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  const [manualHasDoctorNote, setManualHasDoctorNote] = useState<boolean>(true);
  const [manualFormError, setManualFormError] = useState<string | null>(null);

  useEffect(() => {
    if (workers.length === 0) {
      setManualWorkerId('');
    } else if (!workers.some((w) => w.id === manualWorkerId)) {
      setManualWorkerId(workers[0].id);
    }
  }, [workers, manualWorkerId]);

  const selectedManualWorker = workers.find((w) => w.id === manualWorkerId);
  const filteredManualWorkers = (() => {
    const q = manualWorkerSearch.trim().toLowerCase();
    if (!q) return workers.slice(0, 30);
    return workers.filter(
      (w) =>
        w.code.toLowerCase().includes(q) ||
        w.name.toLowerCase().includes(q) ||
        w.department.toLowerCase().includes(q) ||
        w.role.toLowerCase().includes(q)
    );
  })();

  // Keep current clock updated every 30s so automatic late & >12h missing check-out alerts trigger on time
  useEffect(() => {
    const updateClock = () => {
      const d = new Date();
      setNowTick(d);
      setCurrentTimeStr(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`);
    };
    const timer = window.setInterval(updateClock, 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    localStorage.setItem(LATE_THRESHOLD_STORAGE_KEY, String(lateAlertThresholdMinutes));
    setCustomThresholdHours(Math.floor(lateAlertThresholdMinutes / 60));
    setCustomThresholdMins(lateAlertThresholdMinutes % 60);
  }, [lateAlertThresholdMinutes]);

  const applyLateThresholdMinutes = (totalMinutes: number) => {
    const safe = Math.max(1, Math.min(720, Math.round(totalMinutes)));
    setLateAlertThresholdMinutes(safe);
  };

  // Compute metrics, automatic late alerts, & automatic >12-hour missing check-out alerts
  const metrics = calculateDisciplineMetrics(todayRecords, workers.length);
  const activeOnSite = todayRecords.filter(
    (r) => !isAbsenceOrLeaveStatus(r.status) && !r.checkOutTime
  ).length;
  const lateRecords = todayRecords.filter((r) => r.status === 'Terlambat');
  const groupedAbsenceLeaves = groupAbsenceLeaveEntries(allRecords || todayRecords);
  const visibleAbsenceLeaves =
    leaveFilterStatus === 'ALL'
      ? groupedAbsenceLeaves
      : groupedAbsenceLeaves.filter((entry) => entry.status === leaveFilterStatus);
  const thresholdAlerts = evaluateLateAlerts({
    workers,
    todayRecords,
    thresholdMinutes: lateAlertThresholdMinutes,
    currentTimeStr,
    defaultShiftStart: regularShiftStart,
  });
  const missingCheckOutAlerts = evaluateMissingCheckOutAlerts({
    records: allRecords && allRecords.length > 0 ? allRecords : todayRecords,
    workers,
    now: nowTick,
    thresholdMinutes: MISSING_CHECKOUT_THRESHOLD_MINUTES,
  });
  const missingCheckOutByRecordId = new Map(
    missingCheckOutAlerts.map((alert) => [alert.record.id, alert])
  );

  // Trigger subtle audio alert when a new worker crosses the late threshold
  useEffect(() => {
    let hasNewAlert = false;
    thresholdAlerts.forEach((alert) => {
      const key = `${alert.worker.id}_${alert.type}_${lateAlertThresholdMinutes}`;
      if (!notifiedAlertKeysRef.current.has(key)) {
        notifiedAlertKeysRef.current.add(key);
        hasNewAlert = true;
      }
    });
    if (hasNewAlert && thresholdAlerts.length > 0) {
      try {
        playWarningChime();
      } catch {
        // Ignore audio autoplay block
      }
    }
  }, [thresholdAlerts, lateAlertThresholdMinutes]);

  // Trigger audio alert when a worker crosses >12 hours clocked-in without check-out
  useEffect(() => {
    let hasNewOver12h = false;
    missingCheckOutAlerts.forEach((alert) => {
      if (!notifiedMissingCheckOutRef.current.has(alert.record.id)) {
        notifiedMissingCheckOutRef.current.add(alert.record.id);
        hasNewOver12h = true;
      }
    });
    if (hasNewOver12h && missingCheckOutAlerts.length > 0) {
      try {
        playWarningChime();
      } catch {
        // Ignore audio autoplay block
      }
    }
  }, [missingCheckOutAlerts]);

  const departments = ['ALL', ...Array.from(new Set(workers.map((w) => w.department)))];

  const filteredRecords = todayRecords.filter((r) => {
    const matchesSearch =
      r.workerName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.workerCode.toLowerCase().includes(searchQuery.toLowerCase()) ||
      r.role.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesDept = selectedDept === 'ALL' || r.department === selectedDept;
    const matchesStatus = statusFilter === 'ALL' || r.status === statusFilter;
    return matchesSearch && matchesDept && matchesStatus;
  });

  const localNow = new Date();
  const fallbackTodayDate = `${localNow.getFullYear()}-${String(localNow.getMonth() + 1).padStart(2, '0')}-${String(
    localNow.getDate()
  ).padStart(2, '0')}`;
  const activeOverviewDate = todayRecords[0]?.date || fallbackTodayDate;
  const printSummary = buildDailyPrintSummary({
    dateStr: activeOverviewDate,
    departmentFilter: selectedDept,
    statusFilter,
    searchQuery,
    totalRecordsCount: todayRecords.length,
    filteredRecordsCount: filteredRecords.length,
  });

  // Automatically trigger browser print dialog once background PDF-friendly layout finishes rendering
  useEffect(() => {
    if (printJobId === 0) return;

    const controller = new AbortController();
    let active = true;
    const { documentTitle, recordCount } = pendingPrintMetaRef.current;

    triggerPrintAfterRender({
      container: printSheetRef.current,
      documentTitle,
      signal: controller.signal,
      onBeforePrint: () => {
        if (active) setPrintJobPhase('printing');
      },
      onAfterPrint: () => {
        if (!active) return;
        setPrintJobPhase('idle');
        setOverviewPdfNotice((prev) =>
          prev?.type === 'error'
            ? prev
            : {
                type: 'success',
                text: `Layout cetak PDF (${recordCount} catatan) telah selesai dirender di latar belakang dan dialog cetak browser dibuka.`,
                showDirectDownload: true,
              }
        );
      },
    }).then((result) => {
      if (!active || result.aborted) return;
      if (!result.triggered && result.error) {
        setPrintJobPhase('idle');
        setOverviewPdfNotice({
          type: 'error',
          text:
            result.error instanceof Error
              ? result.error.message
              : 'Dialog cetak browser tidak dapat dibuka. Gunakan tombol Unduh PDF Langsung.',
          showDirectDownload: true,
        });
      }
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [printJobId]);

  const handlePrintOverviewPdf = () => {
    if (printJobPhase !== 'idle') return;
    setShowThresholdPopover(false);
    setShowManualModal(false);
    setShowShiftScheduleModal(false);
    setOverviewPdfNotice(null);

    const now = new Date();
    pendingPrintMetaRef.current = {
      documentTitle: printSummary.documentTitle,
      recordCount: filteredRecords.length,
    };
    setPrintTriggeredAt(
      `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    );
    setPrintJobPhase('rendering');
    setPrintJobId((id) => id + 1);
  };

  const handleDirectDownloadOverviewPdf = async () => {
    setIsExportingOverviewPdf(true);
    try {
      const result = await exportDailyDashboardOverviewPDF({
        workers,
        todayRecords,
        filteredRecords,
        dateStr: activeOverviewDate,
        formattedDate: printSummary.formattedDate,
        filterSummary: printSummary.filterSummary,
        documentTitle: printSummary.documentTitle,
        companyProfile,
        is24Hour: is24HourFormat,
      });
      setOverviewPdfNotice({
        type: 'success',
        text: `File PDF Ringkasan Harian berhasil diunduh: ${result.filename} (${result.recordCount} catatan • ${result.pageCount} halaman A4 Landscape).`,
        showDirectDownload: false,
      });
    } catch (err: any) {
      setOverviewPdfNotice({
        type: 'error',
        text: err?.message || 'Gagal membuat file PDF Ringkasan Harian. Silakan coba lagi.',
        showDirectDownload: true,
      });
    } finally {
      setIsExportingOverviewPdf(false);
    }
  };

  const handleOpenAbsenceLeaveModal = (workerId?: string, status: AbsenceLeaveStatus = 'Izin') => {
    setAbsenceModalInitialWorkerId(workerId);
    setAbsenceModalInitialStatus(status);
    setShowAbsenceLeaveModal(true);
  };

  const handleSaveAbsenceLeaveRecords = (records: AttendanceRecord[], summaryMessage: string) => {
    if (onBatchManualAttendance) {
      onBatchManualAttendance(records, summaryMessage);
    } else {
      records.forEach((rec) => onManualAttendance(rec));
    }
    setOverviewPdfNotice({
      type: 'success',
      text: summaryMessage,
      showDirectDownload: false,
    });
  };

  const handleExportAbsenceEntriesPdf = async (
    entries: GroupedAbsenceLeaveEntry[],
    titleLabel?: string,
    periodLabel?: string
  ) => {
    if (entries.length === 0) return;
    setIsExportingAbsencePdf(true);
    try {
      const result = await exportAbsenceLeaveReportPDF({
        entries,
        companyProfile,
        titleLabel,
        periodLabel,
      });
      setOverviewPdfNotice({
        type: 'success',
        text: `PDF Lampiran Absen/Izin/Sakit/Cuti berhasil diunduh: ${result.filename} (${result.entryCount} catatan • ${result.pageCount} halaman).`,
        showDirectDownload: false,
      });
    } catch (err: any) {
      setOverviewPdfNotice({
        type: 'error',
        text: err?.message || 'Gagal mencetak PDF Lampiran Absen/Izin/Sakit/Cuti.',
        showDirectDownload: false,
      });
    } finally {
      setIsExportingAbsencePdf(false);
    }
  };

  const handleCreateManualRecord = (e: React.FormEvent) => {
    e.preventDefault();
    setManualFormError(null);
    const worker = workers.find((w) => w.id === manualWorkerId);
    if (!worker) {
      setManualFormError('Pilih pekerja terlebih dahulu.');
      return;
    }

    if (isAbsenceOrLeaveStatus(manualStatus)) {
      const resolvedCategory =
        manualAbsenceCategory === 'Cuti Lainnya' && manualCustomCategory.trim()
          ? `Cuti Lainnya - ${manualCustomCategory.trim()}`
          : manualAbsenceCategory;
      const { records, error } = buildAbsenceLeaveRecords({
        worker,
        status: manualStatus,
        category: resolvedCategory,
        reason: manualNotes,
        startDate: manualLeaveStartDate || fallbackTodayDate,
        endDate: manualLeaveEndDate || manualLeaveStartDate || fallbackTodayDate,
        hasDoctorNote: manualStatus === 'Sakit' ? manualHasDoctorNote : undefined,
        geofence: companyProfile.geofence,
        recordedBy: resolvedAdminName,
        referenceTodayDate: fallbackTodayDate,
      });
      if (error || records.length === 0) {
        setManualFormError(error || 'Lengkapi alasan dan tanggal terlebih dahulu.');
        return;
      }
      const rangeText = formatDateRangeIndonesian(
        manualLeaveStartDate || fallbackTodayDate,
        manualLeaveEndDate || manualLeaveStartDate || fallbackTodayDate
      );
      handleSaveAbsenceLeaveRecords(
        records,
        `${manualStatus} (${resolvedCategory}) untuk ${worker.name} dicatat oleh ${resolvedAdminName} • ${rangeText} (${records.length} hari).`
      );
      setShowManualModal(false);
      return;
    }

    const todayDateStr = fallbackTodayDate;
    const isPresentType = manualStatus === 'Hadir' || manualStatus === 'Terlambat' || manualStatus === 'Lembur';
    const shiftStartMin = timeStringToMinutes(worker.shiftStartTime || regularShiftStart);
    const manualInMin = timeStringToMinutes(manualCheckInTime);
    const computedLate = Math.max(0, manualInMin - shiftStartMin);
    const lateMinutes = manualStatus === 'Terlambat' ? Math.max(computedLate, 15) : computedLate > graceMinutes ? computedLate : 0;
    const overtimeHours = manualStatus === 'Lembur' ? Number(manualOvertimeHours) || 3 : 0;
    const overtimeMinutes = overtimeHours * 60;

    const newRecord: AttendanceRecord = {
      id: `REC-MANUAL-${Date.now()}`,
      workerId: worker.id,
      workerCode: worker.code,
      workerName: worker.name,
      department: worker.department,
      role: worker.role,
      date: todayDateStr,
      checkInTime: `${manualCheckInTime}:00`,
      checkOutTime: isPresentType && manualCheckOutTime ? `${manualCheckOutTime}:00` : undefined,
      status: manualStatus,
      lateMinutes,
      overtimeMinutes,
      overtimeHours,
      productiveHours: isPresentType ? 8 : 0,
      verificationMethod: 'Manual_Admin',
      biometricMatchScore: 100,
      latitude: companyProfile.geofence.lat,
      longitude: companyProfile.geofence.lng,
      isOfflineSync: false,
      notes: manualNotes,
      recordedBy: resolvedAdminName,
      anomalyFlags: manualStatus === 'Terlambat' ? ['Input Manual HRD (Terlambat)'] : [`Input Manual HRD (${manualStatus})`],
    };

    onManualAttendance(newRecord);
    setShowManualModal(false);
  };

  return (
    <>
      {/* Background PDF-friendly print sheet mounted while preparing/printing */}
      {printJobPhase !== 'idle' && (
        <DashboardPrintLayout
          ref={printSheetRef}
          companyProfile={companyProfile}
          workers={workers}
          filteredRecords={filteredRecords}
          formattedDate={printSummary.formattedDate}
          filterSummary={printSummary.filterSummary}
          printedAtLabel={printTriggeredAt || currentTimeStr}
          is24HourFormat={is24HourFormat}
          metrics={metrics}
          activeOnSite={activeOnSite}
        />
      )}

      <div className="dashboard-screen-view space-y-6 print:space-y-4">
      {/* Print-Only Formal Daily Overview Header */}
      <div className="print-only border-b-2 border-slate-900 pb-3 mb-3 print-avoid-break">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {companyProfile.logoUrl && (
              <img
                src={companyProfile.logoUrl}
                alt={companyProfile.name}
                className="w-12 h-12 object-contain rounded-lg border border-slate-300 bg-white p-1"
              />
            )}
            <div>
              <h1 className="text-lg font-black text-slate-950 tracking-tight leading-tight">
                {companyProfile.name}
              </h1>
              <p className="text-xs font-semibold text-slate-700">{companyProfile.subTitle}</p>
              <p className="text-[10px] text-slate-500">
                {companyProfile.address} • Hotline: {companyProfile.hotline}
              </p>
            </div>
          </div>
          <div className="text-right">
            <div className="text-xs font-black uppercase tracking-wider text-slate-900">
              RINGKASAN PRESENSI HARIAN LAPANGAN
            </div>
            <div className="text-xs font-bold text-indigo-700 mt-0.5">
              {printSummary.formattedDate}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">
              Dicetak: {currentTimeStr} WIB • {printSummary.filterSummary}
            </div>
          </div>
        </div>
      </div>

      {/* Real-time KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 print:grid-cols-6 gap-4 print:gap-2 print-avoid-break">
        {/* Total Workers */}
        <div className="bg-white dark:bg-slate-900 print:bg-white border border-slate-200 dark:border-slate-800 print:border-slate-300 rounded-xl p-4 print:p-2.5 shadow-xs print:shadow-none">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 print:text-slate-600 text-xs">
            <span>Total Tenaga Kerja</span>
            <Users className="w-4 h-4 text-indigo-500" />
          </div>
          <div className="text-2xl print:text-xl font-black text-slate-900 dark:text-white print:text-slate-950 mt-2 print:mt-1">
            {workers.length}
          </div>
          <div className="text-[11px] print:text-[10px] text-slate-500 dark:text-slate-400 print:text-slate-600 mt-1">
            Terdaftar di Proyek
          </div>
        </div>

        {/* Hadir Hari Ini */}
        <div className="bg-white dark:bg-slate-900 print:bg-white border border-slate-200 dark:border-slate-800 print:border-slate-300 rounded-xl p-4 print:p-2.5 shadow-xs print:shadow-none">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 print:text-slate-600 text-xs">
            <span>Hadir Hari Ini</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="text-2xl print:text-xl font-black text-emerald-600 dark:text-emerald-400 print:text-emerald-700 mt-2 print:mt-1">
            {metrics.totalPresent}
          </div>
          <div className="text-[11px] print:text-[10px] text-emerald-600/80 dark:text-emerald-400/80 print:text-emerald-700 mt-1">
            {Math.round((metrics.totalPresent / (workers.length || 1)) * 100)}% dari total
          </div>
        </div>

        {/* Tepat Waktu */}
        <div className="bg-white dark:bg-slate-900 print:bg-white border border-slate-200 dark:border-slate-800 print:border-slate-300 rounded-xl p-4 print:p-2.5 shadow-xs print:shadow-none">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 print:text-slate-600 text-xs">
            <span>Tepat Waktu</span>
            <ShieldCheck className="w-4 h-4 text-blue-500" />
          </div>
          <div className="text-2xl print:text-xl font-black text-blue-600 dark:text-blue-400 print:text-blue-700 mt-2 print:mt-1">
            {metrics.totalOnTime}
          </div>
          <div className="text-[11px] print:text-[10px] text-blue-600/80 dark:text-blue-400/80 print:text-blue-700 mt-1">
            {metrics.punctualityRate}% Punctual
          </div>
        </div>

        {/* Terlambat */}
        <div className="bg-white dark:bg-slate-900 print:bg-white border border-slate-200 dark:border-slate-800 print:border-slate-300 rounded-xl p-4 print:p-2.5 shadow-xs print:shadow-none">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 print:text-slate-600 text-xs">
            <span>Terlambat</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="text-2xl print:text-xl font-black text-amber-600 dark:text-amber-400 print:text-amber-700 mt-2 print:mt-1">
            {metrics.totalLate}
          </div>
          <div className="text-[11px] print:text-[10px] text-amber-600/80 dark:text-amber-400/80 print:text-amber-700 mt-1">
            Perlu konfirmasi HRD
          </div>
        </div>

        {/* Sedang di Lokasi (Aktif) */}
        <div className="bg-white dark:bg-slate-900 print:bg-white border border-slate-200 dark:border-slate-800 print:border-slate-300 rounded-xl p-4 print:p-2.5 shadow-xs print:shadow-none">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 print:text-slate-600 text-xs">
            <span>Aktif di Lapangan</span>
            <HardHat className="w-4 h-4 text-cyan-500" />
          </div>
          <div className="text-2xl print:text-xl font-black text-cyan-600 dark:text-cyan-400 print:text-cyan-700 mt-2 print:mt-1">
            {activeOnSite}
          </div>
          <div className="text-[11px] print:text-[10px] text-cyan-600/80 dark:text-cyan-400/80 print:text-cyan-700 mt-1">
            Belum check-out
          </div>
        </div>

        {/* Belum Hadir / Alfa */}
        <div className="bg-white dark:bg-slate-900 print:bg-white border border-slate-200 dark:border-slate-800 print:border-slate-300 rounded-xl p-4 print:p-2.5 shadow-xs print:shadow-none">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400 print:text-slate-600 text-xs">
            <span>Belum Absen</span>
            <AlertTriangle className="w-4 h-4 text-red-500" />
          </div>
          <div className="text-2xl print:text-xl font-black text-red-600 dark:text-red-400 print:text-red-700 mt-2 print:mt-1">
            {metrics.totalAbsent}
          </div>
          <div className="text-[11px] print:text-[10px] text-red-600/80 dark:text-red-400/80 print:text-red-700 mt-1">
            Belum terdeteksi di pos
          </div>
        </div>
      </div>

      {/* Configurable Automatic Late Alert Center ("terlambat 1 jam atau atur sendiri") */}
      <div
        className={`no-print rounded-2xl p-4 border shadow-xs transition-colors ${
          thresholdAlerts.length > 0
            ? 'bg-red-50/90 dark:bg-red-950/35 border-red-300 dark:border-red-800/80 text-red-950 dark:text-red-100'
            : 'bg-slate-50 dark:bg-slate-900/80 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
        }`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                thresholdAlerts.length > 0
                  ? 'bg-red-600 text-white animate-pulse'
                  : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h4 className="text-sm font-bold">
                  {thresholdAlerts.length > 0
                    ? `Peringatan Otomatis: ${thresholdAlerts.length} Pekerja Terlambat ≥ ${formatDurationHoursMinutes(lateAlertThresholdMinutes)}`
                    : `Pemantau Peringatan Telat Otomatis (Batas: ${formatDurationHoursMinutes(lateAlertThresholdMinutes)})`}
                </h4>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-white/80 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300">
                  Jam Pantau: {currentTimeStr} WIB
                </span>
              </div>
              <p className="text-xs opacity-85 mt-0.5">
                {thresholdAlerts.length > 0
                  ? 'Daftar pekerja yang belum scan masuk atau datang terlambat melewati batas jam telat. Segera hubungi langsung via WhatsApp:'
                  : `Tidak ada pekerja yang terlambat melebihi ${formatDurationHoursMinutes(lateAlertThresholdMinutes)} saat ini. Sistem otomatis memberi peringatan begitu batas terlewati.`}
              </p>
            </div>
          </div>

          {/* Threshold Quick Adjuster */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <span className="text-[11px] font-bold opacity-80 mr-1">Batas Jam Telat:</span>
            {[
              { label: '30 Menit', mins: 30 },
              { label: '1 Jam', mins: 60 },
              { label: '2 Jam', mins: 120 },
            ].map((preset) => (
              <button
                key={preset.mins}
                type="button"
                onClick={() => applyLateThresholdMinutes(preset.mins)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer border ${
                  lateAlertThresholdMinutes === preset.mins
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                    : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100'
                }`}
              >
                {preset.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setShowThresholdPopover(!showThresholdPopover)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-800 text-indigo-600 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-50 cursor-pointer"
            >
              {showThresholdPopover ? 'Tutup Atur' : 'Atur Sendiri'}
            </button>
          </div>
        </div>

        {/* Custom Hour/Minute Threshold Editor */}
        {showThresholdPopover && (
          <div className="mt-3 p-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-wrap items-end gap-3 text-xs">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Jam Telat
              </label>
              <input
                type="number"
                min={0}
                max={12}
                value={customThresholdHours}
                onChange={(e) => setCustomThresholdHours(Math.max(0, Number(e.target.value)))}
                className="w-20 py-1.5 px-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono font-bold text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">
                Menit Tambahan
              </label>
              <input
                type="number"
                min={0}
                max={59}
                value={customThresholdMins}
                onChange={(e) => setCustomThresholdMins(Math.max(0, Math.min(59, Number(e.target.value))))}
                className="w-24 py-1.5 px-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg font-mono font-bold text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const total = customThresholdHours * 60 + customThresholdMins;
                if (total > 0) {
                  applyLateThresholdMinutes(total);
                  setShowThresholdPopover(false);
                }
              }}
              className="px-3.5 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-bold cursor-pointer"
            >
              Terapkan Batas ({formatDurationHoursMinutes(Math.max(1, customThresholdHours * 60 + customThresholdMins))})
            </button>
          </div>
        )}

        {/* Alert Worker Cards with Direct WhatsApp Contact Buttons */}
        {thresholdAlerts.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 mt-3">
            {thresholdAlerts.map((item) => {
              const isContacted = Boolean(contactedWorkerIds[item.worker.id]);
              return (
                <div
                  key={item.worker.id}
                  className={`p-3 rounded-xl border flex flex-col justify-between gap-2.5 ${
                    isContacted
                      ? 'bg-emerald-50/90 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800'
                      : 'bg-white dark:bg-slate-900 border-red-200 dark:border-red-800/80 shadow-2xs'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white text-xs flex items-center gap-1.5">
                        <span>{item.worker.name}</span>
                        <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                          ({item.worker.code})
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {item.worker.role} • {item.worker.department}
                      </div>
                      <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="inline-flex items-center gap-1">
                          <MessageSquare className="w-3 h-3 text-emerald-500 shrink-0" />
                          <span>
                            {item.worker.personalPhone
                              ? `Pribadi: ${item.worker.personalPhone}`
                              : item.worker.emergencyContact
                              ? `Darurat: ${item.worker.emergencyContact}`
                              : 'No. WhatsApp belum diisi'}
                          </span>
                        </span>
                        {item.worker.personalPhone &&
                          item.worker.emergencyContact &&
                          item.worker.emergencyContact !== item.worker.personalPhone && (
                            <span className="text-[10px] text-slate-400">
                              Darurat: {item.worker.emergencyContact}
                            </span>
                          )}
                      </div>
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                        item.type === 'NOT_CHECKED_IN'
                          ? 'bg-red-100 text-red-700 dark:bg-red-900/60 dark:text-red-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-300'
                      }`}
                    >
                      {item.type === 'NOT_CHECKED_IN'
                        ? `Belum Masuk • Telat ${formatDurationHoursMinutes(item.lateMinutes)}`
                        : `Masuk ${item.checkInTime?.substring(0, 5)} • Telat ${formatDurationHoursMinutes(item.lateMinutes)}`}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setContactedWorkerIds((prev) => ({ ...prev, [item.worker.id]: true }));
                        onSendWhatsApp(
                          item.worker,
                          item.lateMinutes,
                          item.checkInTime || currentTimeStr,
                          {
                            isNotCheckedIn: item.type === 'NOT_CHECKED_IN',
                            deadlineTime: item.deadlineTime,
                          }
                        );
                      }}
                      className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold transition cursor-pointer"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      <span>Hubungi via WhatsApp</span>
                    </button>

                    {canEditAttendance && (
                      <button
                        type="button"
                        onClick={() => handleOpenAbsenceLeaveModal(item.worker.id, 'Izin')}
                        className="flex items-center justify-center gap-1 px-2.5 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[10px] font-bold transition cursor-pointer"
                        title="Catat alasan Izin, Sakit, Cuti, atau Absen untuk pekerja ini"
                      >
                        <ClipboardList className="w-3 h-3" />
                        <span>Izin/Sakit/Absen</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setContactedWorkerIds((prev) => ({
                          ...prev,
                          [item.worker.id]: !prev[item.worker.id],
                        }))
                      }
                      className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                        isContacted
                          ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {isContacted ? 'Sudah Dihubungi' : 'Tandai'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Automatic Missing Check-Out (> 12 Hours) Alert Panel */}
      {missingCheckOutAlerts.length > 0 && (
        <div
          role="alert"
          className="no-print rounded-2xl border border-rose-300 dark:border-rose-800/80 bg-rose-50 dark:bg-rose-950/35 p-4 shadow-xs space-y-3"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-600 text-white shadow-sm shadow-rose-600/30 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-sm font-black text-rose-900 dark:text-rose-200 flex flex-wrap items-center gap-2">
                  <span>
                    Peringatan Otomatis: {missingCheckOutAlerts.length} Pekerja Belum Check-Out (&gt; 12 Jam)
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold uppercase">
                    Perlu Tindakan
                  </span>
                </h4>
                <p className="text-xs text-rose-700 dark:text-rose-300 mt-0.5">
                  Pekerja berikut terpantau masih berstatus masuk lebih dari 12 jam tanpa catatan Check-Out. Segera konfirmasi kepulangan atau lakukan Check-Out manual.
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {missingCheckOutAlerts.map((alert) => {
              const isAck = Boolean(acknowledgedMissingCheckOutIds[alert.record.id]);
              return (
                <div
                  key={alert.record.id}
                  className={`rounded-xl border p-3 flex flex-col justify-between gap-2.5 transition ${
                    isAck
                      ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800'
                      : 'bg-white dark:bg-slate-900 border-rose-200 dark:border-rose-800/80 shadow-xs'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-xs text-slate-900 dark:text-white truncate">
                        {alert.record.workerName}
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        {alert.record.workerCode} • {alert.record.department}
                      </div>
                      <div className="text-[10px] text-slate-600 dark:text-slate-400 mt-0.5">
                        Masuk:{' '}
                        <strong className="font-mono text-slate-800 dark:text-slate-200">
                          {alert.isPriorDay ? `${formatShortIndonesianDate(alert.checkInDate)} ` : ''}
                          {formatTimeDisplay(alert.checkInTime, is24HourFormat)}
                        </strong>
                      </div>
                    </div>

                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-900/60 dark:text-rose-200 text-[10px] font-black shrink-0">
                      {formatDurationHoursMinutes(alert.elapsedMinutes)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                    {canEditAttendance && (
                      <button
                        type="button"
                        onClick={() => onCheckOutWorker(alert.record.id)}
                        className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[11px] font-bold transition cursor-pointer"
                      >
                        <Clock className="w-3.5 h-3.5" />
                        <span>Check-Out Sekarang</span>
                      </button>
                    )}

                    {alert.worker && (
                      <button
                        type="button"
                        onClick={() => {
                          setAcknowledgedMissingCheckOutIds((prev) => ({
                            ...prev,
                            [alert.record.id]: true,
                          }));
                          onSendWhatsApp(alert.worker!, alert.elapsedMinutes, alert.checkInTime, {
                            isMissingCheckOut: true,
                            checkInDate: alert.isPriorDay
                              ? formatShortIndonesianDate(alert.checkInDate)
                              : undefined,
                          });
                        }}
                        className="flex items-center justify-center gap-1 px-2.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] font-bold transition cursor-pointer"
                        title="Kirim pengingat Check-Out via WhatsApp"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>WA</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setAcknowledgedMissingCheckOutIds((prev) => ({
                          ...prev,
                          [alert.record.id]: !prev[alert.record.id],
                        }))
                      }
                      className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                        isAck
                          ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {isAck ? 'Ditandai' : 'Tandai'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Real-time Minor Late Alert Notification Banner (under threshold) */}
      {lateRecords.length > 0 && lateRecords.some((r) => r.lateMinutes < lateAlertThresholdMinutes) && (
        <div className="no-print bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/80 rounded-2xl p-4 text-amber-950 dark:text-amber-200 shadow-xs">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold flex items-center gap-2">
                Catatan Keterlambatan Ringan (&lt; {formatDurationHoursMinutes(lateAlertThresholdMinutes)})
              </h4>
              <div className="flex flex-wrap gap-2 mt-2">
                {lateRecords
                  .filter((r) => r.lateMinutes < lateAlertThresholdMinutes)
                  .map((r) => {
                    const worker = workers.find((w) => w.id === r.workerId);
                    return (
                      <span
                        key={r.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium bg-amber-100 dark:bg-amber-900/60 border border-amber-300 dark:border-amber-700"
                      >
                        <strong>{r.workerName}</strong>
                        <span>({r.checkInTime.substring(0, 5)} - Telat {formatDurationHoursMinutes(r.lateMinutes)})</span>
                        {worker && (
                          <button
                            type="button"
                            onClick={() => onSendWhatsApp(worker, r.lateMinutes, r.checkInTime)}
                            className="text-emerald-700 dark:text-emerald-400 hover:text-emerald-900 font-bold ml-1 flex items-center gap-0.5 cursor-pointer"
                            title="Kirim Notifikasi WhatsApp"
                          >
                            <MessageSquare className="w-3 h-3" />
                            Kirim WA
                          </button>
                        )}
                      </span>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Table Container */}
      <div className="bg-white dark:bg-slate-900 print:bg-white border border-slate-200 dark:border-slate-800 print:border-slate-300 rounded-2xl print:rounded-lg shadow-sm print:shadow-none overflow-hidden print:overflow-visible">
        {/* Print-Only Table Subheader */}
        <div className="print-only px-3 py-2 border-b border-slate-300 bg-slate-100 flex items-center justify-between text-xs font-bold text-slate-900">
          <span>Daftar Kehadiran Hari Ini ({filteredRecords.length} Catatan)</span>
          <span className="font-mono text-[10px] text-slate-600">
            Format Jam: {is24HourFormat ? '24 Jam (WIB)' : '12 Jam (AM/PM)'}
          </span>
        </div>

        {/* Table Controls */}
        <div className="no-print p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Log Presensi Hari Ini ({todayRecords.length} Catatan)
            </h3>
            <span className="text-xs bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-2 py-0.5 rounded-full font-mono">
              {new Date().toLocaleDateString('id-ID', { dateStyle: 'medium' })}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            {/* Search */}
            <div className="relative flex-1 sm:flex-initial min-w-[165px]">
              <input
                type="text"
                placeholder="Cari nama / kode..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full text-xs py-1.5 pl-8 pr-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
            </div>

            {/* Department Filter */}
            <SearchableDepartmentSelect
              options={Array.from(new Set(workers.map((w) => w.department).filter(Boolean)))}
              value={selectedDept}
              onChange={setSelectedDept}
              allowAll
              allLabel="Semua Divisi"
              totalCount={workers.length}
              className="min-w-[165px] flex-1 sm:flex-initial"
              placeholder="Pilih / cari divisi..."
            />

            {/* Status Filter */}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-xs py-1.5 px-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="ALL">Semua Status</option>
              <option value="Hadir">Hadir</option>
              <option value="Terlambat">Terlambat</option>
              <option value="Lembur">Lembur</option>
              <option value="Izin">Izin</option>
              <option value="Sakit">Sakit</option>
              <option value="Cuti">Cuti</option>
              <option value="Alfa">Alfa</option>
            </select>

            {/* 24-Hour / 12-Hour format toggle */}
            <button
              type="button"
              onClick={() => setIs24HourFormat(!is24HourFormat)}
              className="flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold transition cursor-pointer border border-slate-200 dark:border-slate-700"
              title="Ganti format jam 24 jam / 12 AM-PM"
            >
              <Clock className="w-3.5 h-3.5 text-indigo-500" />
              <span>{is24HourFormat ? '24 Jam' : '12 AM/PM'}</span>
            </button>

            {/* Render PDF-friendly layout in background, then automatically open browser print dialog */}
            {canExportData && (
              <button
                type="button"
                onClick={handlePrintOverviewPdf}
                disabled={printJobPhase !== 'idle'}
                aria-label="Cetak Ringkasan Presensi Hari Ini (PDF)"
                className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 rounded-lg text-xs font-semibold shadow-xs transition cursor-pointer"
                title="Render layout ramah-PDF di latar belakang lalu buka dialog cetak browser secara otomatis"
              >
                {printJobPhase === 'rendering' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Menyiapkan Cetak...</span>
                  </>
                ) : printJobPhase === 'printing' ? (
                  <>
                    <Printer className="w-3.5 h-3.5 animate-pulse" />
                    <span>Membuka Dialog Cetak...</span>
                  </>
                ) : (
                  <>
                    <Printer className="w-3.5 h-3.5" />
                    <span>Cetak Ringkasan PDF</span>
                  </>
                )}
              </button>
            )}

            {/* Export Daily Field Recap PDF */}
            {canExportData && (
              <button
                type="button"
                onClick={() => {
                  exportDailyFieldAttendancePDF(
                    todayRecords,
                    workers,
                    activeOverviewDate,
                    companyProfile,
                    is24HourFormat
                  );
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold shadow-xs transition cursor-pointer"
                title="Unduh file PDF Rekap Absensi Harian (per lembar Divisi) untuk paraf di lapangan"
              >
                <FileDown className="w-3.5 h-3.5" />
                <span>PDF Harian Lapangan</span>
              </button>
            )}

            {/* Atur Jadwal Kerja & Shift Lembur Button */}
            {canEditAttendance && (
              <button
                type="button"
                onClick={() => setShowShiftScheduleModal(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold shadow-xs transition cursor-pointer"
                title="Atur Jadwal Shift Kerja & Shift Lembur Lapangan"
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Atur Jadwal &amp; Lembur</span>
              </button>
            )}

            {/* Catat Izin, Sakit, Cuti & Alasan Absen Button */}
            {canEditAttendance && (
              <button
                type="button"
                onClick={() => handleOpenAbsenceLeaveModal(workers[0]?.id, 'Cuti')}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-xs font-semibold shadow-xs transition cursor-pointer"
                title="Catat alasan absen/alfa, izin, sakit (surat dokter), atau atur rentang tanggal cuti pekerja"
              >
                <CalendarRange className="w-3.5 h-3.5" />
                <span>Izin / Sakit / Cuti / Absen</span>
              </button>
            )}

            {/* Manual Attendance Entry Button */}
            {canEditAttendance && (
              <button
                type="button"
                onClick={() => {
                  setManualFormError(null);
                  setShowManualModal(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold shadow-xs transition cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                Presensi Manual
              </button>
            )}
          </div>
        </div>

        {overviewPdfNotice && (
          <div
            className={`no-print mx-4 mt-3 p-2.5 rounded-xl border text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
              overviewPdfNotice.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
            }`}
          >
            <span className="flex items-center gap-2">
              {overviewPdfNotice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
              )}
              <span>{overviewPdfNotice.text}</span>
            </span>
            <div className="flex items-center gap-2 shrink-0">
              {overviewPdfNotice.showDirectDownload && (
                <button
                  type="button"
                  onClick={handleDirectDownloadOverviewPdf}
                  disabled={isExportingOverviewPdf}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                >
                  {isExportingOverviewPdf ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <FileDown className="w-3 h-3" />
                  )}
                  <span>{isExportingOverviewPdf ? 'Mengunduh...' : 'Unduh File PDF Langsung'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setOverviewPdfNotice(null)}
                className="p-0.5 hover:opacity-70 cursor-pointer"
                aria-label="Tutup notifikasi PDF"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Table Content */}
        <div className="overflow-x-auto print-table-wrapper">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800 print:bg-slate-100 text-slate-500 dark:text-slate-400 print:text-slate-900 border-b border-slate-200 dark:border-slate-800 print:border-slate-300 font-semibold uppercase tracking-wider text-[10px]">
                <th className="py-3 px-4 print:py-2 print:px-2.5">Pekerja</th>
                <th className="py-3 px-4 print:py-2 print:px-2.5">Divisi &amp; Jabatan</th>
                <th className="py-3 px-4 print:py-2 print:px-2.5">Jam Masuk</th>
                <th className="py-3 px-4 print:py-2 print:px-2.5">Jam Keluar</th>
                <th className="py-3 px-4 print:py-2 print:px-2.5">Status</th>
                <th className="py-3 px-4 print:py-2 print:px-2.5">Admin / Petugas</th>
                <th className="py-3 px-4 print:py-2 print:px-2.5">Biometrik</th>
                <th className="py-3 px-4 print:py-2 print:px-2.5">Catatan / Anomali</th>
                <th className="no-print py-3 px-4 text-right">Aksi HRD</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-400">
                    {todayRecords.length === 0
                      ? 'Belum ada data presensi aktual hari ini. Data hanya tercatat dari scan QR / Barcode Gun aktual atau input Izin/Sakit/Cuti HRD.'
                      : 'Tidak ada catatan presensi yang cocok dengan filter saat ini.'}
                  </td>
                </tr>
              ) : (
                filteredRecords.map((r) => {
                  const worker = workers.find((w) => w.id === r.workerId);
                  const nonPresentLabel = isAbsenceOrLeaveStatus(r.status)
                    ? getPdfNonPresentStatusText(r.status)
                    : null;
                  const nonPresentColorClass =
                    r.status === 'Sakit'
                      ? 'text-pink-600 dark:text-pink-400'
                      : r.status === 'Izin'
                      ? 'text-blue-600 dark:text-blue-400'
                      : r.status === 'Cuti'
                      ? 'text-purple-600 dark:text-purple-400'
                      : 'text-red-600 dark:text-red-400';
                  const operatorLabel =
                    r.recordedBy ||
                    (r.verificationMethod === 'Manual_Admin' || isAbsenceOrLeaveStatus(r.status)
                      ? 'Admin HRD'
                      : 'Petugas Pos Kios');
                  const missingCheckOutAlert = missingCheckOutByRecordId.get(r.id);
                  return (
                    <tr
                      key={r.id}
                      className={`transition-colors ${
                        missingCheckOutAlert
                          ? 'bg-rose-50/75 dark:bg-rose-950/25 hover:bg-rose-100/70 dark:hover:bg-rose-950/40'
                          : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          {hasWorkerPhoto(worker?.avatarUrl) && (
                            <img
                              src={worker!.avatarUrl}
                              alt={r.workerName}
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                              className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 bg-slate-200 shrink-0"
                            />
                          )}
                          <div>
                            <div className="font-bold text-slate-900 dark:text-slate-100">
                              {r.workerName}
                            </div>
                            <div className="text-[10px] text-slate-500 font-mono">
                              {r.workerCode}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-800 dark:text-slate-200">
                          {r.role}
                        </div>
                        <div className="text-[10px] text-slate-500">{r.department}</div>
                      </td>
                      <td className="py-3 px-4">
                        {nonPresentLabel ? (
                          <span className={`font-bold text-xs ${nonPresentColorClass}`}>
                            {nonPresentLabel}
                          </span>
                        ) : (
                          <>
                            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                              {formatTimeDisplay(r.checkInTime, is24HourFormat)}
                            </span>
                            {r.lateMinutes > 0 && (
                              <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                                +{formatDurationHoursMinutes(r.lateMinutes)}
                              </div>
                            )}
                          </>
                        )}
                      </td>
                      <td className="py-3 px-4">
                        {nonPresentLabel ? (
                          <span className={`font-bold text-xs ${nonPresentColorClass}`}>
                            {nonPresentLabel}
                          </span>
                        ) : r.checkOutTime ? (
                          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                            {formatTimeDisplay(r.checkOutTime, is24HourFormat)}
                          </span>
                        ) : missingCheckOutAlert ? (
                          <div className="space-y-0.5">
                            <span className="inline-flex items-center gap-1 text-[10px] font-black text-rose-700 dark:text-rose-200 bg-rose-100 dark:bg-rose-950/80 px-2 py-0.5 rounded-full border border-rose-300 dark:border-rose-700">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>&gt; 12 Jam Belum Pulang</span>
                            </span>
                            <div className="text-[10px] font-semibold text-rose-600 dark:text-rose-400">
                              Berjalan {formatDurationHoursMinutes(missingCheckOutAlert.elapsedMinutes)}
                            </div>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-cyan-600 dark:text-cyan-400 bg-cyan-50 dark:bg-cyan-950/50 px-2 py-0.5 rounded-full border border-cyan-200 dark:border-cyan-800">
                            <span className="w-1.5 h-1.5 rounded-full bg-cyan-500 animate-pulse" />
                            Di Lokasi
                          </span>
                        )}
                        {r.overtimeHours ? (
                          <div className="text-[10px] text-amber-600 dark:text-amber-400 font-bold">
                            Lembur: {r.overtimeHours} Jam
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 px-4">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            r.status === 'Hadir'
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                              : r.status === 'Terlambat'
                              ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-800'
                              : r.status === 'Lembur'
                              ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800'
                              : r.status === 'Izin'
                              ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-300 dark:border-blue-800'
                              : r.status === 'Sakit'
                              ? 'bg-pink-100 dark:bg-pink-950/60 text-pink-700 dark:text-pink-300 border border-pink-300 dark:border-pink-800'
                              : r.status === 'Cuti'
                              ? 'bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-300 dark:border-purple-800'
                              : 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-300 dark:border-red-800'
                          }`}
                        >
                          {r.status === 'Alfa' ? 'Absen / Alfa' : r.status}
                        </span>
                      </td>
                      <td className="py-3 px-4">
                        <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          <UserCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                          <span className="truncate max-w-[140px]" title={operatorLabel}>
                            {operatorLabel}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        {isAbsenceOrLeaveStatus(r.status) ? (
                          <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            Input HRD
                          </span>
                        ) : (
                          <div className="flex items-center gap-1">
                            <span className="font-bold text-slate-700 dark:text-slate-300">
                              {r.biometricMatchScore}%
                            </span>
                            <span className="text-[10px] text-slate-400">
                              ({r.verificationMethod})
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 max-w-[260px] text-slate-600 dark:text-slate-400">
                        <div className="space-y-1">
                          {missingCheckOutAlert && (
                            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-200 border border-rose-300 dark:border-rose-800 text-[10px] font-bold">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>
                                Flag Otomatis: Belum Check-Out (&gt; 12 Jam)
                              </span>
                            </div>
                          )}
                          {isAbsenceOrLeaveStatus(r.status) ? (
                            <div className="font-semibold text-slate-800 dark:text-slate-200 text-[11px] leading-snug">
                              {formatAbsenceReasonSummary(r)}
                            </div>
                          ) : r.anomalyFlags && r.anomalyFlags.length > 0 ? (
                            <div className="text-amber-600 dark:text-amber-400 font-medium">
                              {r.anomalyFlags.join('; ')}
                            </div>
                          ) : (
                            <div>{r.notes || 'Normal'}</div>
                          )}
                        </div>
                      </td>
                      <td className="no-print py-3 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {!isAbsenceOrLeaveStatus(r.status) && !r.checkOutTime && canEditAttendance && (
                            <button
                              type="button"
                              onClick={() => onCheckOutWorker(r.id)}
                              className={`px-2 py-1 rounded font-semibold text-[11px] transition cursor-pointer ${
                                missingCheckOutAlert
                                  ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-xs'
                                  : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300'
                              }`}
                              title="Tandai Pulang Sekarang"
                            >
                              Check-Out
                            </button>
                          )}
                          {worker && r.lateMinutes > 0 && (
                            <button
                              type="button"
                              onClick={() => onSendWhatsApp(worker, r.lateMinutes, r.checkInTime)}
                              className="p-1 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 text-emerald-600 dark:text-emerald-400 rounded transition cursor-pointer"
                              title="Kirim Notifikasi Keterlambatan ke WhatsApp"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {canEditAttendance && onDeleteAttendanceRecords && (
                            <button
                              type="button"
                              onClick={() =>
                                onDeleteAttendanceRecords(
                                  [r.id],
                                  `Catatan presensi ${r.workerName} berhasil dihapus.`
                                )
                              }
                              className="p-1 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-900/50 text-red-600 dark:text-red-400 rounded transition cursor-pointer"
                              title="Hapus catatan presensi ini"
                              aria-label={`Hapus catatan presensi ${r.workerName}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Dedicated Directory: Daftar Izin, Sakit, Jadwal Cuti & Alasan Absen */}
      <div className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <CalendarRange className="w-4.5 h-4.5 text-purple-600 dark:text-purple-400" />
              <span>Daftar Izin, Sakit, Jadwal Cuti &amp; Alasan Absen ({groupedAbsenceLeaves.length})</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Pantau alasan ketidakhadiran pekerja, keterangan sakit, izin, serta jadwal cuti multi-hari secara terpusat.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', 'Cuti', 'Izin', 'Sakit', 'Alfa'] as const).map((tab) => {
              const count =
                tab === 'ALL'
                  ? groupedAbsenceLeaves.length
                  : groupedAbsenceLeaves.filter((e) => e.status === tab).length;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setLeaveFilterStatus(tab)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                    leaveFilterStatus === tab
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 border-slate-900 dark:border-slate-100'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab === 'ALL' ? 'Semua' : tab === 'Alfa' ? 'Absen / Alfa' : tab} ({count})
                </button>
              );
            })}
            {canExportData && visibleAbsenceLeaves.length > 0 && (
              <button
                type="button"
                disabled={isExportingAbsencePdf}
                onClick={() =>
                  handleExportAbsenceEntriesPdf(
                    visibleAbsenceLeaves,
                    'LAMPIRAN CATATAN ABSEN, IZIN, SAKIT & JADWAL CUTI'
                  )
                }
                className="flex items-center gap-1 px-2.5 py-1 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 rounded-lg text-[11px] font-bold transition cursor-pointer disabled:opacity-60"
                title="Cetak atau unduh PDF Lampiran Absen/Izin/Sakit/Cuti (termasuk bukti surat sakit & nama penginput) untuk absen hardcopy"
              >
                {isExportingAbsencePdf ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Printer className="w-3.5 h-3.5" />
                )}
                <span>Cetak / PDF Lampiran</span>
              </button>
            )}
            {canEditAttendance && (
              <button
                type="button"
                onClick={() => handleOpenAbsenceLeaveModal(workers[0]?.id, 'Izin')}
                className="flex items-center gap-1 px-2.5 py-1 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[11px] font-bold transition cursor-pointer"
              >
                <PlusCircle className="w-3.5 h-3.5" />
                <span>Tambah Catatan</span>
              </button>
            )}
          </div>
        </div>

        {visibleAbsenceLeaves.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Belum ada catatan {leaveFilterStatus === 'ALL' ? 'izin, sakit, cuti, atau absen' : leaveFilterStatus}. Klik{' '}
            <strong className="text-slate-700 dark:text-slate-200">Izin / Sakit / Cuti / Absen</strong> di atas untuk menambahkan.
          </div>
        ) : (
          <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {visibleAbsenceLeaves.map((entry) => (
              <div
                key={entry.groupKey}
                className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col justify-between gap-2.5"
              >
                <div className="space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 dark:text-white text-xs truncate">
                        {entry.workerName}{' '}
                        <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400">
                          ({entry.workerCode})
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {entry.role} • {entry.department}
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-black shrink-0 border ${
                        entry.status === 'Cuti'
                          ? 'bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border-purple-300 dark:border-purple-800'
                          : entry.status === 'Izin'
                          ? 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-800'
                          : entry.status === 'Sakit'
                          ? 'bg-pink-100 dark:bg-pink-950/60 text-pink-700 dark:text-pink-300 border-pink-300 dark:border-pink-800'
                          : 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 border-red-300 dark:border-red-800'
                      }`}
                    >
                      {entry.status === 'Alfa' ? 'Absen / Alfa' : entry.status}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                    <span className="px-2 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-semibold text-slate-700 dark:text-slate-200">
                      {entry.category}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 font-mono font-bold text-indigo-700 dark:text-indigo-300">
                      {formatDateRangeIndonesian(entry.startDate, entry.endDate)} ({entry.durationDays} Hari)
                    </span>
                    {entry.status === 'Sakit' && typeof entry.hasDoctorNote === 'boolean' && (
                      <span
                        className={`px-2 py-0.5 rounded font-semibold border ${
                          entry.hasDoctorNote
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                        }`}
                      >
                        {entry.hasDoctorNote ? 'Surat Dokter: Ada' : 'Tanpa Surat Dokter'}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-semibold text-slate-600 dark:text-slate-300">
                      <UserCheck className="w-3 h-3 text-indigo-500" />
                      Diinput oleh: {entry.recordedBy || 'Admin HRD'}
                    </span>
                  </div>

                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed bg-white dark:bg-slate-900/80 p-2 rounded-lg border border-slate-200/70 dark:border-slate-700/70">
                    <span className="font-semibold text-slate-500 dark:text-slate-400">Alasan: </span>
                    {entry.reason}
                  </p>

                  {entry.attachmentDataUrl && (
                    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-pink-50/80 dark:bg-pink-950/30 border border-pink-200 dark:border-pink-800/70 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-pink-800 dark:text-pink-200 min-w-0">
                        <Paperclip className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{entry.attachmentFileName || 'Bukti Surat Sakit'}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => setPreviewAttachmentEntry(entry)}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-pink-600 hover:bg-pink-700 text-white font-bold text-[10px] shrink-0 transition cursor-pointer"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Lihat Bukti Surat</span>
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1.5 border-t border-slate-200/70 dark:border-slate-700/70">
                  {canExportData ? (
                    <button
                      type="button"
                      disabled={isExportingAbsencePdf}
                      onClick={() =>
                        handleExportAbsenceEntriesPdf(
                          [entry],
                          `BUKTI CATATAN ${entry.status.toUpperCase()} PEKERJA`,
                          formatDateRangeIndonesian(entry.startDate, entry.endDate)
                        )
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/50 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 rounded-lg transition cursor-pointer disabled:opacity-50"
                    >
                      <FileText className="w-3 h-3" />
                      <span>Cetak Bukti PDF</span>
                    </button>
                  ) : (
                    <span />
                  )}

                  {canEditAttendance && onDeleteAttendanceRecords && (
                    <button
                      type="button"
                      onClick={() =>
                        onDeleteAttendanceRecords(
                          entry.recordIds,
                          `Catatan ${entry.status} untuk ${entry.workerName} berhasil dihapus.`
                        )
                      }
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Hapus / Batalkan</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Print-Only 3-Column Field Approval Signature Footer */}
      <div className="print-only pt-6 mt-4 print-avoid-break">
        <div className="grid grid-cols-3 gap-8 text-center text-xs text-slate-900">
          <div>
            <p className="font-semibold">Dibuat Oleh,</p>
            <p className="text-[10px] text-slate-500">Admin Personalia</p>
            <div className="h-14" />
            <div className="border-t border-slate-700 mx-6 pt-1 font-bold">( ________________________ )</div>
          </div>
          <div>
            <p className="font-semibold">Diperiksa Oleh,</p>
            <p className="text-[10px] text-slate-500">Ketua Divisi Masing-Masing</p>
            <div className="h-14" />
            <div className="border-t border-slate-700 mx-6 pt-1 font-bold">( ________________________ )</div>
          </div>
          <div>
            <p className="font-semibold">Disetujui Oleh,</p>
            <p className="text-[10px] text-slate-500">Project Manager</p>
            <div className="h-14" />
            <div className="border-t border-slate-700 mx-6 pt-1 font-bold">( ________________________ )</div>
          </div>
        </div>
      </div>

      {/* Dedicated Absence / Permission / Sick / Leave Modal */}
      <AbsenceLeaveModal
        isOpen={showAbsenceLeaveModal}
        workers={workers}
        initialWorkerId={absenceModalInitialWorkerId}
        initialStatus={absenceModalInitialStatus}
        defaultDateStr={fallbackTodayDate}
        geofence={companyProfile.geofence}
        recordedBy={resolvedAdminName}
        onClose={() => setShowAbsenceLeaveModal(false)}
        onSaveRecords={handleSaveAbsenceLeaveRecords}
      />

      {/* Manual Attendance Modal */}
      {showManualModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 max-w-md w-full shadow-2xl animate-scaleIn max-h-[92vh] overflow-y-auto">
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1">
              Catat Presensi Manual (Override HRD)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
              Catat kehadiran manual, atau pilih Izin, Sakit, Cuti, atau Alfa untuk mengisi alasan &amp; jadwal cuti.
            </p>
            <div className="mb-3 px-2.5 py-1.5 rounded-lg bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200/70 dark:border-indigo-800/70 text-[11px] font-semibold text-indigo-800 dark:text-indigo-200 flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Dicatat oleh Admin: {resolvedAdminName}</span>
            </div>

            <form onSubmit={handleCreateManualRecord} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Cari &amp; Pilih Pekerja (Ketik Kode atau Nama)
                </label>
                {workers.length === 0 ? (
                  <div className="p-3 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-lg text-xs text-amber-800 dark:text-amber-300">
                    Belum ada data karyawan terdaftar. Tambahkan karyawan atau Import Otomatis Excel/CSV di menu Kelola Data Pekerja terlebih dahulu.
                  </div>
                ) : (
                  <div className="relative">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
                      <input
                        type="text"
                        value={manualWorkerSearch}
                        onFocus={() => setShowManualWorkerDropdown(true)}
                        onChange={(e) => {
                          setManualWorkerSearch(e.target.value);
                          setShowManualWorkerDropdown(true);
                        }}
                        placeholder={
                          selectedManualWorker
                            ? `${selectedManualWorker.code} - ${selectedManualWorker.name} (ketik untuk ganti...)`
                            : 'Ketik kode pekerja atau nama...'
                        }
                        className="w-full text-xs py-2 pl-8 pr-8 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                      {manualWorkerSearch && (
                        <button
                          type="button"
                          onClick={() => {
                            setManualWorkerSearch('');
                            setShowManualWorkerDropdown(true);
                          }}
                          className="absolute right-2 top-2 p-0.5 text-slate-400 hover:text-slate-600 cursor-pointer"
                          aria-label="Hapus pencarian pekerja"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {selectedManualWorker && (
                      <div className="mt-1.5 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px] flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                          <span className="font-mono text-indigo-600 dark:text-indigo-400">
                            {selectedManualWorker.code}
                          </span>{' '}
                          • {selectedManualWorker.name} ({selectedManualWorker.department})
                        </span>
                        <button
                          type="button"
                          onClick={() => setShowManualWorkerDropdown((v) => !v)}
                          className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400 shrink-0 cursor-pointer hover:underline"
                        >
                          {showManualWorkerDropdown ? 'Tutup' : 'Ganti'}
                        </button>
                      </div>
                    )}

                    {showManualWorkerDropdown && (
                      <div className="mt-1 max-h-44 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredManualWorkers.length === 0 ? (
                          <div className="p-2.5 text-center text-[11px] text-slate-400">
                            Tidak ditemukan pekerja dengan kata kunci "{manualWorkerSearch}".
                          </div>
                        ) : (
                          filteredManualWorkers.map((w) => {
                            const isSelected = w.id === manualWorkerId;
                            return (
                              <button
                                key={w.id}
                                type="button"
                                onClick={() => {
                                  setManualWorkerId(w.id);
                                  setManualWorkerSearch('');
                                  setShowManualWorkerDropdown(false);
                                }}
                                className={`w-full text-left px-3 py-2 text-xs flex items-center justify-between gap-2 transition cursor-pointer ${
                                  isSelected
                                    ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200 font-bold'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200'
                                }`}
                              >
                                <span className="truncate">
                                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                                    {w.code}
                                  </span>{' '}
                                  — {w.name}
                                </span>
                                <span className="text-[10px] text-slate-400 shrink-0">
                                  {w.department}
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className={isAbsenceOrLeaveStatus(manualStatus) ? 'col-span-2' : ''}>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Status Presensi
                  </label>
                  <select
                    value={manualStatus}
                    onChange={(e) => {
                      const next = e.target.value as AttendanceRecord['status'];
                      setManualStatus(next);
                      setManualFormError(null);
                      if (isAbsenceOrLeaveStatus(next)) {
                        setManualAbsenceCategory(ABSENCE_CATEGORY_PRESETS[next][0]);
                        if (manualNotes === 'Presensi manual oleh admin HRD') {
                          setManualNotes('');
                        }
                      } else if (!manualNotes.trim()) {
                        setManualNotes('Presensi manual oleh admin HRD');
                      }
                    }}
                    className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 font-semibold"
                  >
                    <option value="Hadir">Hadir (Tepat Waktu)</option>
                    <option value="Terlambat">Terlambat</option>
                    <option value="Lembur">Lembur (Overtime Malam)</option>
                    <option value="Izin">Izin (Keperluan Khusus)</option>
                    <option value="Sakit">Sakit (Keterangan / Surat Dokter)</option>
                    <option value="Cuti">Cuti (Atur Tanggal Mulai – Selesai)</option>
                    <option value="Alfa">Alfa / Absen (Ketidakhadiran)</option>
                  </select>
                </div>
                {!isAbsenceOrLeaveStatus(manualStatus) && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Jam Masuk
                    </label>
                    <input
                      type="time"
                      value={manualCheckInTime}
                      onChange={(e) => setManualCheckInTime(e.target.value)}
                      className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 font-mono"
                    />
                  </div>
                )}
              </div>

              {isAbsenceOrLeaveStatus(manualStatus) ? (
                <div className="space-y-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      {manualStatus === 'Izin'
                        ? 'Izin Karena Hal Apa?'
                        : manualStatus === 'Sakit'
                        ? 'Kategori Sakit'
                        : manualStatus === 'Cuti'
                        ? 'Jenis Cuti'
                        : 'Absen Karena Hal Apa?'}
                    </label>
                    <select
                      value={manualAbsenceCategory}
                      onChange={(e) => {
                        setManualAbsenceCategory(e.target.value);
                        if (e.target.value !== 'Cuti Lainnya') setManualCustomCategory('');
                      }}
                      className="w-full text-xs py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 font-semibold"
                    >
                      {ABSENCE_CATEGORY_PRESETS[manualStatus].map((preset) => (
                        <option key={preset} value={preset}>
                          {preset}
                        </option>
                      ))}
                    </select>
                    {manualStatus === 'Cuti' && manualAbsenceCategory === 'Cuti Lainnya' && (
                      <input
                        type="text"
                        value={manualCustomCategory}
                        onChange={(e) => setManualCustomCategory(e.target.value)}
                        placeholder="Sebutkan jenis cuti lainnya..."
                        className="mt-2 w-full text-xs py-2 px-3 bg-white dark:bg-slate-900 border border-purple-300 dark:border-purple-700 rounded-lg text-slate-800 dark:text-slate-100"
                      />
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Tanggal Mulai
                      </label>
                      <input
                        type="date"
                        value={manualLeaveStartDate}
                        max={manualStatus === 'Alfa' || manualStatus === 'Sakit' ? fallbackTodayDate : undefined}
                        onChange={(e) => {
                          setManualLeaveStartDate(e.target.value);
                          if (!manualLeaveEndDate || manualLeaveEndDate < e.target.value) {
                            setManualLeaveEndDate(e.target.value);
                          }
                        }}
                        className="w-full text-xs py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Tanggal Selesai
                      </label>
                      <input
                        type="date"
                        value={manualLeaveEndDate}
                        min={manualLeaveStartDate}
                        max={manualStatus === 'Alfa' ? fallbackTodayDate : undefined}
                        onChange={(e) => setManualLeaveEndDate(e.target.value)}
                        className="w-full text-xs py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 font-mono"
                      />
                    </div>
                  </div>
                  {manualStatus === 'Alfa' && (
                    <div className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                      Absen (Alfa) hanya dapat dicatat untuk hari ini atau tanggal sebelumnya.
                    </div>
                  )}

                  {manualStatus === 'Sakit' && (
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={manualHasDoctorNote}
                        onChange={(e) => setManualHasDoctorNote(e.target.checked)}
                        className="w-4 h-4 rounded text-pink-600"
                      />
                      <span className="font-semibold">Ada Surat Keterangan Dokter</span>
                    </label>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Jam Keluar
                    </label>
                    <input
                      type="time"
                      value={manualCheckOutTime}
                      onChange={(e) => setManualCheckOutTime(e.target.value)}
                      className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Jam Lembur (Jam)
                    </label>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      value={manualOvertimeHours}
                      onChange={(e) => setManualOvertimeHours(Number(e.target.value))}
                      placeholder="Contoh: 3 atau 5"
                      className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 font-mono"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  {isAbsenceOrLeaveStatus(manualStatus)
                    ? `Alasan ${manualStatus} (Wajib Diisi)`
                    : 'Catatan Verifikasi HRD'}
                </label>
                <textarea
                  rows={2}
                  value={manualNotes}
                  onChange={(e) => {
                    setManualNotes(e.target.value);
                    if (manualFormError) setManualFormError(null);
                  }}
                  placeholder={
                    isAbsenceOrLeaveStatus(manualStatus)
                      ? `Tuliskan alasan detail ${manualStatus.toLowerCase()} pekerja...`
                      : 'Alasan override manual...'
                  }
                  required={isAbsenceOrLeaveStatus(manualStatus)}
                  className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100"
                />
              </div>

              {manualFormError && (
                <div className="p-2 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-lg text-xs font-semibold text-red-700 dark:text-red-300">
                  {manualFormError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowManualModal(false)}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-lg hover:bg-slate-200 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={workers.length === 0}
                  className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold rounded-lg shadow-sm transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isAbsenceOrLeaveStatus(manualStatus)
                    ? `Simpan ${manualStatus}`
                    : 'Simpan Presensi Manual'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Atur Jadwal Shift Kerja & Shift Lembur Modal */}
      {showShiftScheduleModal && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 max-w-lg w-full shadow-2xl animate-scaleIn max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Pengaturan Jadwal Kerja &amp; Shift Lembur
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Konfigurasi jam masuk, jam pulang, toleransi keterlambatan, dan lembur proyek
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowShiftScheduleModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                &times;
              </button>
            </div>

            <div className="space-y-4 pt-4">
              {/* Feedback notice */}
              {scheduleNotice && (
                <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 rounded-xl text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>{scheduleNotice}</span>
                </div>
              )}

              {/* Shift Reguler & Batas Peringatan Telat */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500" />
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 uppercase">
                    1. Shift Kerja Reguler &amp; Batas Peringatan Telat
                  </h4>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Jam Masuk (Normal)
                    </label>
                    <input
                      type="time"
                      value={regularShiftStart}
                      onChange={(e) => setRegularShiftStart(e.target.value)}
                      className="w-full text-xs py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Jam Pulang (Normal)
                    </label>
                    <input
                      type="time"
                      value={regularShiftEnd}
                      onChange={(e) => setRegularShiftEnd(e.target.value)}
                      className="w-full text-xs py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Toleransi Telat
                    </label>
                    <select
                      value={graceMinutes}
                      onChange={(e) => setGraceMinutes(Number(e.target.value))}
                      className="w-full text-xs py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      <option value={5}>5 Menit</option>
                      <option value={10}>10 Menit</option>
                      <option value={15}>15 Menit</option>
                      <option value={30}>30 Menit</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-red-600 dark:text-red-400 mb-1">
                      Peringatan Telat (Menit)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={lateAlertThresholdMinutes}
                      onChange={(e) => applyLateThresholdMinutes(Number(e.target.value) || 60)}
                      className="w-full text-xs py-2 px-3 bg-white dark:bg-slate-900 border border-red-300 dark:border-red-700 rounded-lg font-mono font-bold text-red-600 dark:text-red-400"
                    />
                  </div>
                </div>
              </div>

              {/* Shift Lembur */}
              <div className="p-4 bg-amber-50/60 dark:bg-amber-950/20 rounded-xl border border-amber-200/80 dark:border-amber-800/50 space-y-3">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  <h4 className="text-xs font-bold text-amber-900 dark:text-amber-200 uppercase">
                    2. Jadwal Shift Lembur Lapangan
                  </h4>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Mulai Lembur
                    </label>
                    <input
                      type="time"
                      value={overtimeShiftStart}
                      onChange={(e) => setOvertimeShiftStart(e.target.value)}
                      className="w-full text-xs py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-mono font-bold text-amber-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Selesai Lembur
                    </label>
                    <input
                      type="time"
                      value={overtimeShiftEnd}
                      onChange={(e) => setOvertimeShiftEnd(e.target.value)}
                      className="w-full text-xs py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg font-mono font-bold text-amber-600"
                    />
                  </div>
                </div>

                <div className="p-2.5 bg-amber-100/60 dark:bg-amber-900/30 rounded-lg text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
                  <strong>Aturan Perhitungan Lembur Otomatis:</strong> Jika pekerja melakukan Check In pukul <strong>07:00 WIB</strong> lalu Check Out pukul <strong>22:00 WIB (jam 10 malam)</strong>, sistem secara otomatis mengkalkulasi <strong>5 jam lembur</strong> (22:00 dikurangi jam shift reguler 17:00).
                </div>
              </div>

              <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowShiftScheduleModal(false)}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-lg hover:bg-slate-200 transition cursor-pointer"
                >
                  Tutup
                </button>
                <button
                  type="button"
                  onClick={() => {
                    localStorage.setItem(
                      SHIFT_CONFIG_STORAGE_KEY,
                      JSON.stringify({
                        regularShiftStart,
                        regularShiftEnd,
                        overtimeShiftStart,
                        overtimeShiftEnd,
                        graceMinutes,
                      })
                    );
                    setScheduleNotice('Pengaturan jadwal kerja, shift lembur, & batas peringatan telat berhasil disimpan!');
                    setTimeout(() => {
                      setScheduleNotice(null);
                      setShowShiftScheduleModal(false);
                    }, 1300);
                  }}
                  className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-sm transition cursor-pointer"
                >
                  Terapkan Jadwal &amp; Peringatan
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Inline Sick Note / Document Proof Preview Modal */}
      {previewAttachmentEntry && previewAttachmentEntry.attachmentDataUrl && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-3xl w-full shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                  Bukti Surat Sakit — {previewAttachmentEntry.workerName} ({previewAttachmentEntry.workerCode})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {previewAttachmentEntry.attachmentFileName || 'Lampiran Surat Sakit'} • Diinput oleh:{' '}
                  <strong className="text-slate-700 dark:text-slate-200">
                    {previewAttachmentEntry.recordedBy || 'Admin HRD'}
                  </strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewAttachmentEntry(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                aria-label="Tutup pratinjau bukti surat"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto flex-1 bg-slate-50 dark:bg-slate-950/60 flex items-center justify-center">
              {(previewAttachmentEntry.attachmentMimeType?.startsWith('image/') ||
                previewAttachmentEntry.attachmentDataUrl.startsWith('data:image/')) ? (
                <img
                  src={previewAttachmentEntry.attachmentDataUrl}
                  alt={previewAttachmentEntry.attachmentFileName || 'Bukti Surat Sakit'}
                  className="max-h-[65vh] max-w-full rounded-xl object-contain border border-slate-200 dark:border-slate-700 bg-white shadow-sm"
                />
              ) : (
                <iframe
                  src={previewAttachmentEntry.attachmentDataUrl}
                  title={previewAttachmentEntry.attachmentFileName || 'Bukti Surat Sakit PDF'}
                  className="w-full h-[65vh] rounded-xl border border-slate-200 dark:border-slate-700 bg-white"
                />
              )}
            </div>

            <div className="px-4 sm:px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-slate-900">
              <a
                href={previewAttachmentEntry.attachmentDataUrl}
                download={previewAttachmentEntry.attachmentFileName || `bukti_surat_${previewAttachmentEntry.workerCode}`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh File Bukti</span>
              </a>
              <button
                type="button"
                onClick={() => setPreviewAttachmentEntry(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </>
  );
};
