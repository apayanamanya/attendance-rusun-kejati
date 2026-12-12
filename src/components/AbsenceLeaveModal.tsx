import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Calendar,
  CalendarRange,
  FileText,
  HeartPulse,
  UserX,
  CheckCircle2,
  AlertTriangle,
  X,
  ClipboardList,
  Search,
  Upload,
  FileCheck2,
  Trash2,
  UserCheck,
  Image as ImageIcon,
} from 'lucide-react';
import {
  Worker,
  AttendanceRecord,
  AbsenceLeaveStatus,
  ABSENCE_CATEGORY_PRESETS,
  buildAbsenceLeaveRecords,
  expandDateRangeInclusive,
  formatDateRangeIndonesian,
  getLocalTodayDateStr,
} from '../utils/attendanceLogic';

export interface AbsenceLeaveModalProps {
  isOpen: boolean;
  workers: Worker[];
  initialWorkerId?: string;
  initialStatus?: AbsenceLeaveStatus;
  defaultDateStr: string;
  geofence?: { lat: number; lng: number };
  recordedBy?: string;
  onClose: () => void;
  onSaveRecords: (records: AttendanceRecord[], summaryMessage: string) => void;
}

const STATUS_META: Record<
  AbsenceLeaveStatus,
  {
    label: string;
    subtitle: string;
    placeholder: string;
    activeClass: string;
    badgeClass: string;
    icon: React.ReactNode;
  }
> = {
  Izin: {
    label: 'Izin',
    subtitle: 'Catat pekerja izin tidak masuk beserta keperluan spesifiknya',
    placeholder: 'Contoh: Mengurus perpanjangan KTP & surat keluarga di kelurahan...',
    activeClass: 'bg-blue-600 text-white border-blue-600 shadow-sm',
    badgeClass: 'bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200',
    icon: <ClipboardList className="w-4 h-4" />,
  },
  Sakit: {
    label: 'Sakit',
    subtitle: 'Catat keluhan sakit, unggah foto/PDF surat dokter, dan lama istirahat',
    placeholder: 'Contoh: Demam tinggi 38.5°C dan istirahat sesuai anjuran dokter klinik...',
    activeClass: 'bg-pink-600 text-white border-pink-600 shadow-sm',
    badgeClass: 'bg-pink-50 dark:bg-pink-950/50 border-pink-200 dark:border-pink-800 text-pink-800 dark:text-pink-200',
    icon: <HeartPulse className="w-4 h-4" />,
  },
  Cuti: {
    label: 'Atur Cuti',
    subtitle: 'Atur jadwal cuti (tanggal mulai – tanggal selesai) beserta jenis & alasannya',
    placeholder: 'Contoh: Cuti tahunan untuk acara keluarga / pulang kampung...',
    activeClass: 'bg-purple-600 text-white border-purple-600 shadow-sm',
    badgeClass: 'bg-purple-50 dark:bg-purple-950/50 border-purple-200 dark:border-purple-800 text-purple-800 dark:text-purple-200',
    icon: <CalendarRange className="w-4 h-4" />,
  },
  Alfa: {
    label: 'Absen / Alfa',
    subtitle: 'Catat penyebab pekerja tidak hadir / absen di lapangan',
    placeholder: 'Contoh: Tidak hadir tanpa kabar, dihubungi via WhatsApp belum merespons...',
    activeClass: 'bg-red-600 text-white border-red-600 shadow-sm',
    badgeClass: 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200',
    icon: <UserX className="w-4 h-4" />,
  },
};

const MAX_PDF_BYTES = 2 * 1024 * 1024; // 2 MB max for PDF storage safety

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => resolve(rawUrl);
      img.onload = () => {
        const maxDim = 1200;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export const AbsenceLeaveModal: React.FC<AbsenceLeaveModalProps> = ({
  isOpen,
  workers,
  initialWorkerId,
  initialStatus = 'Izin',
  defaultDateStr,
  geofence,
  recordedBy,
  onClose,
  onSaveRecords,
}) => {
  const [status, setStatus] = useState<AbsenceLeaveStatus>(initialStatus);
  const [workerId, setWorkerId] = useState<string>(initialWorkerId || workers[0]?.id || '');
  const [workerSearch, setWorkerSearch] = useState<string>('');
  const [isWorkerDropdownOpen, setIsWorkerDropdownOpen] = useState<boolean>(false);
  const [category, setCategory] = useState<string>(ABSENCE_CATEGORY_PRESETS[initialStatus][0]);
  const [customLeaveCategory, setCustomLeaveCategory] = useState<string>('');
  const [reason, setReason] = useState<string>('');
  const [startDate, setStartDate] = useState<string>(defaultDateStr);
  const [endDate, setEndDate] = useState<string>(defaultDateStr);
  const [hasDoctorNote, setHasDoctorNote] = useState<boolean>(true);
  const [attachmentDataUrl, setAttachmentDataUrl] = useState<string | undefined>(undefined);
  const [attachmentFileName, setAttachmentFileName] = useState<string | undefined>(undefined);
  const [attachmentMimeType, setAttachmentMimeType] = useState<string | undefined>(undefined);
  const [isProcessingFile, setIsProcessingFile] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const defaultId = initialWorkerId || workers[0]?.id || '';
    const defaultWorker = workers.find((w) => w.id === defaultId);
    setStatus(initialStatus);
    setWorkerId(defaultId);
    setWorkerSearch(defaultWorker ? `${defaultWorker.code} — ${defaultWorker.name}` : '');
    setIsWorkerDropdownOpen(false);
    setCategory(ABSENCE_CATEGORY_PRESETS[initialStatus][0]);
    setCustomLeaveCategory('');
    setReason('');
    setStartDate(defaultDateStr);
    setEndDate(defaultDateStr);
    setHasDoctorNote(true);
    setAttachmentDataUrl(undefined);
    setAttachmentFileName(undefined);
    setAttachmentMimeType(undefined);
    setIsProcessingFile(false);
    setErrorMessage(null);
  }, [isOpen, initialWorkerId, initialStatus, defaultDateStr, workers]);

  const selectedWorker = useMemo(
    () => workers.find((w) => w.id === workerId) || null,
    [workers, workerId]
  );

  const filteredWorkers = useMemo(() => {
    const q = workerSearch.trim().toLowerCase();
    if (!q) return workers;
    // If the search input matches the already-selected formatted label, show all workers so switching is effortless
    if (
      selectedWorker &&
      q === `${selectedWorker.code} — ${selectedWorker.name}`.toLowerCase()
    ) {
      return workers;
    }
    return workers.filter(
      (w) =>
        w.code.toLowerCase().includes(q) ||
        w.name.toLowerCase().includes(q) ||
        (w.department || '').toLowerCase().includes(q) ||
        (w.role || '').toLowerCase().includes(q)
    );
  }, [workers, workerSearch, selectedWorker]);

  if (!isOpen) return null;

  const todayDateStr = getLocalTodayDateStr();

  const handleStatusChange = (nextStatus: AbsenceLeaveStatus) => {
    setStatus(nextStatus);
    setCategory(ABSENCE_CATEGORY_PRESETS[nextStatus][0]);
    setCustomLeaveCategory('');
    if (nextStatus === 'Alfa') {
      const clampedStart = startDate > todayDateStr ? todayDateStr : startDate;
      const clampedEnd = endDate > todayDateStr ? todayDateStr : endDate < clampedStart ? clampedStart : endDate;
      setStartDate(clampedStart);
      setEndDate(clampedEnd);
    } else if (nextStatus === 'Sakit' && startDate > todayDateStr) {
      setStartDate(todayDateStr);
      if (endDate < todayDateStr) setEndDate(todayDateStr);
    }
    setErrorMessage(null);
  };

  const handleSelectWorker = (worker: Worker) => {
    setWorkerId(worker.id);
    setWorkerSearch(`${worker.code} — ${worker.name}`);
    setIsWorkerDropdownOpen(false);
    setErrorMessage(null);
  };

  const handleAttachmentUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMessage(null);

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isImage = file.type.startsWith('image/');

    if (!isPdf && !isImage) {
      setErrorMessage('Format file tidak didukung. Unggah foto (JPG/PNG/WebP) atau dokumen PDF.');
      e.target.value = '';
      return;
    }

    if (isPdf && file.size > MAX_PDF_BYTES) {
      setErrorMessage('Ukuran file PDF maksimal 2 MB agar dapat tersimpan dengan aman.');
      e.target.value = '';
      return;
    }

    setIsProcessingFile(true);
    try {
      if (isImage) {
        const compressed = await compressImageToDataUrl(file);
        setAttachmentDataUrl(compressed);
        setAttachmentFileName(file.name);
        setAttachmentMimeType('image/jpeg');
        setHasDoctorNote(true);
      } else {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('Gagal membaca file PDF.'));
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(file);
        });
        setAttachmentDataUrl(dataUrl);
        setAttachmentFileName(file.name);
        setAttachmentMimeType('application/pdf');
        setHasDoctorNote(true);
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Gagal memproses file bukti surat sakit.'
      );
    } finally {
      setIsProcessingFile(false);
      e.target.value = '';
    }
  };

  const handleClearAttachment = () => {
    setAttachmentDataUrl(undefined);
    setAttachmentFileName(undefined);
    setAttachmentMimeType(undefined);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const rangeCheck = expandDateRangeInclusive(startDate, endDate || startDate);
  const computedDays = rangeCheck.dates.length;
  const meta = STATUS_META[status];
  const isCustomLeaveSelected = status === 'Cuti' && category === 'Cuti Lainnya';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const worker = workers.find((w) => w.id === workerId);
    if (!worker) {
      setErrorMessage('Ketik kode pekerja atau nama lalu pilih pekerja dari daftar.');
      return;
    }

    const finalCategory =
      isCustomLeaveSelected && customLeaveCategory.trim()
        ? `Cuti Lainnya: ${customLeaveCategory.trim()}`
        : category;

    const { records, error } = buildAbsenceLeaveRecords({
      worker,
      status,
      category: finalCategory,
      reason,
      startDate,
      endDate: endDate || startDate,
      hasDoctorNote: status === 'Sakit' ? hasDoctorNote : undefined,
      attachmentDataUrl: status === 'Sakit' ? attachmentDataUrl : undefined,
      attachmentFileName: status === 'Sakit' ? attachmentFileName : undefined,
      attachmentMimeType: status === 'Sakit' ? attachmentMimeType : undefined,
      geofence,
      recordedBy: recordedBy || 'Admin HRD',
      referenceTodayDate: todayDateStr,
    });

    if (error || records.length === 0) {
      setErrorMessage(error || 'Gagal menyimpan data ketidakhadiran.');
      return;
    }

    const rangeText = formatDateRangeIndonesian(startDate, endDate || startDate);
    const summaryMessage = `${status} (${finalCategory}) untuk ${worker.name} berhasil dicatat oleh ${recordedBy || 'Admin HRD'} • ${rangeText} (${records.length} hari).`;
    onSaveRecords(records, summaryMessage);
    onClose();
  };

  return (
    <div className="no-print fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-6 max-w-xl w-full shadow-2xl max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Catat Absen, Izin, Sakit &amp; Atur Jadwal Cuti</span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{meta.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup form ketidakhadiran"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 pt-4">
          {/* 4-Tab Status Selector */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(['Izin', 'Sakit', 'Cuti', 'Alfa'] as AbsenceLeaveStatus[]).map((item) => {
              const isSelected = status === item;
              return (
                <button
                  key={item}
                  type="button"
                  onClick={() => handleStatusChange(item)}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    isSelected
                      ? STATUS_META[item].activeClass
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {STATUS_META[item].icon}
                  <span>{STATUS_META[item].label}</span>
                </button>
              );
            })}
          </div>

          {/* Searchable Worker Combobox (by Code, Name, Division, or Role) */}
          <div className="relative">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Cari &amp; Pilih Pekerja (Ketik Kode Pekerja atau Nama)
            </label>
            {workers.length === 0 ? (
              <div className="p-3 bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-lg text-xs text-amber-800 dark:text-amber-300">
                Belum ada data pekerja terdaftar. Tambahkan pekerja terlebih dahulu di menu Kelola Data Pekerja.
              </div>
            ) : (
              <>
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={workerSearch}
                    onFocus={() => setIsWorkerDropdownOpen(true)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setWorkerSearch(val);
                      setIsWorkerDropdownOpen(true);
                      // Clear selection if user edits text away from exact match
                      const exact = workers.find(
                        (w) =>
                          w.code.toLowerCase() === val.trim().toLowerCase() ||
                          w.name.toLowerCase() === val.trim().toLowerCase()
                      );
                      if (exact) {
                        setWorkerId(exact.id);
                      } else if (!val.trim()) {
                        setWorkerId('');
                      }
                    }}
                    placeholder="Ketik kode (mis. EMP-101) atau nama pekerja..."
                    className="w-full pl-9 pr-9 py-2.5 text-xs bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white font-semibold placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  {workerSearch && (
                    <button
                      type="button"
                      onClick={() => {
                        setWorkerSearch('');
                        setWorkerId('');
                        setIsWorkerDropdownOpen(true);
                      }}
                      title="Hapus pencarian"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {isWorkerDropdownOpen && (
                  <div className="mt-1.5 max-h-48 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredWorkers.length === 0 ? (
                      <div className="px-3 py-3 text-xs text-slate-500 dark:text-slate-400 text-center">
                        Tidak ada pekerja dengan kode atau nama &ldquo;{workerSearch}&rdquo;.
                      </div>
                    ) : (
                      filteredWorkers.slice(0, 40).map((w) => {
                        const isPicked = w.id === workerId;
                        return (
                          <button
                            key={w.id}
                            type="button"
                            onClick={() => handleSelectWorker(w)}
                            className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-xs transition cursor-pointer ${
                              isPicked
                                ? 'bg-indigo-50 dark:bg-indigo-950/60 text-indigo-800 dark:text-indigo-200'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="font-bold truncate">
                                <span className="font-mono text-indigo-600 dark:text-indigo-400 mr-1.5">
                                  {w.code}
                                </span>
                                {w.name}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                {w.role} • Divisi {w.department}
                              </div>
                            </div>
                            {isPicked && (
                              <CheckCircle2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                )}

                {selectedWorker && !isWorkerDropdownOpen && (
                  <div className="mt-1.5 px-3 py-1.5 rounded-lg bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/70 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-indigo-900 dark:text-indigo-200 truncate">
                      Terpilih: <strong className="font-mono">{selectedWorker.code}</strong> —{' '}
                      <strong>{selectedWorker.name}</strong> ({selectedWorker.role} • Divisi{' '}
                      {selectedWorker.department})
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsWorkerDropdownOpen(true)}
                      className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline shrink-0 cursor-pointer"
                    >
                      Ganti
                    </button>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Optional guidance when Alfa is selected */}
          {status === 'Alfa' && (
            <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800/70 text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
              <strong>Opsional:</strong> Jika pekerja hanya tidak hadir 1 hari tanpa perlu catatan alasan khusus, tidak perlu dimasukkan di sini — biarkan kosong dari data kehadiran aktual.
            </div>
          )}

          {/* Category / Hal Apa */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              {status === 'Izin'
                ? 'Izin Karena Hal Apa?'
                : status === 'Sakit'
                ? 'Kategori Kondisi Sakit'
                : status === 'Cuti'
                ? 'Jenis Cuti'
                : 'Absen / Alfa Karena Hal Apa?'}
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ABSENCE_CATEGORY_PRESETS[status].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setCategory(preset)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                    category === preset
                      ? 'bg-indigo-600 text-white border-indigo-600 shadow-2xs'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            {isCustomLeaveSelected && (
              <div className="mt-2.5">
                <label className="block text-[11px] font-semibold text-purple-800 dark:text-purple-300 mb-1">
                  Tulis Jenis Cuti Lainnya (Opsional)
                </label>
                <input
                  type="text"
                  value={customLeaveCategory}
                  onChange={(e) => setCustomLeaveCategory(e.target.value)}
                  placeholder="Misal: Cuti Urusan Adat, Cuti Pindah Rumah, Cuti Pendidikan..."
                  className="w-full text-xs py-2 px-3 bg-purple-50/50 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800 rounded-xl text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500"
                />
              </div>
            )}
          </div>

          {/* Doctor's Note & Proof Upload (Only for Sakit) */}
          {status === 'Sakit' && (
            <div className="space-y-2.5 p-3.5 rounded-xl bg-pink-50/70 dark:bg-pink-950/30 border border-pink-200 dark:border-pink-800/70">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasDoctorNote}
                  onChange={(e) => setHasDoctorNote(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded text-pink-600 focus:ring-pink-500"
                />
                <div className="text-xs">
                  <div className="font-bold text-pink-900 dark:text-pink-200">
                    Melampirkan Surat Keterangan Dokter / Bukti Sakit
                  </div>
                  <div className="text-[11px] text-pink-700/80 dark:text-pink-300/80">
                    Centang dan/atau unggah foto atau file PDF surat sakit dari klinik/rumah sakit.
                  </div>
                </div>
              </label>

              <div className="pt-1">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  onChange={handleAttachmentUpload}
                  className="hidden"
                />

                {!attachmentDataUrl ? (
                  <button
                    type="button"
                    disabled={isProcessingFile}
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border border-dashed border-pink-300 dark:border-pink-700 bg-white/80 dark:bg-slate-900/70 hover:bg-pink-100/60 dark:hover:bg-pink-950/50 text-pink-800 dark:text-pink-200 text-xs font-bold transition cursor-pointer disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4 shrink-0" />
                    <span>
                      {isProcessingFile
                        ? 'Memproses bukti surat sakit...'
                        : 'Unggah Foto atau PDF Surat Sakit (Maks. 2 MB)'}
                    </span>
                  </button>
                ) : (
                  <div className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-pink-200 dark:border-pink-800">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {attachmentMimeType?.startsWith('image/') ? (
                        <img
                          src={attachmentDataUrl}
                          alt="Preview surat sakit"
                          className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 flex items-center justify-center text-red-600 dark:text-red-400 shrink-0">
                          <FileCheck2 className="w-5 h-5" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate flex items-center gap-1">
                          {attachmentMimeType?.startsWith('image/') && (
                            <ImageIcon className="w-3.5 h-3.5 text-pink-600 shrink-0" />
                          )}
                          <span className="truncate">{attachmentFileName || 'Bukti Surat Sakit'}</span>
                        </div>
                        <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold">
                          {attachmentMimeType === 'application/pdf'
                            ? 'Dokumen PDF terlampir'
                            : 'Foto surat sakit terlampir (siap cetak di PDF)'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="px-2 py-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 rounded-lg cursor-pointer"
                      >
                        Ganti
                      </button>
                      <button
                        type="button"
                        onClick={handleClearAttachment}
                        title="Hapus lampiran"
                        className="p-1.5 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Date Range Picker (Atur Waktu Cuti / Durasi Izin / Sakit / Absen) */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <CalendarRange className="w-4 h-4 text-indigo-500" />
                {status === 'Cuti'
                  ? 'Atur Waktu Cuti (Tanggal Mulai – Selesai)'
                  : `Tanggal & Durasi ${status}`}
              </span>
              {computedDays > 0 && !rangeCheck.error && (
                <span className="px-2 py-0.5 rounded-md bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold">
                  {computedDays} Hari
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Tanggal Mulai
                </label>
                <input
                  type="date"
                  value={startDate}
                  max={status === 'Alfa' || status === 'Sakit' ? todayDateStr : undefined}
                  onChange={(e) => {
                    const nextStart = e.target.value;
                    setStartDate(nextStart);
                    if (!endDate || endDate < nextStart) {
                      setEndDate(nextStart);
                    }
                    setErrorMessage(null);
                  }}
                  required
                  className="w-full text-xs py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Tanggal Selesai
                </label>
                <input
                  type="date"
                  value={endDate}
                  min={startDate}
                  max={status === 'Alfa' ? todayDateStr : undefined}
                  onChange={(e) => {
                    setEndDate(e.target.value);
                    setErrorMessage(null);
                  }}
                  required
                  className="w-full text-xs py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white font-mono"
                />
              </div>
            </div>

            {status === 'Alfa' && (
              <div className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                Absen (Alfa) hanya dapat dicatat untuk hari ini atau tanggal sebelumnya — tidak bisa untuk tanggal yang belum tiba.
              </div>
            )}

            {rangeCheck.error ? (
              <div className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                {rangeCheck.error}
              </div>
            ) : (
              <div className="text-[11px] text-slate-600 dark:text-slate-400">
                Otomatis tercatat di rekap presensi untuk tanggal{' '}
                <strong className="text-slate-900 dark:text-slate-200">
                  {formatDateRangeIndonesian(startDate, endDate)}
                </strong>{' '}
                ({computedDays} hari) dan dapat dicetak sebagai lampiran absen hardcopy.
              </div>
            )}
          </div>

          {/* Written Reason (Required) */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-500" />
              <span>
                Alasan Detail {status === 'Alfa' ? 'Absen / Ketidakhadiran' : status}{' '}
                <span className="text-red-500">*</span>
              </span>
            </label>
            <textarea
              rows={3}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder={meta.placeholder}
              required
              className="w-full text-xs py-2.5 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {errorMessage && (
            <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* Footer Actions + Recorded By Attribution */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
              <UserCheck className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
              <span>
                Diinput oleh:{' '}
                <strong className="text-slate-800 dark:text-slate-200">
                  {recordedBy || 'Admin HRD'}
                </strong>
              </span>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={workers.length === 0 || Boolean(rangeCheck.error) || isProcessingFile}
                className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  Simpan {status === 'Cuti' ? `Jadwal Cuti (${computedDays} Hari)` : status}
                </span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
