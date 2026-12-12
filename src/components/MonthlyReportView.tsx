import React, { useState, useMemo } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Clock,
  Calculator,
  Search,
  Cloud,
  Send,
  Printer,
  CheckCircle2,
  HardHat,
  Eye,
  Users,
  Settings2,
  Plus,
  Edit,
  Trash2,
  Check,
  X,
  Building2,
  Layers,
} from 'lucide-react';
import {
  Worker,
  AttendanceRecord,
  CompanyProfile,
  formatDurationHoursMinutes,
  formatTimeDisplay,
  hasWorkerPhoto,
  buildPeriodTimecardReport,
  formatCompactDuration,
  getCurrentIsoWeekStr,
  getPdfNonPresentStatusText,
} from '../utils/attendanceLogic';
import {
  exportTimecardReportExcel,
  exportTimecardReportPDF,
  exportDailyFieldAttendancePDF,
} from '../utils/exportUtils';
import {
  createOrUpdateGoogleSheet,
  uploadReportToGoogleDrive,
  sendEmailViaGmail,
} from '../lib/googleWorkspace';
import { COMPANY_PROFILE } from '../data/mockData';
import { SearchableDepartmentSelect } from './SearchableDepartmentSelect';

interface MonthlyReportViewProps {
  workers: Worker[];
  allRecords: AttendanceRecord[];
  companyProfile?: CompanyProfile;
  canExportData?: boolean;
  departmentsList?: string[];
  supervisorGroups?: string[];
  onAddNewDept?: (dept: string) => void;
  onRenameDept?: (oldDept: string, newDept: string) => void;
  onDeleteDept?: (dept: string) => void;
}

function getLocalTodayYmd(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const MonthlyReportView: React.FC<MonthlyReportViewProps> = ({
  workers,
  allRecords,
  companyProfile,
  canExportData = true,
  departmentsList,
  supervisorGroups,
  onAddNewDept,
  onRenameDept,
  onDeleteDept,
}) => {
  const activeProfile = companyProfile || COMPANY_PROFILE;
  const todayYmd = getLocalTodayYmd();

  // Period filter: Daily, Weekly, Monthly
  const [periodType, setPeriodType] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [selectedDate, setSelectedDate] = useState(todayYmd);
  const [selectedWeek, setSelectedWeek] = useState(() => getCurrentIsoWeekStr());
  const [selectedMonth, setSelectedMonth] = useState(todayYmd.slice(0, 7));
  const [selectedDept, setSelectedDept] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [is24HourFormat, setIs24HourFormat] = useState(true);
  const [splitSheetsByDivision, setSplitSheetsByDivision] = useState(true);
  const [pdfExporting, setPdfExporting] = useState(false);

  // Quick Division Management Modal
  const [isDeptModalOpen, setIsDeptModalOpen] = useState(false);
  const [newDeptName, setNewDeptName] = useState('');
  const [editingDept, setEditingDept] = useState<string | null>(null);
  const [editingDeptValue, setEditingDeptValue] = useState('');

  // Google Workspace actions feedback
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceSuccessNotice, setWorkspaceSuccessNotice] = useState<string | null>(null);
  const [workspaceErrorNotice, setWorkspaceErrorNotice] = useState<string | null>(null);

  const masterDepartments = useMemo(() => {
    const merged = new Set<string>([
      ...(departmentsList || []),
      ...workers.map((w) => w.department).filter(Boolean),
    ]);
    return Array.from(merged);
  }, [departmentsList, workers]);

  // Filter workers by division & search query
  const filteredWorkers = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return workers.filter((w) => {
      const matchesDept = selectedDept === 'ALL' || w.department === selectedDept;
      const matchesSearch =
        !q ||
        w.name.toLowerCase().includes(q) ||
        w.code.toLowerCase().includes(q) ||
        w.role.toLowerCase().includes(q) ||
        w.department.toLowerCase().includes(q);
      return matchesDept && matchesSearch;
    });
  }, [workers, selectedDept, searchQuery]);

  // Build exact Daily / Weekly / Monthly Timecard Report (Grouped by Division, Regular vs Overtime split)
  const timecardReport = useMemo(
    () =>
      buildPeriodTimecardReport({
        periodType,
        dateStr: selectedDate,
        weekStr: selectedWeek,
        monthStr: selectedMonth,
        records: allRecords,
        workers: filteredWorkers,
        referenceTodayDate: todayYmd,
      }),
    [periodType, selectedDate, selectedWeek, selectedMonth, allRecords, filteredWorkers, todayYmd]
  );

  const periodDateSet = useMemo(() => new Set(timecardReport.dates), [timecardReport.dates]);
  const periodFilteredRecords = useMemo(
    () => allRecords.filter((r) => periodDateSet.has(r.date)),
    [allRecords, periodDateSet]
  );

  // Build Hours & Attendance Summary grouped by Division (pure attendance & work hours, no monetary rates)
  const computeWorkerHoursSummary = (tcRow: (typeof timecardReport.rows)[number]) => {
    const worker = tcRow.worker;
    const totalOvertimeHours = Number((tcRow.totalOvertimeMinutes / 60).toFixed(1));
    const totalRegularHours = Number((tcRow.totalRegularMinutes / 60).toFixed(1));
    const totalWorkedHours = Number((tcRow.totalWorkedMinutes / 60).toFixed(1));

    return {
      worker,
      divisionGroup: worker.department || 'Umum',
      totalDaysPresent: tcRow.presentDays,
      totalLeaveDays: tcRow.leaveDays,
      totalLateMinutes: tcRow.totalLateMinutes,
      totalRegularMinutes: tcRow.totalRegularMinutes,
      totalRegularHours,
      totalOvertimeMinutes: tcRow.totalOvertimeMinutes,
      totalOvertimeHours,
      totalWorkedMinutes: tcRow.totalWorkedMinutes,
      totalWorkedHours,
    };
  };

  const groupedSummarySections = useMemo(() => {
    return timecardReport.departmentGroups.map((grp) => {
      const items = grp.rows.map(computeWorkerHoursSummary);
      return {
        groupName: grp.groupName,
        items,
        subtotalDays: grp.subtotalPresentDays,
        subtotalLeaveDays: items.reduce((s, item) => s + item.totalLeaveDays, 0),
        subtotalLateMinutes: items.reduce((s, item) => s + item.totalLateMinutes, 0),
        subtotalRegularMinutes: grp.subtotalRegularMinutes,
        subtotalOvertimeMinutes: grp.subtotalOvertimeMinutes,
        subtotalWorkedMinutes: grp.subtotalWorkedMinutes,
      };
    });
  }, [timecardReport.departmentGroups]);

  const workerSummaries = useMemo(
    () => groupedSummarySections.flatMap((sec) => sec.items),
    [groupedSummarySections]
  );

  const totalDaysAll = workerSummaries.reduce((sum, s) => sum + s.totalDaysPresent, 0);
  const totalLeaveAll = workerSummaries.reduce((sum, s) => sum + s.totalLeaveDays, 0);
  const totalLateMinutesAll = workerSummaries.reduce((sum, s) => sum + s.totalLateMinutes, 0);
  const totalOvertimeAll = Number(
    workerSummaries.reduce((sum, s) => sum + s.totalOvertimeHours, 0).toFixed(1)
  );

  const handleExportExcel = () => {
    exportTimecardReportExcel(
      timecardReport,
      periodFilteredRecords,
      filteredWorkers,
      activeProfile,
      is24HourFormat
    );
  };

  const handleExportLandscapePDF = async () => {
    setPdfExporting(true);
    try {
      await exportTimecardReportPDF(
        timecardReport,
        activeProfile,
        is24HourFormat,
        periodFilteredRecords
      );
    } finally {
      setPdfExporting(false);
    }
  };

  const handleExportDailyFieldPDF = async () => {
    setPdfExporting(true);
    try {
      await exportDailyFieldAttendancePDF(
        allRecords,
        filteredWorkers,
        selectedDate,
        activeProfile,
        is24HourFormat
      );
    } finally {
      setPdfExporting(false);
    }
  };

  // Google Sheets Direct Export
  const handleSyncToGoogleSheets = async () => {
    setWorkspaceLoading(true);
    setWorkspaceErrorNotice(null);
    setWorkspaceSuccessNotice(null);
    try {
      const result = await createOrUpdateGoogleSheet(
        `Laporan ${periodType.toUpperCase()} - ${activeProfile.name}`,
        periodFilteredRecords,
        filteredWorkers
      );
      setWorkspaceSuccessNotice(
        `Berhasil diekspor ke Google Sheets! ID: ${result.spreadsheetId.substring(0, 16)}...`
      );
    } catch (err: any) {
      setWorkspaceErrorNotice(err.message || 'Gagal sinkronisasi Google Sheets');
    } finally {
      setWorkspaceLoading(false);
    }
  };

  // Google Drive Backup
  const handleBackupToGoogleDrive = async () => {
    setWorkspaceLoading(true);
    setWorkspaceErrorNotice(null);
    setWorkspaceSuccessNotice(null);
    try {
      const csvContent =
        'Divisi,Kode,Nama,Jabatan,Hari Hadir,Izin/Sakit/Cuti,Terlambat (Menit),Waktu Reguler,Waktu Lembur,Total Jam Kerja\n' +
        workerSummaries
          .map(
            (s) =>
              `"${s.divisionGroup}","${s.worker.code}","${s.worker.name}","${s.worker.role}",${s.totalDaysPresent},${s.totalLeaveDays},${s.totalLateMinutes},"${formatDurationHoursMinutes(s.totalRegularMinutes)}","${formatDurationHoursMinutes(s.totalOvertimeMinutes)}","${formatDurationHoursMinutes(s.totalWorkedMinutes)}"`
          )
          .join('\n');
      const filename = `Backup_Laporan_${periodType}_${activeProfile.name.replace(/\s+/g, '_')}_${todayYmd}.csv`;
      const result = await uploadReportToGoogleDrive(filename, csvContent, 'text/csv');
      setWorkspaceSuccessNotice(
        `File backup berhasil diunggah ke Google Drive! File ID: ${result.fileId}`
      );
    } catch (err: any) {
      setWorkspaceErrorNotice(err.message || 'Gagal upload ke Google Drive');
    } finally {
      setWorkspaceLoading(false);
    }
  };

  // Gmail Send Summary
  const handleSendGmailReport = async () => {
    setWorkspaceLoading(true);
    setWorkspaceErrorNotice(null);
    setWorkspaceSuccessNotice(null);
    try {
      const recipient = activeProfile.hotline || 'hrd@proyek.com';
      const subject = `Laporan ${periodType.toUpperCase()} (${timecardReport.periodLabel}) - ${activeProfile.name}`;
      const htmlBody = `
        <h2>Laporan Rekapitulasi Presensi &amp; Jam Kerja (${timecardReport.periodLabel})</h2>
        <p><strong>Perusahaan:</strong> ${activeProfile.name}</p>
        <p><strong>Total Pekerja:</strong> ${workerSummaries.length} (${timecardReport.departmentGroups.length} Divisi)</p>
        <p><strong>Total Hari Hadir:</strong> ${totalDaysAll} Hari</p>
        <p><strong>Waktu Kerja Reguler:</strong> ${formatDurationHoursMinutes(timecardReport.grandTotalRegularMinutes)}</p>
        <p><strong>Waktu Lembur:</strong> ${formatDurationHoursMinutes(timecardReport.grandTotalOvertimeMinutes)}</p>
        <p><strong>Kalkulasi Total Jam Kerja:</strong> ${formatDurationHoursMinutes(timecardReport.grandTotalWorkedMinutes)}</p>
      `;
      await sendEmailViaGmail(recipient, subject, htmlBody);
      setWorkspaceSuccessNotice(`Email laporan berhasil dikirim melalui Gmail ke ${recipient}!`);
    } catch (err: any) {
      setWorkspaceErrorNotice(err.message || 'Gagal mengirim email via Gmail');
    } finally {
      setWorkspaceLoading(false);
    }
  };

  const handleSubmitNewDept = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newDeptName.trim();
    if (!cleaned || !onAddNewDept) return;
    onAddNewDept(cleaned);
    setNewDeptName('');
  };

  const handleCommitRenameDept = (oldDept: string) => {
    const trimmed = editingDeptValue.trim();
    if (trimmed && trimmed !== oldDept && onRenameDept) {
      onRenameDept(oldDept, trimmed);
      if (selectedDept === oldDept) {
        setSelectedDept(trimmed);
      }
    }
    setEditingDept(null);
    setEditingDeptValue('');
  };

  const periodBadgeLabel =
    periodType === 'daily'
      ? 'LAPORAN HARIAN'
      : periodType === 'weekly'
      ? 'LAPORAN MINGGUAN'
      : 'LAPORAN BULANAN';

  let globalDailyIndex = 1;

  return (
    <div className="space-y-6">
      {/* Top Banner and Export Actions */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                LAPORAN HARIAN, MINGGUAN &amp; BULANAN
              </span>
              <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                Terpisah Reguler + Lembur &amp; Per Divisi
              </span>
            </div>
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white mt-1 flex items-center gap-2">
              <Calculator className="w-5 h-5 sm:w-6 sm:h-6 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Laporan Jam Kerja Reguler, Lembur &amp; Rekap Per Divisi</span>
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Menampilkan rincian jam masuk &amp; selesai harian, pemisahan Waktu Reguler vs Waktu Lembur, kalkulasi Total Jam Kerja, serta pengelompokan otomatis berdasarkan divisi.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canExportData && (
              <>
                <button
                  type="button"
                  disabled={pdfExporting}
                  onClick={handleExportLandscapePDF}
                  className="flex items-center gap-1.5 px-3.5 sm:px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-60"
                  title="Ekspor Laporan A4 Landscape dengan Logo Perusahaan (Setiap Divisi Dipisah Halaman Tersendiri + Lampiran Izin/Sakit/Cuti)"
                >
                  <FileText className="w-4 h-4 shrink-0" />
                  <span>
                    {pdfExporting
                      ? 'Menyiapkan PDF...'
                      : `Ekspor PDF Per Divisi (${periodType === 'daily' ? 'Harian' : periodType === 'weekly' ? 'Mingguan' : 'Bulanan'})`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer"
                  title="Unduh Excel Multi-Sheet (1 Worksheet Tersendiri per Divisi + Rekap & Log Detail)"
                >
                  <FileSpreadsheet className="w-4 h-4 shrink-0" />
                  <span>Ekspor Excel (Per Sheet Divisi)</span>
                </button>
                <button
                  type="button"
                  disabled={pdfExporting}
                  onClick={handleExportDailyFieldPDF}
                  className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-800 hover:bg-slate-900 dark:bg-slate-700 dark:hover:bg-slate-600 text-white rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer disabled:opacity-60"
                  title="Ekspor PDF Harian Lapangan Format Landscape Per Lembar Divisi (dengan Kolom Paraf & Admin Petugas)"
                >
                  <Printer className="w-4 h-4 shrink-0" />
                  <span>PDF Paraf Per Divisi</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setIs24HourFormat(!is24HourFormat)}
              className="flex items-center gap-1 px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-semibold transition cursor-pointer border border-slate-200 dark:border-slate-700"
              title="Ubah format jam 24 jam atau 12 jam AM/PM"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{is24HourFormat ? '24 Jam' : '12 AM/PM'}</span>
            </button>
          </div>
        </div>

        {/* Google Workspace Live Quick Actions */}
        <div className="p-3 bg-gradient-to-r from-blue-50/70 to-indigo-50/70 dark:from-slate-800/60 dark:to-indigo-950/40 rounded-xl border border-blue-200/60 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
              Integrasi Cloud Google Workspace:
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={workspaceLoading}
              onClick={handleSyncToGoogleSheets}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Sinkron ke Google Sheets</span>
            </button>
            <button
              type="button"
              disabled={workspaceLoading}
              onClick={handleBackupToGoogleDrive}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50"
            >
              <Cloud className="w-3.5 h-3.5" />
              <span>Backup Google Drive</span>
            </button>
            <button
              type="button"
              disabled={workspaceLoading}
              onClick={handleSendGmailReport}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Kirim via Gmail</span>
            </button>
          </div>
        </div>

        {/* Notice feedback */}
        {workspaceSuccessNotice && (
          <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 rounded-xl text-xs flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            <span>{workspaceSuccessNotice}</span>
          </div>
        )}
        {workspaceErrorNotice && (
          <div className="p-2.5 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 rounded-xl text-xs flex items-center gap-2">
            <Clock className="w-4 h-4 text-amber-500 shrink-0" />
            <span>{workspaceErrorNotice}</span>
          </div>
        )}

        {/* Filter Toolbar: Period Switcher, Date, Division + Atur Divisi, Search */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Pilih Jenis Laporan
            </label>
            <div className="grid grid-cols-3 gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setPeriodType('daily')}
                className={`py-1.5 text-center rounded text-xs font-bold transition cursor-pointer ${
                  periodType === 'daily'
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Harian
              </button>
              <button
                type="button"
                onClick={() => setPeriodType('weekly')}
                className={`py-1.5 text-center rounded text-xs font-bold transition cursor-pointer ${
                  periodType === 'weekly'
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Mingguan
              </button>
              <button
                type="button"
                onClick={() => setPeriodType('monthly')}
                className={`py-1.5 text-center rounded text-xs font-bold transition cursor-pointer ${
                  periodType === 'monthly'
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Bulanan
              </button>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              {periodType === 'daily'
                ? 'Pilih Tanggal'
                : periodType === 'weekly'
                ? 'Pilih Minggu'
                : 'Pilih Periode Bulan'}
            </label>
            {periodType === 'daily' ? (
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
              />
            ) : periodType === 'weekly' ? (
              <input
                type="week"
                value={selectedWeek}
                onChange={(e) => setSelectedWeek(e.target.value)}
                className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
              />
            ) : (
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
              />
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-semibold text-slate-500">
                Filter Divisi
              </label>
              {(onAddNewDept || onRenameDept || onDeleteDept) && (
                <button
                  type="button"
                  onClick={() => setIsDeptModalOpen(true)}
                  className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                >
                  <Settings2 className="w-3 h-3" />
                  Atur Divisi
                </button>
              )}
            </div>
            <SearchableDepartmentSelect
              options={masterDepartments}
              value={selectedDept}
              onChange={setSelectedDept}
              allowAll
              allLabel="Semua Divisi"
              totalCount={workers.length}
              placeholder="Pilih atau cari divisi..."
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Cari Nama / ID Pekerja
            </label>
            <div className="relative">
              <input
                type="text"
                placeholder="Ketik untuk memfilter..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full text-xs py-2 pl-8 pr-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 placeholder-slate-400"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
            </div>
          </div>
        </div>
      </div>

      {/* LIVE LANDSCAPE REPORT MODEL PREVIEW */}
      <div className="space-y-4">
        {/* Preview Mode Header & View Toggle Bar */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl px-4 py-3 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
            <Eye className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <span>
              Model Pratinjau Laporan Resmi (A4 Landscape •{' '}
              {splitSheetsByDivision
                ? `Dipisah ${timecardReport.departmentGroups.length} Lembar Divisi`
                : 'Tampilan Gabungan'}
              )
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Periode:{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {timecardReport.periodLabel}
              </strong>
            </span>
            <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700">
              <button
                type="button"
                onClick={() => setSplitSheetsByDivision(true)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  splitSheetsByDivision
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Layers className="w-3 h-3" />
                Per Lembar Divisi
              </button>
              <button
                type="button"
                onClick={() => setSplitSheetsByDivision(false)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer ${
                  !splitSheetsByDivision
                    ? 'bg-indigo-600 text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Gabung 1 Lembar
              </button>
            </div>
          </div>
        </div>

        {splitSheetsByDivision ? (
          <div className="space-y-6">
            {/* Compact Grand Recap Strip across all separated division sheets */}
            {timecardReport.departmentGroups.length > 1 && (
              <div className="bg-slate-900 dark:bg-slate-950 text-white rounded-2xl p-4 border border-slate-800 shadow-sm grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <div className="text-[10px] font-bold uppercase text-slate-400">
                    Total Lembar Laporan
                  </div>
                  <div className="text-base font-black text-white mt-0.5">
                    {timecardReport.departmentGroups.length} Lembar Divisi ({timecardReport.workersCount} Org)
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase text-emerald-400">
                    Grand Total Reguler
                  </div>
                  <div className="text-base font-black text-emerald-300 mt-0.5">
                    {formatDurationHoursMinutes(timecardReport.grandTotalRegularMinutes)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase text-amber-400">
                    Grand Total Lembur
                  </div>
                  <div className="text-base font-black text-amber-300 mt-0.5">
                    {formatDurationHoursMinutes(timecardReport.grandTotalOvertimeMinutes)}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold uppercase text-indigo-300">
                    Grand Total Jam Kerja
                  </div>
                  <div className="text-base font-black text-indigo-200 mt-0.5">
                    {formatDurationHoursMinutes(timecardReport.grandTotalWorkedMinutes)}
                  </div>
                </div>
              </div>
            )}

            {timecardReport.departmentGroups.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 rounded-2xl p-10 text-center text-xs text-slate-400">
                Belum ada pekerja terdaftar atau data presensi untuk ditampilkan pada periode ini.
              </div>
            ) : (
              timecardReport.departmentGroups.map((group, groupIdx) => {
                const totalSheets = timecardReport.departmentGroups.length;
                return (
                  <div
                    key={group.groupName}
                    className="bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 rounded-2xl shadow-md overflow-hidden"
                  >
                    {/* Sheet Top Marker Bar */}
                    <div className="px-4 py-2 bg-indigo-50 dark:bg-indigo-950/60 border-b border-indigo-200 dark:border-indigo-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-black text-indigo-900 dark:text-indigo-200 uppercase tracking-wide">
                        <Users className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        LEMBAR {groupIdx + 1} DARI {totalSheets} • DIVISI: {group.groupName} ({group.rows.length} Pekerja)
                      </span>
                      <span className="text-indigo-700 dark:text-indigo-300 font-semibold">
                        Halaman PDF &amp; Sheet Excel Tersendiri
                      </span>
                    </div>

                    {/* Corporate Kop Surat with Company Logo */}
                    <div className="bg-slate-900 text-white px-4 sm:px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b-4 border-indigo-600">
                      <div className="flex items-center gap-3 sm:gap-4">
                        <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0 shadow-md">
                          {activeProfile.logoUrl ? (
                            <img
                              src={activeProfile.logoUrl}
                              alt={activeProfile.name}
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <HardHat className="w-8 h-8 text-indigo-700" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-sm sm:text-lg font-black tracking-tight text-white truncate">
                            {activeProfile.name.toUpperCase()}
                          </div>
                          <div className="text-xs text-slate-300">
                            {activeProfile.subTitle} • Site: {activeProfile.geofence.locationName}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            {activeProfile.address} | Hotline: {activeProfile.hotline}
                          </div>
                        </div>
                      </div>

                      <div className="sm:text-right shrink-0">
                        <span className="inline-block px-3 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-black tracking-wider">
                          LEMBAR {groupIdx + 1}/{totalSheets} • {periodBadgeLabel}
                        </span>
                        <div className="text-xs text-slate-200 font-semibold mt-1.5">
                          Divisi: {group.groupName} • {timecardReport.periodLabel}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Total Lembar Ini: {formatDurationHoursMinutes(group.subtotalWorkedMinutes)} (Reguler + Lembur)
                        </div>
                      </div>
                    </div>

                    <div className="p-4 sm:p-5 space-y-4">
                      {/* Per-Division KPI Strip */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                          <div className="text-[10px] font-bold uppercase text-slate-500">
                            Divisi &amp; Anggota Tim
                          </div>
                          <div className="text-base font-black text-slate-900 dark:text-white mt-0.5 truncate">
                            {group.groupName}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {group.rows.length} Pekerja • {group.subtotalPresentDays} Hari Hadir
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60">
                          <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400">
                            Waktu Kerja Reguler
                          </div>
                          <div className="text-lg font-black text-emerald-700 dark:text-emerald-300 mt-0.5">
                            {formatDurationHoursMinutes(group.subtotalRegularMinutes)}
                          </div>
                          <div className="text-[10px] text-emerald-600/80 dark:text-emerald-400/80">
                            Jam kerja normal tim
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
                          <div className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400">
                            Waktu Lembur
                          </div>
                          <div className="text-lg font-black text-amber-700 dark:text-amber-300 mt-0.5">
                            {formatDurationHoursMinutes(group.subtotalOvertimeMinutes)}
                          </div>
                          <div className="text-[10px] text-amber-600/80 dark:text-amber-400/80">
                            Akumulasi lembur tim
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60">
                          <div className="text-[10px] font-bold uppercase text-indigo-700 dark:text-indigo-400">
                            Total Jam Kerja Lembar Ini
                          </div>
                          <div className="text-lg font-black text-indigo-700 dark:text-indigo-300 mt-0.5">
                            {formatDurationHoursMinutes(group.subtotalWorkedMinutes)}
                          </div>
                          <div className="text-[10px] text-indigo-600/80 dark:text-indigo-400/80">
                            Reguler + Lembur
                          </div>
                        </div>
                      </div>

                      {/* Table strictly for this Division Sheet */}
                      <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-xl">
                        {periodType === 'daily' ? (
                          <table className="w-full text-left text-xs border-collapse">
                            <thead>
                              <tr className="bg-slate-800 text-white text-[10px] uppercase tracking-wider">
                                <th className="py-2.5 px-3">No</th>
                                <th className="py-2.5 px-3">Kode</th>
                                <th className="py-2.5 px-3">Nama Pekerja</th>
                                <th className="py-2.5 px-3">Jabatan</th>
                                <th className="py-2.5 px-3 text-center">Jam Masuk</th>
                                <th className="py-2.5 px-3 text-center">Jam Selesai</th>
                                <th className="py-2.5 px-3 text-center">Waktu Reguler</th>
                                <th className="py-2.5 px-3 text-center">Waktu Lembur</th>
                                <th className="py-2.5 px-3 text-center">Total Jam Kerja</th>
                                <th className="py-2.5 px-3 text-center">Status</th>
                                <th className="py-2.5 px-3">Admin / Petugas</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {group.rows.map((row, rowIdx) => {
                                const entry = row.dailyEntries[selectedDate];
                                const isFutureUnscheduled = entry?.statusLabel === 'Belum Tanggalnya';
                                const nonPresentText = !entry?.checkInTime
                                  ? getPdfNonPresentStatusText(entry?.statusLabel)
                                  : null;
                                const nonPresentCls = isFutureUnscheduled
                                  ? 'text-slate-400 dark:text-slate-500 font-semibold'
                                  : nonPresentText === 'Sakit'
                                  ? 'text-pink-600 dark:text-pink-400 font-bold'
                                  : nonPresentText === 'Izin'
                                  ? 'text-blue-600 dark:text-blue-400 font-bold'
                                  : nonPresentText === 'Cuti'
                                  ? 'text-purple-600 dark:text-purple-400 font-bold'
                                  : 'text-red-600 dark:text-red-400 font-bold';
                                return (
                                  <tr
                                    key={row.worker.id}
                                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                  >
                                    <td className="py-2.5 px-3 text-slate-500">{rowIdx + 1}</td>
                                    <td className="py-2.5 px-3 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                                      {row.worker.code}
                                    </td>
                                    <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">
                                      {row.worker.name}
                                    </td>
                                    <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                                      {row.worker.role}
                                    </td>
                                    <td className="py-2.5 px-3 text-center">
                                      {entry?.checkInTime ? (
                                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                          {formatTimeDisplay(entry.checkInTime, is24HourFormat)}
                                        </span>
                                      ) : (
                                        <span className={`text-xs ${nonPresentCls}`}>{nonPresentText}</span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 text-center">
                                      {nonPresentText ? (
                                        <span className={`text-xs ${nonPresentCls}`}>{nonPresentText}</span>
                                      ) : entry?.checkOutTime ? (
                                        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                          {formatTimeDisplay(entry.checkOutTime, is24HourFormat)}
                                        </span>
                                      ) : (
                                        <span className="font-mono text-slate-400">--:--</span>
                                      )}
                                    </td>
                                    <td className="py-2.5 px-3 text-center font-bold text-emerald-600 dark:text-emerald-400">
                                      {entry?.regularMinutes
                                        ? formatDurationHoursMinutes(entry.regularMinutes)
                                        : '-'}
                                    </td>
                                    <td className="py-2.5 px-3 text-center text-amber-600 dark:text-amber-400 font-semibold">
                                      {entry?.overtimeMinutes
                                        ? formatDurationHoursMinutes(entry.overtimeMinutes)
                                        : '-'}
                                    </td>
                                    <td className="py-2.5 px-3 text-center font-black text-indigo-600 dark:text-indigo-400">
                                      {entry?.totalWorkedMinutes
                                        ? formatDurationHoursMinutes(entry.totalWorkedMinutes)
                                        : '-'}
                                    </td>
                                    <td className="py-2.5 px-3 text-center">
                                      <span
                                        className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                          entry?.statusLabel === 'Hadir'
                                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                            : entry?.statusLabel === 'Terlambat'
                                            ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                            : entry?.statusLabel === 'Lembur'
                                            ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                                            : entry?.statusLabel === 'Izin'
                                            ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                                            : entry?.statusLabel === 'Sakit'
                                            ? 'bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300'
                                            : entry?.statusLabel === 'Cuti'
                                            ? 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300'
                                            : entry?.statusLabel === 'Alfa'
                                            ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                                            : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                        }`}
                                      >
                                        {!entry?.statusLabel || entry.statusLabel === 'Alfa / Belum'
                                          ? 'Absen'
                                          : entry.statusLabel === 'Alfa'
                                          ? 'Absen'
                                          : entry.statusLabel}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                      {entry?.recordedBy || '-'}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                            <tfoot>
                              <tr className="bg-slate-900 text-white font-black text-xs">
                                <td colSpan={6} className="py-2.5 px-3 text-right uppercase tracking-wide">
                                  Total Divisi {group.groupName} ({group.rows.length} Pekerja):
                                </td>
                                <td className="py-2.5 px-3 text-center text-emerald-300">
                                  {formatDurationHoursMinutes(group.subtotalRegularMinutes)}
                                </td>
                                <td className="py-2.5 px-3 text-center text-amber-300">
                                  {formatDurationHoursMinutes(group.subtotalOvertimeMinutes)}
                                </td>
                                <td className="py-2.5 px-3 text-center text-indigo-200">
                                  {formatDurationHoursMinutes(group.subtotalWorkedMinutes)}
                                </td>
                                <td colSpan={2} className="py-2.5 px-3 text-center text-slate-300">
                                  {group.subtotalPresentDays} Hadir
                                </td>
                              </tr>
                            </tfoot>
                          </table>
                        ) : (
                          <table className="w-full text-left text-xs border-collapse">
                            <thead>
                              <tr className="bg-slate-800 text-white text-[10px] uppercase tracking-wider">
                                <th className="py-2.5 px-3 sticky left-0 z-10 bg-slate-800 min-w-[190px] border-r border-slate-700">
                                  Pekerja (Kode &amp; Jabatan)
                                </th>
                                {timecardReport.dates.map((d) => (
                                  <th
                                    key={d}
                                    className="py-2.5 px-2 text-center whitespace-nowrap border-r border-slate-700/70 min-w-[96px]"
                                  >
                                    {group.rows[0]?.dailyEntries[d]?.dayShortLabel || d.slice(5)}
                                  </th>
                                ))}
                                <th className="py-2.5 px-3 text-center sticky right-0 z-10 bg-indigo-900 min-w-[165px] border-l border-indigo-700">
                                  Reguler / Lembur / Total
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {group.rows.map((row, rowIdx) => (
                                <tr
                                  key={row.worker.id}
                                  className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                >
                                  <td className="py-2 px-3 sticky left-0 z-10 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-700">
                                    <div className="font-bold text-slate-900 dark:text-white truncate max-w-[180px]">
                                      {rowIdx + 1}. {row.worker.name}
                                    </div>
                                    <div className="text-[10px] text-slate-500 font-mono truncate max-w-[180px]">
                                      {row.worker.code} • {row.worker.role}
                                    </div>
                                  </td>

                                  {timecardReport.dates.map((d) => {
                                    const entry = row.dailyEntries[d];
                                    const isFutureUnscheduled = entry?.statusLabel === 'Belum Tanggalnya';
                                    const hasExplicitAbsence =
                                      entry &&
                                      !entry.checkInTime &&
                                      entry.statusLabel &&
                                      entry.statusLabel !== 'Alfa / Belum' &&
                                      !isFutureUnscheduled;
                                    const matrixStatusText = hasExplicitAbsence
                                      ? getPdfNonPresentStatusText(entry.statusLabel)
                                      : null;
                                    return (
                                      <td
                                        key={d}
                                        className="py-1.5 px-1.5 text-center border-r border-slate-100 dark:border-slate-800 whitespace-nowrap"
                                      >
                                        {entry && entry.checkInTime ? (
                                          <div className="leading-tight space-y-0.5">
                                            <div className="font-mono font-bold text-[10.5px] text-slate-800 dark:text-slate-100">
                                              {entry.checkInTime}-{entry.checkOutTime || '--:--'}
                                            </div>
                                            <div className="flex items-center justify-center gap-1 text-[9px] font-bold">
                                              <span className="text-emerald-600 dark:text-emerald-400">
                                                R:{formatCompactDuration(entry.regularMinutes)}
                                              </span>
                                              {entry.overtimeMinutes > 0 && (
                                                <span className="px-1 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300">
                                                  +L:{formatCompactDuration(entry.overtimeMinutes)}
                                                </span>
                                              )}
                                            </div>
                                            <div
                                              className={`text-[9px] font-bold ${
                                                entry.statusLabel === 'Terlambat'
                                                  ? 'text-amber-600 dark:text-amber-400'
                                                  : 'text-indigo-600 dark:text-indigo-400'
                                              }`}
                                            >
                                              Tot {formatCompactDuration(entry.totalWorkedMinutes)}
                                            </div>
                                          </div>
                                        ) : matrixStatusText ? (
                                          <span
                                            className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                              matrixStatusText === 'Sakit'
                                                ? 'bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300'
                                                : matrixStatusText === 'Izin'
                                                ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                                                : matrixStatusText === 'Cuti'
                                                ? 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300'
                                                : 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                                            }`}
                                          >
                                            {matrixStatusText}
                                          </span>
                                        ) : (
                                          <span className="text-slate-300 dark:text-slate-600 text-[11px]">
                                            -
                                          </span>
                                        )}
                                      </td>
                                    );
                                  })}

                                  <td className="py-2 px-3 text-left sticky right-0 z-10 bg-indigo-50/95 dark:bg-indigo-950/90 border-l border-indigo-200 dark:border-indigo-800 whitespace-nowrap">
                                    <div className="font-black text-[11px] text-indigo-700 dark:text-indigo-300">
                                      Total: {formatDurationHoursMinutes(row.totalWorkedMinutes)}
                                    </div>
                                    <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">
                                      Reguler: {formatDurationHoursMinutes(row.totalRegularMinutes)}
                                    </div>
                                    <div className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">
                                      Lembur: {row.totalOvertimeMinutes > 0 ? formatDurationHoursMinutes(row.totalOvertimeMinutes) : '-'} ({row.presentDays} hr)
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                            <tfoot>
                              <tr className="bg-slate-900 text-white font-black text-xs">
                                <td
                                  colSpan={timecardReport.dates.length + 1}
                                  className="py-2.5 px-3 text-right uppercase tracking-wide"
                                >
                                  Total Divisi {group.groupName} ({group.rows.length} Pekerja):
                                </td>
                                <td className="py-2.5 px-3 sticky right-0 z-10 bg-slate-900 border-l border-slate-700 whitespace-nowrap">
                                  <div className="text-indigo-200 font-black">
                                    Total: {formatDurationHoursMinutes(group.subtotalWorkedMinutes)}
                                  </div>
                                  <div className="text-[10px] font-semibold text-emerald-300">
                                    Reg: {formatDurationHoursMinutes(group.subtotalRegularMinutes)} • Lmb: {formatDurationHoursMinutes(group.subtotalOvertimeMinutes)}
                                  </div>
                                </td>
                              </tr>
                            </tfoot>
                          </table>
                        )}
                      </div>

                      {/* 3-Column Corporate Signature Footer specific to this Division Sheet */}
                      <div className="pt-3 border-t border-dashed border-slate-200 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-3 gap-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
                        <div>
                          <div>Dibuat Oleh,</div>
                          <div className="font-bold text-slate-800 dark:text-slate-200">
                            Admin Personalia
                          </div>
                          <div className="mt-6 text-slate-400">( ................................... )</div>
                        </div>
                        <div>
                          <div>Diperiksa Oleh,</div>
                          <div className="font-bold text-slate-800 dark:text-slate-200">
                            Ketua Divisi {group.groupName}
                          </div>
                          <div className="mt-6 text-slate-400">( ................................... )</div>
                        </div>
                        <div>
                          <div>Disetujui Oleh,</div>
                          <div className="font-bold text-slate-800 dark:text-slate-200">
                            Project Manager
                          </div>
                          <div className="mt-6 text-slate-400">( ................................... )</div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 border-2 border-slate-300 dark:border-slate-700 rounded-2xl shadow-md overflow-hidden">
            {/* Corporate Kop Surat with Company Logo */}
            <div className="bg-slate-900 text-white px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b-4 border-indigo-600">
              <div className="flex items-center gap-4">
                <div className="w-14 h-14 rounded-xl bg-white p-1.5 flex items-center justify-center shrink-0 shadow-md">
                  {activeProfile.logoUrl ? (
                    <img
                      src={activeProfile.logoUrl}
                      alt={activeProfile.name}
                      className="w-full h-full object-contain"
                    />
                  ) : (
                    <HardHat className="w-8 h-8 text-indigo-700" />
                  )}
                </div>
                <div>
                  <div className="text-base sm:text-lg font-black tracking-tight text-white">
                    {activeProfile.name.toUpperCase()}
                  </div>
                  <div className="text-xs text-slate-300">
                    {activeProfile.subTitle} • Site: {activeProfile.geofence.locationName}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {activeProfile.address} | Hotline: {activeProfile.hotline}
                  </div>
                </div>
              </div>

              <div className="sm:text-right shrink-0">
                <span className="inline-block px-3 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-black tracking-wider">
                  {periodBadgeLabel} • GABUNGAN
                </span>
                <div className="text-xs text-slate-200 font-semibold mt-1.5">
                  {timecardReport.periodLabel}
                </div>
                <div className="text-[10px] text-slate-400">
                  Kalkulasi Total: {formatDurationHoursMinutes(timecardReport.grandTotalWorkedMinutes)} (Reguler + Lembur)
                </div>
              </div>
            </div>

            {/* Report Body Table (Combined) */}
            <div className="p-4 sm:p-5 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Jumlah Pekerja &amp; Divisi</div>
                  <div className="text-lg font-black text-slate-900 dark:text-white mt-0.5">
                    {timecardReport.workersCount} Orang
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    {timecardReport.departmentGroups.length} Divisi • {totalDaysAll} Hari Kerja
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60">
                  <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400">
                    Waktu Kerja Reguler
                  </div>
                  <div className="text-lg font-black text-emerald-700 dark:text-emerald-300 mt-0.5">
                    {formatDurationHoursMinutes(timecardReport.grandTotalRegularMinutes)}
                  </div>
                  <div className="text-[10px] text-emerald-600/80 dark:text-emerald-400/80">
                    Jam kerja normal sebelum lembur
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
                  <div className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-400">
                    Waktu Lembur
                  </div>
                  <div className="text-lg font-black text-amber-700 dark:text-amber-300 mt-0.5">
                    {formatDurationHoursMinutes(timecardReport.grandTotalOvertimeMinutes)}
                  </div>
                  <div className="text-[10px] text-amber-600/80 dark:text-amber-400/80">
                    Akumulasi jam lembur lapangan
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60">
                  <div className="text-[10px] font-bold uppercase text-indigo-700 dark:text-indigo-400">
                    Kalkulasi Total Jam Kerja
                  </div>
                  <div className="text-lg font-black text-indigo-700 dark:text-indigo-300 mt-0.5">
                    {formatDurationHoursMinutes(timecardReport.grandTotalWorkedMinutes)}
                  </div>
                  <div className="text-[10px] text-indigo-600/80 dark:text-indigo-400/80">
                    Reguler + Lembur
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-xl">
                {periodType === 'daily' ? (
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-800 text-white text-[10px] uppercase tracking-wider">
                        <th className="py-2.5 px-3">No</th>
                        <th className="py-2.5 px-3">Kode</th>
                        <th className="py-2.5 px-3">Nama Pekerja</th>
                        <th className="py-2.5 px-3">Jabatan &amp; Divisi</th>
                        <th className="py-2.5 px-3 text-center">Jam Masuk</th>
                        <th className="py-2.5 px-3 text-center">Jam Selesai</th>
                        <th className="py-2.5 px-3 text-center">Waktu Reguler</th>
                        <th className="py-2.5 px-3 text-center">Waktu Lembur</th>
                        <th className="py-2.5 px-3 text-center">Total Jam Kerja</th>
                        <th className="py-2.5 px-3 text-center">Status</th>
                        <th className="py-2.5 px-3">Admin / Petugas</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {timecardReport.departmentGroups.length === 0 ? (
                        <tr>
                          <td colSpan={11} className="py-8 text-center text-slate-400">
                            Belum ada pekerja terdaftar untuk ditampilkan.
                          </td>
                        </tr>
                      ) : (
                        timecardReport.departmentGroups.map((group) => (
                          <React.Fragment key={group.groupName}>
                            <tr className="bg-indigo-50/90 dark:bg-indigo-950/60 border-y border-indigo-200 dark:border-indigo-800">
                              <td colSpan={11} className="py-2 px-3">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5 font-extrabold text-xs text-indigo-900 dark:text-indigo-200 uppercase tracking-wide">
                                    <Users className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                                    Divisi: {group.groupName} ({group.rows.length} Pekerja)
                                  </span>
                                  <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300">
                                    Hadir: {group.subtotalPresentDays} • Total: {formatDurationHoursMinutes(group.subtotalWorkedMinutes)}
                                  </span>
                                </div>
                              </td>
                            </tr>

                            {group.rows.map((row) => {
                              const entry = row.dailyEntries[selectedDate];
                              const no = globalDailyIndex++;
                              const isFutureUnscheduled = entry?.statusLabel === 'Belum Tanggalnya';
                              const nonPresentText = !entry?.checkInTime
                                ? getPdfNonPresentStatusText(entry?.statusLabel)
                                : null;
                              const nonPresentCls = isFutureUnscheduled
                                ? 'text-slate-400 dark:text-slate-500 font-semibold'
                                : nonPresentText === 'Sakit'
                                ? 'text-pink-600 dark:text-pink-400 font-bold'
                                : nonPresentText === 'Izin'
                                ? 'text-blue-600 dark:text-blue-400 font-bold'
                                : nonPresentText === 'Cuti'
                                ? 'text-purple-600 dark:text-purple-400 font-bold'
                                : 'text-red-600 dark:text-red-400 font-bold';
                              return (
                                <tr
                                  key={row.worker.id}
                                  className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                >
                                  <td className="py-2.5 px-3 text-slate-500">{no}</td>
                                  <td className="py-2.5 px-3 font-mono font-bold text-indigo-600 dark:text-indigo-400">
                                    {row.worker.code}
                                  </td>
                                  <td className="py-2.5 px-3 font-bold text-slate-900 dark:text-white">
                                    {row.worker.name}
                                  </td>
                                  <td className="py-2.5 px-3 text-slate-600 dark:text-slate-300">
                                    {row.worker.role} • <span className="text-slate-400">{row.worker.department}</span>
                                  </td>
                                  <td className="py-2.5 px-3 text-center">
                                    {entry?.checkInTime ? (
                                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                        {formatTimeDisplay(entry.checkInTime, is24HourFormat)}
                                      </span>
                                    ) : (
                                      <span className={`text-xs ${nonPresentCls}`}>{nonPresentText}</span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-center">
                                    {nonPresentText ? (
                                      <span className={`text-xs ${nonPresentCls}`}>{nonPresentText}</span>
                                    ) : entry?.checkOutTime ? (
                                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                        {formatTimeDisplay(entry.checkOutTime, is24HourFormat)}
                                      </span>
                                    ) : (
                                      <span className="font-mono text-slate-400">--:--</span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-3 text-center font-bold text-emerald-600 dark:text-emerald-400">
                                    {entry?.regularMinutes
                                      ? formatDurationHoursMinutes(entry.regularMinutes)
                                      : '-'}
                                  </td>
                                  <td className="py-2.5 px-3 text-center text-amber-600 dark:text-amber-400 font-semibold">
                                    {entry?.overtimeMinutes
                                      ? formatDurationHoursMinutes(entry.overtimeMinutes)
                                      : '-'}
                                  </td>
                                  <td className="py-2.5 px-3 text-center font-black text-indigo-600 dark:text-indigo-400">
                                    {entry?.totalWorkedMinutes
                                      ? formatDurationHoursMinutes(entry.totalWorkedMinutes)
                                      : '-'}
                                  </td>
                                  <td className="py-2.5 px-3 text-center">
                                    <span
                                      className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                        entry?.statusLabel === 'Hadir'
                                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                          : entry?.statusLabel === 'Terlambat'
                                          ? 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300'
                                          : entry?.statusLabel === 'Lembur'
                                          ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                                          : entry?.statusLabel === 'Izin'
                                          ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                                          : entry?.statusLabel === 'Sakit'
                                          ? 'bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300'
                                          : entry?.statusLabel === 'Cuti'
                                          ? 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300'
                                          : entry?.statusLabel === 'Alfa'
                                          ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                                          : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                                      }`}
                                    >
                                      {!entry?.statusLabel || entry.statusLabel === 'Alfa / Belum'
                                        ? 'Absen'
                                        : entry.statusLabel === 'Alfa'
                                        ? 'Absen'
                                        : entry.statusLabel}
                                    </span>
                                  </td>
                                  <td className="py-2.5 px-3 text-[11px] font-medium text-slate-600 dark:text-slate-300">
                                    {entry?.recordedBy || '-'}
                                  </td>
                                </tr>
                              );
                            })}

                            <tr className="bg-slate-100/90 dark:bg-slate-800/80 font-bold text-[11px]">
                              <td colSpan={6} className="py-2 px-3 text-right text-slate-700 dark:text-slate-300">
                                Subtotal Divisi {group.groupName}:
                              </td>
                              <td className="py-2 px-3 text-center text-emerald-700 dark:text-emerald-300">
                                {formatDurationHoursMinutes(group.subtotalRegularMinutes)}
                              </td>
                              <td className="py-2 px-3 text-center text-amber-700 dark:text-amber-300">
                                {formatDurationHoursMinutes(group.subtotalOvertimeMinutes)}
                              </td>
                              <td className="py-2 px-3 text-center text-indigo-700 dark:text-indigo-300">
                                {formatDurationHoursMinutes(group.subtotalWorkedMinutes)}
                              </td>
                              <td colSpan={2} className="py-2 px-3 text-center text-slate-500">
                                {group.subtotalPresentDays} Hadir
                              </td>
                            </tr>
                          </React.Fragment>
                        ))
                      )}
                    </tbody>
                    {timecardReport.rows.length > 0 && (
                      <tfoot>
                        <tr className="bg-slate-900 text-white font-black text-xs">
                          <td colSpan={6} className="py-2.5 px-3 text-right uppercase tracking-wide">
                            Grand Total Keseluruhan ({timecardReport.workersCount} Pekerja):
                          </td>
                          <td className="py-2.5 px-3 text-center text-emerald-300">
                            {formatDurationHoursMinutes(timecardReport.grandTotalRegularMinutes)}
                          </td>
                          <td className="py-2.5 px-3 text-center text-amber-300">
                            {formatDurationHoursMinutes(timecardReport.grandTotalOvertimeMinutes)}
                          </td>
                          <td className="py-2.5 px-3 text-center text-indigo-200">
                            {formatDurationHoursMinutes(timecardReport.grandTotalWorkedMinutes)}
                          </td>
                          <td colSpan={2} className="py-2.5 px-3 text-center text-slate-300">
                            {totalDaysAll} Hadir
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                ) : (
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-800 text-white text-[10px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 sticky left-0 z-10 bg-slate-800 min-w-[190px] border-r border-slate-700">
                          Pekerja (Kode &amp; Jabatan)
                        </th>
                        {timecardReport.dates.map((d) => (
                          <th
                            key={d}
                            className="py-2.5 px-2 text-center whitespace-nowrap border-r border-slate-700/70 min-w-[96px]"
                          >
                            {timecardReport.rows[0]?.dailyEntries[d]?.dayShortLabel || d.slice(5)}
                          </th>
                        ))}
                        <th className="py-2.5 px-3 text-center sticky right-0 z-10 bg-indigo-900 min-w-[165px] border-l border-indigo-700">
                          Reguler / Lembur / Total
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {timecardReport.departmentGroups.length === 0 ? (
                        <tr>
                          <td
                            colSpan={timecardReport.dates.length + 2}
                            className="py-8 text-center text-slate-400"
                          >
                            Belum ada data pekerja untuk periode ini.
                          </td>
                        </tr>
                      ) : (
                        timecardReport.departmentGroups.map((group) => (
                          <React.Fragment key={group.groupName}>
                            <tr className="bg-indigo-50/90 dark:bg-indigo-950/60 border-y border-indigo-200 dark:border-indigo-800">
                              <td
                                colSpan={timecardReport.dates.length + 2}
                                className="py-2 px-3 font-extrabold text-xs text-indigo-900 dark:text-indigo-200 uppercase tracking-wide"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="inline-flex items-center gap-1.5">
                                    <Users className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                                    Divisi: {group.groupName} ({group.rows.length} Pekerja)
                                  </span>
                                  <span className="text-[11px] font-semibold normal-case text-indigo-700 dark:text-indigo-300">
                                    Reguler: {formatDurationHoursMinutes(group.subtotalRegularMinutes)} • Lembur: {formatDurationHoursMinutes(group.subtotalOvertimeMinutes)} • Total: {formatDurationHoursMinutes(group.subtotalWorkedMinutes)}
                                  </span>
                                </div>
                              </td>
                            </tr>

                            {group.rows.map((row) => {
                              const no = globalDailyIndex++;
                              return (
                                <tr
                                  key={row.worker.id}
                                  className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                                >
                                  <td className="py-2 px-3 sticky left-0 z-10 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-700">
                                    <div className="font-bold text-slate-900 dark:text-white truncate max-w-[180px]">
                                      {no}. {row.worker.name}
                                    </div>
                                    <div className="text-[10px] text-slate-500 font-mono truncate max-w-[180px]">
                                      {row.worker.code} • {row.worker.role}
                                    </div>
                                  </td>

                                  {timecardReport.dates.map((d) => {
                                    const entry = row.dailyEntries[d];
                                    const isFutureUnscheduled = entry?.statusLabel === 'Belum Tanggalnya';
                                    const hasExplicitAbsence =
                                      entry &&
                                      !entry.checkInTime &&
                                      entry.statusLabel &&
                                      entry.statusLabel !== 'Alfa / Belum' &&
                                      !isFutureUnscheduled;
                                    const matrixStatusText = hasExplicitAbsence
                                      ? getPdfNonPresentStatusText(entry.statusLabel)
                                      : null;
                                    return (
                                      <td
                                        key={d}
                                        className="py-1.5 px-1.5 text-center border-r border-slate-100 dark:border-slate-800 whitespace-nowrap"
                                      >
                                        {entry && entry.checkInTime ? (
                                          <div className="leading-tight space-y-0.5">
                                            <div className="font-mono font-bold text-[10.5px] text-slate-800 dark:text-slate-100">
                                              {entry.checkInTime}-{entry.checkOutTime || '--:--'}
                                            </div>
                                            <div className="flex items-center justify-center gap-1 text-[9px] font-bold">
                                              <span className="text-emerald-600 dark:text-emerald-400">
                                                R:{formatCompactDuration(entry.regularMinutes)}
                                              </span>
                                              {entry.overtimeMinutes > 0 && (
                                                <span className="px-1 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300">
                                                  +L:{formatCompactDuration(entry.overtimeMinutes)}
                                                </span>
                                              )}
                                            </div>
                                            <div
                                              className={`text-[9px] font-bold ${
                                                entry.statusLabel === 'Terlambat'
                                                  ? 'text-amber-600 dark:text-amber-400'
                                                  : 'text-indigo-600 dark:text-indigo-400'
                                              }`}
                                            >
                                              Tot {formatCompactDuration(entry.totalWorkedMinutes)}
                                            </div>
                                          </div>
                                        ) : matrixStatusText ? (
                                          <span
                                            className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                              matrixStatusText === 'Sakit'
                                                ? 'bg-pink-100 text-pink-700 dark:bg-pink-950 dark:text-pink-300'
                                                : matrixStatusText === 'Izin'
                                                ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                                                : matrixStatusText === 'Cuti'
                                                ? 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300'
                                                : 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                                            }`}
                                          >
                                            {matrixStatusText}
                                          </span>
                                        ) : (
                                          <span className="text-slate-300 dark:text-slate-600 text-[11px]">
                                            -
                                          </span>
                                        )}
                                      </td>
                                    );
                                  })}

                                  <td className="py-2 px-3 text-left sticky right-0 z-10 bg-indigo-50/95 dark:bg-indigo-950/90 border-l border-indigo-200 dark:border-indigo-800 whitespace-nowrap">
                                    <div className="font-black text-[11px] text-indigo-700 dark:text-indigo-300">
                                      Total: {formatDurationHoursMinutes(row.totalWorkedMinutes)}
                                    </div>
                                    <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-semibold">
                                      Reguler: {formatDurationHoursMinutes(row.totalRegularMinutes)}
                                    </div>
                                    <div className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold">
                                      Lembur: {row.totalOvertimeMinutes > 0 ? formatDurationHoursMinutes(row.totalOvertimeMinutes) : '-'} ({row.presentDays} hr)
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}

                            <tr className="bg-slate-100 dark:bg-slate-800/80 font-bold text-[11px]">
                              <td
                                colSpan={timecardReport.dates.length + 1}
                                className="py-2 px-3 text-right text-slate-700 dark:text-slate-300"
                              >
                                Subtotal Divisi {group.groupName} ({group.rows.length} Pekerja):
                              </td>
                              <td className="py-2 px-3 sticky right-0 z-10 bg-slate-100 dark:bg-slate-800 border-l border-slate-200 dark:border-slate-700 whitespace-nowrap">
                                <div className="text-indigo-700 dark:text-indigo-300 font-black">
                                  Tot: {formatDurationHoursMinutes(group.subtotalWorkedMinutes)}
                                </div>
                                <div className="text-[10px] text-emerald-700 dark:text-emerald-400">
                                  Reg: {formatDurationHoursMinutes(group.subtotalRegularMinutes)} • Lmb: {formatDurationHoursMinutes(group.subtotalOvertimeMinutes)}
                                </div>
                              </td>
                            </tr>
                          </React.Fragment>
                        ))
                      )}
                    </tbody>
                    {timecardReport.rows.length > 0 && (
                      <tfoot>
                        <tr className="bg-slate-900 text-white font-black text-xs">
                          <td
                            colSpan={timecardReport.dates.length + 1}
                            className="py-2.5 px-3 text-right uppercase tracking-wide"
                          >
                            Grand Total Keseluruhan ({timecardReport.workersCount} Pekerja):
                          </td>
                          <td className="py-2.5 px-3 sticky right-0 z-10 bg-slate-900 border-l border-slate-700 whitespace-nowrap">
                            <div className="text-indigo-200 font-black">
                              Total: {formatDurationHoursMinutes(timecardReport.grandTotalWorkedMinutes)}
                            </div>
                            <div className="text-[10px] font-semibold text-emerald-300">
                              Reg: {formatDurationHoursMinutes(timecardReport.grandTotalRegularMinutes)} • Lmb: {formatDurationHoursMinutes(timecardReport.grandTotalOvertimeMinutes)}
                            </div>
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                )}
              </div>

              <div className="pt-3 border-t border-dashed border-slate-200 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-3 gap-4 text-center text-[11px] text-slate-500 dark:text-slate-400">
                <div>
                  <div>Dibuat Oleh,</div>
                  <div className="font-bold text-slate-800 dark:text-slate-200">
                    Admin Personalia
                  </div>
                  <div className="mt-6 text-slate-400">( ................................... )</div>
                </div>
                <div>
                  <div>Diperiksa Oleh,</div>
                  <div className="font-bold text-slate-800 dark:text-slate-200">
                    Ketua Divisi Masing-Masing
                  </div>
                  <div className="mt-6 text-slate-400">( ................................... )</div>
                </div>
                <div>
                  <div>Disetujui Oleh,</div>
                  <div className="font-bold text-slate-800 dark:text-slate-200">
                    Project Manager
                  </div>
                  <div className="mt-6 text-slate-400">( ................................... )</div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Attendance & Work-Hours Summary KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-semibold uppercase">
            Total Pekerja Terdata
          </div>
          <div className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white mt-1">
            {workerSummaries.length} Orang
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Tersebar di {groupedSummarySections.length} divisi aktif
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-semibold uppercase">
            Total Kehadiran Kerja
          </div>
          <div className="text-lg sm:text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
            {totalDaysAll} Man-Days
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Izin/Sakit/Cuti: {totalLeaveAll} hari
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-semibold uppercase">
            Total Waktu Reguler
          </div>
          <div className="text-lg sm:text-2xl font-black text-indigo-600 dark:text-indigo-400 mt-1">
            {formatDurationHoursMinutes(timecardReport.grandTotalRegularMinutes)}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Validasi QR &amp; Biometrik Kios
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs">
          <div className="text-xs text-slate-500 dark:text-slate-400 font-semibold uppercase">
            Total Waktu Lembur
          </div>
          <div className="text-lg sm:text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">
            {totalOvertimeAll} Jam
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Total kerja: {formatDurationHoursMinutes(timecardReport.grandTotalWorkedMinutes)}
          </div>
        </div>
      </div>

      {/* Separated Work-Hours Summary Table Grouped by Division */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Rincian Kehadiran, Waktu Reguler, Lembur &amp; Total Jam Kerja Per Divisi
            </h3>
            <span className="text-xs text-slate-500">
              Kalkulasi Total Jam Kerja = Waktu Reguler + Waktu Lembur
            </span>
          </div>
          <div className="text-xs font-mono text-slate-500">
            Total Data: {workerSummaries.length} pekerja ({groupedSummarySections.length} divisi)
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 font-semibold uppercase tracking-wider text-[10px]">
                <th className="py-3 px-4">Pekerja</th>
                <th className="py-3 px-4">Divisi &amp; Jabatan</th>
                <th className="py-3 px-4 text-center">Hadir</th>
                <th className="py-3 px-4 text-center">Izin / Sakit / Cuti</th>
                <th className="py-3 px-4 text-center">Terlambat</th>
                <th className="py-3 px-4 text-center">Waktu Reguler</th>
                <th className="py-3 px-4 text-center">Waktu Lembur</th>
                <th className="py-3 px-4 text-center">Total Jam Kerja</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {groupedSummarySections.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400 text-xs">
                    Belum ada data pekerja atau rekapitulasi jam kerja untuk ditampilkan.
                  </td>
                </tr>
              ) : (
                groupedSummarySections.map((sec) => (
                  <React.Fragment key={sec.groupName}>
                    <tr className="bg-indigo-50/80 dark:bg-indigo-950/50 border-y border-indigo-200 dark:border-indigo-800">
                      <td colSpan={8} className="py-2 px-4 font-extrabold text-xs text-indigo-900 dark:text-indigo-200 uppercase">
                        Divisi: {sec.groupName} ({sec.items.length} Pekerja)
                      </td>
                    </tr>
                    {sec.items.map((s) => (
                      <tr
                        key={s.worker.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            {hasWorkerPhoto(s.worker.avatarUrl) && (
                              <img
                                src={s.worker.avatarUrl}
                                alt={s.worker.name}
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                                }}
                                className="w-8 h-8 rounded-full object-cover border border-slate-200 dark:border-slate-700 bg-slate-200 shrink-0"
                              />
                            )}
                            <div>
                              <div className="font-bold text-slate-900 dark:text-slate-100">
                                {s.worker.name}
                              </div>
                              <div className="text-[10px] text-slate-500 font-mono">
                                {s.worker.code}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-800 dark:text-slate-200">
                            {s.worker.role}
                          </div>
                          <div className="text-[10px] text-slate-500">{s.worker.department}</div>
                        </td>
                        <td className="py-3 px-4 text-center font-bold text-slate-800 dark:text-slate-200">
                          {s.totalDaysPresent} Hari
                        </td>
                        <td className="py-3 px-4 text-center font-semibold text-blue-600 dark:text-blue-400">
                          {s.totalLeaveDays > 0 ? `${s.totalLeaveDays} Hari` : '-'}
                        </td>
                        <td className="py-3 px-4 text-center font-semibold text-red-600 dark:text-red-400">
                          {s.totalLateMinutes > 0 ? `${s.totalLateMinutes} mnt` : '-'}
                        </td>
                        <td className="py-3 px-4 text-center font-bold text-emerald-600 dark:text-emerald-400">
                          {formatDurationHoursMinutes(s.totalRegularMinutes)}
                        </td>
                        <td className="py-3 px-4 text-center font-bold text-amber-600 dark:text-amber-400">
                          {s.totalOvertimeMinutes > 0
                            ? formatDurationHoursMinutes(s.totalOvertimeMinutes)
                            : '-'}
                        </td>
                        <td className="py-3 px-4 text-center font-black text-indigo-600 dark:text-indigo-400">
                          {formatDurationHoursMinutes(s.totalWorkedMinutes)}
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-slate-100/80 dark:bg-slate-800/70 font-bold text-[11px]">
                      <td colSpan={2} className="py-2 px-4 text-right text-slate-700 dark:text-slate-300">
                        Subtotal {sec.groupName}:
                      </td>
                      <td className="py-2 px-4 text-center">{sec.subtotalDays} Hari</td>
                      <td className="py-2 px-4 text-center text-blue-700 dark:text-blue-300">
                        {sec.subtotalLeaveDays > 0 ? `${sec.subtotalLeaveDays} Hari` : '-'}
                      </td>
                      <td className="py-2 px-4 text-center text-red-700 dark:text-red-300">
                        {sec.subtotalLateMinutes > 0 ? `${sec.subtotalLateMinutes} mnt` : '-'}
                      </td>
                      <td className="py-2 px-4 text-center text-emerald-700 dark:text-emerald-300">
                        {formatDurationHoursMinutes(sec.subtotalRegularMinutes)}
                      </td>
                      <td className="py-2 px-4 text-center text-amber-700 dark:text-amber-300">
                        {formatDurationHoursMinutes(sec.subtotalOvertimeMinutes)}
                      </td>
                      <td className="py-2 px-4 text-center text-indigo-700 dark:text-indigo-300">
                        {formatDurationHoursMinutes(sec.subtotalWorkedMinutes)}
                      </td>
                    </tr>
                  </React.Fragment>
                ))
              )}
            </tbody>
            {groupedSummarySections.length > 0 && (
              <tfoot>
                <tr className="bg-slate-900 text-white font-black text-xs">
                  <td colSpan={2} className="py-2.5 px-4 text-right uppercase">
                    Grand Total ({workerSummaries.length} Pekerja):
                  </td>
                  <td className="py-2.5 px-4 text-center">{totalDaysAll} Hari</td>
                  <td className="py-2.5 px-4 text-center text-blue-300">
                    {totalLeaveAll > 0 ? `${totalLeaveAll} Hari` : '-'}
                  </td>
                  <td className="py-2.5 px-4 text-center text-red-300">
                    {totalLateMinutesAll > 0 ? `${totalLateMinutesAll} mnt` : '-'}
                  </td>
                  <td className="py-2.5 px-4 text-center text-emerald-300">
                    {formatDurationHoursMinutes(timecardReport.grandTotalRegularMinutes)}
                  </td>
                  <td className="py-2.5 px-4 text-center text-amber-300">
                    {formatDurationHoursMinutes(timecardReport.grandTotalOvertimeMinutes)}
                  </td>
                  <td className="py-2.5 px-4 text-center text-indigo-200">
                    {formatDurationHoursMinutes(timecardReport.grandTotalWorkedMinutes)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Quick Division Management Modal */}
      {isDeptModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-indigo-100 dark:bg-indigo-950 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <Building2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Atur Daftar Divisi / Departemen Proyek
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tambah, ubah nama, atau hapus divisi — otomatis sinkron ke data pekerja.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDeptModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {onAddNewDept && (
              <form onSubmit={handleSubmitNewDept} className="flex gap-2">
                <input
                  type="text"
                  placeholder="Nama divisi baru (misal: Divisi Finishing Interior)..."
                  value={newDeptName}
                  onChange={(e) => setNewDeptName(e.target.value)}
                  className="flex-1 text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  className="flex items-center gap-1 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah
                </button>
              </form>
            )}

            <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
              {masterDepartments.map((dept) => {
                const countInDept = workers.filter((w) => w.department === dept).length;
                const isEditing = editingDept === dept;
                return (
                  <div
                    key={dept}
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded-xl"
                  >
                    {isEditing ? (
                      <div className="flex-1 flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editingDeptValue}
                          onChange={(e) => setEditingDeptValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleCommitRenameDept(dept);
                            if (e.key === 'Escape') setEditingDept(null);
                          }}
                          autoFocus
                          className="flex-1 text-xs py-1 px-2 bg-white dark:bg-slate-900 border border-indigo-400 rounded-lg text-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleCommitRenameDept(dept)}
                          className="p-1.5 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                          title="Simpan"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingDept(null)}
                          className="p-1.5 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                          title="Batal"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                            {dept}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {countInDept} pekerja terdaftar
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {onRenameDept && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDept(dept);
                                setEditingDeptValue(dept);
                              }}
                              className="p-1.5 rounded-lg text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 cursor-pointer"
                              title="Ubah Nama Divisi"
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {onDeleteDept && (
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteDept(dept);
                                if (selectedDept === dept) setSelectedDept('ALL');
                              }}
                              className="p-1.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/60 cursor-pointer"
                              title="Hapus Divisi"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setIsDeptModalOpen(false)}
                className="px-4 py-2 bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-700 text-white text-xs font-bold rounded-xl cursor-pointer"
              >
                Selesai
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
