import React, { useState } from 'react';
import {
  TrendingUp,
  Award,
  Clock,
  Briefcase,
  Download,
  AlertCircle,
  Calendar,
  CheckCircle,
  BarChart3,
  Flame,
  ShieldCheck,
  Building2,
} from 'lucide-react';
import { Worker, AttendanceRecord, calculateDisciplineMetrics, CompanyProfile } from '../utils/attendanceLogic';
import { exportAnalyticsReportPDF } from '../utils/exportUtils';

interface AnalyticsDashboardProps {
  workers: Worker[];
  allRecords: AttendanceRecord[];
  companyProfile?: CompanyProfile;
  canExportData?: boolean;
}

export const AnalyticsDashboard: React.FC<AnalyticsDashboardProps> = ({
  workers,
  allRecords,
  companyProfile,
  canExportData = true,
}) => {
  const [selectedRange, setSelectedRange] = useState<'today' | 'week' | 'month'>('month');

  // Filter records based on selected range
  const records = allRecords; // Full dataset
  const activeDaysCount = Math.max(1, new Set(records.map((r) => r.date)).size);
  const expectedTotalManDays = workers.length * activeDaysCount;
  const metrics = calculateDisciplineMetrics(records, expectedTotalManDays);

  // Group metrics by department (penalize unscanned / absent workers accurately)
  const departments = Array.from(new Set(workers.map((w) => w.department)));
  const departmentStats = departments.map((dept) => {
    const deptWorkers = workers.filter((w) => w.department === dept);
    const deptRecords = records.filter((r) => deptWorkers.some((w) => w.id === r.workerId));
    const totalPresent = deptRecords.filter((r) => r.status === 'Hadir' || r.status === 'Terlambat').length;
    const totalLate = deptRecords.filter((r) => r.status === 'Terlambat').length;
    const totalOnTime = deptRecords.filter((r) => r.status === 'Hadir').length;
    const deptExpected = deptWorkers.length * activeDaysCount;
    const totalUnscanned = Math.max(0, deptExpected - totalPresent);
    const denominator = deptExpected > 0 ? Math.max(deptExpected, totalPresent) : totalPresent;
    const punctuality =
      totalPresent > 0 && denominator > 0
        ? Math.min(100, Math.round((totalOnTime / denominator) * 100))
        : 0;
    const prodHours = deptRecords.reduce((sum, r) => sum + (r.productiveHours || 0), 0);
    const overtimeHours = Number(
      (deptRecords.reduce((sum, r) => sum + (r.overtimeMinutes || 0), 0) / 60).toFixed(1)
    );

    return {
      name: dept,
      workerCount: deptWorkers.length,
      totalPresent,
      totalOnTime,
      totalLate,
      totalUnscanned,
      punctualityRate: punctuality,
      productiveHours: Number(prodHours.toFixed(1)),
      overtimeHours,
    };
  }).sort((a, b) => b.punctualityRate - a.punctualityRate);

  const handleDownloadPDF = () => {
    exportAnalyticsReportPDF(records, workers, companyProfile);
  };

  return (
    <div className="space-y-6">
      {/* Analytics Header & Direct PDF Download Button */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
              AUDIT &amp; PERFORMA KERJA
            </span>
            <span className="text-xs text-slate-400">Pembaruan Otomatis Real-time</span>
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-1 flex items-center gap-2">
            <BarChart3 className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
            Dasbor Analitik Kedisiplinan &amp; Produktivitas Harian
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Evaluasi indeks ketepatan waktu, efisiensi jam produktif, dan performa K3 setiap divisi konstruksi.
          </p>
        </div>

        <div className="flex items-center gap-3">
          {canExportData && (
            <button
              type="button"
              onClick={handleDownloadPDF}
              className="flex items-center gap-2 px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-semibold shadow-md shadow-indigo-600/20 transition cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Unduh Ringkasan Analitik (PDF)
            </button>
          )}
        </div>
      </div>

      {/* Main KPI Gauges */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Discipline Score */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Skor Kedisiplinan
            </span>
            <ShieldCheck className="w-5 h-5 text-indigo-500" />
          </div>
          <div className="my-3 flex items-baseline gap-2">
            <span className="text-4xl font-black text-slate-900 dark:text-white">
              {metrics.disciplineScore}%
            </span>
            <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              Target &gt; 85%
            </span>
          </div>
          {/* Progress Bar */}
          <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
            <div
              className={`h-2 rounded-full transition-all duration-500 ${
                metrics.disciplineScore >= 80 ? 'bg-indigo-600' : 'bg-amber-500'
              }`}
              style={{ width: `${metrics.disciplineScore}%` }}
            />
          </div>
          <span className="text-[11px] text-slate-400 mt-2">
            Dihitung dari rasio on-time, toleransi keterlambatan, dan perizinan.
          </span>
        </div>

        {/* Punctuality Rate */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Rasio Tepat Waktu
            </span>
            <Clock className="w-5 h-5 text-emerald-500" />
          </div>
          <div className="my-3 flex flex-wrap items-baseline gap-2">
            <span className="text-3xl sm:text-4xl font-black text-emerald-600 dark:text-emerald-400">
              {metrics.punctualityRate}%
            </span>
            <span className="text-xs font-semibold text-slate-500">
              {metrics.totalOnTime} tepat waktu dari {Math.max(expectedTotalManDays, metrics.totalPresent)} target
            </span>
          </div>
          <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-full h-2 overflow-hidden">
            <div
              className="h-2 rounded-full bg-emerald-500 transition-all duration-500"
              style={{ width: `${metrics.punctualityRate}%` }}
            />
          </div>
          <span className="text-[11px] text-slate-400 mt-2">
            {metrics.totalLate} terlambat • {metrics.totalAbsent} belum absen / tidak hadir.
          </span>
        </div>

        {/* Total Productive Hours */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between overflow-hidden">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Jam Produktif Terakumulasi
            </span>
            <Briefcase className="w-5 h-5 text-blue-500 shrink-0" />
          </div>
          <div className="my-3 flex flex-wrap items-baseline gap-2 min-w-0">
            <span className="text-3xl sm:text-4xl font-black text-slate-900 dark:text-white tabular-nums tracking-tight break-words">
              {Number(metrics.totalProductiveHours.toFixed(1)).toLocaleString('id-ID', {
                maximumFractionDigits: 1,
              })}
            </span>
            <span className="text-sm font-semibold text-slate-500 shrink-0">Jam Kerja Netto</span>
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-300 font-medium">
            Rata-rata <strong>{metrics.avgProductiveHours} jam / catatan hadir</strong> (setelah potongan 1 jam istirahat).
          </div>
          <span className="text-[11px] text-slate-400 mt-2">
            Fungsi: Mengukur total jam kerja efektif seluruh proyek untuk evaluasi kapasitas &amp; produktivitas tenaga kerja.
          </span>
        </div>

        {/* Overtime Hours */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Akumulasi Lembur (Overtime)
            </span>
            <Flame className="w-5 h-5 text-amber-500" />
          </div>
          <div className="my-3 flex items-baseline gap-2">
            <span className="text-4xl font-black text-amber-600 dark:text-amber-400">
              {metrics.totalOvertimeHours}
            </span>
            <span className="text-sm font-semibold text-slate-500">Jam Lembur</span>
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-300 font-medium">
            Terekam otomatis saat scan check-out melewati pukul 17:00 WIB.
          </div>
          <span className="text-[11px] text-slate-400 mt-2">
            Siap dikonversikan ke premi uang lembur bulanan.
          </span>
        </div>
      </div>

      {/* Department Ranking & Discipline League Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Building2 className="w-5 h-5 text-indigo-600 dark:text-indigo-400" />
              Peringkat Kedisiplinan per Divisi / Departemen
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Tinjauan performa ketepatan waktu dan kontribusi jam produktif di lapangan.
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 font-semibold uppercase tracking-wider text-[10px]">
                <th className="py-3 px-4">Peringkat &amp; Divisi</th>
                <th className="py-3 px-4">Tenaga Kerja</th>
                <th className="py-3 px-4">Presensi Valid</th>
                <th className="py-3 px-4">Terlambat</th>
                <th className="py-3 px-4">Indeks Ketepatan Waktu</th>
                <th className="py-3 px-4">Jam Produktif</th>
                <th className="py-3 px-4">Total Lembur</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {departmentStats.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-slate-400 text-xs">
                    Belum ada data karyawan atau divisi untuk dianalisis.
                  </td>
                </tr>
              ) : (
                departmentStats.map((dept, idx) => (
                <tr
                  key={dept.name}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                >
                  <td className="py-3 px-4">
                    <div className="flex items-center gap-3">
                      <span
                        className={`w-6 h-6 rounded-full flex items-center justify-center font-black text-xs ${
                          idx === 0
                            ? 'bg-amber-400 text-amber-950 shadow-xs'
                            : idx === 1
                            ? 'bg-slate-300 text-slate-900'
                            : idx === 2
                            ? 'bg-amber-700/60 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                        }`}
                      >
                        {idx + 1}
                      </span>
                      <div>
                        <div className="font-bold text-slate-900 dark:text-slate-100">
                          {dept.name}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-semibold text-slate-700 dark:text-slate-300">
                    {dept.workerCount} Orang
                  </td>
                  <td className="py-3 px-4 font-semibold text-slate-700 dark:text-slate-300">
                    {dept.totalPresent} Presensi
                  </td>
                  <td className="py-3 px-4">
                    <span
                      className={`font-semibold ${
                        dept.totalLate > 0
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {dept.totalLate} Orang
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    <div className="space-y-1">
                      <div className="flex justify-between items-center text-[11px] font-bold">
                        <span
                          className={
                            dept.punctualityRate >= 80
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }
                        >
                          {dept.punctualityRate}%
                        </span>
                      </div>
                      <div className="w-32 bg-slate-100 dark:bg-slate-800 rounded-full h-1.5 overflow-hidden">
                        <div
                          className={`h-1.5 rounded-full ${
                            dept.punctualityRate >= 80 ? 'bg-emerald-500' : 'bg-amber-500'
                          }`}
                          style={{ width: `${dept.punctualityRate}%` }}
                        />
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {dept.productiveHours} Jam
                  </td>
                  <td className="py-3 px-4 font-mono font-semibold text-amber-600 dark:text-amber-400">
                    {dept.overtimeHours} Jam
                  </td>
                </tr>
              )))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
