import React, { useEffect, useRef, useState } from 'react';
import {
  Building2,
  Upload,
  Image as ImageIcon,
  Check,
  X,
  Trash2,
  MapPin,
  Navigation,
  ShieldCheck,
  ExternalLink,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { CompanyProfile } from '../utils/attendanceLogic';
import {
  MIN_GEOFENCE_RADIUS_METERS,
  MAX_GEOFENCE_RADIUS_METERS,
  PRESET_GEOFENCE_RADII,
  formatDistanceMeters,
  parseCoordinatesText,
  sanitizeGeofenceConfig,
} from '../utils/geofenceHelper';
import { SelectedPlaceSummary } from '../utils/placesSearchHelper';
import { GeofenceMapPicker } from './GeofenceMapPicker';

interface CompanyProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  companyProfile: CompanyProfile;
  onSave: (updated: CompanyProfile) => void;
  initialFocusSection?: 'profile' | 'geofence';
}

export const CompanyProfileModal: React.FC<CompanyProfileModalProps> = ({
  isOpen,
  onClose,
  companyProfile,
  onSave,
  initialFocusSection = 'profile',
}) => {
  const [name, setName] = useState(companyProfile.name);
  const [subTitle, setSubTitle] = useState(companyProfile.subTitle);
  const [address, setAddress] = useState(companyProfile.address);
  const [hotline, setHotline] = useState(companyProfile.hotline);
  const [logoUrl, setLogoUrl] = useState(companyProfile.logoUrl || '');
  const [locationName, setLocationName] = useState(
    companyProfile.geofence?.locationName || 'Gerbang Utama & Pos Keamanan Proyek'
  );
  const [latInput, setLatInput] = useState(String(companyProfile.geofence?.lat ?? -6.2088));
  const [lngInput, setLngInput] = useState(String(companyProfile.geofence?.lng ?? 106.8456));
  const [radiusMeters, setRadiusMeters] = useState<number>(
    companyProfile.geofence?.radiusMeters ?? 100
  );
  const [strictEnforcement, setStrictEnforcement] = useState<boolean>(
    companyProfile.geofence?.strictEnforcement !== false
  );
  const [mapsPasteInput, setMapsPasteInput] = useState('');
  const [isLocatingGps, setIsLocatingGps] = useState(false);
  const [gpsStatusMsg, setGpsStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [mapRecenterSignal, setMapRecenterSignal] = useState(0);
  const [detectedGpsPos, setDetectedGpsPos] = useState<{ lat: number; lng: number } | null>(null);

  const geofenceSectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setName(companyProfile.name);
    setSubTitle(companyProfile.subTitle);
    setAddress(companyProfile.address);
    setHotline(companyProfile.hotline);
    setLogoUrl(companyProfile.logoUrl || '');
    setLocationName(
      companyProfile.geofence?.locationName || 'Gerbang Utama & Pos Keamanan Proyek'
    );
    setLatInput(String(companyProfile.geofence?.lat ?? -6.2088));
    setLngInput(String(companyProfile.geofence?.lng ?? 106.8456));
    setRadiusMeters(companyProfile.geofence?.radiusMeters ?? 100);
    setStrictEnforcement(companyProfile.geofence?.strictEnforcement !== false);
    setMapsPasteInput('');
    setGpsStatusMsg(null);
    setFormError(null);
    setDetectedGpsPos(null);

    if (initialFocusSection === 'geofence') {
      window.setTimeout(() => {
        geofenceSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  }, [isOpen, companyProfile, initialFocusSection]);

  if (!isOpen) return null;

  // Handle local file upload (converts image file to Base64 Data URL)
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setFormError('Mohon pilih file gambar yang valid (PNG, JPG, SVG, WebP).');
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setFormError('Ukuran file logo maksimal 2 MB.');
      return;
    }

    setFormError(null);
    const reader = new FileReader();
    reader.onload = (event) => {
      if (typeof event.target?.result === 'string') {
        setLogoUrl(event.target.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleUseCurrentGps = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatusMsg({
        type: 'error',
        text: 'Browser ini tidak mendukung GPS. Silakan tempel koordinat atau link Google Maps.',
      });
      return;
    }

    setIsLocatingGps(true);
    setGpsStatusMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const acc = Math.round(pos.coords.accuracy || 0);
        setLatInput(String(lat));
        setLngInput(String(lng));
        setDetectedGpsPos({ lat, lng });
        setMapRecenterSignal((s) => s + 1);
        setIsLocatingGps(false);
        setGpsStatusMsg({
          type: 'success',
          text: `Titik baru berhasil ditandai di lokasi GPS Anda berada (${lat}, ${lng}${acc > 0 ? `, akurasi ±${acc} m` : ''}). Klik Simpan untuk menerapkan.`,
        });
      },
      (err) => {
        setIsLocatingGps(false);
        const msg =
          err.code === err.PERMISSION_DENIED
            ? 'Izin lokasi ditolak browser. Izinkan akses lokasi lalu coba lagi.'
            : err.code === err.TIMEOUT
            ? 'Waktu pencarian sinyal GPS habis. Pastikan GPS aktif lalu coba lagi.'
            : 'Gagal membaca koordinat GPS perangkat.';
        setGpsStatusMsg({ type: 'error', text: msg });
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const handleApplyPastedCoords = () => {
    const parsed = parseCoordinatesText(mapsPasteInput);
    if (!parsed) {
      setGpsStatusMsg({
        type: 'error',
        text: 'Format koordinat/tautan Google Maps tidak dikenali. Contoh: -6.2088, 106.8456',
      });
      return;
    }
    setLatInput(String(parsed.lat));
    setLngInput(String(parsed.lng));
    setMapRecenterSignal((s) => s + 1);
    setMapsPasteInput('');
    setGpsStatusMsg({
      type: 'success',
      text: `Koordinat berhasil dibaca: ${parsed.lat}, ${parsed.lng}.`,
    });
  };

  const handleMapPositionChange = (
    nextLat: number,
    nextLng: number,
    meta?: SelectedPlaceSummary
  ) => {
    setLatInput(String(nextLat));
    setLngInput(String(nextLng));
    if (meta?.placeName) {
      setLocationName(meta.placeName);
      setGpsStatusMsg({
        type: 'success',
        text: `Lokasi "${meta.placeName}" berhasil ditandai (${nextLat}, ${nextLng}). Klik Simpan untuk menerapkan.`,
      });
    } else {
      setGpsStatusMsg({
        type: 'success',
        text: `Titik lokasi ditandai di Google Maps (${nextLat}, ${nextLng}). Klik Simpan untuk menerapkan.`,
      });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!name.trim()) {
      setFormError('Nama perusahaan wajib diisi.');
      return;
    }

    const sanitized = sanitizeGeofenceConfig(
      {
        lat: Number(latInput),
        lng: Number(lngInput),
        radiusMeters,
        locationName,
        strictEnforcement,
      },
      companyProfile.geofence
    );

    if (!sanitized.ok) {
      setFormError(sanitized.error);
      geofenceSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    const updated: CompanyProfile = {
      ...companyProfile,
      name: name.trim(),
      subTitle: subTitle.trim(),
      address: address.trim(),
      hotline: hotline.trim(),
      logoUrl: logoUrl.trim() || undefined,
      geofence: sanitized.geofence,
    };

    onSave(updated);
    onClose();
  };

  const presetLogos = [
    {
      name: 'Logo Konstruksi K3',
      url: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect width="100" height="100" rx="20" fill="%234338ca"/><path d="M50 20 L80 75 L20 75 Z" fill="none" stroke="%23fbbf24" stroke-width="6" stroke-linejoin="round"/><circle cx="50" cy="55" r="8" fill="%23fbbf24"/><rect x="47" y="38" width="6" height="10" fill="%23fbbf24"/></svg>',
    },
    {
      name: 'Logo Engineering Baja',
      url: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect width="100" height="100" rx="20" fill="%230f172a"/><circle cx="50" cy="50" r="28" fill="none" stroke="%2338bdf8" stroke-width="6"/><path d="M50 15 L50 25 M50 75 L50 85 M15 50 L25 50 M75 50 L85 50 M25 25 L32 32 M68 68 L75 75 M75 25 L68 32 M32 68 L25 75" stroke="%2338bdf8" stroke-width="5" stroke-linecap="round"/><circle cx="50" cy="50" r="10" fill="%2338bdf8"/></svg>',
    },
    {
      name: 'Logo Infrastruktur Hijau',
      url: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect width="100" height="100" rx="20" fill="%23065f46"/><path d="M20 80 L35 30 L50 60 L65 30 L80 80" fill="none" stroke="%2334d399" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><line x1="15" y1="80" x2="85" y2="80" stroke="%2334d399" stroke-width="5" stroke-linecap="round"/></svg>',
    },
  ];

  const numericLat = Number(latInput);
  const numericLng = Number(lngInput);
  const hasValidPreviewCoords =
    Number.isFinite(numericLat) &&
    Number.isFinite(numericLng) &&
    numericLat >= -90 &&
    numericLat <= 90 &&
    numericLng >= -180 &&
    numericLng <= 180;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="company-profile-modal-title"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-6 shadow-2xl animate-scaleIn max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-600/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
            <div>
              <h3
                id="company-profile-modal-title"
                className="text-base font-bold text-slate-900 dark:text-white"
              >
                Profil Perusahaan &amp; Lokasi Scan QR (Geofencing)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Atur identitas perusahaan serta titik koordinat &amp; jarak radius lokasi yang diizinkan untuk scan QR.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal pengaturan profil dan lokasi"
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 pt-4">
          {formError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300 flex items-center gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Geofence Location & Radius Lock Settings */}
          <div
            ref={geofenceSectionRef}
            className="p-4 bg-indigo-50/70 dark:bg-indigo-950/30 rounded-2xl border border-indigo-200 dark:border-indigo-800/70 space-y-3.5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white uppercase tracking-wide">
                    Pengaturan Lokasi &amp; Jarak Scan QR (Geofencing)
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300">
                    Scan QR hanya bisa dilakukan di dalam radius lokasi ini dan ditolak jika di luar area.
                  </p>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 cursor-pointer select-none shrink-0 bg-white dark:bg-slate-900 px-3 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-700">
                <input
                  type="checkbox"
                  checked={strictEnforcement}
                  onChange={(e) => setStrictEnforcement(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                />
                <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  Kunci Lokasi Aktif
                </span>
              </label>
            </div>

            <div>
              <label
                htmlFor="company-location-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
              >
                Nama Titik Lokasi / Pos Proyek
              </label>
              <input
                id="company-location-input"
                type="text"
                value={locationName}
                onChange={(e) => setLocationName(e.target.value)}
                placeholder="Contoh: Gerbang Utama & Workshop Site A"
                className="w-full text-xs py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100"
              />
            </div>

            {/* Primary Quick Action: Mark Current GPS Position */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleUseCurrentGps}
                disabled={isLocatingGps}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold shadow-sm transition cursor-pointer"
              >
                {isLocatingGps ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Navigation className="w-4 h-4" />
                )}
                <span>
                  {isLocatingGps
                    ? 'Mengambil Lokasi GPS Anda...'
                    : 'Tandai Titik di Lokasi GPS Saya Berada'}
                </span>
              </button>

              <span className="text-[11px] text-slate-600 dark:text-slate-300">
                Atau cari nama lokasi langsung di kotak pencarian peta di bawah
              </span>
            </div>

            {gpsStatusMsg && (
              <div
                className={`p-2.5 rounded-xl text-[11px] font-medium flex items-center gap-2 ${
                  gpsStatusMsg.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800'
                    : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800'
                }`}
              >
                {gpsStatusMsg.type === 'success' ? (
                  <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 text-red-500" />
                )}
                <span>{gpsStatusMsg.text}</span>
              </div>
            )}

            {/* Interactive Google Maps Search, GPS Pin & Radius Picker */}
            <GeofenceMapPicker
              lat={hasValidPreviewCoords ? numericLat : companyProfile.geofence?.lat ?? -6.2088}
              lng={hasValidPreviewCoords ? numericLng : companyProfile.geofence?.lng ?? 106.8456}
              radiusMeters={radiusMeters}
              strictEnforcement={strictEnforcement}
              locationName={locationName}
              recenterSignal={mapRecenterSignal}
              currentUserPosition={detectedGpsPos}
              isLocatingGps={isLocatingGps}
              onRequestCurrentGps={handleUseCurrentGps}
              onChangePosition={handleMapPositionChange}
            />

            {/* Optional Advanced Manual Coordinate Input */}
            <details className="rounded-xl border border-indigo-200/70 dark:border-indigo-800/60 bg-white/70 dark:bg-slate-900/60 px-3 py-2">
              <summary className="text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none">
                Koordinat Lanjutan (opsional — otomatis terisi dari pencarian peta / GPS)
              </summary>
              <div className="pt-2.5 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="geofence-lat-input"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
                    >
                      Latitude (Lintang)
                    </label>
                    <input
                      id="geofence-lat-input"
                      type="number"
                      step="any"
                      value={latInput}
                      onChange={(e) => setLatInput(e.target.value)}
                      className="w-full text-xs font-mono py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100"
                      required
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="geofence-lng-input"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1"
                    >
                      Longitude (Bujur)
                    </label>
                    <input
                      id="geofence-lng-input"
                      type="number"
                      step="any"
                      value={lngInput}
                      onChange={(e) => setLngInput(e.target.value)}
                      className="w-full text-xs font-mono py-2 px-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100"
                      required
                    />
                  </div>
                </div>

                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={mapsPasteInput}
                    onChange={(e) => setMapsPasteInput(e.target.value)}
                    placeholder="Opsional: tempel koordinat (-6.2088, 106.8456)..."
                    className="flex-1 text-xs py-1.5 px-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 placeholder-slate-400"
                  />
                  <button
                    type="button"
                    onClick={handleApplyPastedCoords}
                    className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition cursor-pointer shrink-0"
                  >
                    Terapkan
                  </button>
                </div>
              </div>
            </details>

            {/* Radius / Distance Slider & Presets */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="geofence-radius-input"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Batas Jarak / Radius Scan Diizinkan
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="geofence-radius-input"
                    type="number"
                    min={MIN_GEOFENCE_RADIUS_METERS}
                    max={MAX_GEOFENCE_RADIUS_METERS}
                    step={5}
                    value={radiusMeters}
                    onChange={(e) => setRadiusMeters(Number(e.target.value))}
                    className="w-24 text-right text-xs font-mono font-bold py-1 px-2 bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 rounded-lg text-indigo-700 dark:text-indigo-300"
                  />
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300">meter</span>
                </div>
              </div>

              <input
                type="range"
                aria-label="Slider jarak radius scan dalam meter"
                min={MIN_GEOFENCE_RADIUS_METERS}
                max={2000}
                step={10}
                value={Math.min(2000, Math.max(MIN_GEOFENCE_RADIUS_METERS, radiusMeters || 100))}
                onChange={(e) => setRadiusMeters(Number(e.target.value))}
                className="w-full accent-indigo-600 cursor-pointer"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                    Pilih Cepat:
                  </span>
                  {PRESET_GEOFENCE_RADII.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setRadiusMeters(preset)}
                      className={`text-[11px] px-2.5 py-1 rounded-lg font-bold transition cursor-pointer ${
                        radiusMeters === preset
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:border-indigo-400'
                      }`}
                    >
                      {formatDistanceMeters(preset)}
                    </button>
                  ))}
                </div>

                {hasValidPreviewCoords && (
                  <a
                    href={`https://www.google.com/maps?q=${numericLat},${numericLng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    <span>Cek Titik di Maps</span>
                  </a>
                )}
              </div>
            </div>
          </div>

          {/* Logo Section */}
          <div className="p-4 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
            <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 uppercase tracking-wider">
              Logo Perusahaan
            </label>

            <div className="flex flex-col sm:flex-row items-center gap-4">
              {/* Logo Preview Box */}
              <div className="w-20 h-20 rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 flex items-center justify-center overflow-hidden shrink-0 shadow-xs relative">
                {logoUrl ? (
                  <img
                    src={logoUrl}
                    alt="Logo Preview"
                    className="w-full h-full object-contain p-1"
                  />
                ) : (
                  <div className="text-center p-2 text-slate-400">
                    <ImageIcon className="w-7 h-7 mx-auto stroke-1" />
                    <span className="text-[9px] block mt-1">Belum ada logo</span>
                  </div>
                )}
              </div>

              {/* Upload & URL Controls */}
              <div className="flex-1 w-full space-y-2">
                <div className="flex items-center gap-2">
                  <label className="flex items-center justify-center gap-1.5 px-3 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold cursor-pointer transition shadow-xs">
                    <Upload className="w-3.5 h-3.5" />
                    Unggah Logo dari Perangkat
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/svg+xml,image/webp"
                      onChange={handleFileUpload}
                      className="hidden"
                    />
                  </label>
                  {logoUrl && (
                    <button
                      type="button"
                      onClick={() => setLogoUrl('')}
                      className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg text-xs transition cursor-pointer"
                      title="Hapus Logo"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>

                <div>
                  <input
                    id="company-logo-input"
                    type="url"
                    placeholder="Atau tempel URL gambar logo (https://...)"
                    value={logoUrl}
                    onChange={(e) => setLogoUrl(e.target.value)}
                    className="w-full text-xs py-1.5 px-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 placeholder-slate-400"
                  />
                </div>

                {/* Preset Options */}
                <div className="flex items-center gap-1.5 pt-1">
                  <span className="text-[10px] text-slate-400">Contoh Cepat:</span>
                  {presetLogos.map((p, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setLogoUrl(p.url)}
                      className="text-[10px] px-2 py-0.5 bg-slate-200 dark:bg-slate-700 hover:bg-indigo-100 text-slate-700 dark:text-slate-200 rounded font-medium cursor-pointer transition"
                    >
                      {p.name.split(' ')[1]}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Company Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="company-name-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Nama Lengkap Perusahaan <span className="text-red-500">*</span>
              </label>
              <input
                id="company-name-input"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: PT REKAYASA KONSTRUKSI NUSANTARA"
                className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 font-bold focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>

            <div>
              <label
                htmlFor="company-hotline-input"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
              >
                Hotline / Email HRD
              </label>
              <input
                id="company-hotline-input"
                type="text"
                value={hotline}
                onChange={(e) => setHotline(e.target.value)}
                placeholder="Contoh: 021-8990-4500 | hrd@ptrekayasa.co.id"
                className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="company-subtitle-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              Slogan / Sub-judul Divisi Proyek
            </label>
            <input
              id="company-subtitle-input"
              type="text"
              value={subTitle}
              onChange={(e) => setSubTitle(e.target.value)}
              placeholder="Contoh: Divisi Konstruksi Sipil & Fabrikasi Infrastruktur"
              className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label
              htmlFor="company-address-input"
              className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
            >
              Alamat Lengkap Kantor / Proyek
            </label>
            <textarea
              id="company-address-input"
              rows={2}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Contoh: Kawasan Industri Terpadu Blok D7, Cikarang - Jawa Barat"
              className="w-full text-xs p-2.5 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100"
            />
          </div>

          {/* Actions */}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-lg hover:bg-slate-200 transition cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="flex items-center gap-1.5 px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-lg shadow-sm transition cursor-pointer"
            >
              <Check className="w-4 h-4" />
              Simpan Pengaturan &amp; Lokasi
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
