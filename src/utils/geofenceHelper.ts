import { getDistanceInMeters, CompanyProfile } from './attendanceLogic';

export const MIN_GEOFENCE_RADIUS_METERS = 10;
export const MAX_GEOFENCE_RADIUS_METERS = 5000;
export const DEFAULT_GEOFENCE_RADIUS_METERS = 100;
export const PRESET_GEOFENCE_RADII = [25, 50, 100, 200, 500, 1000] as const;

export interface LiveGpsCoords {
  lat: number;
  lng: number;
  accuracyMeters?: number | null;
  updatedAt?: number;
}

export type GeofenceStatus = 'disabled' | 'checking' | 'allowed' | 'outside' | 'unavailable';

export interface GeofenceEvaluation {
  status: GeofenceStatus;
  canScan: boolean;
  distanceMeters: number | null;
  radiusMeters: number;
  accuracyMeters: number | null;
  headline: string;
  detail: string;
}

/**
 * Formats a distance in meters into a readable Indonesian string (e.g. "45 m" or "1,25 km").
 */
export function formatDistanceMeters(meters: number): string {
  const safe = Math.max(0, Math.round(meters));
  if (safe < 1000) {
    return `${safe} m`;
  }
  const km = (safe / 1000).toFixed(2).replace('.', ',');
  return `${km} km`;
}

/**
 * Validates and normalizes geofence configuration before saving.
 */
export function sanitizeGeofenceConfig(
  input: Partial<CompanyProfile['geofence']>,
  fallback: CompanyProfile['geofence']
): { ok: true; geofence: CompanyProfile['geofence'] } | { ok: false; error: string } {
  const lat = typeof input.lat === 'number' ? input.lat : Number(input.lat);
  const lng = typeof input.lng === 'number' ? input.lng : Number(input.lng);
  const rawRadius =
    typeof input.radiusMeters === 'number' ? input.radiusMeters : Number(input.radiusMeters);

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return {
      ok: false,
      error: 'Koordinat Latitude tidak valid (harus angka antara -90 sampai 90).',
    };
  }
  if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
    return {
      ok: false,
      error: 'Koordinat Longitude tidak valid (harus angka antara -180 sampai 180).',
    };
  }
  if (!Number.isFinite(rawRadius) || rawRadius < MIN_GEOFENCE_RADIUS_METERS || rawRadius > MAX_GEOFENCE_RADIUS_METERS) {
    return {
      ok: false,
      error: `Jarak radius scan harus antara ${MIN_GEOFENCE_RADIUS_METERS} meter hingga ${MAX_GEOFENCE_RADIUS_METERS} meter.`,
    };
  }

  return {
    ok: true,
    geofence: {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      radiusMeters: Math.round(rawRadius),
      locationName: (input.locationName ?? fallback.locationName).trim() || fallback.locationName,
      strictEnforcement: input.strictEnforcement !== false,
    },
  };
}

/**
 * Parses pasted latitude/longitude strings or Google Maps URLs into numeric coordinates.
 * Supports:
 * - "-6.2088, 106.8456"
 * - "https://www.google.com/maps/@-6.2088,106.8456,17z"
 * - "https://maps.google.com/?q=-6.2088,106.8456"
 */
export function parseCoordinatesText(raw: string): { lat: number; lng: number } | null {
  if (!raw || !raw.trim()) return null;
  const text = raw.trim();

  // Match @lat,lng (Google Maps share URLs) or q=lat,lng or plain "lat, lng"
  const patterns = [
    /@(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/,
    /[?&](?:q|ll|destination)=(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/,
    /(-?\d{1,2}(?:\.\d+)?)\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)/,
  ];

  for (const regex of patterns) {
    const match = text.match(regex);
    if (match) {
      const lat = Number(match[1]);
      const lng = Number(match[2]);
      if (
        Number.isFinite(lat) &&
        Number.isFinite(lng) &&
        lat >= -90 &&
        lat <= 90 &&
        lng >= -180 &&
        lng <= 180
      ) {
        return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
      }
    }
  }

  return null;
}

/**
 * Evaluates whether the current device GPS position is permitted to scan QR codes at the kiosk.
 */
export function evaluateKioskGeofence(params: {
  currentCoords: LiveGpsCoords | null;
  siteGeofence: CompanyProfile['geofence'];
  gpsError?: string | null;
  isChecking?: boolean;
}): GeofenceEvaluation {
  const { currentCoords, siteGeofence, gpsError, isChecking } = params;
  const radiusMeters = Math.max(
    MIN_GEOFENCE_RADIUS_METERS,
    Math.round(siteGeofence.radiusMeters || DEFAULT_GEOFENCE_RADIUS_METERS)
  );
  const strictEnabled = siteGeofence.strictEnforcement !== false;
  const siteName = siteGeofence.locationName || 'Lokasi Pos Scan';

  if (!strictEnabled) {
    const distance = currentCoords
      ? getDistanceInMeters(
          currentCoords.lat,
          currentCoords.lng,
          siteGeofence.lat,
          siteGeofence.lng
        )
      : null;
    return {
      status: 'disabled',
      canScan: true,
      distanceMeters: distance,
      radiusMeters,
      accuracyMeters: currentCoords?.accuracyMeters ?? null,
      headline: 'Pembatasan Lokasi Scan Nonaktif',
      detail: `Mode kunci lokasi sedang dinonaktifkan admin. Scan QR diperbolehkan dari mana saja.`,
    };
  }

  if (currentCoords) {
    const distance = getDistanceInMeters(
      currentCoords.lat,
      currentCoords.lng,
      siteGeofence.lat,
      siteGeofence.lng
    );
    const accuracyMeters =
      typeof currentCoords.accuracyMeters === 'number'
        ? Math.round(currentCoords.accuracyMeters)
        : null;

    if (distance <= radiusMeters) {
      return {
        status: 'allowed',
        canScan: true,
        distanceMeters: distance,
        radiusMeters,
        accuracyMeters,
        headline: `Lokasi Scan Valid (${formatDistanceMeters(distance)} dari pusat)`,
        detail: `Perangkat berada di dalam area ${siteName} (batas maksimal ${formatDistanceMeters(
          radiusMeters
        )}). Scan QR & Barcode Gun aktif.`,
      };
    }

    return {
      status: 'outside',
      canScan: false,
      distanceMeters: distance,
      radiusMeters,
      accuracyMeters,
      headline: `Di Luar Area Scan (${formatDistanceMeters(distance)} dari lokasi)`,
      detail: `Scan QR hanya berlaku dalam radius ${formatDistanceMeters(
        radiusMeters
      )} dari ${siteName}. Dekati lokasi pos atau minta Admin menyesuaikan titik/jarak scan.`,
    };
  }

  if (isChecking) {
    return {
      status: 'checking',
      canScan: false,
      distanceMeters: null,
      radiusMeters,
      accuracyMeters: null,
      headline: 'Memverifikasi Lokasi GPS Perangkat...',
      detail: `Memastikan perangkat berada dalam radius ${formatDistanceMeters(
        radiusMeters
      )} dari ${siteName} sebelum mengaktifkan scan QR.`,
    };
  }

  return {
    status: 'unavailable',
    canScan: false,
    distanceMeters: null,
    radiusMeters,
    accuracyMeters: null,
    headline: 'Izin Lokasi GPS Diperlukan untuk Scan QR',
    detail:
      gpsError ||
      `Aktifkan GPS dan izinkan akses lokasi browser agar perangkat dapat diverifikasi berada di ${siteName} (maks. ${formatDistanceMeters(
        radiusMeters
      )}).`,
  };
}
