import React, { useState, useEffect, useMemo } from 'react';
import {
  Worker,
  CompanyProfile,
  hasWorkerPhoto,
} from '../utils/attendanceLogic';
import { exportIdCardsAndStickersPDF } from '../utils/exportUtils';
import { SearchableDepartmentSelect } from './SearchableDepartmentSelect';
import QRCode from 'qrcode';
import {
  FileText,
  HardHat,
  Plus,
  Download,
  Maximize2,
  X,
  CheckSquare,
  Square,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  Search,
} from 'lucide-react';

interface IdCardStickerGeneratorProps {
  workers: Worker[];
  departments?: string[];
  companyProfile: CompanyProfile;
  onOpenAddWorker?: () => void;
  onOpenEditWorker?: (w: Worker) => void;
  onRequestDeleteWorker?: (w: Worker) => void;
}

export const IdCardStickerGenerator: React.FC<IdCardStickerGeneratorProps> = ({
  workers,
  departments = [],
  companyProfile,
  onOpenAddWorker,
}) => {
  // Multi-select worker IDs for "multiply cetak beberapa pekerja"
  const [selectedWorkerIds, setSelectedWorkerIds] = useState<string[]>(() => workers.map((w) => w.id));
  const [formatType, setFormatType] = useState<'id_card' | 'helmet_sticker'>('id_card');
  const [cardOrientation, setCardOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [cardSize, setCardSize] = useState<'large' | 'cr80'>('large');
  const [stickerShape, setStickerShape] = useState<'round' | 'square'>('round');
  const [stickerSize, setStickerSize] = useState<'large' | 'standard'>('large');
  const [qrCodeUrls, setQrCodeUrls] = useState<Record<string, string>>({});
  const [selectedDepartment, setSelectedDepartment] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [printMultiplier, setPrintMultiplier] = useState<number>(1);
  const [previewingWorker, setPreviewingWorker] = useState<Worker | null>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [pdfNotice, setPdfNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Sync newly added workers into selection if all previous were selected
  useEffect(() => {
    setSelectedWorkerIds((prev) => {
      const validPrev = prev.filter((id) => workers.some((w) => w.id === id));
      if (validPrev.length === 0 && workers.length > 0 && prev.length === 0) {
        return workers.map((w) => w.id);
      }
      // Automatically select newly added workers
      const newIds = workers.filter((w) => !prev.includes(w.id)).map((w) => w.id);
      return validPrev.length > 0 ? [...validPrev, ...newIds] : prev;
    });
  }, [workers]);

  const toggleWorkerSelection = (workerId: string) => {
    setSelectedWorkerIds((prev) =>
      prev.includes(workerId) ? prev.filter((id) => id !== workerId) : [...prev, workerId]
    );
  };

  const handleSelectAllWorkers = () => {
    const visibleIds = matchingSearchWorkers.map((w) => w.id);
    setSelectedWorkerIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
  };

  const handleClearWorkers = () => {
    if (selectedDepartment === 'ALL' && !searchQuery.trim()) {
      setSelectedWorkerIds([]);
    } else {
      const visibleSet = new Set(matchingSearchWorkers.map((w) => w.id));
      setSelectedWorkerIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    }
  };

  // Generate real high-resolution QR codes for all workers
  useEffect(() => {
    const generateAllQrs = async () => {
      const urls: Record<string, string> = {};
      for (const worker of workers) {
        try {
          // Payload contains worker JSON or standard formatted string for quick scan
          const payload = JSON.stringify({
            code: worker.code,
            id: worker.id,
            name: worker.name,
            dept: worker.department,
            token: worker.faceFeatureToken,
          });
          const dataUrl = await QRCode.toDataURL(payload, {
            errorCorrectionLevel: 'H',
            margin: 1,
            width: 320,
            color: {
              dark: '#0f172a',
              light: '#ffffff',
            },
          });
          urls[worker.id] = dataUrl;
        } catch (err) {
          console.error('Failed to generate QR for worker', worker.id, err);
        }
      }
      setQrCodeUrls(urls);
    };

    generateAllQrs();
  }, [workers]);

  const departmentOptions = useMemo(() => {
    return Array.from(
      new Set([...departments, ...workers.map((w) => w.department)].filter(Boolean))
    );
  }, [departments, workers]);

  const departmentCounts = useMemo(() => {
    const map: Record<string, number> = {};
    workers.forEach((w) => {
      if (w.department) {
        map[w.department] = (map[w.department] || 0) + 1;
      }
    });
    return map;
  }, [workers]);

  const matchingSearchWorkers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return workers.filter((w) => {
      const matchesDept = selectedDepartment === 'ALL' || w.department === selectedDepartment;
      const matchesQuery =
        !q ||
        w.name.toLowerCase().includes(q) ||
        w.code.toLowerCase().includes(q) ||
        w.role.toLowerCase().includes(q) ||
        w.department.toLowerCase().includes(q);
      return matchesDept && matchesQuery;
    });
  }, [workers, selectedDepartment, searchQuery]);

  const baseFilteredWorkers = matchingSearchWorkers.filter((w) =>
    selectedWorkerIds.includes(w.id)
  );

  // Multiple copies generation based on printMultiplier
  const filteredWorkers = React.useMemo(() => {
    const count = Math.max(1, Math.min(10, printMultiplier));
    if (count === 1) return baseFilteredWorkers;
    const multiplied: Worker[] = [];
    for (let i = 0; i < count; i++) {
      multiplied.push(...baseFilteredWorkers);
    }
    return multiplied;
  }, [baseFilteredWorkers, printMultiplier]);

  const handleExportPdf = async () => {
    if (filteredWorkers.length === 0) {
      setPdfNotice({
        type: 'error',
        text: 'Pilih minimal 1 pekerja di daftar bawah sebelum mengunduh dokumen PDF.',
      });
      return;
    }

    setIsGeneratingPdf(true);
    setPdfNotice(null);
    try {
      const result = await exportIdCardsAndStickersPDF({
        workers: filteredWorkers,
        companyProfile,
        formatType,
        cardOrientation,
        cardSize,
        stickerShape,
        stickerSize,
        qrCodeUrls,
      });
      setPdfNotice({
        type: 'success',
        text: `PDF siap cetak berhasil diunduh: ${result.filename} (${result.itemCount} unit • ${result.pageCount} halaman A4).`,
      });
    } catch (err: any) {
      setPdfNotice({
        type: 'error',
        text: err?.message || 'Gagal membuat dokumen PDF. Silakan coba lagi.',
      });
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Configuration Header / Controls - Hidden on print */}
      <div className="no-print bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-5 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
          <div className="min-w-0">
            <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <FileText className="w-5 h-5 sm:w-6 sm:h-6 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>Generator Cetak ID Card &amp; Stiker Helm Pekerja (PDF A4)</span>
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Ekspor dokumen PDF berstandar K3 ukuran A4 untuk kartu identitas atau stiker safety helmet siap cetak.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenAddWorker && (
              <button
                type="button"
                onClick={onOpenAddWorker}
                className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold text-xs shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>+ Tambah Pekerja Baru</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={isGeneratingPdf || filteredWorkers.length === 0}
              className="flex items-center justify-center gap-2 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white rounded-lg font-bold text-xs shadow-md shadow-indigo-600/20 transition-all cursor-pointer"
            >
              {isGeneratingPdf ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Membuat PDF A4...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>
                    Download PDF ({formatType === 'helmet_sticker' ? 'Stiker Helm' : 'ID Card'} A4)
                  </span>
                </>
              )}
            </button>
          </div>
        </div>

        {pdfNotice && (
          <div
            className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
              pdfNotice.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
            }`}
          >
            <span className="flex items-center gap-2">
              {pdfNotice.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
              )}
              <span>{pdfNotice.text}</span>
            </span>
            <button
              type="button"
              onClick={() => setPdfNotice(null)}
              className="p-0.5 hover:opacity-70 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Options Toolbar */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
              Pilih Jenis Media
            </label>
            <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
              <button
                type="button"
                onClick={() => setFormatType('id_card')}
                className={`text-xs py-1.5 px-2.5 rounded-md font-medium transition-all cursor-pointer ${
                  formatType === 'id_card'
                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                ID Card
              </button>
              <button
                type="button"
                onClick={() => setFormatType('helmet_sticker')}
                className={`text-xs py-1.5 px-2.5 rounded-md font-medium transition-all cursor-pointer ${
                  formatType === 'helmet_sticker'
                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                }`}
              >
                Stiker Helm K3
              </button>
            </div>
          </div>

          {formatType === 'id_card' ? (
            <>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                  Orientasi Kartu
                </label>
                <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setCardOrientation('portrait')}
                    className={`text-xs py-1.5 px-2 rounded-md font-medium transition-all cursor-pointer ${
                      cardOrientation === 'portrait'
                        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Portrait
                  </button>
                  <button
                    type="button"
                    onClick={() => setCardOrientation('landscape')}
                    className={`text-xs py-1.5 px-2 rounded-md font-medium transition-all cursor-pointer ${
                      cardOrientation === 'landscape'
                        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Landscape
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                  Ukuran ID Card
                </label>
                <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setCardSize('large')}
                    className={`text-xs py-1.5 px-2 rounded-md font-medium transition-all cursor-pointer ${
                      cardSize === 'large'
                        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                    title="Ukuran besar lanyard proyek (4 kartu per lembar A4)"
                  >
                    Besar (4/Hal)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCardSize('cr80')}
                    className={`text-xs py-1.5 px-2 rounded-md font-medium transition-all cursor-pointer ${
                      cardSize === 'cr80'
                        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                    title="Ukuran kartu ATM CR80 (8-9 kartu per lembar A4)"
                  >
                    Standar CR80
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                  Bentuk Stiker Helm
                </label>
                <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setStickerShape('round')}
                    className={`text-xs py-1.5 px-2 rounded-md font-medium transition-all cursor-pointer ${
                      stickerShape === 'round'
                        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Bulat (Ø {stickerSize === 'large' ? '85' : '65'}mm)
                  </button>
                  <button
                    type="button"
                    onClick={() => setStickerShape('square')}
                    className={`text-xs py-1.5 px-2 rounded-md font-medium transition-all cursor-pointer ${
                      stickerShape === 'square'
                        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Kotak ({stickerSize === 'large' ? '85×85' : '65×65'})
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
                  Ukuran Stiker
                </label>
                <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setStickerSize('large')}
                    className={`text-xs py-1.5 px-2 rounded-md font-medium transition-all cursor-pointer ${
                      stickerSize === 'large'
                        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                    title="Stiker helm besar 85mm (6 stiker per halaman A4)"
                  >
                    Besar 85mm
                  </button>
                  <button
                    type="button"
                    onClick={() => setStickerSize('standard')}
                    className={`text-xs py-1.5 px-2 rounded-md font-medium transition-all cursor-pointer ${
                      stickerSize === 'standard'
                        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-sm'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                    title="Stiker helm standar 65mm (12 stiker per halaman A4)"
                  >
                    Sedang 65mm
                  </button>
                </div>
              </div>
            </>
          )}

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
              Pilih / Cari Departemen
            </label>
            <SearchableDepartmentSelect
              options={departmentOptions}
              value={selectedDepartment}
              onChange={setSelectedDepartment}
              allowAll
              allLabel="Semua Departemen"
              counts={departmentCounts}
              totalCount={workers.length}
              placeholder="Pilih departemen..."
            />
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
              Cari Nama / Kode
            </label>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Nama atau EMP-..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full text-xs py-2 pl-8 pr-7 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300 mb-1.5">
              Rangkap per Pekerja
            </label>
            <select
              value={printMultiplier}
              onChange={(e) => setPrintMultiplier(Number(e.target.value))}
              className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
              title="Jumlah salinan ID Card / Stiker per pekerja terpilih di PDF"
            >
              <option value={1}>1x Salinan (Standar)</option>
              <option value={2}>2x Salinan (Rangkap 2)</option>
              <option value={3}>3x Salinan (Rangkap 3)</option>
              <option value={4}>4x Salinan (Rangkap 4)</option>
              <option value={5}>5x Salinan (Rangkap 5)</option>
              <option value={10}>10x Salinan (Massal)</option>
            </select>
          </div>
        </div>

        {/* Multi-Select Worker Picker (Multiply Cetak Beberapa Pekerja) */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Pilih Pekerja untuk Diekspor ke PDF ({baseFilteredWorkers.length} / {matchingSearchWorkers.length} tampil terpilih)
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSelectAllWorkers}
                className="flex items-center gap-1 px-2.5 py-1 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 rounded-lg text-[11px] font-bold transition cursor-pointer border border-indigo-200 dark:border-indigo-800"
              >
                <CheckSquare className="w-3.5 h-3.5" />
                Pilih Semua
              </button>
              <button
                type="button"
                onClick={handleClearWorkers}
                className="flex items-center gap-1 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-lg text-[11px] font-bold transition cursor-pointer border border-slate-200 dark:border-slate-700"
              >
                <Square className="w-3.5 h-3.5" />
                Kosongkan
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2 max-h-44 overflow-y-auto pr-1">
            {matchingSearchWorkers.length === 0 ? (
              <div className="col-span-full py-4 text-center text-xs text-slate-500 dark:text-slate-400">
                {workers.length === 0
                  ? 'Belum ada data karyawan. Tambahkan pekerja atau Import Otomatis di menu Kelola Data Pekerja.'
                  : 'Tidak ada pekerja yang cocok dengan departemen atau kata kunci pencarian.'}
              </div>
            ) : (
              matchingSearchWorkers.map((w) => {
                const isChecked = selectedWorkerIds.includes(w.id);
                return (
                  <label
                    key={w.id}
                    className={`flex items-center gap-2 p-2 rounded-xl border text-xs cursor-pointer transition select-none ${
                      isChecked
                        ? 'bg-indigo-50/90 dark:bg-indigo-950/50 border-indigo-400 dark:border-indigo-700 text-slate-900 dark:text-white shadow-2xs'
                        : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleWorkerSelection(w.id)}
                      className="w-4 h-4 accent-indigo-600 rounded shrink-0 cursor-pointer"
                    />
                    {hasWorkerPhoto(w.avatarUrl) && (
                      <img
                        src={w.avatarUrl}
                        alt={w.name}
                        onError={(e) => {
                          (e.currentTarget as HTMLImageElement).style.display = 'none';
                        }}
                        className="w-7 h-7 rounded-full object-cover border border-slate-300 shrink-0 bg-slate-200"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-bold truncate">{w.name}</div>
                      <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                        {w.code} • {w.department}
                      </div>
                    </div>
                  </label>
                );
              })
            )}
          </div>
        </div>

        {/* Informational banner about field workers */}
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 rounded-lg p-3 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
          <HardHat className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            <strong>Panduan Cetak PDF K3 Lapangan:</strong> Klik <strong>Download PDF</strong> di kanan atas untuk mengunduh file A4 siap cetak:{' '}
            {formatType === 'id_card'
              ? cardSize === 'large'
                ? '4 ID Card Lanyard Besar (84×128mm / 128×80mm) per halaman A4'
                : '8–9 ID Card Standar CR80 (54×85.6mm) per halaman A4'
              : stickerSize === 'large'
              ? '6 Stiker Helm Besar (Ø 85mm / 85×85mm) per halaman A4'
              : '12 Stiker Helm Sedang (Ø 65mm / 65×65mm) per halaman A4'}
            . Cetak PDF pada skala 100% (Actual Size).
          </span>
        </div>
      </div>

      {/* Printable Area */}
      <div className="print-sheet bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-6 shadow-sm">
        <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Menampilkan <strong>{baseFilteredWorkers.length} pekerja terpilih</strong> ({filteredWorkers.length} kartu/stiker akan masuk ke file PDF)
          </span>
          <span className="italic">Tata letak file PDF otomatis disusun rapi ukuran kertas A4</span>
        </div>

        {filteredWorkers.length === 0 ? (
          <div className="py-12 text-center text-slate-400 text-xs">
            Belum ada pekerja yang dicentang. Silakan centang minimal 1 pekerja di panel di atas untuk pratinjau &amp; cetak.
          </div>
        ) : formatType === 'id_card' ? (
          <div
            className={
              cardOrientation === 'landscape'
                ? 'grid grid-cols-1 xl:grid-cols-2 gap-6 sm:gap-8 justify-items-center'
                : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8 justify-items-center'
            }
          >
            {filteredWorkers.map((worker, idx) => {
              const isLargeCard = cardSize === 'large';
              return (
                <div
                  key={`${worker.id}-${idx}`}
                  className={`id-card-wrapper bg-white text-slate-900 border-2 border-slate-300 rounded-3xl shadow-lg overflow-hidden relative w-full ${
                    cardOrientation === 'portrait'
                      ? isLargeCard
                        ? 'max-w-[340px] min-h-[515px]'
                        : 'max-w-[295px] min-h-[450px]'
                      : isLargeCard
                      ? 'max-w-[540px] min-h-[330px]'
                      : 'max-w-[440px] min-h-[275px]'
                  }`}
                  style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
                >
                  {cardOrientation === 'portrait' ? (
                    // PORTRAIT ID CARD (MODERN & LARGE)
                    <div className="flex flex-col h-full justify-between">
                      {/* Header */}
                      <div className="bg-gradient-to-r from-slate-950 via-indigo-950 to-slate-900 text-white px-4 py-3.5 text-center relative border-b-4 border-amber-400">
                        {companyProfile.logoUrl && (
                          <div className="flex justify-center mb-1.5">
                            <img
                              src={companyProfile.logoUrl}
                              alt="Logo"
                              className="h-10 max-w-[140px] object-contain rounded-lg bg-white p-1 shadow-xs"
                              onError={(e) => {
                                (e.currentTarget as HTMLElement).style.display = 'none';
                              }}
                            />
                          </div>
                        )}
                        <div className="text-[10px] uppercase tracking-[0.18em] text-amber-400 font-black">
                          KARTU IDENTITAS K3 LAPANGAN
                        </div>
                        <div className="text-sm font-black tracking-tight mt-0.5 truncate">
                          {companyProfile.name}
                        </div>
                        <div className="text-[10px] text-slate-300 truncate">
                          {companyProfile.subTitle}
                        </div>
                      </div>

                      {/* Body */}
                      <div className="p-4 text-center flex-1 flex flex-col items-center justify-center gap-2.5">
                        {hasWorkerPhoto(worker.avatarUrl) ? (
                          <div className="relative">
                            <img
                              src={worker.avatarUrl}
                              alt={worker.name}
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                              className={`${
                                isLargeCard ? 'w-24 h-24' : 'w-20 h-20'
                              } rounded-full object-cover border-4 border-indigo-600 shadow-sm bg-slate-200`}
                            />
                            {worker.bloodType?.trim() && (
                              <span
                                className="absolute -bottom-1 -right-1 text-[10px] font-black px-2 py-0.5 rounded-full bg-red-600 text-white border border-white shadow-sm"
                                title={`Golongan Darah ${worker.bloodType}`}
                              >
                                {worker.bloodType}
                              </span>
                            )}
                          </div>
                        ) : worker.bloodType?.trim() ? (
                          <div className="flex flex-wrap items-center justify-center gap-1.5">
                            <span className="text-[10px] font-black px-2.5 py-1 rounded-md bg-red-600 text-white shadow-2xs">
                              GOL. {worker.bloodType}
                            </span>
                          </div>
                        ) : null}

                        <div className="w-full px-1">
                          <div
                            className={`font-black text-slate-950 tracking-tight leading-tight ${
                              isLargeCard ? 'text-lg' : 'text-base'
                            }`}
                          >
                            {worker.name}
                          </div>
                          <div className="text-xs font-extrabold text-indigo-700 uppercase tracking-wide mt-0.5">
                            {worker.role}
                          </div>
                          <div className="text-[11px] text-slate-600 font-semibold mt-0.5">
                            {worker.department}
                          </div>
                        </div>

                        {/* Scannable QR Code (Click to Preview) */}
                        <div
                          onClick={() => setPreviewingWorker(worker)}
                          className="bg-slate-50 hover:bg-indigo-50 p-2 rounded-2xl border-2 border-slate-200 hover:border-indigo-400 inline-flex flex-col items-center gap-1 shadow-inner cursor-pointer transition group/qr relative"
                          title="Klik untuk melihat preview besar & tes scan QR"
                        >
                          {qrCodeUrls[worker.id] ? (
                            <img
                              src={qrCodeUrls[worker.id]}
                              alt={`QR ${worker.code}`}
                              className={`${
                                isLargeCard ? 'w-32 h-32' : 'w-24 h-24'
                              } object-contain`}
                            />
                          ) : (
                            <div
                              className={`${
                                isLargeCard ? 'w-32 h-32' : 'w-24 h-24'
                              } bg-slate-200 animate-pulse rounded`}
                            />
                          )}
                          <span className="text-[9px] font-extrabold tracking-widest text-indigo-700">
                            SCAN PRESENSI K3
                          </span>
                          <div className="absolute inset-0 bg-indigo-900/60 rounded-2xl opacity-0 group-hover/qr:opacity-100 flex flex-col items-center justify-center text-white text-xs font-bold transition">
                            <Maximize2 className="w-5 h-5 mb-1" />
                            <span>Klik Preview</span>
                          </div>
                        </div>

                        <div className="text-xs font-mono font-black tracking-wider bg-slate-900 text-white px-3 py-0.5 rounded-full">
                          {worker.code}
                        </div>
                      </div>

                      {/* Footer Safety Slogan */}
                      <div className="bg-amber-400 px-3 py-2 text-center border-t border-amber-500/40">
                        <div className="text-slate-950 font-black tracking-wider text-[9px]">
                          ★ SAFETY FIRST • UTAMAKAN KESELAMATAN KERJA ★
                        </div>
                      </div>
                    </div>
                  ) : (
                    // LANDSCAPE ID CARD (MODERN, WIDE, NO OVERLAP)
                    <div className="flex flex-col h-full justify-between">
                      {/* Header */}
                      <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950 text-white px-5 py-3 flex justify-between items-center border-b-4 border-amber-400 gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          {companyProfile.logoUrl && (
                            <img
                              src={companyProfile.logoUrl}
                              alt="Logo"
                              className="h-10 w-10 object-contain rounded-xl bg-white p-1 shrink-0 shadow-xs"
                              onError={(e) => {
                                (e.currentTarget as HTMLElement).style.display = 'none';
                              }}
                            />
                          )}
                          <div className="min-w-0">
                            <div className="text-sm font-black text-amber-400 truncate tracking-wide">
                              {companyProfile.name}
                            </div>
                            <div className="text-[10px] text-slate-300 font-semibold truncate">
                              ID PRESENSI K3 &amp; BIOMETRIK LAPANGAN
                            </div>
                          </div>
                        </div>
                        <div className="shrink-0">
                          <span className="text-xs bg-indigo-600 text-white px-3 py-1 rounded-lg font-mono font-black tracking-wider shadow-xs">
                            {worker.code}
                          </span>
                        </div>
                      </div>

                      {/* Middle Content */}
                      <div className="flex flex-col sm:flex-row items-center justify-between px-4 sm:px-5 py-4 flex-1 gap-4">
                        <div className="flex items-center gap-3.5 min-w-0 flex-1 w-full">
                          {hasWorkerPhoto(worker.avatarUrl) && (
                            <img
                              src={worker.avatarUrl}
                              alt={worker.name}
                              onError={(e) => {
                                (e.currentTarget as HTMLImageElement).style.display = 'none';
                              }}
                              className={`${
                                isLargeCard ? 'w-20 h-20 sm:w-24 sm:h-24' : 'w-16 h-16 sm:w-20 sm:h-20'
                              } rounded-2xl object-cover border-2 border-indigo-600 bg-slate-200 shrink-0 shadow-xs`}
                            />
                          )}
                          <div className="text-left space-y-1.5 min-w-0 flex-1">
                            {worker.bloodType?.trim() && (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-[10px] font-black px-2 py-0.5 rounded-md bg-red-600 text-white">
                                  GOL. {worker.bloodType}
                                </span>
                              </div>
                            )}

                            <div>
                              <div
                                className={`font-black text-slate-950 leading-tight truncate ${
                                  isLargeCard ? 'text-lg sm:text-xl' : 'text-base'
                                }`}
                              >
                                {worker.name}
                              </div>
                              <div
                                className={`font-extrabold text-indigo-700 leading-tight mt-0.5 ${
                                  isLargeCard ? 'text-xs sm:text-sm' : 'text-xs'
                                }`}
                              >
                                {worker.role}
                              </div>
                              <div className="text-xs font-semibold text-slate-600 truncate mt-0.5">
                                Divisi: {worker.department}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div
                          onClick={() => setPreviewingWorker(worker)}
                          className="bg-slate-50 hover:bg-indigo-50 p-2 rounded-2xl border-2 border-slate-200 hover:border-indigo-400 cursor-pointer transition relative group/qr flex flex-col items-center gap-1 shrink-0 shadow-inner"
                          title="Klik untuk melihat preview besar & tes scan QR"
                        >
                          {qrCodeUrls[worker.id] ? (
                            <img
                              src={qrCodeUrls[worker.id]}
                              alt={`QR ${worker.code}`}
                              className={`${
                                isLargeCard ? 'w-32 h-32' : 'w-24 h-24'
                              } object-contain`}
                            />
                          ) : (
                            <div
                              className={`${
                                isLargeCard ? 'w-32 h-32' : 'w-24 h-24'
                              } bg-slate-200 animate-pulse rounded`}
                            />
                          )}
                          <span className="text-[9px] font-extrabold tracking-widest text-indigo-700">
                            SCAN PRESENSI K3
                          </span>
                          <div className="absolute inset-0 bg-indigo-900/60 rounded-2xl opacity-0 group-hover/qr:opacity-100 flex flex-col items-center justify-center text-white text-xs font-bold transition">
                            <Maximize2 className="w-5 h-5 mb-1" />
                            <span>Preview</span>
                          </div>
                        </div>
                      </div>

                      {/* Footer */}
                      <div className="bg-amber-400 text-slate-950 font-black text-[10px] px-4 py-1.5 text-center tracking-wider">
                        UTAMAKAN KESELAMATAN &amp; KESEHATAN KERJA (K3) • TIDAK DAPAT DIPINDAHTANGANKAN
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          // CLEAN MINIMAL STICKERS: COMPANY NAME + LARGE QR CODE + WORKER NAME ONLY
          <div
            className={
              stickerSize === 'large'
                ? 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8 justify-items-center'
                : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-6 justify-items-center'
            }
          >
            {filteredWorkers.map((worker, idx) => {
              const isLargeSticker = stickerSize === 'large';
              const isRound = stickerShape === 'round';
              const qrClass = isLargeSticker
                ? isRound
                  ? 'w-36 h-36'
                  : 'w-44 h-44'
                : isRound
                ? 'w-28 h-28'
                : 'w-32 h-32';

              return (
                <div
                  key={`${worker.id}-${idx}`}
                  className={`helmet-sticker-wrapper bg-white text-slate-900 border-[3px] border-slate-900 shadow-lg flex flex-col items-center justify-between text-center relative overflow-hidden ${
                    isLargeSticker
                      ? isRound
                        ? 'w-[260px] h-[260px] px-6 py-4'
                        : 'w-[260px] h-[260px] px-3 py-2.5'
                      : isRound
                      ? 'w-[205px] h-[205px] px-5 py-3'
                      : 'w-[205px] h-[205px] px-2.5 py-2'
                  } ${isRound ? 'rounded-full' : 'rounded-3xl'}`}
                  style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}
                >
                  {/* 1. Company Name */}
                  <div
                    className={`w-full font-black text-slate-900 uppercase tracking-wide truncate leading-tight ${
                      isLargeSticker
                        ? isRound
                          ? 'text-[10px] px-3'
                          : 'text-[11px]'
                        : isRound
                        ? 'text-[8.5px] px-2'
                        : 'text-[9.5px]'
                    }`}
                  >
                    {companyProfile.name}
                  </div>

                  {/* 2. Large Dominant QR Code */}
                  <div
                    onClick={() => setPreviewingWorker(worker)}
                    className="bg-white p-1 rounded-xl cursor-pointer hover:ring-2 hover:ring-indigo-500 transition flex items-center justify-center"
                    title="Klik untuk melihat preview besar & tes scan QR"
                  >
                    {qrCodeUrls[worker.id] ? (
                      <img
                        src={qrCodeUrls[worker.id]}
                        alt={`QR ${worker.code}`}
                        className={`${qrClass} object-contain`}
                      />
                    ) : (
                      <div className={`${qrClass} bg-slate-200 animate-pulse rounded`} />
                    )}
                  </div>

                  {/* 3. Worker Name Only */}
                  <div
                    className={`w-full font-black text-slate-950 truncate leading-tight ${
                      isLargeSticker
                        ? isRound
                          ? 'text-xs px-3'
                          : 'text-sm'
                        : isRound
                        ? 'text-[10px] px-2'
                        : 'text-xs'
                    }`}
                  >
                    {worker.name}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* High-Resolution QR Preview Modal */}
      {previewingWorker && (
        <div className="no-print fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-sm w-full shadow-2xl text-center space-y-4 animate-scaleIn">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="text-left">
                <span className="text-[10px] uppercase font-bold text-indigo-600 dark:text-indigo-400">
                  Preview Kode QR
                </span>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {previewingWorker.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewingWorker(null)}
                className="p-1 rounded-full text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* QR Image Large */}
            <div className="bg-white p-4 rounded-2xl border-2 border-slate-200 shadow-inner inline-block">
              {qrCodeUrls[previewingWorker.id] ? (
                <img
                  src={qrCodeUrls[previewingWorker.id]}
                  alt={`QR ${previewingWorker.code}`}
                  className="w-56 h-56 object-contain"
                />
              ) : (
                <div className="w-56 h-56 bg-slate-100 animate-pulse rounded" />
              )}
            </div>

            {/* Worker details */}
            <div className="bg-slate-50 dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-700 text-xs space-y-1 text-left">
              <div className="flex justify-between">
                <span className="text-slate-500">Kode ID:</span>
                <strong className="font-mono text-slate-900 dark:text-white">{previewingWorker.code}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Jabatan:</span>
                <strong className="text-slate-900 dark:text-white">{previewingWorker.role}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Divisi:</span>
                <strong className="text-slate-900 dark:text-white">{previewingWorker.department}</strong>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Golongan Darah:</span>
                {previewingWorker.bloodType?.trim() ? (
                  <strong className="text-red-600 font-black">{previewingWorker.bloodType}</strong>
                ) : (
                  <strong className="text-slate-400 font-semibold">—</strong>
                )}
              </div>
            </div>

            {/* Actions */}
            <div className="flex gap-2">
              {qrCodeUrls[previewingWorker.id] && (
                <a
                  href={qrCodeUrls[previewingWorker.id]}
                  download={`QR_${previewingWorker.code}_${previewingWorker.name.replace(/\s+/g, '_')}.png`}
                  className="flex-1 flex items-center justify-center gap-1.5 py-2.5 px-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition shadow-xs cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Download Gambar PNG</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => setPreviewingWorker(null)}
                className="py-2.5 px-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
