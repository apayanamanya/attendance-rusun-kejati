import React, { useState } from 'react';
import {
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Search,
  Filter,
  Eye,
  Info,
  Clock,
  UserX,
  History,
} from 'lucide-react';
import { AnomalyLog, Worker } from '../utils/attendanceLogic';
import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import { COMPANY_PROFILE } from '../data/mockData';

interface FraudAuditLogsProps {
  anomalies: AnomalyLog[];
  workers: Worker[];
  onResolveAnomaly: (anomalyId: string, resolvedBy: string, note: string) => void;
  currentUser: { name: string; roleTitle: string };
  canExportData?: boolean;
  canResolveAnomalies?: boolean;
}

export const FraudAuditLogs: React.FC<FraudAuditLogsProps> = ({
  anomalies,
  workers,
  onResolveAnomaly,
  currentUser,
  canExportData = true,
  canResolveAnomalies = true,
}) => {
  const [filterSeverity, setFilterSeverity] = useState<'ALL' | 'CRITICAL' | 'WARNING' | 'INFO'>('ALL');
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'UNRESOLVED' | 'RESOLVED'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedAnomaly, setSelectedAnomaly] = useState<AnomalyLog | null>(null);
  const [resolveNote, setResolveNote] = useState('');

  const filtered = anomalies.filter((a) => {
    const matchesSev = filterSeverity === 'ALL' || a.severity === filterSeverity;
    const matchesStat =
      filterStatus === 'ALL' ||
      (filterStatus === 'RESOLVED' && a.resolved) ||
      (filterStatus === 'UNRESOLVED' && !a.resolved);
    const matchesSearch =
      a.workerName.toLowerCase().includes(searchQuery.toLowerCase()) ||
      a.workerCode.toLowerCase().includes(searchQuery.toLowerCase()) ||
      a.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      a.type.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesSev && matchesStat && matchesSearch;
  });

  const handleOpenResolve = (a: AnomalyLog) => {
    setSelectedAnomaly(a);
    setResolveNote(
      a.type === 'LOW_BIOMETRIC_SCORE'
        ? 'Dikonfirmasi langsung oleh HRD: Pekerja memakai kacamata/masker debu, identitas terverifikasi manual.'
        : 'Telah diklarifikasi dengan petugas pos keamanan.'
    );
  };

  const handleConfirmResolve = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAnomaly) return;
    onResolveAnomaly(selectedAnomaly.id, `${currentUser.name} (${currentUser.roleTitle})`, resolveNote);
    setSelectedAnomaly(null);
  };

  const handleExportAuditExcel = () => {
    const wb = XLSX.utils.book_new();
    const rows = anomalies.map((a, i) => ({
      'No': i + 1,
      'ID Insiden': a.id,
      'Waktu Kejadian': a.timestamp,
      'Kode Pekerja': a.workerCode,
      'Nama Pekerja': a.workerName,
      'Kategori Anomali': a.type,
      'Tingkat Urgensi': a.severity,
      'Deskripsi Temuan': a.description,
      'Status Investigasi': a.resolved ? 'Selesai / Terverifikasi' : 'Belum Diverifikasi',
      'Pemeriksa': a.resolvedBy || '-',
      'Waktu Penyelesaian': a.resolvedAt || '-',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, 'Audit Kecurangan');
    XLSX.writeFile(wb, `Audit_Anomali_Presensi_${new Date().toISOString().substring(0, 10)}.xlsx`);
  };

  const handleExportAuditPDF = () => {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });

    const pageWidth = doc.internal.pageSize.getWidth();

    // Kop Surat
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 26, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(COMPANY_PROFILE.name, 14, 11);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text('LAPORAN AUDIT INTERNAL: DETEKSI KECURANGAN & ANOMALI PRESENSI PEKERJA', 14, 17);
    doc.text(`Waktu Cetak: ${new Date().toLocaleString('id-ID')} | Kerahasiaan: DOKUMEN INTERNAL HRD`, 14, 22);

    let y = 35;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    doc.text(`Daftar Temuan Keamanan & Integritas Data (${anomalies.length} Kasus)`, 14, y);

    y += 6;
    doc.setFillColor(241, 245, 249);
    doc.rect(14, y - 4, pageWidth - 28, 7, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(30, 41, 59);

    doc.text('NO', 16, y);
    doc.text('WAKTU', 24, y);
    doc.text('PEKERJA', 52, y);
    doc.text('TIPE ANOMALI', 95, y);
    doc.text('URGENSI', 140, y);
    doc.text('STATUS', 165, y);

    y += 6;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);

    anomalies.forEach((a, i) => {
      if (i % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(14, y - 3.5, pageWidth - 28, 6, 'F');
      }

      doc.setTextColor(15, 23, 42);
      doc.text(String(i + 1), 16, y);
      doc.text(a.timestamp.substring(11, 19) + ' WIB', 24, y);
      doc.text(`${a.workerName} (${a.workerCode})`, 52, y);
      doc.text(a.type, 95, y);

      if (a.severity === 'CRITICAL') {
        doc.setTextColor(220, 38, 38);
      } else {
        doc.setTextColor(217, 119, 6);
      }
      doc.text(a.severity, 140, y);

      if (a.resolved) {
        doc.setTextColor(16, 149, 106);
        doc.text('DIVERIFIKASI', 165, y);
      } else {
        doc.setTextColor(220, 38, 38);
        doc.text('PENDING', 165, y);
      }

      y += 6;
    });

    doc.save(`Audit_Internal_Kecurangan_${new Date().toISOString().substring(0, 10)}.pdf`);
  };

  const unresolvedCount = anomalies.filter((a) => !a.resolved).length;

  return (
    <div className="space-y-6">
      {/* Header and Stats */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-500/10 text-red-600 dark:text-red-400 border border-red-500/20">
                AUDIT TRAIL &amp; FRAUD PREVENTION
              </span>
              {unresolvedCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20 animate-pulse">
                  {unresolvedCount} Temuan Perlu Tindakan
                </span>
              )}
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-1 flex items-center gap-2">
              <ShieldAlert className="w-6 h-6 text-red-600 dark:text-red-400" />
              Log Aktivitas, Investigasi Anomali &amp; Manipulasi Data
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Pemantauan sistem otomatis terhadap upaya joki scan, pemindaian berulang, ketidaksesuaian biometrik wajah, dan lokasi di luar batas proyek.
            </p>
          </div>

          {canExportData && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportAuditExcel}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Ekspor Excel Audit
              </button>
              <button
                type="button"
                onClick={handleExportAuditPDF}
                className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer"
              >
                <FileText className="w-4 h-4" />
                Ekspor PDF Dokumen Audit
              </button>
            </div>
          )}
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Filter Tingkat Keparahan
            </label>
            <select
              value={filterSeverity}
              onChange={(e) => setFilterSeverity(e.target.value as any)}
              className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
            >
              <option value="ALL">Semua Tingkat Keparahan</option>
              <option value="CRITICAL">Kritis (Biometrik Gagal / Radius Ilegal)</option>
              <option value="WARNING">Peringatan (Scan Ganda / Terlambat Jauh)</option>
              <option value="INFO">Informasi</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Status Investigasi HRD
            </label>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value as any)}
              className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
            >
              <option value="ALL">Semua Status</option>
              <option value="UNRESOLVED">Menunggu Investigasi ({unresolvedCount})</option>
              <option value="RESOLVED">Telah Diverifikasi Selesai</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-500 mb-1">
              Cari Log
            </label>
            <div className="relative">
              <input
                type="text"
                placeholder="Cari kode pekerja, deskripsi..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full text-xs py-2 pl-8 pr-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200"
              />
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5 pointer-events-none" />
            </div>
          </div>
        </div>
      </div>

      {/* Anomaly Log Feed Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 font-semibold uppercase tracking-wider text-[10px]">
                <th className="py-3 px-4">Waktu &amp; ID</th>
                <th className="py-3 px-4">Pekerja</th>
                <th className="py-3 px-4">Kategori Anomali</th>
                <th className="py-3 px-4">Urgensi</th>
                <th className="py-3 px-4">Temuan &amp; Deskripsi Masalah</th>
                <th className="py-3 px-4">Status &amp; Penindak</th>
                <th className="py-3 px-4 text-right">Aksi Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400">
                    Tidak ditemukan catatan anomali kecurangan yang cocok.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="font-mono text-slate-800 dark:text-slate-200 font-semibold">
                        {item.timestamp.substring(11, 19)} WIB
                      </div>
                      <div className="text-[10px] text-slate-400 font-mono">
                        {item.timestamp.substring(0, 10)}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-bold text-slate-900 dark:text-slate-100">
                        {item.workerName}
                      </div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        {item.workerCode}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-mono font-semibold text-indigo-700 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/50 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-800">
                        {item.type}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          item.severity === 'CRITICAL'
                            ? 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-300 dark:border-red-800'
                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-800'
                        }`}
                      >
                        {item.severity === 'CRITICAL' ? (
                          <AlertTriangle className="w-3 h-3 text-red-600" />
                        ) : (
                          <Info className="w-3 h-3 text-amber-600" />
                        )}
                        {item.severity}
                      </span>
                    </td>
                    <td className="py-3 px-4 max-w-sm">
                      <p className="text-slate-700 dark:text-slate-300 font-medium">
                        {item.description}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      {item.resolved ? (
                        <div className="space-y-0.5">
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/50 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800">
                            <CheckCircle2 className="w-3 h-3" />
                            Diverifikasi
                          </span>
                          <div className="text-[9.5px] text-slate-400 truncate max-w-[140px]">
                            Oleh: {item.resolvedBy}
                          </div>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/50 px-2 py-0.5 rounded-full border border-red-200 dark:border-red-800 animate-pulse">
                          Belum Selesai
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {!item.resolved && canResolveAnomalies && (
                        <button
                          type="button"
                          onClick={() => handleOpenResolve(item)}
                          className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg font-semibold text-[11px] transition cursor-pointer"
                        >
                          Verifikasi
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Resolve Modal */}
      {selectedAnomaly && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 max-w-md w-full shadow-2xl animate-scaleIn">
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
              <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              Verifikasi &amp; Klarifikasi Temuan Audit
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
              Catat alasan klarifikasi untuk menutup temuan insiden {selectedAnomaly.id}.
            </p>

            <div className="bg-slate-50 dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs mb-4 space-y-1">
              <div>
                <strong>Pekerja:</strong> {selectedAnomaly.workerName} ({selectedAnomaly.workerCode})
              </div>
              <div>
                <strong>Insiden:</strong> {selectedAnomaly.type}
              </div>
              <div className="text-slate-600 dark:text-slate-400">
                {selectedAnomaly.description}
              </div>
            </div>

            <form onSubmit={handleConfirmResolve} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Catatan Klarifikasi HRD
                </label>
                <textarea
                  rows={3}
                  value={resolveNote}
                  onChange={(e) => setResolveNote(e.target.value)}
                  className="w-full text-xs p-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100"
                  required
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedAnomaly(null)}
                  className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-lg hover:bg-slate-200 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg shadow-sm transition cursor-pointer"
                >
                  Tandai Telah Diverifikasi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
