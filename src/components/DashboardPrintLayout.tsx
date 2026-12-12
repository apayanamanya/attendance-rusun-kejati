import React from 'react';
import {
  AttendanceRecord,
  CompanyProfile,
  Worker,
  formatDurationHoursMinutes,
  formatTimeDisplay,
  hasWorkerPhoto,
  isAbsenceOrLeaveStatus,
  formatAbsenceReasonSummary,
  getPdfNonPresentStatusText,
  groupAbsenceLeaveEntries,
  formatDateRangeIndonesian,
} from '../utils/attendanceLogic';

export interface DashboardPrintLayoutProps {
  companyProfile: CompanyProfile;
  workers: Worker[];
  filteredRecords: AttendanceRecord[];
  formattedDate: string;
  filterSummary: string;
  printedAtLabel: string;
  is24HourFormat: boolean;
  metrics: {
    totalPresent: number;
    totalOnTime: number;
    totalLate: number;
    totalAbsent: number;
    punctualityRate: number;
  };
  activeOnSite: number;
}

/**
 * Dedicated, always-light-mode PDF-friendly daily overview layout rendered
 * offscreen in the background before invoking `window.print()`.
 * Guarantees crisp A4 Landscape pagination even when Dark Mode is enabled.
 */
export const DashboardPrintLayout = React.forwardRef<HTMLDivElement, DashboardPrintLayoutProps>(
  (
    {
      companyProfile,
      workers,
      filteredRecords,
      formattedDate,
      filterSummary,
      printedAtLabel,
      is24HourFormat,
      metrics,
      activeOnSite,
    },
    ref
  ) => {
    const presentPct = Math.round((metrics.totalPresent / (workers.length || 1)) * 100);
    const absenceEntries = groupAbsenceLeaveEntries(filteredRecords);

    return (
      <div
        ref={ref}
        data-testid="dashboard-print-sheet"
        aria-hidden="true"
        className="dashboard-bg-print-sheet bg-white text-slate-950 font-sans"
      >
        {/* Corporate Header */}
        <div className="border-b-2 border-slate-900 pb-3 mb-4 print-avoid-break">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {companyProfile.logoUrl && (
                <img
                  src={companyProfile.logoUrl}
                  alt={companyProfile.name}
                  loading="eager"
                  decoding="sync"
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
              <div className="text-xs font-black uppercase tracking-wider text-slate-950">
                RINGKASAN PRESENSI HARIAN LAPANGAN
              </div>
              <div className="text-xs font-bold text-indigo-700 mt-0.5">{formattedDate}</div>
              <div className="text-[10px] text-slate-600 mt-0.5">
                Dicetak: {printedAtLabel} WIB • {filterSummary}
              </div>
            </div>
          </div>
        </div>

        {/* 6-Column KPI Summary Row */}
        <div className="grid grid-cols-6 gap-2.5 mb-4 print-avoid-break">
          <div className="bg-slate-50 border border-slate-300 rounded-lg p-2.5">
            <div className="text-[10px] font-semibold text-slate-600">Total Tenaga Kerja</div>
            <div className="text-xl font-black text-slate-950 mt-1">{workers.length}</div>
            <div className="text-[9px] text-slate-500 mt-0.5">Terdaftar di Proyek</div>
          </div>

          <div className="bg-emerald-50/70 border border-emerald-300 rounded-lg p-2.5">
            <div className="text-[10px] font-semibold text-emerald-800">Hadir Hari Ini</div>
            <div className="text-xl font-black text-emerald-700 mt-1">{metrics.totalPresent}</div>
            <div className="text-[9px] text-emerald-700 mt-0.5">{presentPct}% dari total</div>
          </div>

          <div className="bg-blue-50/70 border border-blue-300 rounded-lg p-2.5">
            <div className="text-[10px] font-semibold text-blue-800">Tepat Waktu</div>
            <div className="text-xl font-black text-blue-700 mt-1">{metrics.totalOnTime}</div>
            <div className="text-[9px] text-blue-700 mt-0.5">{metrics.punctualityRate}% Punctual</div>
          </div>

          <div className="bg-amber-50/70 border border-amber-300 rounded-lg p-2.5">
            <div className="text-[10px] font-semibold text-amber-800">Terlambat</div>
            <div className="text-xl font-black text-amber-700 mt-1">{metrics.totalLate}</div>
            <div className="text-[9px] text-amber-700 mt-0.5">Perlu konfirmasi HRD</div>
          </div>

          <div className="bg-cyan-50/70 border border-cyan-300 rounded-lg p-2.5">
            <div className="text-[10px] font-semibold text-cyan-800">Aktif di Lapangan</div>
            <div className="text-xl font-black text-cyan-700 mt-1">{activeOnSite}</div>
            <div className="text-[9px] text-cyan-700 mt-0.5">Belum check-out</div>
          </div>

          <div className="bg-red-50/70 border border-red-300 rounded-lg p-2.5">
            <div className="text-[10px] font-semibold text-red-800">Belum Absen</div>
            <div className="text-xl font-black text-red-700 mt-1">{metrics.totalAbsent}</div>
            <div className="text-[9px] text-red-700 mt-0.5">Belum terdeteksi di pos</div>
          </div>
        </div>

        {/* Attendance Log Table */}
        <div className="border border-slate-300 rounded-lg overflow-visible bg-white">
          <div className="px-3 py-2 border-b border-slate-300 bg-slate-100 flex items-center justify-between text-xs font-bold text-slate-900">
            <span>Daftar Kehadiran Hari Ini ({filteredRecords.length} Catatan)</span>
            <span className="font-mono text-[10px] text-slate-600">
              Format Jam: {is24HourFormat ? '24 Jam (WIB)' : '12 Jam (AM/PM)'}
            </span>
          </div>

          <table className="w-full text-left text-[11px] border-collapse">
            <thead>
              <tr className="bg-slate-50 text-slate-900 border-b border-slate-300 font-bold uppercase tracking-wider text-[9px]">
                <th className="py-2 px-2.5 w-8 text-center">No</th>
                <th className="py-2 px-2.5">Pekerja</th>
                <th className="py-2 px-2.5">Divisi &amp; Jabatan</th>
                <th className="py-2 px-2.5">Jam Masuk</th>
                <th className="py-2 px-2.5">Jam Keluar</th>
                <th className="py-2 px-2.5">Status</th>
                <th className="py-2 px-2.5">Admin / Petugas</th>
                <th className="py-2 px-2.5">Catatan / Anomali</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-6 text-center text-slate-500">
                    Tidak ada catatan presensi yang cocok dengan filter saat ini.
                  </td>
                </tr>
              ) : (
                filteredRecords.map((r, index) => {
                  const worker = workers.find((w) => w.id === r.workerId);
                  return (
                    <tr key={r.id} className={index % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'}>
                      <td className="py-2 px-2.5 text-center font-mono text-slate-600">
                        {index + 1}
                      </td>
                      <td className="py-2 px-2.5">
                        <div className="flex items-center gap-2">
                          {hasWorkerPhoto(worker?.avatarUrl) && (
                            <img
                              src={worker!.avatarUrl}
                              alt={r.workerName}
                              loading="eager"
                              decoding="sync"
                              className="w-6 h-6 rounded-full object-cover border border-slate-300 shrink-0"
                            />
                          )}
                          <div>
                            <div className="font-bold text-slate-950">{r.workerName}</div>
                            <div className="text-[9px] text-slate-600 font-mono">{r.workerCode}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-2 px-2.5">
                        <div className="font-semibold text-slate-900">{r.role}</div>
                        <div className="text-[9px] text-slate-600">{r.department}</div>
                      </td>
                      <td className="py-2 px-2.5">
                        {isAbsenceOrLeaveStatus(r.status) ? (
                          <span className="font-bold text-slate-800">
                            {getPdfNonPresentStatusText(r.status)}
                          </span>
                        ) : (
                          <>
                            <span className="font-mono font-semibold text-slate-950">
                              {formatTimeDisplay(r.checkInTime, is24HourFormat)}
                            </span>
                            {r.lateMinutes > 0 && (
                              <div className="text-[9px] text-amber-700 font-bold">
                                +{formatDurationHoursMinutes(r.lateMinutes)}
                              </div>
                            )}
                          </>
                        )}
                      </td>
                      <td className="py-2 px-2.5">
                        {isAbsenceOrLeaveStatus(r.status) ? (
                          <span className="font-bold text-slate-700">
                            {getPdfNonPresentStatusText(r.status)}
                          </span>
                        ) : r.checkOutTime ? (
                          <span className="font-mono font-semibold text-slate-950">
                            {formatTimeDisplay(r.checkOutTime, is24HourFormat)}
                          </span>
                        ) : (
                          <span className="inline-block text-[9px] font-bold text-cyan-800 bg-cyan-50 px-1.5 py-0.5 rounded border border-cyan-300">
                            Di Lokasi
                          </span>
                        )}
                        {r.overtimeHours ? (
                          <div className="text-[9px] text-amber-700 font-bold">
                            Lembur: {r.overtimeHours} Jam
                          </div>
                        ) : null}
                      </td>
                      <td className="py-2 px-2.5">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[9px] font-bold border ${
                            r.status === 'Hadir'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                              : r.status === 'Terlambat'
                              ? 'bg-amber-50 text-amber-800 border-amber-300'
                              : r.status === 'Lembur'
                              ? 'bg-indigo-50 text-indigo-800 border-indigo-300'
                              : r.status === 'Izin'
                              ? 'bg-blue-50 text-blue-800 border-blue-300'
                              : r.status === 'Sakit'
                              ? 'bg-pink-50 text-pink-800 border-pink-300'
                              : r.status === 'Cuti'
                              ? 'bg-purple-50 text-purple-800 border-purple-300'
                              : 'bg-red-50 text-red-800 border-red-300'
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="py-2 px-2.5">
                        <div className="font-semibold text-slate-900">
                          {r.recordedBy || 'Petugas Pos Kios'}
                        </div>
                        <div className="text-[9px] text-slate-500">
                          {isAbsenceOrLeaveStatus(r.status) ? 'Input HRD' : r.verificationMethod}
                        </div>
                      </td>
                      <td className="py-2 px-2.5 text-slate-700">
                        {formatAbsenceReasonSummary(r)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Optional Attachment Block: Lampiran Absen, Izin, Sakit & Cuti */}
        {absenceEntries.length > 0 && (
          <div className="mt-4 border border-slate-300 rounded-lg overflow-visible bg-white print-avoid-break">
            <div className="px-3 py-2 border-b border-slate-300 bg-indigo-50 flex items-center justify-between text-xs font-bold text-slate-900">
              <span>
                Lampiran Catatan Absen, Izin, Sakit &amp; Jadwal Cuti ({absenceEntries.length} Catatan)
              </span>
              <span className="text-[10px] font-semibold text-indigo-700">
                Terlampir Resmi pada Absen Hardcopy
              </span>
            </div>
            <table className="w-full text-left text-[10px] border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-900 border-b border-slate-300 font-bold uppercase tracking-wider text-[9px]">
                  <th className="py-1.5 px-2 w-7 text-center">No</th>
                  <th className="py-1.5 px-2">Pekerja &amp; Divisi</th>
                  <th className="py-1.5 px-2">Status &amp; Kategori</th>
                  <th className="py-1.5 px-2">Rentang Tanggal</th>
                  <th className="py-1.5 px-2">Alasan &amp; Bukti Surat</th>
                  <th className="py-1.5 px-2">Diinput Oleh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {absenceEntries.map((entry, idx) => (
                  <tr key={entry.groupKey} className={idx % 2 === 1 ? 'bg-slate-50/60' : 'bg-white'}>
                    <td className="py-1.5 px-2 text-center font-mono text-slate-600">{idx + 1}</td>
                    <td className="py-1.5 px-2">
                      <div className="font-bold text-slate-950">{entry.workerName}</div>
                      <div className="text-[9px] text-slate-600 font-mono">
                        {entry.workerCode} • {entry.department}
                      </div>
                    </td>
                    <td className="py-1.5 px-2">
                      <div className="font-bold text-slate-900">{entry.status}</div>
                      <div className="text-[9px] text-slate-600">{entry.category}</div>
                    </td>
                    <td className="py-1.5 px-2">
                      <div className="font-semibold text-slate-900">
                        {formatDateRangeIndonesian(entry.startDate, entry.endDate)}
                      </div>
                      <div className="text-[9px] text-slate-600">{entry.durationDays} Hari</div>
                    </td>
                    <td className="py-1.5 px-2 text-slate-700">
                      <div>{entry.reason}</div>
                      {entry.status === 'Sakit' && (
                        <div className="text-[9px] font-semibold text-pink-700 mt-0.5">
                          {entry.attachmentFileName
                            ? `Lampiran Bukti: ${entry.attachmentFileName}`
                            : entry.hasDoctorNote
                            ? 'Surat Keterangan Dokter: Ada'
                            : 'Tanpa Surat Dokter'}
                        </div>
                      )}
                    </td>
                    <td className="py-1.5 px-2 font-semibold text-slate-900">
                      {entry.recordedBy || 'Admin HRD'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* 3-Column Field Approval Signature Footer */}
        <div className="pt-6 mt-5 print-avoid-break">
          <div className="grid grid-cols-3 gap-8 text-center text-xs text-slate-900">
            <div>
              <p className="font-semibold">Dibuat Oleh,</p>
              <p className="text-[10px] text-slate-600">Admin Personalia</p>
              <div className="h-14" />
              <div className="border-t border-slate-700 mx-6 pt-1 font-bold">
                ( ________________________ )
              </div>
            </div>
            <div>
              <p className="font-semibold">Diperiksa Oleh,</p>
              <p className="text-[10px] text-slate-600">Ketua Divisi Masing-Masing</p>
              <div className="h-14" />
              <div className="border-t border-slate-700 mx-6 pt-1 font-bold">
                ( ________________________ )
              </div>
            </div>
            <div>
              <p className="font-semibold">Disetujui Oleh,</p>
              <p className="text-[10px] text-slate-600">Project Manager</p>
              <div className="h-14" />
              <div className="border-t border-slate-700 mx-6 pt-1 font-bold">
                ( ________________________ )
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }
);

DashboardPrintLayout.displayName = 'DashboardPrintLayout';
