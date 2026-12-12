import {
  Worker,
  AttendanceRecord,
  AnomalyLog,
  CompanyProfile,
} from '../utils/attendanceLogic';

export const COMPANY_PROFILE: CompanyProfile = {
  name: 'PT REKAYASA KONSTRUKSI NUSANTARA',
  subTitle: 'Divisi Proyek Konstruksi & Fabrikasi Infrastruktur Terpadu',
  address: 'Kawasan Industri Terpadu Blok D7, Cikarang - Jawa Barat',
  hotline: '021-8990-4500 | hr-support@ptrekayasa.co.id',
  logoUrl:
    'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect width="100" height="100" rx="20" fill="%234338ca"/><path d="M50 18 L82 76 L18 76 Z" fill="none" stroke="%23fbbf24" stroke-width="6.5" stroke-linejoin="round"/><circle cx="50" cy="56" r="8" fill="%23fbbf24"/><rect x="47" y="37" width="6" height="11" fill="%23fbbf24"/></svg>',
  geofence: {
    lat: -6.2088,
    lng: 106.8456,
    radiusMeters: 600,
    locationName: 'Gerbang Utama & Workshop Site A',
  },
};

// Production mode: start completely empty with actual data only (no demo workers or sample attendance)
export const INITIAL_WORKERS: Worker[] = [];

export const INITIAL_ATTENDANCE_RECORDS: AttendanceRecord[] = [];

export const INITIAL_ANOMALIES: AnomalyLog[] = [];
