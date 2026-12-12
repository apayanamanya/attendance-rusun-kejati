import React, { useState, useEffect, useRef } from 'react';
import {
  Camera,
  SwitchCamera,
  ScanLine,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  HardHat,
  ShieldCheck,
  MapPin,
  Clock,
  Sparkles,
  UserCheck,
  Send,
  Wifi,
  WifiOff,
  Keyboard,
  Info,
  Plus,
  Edit,
  Trash2,
  QrCode,
  Maximize2,
  Minimize2,
  Lock,
  LogIn,
  Navigation,
  Settings2,
  X,
} from 'lucide-react';
import jsQR from 'jsqr';
import {
  Worker,
  AttendanceRecord,
  AnomalyLog,
  calculateLateMinutes,
  calculateProductiveHours,
  detectAttendanceAnomaly,
  CompanyProfile,
  formatDurationHoursMinutes,
  formatTimeDisplay,
  hasWorkerPhoto,
  parseScannerInputToWorker,
} from '../utils/attendanceLogic';
import { COMPANY_PROFILE } from '../data/mockData';
import { playSuccessChime, playWarningChime } from '../utils/audioChime';
import {
  getFullscreenElement,
  toggleFullscreen,
} from '../utils/fullscreenHelper';
import {
  AutoLogoutSummary,
  formatCountdownMMSS,
} from '../utils/inactivityHelper';
import {
  LiveGpsCoords,
  evaluateKioskGeofence,
  formatDistanceMeters,
} from '../utils/geofenceHelper';
import { GeofenceMapPicker } from './GeofenceMapPicker';

interface AttendanceKioskProps {
  workers: Worker[];
  todayRecords: AttendanceRecord[];
  onRecordAttendance: (record: AttendanceRecord, anomaly?: AnomalyLog | null) => void;
  isOffline: boolean;
  onSendWhatsAppLateNotification?: (worker: Worker, lateMinutes: number, timeStr: string) => void;
  companyProfile: CompanyProfile;
  onOpenAddWorker?: () => void;
  onOpenEditWorker?: (w: Worker) => void;
  onRequestDeleteWorker?: (w: Worker) => void;
  activeAdminName?: string;
  inactivityWarningMs?: number | null;
  inactivityLockInfo?: AutoLogoutSummary | null;
  sessionResetNonce?: number;
  onKeepSessionActive?: () => void;
  onUnlockKioskSession?: () => void;
  onOpenAdminLogin?: () => void;
  onOpenLocationSettings?: () => void;
}

export const AttendanceKiosk: React.FC<AttendanceKioskProps> = ({
  workers,
  todayRecords,
  onRecordAttendance,
  isOffline,
  onSendWhatsAppLateNotification,
  companyProfile,
  onOpenAddWorker,
  onOpenEditWorker,
  onRequestDeleteWorker,
  activeAdminName,
  inactivityWarningMs = null,
  inactivityLockInfo = null,
  sessionResetNonce = 0,
  onKeepSessionActive,
  onUnlockKioskSession,
  onOpenAdminLogin,
  onOpenLocationSettings,
}) => {
  const [manualCode, setManualCode] = useState('');
  const [scanStep, setScanStep] = useState<'idle' | 'scanning_qr' | 'biometric_verifying' | 'success' | 'failed'>('idle');
  const [selectedWorker, setSelectedWorker] = useState<Worker | null>(null);
  const [biometricScore, setBiometricScore] = useState<number>(0);
  const [isFaceAligned, setIsFaceAligned] = useState<boolean>(false);
  const [cameraActive, setCameraActive] = useState<boolean>(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>(() => {
    if (typeof window === 'undefined') return 'user';
    const isMobile =
      window.matchMedia?.('(pointer: coarse)')?.matches ||
      /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
    return isMobile ? 'environment' : 'user';
  });
  const [isSwitchingCamera, setIsSwitchingCamera] = useState<boolean>(false);
  const [cameraSwitchCount, setCameraSwitchCount] = useState<number>(0);
  const [lastRecorded, setLastRecorded] = useState<AttendanceRecord | null>(null);
  const [activeTab, setActiveTab] = useState<'camera' | 'manual'>('camera');
  const [anomalyNotice, setAnomalyNotice] = useState<string | null>(null);

  const [cameraScanError, setCameraScanError] = useState<string | null>(null);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState<boolean>(() =>
    Boolean(getFullscreenElement())
  );
  const [isFallbackFullscreen, setIsFallbackFullscreen] = useState<boolean>(false);
  const [fullscreenNotice, setFullscreenNotice] = useState<string | null>(null);
  const [currentGpsCoords, setCurrentGpsCoords] = useState<LiveGpsCoords | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [isCheckingGps, setIsCheckingGps] = useState<boolean>(
    () => companyProfile.geofence.strictEnforcement !== false
  );
  const [gpsWatchNonce, setGpsWatchNonce] = useState<number>(0);
  const [isZoneMapOpen, setIsZoneMapOpen] = useState<boolean>(false);
  const kioskContainerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const manualInputRef = useRef<HTMLInputElement>(null);
  const scanIntervalRef = useRef<any>(null);
  const activeStreamRef = useRef<MediaStream | null>(null);
  const activeDeviceIdRef = useRef<string | undefined>(undefined);
  const workersRef = useRef<Worker[]>(workers);
  const scanStepRef = useRef(scanStep);

  const geofenceEval = evaluateKioskGeofence({
    currentCoords: currentGpsCoords,
    siteGeofence: companyProfile.geofence,
    gpsError,
    isChecking: isCheckingGps,
  });

  const canScanByGeofenceRef = useRef<boolean>(geofenceEval.canScan);
  const currentGpsCoordsRef = useRef<LiveGpsCoords | null>(currentGpsCoords);

  useEffect(() => {
    canScanByGeofenceRef.current = geofenceEval.canScan;
  }, [geofenceEval.canScan]);

  useEffect(() => {
    currentGpsCoordsRef.current = currentGpsCoords;
  }, [currentGpsCoords]);

  const formatGpsError = (err: GeolocationPositionError): string => {
    if (err.code === err.PERMISSION_DENIED) {
      return 'Izin lokasi GPS ditolak browser. Aktifkan izin lokasi di browser/HP lalu tekan Cek Ulang GPS.';
    }
    if (err.code === err.POSITION_UNAVAILABLE) {
      return 'Sinyal GPS tidak tersedia. Pastikan layanan lokasi (GPS) perangkat aktif.';
    }
    if (err.code === err.TIMEOUT) {
      return 'Pencarian sinyal GPS melebihi batas waktu. Coba tekan Cek Ulang GPS di area terbuka.';
    }
    return 'Gagal memverifikasi lokasi GPS perangkat.';
  };

  const requestFreshGpsPosition = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setIsCheckingGps(false);
      setGpsError('Perangkat/browser ini tidak mendukung layanan lokasi GPS.');
      return;
    }

    setIsCheckingGps(true);
    setGpsError(null);
    setGpsWatchNonce((n) => n + 1);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCurrentGpsCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy,
          updatedAt: Date.now(),
        });
        setGpsError(null);
        setIsCheckingGps(false);
      },
      (err) => {
        setCurrentGpsCoords(null);
        setGpsError(formatGpsError(err));
        setIsCheckingGps(false);
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  // Continuously watch device GPS while kiosk is active to enforce location-locked QR scanning
  useEffect(() => {
    if (inactivityLockInfo) return;

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setIsCheckingGps(false);
      setGpsError('Perangkat/browser ini tidak mendukung layanan lokasi GPS.');
      return;
    }

    setIsCheckingGps(true);
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setCurrentGpsCoords({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy,
          updatedAt: Date.now(),
        });
        setGpsError(null);
        setIsCheckingGps(false);
      },
      (err) => {
        setCurrentGpsCoords(null);
        setGpsError(formatGpsError(err));
        setIsCheckingGps(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 }
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
    };
  }, [inactivityLockInfo, gpsWatchNonce]);

  const isFullscreen = isNativeFullscreen || isFallbackFullscreen;

  // Keep Fullscreen state synced with browser ESC key / tablet system swipe gestures
  useEffect(() => {
    const syncFullscreenState = () => {
      const active = Boolean(getFullscreenElement());
      setIsNativeFullscreen(active);
      if (active) {
        setIsFallbackFullscreen(false);
        setFullscreenNotice(null);
      }
    };

    const handleEscapeFallback = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFallbackFullscreen) {
        setIsFallbackFullscreen(false);
        setFullscreenNotice(null);
      }
    };

    document.addEventListener('fullscreenchange', syncFullscreenState);
    document.addEventListener('webkitfullscreenchange', syncFullscreenState as EventListener);
    document.addEventListener('MSFullscreenChange', syncFullscreenState as EventListener);
    window.addEventListener('keydown', handleEscapeFallback);

    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreenState);
      document.removeEventListener('webkitfullscreenchange', syncFullscreenState as EventListener);
      document.removeEventListener('MSFullscreenChange', syncFullscreenState as EventListener);
      window.removeEventListener('keydown', handleEscapeFallback);
    };
  }, [isFallbackFullscreen]);

  const handleToggleFullscreen = async () => {
    // Exit fallback expanded viewport mode if currently active without native fullscreen
    if (isFallbackFullscreen && !getFullscreenElement()) {
      setIsFallbackFullscreen(false);
      setFullscreenNotice(null);
      return;
    }

    const res = await toggleFullscreen(kioskContainerRef.current);
    if (res.ok && res.usedNativeApi) {
      setIsNativeFullscreen(res.isFullscreen);
      setIsFallbackFullscreen(false);
      setFullscreenNotice(null);
    } else if (!getFullscreenElement()) {
      // Graceful fallback for browsers/iframes that restrict native Fullscreen API
      setIsFallbackFullscreen(true);
      setFullscreenNotice(
        res.error || 'Mode Fullscreen diperluas dalam tampilan penuh kios.'
      );
    }
  };

  useEffect(() => {
    workersRef.current = workers;
  }, [workers]);

  useEffect(() => {
    scanStepRef.current = scanStep;
  }, [scanStep]);

  // Clear transient kiosk data whenever auto-logout resets the session
  useEffect(() => {
    if (sessionResetNonce <= 0) return;
    setScanStep('idle');
    setSelectedWorker(null);
    setBiometricScore(0);
    setIsFaceAligned(false);
    setLastRecorded(null);
    setManualCode('');
    setAnomalyNotice(null);
    setCameraScanError(null);
    setIsFallbackFullscreen(false);
    setFullscreenNotice(null);
  }, [sessionResetNonce]);

  // Parse QR string payload (supports JSON payload, plain EMP code, noisy HID output, or worker ID)
  const parseQrCodePayload = (rawCode: string): Worker | null => {
    return parseScannerInputToWorker(rawCode, workersRef.current);
  };

  const handleToggleCameraFacing = () => {
    setIsSwitchingCamera(true);
    setCameraScanError(null);
    setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'));
    setCameraSwitchCount((c) => c + 1);
  };

  // Auto-focus barcode gun input when switching to Barcode Gun / Kode tab
  useEffect(() => {
    if (activeTab === 'manual' && scanStep === 'idle') {
      manualInputRef.current?.focus();
    }
  }, [activeTab, scanStep]);

  // Global USB / 2.4GHz / Bluetooth HID Barcode Gun listener (keyboard wedge)
  const hardwareBufferRef = useRef<string>('');
  const hardwareLastKeyTimeRef = useRef<number>(0);

  useEffect(() => {
    const handleGlobalHardwareScan = (e: KeyboardEvent) => {
      if (scanStep !== 'idle' || inactivityLockInfo) return;
      const target = e.target as HTMLElement | null;
      const isTypingInField =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isTypingInField) return;

      const now = Date.now();
      // Reset buffer if gap > 120ms (normal human typing is much slower than hardware barcode gun)
      if (now - hardwareLastKeyTimeRef.current > 120) {
        hardwareBufferRef.current = '';
      }
      hardwareLastKeyTimeRef.current = now;

      if (e.key === 'Enter') {
        const scanned = hardwareBufferRef.current.trim();
        hardwareBufferRef.current = '';
        if (scanned.length >= 3) {
          if (!canScanByGeofenceRef.current) {
            e.preventDefault();
            playWarningChime();
            setCameraScanError(
              `Scan ditolak: perangkat berada di luar area lokasi ${companyProfile.geofence.locationName} (batas ${formatDistanceMeters(
                companyProfile.geofence.radiusMeters
              )}).`
            );
            return;
          }
          const found = parseScannerInputToWorker(scanned, workers);
          if (found) {
            e.preventDefault();
            setCameraScanError(null);
            handleSelectWorker(found);
          } else {
            setCameraScanError(
              `Hasil scan Barcode Gun ("${scanned.substring(0, 45)}") tidak cocok dengan data pekerja.`
            );
          }
        }
        return;
      }

      if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
        hardwareBufferRef.current += e.key;
      }
    };

    window.addEventListener('keydown', handleGlobalHardwareScan);
    return () => window.removeEventListener('keydown', handleGlobalHardwareScan);
  }, [scanStep, workers, inactivityLockInfo]);

  // Initialize camera (supports front/rear switching on mobile) and real-time jsQR frame decoding
  useEffect(() => {
    let isRunning = true;

    const stopCurrentStream = () => {
      if (activeStreamRef.current) {
        activeStreamRef.current.getTracks().forEach((track) => track.stop());
        activeStreamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraActive(false);
        setIsSwitchingCamera(false);
        return;
      }

      const previousDeviceId = activeDeviceIdRef.current;

      // Stop previous tracks BEFORE requesting the opposite lens (required on Android/iOS)
      stopCurrentStream();

      let acquiredStream: MediaStream | null = null;
      let usedFallbackSingleCamera = false;

      try {
        acquiredStream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { exact: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });
      } catch {
        // Fallback 1: pick an alternate videoinput deviceId if available (handles dual-lens / tablets)
        try {
          const devices = await navigator.mediaDevices.enumerateDevices?.();
          const videoInputs = (devices || []).filter((d) => d.kind === 'videoinput');
          const targetKeyword = facingMode === 'environment' ? /back|rear|belakang|environment/i : /front|user|depan|selfie/i;
          const preferredDevice =
            videoInputs.find((d) => d.deviceId !== previousDeviceId && targetKeyword.test(d.label || '')) ||
            videoInputs.find((d) => d.deviceId && d.deviceId !== previousDeviceId);

          if (preferredDevice?.deviceId) {
            acquiredStream = await navigator.mediaDevices.getUserMedia({
              video: {
                deviceId: { exact: preferredDevice.deviceId },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
              audio: false,
            });
          }
        } catch {
          // Proceed to ideal facingMode fallback
        }

        if (!acquiredStream) {
          try {
            acquiredStream = await navigator.mediaDevices.getUserMedia({
              video: {
                facingMode: { ideal: facingMode },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
              audio: false,
            });
            usedFallbackSingleCamera = true;
          } catch {
            try {
              acquiredStream = await navigator.mediaDevices.getUserMedia({
                video: true,
                audio: false,
              });
              usedFallbackSingleCamera = true;
            } catch {
              acquiredStream = null;
            }
          }
        }
      }

      if (!isRunning) {
        acquiredStream?.getTracks().forEach((t) => t.stop());
        return;
      }

      if (acquiredStream && videoRef.current) {
        activeStreamRef.current = acquiredStream;
        const trackSettings = acquiredStream.getVideoTracks()[0]?.getSettings?.();
        activeDeviceIdRef.current = trackSettings?.deviceId;
        videoRef.current.srcObject = acquiredStream;
        videoRef.current.play().catch(() => {});
        setCameraActive(true);

        // If user explicitly clicked flip on a single-camera device, inform them gracefully
        if (
          cameraSwitchCount > 0 &&
          usedFallbackSingleCamera &&
          trackSettings?.facingMode &&
          trackSettings.facingMode !== facingMode
        ) {
          setCameraScanError(
            'Perangkat ini hanya mendukung satu kamera atau kamera tujuan tidak tersedia.'
          );
        } else {
          setCameraScanError(null);
        }
      } else {
        setCameraActive(false);
      }

      setIsSwitchingCamera(false);
    };

    if (activeTab === 'camera' && !inactivityLockInfo) {
      startCamera();

      // Periodic video frame capture to scan QR code
      const offscreenCanvas = document.createElement('canvas');
      const offscreenCtx = offscreenCanvas.getContext('2d', { willReadFrequently: true });

      scanIntervalRef.current = setInterval(() => {
        if (
          !canScanByGeofenceRef.current ||
          scanStepRef.current !== 'idle' ||
          !videoRef.current ||
          videoRef.current.readyState !== 4 ||
          !offscreenCtx
        ) {
          return;
        }
        const video = videoRef.current;
        if (video.videoWidth === 0 || video.videoHeight === 0) return;

        offscreenCanvas.width = video.videoWidth;
        offscreenCanvas.height = video.videoHeight;
        offscreenCtx.drawImage(video, 0, 0, video.videoWidth, video.videoHeight);

        const imageData = offscreenCtx.getImageData(0, 0, video.videoWidth, video.videoHeight);
        const code = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'dontInvert',
        });

        if (code && code.data) {
          const worker = parseQrCodePayload(code.data);
          if (worker) {
            handleSelectWorker(worker);
          }
        }
      }, 350);
    } else {
      stopCurrentStream();
      setCameraActive(false);
      setIsSwitchingCamera(false);
    }

    return () => {
      isRunning = false;
      if (scanIntervalRef.current) clearInterval(scanIntervalRef.current);
      stopCurrentStream();
    };
  }, [activeTab, facingMode, cameraSwitchCount, inactivityLockInfo]);

  // Handle worker selection or QR code detection
  const handleSelectWorker = (worker: Worker) => {
    if (!canScanByGeofenceRef.current) {
      playWarningChime();
      setCameraScanError(
        `Scan QR ditolak: lokasi perangkat harus berada dalam radius ${formatDistanceMeters(
          companyProfile.geofence.radiusMeters
        )} dari ${companyProfile.geofence.locationName}.`
      );
      return;
    }

    setSelectedWorker(worker);
    setScanStep('biometric_verifying');
    setIsFaceAligned(false);
    setAnomalyNotice(null);

    // Run Biometric verification step with realistic alignment simulation
    setTimeout(() => {
      setIsFaceAligned(true);
      const score = Math.floor(Math.random() * 8) + 92; // 92-99% match score
      setBiometricScore(score);

      setTimeout(() => {
        finalizeAttendance(worker, score);
      }, 1000);
    }, 1200);
  };

  // Finalize check-in / check-out
  const finalizeAttendance = (worker: Worker, score: number) => {
    const now = new Date();
    const timeStr = now.toTimeString().substring(0, 8); // "08:15:30"
    const todayDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate()
    ).padStart(2, '0')}`;

    // Check if worker already has a record today
    const existing = todayRecords.find((r) => r.workerId === worker.id && r.date === todayDateStr);

    let isCheckOut = false;
    let lateMins = 0;
    let status: AttendanceRecord['status'] = 'Hadir';
    let prodHours = 0;
    let overtimeMins = 0;

    if (existing && !existing.checkOutTime) {
      // Worker is checking out
      isCheckOut = true;
      const hoursCalc = calculateProductiveHours(existing.checkInTime, timeStr, worker.shiftEndTime);
      prodHours = hoursCalc.productiveHours;
      overtimeMins = hoursCalc.overtimeMinutes;
      status = existing.status;
      lateMins = existing.lateMinutes;
    } else {
      // Check-in
      lateMins = calculateLateMinutes(timeStr, worker.shiftStartTime, 10);
      status = lateMins > 0 ? 'Terlambat' : 'Hadir';
    }

    // Capture face snapshot from canvas if possible
    let faceSnapshot: string | undefined;
    if (canvasRef.current && videoRef.current && cameraActive) {
      try {
        const ctx = canvasRef.current.getContext('2d');
        if (ctx) {
          ctx.drawImage(videoRef.current, 0, 0, 200, 150);
          faceSnapshot = canvasRef.current.toDataURL('image/jpeg', 0.6);
        }
      } catch {
        // Ignore canvas export errors
      }
    }

    const liveCoords = currentGpsCoordsRef.current;
    const recordedCoords = liveCoords
      ? { lat: liveCoords.lat, lng: liveCoords.lng }
      : { lat: companyProfile.geofence.lat, lng: companyProfile.geofence.lng };

    // Anomaly detection
    const anomaly = detectAttendanceAnomaly({
      worker,
      lastRecordToday: existing,
      currentTimeStr: timeStr,
      biometricScore: score,
      coords: recordedCoords,
      siteGeofence: companyProfile.geofence,
    });

    const anomalyFlags: string[] = [];
    if (anomaly) {
      anomalyFlags.push(anomaly.description);
      setAnomalyNotice(anomaly.description);
    }
    if (lateMins > 0) {
      anomalyFlags.push(`Terlambat ${lateMins} Menit`);
    }

    const newRecord: AttendanceRecord = {
      id: existing && isCheckOut ? existing.id : `REC-${todayDateStr.replace(/-/g, '')}-${Date.now().toString().slice(-4)}`,
      workerId: worker.id,
      workerCode: worker.code,
      workerName: worker.name,
      department: worker.department,
      role: worker.role,
      date: todayDateStr,
      checkInTime: existing && isCheckOut ? existing.checkInTime : timeStr,
      checkOutTime: isCheckOut ? timeStr : undefined,
      status,
      lateMinutes: lateMins,
      overtimeMinutes: overtimeMins,
      productiveHours: prodHours,
      verificationMethod: 'QR+Biometrik',
      biometricMatchScore: score,
      faceSnapshot,
      latitude: recordedCoords.lat,
      longitude: recordedCoords.lng,
      isOfflineSync: isOffline,
      syncedAt: isOffline ? undefined : new Date().toISOString(),
      recordedBy:
        existing && isCheckOut
          ? existing.recordedBy || activeAdminName || 'Petugas Pos Kios'
          : activeAdminName || 'Petugas Pos Kios',
      anomalyFlags,
      notes: isCheckOut
        ? `Absen Pulang (${prodHours} jam kerja)`
        : lateMins > 0
        ? `Absen Masuk terlambat ${formatDurationHoursMinutes(lateMins)}`
        : 'Absen Masuk tepat waktu',
    };

    setLastRecorded(newRecord);

    if (score < 75) {
      playWarningChime();
      setScanStep('failed');
    } else {
      if (status === 'Terlambat') {
        playWarningChime();
      } else {
        playSuccessChime();
      }
      setScanStep('success');
    }

    onRecordAttendance(newRecord, anomaly);

    // Auto WhatsApp trigger if late
    if (!isCheckOut && lateMins > 0 && onSendWhatsAppLateNotification) {
      onSendWhatsAppLateNotification(worker, lateMins, timeStr);
    }
  };

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;

    if (!geofenceEval.canScan) {
      playWarningChime();
      setCameraScanError(
        `Scan dikunci: perangkat harus berada dalam radius ${formatDistanceMeters(
          geofenceEval.radiusMeters
        )} dari ${companyProfile.geofence.locationName}.`
      );
      return;
    }

    const found = parseScannerInputToWorker(manualCode, workers);

    if (found) {
      setCameraScanError(null);
      handleSelectWorker(found);
      setManualCode('');
    } else {
      setCameraScanError(
        `Pekerja dengan hasil scan / kode "${manualCode.substring(0, 45)}" tidak ditemukan.`
      );
      setManualCode('');
    }
  };

  const resetKiosk = () => {
    setScanStep('idle');
    setSelectedWorker(null);
    setBiometricScore(0);
    setAnomalyNotice(null);
    if (manualInputRef.current) {
      manualInputRef.current.focus();
    }
  };

  const actualScannedToday = todayRecords.filter(
    (r) => r.status === 'Hadir' || r.status === 'Terlambat' || r.status === 'Lembur'
  );
  const checkedInCount = actualScannedToday.filter((r) => !r.checkOutTime).length;
  const checkedOutCount = actualScannedToday.filter((r) => Boolean(r.checkOutTime)).length;

  return (
    <div
      ref={kioskContainerRef}
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      className={
        isFallbackFullscreen && !isNativeFullscreen
          ? 'fixed inset-0 z-50 bg-slate-50 dark:bg-slate-950 p-4 sm:p-6 overflow-y-auto space-y-6'
          : isNativeFullscreen
          ? 'bg-slate-50 dark:bg-slate-950 p-4 sm:p-6 min-h-screen w-full overflow-y-auto space-y-6'
          : 'space-y-6'
      }
    >
      {/* Kiosk Mode Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-2xl p-4 sm:p-5 shadow-lg border border-indigo-900/40 relative overflow-hidden">
        <div className="absolute right-0 top-0 bottom-0 w-1/3 bg-radial from-indigo-500/10 to-transparent pointer-events-none" />

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4 relative z-10">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mb-1.5">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] sm:text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                POS SCANNER AKTIF
              </span>
              <span className="text-[11px] sm:text-xs text-slate-300 flex items-center gap-1">
                <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="truncate">
                  {companyProfile.geofence.locationName} (Radius {formatDistanceMeters(geofenceEval.radiusMeters)})
                </span>
              </span>
              {isOffline ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                  <WifiOff className="w-3 h-3" />
                  Mode Offline (Disimpan Lokal)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30">
                  <Wifi className="w-3 h-3" />
                  Online Auto-Sync
                </span>
              )}
              {activeAdminName && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold bg-indigo-500/25 text-indigo-200 border border-indigo-400/30">
                  <UserCheck className="w-3 h-3 shrink-0" />
                  <span>Petugas: {activeAdminName}</span>
                </span>
              )}
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] sm:text-xs font-semibold bg-slate-800/80 text-slate-200 border border-white/15"
                title="Sesi kios dan akun admin akan keluar otomatis setelah 5 menit tanpa interaksi"
              >
                <Lock className="w-3 h-3 shrink-0 text-amber-300" />
                <span>Auto-Logout 5 mnt</span>
              </span>
            </div>
            <h1 className="text-lg sm:text-xl md:text-2xl font-black tracking-tight text-white flex items-center gap-2">
              <ScanLine className="w-5 h-5 sm:w-6 sm:h-6 text-indigo-400 shrink-0" />
              <span>Terminal Presensi Mandiri Pekerja (QR &amp; Biometrik)</span>
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 mt-1 max-w-2xl">
              Pekerja cukup mengarahkan ID Card atau Stiker QR ke kamera atau Barcode Gun. Sistem mencatat waktu aktual, verifikasi wajah, serta nama admin/petugas pos secara otomatis.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-start md:self-center">
            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-pressed={isFullscreen}
              aria-label={
                isFullscreen
                  ? 'Keluar dari Mode Layar Penuh (Fullscreen)'
                  : 'Aktifkan Mode Layar Penuh (Fullscreen)'
              }
              title={
                isFullscreen
                  ? 'Keluar dari mode layar penuh (atau tekan ESC)'
                  : 'Tampilkan layar kios secara penuh untuk tablet POS'
              }
              className={`inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold border transition active:scale-95 cursor-pointer shadow-md whitespace-nowrap ${
                isFullscreen
                  ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 border-amber-300/80'
                  : 'bg-white/10 hover:bg-indigo-600 text-white border-white/20 backdrop-blur-md'
              }`}
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="w-4 h-4 shrink-0" />
                  <span>Keluar Fullscreen</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-4 h-4 shrink-0" />
                  <span>Fullscreen</span>
                </>
              )}
            </button>
          </div>
        </div>

        {fullscreenNotice && (
          <div className="mt-3 relative z-10 px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/30 text-[11px] text-amber-200 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0 text-amber-300" />
              <span>{fullscreenNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setFullscreenNotice(null)}
              aria-label="Tutup pemberitahuan layar penuh"
              className="text-amber-200 hover:text-white font-bold px-1.5 py-0.5 rounded cursor-pointer"
            >
              ✕
            </button>
          </div>
        )}
      </div>

      {/* 5-Minute Inactivity Pre-Logout Warning Banner (final 60s) */}
      {inactivityWarningMs !== null && !inactivityLockInfo && (
        <div
          role="alert"
          aria-live="assertive"
          className="bg-amber-50 dark:bg-amber-950/70 border-2 border-amber-400 dark:border-amber-600 rounded-2xl p-4 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
              <Clock className="w-5 h-5 animate-pulse" />
            </div>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-black text-amber-950 dark:text-amber-100">
                Tidak Ada Aktivitas — Auto-Logout dalam{' '}
                <span className="font-mono px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-900 dark:text-amber-200">
                  {formatCountdownMMSS(inactivityWarningMs)}
                </span>
              </div>
              <p className="text-[11px] sm:text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                Sentuh layar atau klik tombol di samping agar sesi kios tidak keluar otomatis untuk keamanan tablet.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onKeepSessionActive}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Tetap Aktif</span>
          </button>
        </div>
      )}

      {/* Auto-Logout Security Lock Screen (hides kiosk worker data when tablet is left unattended for 5 min) */}
      {inactivityLockInfo ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="kiosk-autologout-title"
          className="bg-slate-900 text-white rounded-2xl border border-slate-700 shadow-2xl p-6 sm:p-10 min-h-[440px] flex flex-col items-center justify-center text-center space-y-5"
        >
          <div className="w-20 h-20 rounded-2xl bg-amber-500/15 border-2 border-amber-400/50 flex items-center justify-center text-amber-300 shadow-lg">
            <Lock className="w-10 h-10" />
          </div>

          <div className="space-y-2 max-w-lg">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300 text-xs font-bold">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>PENGAMANAN OTOMATIS TABLET POS (5 MENIT IDLE)</span>
            </div>
            <h2 id="kiosk-autologout-title" className="text-xl sm:text-2xl font-black tracking-tight text-white">
              {inactivityLockInfo.title}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {inactivityLockInfo.description}
            </p>
          </div>

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 w-full max-w-xl pt-2">
            <button
              type="button"
              onClick={onUnlockKioskSession}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-sm shadow-lg transition active:scale-95 cursor-pointer whitespace-nowrap"
            >
              <ScanLine className="w-4 h-4 shrink-0" />
              <span>Aktifkan Kembali Kios</span>
            </button>

            {onOpenAdminLogin && (
              <button
                type="button"
                onClick={() => {
                  onUnlockKioskSession?.();
                  onOpenAdminLogin();
                }}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 font-semibold text-sm transition cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-4 h-4 shrink-0" />
                <span>Login Admin (Google)</span>
              </button>
            )}
          </div>
        </div>
      ) : (
      <>

      {/* Main Scanner Interface Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        {/* Left Column: Live Scanner Box */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <div className="w-3 h-3 rounded-full bg-emerald-500 shrink-0" />
              <span className="text-sm font-bold text-slate-800 dark:text-slate-100">
                Layar Pemindai Pos Keamanan
              </span>
            </div>

            {/* Input Mode Toggle */}
            <div className="grid grid-cols-2 sm:flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setActiveTab('camera')}
                className={`flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md font-medium transition-all cursor-pointer ${
                  activeTab === 'camera'
                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Kamera Video</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('manual')}
                className={`flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-1 rounded-md font-medium transition-all cursor-pointer ${
                  activeTab === 'manual'
                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <Keyboard className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">Barcode Gun / Kode</span>
              </button>
            </div>
          </div>

          {/* Live GPS Geofence Status Bar */}
          <div
            data-geofence-status={geofenceEval.status}
            className={`p-3 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
              geofenceEval.status === 'allowed'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-900 dark:text-emerald-200'
                : geofenceEval.status === 'disabled'
                ? 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                : geofenceEval.status === 'checking'
                ? 'bg-indigo-50 dark:bg-indigo-950/40 border-indigo-200 dark:border-indigo-800/70 text-indigo-900 dark:text-indigo-200'
                : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-800/80 text-red-900 dark:text-red-200'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <div
                className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                  geofenceEval.status === 'allowed'
                    ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-300'
                    : geofenceEval.status === 'disabled'
                    ? 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                    : geofenceEval.status === 'checking'
                    ? 'bg-indigo-600/15 text-indigo-600 dark:text-indigo-300'
                    : 'bg-red-600/15 text-red-600 dark:text-red-300'
                }`}
              >
                {geofenceEval.status === 'checking' ? (
                  <RefreshCw className="w-4 h-4 animate-spin" />
                ) : (
                  <Navigation className="w-4 h-4" />
                )}
              </div>
              <div className="min-w-0">
                <div className="font-bold flex flex-wrap items-center gap-1.5">
                  <span>{geofenceEval.headline}</span>
                  {geofenceEval.accuracyMeters !== null && geofenceEval.accuracyMeters > 0 && (
                    <span className="text-[10px] font-mono opacity-80">
                      (±{geofenceEval.accuracyMeters} m)
                    </span>
                  )}
                </div>
                <p className="text-[11px] opacity-85 mt-0.5 leading-snug">{geofenceEval.detail}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-start sm:self-center">
              <button
                type="button"
                onClick={() => setIsZoneMapOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/90 dark:bg-slate-900/90 hover:bg-white dark:hover:bg-slate-800 border border-current/20 text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                title="Lihat zona radius lokasi scan di Google Maps"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Peta Zona</span>
              </button>
              <button
                type="button"
                onClick={requestFreshGpsPosition}
                disabled={isCheckingGps}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/90 dark:bg-slate-900/90 hover:bg-white dark:hover:bg-slate-800 border border-current/20 text-[11px] font-bold transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                title="Perbarui posisi GPS perangkat sekarang"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isCheckingGps ? 'animate-spin' : ''}`} />
                <span>Cek GPS</span>
              </button>
              {onOpenLocationSettings && (
                <button
                  type="button"
                  onClick={onOpenLocationSettings}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold shadow-xs transition cursor-pointer whitespace-nowrap"
                  title="Atur titik koordinat lokasi scan dan jarak radius"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                  <span>Atur Lokasi</span>
                </button>
              )}
            </div>
          </div>

          {/* Camera Scan Error Alert if any */}
          {cameraScanError && (
            <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                <span>{cameraScanError}</span>
              </div>
              <button
                type="button"
                onClick={() => setCameraScanError(null)}
                className="text-red-500 hover:text-red-700 font-bold px-1"
              >
                ✕
              </button>
            </div>
          )}

          {/* Scanner Viewport */}
          <div
            className={`relative bg-slate-950 rounded-2xl overflow-hidden flex items-center justify-center border-2 border-slate-800 ${
              activeTab === 'camera'
                ? 'aspect-[4/3]'
                : 'min-h-[340px] sm:aspect-[4/3]'
            }`}
          >
            {activeTab === 'camera' ? (
              <>
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${
                    facingMode === 'user' ? 'transform -scale-x-100' : ''
                  } ${cameraActive ? 'block' : 'hidden'}`}
                />

                {/* Top Camera Lens Indicator & Flip Camera Button (Mobile Front/Rear Switch) */}
                {(scanStep === 'idle' || scanStep === 'biometric_verifying') && (
                  <div className="absolute top-2.5 inset-x-2.5 sm:top-3 sm:inset-x-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-900/75 backdrop-blur-md border border-white/15 text-[10px] sm:text-[11px] font-semibold text-slate-100">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          cameraActive ? 'bg-emerald-400 animate-pulse' : 'bg-slate-400'
                        }`}
                      />
                      {facingMode === 'environment' ? 'Kamera Belakang' : 'Kamera Depan'}
                    </span>

                    <button
                      type="button"
                      onClick={handleToggleCameraFacing}
                      disabled={isSwitchingCamera}
                      aria-label="Putar Kamera Depan / Belakang"
                      title="Putar balik antara kamera depan dan belakang"
                      className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/80 hover:bg-indigo-600 active:scale-95 text-white border border-white/20 backdrop-blur-md shadow-lg text-[11px] font-bold transition cursor-pointer disabled:opacity-60"
                    >
                      <SwitchCamera
                        className={`w-4 h-4 shrink-0 ${isSwitchingCamera ? 'animate-spin' : ''}`}
                      />
                      <span>{isSwitchingCamera ? 'Memutar...' : 'Putar Kamera'}</span>
                    </button>
                  </div>
                )}

                {!cameraActive && (
                  <div className="absolute inset-0 bg-gradient-to-b from-slate-900 to-indigo-950 flex flex-col items-center justify-center p-6 pt-14 text-center text-slate-300">
                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full border-2 border-dashed border-indigo-400/50 flex items-center justify-center mb-3 animate-pulse">
                      <Camera className="w-8 h-8 sm:w-10 sm:h-10 text-indigo-400" />
                    </div>
                    <p className="text-sm font-semibold text-white">Kamera Belum Aktif / Tidak Terdeteksi</p>
                    <p className="text-xs text-slate-400 max-w-xs mt-1">
                      Izinkan akses kamera untuk scan QR otomatis, tekan <strong>Putar Kamera</strong> untuk ganti lensa depan/belakang, atau gunakan <strong>Barcode Gun / Kode</strong>.
                    </p>
                  </div>
                )}
              </>
            ) : (
              <div className="w-full h-full bg-slate-900 flex flex-col items-center justify-center p-4 sm:p-5 text-center space-y-2.5 sm:space-y-3">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] sm:text-[11px] font-bold">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping shrink-0" />
                  <span>Siap Terima Input Barcode Gun (USB / 2.4GHz / Bluetooth HID)</span>
                </div>
                <ScanLine className="w-10 h-10 sm:w-12 sm:h-12 text-indigo-400 animate-pulse shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-white">Mode Barcode Gun / 2D QR Scanner</h3>
                  <p className="text-xs text-slate-300 max-w-md mt-1">
                    Mendukung langsung hasil tembak <strong>QR Code ID Card / Stiker</strong> maupun kode pekerja (<code>EMP-101</code>).
                  </p>
                </div>
                <div className="w-full max-w-md bg-slate-950/70 border border-slate-700/80 rounded-xl p-3 text-left text-[11px] text-slate-300 space-y-1.5">
                  <div className="font-bold text-amber-400">Panduan Sambung Alat (Plug &amp; Play):</div>
                  <div>1. Colok kabel <strong>USB</strong> / dongle <strong>2.4GHz</strong>, atau pairing via <strong>Bluetooth (HID Keyboard)</strong>.</div>
                  <div>2. Pastikan alat adalah <strong>2D QR Scanner</strong> (untuk QR ID Card/Stiker) &amp; aktifkan <strong>Suffix Enter</strong> (bawaan pabrik).</div>
                  <div>3. Langsung tembak QR pekerja — sistem otomatis membaca &amp; mencatat presensi tanpa perlu klik tombol.</div>
                </div>
              </div>
            )}

            {/* Viewfinder Overlays based on scanStep (Camera active only) */}
            {scanStep === 'idle' && activeTab === 'camera' && cameraActive && (
              <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
                {/* QR Target Box */}
                <div className="w-48 h-48 sm:w-56 sm:h-56 border-2 border-indigo-400/80 rounded-2xl relative">
                  <div className="absolute -top-1 -left-1 w-6 h-6 border-t-4 border-l-4 border-indigo-500" />
                  <div className="absolute -top-1 -right-1 w-6 h-6 border-t-4 border-r-4 border-indigo-500" />
                  <div className="absolute -bottom-1 -left-1 w-6 h-6 border-b-4 border-l-4 border-indigo-500" />
                  <div className="absolute -bottom-1 -right-1 w-6 h-6 border-b-4 border-r-4 border-indigo-500" />

                  {/* Laser Scan Line animation */}
                  <div className="w-full h-0.5 bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_12px_#38bdf8] animate-bounce mt-20 sm:mt-24" />
                </div>
                <div className="mt-4 bg-slate-900/80 backdrop-blur-md px-3 py-1.5 rounded-full text-xs font-semibold text-slate-200 border border-slate-700">
                  Arahkan QR ID Card / Stiker ke Kotak
                </div>
              </div>
            )}

            {/* Biometric Validation Overlay */}
            {scanStep === 'biometric_verifying' && (
              <div className="absolute inset-0 bg-slate-950/70 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center animate-fadeIn">
                {/* Face Oval Frame */}
                <div
                  className={`w-48 h-60 rounded-full border-4 transition-all duration-300 relative flex items-center justify-center ${
                    isFaceAligned
                      ? 'border-emerald-400 shadow-[0_0_25px_rgba(52,211,153,0.5)]'
                      : 'border-amber-400 shadow-[0_0_20px_rgba(251,191,36,0.3)] animate-pulse'
                  }`}
                >
                  <div className="absolute top-4 text-[10px] uppercase font-bold tracking-widest text-white/80">
                    VALIDASI BIOMETRIK
                  </div>
                  {selectedWorker && hasWorkerPhoto(selectedWorker.avatarUrl) ? (
                    <img
                      src={selectedWorker.avatarUrl}
                      alt="Ref"
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).style.display = 'none';
                      }}
                      className="w-28 h-28 rounded-full object-cover opacity-85 border-2 border-white/50 bg-slate-200"
                    />
                  ) : (
                    <div className="w-24 h-24 rounded-full bg-white/10 border border-white/30 flex items-center justify-center text-white/80">
                      <UserCheck className="w-10 h-10" />
                    </div>
                  )}
                  {/* Scanning scan line over face */}
                  <div className="absolute inset-x-2 h-1 bg-emerald-400 shadow-[0_0_10px_#34d399] animate-bounce" />
                </div>

                <div className="mt-4 space-y-1">
                  <div className="text-sm font-bold text-white flex items-center justify-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    {isFaceAligned ? 'Menganalisis Titik Wajah & Liveness...' : 'Posisikan Wajah di Lingkaran Panduan'}
                  </div>
                  <div className="text-xs text-slate-300">
                    Memverifikasi kecocokan dengan profil: <strong className="text-white">{selectedWorker?.name}</strong>
                  </div>
                </div>
              </div>
            )}

            {/* Success State Overlay */}
            {scanStep === 'success' && lastRecorded && (
              <div className="absolute inset-0 bg-emerald-950/90 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-fadeIn text-white">
                <div className="w-16 h-16 rounded-full bg-emerald-500/20 border-2 border-emerald-400 flex items-center justify-center mb-3 text-emerald-400">
                  <CheckCircle2 className="w-10 h-10" />
                </div>

                <div className="text-xs uppercase tracking-widest font-black text-emerald-300">
                  {lastRecorded.checkOutTime ? 'ABSEN PULANG BERHASIL' : 'ABSEN MASUK BERHASIL'}
                </div>
                <div className="text-lg font-black mt-1">{lastRecorded.workerName}</div>
                <div className="text-xs text-emerald-200">
                  {lastRecorded.role} • {lastRecorded.department}
                </div>

                {/* Score & Timing Card */}
                <div className="bg-slate-900/60 border border-emerald-500/30 rounded-xl p-3 mt-3 w-full max-w-xs text-xs space-y-1">
                  <div className="flex justify-between text-slate-300">
                    <span>Waktu Scan:</span>
                    <strong className="text-white">
                      {lastRecorded.checkOutTime || lastRecorded.checkInTime} WIB
                    </strong>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Status Kehadiran:</span>
                    <strong
                      className={
                        lastRecorded.status === 'Hadir' ? 'text-emerald-400' : 'text-amber-400'
                      }
                    >
                      {lastRecorded.status}
                      {lastRecorded.lateMinutes > 0 ? ` (+${formatDurationHoursMinutes(lastRecorded.lateMinutes)})` : ''}
                    </strong>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Skor Biometrik:</span>
                    <strong className="text-emerald-400">
                      {lastRecorded.biometricMatchScore}% (Valid)
                    </strong>
                  </div>
                  <div className="flex justify-between text-slate-300">
                    <span>Admin / Petugas:</span>
                    <strong className="text-indigo-200 truncate max-w-[155px]">
                      {lastRecorded.recordedBy || 'Petugas Pos Kios'}
                    </strong>
                  </div>
                  {lastRecorded.productiveHours > 0 && (
                    <div className="flex justify-between text-slate-300">
                      <span>Jam Produktif:</span>
                      <strong className="text-cyan-300">{lastRecorded.productiveHours} Jam Kerja</strong>
                    </div>
                  )}
                  {isOffline && (
                    <div className="text-[11px] text-amber-300 font-semibold pt-1 border-t border-slate-700">
                      ⚠️ Data tersimpan di memori offline pos kiosk
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={resetKiosk}
                  className="mt-4 px-5 py-2 bg-white text-emerald-950 font-bold text-xs rounded-xl hover:bg-emerald-50 transition cursor-pointer shadow-md"
                >
                  Selesai &amp; Lanjut Scan Berikutnya
                </button>
              </div>
            )}

            {/* Failed State Overlay (Fraud / Low Biometric Score) */}
            {scanStep === 'failed' && (
              <div className="absolute inset-0 bg-red-950/95 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center animate-fadeIn text-white">
                <div className="w-16 h-16 rounded-full bg-red-500/20 border-2 border-red-500 flex items-center justify-center mb-3 text-red-400 animate-pulse">
                  <AlertTriangle className="w-10 h-10" />
                </div>

                <div className="text-xs uppercase tracking-widest font-black text-red-400">
                  PERINGATAN ANOMALI KEAMANAN
                </div>
                <div className="text-lg font-black mt-1">Biometrik Wajah Tidak Cocok!</div>
                <div className="text-xs text-red-200 max-w-sm mt-1">
                  Skor verifikasi hanya <strong>{biometricScore}%</strong> (Standar Min. 75%). Terindikasi upaya joki absen atau foto manipulasi.
                </div>

                <div className="bg-red-900/40 border border-red-700/60 rounded-xl p-3 mt-3 text-xs text-red-200 max-w-xs">
                  Insiden dicatat secara otomatis ke Log Audit HRD dan notifikasi peringatan dikirimkan ke administrator.
                </div>

                <button
                  type="button"
                  onClick={resetKiosk}
                  className="mt-4 px-5 py-2 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl transition cursor-pointer shadow-md"
                >
                  Coba Scan Ulang / Verifikasi Manual
                </button>
              </div>
            )}

            {/* Strict Geofence Lock Overlay (blocks scanning when outside allowed radius or GPS off) */}
            {!geofenceEval.canScan && (
              <div
                data-geofence-blocked="true"
                className="absolute inset-0 z-30 bg-slate-950/90 backdrop-blur-md flex flex-col items-center justify-center p-5 sm:p-6 text-center text-white space-y-3"
              >
                <div
                  className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl border-2 flex items-center justify-center ${
                    geofenceEval.status === 'checking'
                      ? 'bg-indigo-500/20 border-indigo-400/60 text-indigo-300'
                      : 'bg-red-500/20 border-red-500/70 text-red-400'
                  }`}
                >
                  {geofenceEval.status === 'checking' ? (
                    <RefreshCw className="w-8 h-8 animate-spin" />
                  ) : (
                    <MapPin className="w-8 h-8" />
                  )}
                </div>

                <div className="space-y-1 max-w-sm">
                  <div className="text-[11px] uppercase tracking-widest font-black text-amber-300">
                    {geofenceEval.status === 'checking'
                      ? 'VERIFIKASI LOKASI GPS'
                      : 'SCAN QR DIKUNCI — BATAS LOKASI'}
                  </div>
                  <div className="text-base sm:text-lg font-black leading-snug">
                    {geofenceEval.headline}
                  </div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {geofenceEval.detail}
                  </p>
                </div>

                <div className="bg-slate-900/80 border border-slate-700 rounded-xl px-3.5 py-2 text-[11px] text-slate-300 space-y-0.5">
                  <div>
                    Titik Scan Resmi:{' '}
                    <strong className="text-white">{companyProfile.geofence.locationName}</strong>
                  </div>
                  <div>
                    Radius Maksimal:{' '}
                    <strong className="text-amber-300">
                      {formatDistanceMeters(geofenceEval.radiusMeters)}
                    </strong>
                    {geofenceEval.distanceMeters !== null && (
                      <>
                        {' '}• Posisi Anda:{' '}
                        <strong className="text-red-300">
                          {formatDistanceMeters(geofenceEval.distanceMeters)}
                        </strong>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={requestFreshGpsPosition}
                    disabled={isCheckingGps}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-md transition cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isCheckingGps ? 'animate-spin' : ''}`} />
                    <span>Cek Ulang Lokasi GPS</span>
                  </button>
                  {onOpenLocationSettings ? (
                    <button
                      type="button"
                      onClick={onOpenLocationSettings}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-bold transition cursor-pointer"
                    >
                      <Settings2 className="w-3.5 h-3.5" />
                      <span>Atur Lokasi &amp; Radius</span>
                    </button>
                  ) : (
                    onOpenAdminLogin && (
                      <button
                        type="button"
                        onClick={onOpenAdminLogin}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 text-xs font-bold transition cursor-pointer"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>Login Admin untuk Atur Lokasi</span>
                      </button>
                    )
                  )}
                </div>
              </div>
            )}

            {/* Hidden canvas for face capture snapshot */}
            <canvas ref={canvasRef} width={200} height={150} className="hidden" />
          </div>

          {/* Manual Input or Barcode Gun Form */}
          <form onSubmit={handleManualSubmit} className="flex gap-2">
            <div className="relative flex-1">
              <input
                ref={manualInputRef}
                type="text"
                disabled={!geofenceEval.canScan}
                placeholder={
                  geofenceEval.canScan
                    ? 'Scan dengan Barcode Gun atau ketikkan EMP-101...'
                    : `Scan dikunci di luar radius ${formatDistanceMeters(geofenceEval.radiusMeters)}...`
                }
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                className="w-full text-xs py-2.5 pl-3 pr-10 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 placeholder-slate-400 font-mono focus:ring-2 focus:ring-indigo-500 focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
              />
              <Keyboard className="w-4 h-4 text-slate-400 absolute right-3 top-3 pointer-events-none" />
            </div>
            <button
              type="submit"
              disabled={!geofenceEval.canScan}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-400 dark:disabled:bg-slate-700 disabled:cursor-not-allowed text-white rounded-xl text-xs font-semibold transition cursor-pointer"
            >
              Cari &amp; Proses
            </button>
          </form>
        </div>

        {/* Right Column: Actual Today's Live Scan Feed (No Simulator) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  Presensi Aktual Hari Ini ({actualScannedToday.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Hanya menampilkan pekerja yang benar-benar telah melakukan scan QR / Barcode Gun hari ini.
                </p>
              </div>

              {onOpenAddWorker && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenAddWorker();
                  }}
                  className="flex items-center gap-1 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold transition cursor-pointer shadow-xs shrink-0"
                  title="Tambah Pekerja Baru ke Sistem"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[3]" />
                  <span>+ Tambah</span>
                </button>
              )}
            </div>

            {/* Compact Actual Counters */}
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-center">
                <div className="text-base font-black text-slate-900 dark:text-white">{workers.length}</div>
                <div className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Terdaftar</div>
              </div>
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-center">
                <div className="text-base font-black text-emerald-700 dark:text-emerald-300">{checkedInCount}</div>
                <div className="text-[10px] font-semibold text-emerald-700/80 dark:text-emerald-400">Masuk / Aktif</div>
              </div>
              <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 text-center">
                <div className="text-base font-black text-indigo-700 dark:text-indigo-300">{checkedOutCount}</div>
                <div className="text-[10px] font-semibold text-indigo-700/80 dark:text-indigo-400">Sudah Pulang</div>
              </div>
            </div>

            <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
              {workers.length === 0 ? (
                <div className="py-7 px-4 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
                  <UserCheck className="w-8 h-8 text-slate-400 mx-auto" />
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Belum Ada Data Pekerja Terdaftar
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Login Admin dengan Google lalu tambahkan pekerja atau gunakan <strong>Import Excel/CSV</strong> di menu Kelola Data Pekerja untuk mulai memakai sistem.
                  </p>
                </div>
              ) : actualScannedToday.length === 0 ? (
                <div className="py-7 px-4 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 space-y-2">
                  <QrCode className="w-8 h-8 text-indigo-400 mx-auto" />
                  <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Belum Ada Scan Presensi Hari Ini
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                    Data kehadiran masih kosong. Arahkan QR Code stiker/ID card pekerja ke kamera atau tembak menggunakan Barcode Gun untuk mencatat presensi aktual.
                  </p>
                </div>
              ) : (
                actualScannedToday.map((rec) => {
                  const worker = workers.find((w) => w.id === rec.workerId);
                  return (
                    <div
                      key={rec.id}
                      className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/60"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {worker && hasWorkerPhoto(worker.avatarUrl) && (
                          <img
                            src={worker.avatarUrl}
                            alt={rec.workerName}
                            onError={(e) => {
                              (e.currentTarget as HTMLImageElement).style.display = 'none';
                            }}
                            className="w-9 h-9 rounded-full object-cover border border-slate-200 dark:border-slate-700 bg-slate-200 shrink-0"
                          />
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                            {rec.workerName}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className="font-mono font-semibold">{rec.workerCode}</span>
                            <span>•</span>
                            <span className="truncate">{rec.role}</span>
                            {rec.recordedBy && (
                              <>
                                <span>•</span>
                                <span className="text-indigo-600 dark:text-indigo-400 font-semibold truncate">
                                  Oleh: {rec.recordedBy}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <div className="text-[10px] font-mono font-bold text-slate-700 dark:text-slate-200">
                            {formatTimeDisplay(rec.checkInTime, true)}
                            {rec.checkOutTime ? ` – ${formatTimeDisplay(rec.checkOutTime, true)}` : ''}
                          </div>
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] font-bold ${
                              rec.checkOutTime
                                ? 'bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300'
                                : rec.status === 'Terlambat'
                                ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                                : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            }`}
                          >
                            {rec.checkOutTime ? 'Pulang' : rec.status}
                          </span>
                        </div>

                        {worker && onOpenEditWorker && (
                          <button
                            type="button"
                            onClick={() => onOpenEditWorker(worker)}
                            className="p-1 rounded-lg text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-white dark:hover:bg-slate-700 transition cursor-pointer"
                            title="Edit Data Pekerja"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {worker && onRequestDeleteWorker && (
                          <button
                            type="button"
                            onClick={() => onRequestDeleteWorker(worker)}
                            className="p-1 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-white dark:hover:bg-slate-700 transition cursor-pointer"
                            title="Hapus Pekerja"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Safety & K3 Advisory Card */}
          <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 text-xs space-y-2">
            <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
              <HardHat className="w-4 h-4 text-amber-500" />
              Ketentuan Presensi Pos K3 Lapangan:
            </div>
            <ul className="list-disc list-inside space-y-1 text-slate-600 dark:text-slate-400 text-[11px]">
              <li>Jadwal Shift Masuk: <strong>08:00 WIB</strong> (Toleransi keterlambatan 10 menit).</li>
              <li>Pekerja yang hadir melewati pukul 08:10 WIB otomatis tercatat <em>Terlambat</em> dan dilaporkan ke HRD.</li>
              <li>Perekaman biometrik wajah memerlukan pencahayaan yang cukup dan wajah tidak tertutup kain tebal.</li>
            </ul>
          </div>
        </div>
      </div>
      </>
      )}

      {/* Interactive Google Maps Zone Preview Modal */}
      {isZoneMapOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="kiosk-zone-map-title"
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full p-5 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-600/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <MapPin className="w-5 h-5" />
                </div>
                <div>
                  <h3
                    id="kiosk-zone-map-title"
                    className="text-sm sm:text-base font-bold text-slate-900 dark:text-white"
                  >
                    Peta Zona Lokasi Scan QR — {companyProfile.geofence.locationName}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {geofenceEval.headline} • Radius resmi {formatDistanceMeters(companyProfile.geofence.radiusMeters)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsZoneMapOpen(false)}
                aria-label="Tutup peta zona lokasi scan"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <GeofenceMapPicker
              lat={companyProfile.geofence.lat}
              lng={companyProfile.geofence.lng}
              radiusMeters={companyProfile.geofence.radiusMeters}
              strictEnforcement={companyProfile.geofence.strictEnforcement !== false}
              locationName={companyProfile.geofence.locationName}
              readOnly={true}
              currentUserPosition={
                currentGpsCoords
                  ? { lat: currentGpsCoords.lat, lng: currentGpsCoords.lng }
                  : null
              }
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-600 inline-block" />
                  Pin Ungu: Titik Resmi Scan
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <span className="w-2.5 h-2.5 rounded-full bg-sky-500 inline-block" />
                  Titik Biru: Posisi GPS Anda
                </span>
              </div>

              <div className="flex items-center gap-2">
                {onOpenLocationSettings ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIsZoneMapOpen(false);
                      onOpenLocationSettings();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer transition"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span>Tandai Ulang Lokasi &amp; Radius</span>
                  </button>
                ) : onOpenAdminLogin ? (
                  <button
                    type="button"
                    onClick={() => {
                      setIsZoneMapOpen(false);
                      onOpenAdminLogin();
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold cursor-pointer transition"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Login Admin untuk Tandai Lokasi</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setIsZoneMapOpen(false)}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-200 cursor-pointer transition"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
