import React, { useState, useEffect, useRef } from 'react';
import {
  ScanLine,
  LayoutDashboard,
  Printer,
  BarChart3,
  Calculator,
  ShieldAlert,
  Users,
  Database,
  Moon,
  Sun,
  Wifi,
  WifiOff,
  Bell,
  HardHat,
  ChevronDown,
  ExternalLink,
  MessageSquare,
  CheckCircle2,
  AlertTriangle,
  Building2,
  Edit,
  Plus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Lock,
  LogIn,
  LogOut,
  ShieldCheck,
  Mail,
  Send,
  X,
  Zap,
} from 'lucide-react';

import {
  Worker,
  AttendanceRecord,
  AnomalyLog,
  AppUserRole,
  RolePermission,
  ROLE_PERMISSIONS,
  CompanyProfile,
  AdminAccount,
  upsertWorker,
  addUniqueJobRole,
  formatDurationHoursMinutes,
  hasWorkerPhoto,
  resolveAdminAccess,
  normalizeAdminEmail,
  DEFAULT_SUPERVISOR_GROUPS,
  resolveWorkerSupervisorGroup,
  upsertAttendanceRecords,
  purgeSeededDemoData,
  buildAdminInviteEmail,
  isOwnerSuperAdminEmail,
  ensureOwnerAdminAccount,
} from './utils/attendanceLogic';
import {
  INITIAL_ANOMALIES,
  COMPANY_PROFILE,
} from './data/mockData';
import {
  type AuthUser,
  fetchCurrentAdminSession,
  logoutAdminSession,
  fetchWorkersFromApi,
  syncWorkersToApi,
  deleteWorkerFromApi,
  fetchAttendancesFromApi,
  syncAttendancesToApi,
  deleteAttendancesFromApi,
  fetchAdminAccountsFromApi,
  syncAdminAccountsToApi,
  deleteAdminAccountFromApi,
  fetchAllAppSettingsFromApi,
  saveAppSettingToApi,
  saveFraudLogToApi,
  sendAutomatedEmailViaApi,
  submitPublicAttendanceScan,
  getWitaDateStr,
} from './lib/apiClient';
import { exitFullscreen } from './utils/fullscreenHelper';
import {
  KIOSK_IDLE_TIMEOUT_MS,
  KIOSK_IDLE_WARNING_MS,
  USER_ACTIVITY_EVENTS,
  evaluateInactivityState,
  shouldThrottleActivity,
  formatCountdownMMSS,
  buildAutoLogoutSummary,
  AutoLogoutSummary,
} from './utils/inactivityHelper';
import {
  AutoSendChannelMode,
  DAILY_EMAIL_DIGEST_STORAGE_KEY,
  DEFAULT_DAILY_EMAIL_DIGEST_CONFIG,
  DailyEmailDeliveryLog,
  DailyEmailDigestConfig,
  DailyEmailDigestState,
  appendDeliveryLog,
  buildPreviousDayAttendanceDigest,
  buildWebhookDigestPayload,
  composeDailyDigestEmail,
  evaluateAutoSendEligibility,
  evaluateDailyDigestSchedule,
  getYesterdayDateStr,
  isValidHttpsWebhookUrl,
  resolveDigestRecipients,
  sanitizeAutoSendCountdown,
  sendDigestToWebhook,
} from './utils/dailyEmailDigest';

import { AttendanceKiosk } from './components/AttendanceKiosk';
import { AttendanceDashboard } from './components/AttendanceDashboard';
import { IdCardStickerGenerator } from './components/IdCardStickerGenerator';
import { AnalyticsDashboard } from './components/AnalyticsDashboard';
import { MonthlyReportView } from './components/MonthlyReportView';
import { FraudAuditLogs } from './components/FraudAuditLogs';
import { RolePermissionManager } from './components/RolePermissionManager';
import {
  GoogleSheetsInfinityFreeHub,
  type RestoredLocalSnapshot,
} from './components/GoogleSheetsInfinityFreeHub';
import { CompanyProfileModal } from './components/CompanyProfileModal';
import { WorkerFormModal } from './components/WorkerFormModal';
import { AdminLoginPortal } from './components/AdminLoginPortal';
import { DailyEmailDigestPanel } from './components/DailyEmailDigestPanel';

type TabKey =
  | 'kiosk'
  | 'dashboard'
  | 'id_cards'
  | 'analytics'
  | 'monthly_payroll'
  | 'daily_email'
  | 'audit_logs'
  | 'rbac'
  | 'cloud_sync';

const PRODUCTION_CLEANED_KEY = 'production_actual_data_cleaned_v2';
const ROLE_LABELS_ID: Record<AppUserRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  HR_MANAGER: 'HR Manager (Personalia)',
  SITE_OPERATOR: 'Operator Pos Kios',
};

export default function App() {
  // Theme state
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    return localStorage.getItem('theme') === 'dark' || false;
  });

  // Active Tab
  const [activeTab, setActiveTab] = useState<TabKey>('kiosk');

  // Company Profile state (editable name, logo, address, location)
  const [companyProfile, setCompanyProfile] = useState<CompanyProfile>(() => {
    const saved = localStorage.getItem('company_profile');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          ...COMPANY_PROFILE,
          ...parsed,
          logoUrl: parsed.logoUrl || COMPANY_PROFILE.logoUrl,
        };
      } catch {
        // Fallback
      }
    }
    return COMPANY_PROFILE;
  });
  const [isCompanyModalOpen, setIsCompanyModalOpen] = useState(false);
  const [companyModalFocus, setCompanyModalFocus] = useState<'profile' | 'geofence'>('profile');

  // Authenticated Google Account Admin state & dynamic RBAC admin registry
  const [adminUser, setAdminUser] = useState<AuthUser | null>(null);
  const [authErrorFromUrl, setAuthErrorFromUrl] = useState<string | null>(null);
  const [isAdminLoginModalOpen, setIsAdminLoginModalOpen] = useState(false);

  // 5-Minute Kiosk & Tablet Auto-Logout Inactivity Guard
  const [inactivityWarningMs, setInactivityWarningMs] = useState<number | null>(null);
  const [inactivityLockInfo, setInactivityLockInfo] = useState<AutoLogoutSummary | null>(null);
  const [kioskResetNonce, setKioskResetNonce] = useState<number>(0);
  const lastActivityAtRef = useRef<number>(Date.now());
  const adminUserRef = useRef<AuthUser | null>(adminUser);

  // Google Maps Platform demo key quota-exceeded banner state (persists at root)
  const [isMapsQuotaExceeded, setIsMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const handleQuotaExceeded = () => setIsMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  useEffect(() => {
    adminUserRef.current = adminUser;
  }, [adminUser]);

  const resetInactivityTimer = () => {
    lastActivityAtRef.current = Date.now();
    setInactivityWarningMs(null);
  };

  const handleUnlockKioskSession = () => {
    setInactivityLockInfo(null);
    lastActivityAtRef.current = Date.now();
    setInactivityWarningMs(null);
  };

  // Role permissions matrix (persisted in localStorage & Firestore)
  const [rolePermissions, setRolePermissions] = useState<Record<AppUserRole, RolePermission>>(() => {
    const saved = localStorage.getItem('role_permissions_v1');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          SUPER_ADMIN: {
            ...ROLE_PERMISSIONS.SUPER_ADMIN,
            ...(parsed.SUPER_ADMIN || {}),
            canManageRoles: true,
          },
          HR_MANAGER: { ...ROLE_PERMISSIONS.HR_MANAGER, ...(parsed.HR_MANAGER || {}) },
          SITE_OPERATOR: { ...ROLE_PERMISSIONS.SITE_OPERATOR, ...(parsed.SITE_OPERATOR || {}) },
        };
      } catch {
        // Fallback
      }
    }
    return ROLE_PERMISSIONS;
  });

  // Editable Google Admin accounts list (persisted in localStorage & Firestore)
  const [adminAccounts, setAdminAccounts] = useState<AdminAccount[]>(() => {
    const saved = localStorage.getItem('admin_accounts_v1');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          return ensureOwnerAdminAccount(parsed).accounts;
        }
      } catch {
        // Fallback
      }
    }
    return ensureOwnerAdminAccount([]).accounts;
  });

  // Daily Automatic Admin Email Digest state (config + delivery history)
  const [dailyDigestState, setDailyDigestState] = useState<DailyEmailDigestState>(() => {
    const saved = localStorage.getItem(DAILY_EMAIL_DIGEST_STORAGE_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return {
          config: {
            ...DEFAULT_DAILY_EMAIL_DIGEST_CONFIG,
            ...(parsed?.config || {}),
          },
          history: Array.isArray(parsed?.history) ? parsed.history : [],
        };
      } catch {
        // Fallback to defaults
      }
    }
    return {
      config: DEFAULT_DAILY_EMAIL_DIGEST_CONFIG,
      history: [],
    };
  });
  const [digestNowTick, setDigestNowTick] = useState<number>(() => Date.now());
  const [isSendingDailyDigest, setIsSendingDailyDigest] = useState<boolean>(false);
  const [dailyDigestFeedback, setDailyDigestFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);
  const [showDigestBannerConfirm, setShowDigestBannerConfirm] = useState<boolean>(false);
  const [hasGmailToken, setHasGmailToken] = useState<boolean>(false);
  const [autoSendCountdownSec, setAutoSendCountdownSec] = useState<number | null>(null);
  const autoSendCancelledForDateRef = useRef<string | null>(null);
  const autoSendInFlightForDateRef = useRef<string | null>(null);
  const webhookSnapshotSyncedKeyRef = useRef<string | null>(null);

  // Automatic 60-second clock tick for daily email schedule evaluation
  useEffect(() => {
    const timer = window.setInterval(() => {
      setDigestNowTick(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Restore Google OAuth 2.0 HTTP-only JWT cookie session on mount & capture OAuth callback errors
  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const urlError = params.get('auth_error');
    if (urlError) {
      setAuthErrorFromUrl(urlError);
      params.delete('auth_error');
      const nextSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
    }

    void fetchCurrentAdminSession().then((user) => {
      if (!cancelled) {
        setAdminUser(user);
      }
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Load persisted data from Neon Postgres (/api/admin/*) when Admin signs in
  useEffect(() => {
    if (!adminUser) return;
    let cancelled = false;

    const loadRemoteNeonData = async () => {
      const [remoteWorkers, remoteAttendances, remoteAdmins, remoteSettings] = await Promise.all([
        fetchWorkersFromApi(),
        fetchAttendancesFromApi(),
        fetchAdminAccountsFromApi(),
        fetchAllAppSettingsFromApi(),
      ]);

      if (cancelled) return;

      if (remoteWorkers.length > 0) {
        setWorkers((prev) => {
          let next = prev;
          remoteWorkers.forEach((w) => {
            next = upsertWorker(next, w);
          });
          return next;
        });
      }

      if (remoteAttendances.length > 0) {
        setAttendanceRecords((prev) => upsertAttendanceRecords(prev, remoteAttendances));
      }

      const signedInIsOwner = isOwnerSuperAdminEmail(adminUser.email);
      if (remoteAdmins.length > 0) {
        const ensured = ensureOwnerAdminAccount(
          remoteAdmins,
          signedInIsOwner ? adminUser.email : undefined,
          signedInIsOwner ? adminUser.displayName : undefined
        );
        setAdminAccounts(ensured.accounts);
      } else if (adminUser.email) {
        setAdminAccounts((prev) => {
          const normalized = normalizeAdminEmail(adminUser.email);
          const alreadyListed = prev.some((a) => normalizeAdminEmail(a.email) === normalized);
          if (alreadyListed) {
            return ensureOwnerAdminAccount(prev).accounts;
          }
          const sessionAdmin: AdminAccount = {
            id: adminUser.id || `adm-${Date.now()}`,
            email: normalized,
            name: adminUser.displayName || normalized,
            role: adminUser.role,
            active: true,
            addedAt: new Date().toISOString(),
            addedBy: 'Google OAuth 2.0',
          };
          return ensureOwnerAdminAccount([...prev, sessionAdmin]).accounts;
        });
      }

      if (remoteSettings?.company_profile && remoteSettings.company_profile.name) {
        setCompanyProfile((prev) => ({
          ...prev,
          ...remoteSettings.company_profile,
          logoUrl:
            remoteSettings.company_profile?.logoUrl || prev.logoUrl || COMPANY_PROFILE.logoUrl,
          geofence: {
            ...prev.geofence,
            ...(remoteSettings.company_profile?.geofence || {}),
          },
        }));
      }

      if (remoteSettings?.role_permissions) {
        setRolePermissions((prev) => ({
          SUPER_ADMIN: {
            ...prev.SUPER_ADMIN,
            ...(remoteSettings.role_permissions?.SUPER_ADMIN || {}),
            canManageRoles: true,
          },
          HR_MANAGER: {
            ...prev.HR_MANAGER,
            ...(remoteSettings.role_permissions?.HR_MANAGER || {}),
          },
          SITE_OPERATOR: {
            ...prev.SITE_OPERATOR,
            ...(remoteSettings.role_permissions?.SITE_OPERATOR || {}),
          },
        }));
      }

      if (remoteSettings?.daily_email_digest) {
        setDailyDigestState({
          config: {
            ...DEFAULT_DAILY_EMAIL_DIGEST_CONFIG,
            ...(remoteSettings.daily_email_digest.config || {}),
          },
          history: Array.isArray(remoteSettings.daily_email_digest.history)
            ? remoteSettings.daily_email_digest.history
            : [],
        });
      }
    };

    void loadRemoteNeonData();

    return () => {
      cancelled = true;
    };
  }, [adminUser?.uid]);

  const adminAccess = resolveAdminAccess(adminUser?.email, adminAccounts, rolePermissions);
  const isAuthorizedAdmin = Boolean(adminUser && (adminAccess.isAuthorized || adminUser.isSuperAdmin));
  const activePermissionCount = Object.values(adminAccess.permissions).filter(Boolean).length;

  const currentAdminIdentity =
    isAuthorizedAdmin && adminUser
      ? {
          name:
            adminAccess.matchedAccount?.name ||
            adminUser.displayName ||
            adminUser.email ||
            'Admin Google',
          roleTitle: `${ROLE_LABELS_ID[adminAccess.role]} (${adminUser.email || ''})`,
        }
      : {
          name: adminUser ? 'Akses Admin Terkunci' : 'Admin Belum Login',
          roleTitle: adminUser ? 'Tidak Terdaftar / Nonaktif' : 'Guest',
        };

  const TAB_LABELS: Record<TabKey, string> = {
    kiosk: 'Kios Scan QR & Biometrik',
    dashboard: 'Dashboard Real-time',
    rbac: 'Kelola Data Pekerja & Admin',
    id_cards: 'Cetak ID Card & Stiker',
    analytics: 'Analitik & Produktivitas',
    monthly_payroll: 'Laporan Harian, Mingguan & Bulanan',
    daily_email: 'Notifikasi Email Harian',
    audit_logs: 'Log Audit & Kecurangan',
    cloud_sync: 'Database & Backup Data',
  };

  // One-time cleanup of any legacy seeded demo workers/attendance so production starts with actual data only
  const [initialProductionData] = useState<{ workers: Worker[]; records: AttendanceRecord[] }>(() => {
    let rawWorkers: Worker[] = [];
    let rawRecords: AttendanceRecord[] = [];

    try {
      const savedWorkers = localStorage.getItem('workers_data');
      if (savedWorkers) {
        const parsed = JSON.parse(savedWorkers);
        if (Array.isArray(parsed)) rawWorkers = parsed;
      }
    } catch {
      rawWorkers = [];
    }

    try {
      const savedRecords = localStorage.getItem('attendance_records_v1');
      if (savedRecords) {
        const parsed = JSON.parse(savedRecords);
        if (Array.isArray(parsed)) rawRecords = parsed;
      }
    } catch {
      rawRecords = [];
    }

    if (localStorage.getItem(PRODUCTION_CLEANED_KEY) !== 'true') {
      const cleaned = purgeSeededDemoData(rawWorkers, rawRecords);
      localStorage.setItem(PRODUCTION_CLEANED_KEY, 'true');
      localStorage.setItem('workers_data', JSON.stringify(cleaned.workers));
      localStorage.setItem('attendance_records_v1', JSON.stringify(cleaned.records));
      return { workers: cleaned.workers, records: cleaned.records };
    }

    return { workers: rawWorkers, records: rawRecords };
  });

  // Master Data state — actual registered workers only (no demo seed)
  const [workers, setWorkers] = useState<Worker[]>(() => initialProductionData.workers);

  // Master Pekerjaan (Job Roles) state
  const [roles, setRoles] = useState<string[]>(() => {
    const defaultRoles = [
      'Mandor Sipil',
      'Staff Proyek',
      'Project Manager',
      'Manajer Keuangan',
      'QA (Quality Assurance)',
      'QC (Quality Control)',
      'Admin Proyek',
      'Supervisor Lapangan',
      'Tukang Besi & Pembesian',
      'Welder 6G Fabrikasi',
      'Operator Tower Crane',
      'Teknisi Elektrikal',
      'Petugas K3 & Safety Inspector',
      'Surveyor Lapangan',
      'Operator Excavator',
      'Drafter BIM / AutoCAD',
    ];
    const saved = localStorage.getItem('job_roles');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const rolesMergedKey = 'roles_white_helmet_merged_v1';
          if (!localStorage.getItem(rolesMergedKey)) {
            localStorage.setItem(rolesMergedKey, 'true');
            let merged = [...parsed];
            [
              'Staff Proyek',
              'Project Manager',
              'Manajer Keuangan',
              'QA (Quality Assurance)',
              'QC (Quality Control)',
              'Admin Proyek',
              'Supervisor Lapangan',
            ].forEach((r) => {
              merged = addUniqueJobRole(merged, r);
            });
            return merged;
          }
          return parsed;
        }
      } catch {
        // Fallback
      }
    }
    return defaultRoles;
  });

  // Master Divisi (Departments) state
  const [departments, setDepartments] = useState<string[]>(() => {
    const saved = localStorage.getItem('departments_data');
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        // Fallback
      }
    }
    return [
      'Konstruksi Sipil',
      'Struktur & Baja',
      'Alat Berat & Mekanikal',
      'HSE / Keselamatan Kerja',
      'Logistik & Gudang',
      'Divisi MEP & Kelistrikan',
      'Quality Control & Laboratorium',
    ];
  });

  // Master Kelompok Ketua / Pimpinan (Mandor, Kepala Tukang, Supervisor / Staff)
  const [supervisorGroups, setSupervisorGroups] = useState<string[]>(() => {
    const saved = localStorage.getItem('leader_groups_v1');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      } catch {
        // Fallback
      }
    }
    return [...DEFAULT_SUPERVISOR_GROUPS];
  });

  // Master Nama Ketua / Pimpinan Langsung (untuk dropdown pilihan nama ketua)
  const [leaderNames, setLeaderNames] = useState<string[]>(() => {
    const saved = localStorage.getItem('leader_names_v1');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // Fallback
      }
    }
    return [];
  });

  // Attendance records — actual recorded entries only (never pre-seeded)
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>(
    () => initialProductionData.records
  );
  const [anomalies, setAnomalies] = useState<AnomalyLog[]>(INITIAL_ANOMALIES);

  // Real network connectivity and offline queue state
  const [isDeviceOnline, setIsDeviceOnline] = useState(navigator.onLine);
  const [offlineQueue, setOfflineQueue] = useState<AttendanceRecord[]>([]);
  const [syncToastMessage, setSyncToastMessage] = useState<string | null>(null);

  // WhatsApp Alert Modal state
  const [whatsAppModalData, setWhatsAppModalData] = useState<{
    worker: Worker;
    lateMinutes: number;
    timeStr: string;
    messageText: string;
    isNotCheckedIn?: boolean;
    deadlineTime?: string;
    waPhone?: string;
  } | null>(null);

  // Horizontal scroll ref and handler for responsive navigation bar
  const navContainerRef = useRef<HTMLElement>(null);
  const scrollNav = (direction: 'left' | 'right') => {
    if (navContainerRef.current) {
      const scrollAmount = direction === 'left' ? -260 : 260;
      navContainerRef.current.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }
  };

  // Apply dark mode class to html document
  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }, [darkMode]);

  // Persist workers, roles, departments, company profile, admins, and permissions
  useEffect(() => {
    localStorage.setItem('workers_data', JSON.stringify(workers));
  }, [workers]);

  useEffect(() => {
    localStorage.setItem('job_roles', JSON.stringify(roles));
  }, [roles]);

  useEffect(() => {
    localStorage.setItem('departments_data', JSON.stringify(departments));
  }, [departments]);

  useEffect(() => {
    localStorage.setItem('leader_groups_v1', JSON.stringify(supervisorGroups));
  }, [supervisorGroups]);

  useEffect(() => {
    localStorage.setItem('leader_names_v1', JSON.stringify(leaderNames));
  }, [leaderNames]);

  useEffect(() => {
    localStorage.setItem('company_profile', JSON.stringify(companyProfile));
  }, [companyProfile]);

  useEffect(() => {
    localStorage.setItem('admin_accounts_v1', JSON.stringify(adminAccounts));
  }, [adminAccounts]);

  useEffect(() => {
    localStorage.setItem('role_permissions_v1', JSON.stringify(rolePermissions));
  }, [rolePermissions]);

  useEffect(() => {
    localStorage.setItem('attendance_records_v1', JSON.stringify(attendanceRecords));
  }, [attendanceRecords]);

  useEffect(() => {
    localStorage.setItem(DAILY_EMAIL_DIGEST_STORAGE_KEY, JSON.stringify(dailyDigestState));
  }, [dailyDigestState]);

  // Network online/offline event listeners
  useEffect(() => {
    const handleOnline = () => {
      setIsDeviceOnline(true);
      triggerAutoSync();
    };
    const handleOffline = () => {
      setIsDeviceOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [offlineQueue]);

  const effectiveOffline = !isDeviceOnline;

  // Auto-sync offline queue when reconnecting
  const triggerAutoSync = () => {
    if (offlineQueue.length > 0) {
      setSyncToastMessage(
        `Koneksi terhubung kembali. Sinkronisasi ${offlineQueue.length} data presensi offline ke database...`
      );

      setTimeout(() => {
        setAttendanceRecords((prev) =>
          prev.map((r) => {
            const inQueue = offlineQueue.find((q) => q.id === r.id);
            if (inQueue) {
              return { ...r, isOfflineSync: true, syncedAt: new Date().toISOString() };
            }
            return r;
          })
        );

        setOfflineQueue([]);
        setSyncToastMessage(`Sinkronisasi selesai! Semua data tersimpan ke server.`);
        setTimeout(() => setSyncToastMessage(null), 4000);
      }, 1500);
    }
  };

  // Save company profile & scan geofence settings (persists locally + syncs to Neon Postgres)
  const handleSaveCompanyProfile = (updated: CompanyProfile) => {
    setCompanyProfile(updated);
    if (adminUser) {
      void saveAppSettingToApi('company_profile', updated);
    }
    setSyncToastMessage(
      `Profil & lokasi scan (${updated.geofence.locationName}, radius ${updated.geofence.radiusMeters} m) berhasil disimpan!`
    );
    setTimeout(() => setSyncToastMessage(null), 4000);
  };

  // 5-Minute Inactivity Auto-Logout Monitor (protects unattended POS tablet while signed in)
  useEffect(() => {
    if (!isAuthorizedAdmin || inactivityLockInfo) {
      setInactivityWarningMs(null);
      return;
    }

    lastActivityAtRef.current = Date.now();

    const handleUserActivity = (event: Event) => {
      const now = Date.now();
      const isHighFreq =
        event.type === 'mousemove' || event.type === 'scroll' || event.type === 'wheel';
      if (isHighFreq && shouldThrottleActivity(lastActivityAtRef.current, now)) {
        return;
      }
      lastActivityAtRef.current = now;
      setInactivityWarningMs((prev) => (prev !== null ? null : prev));
    };

    USER_ACTIVITY_EVENTS.forEach((evt) => {
      window.addEventListener(evt, handleUserActivity, { passive: true });
    });

    const intervalId = window.setInterval(() => {
      const status = evaluateInactivityState(
        lastActivityAtRef.current,
        Date.now(),
        KIOSK_IDLE_TIMEOUT_MS,
        KIOSK_IDLE_WARNING_MS
      );

      if (status.phase === 'expired') {
        const currentAdmin = adminUserRef.current;
        const wasAdminSignedIn = Boolean(currentAdmin);
        const signedInEmail = currentAdmin?.email || null;

        setInactivityWarningMs(null);
        setInactivityLockInfo(buildAutoLogoutSummary(wasAdminSignedIn, signedInEmail));
        setKioskResetNonce((n) => n + 1);
        setIsWorkerModalOpen(false);
        setIsAdminLoginModalOpen(false);
        setIsCompanyModalOpen(false);
        setWorkerToDelete(null);
        setWhatsAppModalData(null);
        setShowDigestBannerConfirm(false);
        setActiveTab('kiosk');

        void exitFullscreen();

        if (wasAdminSignedIn) {
          setAdminUser(null);
          void logoutAdminSession().catch(() => {});
        }
      } else if (status.phase === 'warning') {
        setInactivityWarningMs(status.remainingMs);
      } else {
        setInactivityWarningMs((prev) => (prev !== null ? null : prev));
      }
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
      USER_ACTIVITY_EVENTS.forEach((evt) => {
        window.removeEventListener(evt, handleUserActivity);
      });
    };
  }, [isAuthorizedAdmin, inactivityLockInfo]);

  // Worker modal and delete state
  const [isWorkerModalOpen, setIsWorkerModalOpen] = useState(false);
  const [workerToEdit, setWorkerToEdit] = useState<Worker | null>(null);
  const [workerToDelete, setWorkerToDelete] = useState<Worker | null>(null);

  const handleOpenAddWorker = () => {
    setWorkerToEdit(null);
    setIsWorkerModalOpen(true);
  };

  const handleOpenEditWorker = (w: Worker) => {
    setWorkerToEdit(w);
    setIsWorkerModalOpen(true);
  };

  const handleRequestDeleteWorker = (w: Worker) => {
    setWorkerToDelete(w);
  };

  const handleConfirmDeleteWorker = () => {
    if (!workerToDelete) return;
    const deletedId = workerToDelete.id;
    const deletedName = workerToDelete.name;
    const deletedCode = workerToDelete.code;
    setWorkers((prev) => prev.filter((w) => w.id !== deletedId));
    if (adminUser) {
      void deleteWorkerFromApi(deletedId);
    }
    setWorkerToDelete(null);
    setSyncToastMessage(`Pekerja ${deletedName} (${deletedCode}) berhasil dihapus dari sistem.`);
    setTimeout(() => setSyncToastMessage(null), 3000);
  };

  // Add / Edit Worker (upsertWorker)
  const handleSaveWorker = (worker: Worker) => {
    const resolvedLeader = resolveWorkerSupervisorGroup(worker);
    const enrichedWorker: Worker = {
      ...worker,
      supervisorGroup: worker.supervisorGroup?.trim() || resolvedLeader,
    };
    setWorkers((prev) => upsertWorker(prev, enrichedWorker));
    setRoles((prev) => addUniqueJobRole(prev, enrichedWorker.role));
    setDepartments((prev) => addUniqueJobRole(prev, enrichedWorker.department));
    if (enrichedWorker.supervisorGroup) {
      setSupervisorGroups((prev) => addUniqueJobRole(prev, enrichedWorker.supervisorGroup!));
    }
    if (enrichedWorker.leaderName) {
      setLeaderNames((prev) => addUniqueJobRole(prev, enrichedWorker.leaderName!));
    }
    if (adminUser) {
      void syncWorkersToApi([enrichedWorker]);
    }

    setSyncToastMessage(`Data pekerja ${enrichedWorker.name} (${enrichedWorker.code}) berhasil disimpan!`);
    setTimeout(() => setSyncToastMessage(null), 3000);
  };

  // Bulk Import Workers from Excel / CSV
  const handleImportWorkers = (importedWorkers: Worker[]) => {
    if (importedWorkers.length === 0) return;
    setWorkers((prev) => {
      let next = prev;
      importedWorkers.forEach((w) => {
        next = upsertWorker(next, w);
      });
      return next;
    });
    setRoles((prev) => {
      let next = prev;
      importedWorkers.forEach((w) => {
        next = addUniqueJobRole(next, w.role);
      });
      return next;
    });
    setDepartments((prev) => {
      let next = prev;
      importedWorkers.forEach((w) => {
        next = addUniqueJobRole(next, w.department);
      });
      return next;
    });
    setSupervisorGroups((prev) => {
      let next = prev;
      importedWorkers.forEach((w) => {
        next = addUniqueJobRole(next, resolveWorkerSupervisorGroup(w));
      });
      return next;
    });
    setLeaderNames((prev) => {
      let next = prev;
      importedWorkers.forEach((w) => {
        if (w.leaderName) next = addUniqueJobRole(next, w.leaderName);
      });
      return next;
    });
    if (adminUser) {
      void syncWorkersToApi(importedWorkers);
    }
    setSyncToastMessage(`${importedWorkers.length} data pekerja berhasil diimpor otomatis!`);
    setTimeout(() => setSyncToastMessage(null), 3500);
  };

  // Delete Worker
  const handleDeleteWorker = (workerId: string) => {
    const target = workers.find((w) => w.id === workerId);
    setWorkers((prev) => prev.filter((w) => w.id !== workerId));
    if (adminUser) {
      void deleteWorkerFromApi(workerId);
    }
    if (target) {
      setSyncToastMessage(`Pekerja ${target.name} (${target.code}) berhasil dihapus dari sistem.`);
      setTimeout(() => setSyncToastMessage(null), 3000);
    }
  };

  // Clear All Workers
  const handleClearAllWorkers = () => {
    const previousIds = workers.map((w) => w.id);
    setWorkers([]);
    if (adminUser) {
      previousIds.forEach((id) => {
        void deleteWorkerFromApi(id);
      });
    }
    setSyncToastMessage('Semua data pekerja berhasil dikosongkan.');
    setTimeout(() => setSyncToastMessage(null), 3500);
  };

  // Pull Workers from Neon Postgres
  const handleSyncWorkersFromCloud = async () => {
    const remote = await fetchWorkersFromApi();
    if (remote.length === 0) {
      setSyncToastMessage('Belum ada data pekerja tersimpan di Neon Postgres.');
      setTimeout(() => setSyncToastMessage(null), 3000);
      return;
    }
    setWorkers((prev) => {
      let next = prev;
      remote.forEach((w) => {
        next = upsertWorker(next, w);
      });
      return next;
    });
    setSyncToastMessage(`Berhasil menarik ${remote.length} data pekerja dari Neon Postgres!`);
    setTimeout(() => setSyncToastMessage(null), 3500);
  };

  // Manage Admin Accounts, Neon Postgres Sync & Real Automated Background Email Invitations
  const handleSendAdminInvite = async (
    account: AdminAccount,
    _preFetchedToken?: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const appUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';
    const invite = buildAdminInviteEmail({
      adminAccount: account,
      companyName: companyProfile.name,
      appUrl,
      roleLabel: ROLE_LABELS_ID[account.role],
      invitedByName: currentAdminIdentity.name,
      invitedByEmail: adminUser?.email || undefined,
    });

    try {
      const sendRes = await sendAutomatedEmailViaApi({
        to: invite.toEmail,
        subject: invite.subject,
        text: invite.plainText,
        html: invite.htmlBody,
        fromName: companyProfile.name,
        replyTo: adminUser?.email || undefined,
      });

      if (!sendRes.ok) {
        return {
          ok: false,
          error:
            sendRes.error ||
            'Gagal mengirim email undangan otomatis. Periksa konfigurasi GMAIL_USER & GMAIL_APP_PASSWORD di Vercel.',
        };
      }

      const stampedAccount: AdminAccount = {
        ...account,
        inviteSentAt: new Date().toISOString(),
      };
      setAdminAccounts((prev) =>
        prev.map((item) => (item.id === stampedAccount.id ? stampedAccount : item))
      );
      if (adminUser) {
        void syncAdminAccountsToApi([stampedAccount]);
      }
      setSyncToastMessage(`Email undangan admin otomatis terkirim ke ${invite.toEmail}!`);
      setTimeout(() => setSyncToastMessage(null), 4500);
      return { ok: true };
    } catch (err: unknown) {
      const errMsg =
        err instanceof Error ? err.message : 'Gagal mengirim email undangan admin otomatis.';
      return { ok: false, error: errMsg };
    }
  };

  const handleSaveAdminAccount = async (
    account: AdminAccount,
    options?: { sendInviteEmail?: boolean }
  ): Promise<{
    cloudSynced: boolean;
    cloudError?: string;
    inviteSent: boolean;
    inviteError?: string;
  }> => {
    const normalizedEmail = normalizeAdminEmail(account.email);
    const existing = adminAccounts.find(
      (a) => a.id === account.id || normalizeAdminEmail(a.email) === normalizedEmail
    );
    const cleanedAccount: AdminAccount = {
      ...account,
      id: existing?.id || account.id,
      email: normalizedEmail,
      addedBy: account.addedBy || adminUser?.email || 'Admin',
      inviteSentAt: account.inviteSentAt || existing?.inviteSentAt,
    };

    if (!cleanedAccount.customPermissions) {
      delete cleanedAccount.customPermissions;
    }
    if (!cleanedAccount.inviteSentAt) {
      delete cleanedAccount.inviteSentAt;
    }

    setAdminAccounts((prev) => {
      const idx = prev.findIndex(
        (a) => a.id === cleanedAccount.id || normalizeAdminEmail(a.email) === normalizedEmail
      );
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = cleanedAccount;
        return copy;
      }
      return [...prev, cleanedAccount];
    });

    const syncRes = adminUser
      ? await syncAdminAccountsToApi([cleanedAccount])
      : { ok: false, error: undefined };

    let inviteSent = false;
    let inviteError: string | undefined;

    if (options?.sendInviteEmail) {
      const inviteRes = await handleSendAdminInvite(cleanedAccount);
      inviteSent = inviteRes.ok;
      inviteError = inviteRes.error;
    }

    const cloudSynced = syncRes.ok;
    const cloudError = syncRes.error;

    if (!options?.sendInviteEmail) {
      setSyncToastMessage(
        cloudSynced
          ? `Admin ${cleanedAccount.name} (${normalizedEmail}) tersimpan & tersinkron ke Neon Postgres.`
          : `Admin ${cleanedAccount.name} (${normalizedEmail}) disimpan lokal.${cloudError ? ` Info database: ${cloudError}` : ''}`
      );
      setTimeout(() => setSyncToastMessage(null), 4000);
    }

    return { cloudSynced, cloudError, inviteSent, inviteError };
  };

  const handleDeleteAdminAccount = async (adminId: string) => {
    const target = adminAccounts.find((a) => a.id === adminId);
    setAdminAccounts((prev) => prev.filter((a) => a.id !== adminId));
    if (adminUser) {
      const delRes = await deleteAdminAccountFromApi(adminId);
      if (!delRes.ok) {
        setSyncToastMessage(
          `Gagal menghapus admin dari Neon Postgres: ${delRes.error || 'Database error'}`
        );
        setTimeout(() => setSyncToastMessage(null), 4000);
        return;
      }
    }
    if (target) {
      setSyncToastMessage(`Akses admin ${target.email} telah dihapus.`);
      setTimeout(() => setSyncToastMessage(null), 3000);
    }
  };

  const handleSyncAdminsFromCloud = async () => {
    const remoteAdmins = await fetchAdminAccountsFromApi();
    if (remoteAdmins.length > 0) {
      setAdminAccounts(ensureOwnerAdminAccount(remoteAdmins).accounts);
      setSyncToastMessage(`Sinkronisasi ${remoteAdmins.length} akun admin dari Neon Postgres selesai.`);
    } else {
      setSyncToastMessage('Belum ada data admin tambahan di Neon Postgres.');
    }
    setTimeout(() => setSyncToastMessage(null), 3500);
  };

  const handleUpdatePermissions = (newPerms: Record<AppUserRole, RolePermission>) => {
    setRolePermissions(newPerms);
    if (adminUser) {
      void saveAppSettingToApi('role_permissions', newPerms);
    }
    setSyncToastMessage('Matriks izin peran berhasil diperbarui.');
    setTimeout(() => setSyncToastMessage(null), 2500);
  };

  // Add & Delete Roles
  const handleAddNewRole = (newRole: string) => {
    setRoles((prev) => addUniqueJobRole(prev, newRole));
  };

  const handleDeleteRole = (roleToDelete: string) => {
    setRoles((prev) => prev.filter((r) => r !== roleToDelete));
  };

  // Add, Rename & Delete Departments
  const handleAddNewDept = (newDept: string) => {
    setDepartments((prev) => addUniqueJobRole(prev, newDept));
  };

  const handleRenameDept = (oldDept: string, newDept: string) => {
    const cleaned = newDept.trim();
    if (!cleaned || cleaned === oldDept) return;
    setDepartments((prev) => {
      const exists = prev.some((d) => d.toLowerCase() === cleaned.toLowerCase() && d !== oldDept);
      const replaced = prev.map((d) => (d === oldDept ? cleaned : d));
      return exists ? replaced.filter((d, i) => replaced.findIndex((x) => x.toLowerCase() === d.toLowerCase()) === i) : replaced;
    });
    const modifiedWorkers: Worker[] = [];
    setWorkers((prev) =>
      prev.map((w) => {
        if (w.department === oldDept) {
          const updated = { ...w, department: cleaned };
          modifiedWorkers.push(updated);
          return updated;
        }
        return w;
      })
    );
    setAttendanceRecords((prev) =>
      prev.map((r) => (r.department === oldDept ? { ...r, department: cleaned } : r))
    );
    if (adminUser && modifiedWorkers.length > 0) {
      void syncWorkersToApi(modifiedWorkers);
    }
    setSyncToastMessage(`Divisi "${oldDept}" berhasil diubah menjadi "${cleaned}".`);
    setTimeout(() => setSyncToastMessage(null), 3000);
  };

  const handleDeleteDept = (deptToDelete: string) => {
    setDepartments((prev) => prev.filter((d) => d !== deptToDelete));
  };

  // Add, Rename & Delete Supervisor / Leader Groups
  const handleAddNewSupervisorGroup = (newGroup: string) => {
    setSupervisorGroups((prev) => addUniqueJobRole(prev, newGroup));
  };

  const handleRenameSupervisorGroup = (oldGroup: string, newGroup: string) => {
    const cleaned = newGroup.trim();
    if (!cleaned || cleaned === oldGroup) return;
    setSupervisorGroups((prev) => {
      const exists = prev.some((g) => g.toLowerCase() === cleaned.toLowerCase() && g !== oldGroup);
      const replaced = prev.map((g) => (g === oldGroup ? cleaned : g));
      return exists ? replaced.filter((g, i) => replaced.findIndex((x) => x.toLowerCase() === g.toLowerCase()) === i) : replaced;
    });
    const modifiedWorkers: Worker[] = [];
    setWorkers((prev) =>
      prev.map((w) => {
        if (resolveWorkerSupervisorGroup(w) === oldGroup || w.supervisorGroup === oldGroup) {
          const updated = { ...w, supervisorGroup: cleaned };
          modifiedWorkers.push(updated);
          return updated;
        }
        return w;
      })
    );
    if (adminUser && modifiedWorkers.length > 0) {
      void syncWorkersToApi(modifiedWorkers);
    }
    setSyncToastMessage(`Kelompok ketua "${oldGroup}" berhasil diubah menjadi "${cleaned}".`);
    setTimeout(() => setSyncToastMessage(null), 3000);
  };

  const handleDeleteSupervisorGroup = (groupToDelete: string) => {
    setSupervisorGroups((prev) => prev.filter((g) => g !== groupToDelete));
  };

  // Add custom Leader Name
  const handleAddNewLeaderName = (newName: string) => {
    setLeaderNames((prev) => addUniqueJobRole(prev, newName));
  };

  const activeOperatorName = isAuthorizedAdmin
    ? currentAdminIdentity.name
    : adminUser?.displayName || adminUser?.email || 'Petugas Pos Kios';

  // Record presence from Kiosk or Single Manual Entry
  const handleRecordAttendance = (newRecord: AttendanceRecord, anomaly?: AnomalyLog | null) => {
    resetInactivityTimer();
    const { faceSnapshot: _omittedPhoto, ...textOnlyRecord } = newRecord;
    const stampedRecord: AttendanceRecord = {
      ...textOnlyRecord,
      recordedBy: newRecord.recordedBy?.trim() || activeOperatorName,
    };
    setAttendanceRecords((prev) => upsertAttendanceRecords(prev, [stampedRecord]));

    if (effectiveOffline) {
      setOfflineQueue((prev) => [...prev, stampedRecord]);
    } else {
      if (
        stampedRecord.verificationMethod === 'QR+Biometrik' ||
        stampedRecord.verificationMethod === 'QR+Manual'
      ) {
        const matchedWorker = workers.find((w) => w.id === stampedRecord.workerId);
        void submitPublicAttendanceScan({
          qr_code_token: matchedWorker?.code || stampedRecord.workerCode,
          lokasi_lat: stampedRecord.latitude ?? null,
          lokasi_lng: stampedRecord.longitude ?? null,
          recorded_by: stampedRecord.recordedBy,
          verification_method: stampedRecord.verificationMethod,
          biometric_score: stampedRecord.biometricMatchScore,
        });
      }
      if (adminUser) {
        void syncAttendancesToApi([stampedRecord]);
      }
    }

    if (anomaly) {
      setAnomalies((prev) => [anomaly, ...prev]);
      if (adminUser) {
        void saveFraudLogToApi(anomaly);
      }
    }
  };

  // Batch record absence / permission / sick / multi-day leave entries
  const handleBatchRecordAttendance = (records: AttendanceRecord[], toastMessage?: string) => {
    if (!records || records.length === 0) return;
    const stampedRecords = records.map((r) => ({
      ...r,
      recordedBy: r.recordedBy?.trim() || activeOperatorName,
    }));
    setAttendanceRecords((prev) => upsertAttendanceRecords(prev, stampedRecords));

    if (effectiveOffline) {
      setOfflineQueue((prev) => [...prev, ...stampedRecords]);
    } else if (adminUser) {
      void syncAttendancesToApi(stampedRecords);
    }

    if (toastMessage) {
      setSyncToastMessage(toastMessage);
      setTimeout(() => setSyncToastMessage(null), 4000);
    }
  };

  // Delete one or more attendance/leave records (e.g., cancelling scheduled leave)
  const handleDeleteAttendanceRecords = (recordIds: string[], toastMessage?: string) => {
    if (!recordIds || recordIds.length === 0) return;
    const idSet = new Set(recordIds);
    setAttendanceRecords((prev) => prev.filter((r) => !idSet.has(r.id)));
    if (adminUser) {
      void deleteAttendancesFromApi(recordIds);
    }
    if (toastMessage) {
      setSyncToastMessage(toastMessage);
      setTimeout(() => setSyncToastMessage(null), 3500);
    }
  };

  // Manual Check-Out worker
  const handleCheckOutWorker = (recordId: string) => {
    const timeStr = new Date().toTimeString().substring(0, 8);
    let updatedRecord: AttendanceRecord | null = null;
    setAttendanceRecords((prev) =>
      prev.map((r) => {
        if (r.id === recordId) {
          updatedRecord = {
            ...r,
            checkOutTime: timeStr,
            recordedBy: r.recordedBy || activeOperatorName,
            notes: `${r.notes || ''} (Check-Out manual oleh ${activeOperatorName})`,
          };
          return updatedRecord;
        }
        return r;
      })
    );
    if (adminUser && updatedRecord) {
      void syncAttendancesToApi([updatedRecord]);
    }
  };

  // WhatsApp Notification Trigger (supports CHECKED_IN_LATE, NOT_CHECKED_IN, and MISSING_CHECKOUT > 12h)
  const handleSendWhatsAppNotification = (
    worker: Worker,
    lateMinutes: number,
    timeStr: string,
    options?: {
      isNotCheckedIn?: boolean;
      deadlineTime?: string;
      isMissingCheckOut?: boolean;
      checkInDate?: string;
    }
  ) => {
    const formattedDuration = formatDurationHoursMinutes(lateMinutes);
    const shiftStart = worker.shiftStartTime || '08:00';
    const message = options?.isMissingCheckOut
      ? `Halo ${worker.name} (${worker.code}), catatan presensi Anda sejak ${
          options.checkInDate ? `${options.checkInDate} ` : ''
        }pukul ${timeStr.substring(0, 5)} WIB terpantau sudah berjalan ${formattedDuration} (> 12 jam) tanpa Check-Out di ${companyProfile.geofence.locationName}. Mohon segera lakukan scan Check-Out atau konfirmasi jam pulang Anda kepada Admin/HRD. - HRD ${companyProfile.name}`
      : options?.isNotCheckedIn
      ? `Halo ${worker.name} (${worker.code}), Anda terpantau BELUM melakukan scan absen masuk hingga pukul ${timeStr} WIB (melewati ${formattedDuration} dari jadwal ${shiftStart} WIB${
          options.deadlineTime ? `, batas telat ${options.deadlineTime} WIB` : ''
        } di ${companyProfile.geofence.locationName}). Mohon segera konfirmasi posisi Anda kepada Ketua Divisi/HRD. - HRD ${companyProfile.name}`
      : `Halo ${worker.name} (${worker.code}), kami menginformasikan bahwa Anda tercatat tiba pukul ${timeStr} WIB (Terlambat ${formattedDuration} dari jadwal ${shiftStart} WIB di ${companyProfile.geofence.locationName}). Harap segera melapor ke Ketua Divisi/HRD untuk klarifikasi. - HRD ${companyProfile.name}`;

    const rawPhone = worker.personalPhone?.trim() || worker.emergencyContact || '';
    const digitsOnly = rawPhone.replace(/[^0-9]/g, '');
    let waPhone: string | undefined;
    if (digitsOnly.length >= 8) {
      waPhone = digitsOnly.startsWith('0')
        ? `62${digitsOnly.slice(1)}`
        : digitsOnly.startsWith('62')
        ? digitsOnly
        : digitsOnly;
    }

    setWhatsAppModalData({
      worker,
      lateMinutes,
      timeStr,
      messageText: message,
      isNotCheckedIn: options?.isNotCheckedIn,
      deadlineTime: options?.deadlineTime,
      waPhone,
    });
  };

  // Resolve Anomaly
  const handleResolveAnomaly = (anomalyId: string, resolvedBy: string, note: string) => {
    let resolvedEntry: AnomalyLog | null = null;
    setAnomalies((prev) =>
      prev.map((a) => {
        if (a.id === anomalyId) {
          resolvedEntry = {
            ...a,
            resolved: true,
            resolvedBy,
            resolvedAt: new Date().toISOString(),
            description: `${a.description} [Klarifikasi: ${note}]`,
          };
          return resolvedEntry;
        }
        return a;
      })
    );
    if (adminUser && resolvedEntry) {
      void saveFraudLogToApi(resolvedEntry);
    }
  };

  // Filter today records (Asia/Makassar WITA YYYY-MM-DD)
  const localNow = new Date(digestNowTick);
  const todayDateStr = getWitaDateStr(localNow);
  const todayRecords = attendanceRecords.filter((r) => r.date === todayDateStr);
  const unresolvedAnomaliesCount = anomalies.filter((a) => !a.resolved).length;

  // Previous-day (H-1) attendance digest & automatic daily schedule evaluation
  const yesterdayDateStr = getYesterdayDateStr(localNow);
  const yesterdayDigestReport = buildPreviousDayAttendanceDigest(
    workers,
    attendanceRecords,
    yesterdayDateStr
  );
  const dailyDigestScheduleEval = evaluateDailyDigestSchedule({
    config: dailyDigestState.config,
    now: localNow,
    report: yesterdayDigestReport,
  });
  const dailyDigestRecipients = resolveDigestRecipients(
    dailyDigestState.config,
    adminAccounts,
    adminUser?.email || undefined
  );
  const autoSendEligibility = evaluateAutoSendEligibility({
    config: dailyDigestState.config,
    scheduleEval: dailyDigestScheduleEval,
    recipients: dailyDigestRecipients,
    hasGmailToken,
  });
  const yesterdayComposedEmail = composeDailyDigestEmail({
    report: yesterdayDigestReport,
    companyProfile,
    config: dailyDigestState.config,
    recipients: dailyDigestRecipients,
  });
  const canManageDailyDigest =
    isAuthorizedAdmin &&
    (adminAccess.role === 'SUPER_ADMIN' ||
      adminAccess.role === 'HR_MANAGER' ||
      adminAccess.permissions.canManageRoles ||
      adminAccess.permissions.canConfigureGoogleSheets);

  const persistDailyDigestState = (nextState: DailyEmailDigestState) => {
    setDailyDigestState(nextState);
    if (adminUser) {
      void saveAppSettingToApi('daily_email_digest', nextState);
    }
  };

  const handleUpdateDailyDigestConfig = (nextConfig: DailyEmailDigestConfig) => {
    persistDailyDigestState({
      ...dailyDigestState,
      config: nextConfig,
    });
  };

  const handleSnoozeDailyDigestToday = () => {
    autoSendCancelledForDateRef.current = yesterdayDateStr;
    setAutoSendCountdownSec(null);
    persistDailyDigestState({
      ...dailyDigestState,
      config: {
        ...dailyDigestState.config,
        lastSnoozedForDate: yesterdayDateStr,
      },
    });
    setShowDigestBannerConfirm(false);
    setSyncToastMessage(`Pengingat email harian untuk data ${yesterdayDateStr} ditunda hingga besok.`);
    setTimeout(() => setSyncToastMessage(null), 3500);
  };

  const handleClearDailyDigestToday = () => {
    autoSendCancelledForDateRef.current = null;
    autoSendInFlightForDateRef.current = null;
    persistDailyDigestState({
      ...dailyDigestState,
      config: {
        ...dailyDigestState.config,
        lastSentReportDate:
          dailyDigestState.config.lastSentReportDate === yesterdayDateStr
            ? null
            : dailyDigestState.config.lastSentReportDate,
        lastSnoozedForDate: null,
      },
    });
  };

  const handleRecordMailtoDigestFallback = (reportDate: string, recipients: string[]) => {
    const targetReport = buildPreviousDayAttendanceDigest(workers, attendanceRecords, reportDate);
    const logEntry: DailyEmailDeliveryLog = {
      id: `digest-${Date.now()}`,
      reportDate,
      sentAt: new Date().toISOString(),
      recipients,
      absentCount: targetReport.absentWorkers.length,
      lateCount: targetReport.lateWorkers.length,
      onTimeCount: targetReport.onTimeWorkers.length,
      excusedCount: targetReport.excusedWorkers.length,
      totalWorkers: targetReport.totalWorkers,
      sentBy: adminUser?.email || activeOperatorName,
      method: 'MAILTO_FALLBACK',
      status: 'SENT',
    };
    const nextConfig: DailyEmailDigestConfig =
      reportDate === yesterdayDateStr
        ? {
            ...dailyDigestState.config,
            lastSentReportDate: yesterdayDateStr,
            lastSnoozedForDate: null,
          }
        : dailyDigestState.config;
    persistDailyDigestState({
      config: nextConfig,
      history: appendDeliveryLog(dailyDigestState.history, logEntry),
    });
  };

  const handleSendDailyDigestConfirmed = async (
    reportDate: string,
    recipients: string[],
    options?: { isAuto?: boolean }
  ): Promise<void> => {
    if (recipients.length === 0) {
      setDailyDigestFeedback({
        type: 'error',
        message: 'Tidak ada alamat email admin penerima yang valid. Tambahkan minimal satu penerima.',
      });
      return;
    }

    const webhookUrl = (dailyDigestState.config.webhookUrl || '').trim();
    if (isValidHttpsWebhookUrl(webhookUrl)) {
      await handleSendViaWebhookConfirmed(reportDate, recipients, 'SEND_NOW');
      setShowDigestBannerConfirm(false);
      return;
    }

    setAutoSendCountdownSec(null);
    setIsSendingDailyDigest(true);
    try {
      const targetReport = buildPreviousDayAttendanceDigest(workers, attendanceRecords, reportDate);
      const composed = composeDailyDigestEmail({
        report: targetReport,
        companyProfile,
        config: dailyDigestState.config,
        recipients,
      });

      const sendRes = await sendAutomatedEmailViaApi({
        to: recipients,
        subject: composed.subject,
        text: composed.plainTextBody,
        html: composed.htmlBody,
        fromName: companyProfile.name,
        replyTo: adminUser?.email || undefined,
      });

      if (!sendRes.ok) {
        const errMsg =
          sendRes.error ||
          'Gagal mengirim email ringkasan harian otomatis. Pastikan GMAIL_USER & GMAIL_APP_PASSWORD sudah diisi di Vercel.';
        const failedLog: DailyEmailDeliveryLog = {
          id: `digest-${Date.now()}`,
          reportDate,
          sentAt: new Date().toISOString(),
          recipients,
          absentCount: targetReport.absentWorkers.length,
          lateCount: targetReport.lateWorkers.length,
          onTimeCount: targetReport.onTimeWorkers.length,
          excusedCount: targetReport.excusedWorkers.length,
          totalWorkers: targetReport.totalWorkers,
          sentBy: adminUser?.email || activeOperatorName,
          method: options?.isAuto ? 'GMAIL_AUTO' : 'GMAIL_API',
          status: 'FAILED',
          errorMessage: errMsg,
        };
        persistDailyDigestState({
          config: dailyDigestState.config,
          history: appendDeliveryLog(dailyDigestState.history, failedLog),
        });
        setDailyDigestFeedback({ type: 'error', message: errMsg });
        return;
      }

      const successLog: DailyEmailDeliveryLog = {
        id: `digest-${Date.now()}`,
        reportDate,
        sentAt: new Date().toISOString(),
        recipients,
        absentCount: targetReport.absentWorkers.length,
        lateCount: targetReport.lateWorkers.length,
        onTimeCount: targetReport.onTimeWorkers.length,
        excusedCount: targetReport.excusedWorkers.length,
        totalWorkers: targetReport.totalWorkers,
        sentBy: adminUser?.email || activeOperatorName,
        method: options?.isAuto ? 'GMAIL_AUTO' : 'GMAIL_API',
        status: 'SENT',
      };
      const nextConfig: DailyEmailDigestConfig =
        reportDate === yesterdayDateStr
          ? {
              ...dailyDigestState.config,
              lastSentReportDate: yesterdayDateStr,
              lastSnoozedForDate: null,
            }
          : dailyDigestState.config;
      persistDailyDigestState({
        config: nextConfig,
        history: appendDeliveryLog(dailyDigestState.history, successLog),
      });

      setShowDigestBannerConfirm(false);
      const msg = `${
        options?.isAuto ? 'Pengiriman otomatis: ' : ''
      }Email ringkasan presensi ${targetReport.formattedDateId} berhasil terkirim otomatis ke ${recipients.join(', ')}.`;
      setDailyDigestFeedback({ type: 'success', message: msg });
      setSyncToastMessage(msg);
      setTimeout(() => setSyncToastMessage(null), 5000);
    } finally {
      setIsSendingDailyDigest(false);
    }
  };

  const handleSendViaWebhookConfirmed = async (
    reportDate: string,
    recipients: string[],
    action: 'SEND_NOW' | 'SYNC_SNAPSHOT'
  ): Promise<void> => {
    const webhookUrl = (dailyDigestState.config.webhookUrl || '').trim();
    if (!isValidHttpsWebhookUrl(webhookUrl)) {
      setDailyDigestFeedback({
        type: 'error',
        message: 'URL Webhook HTTPS belum valid. Masukkan alamat Web App Google Apps Script (.../exec) terlebih dahulu.',
      });
      return;
    }

    setAutoSendCountdownSec(null);
    setIsSendingDailyDigest(true);
    const targetReport = buildPreviousDayAttendanceDigest(workers, attendanceRecords, reportDate);
    const payload = buildWebhookDigestPayload({
      action,
      report: targetReport,
      companyProfile,
      config: dailyDigestState.config,
      recipients,
    });

    try {
      const res = await sendDigestToWebhook(webhookUrl, payload);

      if (action === 'SEND_NOW') {
        const logEntry: DailyEmailDeliveryLog = {
          id: `digest-${Date.now()}`,
          reportDate,
          sentAt: new Date().toISOString(),
          recipients,
          absentCount: targetReport.absentWorkers.length,
          lateCount: targetReport.lateWorkers.length,
          onTimeCount: targetReport.onTimeWorkers.length,
          excusedCount: targetReport.excusedWorkers.length,
          totalWorkers: targetReport.totalWorkers,
          sentBy: `Webhook 24/7 (${adminUser?.email || activeOperatorName})`,
          method: 'WEBHOOK_AUTO',
          status: 'SENT',
        };
        const shouldMarkSent = reportDate === yesterdayDateStr;
        persistDailyDigestState({
          config: {
            ...dailyDigestState.config,
            webhookLastSyncedDate: reportDate,
            ...(shouldMarkSent
              ? { lastSentReportDate: yesterdayDateStr, lastSnoozedForDate: null }
              : {}),
          },
          history: appendDeliveryLog(dailyDigestState.history, logEntry),
        });
        const msg =
          res.message ||
          `Email otomatis berhasil dikirim via Webhook 24/7 ke ${recipients.join(', ')}.`;
        setDailyDigestFeedback({ type: 'success', message: msg });
        setSyncToastMessage(msg);
        setTimeout(() => setSyncToastMessage(null), 5000);
      } else {
        persistDailyDigestState({
          ...dailyDigestState,
          config: {
            ...dailyDigestState.config,
            webhookLastSyncedDate: reportDate,
          },
        });
        const msg = `Snapshot data ${targetReport.formattedDateId} berhasil disinkronkan ke Google Apps Script Webhook 24/7.`;
        setDailyDigestFeedback({ type: 'success', message: msg });
        setSyncToastMessage(msg);
        setTimeout(() => setSyncToastMessage(null), 4000);
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Gagal menghubungi Webhook 24/7.';
      setDailyDigestFeedback({ type: 'error', message: errMsg });
      if (action === 'SEND_NOW') {
        const logEntry: DailyEmailDeliveryLog = {
          id: `digest-${Date.now()}`,
          reportDate,
          sentAt: new Date().toISOString(),
          recipients,
          absentCount: targetReport.absentWorkers.length,
          lateCount: targetReport.lateWorkers.length,
          onTimeCount: targetReport.onTimeWorkers.length,
          excusedCount: targetReport.excusedWorkers.length,
          totalWorkers: targetReport.totalWorkers,
          sentBy: `Webhook 24/7 (${adminUser?.email || activeOperatorName})`,
          method: 'WEBHOOK_AUTO',
          status: 'FAILED',
          errorMessage: errMsg,
        };
        persistDailyDigestState({
          ...dailyDigestState,
          history: appendDeliveryLog(dailyDigestState.history, logEntry),
        });
      }
    } finally {
      setIsSendingDailyDigest(false);
    }
  };

  const handleActivateGmailToken = async () => {
    setHasGmailToken(false);
    setDailyDigestFeedback({
      type: 'info',
      message:
        'Mode 0 biaya API aktif (tanpa Gmail REST API). Gunakan Webhook 24/7 atau tombol Aplikasi Email (Mailto) untuk pengiriman laporan harian.',
    });
  };

  const handleEnableAutoSendConfirmed = async (params: {
    mode: AutoSendChannelMode;
    countdownSeconds: number;
    webhookUrl: string;
  }) => {
    autoSendCancelledForDateRef.current = null;
    autoSendInFlightForDateRef.current = null;

    const nextConfig: DailyEmailDigestConfig = {
      ...dailyDigestState.config,
      enabled: true,
      autoSendEnabled: true,
      autoSendMode: params.mode,
      autoSendCountdownSeconds: sanitizeAutoSendCountdown(params.countdownSeconds),
      autoSendAuthorizedBy: adminUser?.email || activeOperatorName,
      autoSendAuthorizedAt: new Date().toISOString(),
      webhookUrl: params.webhookUrl,
    };

    persistDailyDigestState({
      ...dailyDigestState,
      config: nextConfig,
    });

    const msg = `Kirim email otomatis berhasil diaktifkan (${
      params.mode === 'GMAIL_APP'
        ? 'Gmail Aplikasi'
        : params.mode === 'WEBHOOK_24_7'
        ? 'Webhook 24/7'
        : 'Gmail + Webhook 24/7'
    }).`;
    setDailyDigestFeedback({ type: 'success', message: msg });
    setSyncToastMessage(msg);
    setTimeout(() => setSyncToastMessage(null), 4000);
  };

  const handleDisableAutoSend = () => {
    setAutoSendCountdownSec(null);
    persistDailyDigestState({
      ...dailyDigestState,
      config: {
        ...dailyDigestState.config,
        autoSendEnabled: false,
      },
    });
    setSyncToastMessage('Pengiriman email otomatis dinonaktifkan (kembali ke mode konfirmasi manual).');
    setTimeout(() => setSyncToastMessage(null), 3500);
  };

  const handleCancelAutoSendCountdown = () => {
    autoSendCancelledForDateRef.current = yesterdayDateStr;
    setAutoSendCountdownSec(null);
    setSyncToastMessage('Pengiriman email otomatis untuk hari ini dibatalkan.');
    setTimeout(() => setSyncToastMessage(null), 3500);
  };

  const executeAutoSendNow = () => {
    if (isSendingDailyDigest) return;
    autoSendInFlightForDateRef.current = yesterdayDateStr;
    setAutoSendCountdownSec(null);

    if (autoSendEligibility.channel === 'WEBHOOK_AUTO') {
      void handleSendViaWebhookConfirmed(yesterdayDateStr, dailyDigestRecipients, 'SEND_NOW');
    } else {
      void handleSendDailyDigestConfirmed(yesterdayDateStr, dailyDigestRecipients, {
        isAuto: true,
      });
    }
  };

  const executeAutoSendNowRef = useRef(executeAutoSendNow);
  executeAutoSendNowRef.current = executeAutoSendNow;

  // Live cancelable countdown engine for authorized automatic email dispatch
  useEffect(() => {
    const canStartCountdown =
      isAuthorizedAdmin &&
      !inactivityLockInfo &&
      !isSendingDailyDigest &&
      autoSendEligibility.shouldAutoTrigger &&
      autoSendCancelledForDateRef.current !== yesterdayDateStr &&
      autoSendInFlightForDateRef.current !== yesterdayDateStr;

    if (!canStartCountdown) {
      if (autoSendCountdownSec !== null && !autoSendEligibility.shouldAutoTrigger) {
        setAutoSendCountdownSec(null);
      }
      return;
    }

    const initialSec = sanitizeAutoSendCountdown(dailyDigestState.config.autoSendCountdownSeconds);
    setAutoSendCountdownSec(initialSec);

    const intervalId = window.setInterval(() => {
      setAutoSendCountdownSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          window.clearInterval(intervalId);
          window.setTimeout(() => executeAutoSendNowRef.current(), 0);
          return null;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [
    isAuthorizedAdmin,
    inactivityLockInfo,
    isSendingDailyDigest,
    autoSendEligibility.shouldAutoTrigger,
    autoSendEligibility.channel,
    yesterdayDateStr,
    dailyDigestState.config.autoSendCountdownSeconds,
  ]);

  // Background snapshot sync to 24/7 Google Apps Script Webhook so scheduled emails stay fresh even when app is closed
  useEffect(() => {
    const webhookUrl = (dailyDigestState.config.webhookUrl || '').trim();
    const syncKey = `${yesterdayDateStr}:${yesterdayDigestReport.absentWorkers.length}:${yesterdayDigestReport.lateWorkers.length}:${dailyDigestRecipients.join(',')}`;
    if (
      !isAuthorizedAdmin ||
      !dailyDigestState.config.autoSendEnabled ||
      !isValidHttpsWebhookUrl(webhookUrl) ||
      workers.length === 0 ||
      dailyDigestRecipients.length === 0 ||
      webhookSnapshotSyncedKeyRef.current === syncKey
    ) {
      return;
    }

    webhookSnapshotSyncedKeyRef.current = syncKey;
    const payload = buildWebhookDigestPayload({
      action: 'SYNC_SNAPSHOT',
      report: yesterdayDigestReport,
      companyProfile,
      config: dailyDigestState.config,
      recipients: dailyDigestRecipients,
    });
    void sendDigestToWebhook(webhookUrl, payload)
      .then(() => {
        if (dailyDigestState.config.webhookLastSyncedDate !== yesterdayDateStr) {
          persistDailyDigestState({
            ...dailyDigestState,
            config: {
              ...dailyDigestState.config,
              webhookLastSyncedDate: yesterdayDateStr,
            },
          });
        }
      })
      .catch(() => {
        // Silent background snapshot retry allowed on next change
      });
  }, [
    isAuthorizedAdmin,
    dailyDigestState.config.autoSendEnabled,
    dailyDigestState.config.webhookUrl,
    yesterdayDateStr,
    yesterdayDigestReport.absentWorkers.length,
    yesterdayDigestReport.lateWorkers.length,
    workers.length,
    dailyDigestRecipients.join(','),
  ]);

  return (
    <div className="min-h-screen overflow-x-clip bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 font-sans transition-colors duration-200 print:min-h-0 print:bg-white print:text-slate-950">
      {isMapsQuotaExceeded && (
        <div className="no-print bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}

      {/* Top Universal Navbar - Hidden when printing */}
      <header className="no-print sticky top-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 shadow-xs">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-2 min-h-[3.5rem] sm:h-16 py-1.5 sm:py-0">
            {/* Logo and Brand */}
            <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
              {companyProfile.logoUrl ? (
                <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center p-1 shadow-xs overflow-hidden shrink-0">
                  <img
                    src={companyProfile.logoUrl}
                    alt="Logo Perusahaan"
                    className="w-full h-full object-contain"
                    onError={(e) => {
                      (e.currentTarget as HTMLElement).style.display = 'none';
                    }}
                  />
                </div>
              ) : (
                <div className="w-9 h-9 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-tr from-indigo-700 to-indigo-500 flex items-center justify-center text-white shadow-md shadow-indigo-600/30 shrink-0">
                  <HardHat className="w-5 h-5 sm:w-6 sm:h-6 text-amber-300" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-black text-xs sm:text-sm tracking-tight text-slate-950 dark:text-white truncate">
                    {companyProfile.name}
                  </span>
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {companyProfile.subTitle || 'Sistem Presensi Kios QR Biometrik & Lapangan'}
                </div>
              </div>
            </div>

            {/* Middle & Right: Admin Quick Actions, Online Status, Theme, Session */}
            <div className="flex items-center gap-1 sm:gap-2 shrink-0">
              {isAuthorizedAdmin && (
                <>
                  {adminAccess.permissions.canManageWorkers && (
                    <button
                      type="button"
                      onClick={handleOpenAddWorker}
                      className="flex items-center gap-1 px-2 sm:px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[11px] sm:text-xs font-bold transition cursor-pointer shadow-xs shrink-0"
                      title="Daftarkan Pekerja Baru ke Sistem"
                    >
                      <Plus className="w-3.5 h-3.5 stroke-[3]" />
                      <span className="hidden md:inline">Tambah Pekerja</span>
                      <span className="hidden sm:inline md:hidden">Pekerja</span>
                    </button>
                  )}

                  {(adminAccess.role === 'SUPER_ADMIN' || adminAccess.permissions.canManageRoles) && (
                    <button
                      type="button"
                      onClick={() => {
                        setCompanyModalFocus('geofence');
                        setIsCompanyModalOpen(true);
                      }}
                      className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold transition cursor-pointer border border-slate-200 dark:border-slate-700 shrink-0"
                      title="Ubah Profil Perusahaan, Lokasi Scan Google Maps & Radius"
                    >
                      <Building2 className="w-3.5 h-3.5 text-indigo-500" />
                      <span className="hidden lg:inline">Profil &amp; Lokasi</span>
                      <span className="lg:hidden">Lokasi</span>
                    </button>
                  )}
                </>
              )}

              <div
                className={`flex items-center gap-1 px-2 sm:px-3 py-1.5 rounded-full text-[11px] sm:text-xs font-semibold border shrink-0 ${
                  effectiveOffline
                    ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-300 dark:border-amber-700'
                    : 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                }`}
                title={
                  effectiveOffline
                    ? 'Koneksi internet perangkat sedang terputus'
                    : 'Perangkat terhubung ke internet'
                }
              >
                {effectiveOffline ? (
                  <>
                    <WifiOff className="w-3.5 h-3.5 text-amber-600" />
                    <span className="hidden sm:inline">Offline ({offlineQueue.length})</span>
                  </>
                ) : (
                  <>
                    <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="hidden sm:inline">Online</span>
                  </>
                )}
              </div>

              {/* Anomaly Alert Bell */}
              <button
                type="button"
                onClick={() => setActiveTab('audit_logs')}
                className="relative p-1.5 sm:p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
                title="Lihat Log Anomali Kecurangan"
              >
                <Bell className="w-4 h-4 sm:w-5 sm:h-5" />
                {unresolvedAnomaliesCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-red-600 text-white text-[9px] font-bold flex items-center justify-center animate-bounce">
                    {unresolvedAnomaliesCount}
                  </span>
                )}
              </button>

              {/* Dark Mode Toggle */}
              <button
                type="button"
                onClick={() => setDarkMode(!darkMode)}
                className="p-1.5 sm:p-2 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
                title={darkMode ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Gelap'}
              >
                {darkMode ? <Sun className="w-4 h-4 sm:w-5 sm:h-5 text-amber-400" /> : <Moon className="w-4 h-4 sm:w-5 sm:h-5 text-slate-700" />}
              </button>

              {/* Google Account Admin Login / Session Control */}
              <div className="flex items-center gap-1 sm:gap-1.5 pl-1.5 sm:pl-2 border-l border-slate-200 dark:border-slate-800 shrink-0">
                {adminUser ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setIsAdminLoginModalOpen(true)}
                      className="flex items-center gap-1.5 sm:gap-2 py-1 px-2 sm:px-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-xl text-left transition cursor-pointer"
                      title="Kelola Sesi Admin Akun Google"
                    >
                      {hasWorkerPhoto(adminUser.photoURL) && (
                        <img
                          src={adminUser.photoURL!}
                          alt={adminUser.displayName || 'Admin Google'}
                          className="w-6 h-6 rounded-full object-cover border border-indigo-500 bg-slate-200 shrink-0"
                        />
                      )}
                      <div className="hidden md:block leading-tight max-w-[145px]">
                        <div className="text-[11px] font-bold text-slate-900 dark:text-white truncate">
                          {adminAccess.matchedAccount?.name || adminUser.displayName || 'Admin Google'}
                        </div>
                        <div
                          className={`text-[9.5px] font-semibold truncate ${
                            isAuthorizedAdmin
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {isAuthorizedAdmin ? ROLE_LABELS_ID[adminAccess.role] : 'Akses Terkunci'} •{' '}
                          {adminUser.email}
                        </div>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await logoutAdminSession();
                        setAdminUser(null);
                        setAuthErrorFromUrl(null);
                        setActiveTab('kiosk');
                        setSyncToastMessage('Anda telah logout dari sesi Admin Google.');
                        setTimeout(() => setSyncToastMessage(null), 3000);
                      }}
                      className="p-1.5 sm:p-2 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-900/50 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-800 transition cursor-pointer"
                      title="Logout Admin"
                      aria-label="Logout Admin"
                    >
                      <LogOut className="w-4 h-4" />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsAdminLoginModalOpen(true)}
                    className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-[11px] sm:text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap"
                    title="Login Administrator menggunakan Akun Google"
                  >
                    <LogIn className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">Login Admin (Google)</span>
                    <span className="sm:hidden">Login</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Navigation Tabs Bar with Scroll Buttons & Mobile Quick Selector */}
          <div className="relative border-t border-slate-100 dark:border-slate-800 py-1.5 flex items-center gap-1 min-w-0">
            {/* Scroll Left Button */}
            <button
              type="button"
              onClick={() => scrollNav('left')}
              className="hidden sm:inline-flex p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer shrink-0 shadow-2xs"
              title="Geser menu ke kiri"
              aria-label="Geser menu ke kiri"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            {/* Navigation Tabs List */}
            <nav
              ref={navContainerRef}
              className="flex-1 min-w-0 flex space-x-1.5 overflow-x-auto py-1 scroll-smooth select-none scrollbar-thin"
              style={{ scrollbarWidth: 'thin' }}
            >
              <button
                type="button"
                onClick={() => setActiveTab('kiosk')}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                  activeTab === 'kiosk'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-50/60 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <ScanLine className="w-4 h-4" />
                <span>Kios Scan QR &amp; Biometrik</span>
                {!isAuthorizedAdmin && <Lock className="w-3 h-3 opacity-80" aria-hidden="true" />}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                  activeTab === 'dashboard'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-50/60 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <LayoutDashboard className="w-4 h-4" />
                Dashboard Real-time
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('rbac')}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                  activeTab === 'rbac'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-50/60 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Users className="w-4 h-4" />
                <span>Kelola Data Pekerja ({workers.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('id_cards')}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                  activeTab === 'id_cards'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-50/60 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Printer className="w-4 h-4" />
                Cetak ID Card &amp; Stiker
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('analytics')}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                  activeTab === 'analytics'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-50/60 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <BarChart3 className="w-4 h-4" />
                Analitik &amp; Produktivitas
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('monthly_payroll')}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                  activeTab === 'monthly_payroll'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-50/60 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Calculator className="w-4 h-4" />
                Laporan Harian, Mingguan &amp; Bulanan
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('daily_email')}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                  activeTab === 'daily_email'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-50/60 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Mail className="w-4 h-4" />
                Notifikasi Email Harian
                {isAuthorizedAdmin && dailyDigestScheduleEval.isDue && (
                  <span
                    className="w-2 h-2 rounded-full bg-amber-400 animate-ping"
                    title="Ringkasan email kemarin siap dikirim"
                  />
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('audit_logs')}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                  activeTab === 'audit_logs'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-50/60 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <ShieldAlert className="w-4 h-4" />
                Log Audit &amp; Kecurangan
                {unresolvedAnomaliesCount > 0 && (
                  <span className="w-2 h-2 rounded-full bg-red-500 animate-ping" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('cloud_sync')}
                className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition cursor-pointer shrink-0 ${
                  activeTab === 'cloud_sync'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white bg-slate-50/60 dark:bg-slate-800/40 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Database className="w-4 h-4" />
                Database &amp; Backup Data
              </button>
            </nav>

            {/* Scroll Right Button */}
            <button
              type="button"
              onClick={() => scrollNav('right')}
              className="hidden sm:inline-flex p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition cursor-pointer shrink-0 shadow-2xs"
              title="Geser menu ke kanan (lihat fitur lainnya)"
              aria-label="Geser menu ke kanan"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            {/* Quick Dropdown for Direct Selection */}
            <select
              value={activeTab}
              onChange={(e) => setActiveTab(e.target.value as TabKey)}
              className="hidden md:inline-block text-xs py-1.5 px-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-700 dark:text-slate-200 font-semibold cursor-pointer shrink-0"
              title="Pilih Langsung Menu Fitur"
              aria-label="Pilih Langsung Menu Fitur"
            >
              <option value="kiosk">1. Kios Scan QR &amp; Biometrik</option>
              <option value="dashboard">2. Dashboard Real-time</option>
              <option value="rbac">3. Kelola Data Pekerja ({workers.length})</option>
              <option value="id_cards">4. Cetak ID Card &amp; Stiker</option>
              <option value="analytics">5. Analitik &amp; Produktivitas</option>
              <option value="monthly_payroll">6. Laporan Harian, Mingguan &amp; Bulanan</option>
              <option value="daily_email">7. Notifikasi Email Harian {isAuthorizedAdmin && dailyDigestScheduleEval.isDue ? '(Siap Kirim)' : ''}</option>
              <option value="audit_logs">8. Log Audit &amp; Kecurangan {unresolvedAnomaliesCount > 0 ? `(${unresolvedAnomaliesCount} Baru)` : ''}</option>
              <option value="cloud_sync">9. Database &amp; Backup Data</option>
            </select>
          </div>
        </div>
      </header>

      {/* Sync Toast Notification */}
      {syncToastMessage && (
        <div className="no-print fixed bottom-4 right-4 left-4 sm:left-auto sm:bottom-6 sm:right-6 z-50 bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-3 animate-slideUp text-xs">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span>{syncToastMessage}</span>
        </div>
      )}

      {/* Main Content Area */}
      <main className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 py-4 sm:py-6 print:max-w-none print:px-0 print:py-0">
        {isAuthorizedAdmin && activeTab !== 'kiosk' && inactivityWarningMs !== null && !inactivityLockInfo && (
          <div
            role="alert"
            aria-live="assertive"
            className="no-print mb-4 bg-amber-50 dark:bg-amber-950/70 border-2 border-amber-400 dark:border-amber-600 rounded-2xl p-4 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <Lock className="w-5 h-5 text-amber-600 dark:text-amber-300 shrink-0 animate-pulse" />
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-black text-amber-950 dark:text-amber-100">
                  Tidak Ada Aktivitas — Auto-Logout dalam{' '}
                  <span className="font-mono px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-900 dark:text-amber-200">
                    {formatCountdownMMSS(inactivityWarningMs)}
                  </span>
                </div>
                <p className="text-[11px] sm:text-xs text-amber-800 dark:text-amber-300 mt-0.5">
                  Sesi akan otomatis logout dan kembali ke layar kios terkunci untuk keamanan perangkat.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={resetInactivityTimer}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shadow-sm transition cursor-pointer shrink-0"
            >
              Tetap Aktif
            </button>
          </div>
        )}

        {isAuthorizedAdmin &&
          autoSendCountdownSec !== null &&
          activeTab !== 'daily_email' &&
          !inactivityLockInfo && (
            <div
              role="alert"
              className="no-print mb-4 bg-emerald-50 dark:bg-emerald-950/60 border-2 border-emerald-400 dark:border-emerald-600 rounded-2xl p-4 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-3"
            >
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Zap className="w-5 h-5 animate-pulse" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-black text-emerald-950 dark:text-emerald-100">
                    Mengirim Email Harian Otomatis dalam{' '}
                    <span className="font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-900 dark:text-emerald-200">
                      {autoSendCountdownSec} detik
                    </span>{' '}
                    — Data {yesterdayDigestReport.formattedDateId}
                  </div>
                  <p className="text-[11px] sm:text-xs text-emerald-800 dark:text-emerald-200 mt-0.5">
                    {yesterdayDigestReport.absentWorkers.length} belum absen,{' '}
                    {yesterdayDigestReport.lateWorkers.length} terlambat • Penerima:{' '}
                    <span className="font-mono">{dailyDigestRecipients.join(', ')}</span>.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={executeAutoSendNow}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-xs transition cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Kirim Sekarang</span>
                </button>
                <button
                  type="button"
                  onClick={handleCancelAutoSendCountdown}
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-red-50 dark:hover:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 text-xs font-bold transition cursor-pointer"
                >
                  Batalkan
                </button>
              </div>
            </div>
          )}

        {isAuthorizedAdmin &&
          dailyDigestScheduleEval.isDue &&
          autoSendCountdownSec === null &&
          activeTab !== 'daily_email' &&
          !inactivityLockInfo && (
            <div
              role="region"
              aria-label="Pengingat Email Harian Presensi Kemarin"
              className="no-print mb-4 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-300 dark:border-indigo-700 rounded-2xl p-4 shadow-sm flex flex-col lg:flex-row lg:items-center justify-between gap-3"
            >
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-black text-indigo-950 dark:text-indigo-100">
                    Jadwal Email Harian Siap Dikirim — Data Kemarin ({yesterdayDigestReport.formattedDateId})
                  </div>
                  <p className="text-[11px] sm:text-xs text-indigo-800 dark:text-indigo-200 mt-0.5">
                    Terdeteksi{' '}
                    <strong className="text-red-700 dark:text-red-300">
                      {yesterdayDigestReport.absentWorkers.length} belum absen
                    </strong>{' '}
                    dan{' '}
                    <strong className="text-amber-700 dark:text-amber-300">
                      {yesterdayDigestReport.lateWorkers.length} terlambat
                    </strong>{' '}
                    dari {yesterdayDigestReport.totalWorkers} pekerja. Tujuan:{' '}
                    <span className="font-mono">{dailyDigestRecipients.join(', ') || '-'}</span>.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isSendingDailyDigest || dailyDigestRecipients.length === 0}
                  onClick={() => setShowDigestBannerConfirm(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-xs transition cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Konfirmasi &amp; Kirim Email</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('daily_email')}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-slate-800 hover:bg-indigo-100/70 dark:hover:bg-slate-700 text-indigo-800 dark:text-indigo-200 border border-indigo-200 dark:border-indigo-700 text-xs font-bold transition cursor-pointer"
                >
                  Lihat Ringkasan
                </button>
                <button
                  type="button"
                  onClick={handleSnoozeDailyDigestToday}
                  className="px-3 py-2 rounded-xl text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 text-xs font-semibold transition cursor-pointer"
                >
                  Tunda Hari Ini
                </button>
              </div>
            </div>
          )}

        {activeTab === 'kiosk' && isAuthorizedAdmin && (
          <AttendanceKiosk
            workers={workers}
            todayRecords={todayRecords}
            onRecordAttendance={handleRecordAttendance}
            isOffline={effectiveOffline}
            onSendWhatsAppLateNotification={handleSendWhatsAppNotification}
            companyProfile={companyProfile}
            activeAdminName={activeOperatorName}
            inactivityWarningMs={inactivityWarningMs}
            inactivityLockInfo={inactivityLockInfo}
            sessionResetNonce={kioskResetNonce}
            onKeepSessionActive={resetInactivityTimer}
            onUnlockKioskSession={handleUnlockKioskSession}
            onOpenAdminLogin={() => setIsAdminLoginModalOpen(true)}
            onOpenLocationSettings={
              isAuthorizedAdmin
                ? () => {
                    setCompanyModalFocus('geofence');
                    setIsCompanyModalOpen(true);
                  }
                : undefined
            }
            onOpenAddWorker={
              isAuthorizedAdmin && adminAccess.permissions.canManageWorkers
                ? handleOpenAddWorker
                : undefined
            }
            onOpenEditWorker={
              isAuthorizedAdmin && adminAccess.permissions.canManageWorkers
                ? handleOpenEditWorker
                : undefined
            }
            onRequestDeleteWorker={
              isAuthorizedAdmin && adminAccess.permissions.canManageWorkers
                ? handleRequestDeleteWorker
                : undefined
            }
          />
        )}

        {!isAuthorizedAdmin && (
          <AdminLoginPortal
            adminUser={adminUser}
            variant="card"
            targetSectionLabel={TAB_LABELS[activeTab]}
            inactivityLockInfo={inactivityLockInfo}
            externalError={authErrorFromUrl}
            accessDeniedReason={
              adminUser && !adminAccess.isAuthorized
                ? adminAccess.reason === 'INACTIVE'
                  ? 'INACTIVE'
                  : 'UNREGISTERED'
                : null
            }
            roleLabel={ROLE_LABELS_ID[adminAccess.role]}
            activePermissionCount={activePermissionCount}
            onLoginSuccess={(user) => {
              setAdminUser(user);
              setAuthErrorFromUrl(null);
              setInactivityLockInfo(null);
              resetInactivityTimer();
              setSyncToastMessage(`Login Admin berhasil: ${user.displayName || user.email}`);
              setTimeout(() => setSyncToastMessage(null), 3500);
            }}
            onLogoutSuccess={() => {
              setAdminUser(null);
              setAuthErrorFromUrl(null);
              setActiveTab('kiosk');
              setSyncToastMessage('Anda telah logout dari sesi Admin Google.');
              setTimeout(() => setSyncToastMessage(null), 3000);
            }}
            onRefreshAccess={handleSyncAdminsFromCloud}
          />
        )}

        {activeTab === 'dashboard' && isAuthorizedAdmin && (
          <AttendanceDashboard
            workers={workers}
            todayRecords={todayRecords}
            allRecords={attendanceRecords}
            onManualAttendance={(rec) => handleRecordAttendance(rec)}
            onBatchManualAttendance={handleBatchRecordAttendance}
            onDeleteAttendanceRecords={handleDeleteAttendanceRecords}
            onCheckOutWorker={handleCheckOutWorker}
            onSendWhatsApp={handleSendWhatsAppNotification}
            companyProfile={companyProfile}
            canEditAttendance={adminAccess.permissions.canEditAttendance}
            canExportData={adminAccess.permissions.canExportData}
            activeAdminName={activeOperatorName}
          />
        )}

        {activeTab === 'id_cards' && isAuthorizedAdmin && (
          <IdCardStickerGenerator
            workers={workers}
            departments={departments}
            companyProfile={companyProfile}
            onOpenAddWorker={
              adminAccess.permissions.canManageWorkers ? handleOpenAddWorker : undefined
            }
            onOpenEditWorker={
              adminAccess.permissions.canManageWorkers ? handleOpenEditWorker : undefined
            }
            onRequestDeleteWorker={
              adminAccess.permissions.canManageWorkers ? handleRequestDeleteWorker : undefined
            }
          />
        )}

        {activeTab === 'analytics' && isAuthorizedAdmin && (
          <AnalyticsDashboard
            workers={workers}
            allRecords={attendanceRecords}
            companyProfile={companyProfile}
            canExportData={adminAccess.permissions.canExportData}
          />
        )}

        {activeTab === 'monthly_payroll' && isAuthorizedAdmin && (
          <MonthlyReportView
            workers={workers}
            allRecords={attendanceRecords}
            companyProfile={companyProfile}
            canExportData={adminAccess.permissions.canExportData}
            departmentsList={departments}
            supervisorGroups={supervisorGroups}
            onAddNewDept={handleAddNewDept}
            onRenameDept={handleRenameDept}
            onDeleteDept={handleDeleteDept}
          />
        )}

        {activeTab === 'daily_email' && isAuthorizedAdmin && (
          <DailyEmailDigestPanel
            workers={workers}
            allRecords={attendanceRecords}
            adminAccounts={adminAccounts}
            companyProfile={companyProfile}
            digestState={dailyDigestState}
            scheduleEval={dailyDigestScheduleEval}
            autoSendEligibility={autoSendEligibility}
            hasGmailToken={hasGmailToken}
            autoSendCountdownSec={autoSendCountdownSec}
            isSending={isSendingDailyDigest}
            sendFeedback={dailyDigestFeedback}
            canManage={canManageDailyDigest}
            activeAdminEmail={adminUser?.email}
            onUpdateConfig={handleUpdateDailyDigestConfig}
            onSendDigestConfirmed={handleSendDailyDigestConfirmed}
            onRecordMailtoFallback={handleRecordMailtoDigestFallback}
            onSnoozeToday={handleSnoozeDailyDigestToday}
            onClearSnoozeAndSentToday={handleClearDailyDigestToday}
            onActivateGmailToken={handleActivateGmailToken}
            onEnableAutoSendConfirmed={handleEnableAutoSendConfirmed}
            onDisableAutoSend={handleDisableAutoSend}
            onCancelAutoSendCountdown={handleCancelAutoSendCountdown}
            onTriggerAutoSendNow={executeAutoSendNow}
            onSendViaWebhookConfirmed={handleSendViaWebhookConfirmed}
          />
        )}

        {activeTab === 'audit_logs' && isAuthorizedAdmin && (
          <FraudAuditLogs
            anomalies={anomalies}
            workers={workers}
            onResolveAnomaly={handleResolveAnomaly}
            currentUser={currentAdminIdentity}
            canExportData={adminAccess.permissions.canExportData}
            canResolveAnomalies={adminAccess.permissions.canResolveAnomalies}
          />
        )}

        {activeTab === 'rbac' && isAuthorizedAdmin && (
          <RolePermissionManager
            permissions={rolePermissions}
            onUpdatePermissions={handleUpdatePermissions}
            currentUserRole={adminAccess.role}
            canManageRoles={adminAccess.permissions.canManageRoles}
            canManageWorkers={adminAccess.permissions.canManageWorkers}
            currentAdminEmail={adminUser?.email || ''}
            adminAccounts={adminAccounts}
            onSaveAdminAccount={handleSaveAdminAccount}
            onSendAdminInvite={handleSendAdminInvite}
            onSyncAdminsFromCloud={handleSyncAdminsFromCloud}
            onDeleteAdminAccount={handleDeleteAdminAccount}
            companyName={companyProfile.name}
            workers={workers}
            roles={roles}
            departments={departments}
            supervisorGroups={supervisorGroups}
            leaderNames={leaderNames}
            onSaveWorker={handleSaveWorker}
            onImportWorkers={handleImportWorkers}
            onDeleteWorker={handleDeleteWorker}
            onClearAllWorkers={handleClearAllWorkers}
            onSyncWorkersFromCloud={handleSyncWorkersFromCloud}
            onAddNewRole={handleAddNewRole}
            onDeleteRole={handleDeleteRole}
            onAddNewDept={handleAddNewDept}
            onRenameDept={handleRenameDept}
            onDeleteDept={handleDeleteDept}
            onAddNewSupervisorGroup={handleAddNewSupervisorGroup}
            onRenameSupervisorGroup={handleRenameSupervisorGroup}
            onDeleteSupervisorGroup={handleDeleteSupervisorGroup}
            onAddNewLeaderName={handleAddNewLeaderName}
          />
        )}

        {activeTab === 'cloud_sync' && isAuthorizedAdmin && (
          adminAccess.permissions.canConfigureGoogleSheets ? (
            <GoogleSheetsInfinityFreeHub
              todayRecords={todayRecords}
              allRecords={attendanceRecords}
              workers={workers}
              companyProfile={companyProfile}
              adminUser={adminUser}
              adminRoleLabel={ROLE_LABELS_ID[adminAccess.role]}
              isSuperAdmin={adminAccess.role === 'SUPER_ADMIN' || Boolean(adminUser?.isSuperAdmin)}
              adminAccounts={adminAccounts}
              anomalies={anomalies}
              rolePermissions={rolePermissions}
              dailyDigestState={dailyDigestState}
              onLogout={() => {
                setAdminUser(null);
                setAuthErrorFromUrl(null);
                setActiveTab('kiosk');
                setSyncToastMessage('Anda telah logout dari sesi Admin Google.');
                setTimeout(() => setSyncToastMessage(null), 3000);
              }}
              onRestoreLocalSnapshot={(snapshot: RestoredLocalSnapshot) => {
                if (snapshot.workers && snapshot.workers.length > 0) {
                  setWorkers((prev) => {
                    let next = prev;
                    snapshot.workers!.forEach((w) => {
                      next = upsertWorker(next, w);
                    });
                    return next;
                  });
                }
                if (snapshot.attendanceRecords && snapshot.attendanceRecords.length > 0) {
                  setAttendanceRecords((prev) =>
                    upsertAttendanceRecords(prev, snapshot.attendanceRecords!)
                  );
                }
                if (snapshot.adminAccounts && snapshot.adminAccounts.length > 0) {
                  setAdminAccounts(ensureOwnerAdminAccount(snapshot.adminAccounts).accounts);
                }
                if (snapshot.anomalies && snapshot.anomalies.length > 0) {
                  setAnomalies(snapshot.anomalies);
                }
                if (snapshot.companyProfile && snapshot.companyProfile.name) {
                  setCompanyProfile((prev) => ({
                    ...prev,
                    ...snapshot.companyProfile,
                    logoUrl:
                      snapshot.companyProfile?.logoUrl || prev.logoUrl || COMPANY_PROFILE.logoUrl,
                    geofence: {
                      ...prev.geofence,
                      ...(snapshot.companyProfile?.geofence || {}),
                    },
                  }));
                }
                if (snapshot.rolePermissions) {
                  setRolePermissions(snapshot.rolePermissions);
                }
                if (snapshot.dailyDigestState) {
                  setDailyDigestState(snapshot.dailyDigestState);
                }
              }}
            />
          ) : (
            <div className="max-w-lg mx-auto my-8 bg-white dark:bg-slate-900 rounded-2xl border border-amber-200 dark:border-amber-800 p-6 text-center shadow-sm">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-950/60 text-amber-600 flex items-center justify-center mx-auto mb-3">
                <Lock className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1">
                Izin Database &amp; Backup Dibatasi
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Peran Anda ({ROLE_LABELS_ID[adminAccess.role]}) saat ini tidak memiliki izin untuk mengakses pusat Database &amp; Backup Data. Hubungi Super Admin untuk mengaktifkan izin tersebut.
              </p>
            </div>
          )
        )}
      </main>

      {/* Google Account Admin Login & Profile Modal */}
      <AdminLoginPortal
        adminUser={adminUser}
        variant="modal"
        isOpen={isAdminLoginModalOpen}
        onClose={() => setIsAdminLoginModalOpen(false)}
        externalError={authErrorFromUrl}
        accessDeniedReason={
          adminUser && !adminAccess.isAuthorized
            ? adminAccess.reason === 'INACTIVE'
              ? 'INACTIVE'
              : 'UNREGISTERED'
            : null
        }
        roleLabel={ROLE_LABELS_ID[adminAccess.role]}
        activePermissionCount={activePermissionCount}
        onLoginSuccess={(user) => {
          setAdminUser(user);
          setAuthErrorFromUrl(null);
          setInactivityLockInfo(null);
          resetInactivityTimer();
          setSyncToastMessage(`Login Admin berhasil: ${user.displayName || user.email}`);
          setTimeout(() => setSyncToastMessage(null), 3500);
        }}
        onLogoutSuccess={() => {
          setAdminUser(null);
          setAuthErrorFromUrl(null);
          setActiveTab('kiosk');
          setSyncToastMessage('Anda telah logout dari sesi Admin Google.');
          setTimeout(() => setSyncToastMessage(null), 3000);
        }}
        onRefreshAccess={handleSyncAdminsFromCloud}
      />

      {/* Company Profile & Geofence Settings Modal */}
      <CompanyProfileModal
        isOpen={isCompanyModalOpen}
        onClose={() => {
          setIsCompanyModalOpen(false);
          setCompanyModalFocus('profile');
        }}
        companyProfile={companyProfile}
        onSave={handleSaveCompanyProfile}
        initialFocusSection={companyModalFocus}
      />

      {/* Global Worker Add & Edit Modal */}
      <WorkerFormModal
        isOpen={isWorkerModalOpen}
        onClose={() => setIsWorkerModalOpen(false)}
        workerToEdit={workerToEdit}
        onSaveWorker={handleSaveWorker}
        onDeleteWorker={handleDeleteWorker}
        roles={roles}
        departments={departments}
        supervisorGroups={supervisorGroups}
        allWorkers={workers}
        leaderNames={leaderNames}
        onAddNewRole={handleAddNewRole}
        onAddNewDept={handleAddNewDept}
        onAddNewSupervisorGroup={handleAddNewSupervisorGroup}
        onAddNewLeaderName={handleAddNewLeaderName}
        workersCount={workers.length}
      />

      {/* Global Delete Worker Confirmation Modal */}
      {workerToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl animate-scaleIn">
            <div className="flex items-center gap-3 mb-4">
              <div className="w-12 h-12 rounded-xl bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Konfirmasi Hapus Pekerja
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tindakan ini akan menghapus pekerja dari daftar proyek &amp; absensi.
                </p>
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 mb-5 flex items-center gap-3">
              {hasWorkerPhoto(workerToDelete.avatarUrl) && (
                <img
                  src={workerToDelete.avatarUrl}
                  alt={workerToDelete.name}
                  className="w-12 h-12 rounded-full object-cover border-2 border-red-500 shadow-xs bg-slate-200 shrink-0"
                />
              )}
              <div>
                <div className="font-bold text-slate-900 dark:text-white text-sm">
                  {workerToDelete.name}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Kode: <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">{workerToDelete.code}</span> • {workerToDelete.role}
                </div>
                <div className="text-[11px] text-slate-400">
                  Divisi: {workerToDelete.department}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setWorkerToDelete(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-xl transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteWorker}
                className="flex items-center gap-1.5 px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl shadow-md transition cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Ya, Hapus Sekarang</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* WhatsApp Late Notification Modal */}
      {whatsAppModalData && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 max-w-md w-full shadow-2xl animate-scaleIn">
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1 flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-emerald-600" />
              Kirim Notifikasi Keterlambatan ke WhatsApp
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mb-3">
              Teks peringatan resmi telah dibuat otomatis oleh sistem.
            </p>

            <div className="bg-slate-50 dark:bg-slate-800 p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs mb-3 space-y-1">
              <div>
                <strong>Penerima:</strong> {whatsAppModalData.worker.name} ({whatsAppModalData.worker.code})
              </div>
              {whatsAppModalData.worker.personalPhone && (
                <div>
                  <strong>Nomor Pribadi (WA):</strong> {whatsAppModalData.worker.personalPhone}
                </div>
              )}
              <div>
                <strong>Nomor Darurat:</strong> {whatsAppModalData.worker.emergencyContact || '-'}
              </div>
              <div className="text-amber-600 dark:text-amber-400 font-semibold">
                {whatsAppModalData.isNotCheckedIn
                  ? `Belum Absen ${formatDurationHoursMinutes(whatsAppModalData.lateMinutes)} (Dicek pukul ${whatsAppModalData.timeStr} WIB)`
                  : `Terlambat ${formatDurationHoursMinutes(whatsAppModalData.lateMinutes)} (Tiba ${whatsAppModalData.timeStr} WIB)`}
              </div>
            </div>

            <div className="mb-4">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Pesan Notifikasi
              </label>
              <textarea
                rows={4}
                readOnly
                value={whatsAppModalData.messageText}
                className="w-full text-xs p-3 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-200 font-sans"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setWhatsAppModalData(null)}
                className="px-4 py-2 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-lg hover:bg-slate-200 cursor-pointer"
              >
                Tutup
              </button>
              <a
                href={`https://wa.me/${whatsAppModalData.waPhone || ''}?text=${encodeURIComponent(whatsAppModalData.messageText)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setWhatsAppModalData(null)}
                className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-lg shadow-sm transition"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Buka WhatsApp Web / App
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal for Quick-Send from Daily Digest Due Banner */}
      {showDigestBannerConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="banner-digest-confirm-title"
          className="no-print fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h3
                    id="banner-digest-confirm-title"
                    className="text-base font-extrabold text-slate-900 dark:text-white"
                  >
                    Konfirmasi Kirim Email Ringkasan Kemarin
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Pastikan daftar penerima dan ringkasan sudah sesuai sebelum mengirim via Gmail.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowDigestBannerConfirm(false)}
                aria-label="Tutup dialog konfirmasi"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-2">
              <div>
                <span className="font-bold text-slate-500 dark:text-slate-400">Data Tanggal: </span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {yesterdayDigestReport.formattedDateId} ({yesterdayDateStr})
                </span>
              </div>
              <div>
                <span className="font-bold text-slate-500 dark:text-slate-400">Subjek: </span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {yesterdayComposedEmail.subject}
                </span>
              </div>
              <div>
                <span className="font-bold text-slate-500 dark:text-slate-400">
                  Penerima ({dailyDigestRecipients.length}):
                </span>
                <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-indigo-700 dark:text-indigo-300">
                  {dailyDigestRecipients.map((email) => (
                    <li key={email}>• {email}</li>
                  ))}
                </ul>
              </div>
              <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex flex-wrap gap-2">
                <span className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-bold">
                  {yesterdayDigestReport.absentWorkers.length} Belum Absen
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold">
                  {yesterdayDigestReport.lateWorkers.length} Terlambat
                </span>
                <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold">
                  {yesterdayDigestReport.onTimeWorkers.length} Tepat Waktu
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowDigestBannerConfirm(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSendingDailyDigest || dailyDigestRecipients.length === 0}
                onClick={() =>
                  void handleSendDailyDigestConfirmed(yesterdayDateStr, dailyDigestRecipients)
                }
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-md transition cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>
                  {isSendingDailyDigest ? 'Mengirim...' : 'Konfirmasi & Kirim Sekarang (Gmail)'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
