import React, { useEffect, useMemo, useState } from 'react';
import {
  Mail,
  Clock,
  Calendar,
  AlertTriangle,
  UserX,
  CheckCircle2,
  FileText,
  Send,
  Plus,
  Trash2,
  Copy,
  ExternalLink,
  BellRing,
  Settings2,
  History,
  ShieldCheck,
  X,
  RefreshCw,
  Check,
  Eye,
  Zap,
  Globe,
  Code2,
  KeyRound,
  ChevronDown,
  ChevronUp,
  Power,
} from 'lucide-react';
import {
  AdminAccount,
  AttendanceRecord,
  CompanyProfile,
  Worker,
  formatDurationHoursMinutes,
  normalizeAdminEmail,
} from '../utils/attendanceLogic';
import {
  AutoSendChannelMode,
  AutoSendEligibility,
  DailyDigestScheduleEvaluation,
  DailyEmailDigestConfig,
  DailyEmailDigestState,
  buildDailyEmailAppsScript,
  buildPreviousDayAttendanceDigest,
  composeDailyDigestEmail,
  getYesterdayDateStr,
  isValidHttpsWebhookUrl,
  parseEmailInputList,
  resolveDigestRecipients,
  sanitizeAutoSendCountdown,
  sanitizeScheduleTime,
} from '../utils/dailyEmailDigest';

interface DailyEmailDigestPanelProps {
  workers: Worker[];
  allRecords: AttendanceRecord[];
  adminAccounts: AdminAccount[];
  companyProfile: CompanyProfile;
  digestState: DailyEmailDigestState;
  scheduleEval: DailyDigestScheduleEvaluation;
  autoSendEligibility: AutoSendEligibility;
  hasGmailToken: boolean;
  autoSendCountdownSec: number | null;
  isSending: boolean;
  sendFeedback: { type: 'success' | 'error' | 'info'; message: string } | null;
  canManage: boolean;
  activeAdminEmail?: string | null;
  onUpdateConfig: (nextConfig: DailyEmailDigestConfig) => void;
  onSendDigestConfirmed: (reportDate: string, recipients: string[]) => Promise<void>;
  onRecordMailtoFallback: (reportDate: string, recipients: string[]) => void;
  onSnoozeToday: () => void;
  onClearSnoozeAndSentToday: () => void;
  onActivateGmailToken: () => Promise<void>;
  onEnableAutoSendConfirmed: (params: {
    mode: AutoSendChannelMode;
    countdownSeconds: number;
    webhookUrl: string;
  }) => Promise<void>;
  onDisableAutoSend: () => void;
  onCancelAutoSendCountdown: () => void;
  onTriggerAutoSendNow: () => void;
  onSendViaWebhookConfirmed: (
    reportDate: string,
    recipients: string[],
    action: 'SEND_NOW' | 'SYNC_SNAPSHOT'
  ) => Promise<void>;
}

const SCHEDULE_REASON_LABELS: Record<
  DailyDigestScheduleEvaluation['reason'],
  { label: string; tone: 'amber' | 'emerald' | 'slate' | 'indigo' }
> = {
  DUE_NOW: { label: 'Siap Dikirim Sekarang (Jadwal Harian Tercapai)', tone: 'amber' },
  ALREADY_SENT: { label: 'Sudah Terkirim untuk Data Kemarin', tone: 'emerald' },
  BEFORE_SCHEDULE_TIME: { label: 'Menunggu Jam Pengiriman Harian', tone: 'indigo' },
  SNOOZED_TODAY: { label: 'Ditunda untuk Hari Ini', tone: 'slate' },
  SKIPPED_SUNDAY: { label: 'Dilewati (Kemarin Hari Minggu)', tone: 'slate' },
  NO_ISSUES_TO_REPORT: { label: 'Tidak Ada Pekerja Belum Absen / Terlambat', tone: 'emerald' },
  NO_WORKERS: { label: 'Belum Ada Pekerja Terdaftar', tone: 'slate' },
  DISABLED: { label: 'Pengingat Otomatis Nonaktif', tone: 'slate' },
};

const CHANNEL_MODE_LABELS: Record<AutoSendChannelMode, string> = {
  GMAIL_APP: 'Otomatis via Gmail (Saat Aplikasi Terbuka)',
  WEBHOOK_24_7: 'Otomatis 24/7 via Google Apps Script Webhook',
  BOTH: 'Keduanya (Gmail di Aplikasi + Backup Webhook 24/7)',
};

export const DailyEmailDigestPanel: React.FC<DailyEmailDigestPanelProps> = ({
  workers,
  allRecords,
  adminAccounts,
  companyProfile,
  digestState,
  scheduleEval,
  autoSendEligibility,
  hasGmailToken,
  autoSendCountdownSec,
  isSending,
  sendFeedback,
  canManage,
  activeAdminEmail,
  onUpdateConfig,
  onSendDigestConfirmed,
  onRecordMailtoFallback,
  onSnoozeToday,
  onClearSnoozeAndSentToday,
  onActivateGmailToken,
  onEnableAutoSendConfirmed,
  onDisableAutoSend,
  onCancelAutoSendCountdown,
  onTriggerAutoSendNow,
  onSendViaWebhookConfirmed,
}) => {
  const yesterdayDate = getYesterdayDateStr();
  const [selectedReportDate, setSelectedReportDate] = useState<string>(yesterdayDate);
  const [newExtraEmail, setNewExtraEmail] = useState<string>('');
  const [emailInputError, setEmailInputError] = useState<string | null>(null);
  const [copiedPlainText, setCopiedPlainText] = useState<boolean>(false);
  const [copiedAppsScript, setCopiedAppsScript] = useState<boolean>(false);
  const [showConfirmModal, setShowConfirmModal] = useState<boolean>(false);
  const [showAutoSendAuthModal, setShowAutoSendAuthModal] = useState<boolean>(false);
  const [showWebhookConfirmModal, setShowWebhookConfirmModal] = useState<boolean>(false);
  const [showAppsScriptCode, setShowAppsScriptCode] = useState<boolean>(false);
  const [configSavedNotice, setConfigSavedNotice] = useState<boolean>(false);
  const [draftMode, setDraftMode] = useState<AutoSendChannelMode>(
    digestState.config.autoSendMode || 'GMAIL_APP'
  );
  const [draftCountdown, setDraftCountdown] = useState<number>(
    sanitizeAutoSendCountdown(digestState.config.autoSendCountdownSeconds)
  );
  const [draftWebhookUrl, setDraftWebhookUrl] = useState<string>(
    digestState.config.webhookUrl || ''
  );
  const [webhookInputError, setWebhookInputError] = useState<string | null>(null);

  const { config, history } = digestState;

  useEffect(() => {
    setDraftWebhookUrl(config.webhookUrl || '');
  }, [config.webhookUrl]);
  const activeAdmins = useMemo(() => adminAccounts.filter((a) => a.active), [adminAccounts]);

  const report = useMemo(
    () => buildPreviousDayAttendanceDigest(workers, allRecords, selectedReportDate),
    [workers, allRecords, selectedReportDate]
  );

  const recipients = useMemo(
    () => resolveDigestRecipients(config, adminAccounts, activeAdminEmail || undefined),
    [config, adminAccounts, activeAdminEmail]
  );

  const composedEmail = useMemo(
    () =>
      composeDailyDigestEmail({
        report,
        companyProfile,
        config,
        recipients,
      }),
    [report, companyProfile, config, recipients]
  );

  const generatedAppsScript = useMemo(
    () =>
      buildDailyEmailAppsScript({
        companyName: companyProfile.name || 'Perusahaan',
        recipients,
        scheduleTime: config.scheduleTime,
      }),
    [companyProfile.name, recipients, config.scheduleTime]
  );

  const isViewingYesterday = selectedReportDate === yesterdayDate;
  const statusMeta = SCHEDULE_REASON_LABELS[scheduleEval.reason];
  const currentAutoMode: AutoSendChannelMode = config.autoSendMode || 'GMAIL_APP';
  const hasValidWebhook = isValidHttpsWebhookUrl(config.webhookUrl);

  const notifySaved = () => {
    setConfigSavedNotice(true);
    window.setTimeout(() => setConfigSavedNotice(false), 2200);
  };

  const patchConfig = (partial: Partial<DailyEmailDigestConfig>) => {
    if (!canManage) return;
    onUpdateConfig({
      ...config,
      ...partial,
    });
    notifySaved();
  };

  const handleToggleAdminRecipient = (adminEmail: string) => {
    if (!canManage) return;
    const normalized = normalizeAdminEmail(adminEmail);
    const currentSelected = config.useCustomAdminSelection
      ? config.selectedAdminEmails.map(normalizeAdminEmail)
      : config.selectedAdminEmails.length > 0
      ? config.selectedAdminEmails.map(normalizeAdminEmail)
      : activeAdmins
          .filter((a) => a.role === 'SUPER_ADMIN' || a.role === 'HR_MANAGER')
          .map((a) => normalizeAdminEmail(a.email));

    const exists = currentSelected.includes(normalized);
    const nextSelected = exists
      ? currentSelected.filter((e) => e !== normalized)
      : [...currentSelected, normalized];

    patchConfig({
      useCustomAdminSelection: true,
      selectedAdminEmails: nextSelected,
    });
  };

  const handleAddExtraEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    const { valid, invalid } = parseEmailInputList(newExtraEmail);
    if (valid.length === 0) {
      setEmailInputError(
        invalid.length > 0
          ? `Format alamat email tidak valid: ${invalid.join(', ')}`
          : 'Masukkan minimal satu alamat email (contoh: direktur@perusahaan.com).'
      );
      return;
    }

    const existingSet = new Set(config.extraEmails.map(normalizeAdminEmail));
    const newlyAdded = valid.filter((email) => !existingSet.has(email));

    if (newlyAdded.length === 0) {
      setEmailInputError('Semua alamat email yang dimasukkan sudah ada dalam daftar penerima.');
      return;
    }

    setEmailInputError(
      invalid.length > 0
        ? `Berhasil ditambahkan (${newlyAdded.length}), namun format email berikut diabaikan: ${invalid.join(', ')}`
        : null
    );
    setNewExtraEmail('');
    patchConfig({ extraEmails: [...config.extraEmails, ...newlyAdded] });
  };

  const handleRemoveExtraEmail = (emailToRemove: string) => {
    if (!canManage) return;
    const target = normalizeAdminEmail(emailToRemove);
    patchConfig({
      extraEmails: config.extraEmails.filter((e) => normalizeAdminEmail(e) !== target),
    });
  };

  const handleCopySummary = async () => {
    try {
      await navigator.clipboard.writeText(
        `Subjek: ${composedEmail.subject}\n\n${composedEmail.plainTextBody}`
      );
      setCopiedPlainText(true);
      window.setTimeout(() => setCopiedPlainText(false), 2500);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const handleCopyAppsScript = async () => {
    try {
      await navigator.clipboard.writeText(generatedAppsScript);
      setCopiedAppsScript(true);
      window.setTimeout(() => setCopiedAppsScript(false), 2500);
    } catch {
      // Ignore
    }
  };

  const handleSaveWebhookUrl = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    const trimmed = draftWebhookUrl.trim();
    if (trimmed && !isValidHttpsWebhookUrl(trimmed)) {
      setWebhookInputError(
        'URL Webhook harus diawali https:// (contoh: https://script.google.com/macros/s/.../exec).'
      );
      return;
    }
    setWebhookInputError(null);
    patchConfig({ webhookUrl: trimmed });
  };

  const handleOpenEnableAutoSend = () => {
    setDraftMode(config.autoSendMode || 'GMAIL_APP');
    setDraftCountdown(sanitizeAutoSendCountdown(config.autoSendCountdownSeconds));
    setDraftWebhookUrl(config.webhookUrl || '');
    setWebhookInputError(null);
    setShowAutoSendAuthModal(true);
  };

  const handleConfirmAuthorizeAutoSend = async () => {
    const trimmedWebhook = draftWebhookUrl.trim();
    if (draftMode === 'WEBHOOK_24_7' && !isValidHttpsWebhookUrl(trimmedWebhook)) {
      setWebhookInputError(
        'Masukkan URL Webhook HTTPS (Google Apps Script /exec) yang valid untuk mode 24/7.'
      );
      return;
    }
    if (trimmedWebhook && !isValidHttpsWebhookUrl(trimmedWebhook)) {
      setWebhookInputError('Format URL Webhook tidak valid (wajib diawali https://).');
      return;
    }
    setShowAutoSendAuthModal(false);
    await onEnableAutoSendConfirmed({
      mode: draftMode,
      countdownSeconds: draftCountdown,
      webhookUrl: trimmedWebhook,
    });
  };

  const handleConfirmSendClick = async () => {
    setShowConfirmModal(false);
    await onSendDigestConfirmed(selectedReportDate, recipients);
  };

  const handleConfirmWebhookSendClick = async () => {
    setShowWebhookConfirmModal(false);
    await onSendViaWebhookConfirmed(selectedReportDate, recipients, 'SEND_NOW');
  };

  const effectiveSelectedAdminSet = useMemo(() => {
    if (config.useCustomAdminSelection) {
      return new Set(config.selectedAdminEmails.map(normalizeAdminEmail));
    }
    if (config.selectedAdminEmails.length > 0) {
      return new Set(config.selectedAdminEmails.map(normalizeAdminEmail));
    }
    return new Set(
      activeAdmins
        .filter((a) => a.role === 'SUPER_ADMIN' || a.role === 'HR_MANAGER')
        .map((a) => normalizeAdminEmail(a.email))
    );
  }, [config.useCustomAdminSelection, config.selectedAdminEmails, activeAdmins]);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-indigo-950 via-slate-900 to-indigo-900 rounded-2xl p-5 sm:p-6 text-white shadow-lg border border-indigo-800/60">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-indigo-500/30 text-indigo-100 border border-indigo-400/40 uppercase tracking-wider">
                <Mail className="w-3.5 h-3.5" />
                Notifikasi Email Otomatis Harian (H-1)
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-bold border ${
                  statusMeta.tone === 'amber'
                    ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                    : statusMeta.tone === 'emerald'
                    ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/50'
                    : statusMeta.tone === 'indigo'
                    ? 'bg-sky-500/20 text-sky-200 border-sky-400/40'
                    : 'bg-slate-700/60 text-slate-200 border-slate-500/40'
                }`}
              >
                <BellRing className="w-3 h-3" />
                {statusMeta.label}
              </span>
              {config.autoSendEnabled && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-[11px] font-bold bg-emerald-500/25 text-emerald-200 border border-emerald-400/50">
                  <Zap className="w-3 h-3" />
                  Kirim Otomatis AKTIF
                </span>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight">
              Ringkasan Pekerja Belum Absen &amp; Terlambat
            </h1>
            <p className="text-xs sm:text-sm text-indigo-200/90 max-w-2xl">
              Sistem merekap data kehadiran hari sebelumnya (<strong>{report.formattedDateId}</strong>) dan mengirim laporan ke email admin secara otomatis setiap hari pukul{' '}
              <span className="font-mono font-bold text-white">
                {sanitizeScheduleTime(config.scheduleTime)} WIB
              </span>{' '}
              melalui Gmail atau Webhook 24/7.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={isSending || recipients.length === 0}
              onClick={() => setShowConfirmModal(true)}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs sm:text-sm rounded-xl shadow-md transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isSending ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span>
                {isSending
                  ? 'Mengirim via Gmail...'
                  : isViewingYesterday
                  ? 'Kirim Ringkasan Kemarin (Gmail)'
                  : `Kirim Ringkasan ${selectedReportDate}`}
              </span>
            </button>

            {scheduleEval.isDue && (
              <button
                type="button"
                onClick={onSnoozeToday}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 bg-white/10 hover:bg-white/20 text-white font-semibold text-xs rounded-xl border border-white/20 transition cursor-pointer"
              >
                Tunda Hari Ini
              </button>
            )}
          </div>
        </div>

        {/* Live Auto-Send Countdown Strip */}
        {autoSendCountdownSec !== null && (
          <div
            role="alert"
            className="mt-4 px-4 py-3 rounded-xl bg-amber-500/20 border border-amber-400/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5 text-xs sm:text-sm font-bold text-amber-100">
              <Zap className="w-4 h-4 text-amber-300 animate-pulse shrink-0" />
              <span>
                Pengiriman email otomatis akan dijalankan dalam{' '}
                <span className="font-mono px-1.5 py-0.5 rounded bg-amber-400/30 text-white">
                  {autoSendCountdownSec} detik
                </span>{' '}
                ke {recipients.length} penerima ({recipients.join(', ')}).
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onTriggerAutoSendNow}
                className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-black cursor-pointer transition"
              >
                Kirim Sekarang
              </button>
              <button
                type="button"
                onClick={onCancelAutoSendCountdown}
                className="px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer transition"
              >
                Batalkan
              </button>
            </div>
          </div>
        )}

        {/* Status Feedback Bar */}
        {sendFeedback && (
          <div
            role="status"
            className={`mt-4 px-4 py-3 rounded-xl text-xs font-semibold flex items-center gap-2 border ${
              sendFeedback.type === 'success'
                ? 'bg-emerald-950/70 text-emerald-100 border-emerald-500/50'
                : sendFeedback.type === 'error'
                ? 'bg-red-950/70 text-red-100 border-red-500/50'
                : 'bg-sky-950/70 text-sky-100 border-sky-500/50'
            }`}
          >
            {sendFeedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
            )}
            <span>{sendFeedback.message}</span>
          </div>
        )}
      </div>

      {/* Auto-Send Control Center Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border-2 border-indigo-200 dark:border-indigo-900/70 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Zap className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                Pengiriman Otomatis ke Email (Auto-Send)
              </h2>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-black uppercase tracking-wide ${
                  config.autoSendEnabled
                    ? 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                {config.autoSendEnabled ? 'Aktif' : 'Nonaktif'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Jika diaktifkan, sistem otomatis mengirim ringkasan pekerja belum absen &amp; terlambat saat jam jadwal tiba — mendukung <strong>Gmail langsung di aplikasi</strong> maupun <strong>Webhook Google Apps Script 24/7</strong> (tetap terkirim meski aplikasi ditutup).
            </p>
          </div>

          {canManage && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {config.autoSendEnabled ? (
                <>
                  <button
                    type="button"
                    onClick={handleOpenEnableAutoSend}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold transition cursor-pointer"
                  >
                    <Settings2 className="w-3.5 h-3.5" />
                    <span>Ubah Mode Auto-Send</span>
                  </button>
                  <button
                    type="button"
                    onClick={onDisableAutoSend}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 dark:bg-red-950/50 dark:hover:bg-red-900/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800 text-xs font-bold transition cursor-pointer"
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>Matikan Auto-Send</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={recipients.length === 0}
                  onClick={handleOpenEnableAutoSend}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  <Zap className="w-3.5 h-3.5" />
                  <span>Aktifkan Kirim Otomatis ke Email</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Live Readiness Indicators */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* 1. Gmail Session Status */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100">
              <span className="flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-indigo-500" />
                Sesi Token Gmail
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  hasGmailToken
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                }`}
              >
                {hasGmailToken ? 'Siap Kirim' : 'Perlu Aktivasi'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {hasGmailToken
                ? 'Token Gmail aktif di memori browser — pengiriman otomatis via Gmail siap berjalan saat jadwal tiba.'
                : 'Token Gmail hilang setelah muat ulang halaman demi keamanan. Klik tombol di bawah untuk mengaktifkan sesi Gmail.'}
            </p>
            {!hasGmailToken && (
              <button
                type="button"
                onClick={() => void onActivateGmailToken()}
                className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer transition"
              >
                <KeyRound className="w-3 h-3" />
                <span>Aktifkan Token Gmail</span>
              </button>
            )}
          </div>

          {/* 2. Channel Mode & Authorization Info */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100">
              <span className="flex items-center gap-1.5">
                <Send className="w-3.5 h-3.5 text-emerald-500" />
                Saluran Otomatis
              </span>
              <span className="text-[10px] font-mono font-bold text-indigo-600 dark:text-indigo-400">
                Jeda {sanitizeAutoSendCountdown(config.autoSendCountdownSeconds)} dtk
              </span>
            </div>
            <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              {CHANNEL_MODE_LABELS[currentAutoMode]}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {config.autoSendAuthorizedBy
                ? `Diotorisasi oleh ${config.autoSendAuthorizedBy}`
                : 'Belum diotorisasi oleh admin.'}
            </p>
          </div>

          {/* 3. 24/7 Cloud Webhook Status */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100">
              <span className="flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-sky-500" />
                Webhook 24/7 (Apps Script)
              </span>
              <span
                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                  hasValidWebhook
                    ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                {hasValidWebhook ? 'Terpasang' : 'Opsional'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {hasValidWebhook
                ? `Terhubung! ${
                    config.webhookLastSyncedDate
                      ? `Snapshot terakhir: ${config.webhookLastSyncedDate}.`
                      : 'Siap mengirim otomatis 24/7.'
                  }`
                : 'Pasang Google Apps Script gratis agar email tetap terkirim otomatis setiap pagi meski browser/tablet ditutup.'}
            </p>
          </div>
        </div>

        {/* Auto-Send Need-Action Alert when enabled & due but missing token */}
        {config.autoSendEnabled &&
          scheduleEval.isDue &&
          autoSendEligibility.reason === 'NEEDS_GMAIL_TOKEN' && (
            <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
              <div className="flex items-start sm:items-center gap-2 text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
                <span>
                  Jadwal kirim otomatis sudah tiba, namun sesi token Gmail belum aktif di tab ini. Klik <strong>Aktifkan Token Gmail</strong> untuk langsung mengirim.
                </span>
              </div>
              <button
                type="button"
                onClick={() => void onActivateGmailToken()}
                className="px-3.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs shrink-0 cursor-pointer transition"
              >
                Aktifkan Token &amp; Kirim
              </button>
            </div>
          )}

        {/* 24/7 Webhook & Apps Script Setup Section */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              Pengiriman Otomatis 24/7 Saat Aplikasi Ditutup (Google Apps Script Webhook)
            </div>
            <button
              type="button"
              onClick={() => setShowAppsScriptCode((v) => !v)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-bold cursor-pointer transition"
            >
              <Code2 className="w-3.5 h-3.5 text-indigo-500" />
              <span>{showAppsScriptCode ? 'Sembunyikan Kode Script' : 'Lihat Kode Google Apps Script'}</span>
              {showAppsScriptCode ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          <form onSubmit={handleSaveWebhookUrl} className="flex flex-col sm:flex-row gap-2">
            <input
              type="url"
              value={draftWebhookUrl}
              disabled={!canManage}
              onChange={(e) => {
                setDraftWebhookUrl(e.target.value);
                if (webhookInputError) setWebhookInputError(null);
              }}
              placeholder="https://script.google.com/macros/s/.../exec"
              className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white"
            />
            {canManage && (
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white text-xs font-bold cursor-pointer transition shrink-0"
              >
                Simpan URL Webhook
              </button>
            )}
            {hasValidWebhook && (
              <>
                <button
                  type="button"
                  disabled={isSending}
                  onClick={() =>
                    void onSendViaWebhookConfirmed(selectedReportDate, recipients, 'SYNC_SNAPSHOT')
                  }
                  className="px-3 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 dark:bg-sky-950/60 dark:hover:bg-sky-900/60 text-sky-700 dark:text-sky-300 border border-sky-200 dark:border-sky-800 text-xs font-bold cursor-pointer transition shrink-0 disabled:opacity-50"
                >
                  Sinkronkan Data
                </button>
                <button
                  type="button"
                  disabled={isSending || recipients.length === 0}
                  onClick={() => setShowWebhookConfirmModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer transition shrink-0 disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Uji Kirim via Webhook</span>
                </button>
              </>
            )}
          </form>

          {webhookInputError && (
            <p className="text-[11px] text-red-600 dark:text-red-400 font-semibold">
              {webhookInputError}
            </p>
          )}

          {showAppsScriptCode && (
            <div className="p-4 rounded-xl bg-slate-950 text-slate-100 border border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-indigo-300">
                  Kode Google Apps Script Siap Pakai — Jadwal {sanitizeScheduleTime(config.scheduleTime)} WIB ({recipients.length} Penerima)
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyAppsScript}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold cursor-pointer transition"
                  >
                    {copiedAppsScript ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Kode Tersalin!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Salin Kode Script</span>
                      </>
                    )}
                  </button>
                  <a
                    href="https://script.google.com/home/start"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Buka Apps Script</span>
                  </a>
                </div>
              </div>
              <ol className="text-[11px] text-slate-300 space-y-1 list-decimal list-inside">
                <li>Klik <strong>Buka Apps Script</strong> → buat <strong>New Project</strong> → tempel seluruh kode di bawah.</li>
                <li>Klik <strong>Deploy → New deployment → Web app</strong> (Execute as: <em>Me</em>, Who has access: <em>Anyone</em>), lalu salin URL <code>.../exec</code> ke kolom di atas.</li>
                <li>Pilih fungsi <code>setupJadwalHarianOtomatis</code> di toolbar Apps Script lalu klik <strong>Run</strong> (setujui izin Gmail 1x saja).</li>
                <li>Selesai! Server Google akan mengirim email ringkasan otomatis setiap hari pukul <strong>{sanitizeScheduleTime(config.scheduleTime)} WIB</strong> bahkan saat semua perangkat dimatikan.</li>
              </ol>
              <pre className="p-3 rounded-lg bg-slate-900 border border-slate-800 text-[11px] font-mono text-emerald-300 overflow-x-auto max-h-64">
                {generatedAppsScript}
              </pre>
            </div>
          )}
        </div>
      </div>

      {/* Report Date Selector & KPI Cards */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Calendar className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Ringkasan Data Presensi:{' '}
              <span className="text-indigo-600 dark:text-indigo-400">
                {report.formattedDateId}
              </span>
              {isViewingYesterday && (
                <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                  Kemarin (H-1)
                </span>
              )}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Otomatis menganalisis seluruh {report.totalWorkers} pekerja aktif terdaftar pada tanggal tersebut.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="digest-report-date" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Tanggal Data:
            </label>
            <input
              id="digest-report-date"
              type="date"
              value={selectedReportDate}
              onChange={(e) => {
                if (e.target.value) setSelectedReportDate(e.target.value);
              }}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
            />
            {!isViewingYesterday && (
              <button
                type="button"
                onClick={() => setSelectedReportDate(yesterdayDate)}
                className="px-2.5 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold transition cursor-pointer"
              >
                Kembali ke Kemarin
              </button>
            )}
          </div>
        </div>

        {/* 4 Summary Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60">
            <div className="flex items-center justify-between text-red-700 dark:text-red-300 mb-1">
              <span className="text-xs font-bold">Belum Absen / Alpa</span>
              <UserX className="w-4 h-4" />
            </div>
            <div className="text-2xl sm:text-3xl font-black text-red-700 dark:text-red-400" data-testid="digest-absent-count">
              {report.absentWorkers.length}
            </div>
            <div className="text-[11px] text-red-600/80 dark:text-red-300/70 mt-0.5">
              Tanpa catatan masuk / izin
            </div>
          </div>

          <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60">
            <div className="flex items-center justify-between text-amber-700 dark:text-amber-300 mb-1">
              <span className="text-xs font-bold">Terlambat</span>
              <Clock className="w-4 h-4" />
            </div>
            <div className="text-2xl sm:text-3xl font-black text-amber-700 dark:text-amber-400" data-testid="digest-late-count">
              {report.lateWorkers.length}
            </div>
            <div className="text-[11px] text-amber-700/80 dark:text-amber-300/70 mt-0.5">
              Melewati jam masuk &amp; toleransi
            </div>
          </div>

          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60">
            <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-300 mb-1">
              <span className="text-xs font-bold">Hadir Tepat Waktu</span>
              <CheckCircle2 className="w-4 h-4" />
            </div>
            <div className="text-2xl sm:text-3xl font-black text-emerald-700 dark:text-emerald-400" data-testid="digest-ontime-count">
              {report.onTimeWorkers.length}
            </div>
            <div className="text-[11px] text-emerald-700/80 dark:text-emerald-300/70 mt-0.5">
              Scan masuk sesuai jadwal
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between text-slate-700 dark:text-slate-300 mb-1">
              <span className="text-xs font-bold">Izin / Sakit / Cuti</span>
              <FileText className="w-4 h-4" />
            </div>
            <div className="text-2xl sm:text-3xl font-black text-slate-800 dark:text-slate-100" data-testid="digest-excused-count">
              {report.excusedWorkers.length}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              Tidak dihitung belum absen
            </div>
          </div>
        </div>
      </div>

      {/* Main 2-Column Workspace: Left = Tables & Preview, Right = Schedule & Recipients */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Column: Breakdown Tables & Email Preview */}
        <div className="xl:col-span-7 space-y-6">
          {/* Absent Workers List */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-red-50/60 dark:bg-red-950/20">
              <div className="flex items-center gap-2">
                <UserX className="w-4 h-4 text-red-600 dark:text-red-400" />
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  1. Daftar Pekerja Belum Absen ({report.absentWorkers.length})
                </h3>
              </div>
              {!config.includeAbsent && (
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Disembunyikan di email
                </span>
              )}
            </div>

            {report.absentWorkers.length === 0 ? (
              <div className="p-6 text-center text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                Semua pekerja terdaftar telah melakukan absensi atau memiliki keterangan resmi pada tanggal ini.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <th className="py-2.5 px-4 font-bold">No</th>
                      <th className="py-2.5 px-4 font-bold">Nama Pekerja</th>
                      <th className="py-2.5 px-4 font-bold">Kode</th>
                      <th className="py-2.5 px-4 font-bold">Divisi</th>
                      <th className="py-2.5 px-4 font-bold">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {report.absentWorkers.map((worker, idx) => (
                      <tr key={worker.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 text-slate-500">{idx + 1}</td>
                        <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-white">
                          {worker.name}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-indigo-600 dark:text-indigo-400 font-semibold">
                          {worker.code}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                          {worker.department}
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="inline-flex px-2 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-bold text-[11px]">
                            Belum Absen
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Late Workers List */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-amber-50/60 dark:bg-amber-950/20">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  2. Daftar Pekerja Terlambat ({report.lateWorkers.length})
                </h3>
              </div>
              {!config.includeLate && (
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  Disembunyikan di email
                </span>
              )}
            </div>

            {report.lateWorkers.length === 0 ? (
              <div className="p-6 text-center text-xs text-emerald-700 dark:text-emerald-400 font-semibold">
                Tidak ada pekerja yang terlambat pada tanggal ini.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                      <th className="py-2.5 px-4 font-bold">No</th>
                      <th className="py-2.5 px-4 font-bold">Nama Pekerja</th>
                      <th className="py-2.5 px-4 font-bold">Kode</th>
                      <th className="py-2.5 px-4 font-bold">Divisi</th>
                      <th className="py-2.5 px-4 font-bold">Jam Masuk</th>
                      <th className="py-2.5 px-4 font-bold">Keterlambatan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {report.lateWorkers.map((entry, idx) => (
                      <tr key={entry.worker.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-4 text-slate-500">{idx + 1}</td>
                        <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-white">
                          {entry.worker.name}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-indigo-600 dark:text-indigo-400 font-semibold">
                          {entry.worker.code}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                          {entry.worker.department}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {(entry.record.checkInTime || '-').substring(0, 5)} WIB
                        </td>
                        <td className="py-2.5 px-4">
                          <span className="inline-flex px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold text-[11px]">
                            +{formatDurationHoursMinutes(entry.lateMinutes)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Safe JSX Email Preview & Alternatives */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Eye className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                Pratinjau Isi Email Ringkasan
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer"
                >
                  {copiedPlainText ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      <span>Tersalin!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Salin Teks</span>
                    </>
                  )}
                </button>
                <a
                  href={composedEmail.mailtoUrl}
                  onClick={() => onRecordMailtoFallback(selectedReportDate, recipients)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold border border-indigo-200 dark:border-indigo-800 transition"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Buka Aplikasi Email (Mailto)</span>
                </a>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
              <div>
                <span className="font-bold text-slate-500 dark:text-slate-400">Kepada: </span>
                <span className="font-mono text-slate-800 dark:text-slate-200">
                  {recipients.length > 0 ? recipients.join(', ') : '(Belum ada alamat email penerima)'}
                </span>
              </div>
              <div>
                <span className="font-bold text-slate-500 dark:text-slate-400">Subjek: </span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {composedEmail.subject}
                </span>
              </div>
              <pre className="mt-2 p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-wrap font-sans max-h-60 overflow-y-auto">
                {composedEmail.plainTextBody}
              </pre>
            </div>
          </div>
        </div>

        {/* Right Column: Schedule Config, Admin Recipients, Delivery History */}
        <div className="xl:col-span-5 space-y-6">
          {/* Automatic Schedule Settings */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                Pengaturan Jadwal Harian
              </h3>
              {configSavedNotice && (
                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Tersimpan
                </span>
              )}
            </div>

            {!canManage && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] text-amber-800 dark:text-amber-300">
                Mode baca saja. Hanya Super Admin / HR Manager yang dapat mengubah jadwal otomatis dan daftar penerima.
              </div>
            )}

            {/* Enable Toggle */}
            <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 cursor-pointer">
              <div>
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Aktifkan Jadwal Notifikasi Harian
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  Mengecek data presensi kemarin (H-1) setiap hari sesuai jam jadwal.
                </div>
              </div>
              <input
                type="checkbox"
                checked={config.enabled}
                disabled={!canManage}
                onChange={(e) => patchConfig({ enabled: e.target.checked })}
                className="w-4 h-4 accent-indigo-600 cursor-pointer"
              />
            </label>

            {/* Schedule Time */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="digest-schedule-time"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Jam Pengiriman Harian (WIB)
                </label>
                <input
                  id="digest-schedule-time"
                  type="time"
                  value={sanitizeScheduleTime(config.scheduleTime)}
                  disabled={!canManage}
                  onChange={(e) =>
                    patchConfig({ scheduleTime: sanitizeScheduleTime(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono font-bold text-slate-900 dark:text-white"
                />
              </div>

              <div className="flex flex-col justify-end">
                <div className="p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 text-[11px] text-indigo-800 dark:text-indigo-200">
                  <strong>Status Terakhir:</strong>{' '}
                  {config.lastSentReportDate
                    ? `Terkirim untuk data ${config.lastSentReportDate}`
                    : 'Belum pernah dikirim'}
                </div>
              </div>
            </div>

            {/* Content & Rule Checkboxes */}
            <div className="space-y-2 pt-1">
              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.includeAbsent}
                  disabled={!canManage}
                  onChange={(e) => patchConfig({ includeAbsent: e.target.checked })}
                  className="w-4 h-4 accent-indigo-600"
                />
                <span>Sertakan daftar pekerja <strong>Belum Absen</strong></span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.includeLate}
                  disabled={!canManage}
                  onChange={(e) => patchConfig({ includeLate: e.target.checked })}
                  className="w-4 h-4 accent-indigo-600"
                />
                <span>Sertakan daftar pekerja <strong>Terlambat</strong> beserta durasinya</span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.skipSundays}
                  disabled={!canManage}
                  onChange={(e) => patchConfig({ skipSundays: e.target.checked })}
                  className="w-4 h-4 accent-indigo-600"
                />
                <span>Lewati otomatis jika data kemarin adalah <strong>Hari Minggu</strong></span>
              </label>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.skipWhenZeroIssues}
                  disabled={!canManage}
                  onChange={(e) => patchConfig({ skipWhenZeroIssues: e.target.checked })}
                  className="w-4 h-4 accent-indigo-600"
                />
                <span>Hanya kirim jika ada pekerja belum absen atau terlambat</span>
              </label>
            </div>

            {(config.lastSentReportDate === yesterdayDate ||
              config.lastSnoozedForDate === yesterdayDate) &&
              canManage && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400">
                    Ingin memicu ulang status notifikasi untuk data kemarin?
                  </span>
                  <button
                    type="button"
                    onClick={onClearSnoozeAndSentToday}
                    className="font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
                  >
                    Reset Status Hari Ini
                  </button>
                </div>
              )}
          </div>

          {/* Recipients Management: Any Custom Email + Registered Admins */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  Penerima Email Laporan Otomatis ({recipients.length})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Anda dapat memasukkan alamat email siapa saja (Direktur, HRD, Mandor, Klien) maupun memilih akun admin terdaftar.
                </p>
              </div>
            </div>

            {/* Custom Any-Email Input (Front & Center, Supports Multiple Comma-Separated Emails) */}
            <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/70 space-y-2.5">
              <div className="text-xs font-extrabold text-indigo-950 dark:text-indigo-100">
                Masukkan Email Penerima Bebas (Bisa Lebih dari Satu)
              </div>

              {canManage && (
                <form onSubmit={handleAddExtraEmail} className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newExtraEmail}
                    onChange={(e) => {
                      setNewExtraEmail(e.target.value);
                      if (emailInputError) setEmailInputError(null);
                    }}
                    placeholder="email1@gmail.com, bos@perusahaan.com"
                    className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center justify-center gap-1 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Tambah Email
                  </button>
                </form>
              )}

              <p className="text-[11px] text-indigo-800/80 dark:text-indigo-300/80">
                Pisahkan dengan koma (<code>,</code>) atau spasi untuk menambahkan beberapa email sekaligus.
              </p>

              {emailInputError && (
                <p className="text-[11px] text-red-600 dark:text-red-400 font-semibold">
                  {emailInputError}
                </p>
              )}

              {config.extraEmails.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {config.extraEmails.map((email) => (
                    <span
                      key={email}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-700 text-[11px] font-mono text-slate-800 dark:text-slate-100 shadow-2xs"
                    >
                      <span>{email}</span>
                      {canManage && (
                        <button
                          type="button"
                          onClick={() => handleRemoveExtraEmail(email)}
                          aria-label={`Hapus ${email}`}
                          className="text-slate-400 hover:text-red-500 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Registered Admin Checkboxes */}
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Akun Admin Terdaftar (Centang yang Ingin Ikut Menerima)
              </div>
              {activeAdmins.map((acc) => {
                const norm = normalizeAdminEmail(acc.email);
                const checked = effectiveSelectedAdminSet.has(norm);
                return (
                  <label
                    key={acc.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={!canManage}
                        onChange={() => handleToggleAdminRecipient(acc.email)}
                        className="w-4 h-4 accent-indigo-600 shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white truncate">
                          {acc.name}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          {acc.email}
                        </div>
                      </div>
                    </div>
                    <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold shrink-0">
                      {acc.role}
                    </span>
                  </label>
                );
              })}
            </div>

            {/* Final Active Recipient Summary */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
              <strong>Total Tujuan Aktif ({recipients.length}):</strong>{' '}
              {recipients.length > 0 ? (
                <span className="font-mono text-emerald-700 dark:text-emerald-400">
                  {recipients.join(', ')}
                </span>
              ) : (
                <span className="text-amber-600 dark:text-amber-400 font-semibold">
                  Belum ada penerima dipilih. Masukkan minimal satu email di atas.
                </span>
              )}
            </div>
          </div>

          {/* Delivery History Log */}
          <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <History className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                Riwayat Pengiriman Email ({history.length})
              </h3>
            </div>

            {history.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada riwayat pengiriman email ringkasan harian.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                {history.map((log) => (
                  <div key={log.id} className="p-3.5 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">
                        Data {log.reportDate}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          log.status === 'SENT'
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : log.status === 'PARTIAL'
                            ? 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                            : 'bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                        }`}
                      >
                        {log.status === 'SENT'
                          ? log.method === 'MAILTO_FALLBACK'
                            ? 'Mailto Dibuka'
                            : log.method === 'GMAIL_AUTO'
                            ? 'Otomatis (Gmail)'
                            : log.method === 'WEBHOOK_AUTO'
                            ? 'Otomatis 24/7 (Webhook)'
                            : 'Terkirim (Gmail)'
                          : log.status === 'PARTIAL'
                          ? 'Sebagian Terkirim'
                          : 'Gagal'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      Belum Absen: <strong>{log.absentCount}</strong> • Terlambat:{' '}
                      <strong>{log.lateCount}</strong> • Tepat Waktu:{' '}
                      <strong>{log.onTimeCount}</strong>
                    </div>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                      Ke: {log.recipients.join(', ')}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {new Date(log.sentAt).toLocaleString('id-ID')} • Oleh {log.sentBy}
                    </div>
                    {log.errorMessage && (
                      <div className="text-[11px] text-red-600 dark:text-red-400">
                        {log.errorMessage}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 1. Explicit Authorization Modal for Enabling Automatic Email Sending */}
      {showAutoSendAuthModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="authorize-auto-send-title"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Zap className="w-5 h-5" />
                </div>
                <div>
                  <h3
                    id="authorize-auto-send-title"
                    className="text-base font-extrabold text-slate-900 dark:text-white"
                  >
                    Otorisasi Pengiriman Email Otomatis
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Pilih metode pengiriman otomatis dan konfirmasi izin pengiriman email atas nama Anda.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAutoSendAuthModal(false)}
                aria-label="Tutup dialog otorisasi"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Pilih Saluran Pengiriman Otomatis
                </label>
                <div className="space-y-2">
                  {(['GMAIL_APP', 'WEBHOOK_24_7', 'BOTH'] as AutoSendChannelMode[]).map((mode) => (
                    <label
                      key={mode}
                      className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                        draftMode === mode
                          ? 'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-400 dark:border-indigo-600'
                          : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <input
                        type="radio"
                        name="auto-send-mode"
                        checked={draftMode === mode}
                        onChange={() => {
                          setDraftMode(mode);
                          setWebhookInputError(null);
                        }}
                        className="mt-0.5 accent-indigo-600"
                      />
                      <div>
                        <div className="font-bold text-slate-900 dark:text-white">
                          {CHANNEL_MODE_LABELS[mode]}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {mode === 'GMAIL_APP'
                            ? 'Mengirim otomatis langsung lewat Gmail API dengan hitung mundur pembatalan saat jadwal harian tiba.'
                            : mode === 'WEBHOOK_24_7'
                            ? 'Mengirim lewat Google Apps Script Webhook (tetap terkirim otomatis setiap hari meski aplikasi ditutup).'
                            : 'Menggunakan Gmail API saat aplikasi terbuka dan sinkron otomatis ke Webhook 24/7 sebagai cadangan.'}
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {(draftMode === 'WEBHOOK_24_7' || draftMode === 'BOTH') && (
                <div>
                  <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                    URL Webhook HTTPS (Google Apps Script /exec)
                  </label>
                  <input
                    type="url"
                    value={draftWebhookUrl}
                    onChange={(e) => {
                      setDraftWebhookUrl(e.target.value);
                      if (webhookInputError) setWebhookInputError(null);
                    }}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-mono text-slate-900 dark:text-white"
                  />
                  {webhookInputError && (
                    <p className="text-[11px] text-red-600 dark:text-red-400 mt-1 font-semibold">
                      {webhookInputError}
                    </p>
                  )}
                </div>
              )}

              <div>
                <label
                  htmlFor="auto-send-countdown-select"
                  className="block font-bold text-slate-700 dark:text-slate-300 mb-1"
                >
                  Jeda Hitung Mundur Pembatalan Sebelum Kirim
                </label>
                <select
                  id="auto-send-countdown-select"
                  value={draftCountdown}
                  onChange={(e) => setDraftCountdown(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-900 dark:text-white"
                >
                  <option value={5}>5 detik</option>
                  <option value={10}>10 detik (Disarankan)</option>
                  <option value={15}>15 detik</option>
                  <option value={30}>30 detik</option>
                </select>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1">
                <div>
                  <strong>Jadwal Harian:</strong> Setiap hari pukul{' '}
                  <span className="font-mono">{sanitizeScheduleTime(config.scheduleTime)} WIB</span>
                </div>
                <div>
                  <strong>Penerima ({recipients.length}):</strong>{' '}
                  <span className="font-mono text-indigo-700 dark:text-indigo-300">
                    {recipients.join(', ')}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowAutoSendAuthModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={recipients.length === 0}
                onClick={() => void handleConfirmAuthorizeAutoSend()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-md transition cursor-pointer disabled:opacity-50"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>Setujui &amp; Aktifkan Kirim Otomatis</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Explicit Confirmation Modal Before Manual Gmail Send */}
      {showConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-digest-email-title"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-indigo-100 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                  <Mail className="w-5 h-5" />
                </div>
                <div>
                  <h3
                    id="confirm-digest-email-title"
                    className="text-base font-extrabold text-slate-900 dark:text-white"
                  >
                    Konfirmasi Pengiriman Email Harian
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Email akan dikirim nyata melalui akun Gmail Google Workspace Anda.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                aria-label="Tutup dialog konfirmasi"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-2">
              <div>
                <span className="font-bold text-slate-500 dark:text-slate-400">Tanggal Data: </span>
                <span className="font-bold text-slate-900 dark:text-white">
                  {report.formattedDateId} ({report.reportDate})
                </span>
              </div>
              <div>
                <span className="font-bold text-slate-500 dark:text-slate-400">Subjek: </span>
                <span className="font-semibold text-slate-900 dark:text-white">
                  {composedEmail.subject}
                </span>
              </div>
              <div>
                <span className="font-bold text-slate-500 dark:text-slate-400">
                  Penerima ({recipients.length}):
                </span>
                <ul className="mt-1 space-y-0.5 font-mono text-[11px] text-indigo-700 dark:text-indigo-300">
                  {recipients.map((email) => (
                    <li key={email}>• {email}</li>
                  ))}
                </ul>
              </div>
              <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex flex-wrap gap-2">
                <span className="px-2 py-0.5 rounded bg-red-100 dark:bg-red-950/60 text-red-700 dark:text-red-300 font-bold">
                  {report.absentWorkers.length} Belum Absen
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-bold">
                  {report.lateWorkers.length} Terlambat
                </span>
                <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-bold">
                  {report.onTimeWorkers.length} Tepat Waktu
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSending || recipients.length === 0}
                onClick={handleConfirmSendClick}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold shadow-md transition cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Konfirmasi &amp; Kirim Sekarang (Gmail)</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. Explicit Confirmation Modal Before Test Webhook Send */}
      {showWebhookConfirmModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-webhook-send-title"
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl bg-sky-100 dark:bg-sky-950/60 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                  <Globe className="w-5 h-5" />
                </div>
                <div>
                  <h3
                    id="confirm-webhook-send-title"
                    className="text-base font-extrabold text-slate-900 dark:text-white"
                  >
                    Konfirmasi Uji Kirim via Webhook 24/7
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Webhook Google Apps Script akan langsung mengirim email ke seluruh penerima terdaftar.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowWebhookConfirmModal(false)}
                aria-label="Tutup dialog konfirmasi webhook"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs space-y-1.5">
              <div className="break-all">
                <strong>Webhook:</strong> <span className="font-mono">{config.webhookUrl}</span>
              </div>
              <div>
                <strong>Data Tanggal:</strong> {report.formattedDateId}
              </div>
              <div>
                <strong>Penerima ({recipients.length}):</strong>{' '}
                <span className="font-mono text-indigo-700 dark:text-indigo-300">
                  {recipients.join(', ')}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setShowWebhookConfirmModal(false)}
                className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={isSending}
                onClick={handleConfirmWebhookSendClick}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold shadow-md transition cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Kirim via Webhook Sekarang</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
