import React, { useState } from 'react';
import {
  ShieldCheck,
  LogOut,
  RefreshCw,
  Lock,
  LayoutDashboard,
  Database,
  Calculator,
  AlertTriangle,
  ArrowLeft,
  X,
  CheckCircle2,
  ScanLine,
} from 'lucide-react';
import {
  AuthUser,
  signInWithGoogleOAuth,
  logoutAdminSession,
  formatAuthError,
} from '../lib/apiClient';
import { hasWorkerPhoto } from '../utils/attendanceLogic';
import { AutoLogoutSummary } from '../utils/inactivityHelper';

interface AdminLoginPortalProps {
  adminUser: AuthUser | null;
  variant?: 'card' | 'modal';
  isOpen?: boolean;
  onClose?: () => void;
  onLoginSuccess?: (user: AuthUser) => void;
  onLogoutSuccess?: () => void;
  onBackToKiosk?: () => void;
  onRefreshAccess?: () => Promise<void>;
  targetSectionLabel?: string;
  accessDeniedReason?: 'UNREGISTERED' | 'INACTIVE' | null;
  roleLabel?: string;
  activePermissionCount?: number;
  inactivityLockInfo?: AutoLogoutSummary | null;
  externalError?: string | null;
}

const GoogleLogoIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg className={className} viewBox="0 0 48 48" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);

export const AdminLoginPortal: React.FC<AdminLoginPortalProps> = ({
  adminUser,
  variant = 'card',
  isOpen = true,
  onClose,
  onLoginSuccess,
  onLogoutSuccess,
  onBackToKiosk,
  onRefreshAccess,
  targetSectionLabel,
  accessDeniedReason = null,
  roleLabel = 'Super Admin',
  activePermissionCount = 7,
  inactivityLockInfo = null,
  externalError = null,
}) => {
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (variant === 'modal' && !isOpen) return null;

  const displayedError = errorMsg || externalError;

  const handleGoogleLogin = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const user = await signInWithGoogleOAuth();
      if (onLoginSuccess) onLoginSuccess(user);
      if (variant === 'modal' && onClose) onClose();
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleLogout = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await logoutAdminSession();
      if (onLogoutSuccess) onLogoutSuccess();
      if (variant === 'modal' && onClose) onClose();
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshAccessClick = async () => {
    if (!onRefreshAccess) return;
    setRefreshing(true);
    setErrorMsg(null);
    try {
      await onRefreshAccess();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat ulang status admin dari server.');
    } finally {
      setRefreshing(false);
    }
  };

  const content = (
    <div
      className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden ${
        variant === 'modal' ? 'max-w-md w-full animate-scaleIn' : 'max-w-xl w-full mx-auto my-6'
      }`}
    >
      {/* Top Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 px-6 py-5 text-white relative">
        {variant === 'modal' && onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal login admin"
            className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}

        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0">
            {adminUser ? (
              <ShieldCheck className="w-6 h-6 text-emerald-400" />
            ) : (
              <Lock className="w-6 h-6 text-amber-300" />
            )}
          </div>
          <div>
            <span className="inline-block px-2 py-0.5 rounded text-[10px] font-bold tracking-wider bg-indigo-500/30 text-indigo-200 border border-indigo-400/30 uppercase">
              {adminUser ? 'Sesi Administrator Aktif' : 'Google OAuth 2.0 • Neon Postgres'}
            </span>
            <h2 className="text-lg font-extrabold text-white mt-0.5">
              {adminUser ? 'Profil Admin Terhubung' : 'Tempat Login Admin'}
            </h2>
          </div>
        </div>
      </div>

      <div className="p-6 space-y-5">
        {!adminUser && inactivityLockInfo && (
          <div
            role="status"
            className="p-3.5 bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 rounded-xl text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5"
          >
            <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">{inactivityLockInfo.title}</div>
              <p className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5 leading-relaxed">
                {inactivityLockInfo.description}
              </p>
            </div>
          </div>
        )}

        {displayedError && (
          <div
            role="alert"
            className="p-3.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-700 dark:text-red-300 flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
            <span>{displayedError}</span>
          </div>
        )}

        {adminUser ? (
          <div className="space-y-4">
            {accessDeniedReason && (
              <div className="p-3.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-800 dark:text-red-300 space-y-2">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
                  <span>
                    {accessDeniedReason === 'INACTIVE'
                      ? 'Akun Admin Dinonaktifkan'
                      : 'Akses Ditolak: Akun Google Anda tidak terdaftar sebagai Admin'}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  {accessDeniedReason === 'INACTIVE'
                    ? `Akses admin untuk ${adminUser.email} sedang dinonaktifkan oleh Super Admin.`
                    : `Email ${adminUser.email} tidak ada di daftar ADMIN_EMAILS maupun tabel admins Neon Postgres.`}
                </p>
                {onRefreshAccess && (
                  <button
                    type="button"
                    disabled={refreshing}
                    onClick={handleRefreshAccessClick}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-900 hover:bg-red-100/70 dark:hover:bg-red-900/40 text-red-700 dark:text-red-200 border border-red-300 dark:border-red-700 rounded-lg text-[11px] font-bold transition cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                    <span>{refreshing ? 'Memeriksa Server...' : 'Cek Ulang Status Admin'}</span>
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center gap-3.5 p-4 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200 dark:border-slate-700">
              {hasWorkerPhoto(adminUser.photoURL) && (
                <img
                  src={adminUser.photoURL || ''}
                  alt={adminUser.displayName || 'Admin Google'}
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                  className="w-14 h-14 rounded-full object-cover border-2 border-indigo-500 bg-slate-200 shrink-0"
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                  {adminUser.displayName || 'Administrator'}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                  {adminUser.email}
                </div>
                {!accessDeniedReason && (
                  <div className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    <CheckCircle2 className="w-3 h-3" />
                    {roleLabel} • {activePermissionCount}/7 Izin Aktif
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleLogin}
                className="flex items-center justify-center gap-2 px-4 py-2.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 rounded-xl text-xs font-bold transition cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Ganti Akun Google</span>
              </button>

              <button
                type="button"
                disabled={loading}
                onClick={handleLogout}
                className="flex items-center justify-center gap-2 px-4 py-2.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold shadow-xs transition cursor-pointer disabled:opacity-50"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Logout Admin</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              {targetSectionLabel ? (
                <>
                  Area <strong>{targetSectionLabel}</strong> dikunci untuk keamanan. Silakan masuk menggunakan <strong>Akun Google</strong> Admin / Petugas terdaftar untuk membuka akses Kios Scan QR dan manajemen presensi.
                </>
              ) : (
                <>
                  Masuk menggunakan <strong>Akun Google</strong> resmi Anda untuk membuka Terminal Kios Scan QR &amp; Biometrik, dashboard kehadiran, data pekerja, cetak ID card, laporan presensi, dan pusat database.
                </>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5 text-[11px]">
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold">
                <ScanLine className="w-4 h-4 text-indigo-500 shrink-0" />
                <span>Kios Scan QR &amp; Biometrik</span>
              </div>
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold">
                <LayoutDashboard className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Dashboard &amp; Data Pekerja</span>
              </div>
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold">
                <Calculator className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Laporan &amp; Cetak PDF</span>
              </div>
              <div className="flex items-center gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold">
                <Database className="w-4 h-4 text-blue-500 shrink-0" />
                <span>Neon Postgres &amp; Backup</span>
              </div>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleLogin}
              className="w-full flex items-center justify-center gap-3 px-5 py-3 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-white border-2 border-slate-300 dark:border-slate-600 hover:border-indigo-500 dark:hover:border-indigo-400 rounded-xl text-sm font-bold shadow-sm transition cursor-pointer disabled:opacity-50"
            >
              <GoogleLogoIcon className="w-5 h-5" />
              <span>{loading ? 'Menghubungkan ke Google...' : 'Masuk dengan Akun Google'}</span>
            </button>

            <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                <span>Seluruh area termasuk Terminal Kios Scan QR dikunci sampai Anda login.</span>
              </span>
              {onBackToKiosk && (
                <button
                  type="button"
                  onClick={onBackToKiosk}
                  className="inline-flex items-center gap-1 font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer shrink-0 ml-2"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Ke Kios Scan</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  if (variant === 'modal') {
    return (
      <div className="no-print fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
        {content}
      </div>
    );
  }

  return content;
};
