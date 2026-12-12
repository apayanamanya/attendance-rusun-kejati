import React, { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import {
  ShieldCheck,
  UserCheck,
  Check,
  X,
  Users,
  Plus,
  Trash2,
  Edit,
  Briefcase,
  Building2,
  Upload,
  Download,
  CloudDownload,
  UserCog,
  Mail,
  Sliders,
  AlertTriangle,
  CheckCircle2,
  Lock,
  Send,
  Copy,
  RefreshCw,
  Info,
} from 'lucide-react';
import {
  AppUserRole,
  RolePermission,
  Worker,
  AdminAccount,
  hasWorkerPhoto,
  parseWorkersFromSheetRows,
  canModifyAdminAccount,
  normalizeAdminEmail,
  buildAdminInviteEmail,
  isOwnerSuperAdminEmail,
} from '../utils/attendanceLogic';
import { WorkerFormModal } from './WorkerFormModal';

export interface SaveAdminResult {
  cloudSynced: boolean;
  cloudError?: string;
  inviteSent: boolean;
  inviteError?: string;
}

interface RolePermissionManagerProps {
  permissions: Record<AppUserRole, RolePermission>;
  onUpdatePermissions: (newPermissions: Record<AppUserRole, RolePermission>) => void;
  currentUserRole: AppUserRole;
  canManageRoles?: boolean;
  canManageWorkers?: boolean;
  currentAdminEmail?: string;
  companyName?: string;
  adminAccounts: AdminAccount[];
  onSaveAdminAccount: (
    account: AdminAccount,
    options?: { sendInviteEmail?: boolean }
  ) => Promise<SaveAdminResult> | void;
  onSendAdminInvite?: (account: AdminAccount) => Promise<{ ok: boolean; error?: string }>;
  onSyncAdminsFromCloud?: () => Promise<void>;
  onDeleteAdminAccount: (adminId: string) => void;
  workers: Worker[];
  roles: string[];
  departments: string[];
  supervisorGroups?: string[];
  leaderNames?: string[];
  onSaveWorker: (worker: Worker) => void;
  onImportWorkers: (importedWorkers: Worker[]) => void;
  onDeleteWorker: (workerId: string) => void;
  onClearAllWorkers: () => void;
  onSyncWorkersFromCloud?: () => Promise<void>;
  onAddNewRole: (role: string) => void;
  onDeleteRole: (role: string) => void;
  onAddNewDept: (dept: string) => void;
  onRenameDept?: (oldDept: string, newDept: string) => void;
  onDeleteDept: (dept: string) => void;
  onAddNewSupervisorGroup?: (group: string) => void;
  onRenameSupervisorGroup?: (oldGroup: string, newGroup: string) => void;
  onDeleteSupervisorGroup?: (group: string) => void;
  onAddNewLeaderName?: (name: string) => void;
}

const ROLE_LABELS: Record<AppUserRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  HR_MANAGER: 'HR Manager (Personalia)',
  SITE_OPERATOR: 'Operator Pos Kios',
};

const PERMISSION_LIST: { key: keyof RolePermission; label: string; desc: string }[] = [
  {
    key: 'canScan',
    label: 'Akses Kios Pemindaian QR & Biometrik',
    desc: 'Dapat mengoperasikan kamera scanner di pos masuk gerbang',
  },
  {
    key: 'canEditAttendance',
    label: 'Override & Input Presensi Manual',
    desc: 'Dapat mencatat atau mengubah kehadiran pekerja secara manual',
  },
  {
    key: 'canExportData',
    label: 'Ekspor Dokumen PDF & Excel',
    desc: 'Dapat mengunduh rekap presensi, audit, dan rekapitulasi jam kerja',
  },
  {
    key: 'canManageWorkers',
    label: 'Kelola Master Data Pekerja',
    desc: 'Dapat menambah, mengubah, mengimpor, dan menghapus pekerja',
  },
  {
    key: 'canResolveAnomalies',
    label: 'Verifikasi Temuan Anomali K3/HRD',
    desc: 'Dapat menginvestigasi dan menyelesaikan insiden kecurangan',
  },
  {
    key: 'canConfigureGoogleSheets',
    label: 'Konfigurasi Integrasi Google Workspace & Sheets',
    desc: 'Dapat mengatur endpoint webhook & sinkronisasi cloud',
  },
  {
    key: 'canManageRoles',
    label: 'Kelola Daftar Admin & Matriks Hak Akses',
    desc: 'Dapat menambah/mengedit admin Google dan mengatur izin akses sistem',
  },
];

export const RolePermissionManager: React.FC<RolePermissionManagerProps> = ({
  permissions,
  onUpdatePermissions,
  canManageRoles = true,
  canManageWorkers = true,
  currentAdminEmail = '',
  companyName = 'Sistem Presensi Proyek',
  adminAccounts,
  onSaveAdminAccount,
  onSendAdminInvite,
  onSyncAdminsFromCloud,
  onDeleteAdminAccount,
  workers,
  roles,
  departments,
  supervisorGroups = [],
  leaderNames = [],
  onSaveWorker,
  onImportWorkers,
  onDeleteWorker,
  onClearAllWorkers,
  onSyncWorkersFromCloud,
  onAddNewRole,
  onDeleteRole,
  onAddNewDept,
  onRenameDept,
  onDeleteDept,
  onAddNewSupervisorGroup,
  onRenameSupervisorGroup,
  onDeleteSupervisorGroup,
  onAddNewLeaderName,
}) => {
  const [activeTab, setActiveTab] = useState<'workers' | 'admins' | 'matrix' | 'jobs'>('workers');
  const [localPermissions, setLocalPermissions] = useState(permissions);
  const [hasChanges, setHasChanges] = useState(false);

  useEffect(() => {
    setLocalPermissions(permissions);
  }, [permissions]);

  // Worker Modal & Bulk Import state
  const [isWorkerModalOpen, setIsWorkerModalOpen] = useState(false);
  const [workerToEdit, setWorkerToEdit] = useState<Worker | null>(null);
  const [workerToDelete, setWorkerToDelete] = useState<Worker | null>(null);
  const [showClearAllConfirm, setShowClearAllConfirm] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const importFileInputRef = useRef<HTMLInputElement>(null);

  // Admin Modal state
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [adminToEdit, setAdminToEdit] = useState<AdminAccount | null>(null);
  const [adminToDelete, setAdminToDelete] = useState<AdminAccount | null>(null);
  const [adminEmailInput, setAdminEmailInput] = useState('');
  const [adminNameInput, setAdminNameInput] = useState('');
  const [adminRoleInput, setAdminRoleInput] = useState<AppUserRole>('HR_MANAGER');
  const [adminActiveInput, setAdminActiveInput] = useState(true);
  const [useCustomPerms, setUseCustomPerms] = useState(false);
  const [customPermsDraft, setCustomPermsDraft] = useState<RolePermission>(permissions.HR_MANAGER);
  const [sendInviteEmailInput, setSendInviteEmailInput] = useState(true);
  const [isSavingAdmin, setIsSavingAdmin] = useState(false);
  const [sendingInviteId, setSendingInviteId] = useState<string | null>(null);
  const [isSyncingAdmins, setIsSyncingAdmins] = useState(false);
  const [inviteFallbackCard, setInviteFallbackCard] = useState<{
    account: AdminAccount;
    errorReason?: string;
  } | null>(null);
  const [adminFormError, setAdminFormError] = useState<string | null>(null);

  // Role & Division inputs + inline rename states
  const [newRoleInput, setNewRoleInput] = useState('');
  const [newDeptInput, setNewDeptInput] = useState('');
  const [editingDeptOld, setEditingDeptOld] = useState<string | null>(null);
  const [editingDeptValue, setEditingDeptValue] = useState('');

  // Unified inline notice banner
  const [notice, setNotice] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const showNotice = (type: 'success' | 'error' | 'info', text: string) => {
    setNotice({ type, text });
    setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  // Toggle Role Matrix permission
  const togglePermission = (role: AppUserRole, permKey: keyof RolePermission) => {
    if (!canManageRoles) {
      showNotice('error', 'Akun Anda tidak memiliki izin untuk mengubah matriks hak akses.');
      return;
    }

    if (role === 'SUPER_ADMIN' && permKey === 'canManageRoles' && localPermissions.SUPER_ADMIN.canManageRoles) {
      showNotice('info', 'Super Admin harus selalu memiliki izin Kelola Admin agar tidak terkunci dari sistem.');
      return;
    }

    const updated = {
      ...localPermissions,
      [role]: {
        ...localPermissions[role],
        [permKey]: !localPermissions[role][permKey],
      },
    };
    setLocalPermissions(updated);
    setHasChanges(true);
  };

  const handleSavePermissions = () => {
    onUpdatePermissions(localPermissions);
    setHasChanges(false);
    showNotice('success', 'Perubahan matriks izin per peran berhasil disimpan dan langsung berlaku.');
  };

  // Worker handlers
  const handleOpenAddWorker = () => {
    setWorkerToEdit(null);
    setIsWorkerModalOpen(true);
  };

  const handleOpenEditWorker = (w: Worker) => {
    setWorkerToEdit(w);
    setIsWorkerModalOpen(true);
  };

  const handleDownloadTemplate = () => {
    const sampleRows = [
      {
        'Kode ID (Opsional)': 'EMP-101',
        'Nama Lengkap': 'Contoh: Hendra Wijaya',
        'Jabatan / Pekerjaan': 'Mandor Sipil',
        'Divisi / Departemen': departments[0] || 'Konstruksi Sipil',
        'Golongan Darah': 'O+',
        'Nomor Pribadi': '0812-1111-2222',
        'Nomor Darurat': '0812-0000-0000 (Keluarga)',
        'Jam Masuk': '08:00',
        'Jam Pulang': '17:00',
        'URL Foto (Opsional)': '',
      },
      {
        'Kode ID (Opsional)': 'EMP-102',
        'Nama Lengkap': 'Contoh: Rizky Pratama',
        'Jabatan / Pekerjaan': 'Supervisor Lapangan',
        'Divisi / Departemen': departments[1] || 'Quality Control & Laboratorium',
        'Golongan Darah': 'A+',
        'Nomor Pribadi': '0813-3333-4444',
        'Nomor Darurat': '0813-0000-0000 (Keluarga)',
        'Jam Masuk': '08:00',
        'Jam Pulang': '17:00',
        'URL Foto (Opsional)': '',
      },
    ];
    const ws = XLSX.utils.json_to_sheet(sampleRows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template_Karyawan');
    XLSX.writeFile(wb, 'Template_Import_Karyawan.xlsx');
    showNotice('success', 'Template Excel berhasil diunduh. Isi daftar karyawan lalu impor lewat tombol Import Otomatis.');
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const data = evt.target?.result;
        if (!data) throw new Error('File kosong atau gagal dibaca.');
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });

        if (rows.length === 0) {
          showNotice('error', 'File Excel/CSV tidak memiliki baris data karyawan.');
          return;
        }

        const { imported, skippedCount, errors } = parseWorkersFromSheetRows(rows, workers);
        if (imported.length === 0) {
          showNotice(
            'error',
            errors[0] || 'Tidak ada baris karyawan valid yang dapat diimpor. Pastikan kolom Nama terisi.'
          );
          return;
        }

        onImportWorkers(imported);
        const skippedMsg = skippedCount > 0 ? ` (${skippedCount} baris dilewati)` : '';
        showNotice('success', `Berhasil mengimpor ${imported.length} karyawan secara otomatis!${skippedMsg}`);
      } catch (err: any) {
        showNotice('error', err?.message || 'Gagal membaca file Excel/CSV.');
      }
    };
    reader.readAsArrayBuffer(file);
    e.target.value = '';
  };

  const handleCloudSyncPull = async () => {
    if (!onSyncWorkersFromCloud) return;
    setIsCloudSyncing(true);
    try {
      await onSyncWorkersFromCloud();
      showNotice('success', 'Sinkronisasi data pekerja dari Neon Postgres selesai.');
    } catch {
      showNotice('error', 'Gagal menarik data pekerja dari Neon Postgres.');
    } finally {
      setIsCloudSyncing(false);
    }
  };

  // Admin handlers
  const getInvitePayloadForAdmin = (acc: AdminAccount) => {
    const appUrl =
      typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}` : '';
    return buildAdminInviteEmail({
      adminAccount: acc,
      companyName,
      appUrl,
      roleLabel: ROLE_LABELS[acc.role],
      invitedByEmail: currentAdminEmail || undefined,
    });
  };

  const handleCopyAdminInvite = async (acc: AdminAccount) => {
    const payload = getInvitePayloadForAdmin(acc);
    try {
      await navigator.clipboard.writeText(payload.plainText);
      showNotice('success', `Teks undangan & tautan login untuk ${acc.email} disalin ke clipboard.`);
    } catch {
      showNotice('info', `Salin manual tautan aplikasi ini dan kirimkan ke ${acc.email}.`);
    }
  };

  const handleSendInviteQuick = async (acc: AdminAccount) => {
    if (!onSendAdminInvite) return;
    setSendingInviteId(acc.id);
    setInviteFallbackCard(null);
    try {
      const res = await onSendAdminInvite(acc);
      if (res.ok) {
        showNotice('success', `Undangan email admin berhasil dikirim via Gmail ke ${acc.email}.`);
      } else {
        setInviteFallbackCard({ account: acc, errorReason: res.error });
        showNotice(
          'error',
          `Pengiriman otomatis Gmail ke ${acc.email} gagal. Gunakan tombol alternatif Kirim Email / Salin Undangan di bawah.`
        );
      }
    } finally {
      setSendingInviteId(null);
    }
  };

  const handleSyncAdminsClick = async () => {
    if (!onSyncAdminsFromCloud) return;
    setIsSyncingAdmins(true);
    try {
      await onSyncAdminsFromCloud();
      showNotice('success', 'Daftar admin telah disinkronkan dari Neon Postgres.');
    } catch {
      showNotice('error', 'Gagal menyinkronkan daftar admin dari Neon Postgres.');
    } finally {
      setIsSyncingAdmins(false);
    }
  };

  const handleOpenAddAdmin = () => {
    setAdminToEdit(null);
    setAdminEmailInput('');
    setAdminNameInput('');
    setAdminRoleInput('HR_MANAGER');
    setAdminActiveInput(true);
    setUseCustomPerms(false);
    setCustomPermsDraft({ ...localPermissions.HR_MANAGER });
    setSendInviteEmailInput(true);
    setAdminFormError(null);
    setIsAdminModalOpen(true);
  };

  const handleOpenEditAdmin = (acc: AdminAccount) => {
    setAdminToEdit(acc);
    setAdminEmailInput(acc.email);
    setAdminNameInput(acc.name);
    setAdminRoleInput(acc.role);
    setAdminActiveInput(acc.active);
    const hasCustom = Boolean(acc.customPermissions && Object.keys(acc.customPermissions).length > 0);
    setUseCustomPerms(hasCustom);
    setCustomPermsDraft({
      ...(localPermissions[acc.role] || localPermissions.SITE_OPERATOR),
      ...(acc.customPermissions || {}),
    });
    setSendInviteEmailInput(false);
    setAdminFormError(null);
    setIsAdminModalOpen(true);
  };

  const handleAdminRoleSelectInModal = (newRole: AppUserRole) => {
    setAdminRoleInput(newRole);
    if (!useCustomPerms) {
      setCustomPermsDraft({ ...localPermissions[newRole] });
    }
  };

  const handleSaveAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminFormError(null);

    const normalizedEmail = normalizeAdminEmail(adminEmailInput);
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      setAdminFormError('Masukkan alamat email Akun Google yang valid (contoh: nama@gmail.com).');
      return;
    }

    const duplicate = adminAccounts.find(
      (a) => normalizeAdminEmail(a.email) === normalizedEmail && a.id !== adminToEdit?.id
    );
    if (duplicate) {
      setAdminFormError(`Email ${normalizedEmail} sudah terdaftar dalam daftar admin.`);
      return;
    }

    if (adminToEdit) {
      if (adminToEdit.role === 'SUPER_ADMIN' && adminRoleInput !== 'SUPER_ADMIN') {
        const check = canModifyAdminAccount(adminAccounts, adminToEdit.id, 'demote');
        if (!check.allowed) {
          setAdminFormError(check.reason || 'Tidak bisa menurunkan peran Super Admin terakhir.');
          return;
        }
      }
      if (adminToEdit.active && !adminActiveInput) {
        const check = canModifyAdminAccount(adminAccounts, adminToEdit.id, 'deactivate');
        if (!check.allowed) {
          setAdminFormError(check.reason || 'Tidak bisa menonaktifkan Super Admin terakhir.');
          return;
        }
      }
    }

    const savedAccount: AdminAccount = {
      id: adminToEdit?.id || `adm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      email: normalizedEmail,
      name: adminNameInput.trim() || normalizedEmail.split('@')[0],
      role: adminRoleInput,
      active: adminActiveInput,
      addedAt: adminToEdit?.addedAt || new Date().toISOString(),
      addedBy: adminToEdit?.addedBy || currentAdminEmail || 'Super Admin',
      ...(adminToEdit?.inviteSentAt ? { inviteSentAt: adminToEdit.inviteSentAt } : {}),
      ...(useCustomPerms ? { customPermissions: { ...customPermsDraft } } : {}),
    };

    const wantsInvite =
      sendInviteEmailInput && normalizedEmail !== normalizeAdminEmail(currentAdminEmail);

    setIsSavingAdmin(true);
    setInviteFallbackCard(null);
    try {
      const result = await onSaveAdminAccount(savedAccount, {
        sendInviteEmail: wantsInvite,
      });
      setIsAdminModalOpen(false);

      if (wantsInvite && result && !result.inviteSent) {
        setInviteFallbackCard({ account: savedAccount, errorReason: result.inviteError });
      }

      if (result && !result.cloudSynced && result.cloudError) {
        showNotice(
          'error',
          `Admin ${savedAccount.email} disimpan di browser, namun sinkronisasi Neon Postgres terkendala: ${result.cloudError}`
        );
      } else if (wantsInvite && result && !result.inviteSent) {
        showNotice(
          'info',
          `Admin ${savedAccount.email} sudah terdaftar! Email otomatis belum terkirim — gunakan tombol alternatif Kirim Email / Salin / WhatsApp di bawah.`
        );
      } else if (wantsInvite && result?.inviteSent) {
        showNotice(
          'success',
          `Admin ${savedAccount.email} (${ROLE_LABELS[savedAccount.role]}) tersimpan di Neon Postgres & email undangan terkirim via Gmail!`
        );
      } else {
        showNotice(
          'success',
          `Admin ${savedAccount.email} (${ROLE_LABELS[savedAccount.role]}) berhasil disimpan & tersinkron ke Neon Postgres.`
        );
      }
    } finally {
      setIsSavingAdmin(false);
    }
  };

  const handleToggleAdminActiveQuick = async (acc: AdminAccount) => {
    if (!canManageRoles) {
      showNotice('error', 'Anda tidak memiliki izin mengelola daftar admin.');
      return;
    }
    if (acc.active) {
      const check = canModifyAdminAccount(adminAccounts, acc.id, 'deactivate');
      if (!check.allowed) {
        showNotice('error', check.reason || 'Super Admin aktif terakhir tidak dapat dinonaktifkan.');
        return;
      }
    }
    await onSaveAdminAccount({ ...acc, active: !acc.active }, { sendInviteEmail: false });
    showNotice(
      'info',
      `Status admin ${acc.email} diubah menjadi ${!acc.active ? 'Aktif' : 'Nonaktif'}.`
    );
  };

  const handleRequestDeleteAdmin = (acc: AdminAccount) => {
    if (!canManageRoles) {
      showNotice('error', 'Anda tidak memiliki izin menghapus admin.');
      return;
    }
    const check = canModifyAdminAccount(adminAccounts, acc.id, 'delete');
    if (!check.allowed) {
      showNotice('error', check.reason || 'Tidak dapat menghapus Super Admin aktif terakhir.');
      return;
    }
    setAdminToDelete(acc);
  };

  // Job Role, Division & Leader Group form handlers
  const handleAddRoleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleInput.trim()) return;
    onAddNewRole(newRoleInput.trim());
    setNewRoleInput('');
  };

  const handleAddDeptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const val = newDeptInput.trim();
    if (!val) return;
    onAddNewDept(val);
    setNewDeptInput('');
    showNotice('success', `Divisi "${val}" berhasil ditambahkan.`);
  };

  const handleSaveRenameDept = (oldDept: string) => {
    const clean = editingDeptValue.trim();
    if (!clean) return;
    if (clean !== oldDept) {
      onRenameDept?.(oldDept, clean);
      showNotice('success', `Divisi "${oldDept}" diperbarui menjadi "${clean}" dan otomatis diperbarui di seluruh data pekerja.`);
    }
    setEditingDeptOld(null);
    setEditingDeptValue('');
  };

  const countActivePerms = (acc: AdminAccount): { count: number; isCustom: boolean } => {
    const base = localPermissions[acc.role] || localPermissions.SITE_OPERATOR;
    const isCustom = Boolean(acc.customPermissions && Object.keys(acc.customPermissions).length > 0);
    const effective = { ...base, ...(acc.customPermissions || {}) };
    const count = PERMISSION_LIST.filter((p) => effective[p.key]).length;
    return { count, isCustom };
  };

  return (
    <div className="space-y-6">
      {/* Top Controls / Tabs */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border border-indigo-500/20">
                TENAGA KERJA, ADMIN &amp; HAK AKSES
              </span>
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white mt-1 flex items-center gap-2">
              <Users className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
              Kelola Data Pekerja, Divisi, Admin &amp; Izin
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Impor karyawan otomatis, atur divisi proyek &amp; jabatan, serta kelola admin Akun Google dan hak akses sistem.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('workers')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                activeTab === 'workers'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              Master Pekerja ({workers.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('admins')}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                activeTab === 'admins'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <UserCog className="w-3.5 h-3.5" />
              <span>Kelola Admin ({adminAccounts.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('matrix')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                activeTab === 'matrix'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              Matriks Izin Peran
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('jobs')}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
                activeTab === 'jobs'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              Divisi &amp; Jabatan ({departments.length})
            </button>
          </div>
        </div>

        {notice && (
          <div
            className={`p-3 rounded-xl text-xs flex items-center gap-2 border ${
              notice.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                : notice.type === 'error'
                ? 'bg-red-50 dark:bg-red-950/60 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300'
                : 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
            }`}
          >
            {notice.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{notice.text}</span>
          </div>
        )}
      </div>

      {/* TAB 1: WORKERS LIST (AUTO IMPORT, ADD, EDIT, CLEAR) */}
      {activeTab === 'workers' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <span>Daftar Tenaga Kerja Proyek</span>
                  <span className="px-2 py-0.5 rounded-full text-xs bg-indigo-100 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold">
                    {workers.length} Pekerja
                  </span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Isi data karyawan secara otomatis via file Excel/CSV atau daftarkan satu per satu. Foto bersifat opsional.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  placeholder="Cari nama, kode ID, atau posisi..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 w-full sm:w-52"
                />
                {canManageWorkers && (
                  <button
                    type="button"
                    onClick={handleOpenAddWorker}
                    className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm transition cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4 stroke-[3]" />
                    <span>+ Tambah Pekerja</span>
                  </button>
                )}
              </div>
            </div>

            {/* Auto-populate Toolbar */}
            {canManageWorkers && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    ref={importFileInputRef}
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleImportFileChange}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => importFileInputRef.current?.click()}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition cursor-pointer shadow-xs"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>Import Otomatis (Excel / CSV)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold transition cursor-pointer border border-slate-200 dark:border-slate-700"
                  >
                    <Download className="w-3.5 h-3.5 text-indigo-500" />
                    <span>Unduh Template Excel</span>
                  </button>
                  {onSyncWorkersFromCloud && (
                    <button
                      type="button"
                      disabled={isCloudSyncing}
                      onClick={handleCloudSyncPull}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 rounded-lg text-xs font-semibold transition cursor-pointer border border-blue-200 dark:border-blue-800 disabled:opacity-50"
                    >
                      <CloudDownload className="w-3.5 h-3.5" />
                      <span>{isCloudSyncing ? 'Mengambil Cloud...' : 'Tarik dari Neon Postgres'}</span>
                    </button>
                  )}
                </div>

                {workers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowClearAllConfirm(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-900/60 text-red-600 dark:text-red-400 rounded-lg text-xs font-bold transition cursor-pointer border border-red-200 dark:border-red-800"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Kosongkan Semua Karyawan</span>
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 font-semibold uppercase tracking-wider text-[10px]">
                  <th className="py-3 px-4">Pekerja</th>
                  <th className="py-3 px-4">Pekerjaan &amp; Jabatan</th>
                  <th className="py-3 px-4">Divisi Proyek</th>
                  <th className="py-3 px-4">Gol. Darah</th>
                  <th className="py-3 px-4">Nomor Pribadi &amp; Darurat</th>
                  <th className="py-3 px-4">Shift Masuk</th>
                  <th className="py-3 px-4 text-right">Kelola Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {workers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 px-4 text-center">
                      <div className="max-w-md mx-auto space-y-2">
                        <Users className="w-10 h-10 text-slate-300 dark:text-slate-600 mx-auto" />
                        <div className="text-sm font-bold text-slate-700 dark:text-slate-200">
                          Data Karyawan Masih Kosong (0 Pekerja)
                        </div>
                        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                          Semua data dummy telah dihapus. Klik <strong>Import Otomatis (Excel / CSV)</strong> di atas untuk mengisi banyak karyawan sekaligus, atau klik <strong>+ Tambah Pekerja</strong>.
                        </p>
                      </div>
                    </td>
                  </tr>
                ) : (
                  workers
                    .filter((w) => {
                      if (!searchQuery.trim()) return true;
                      const q = searchQuery.toLowerCase();
                      return (
                        w.name.toLowerCase().includes(q) ||
                        w.code.toLowerCase().includes(q) ||
                        w.role.toLowerCase().includes(q) ||
                        w.department.toLowerCase().includes(q)
                      );
                    })
                    .map((w) => (
                      <tr
                        key={w.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5">
                            {hasWorkerPhoto(w.avatarUrl) && (
                              <img
                                src={w.avatarUrl}
                                alt={w.name}
                                onError={(e) => {
                                  (e.currentTarget as HTMLImageElement).style.display = 'none';
                                }}
                                className="w-10 h-10 rounded-full object-cover border-2 border-indigo-600 shadow-xs bg-slate-200 shrink-0"
                              />
                            )}
                            <div>
                              <div className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                                {w.name}
                              </div>
                              <div className="text-[11px] text-indigo-600 dark:text-indigo-400 font-mono font-bold">
                                {w.code}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-800 dark:text-slate-200">
                            {w.role}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300 font-semibold">
                          {w.department}
                        </td>
                        <td className="py-3 px-4">
                          {w.bloodType?.trim() ? (
                            <span className="font-bold bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                              {w.bloodType}
                            </span>
                          ) : (
                            <span className="text-slate-400 font-mono">—</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-[11px] space-y-0.5">
                          <div className="text-slate-800 dark:text-slate-200 font-semibold">
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 font-normal">
                              Pribadi:{' '}
                            </span>
                            {w.personalPhone?.trim() || '—'}
                          </div>
                          <div className="text-slate-600 dark:text-slate-400">
                            <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                              Darurat:{' '}
                            </span>
                            {w.emergencyContact?.trim() || '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                          {w.shiftStartTime} - {w.shiftEndTime}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {canManageWorkers ? (
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenEditWorker(w)}
                                className="flex items-center gap-1 px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-bold rounded-lg text-xs transition cursor-pointer border border-indigo-200 dark:border-indigo-800 shadow-2xs"
                                title="Edit profil dan shift pekerja"
                              >
                                <Edit className="w-3.5 h-3.5" />
                                <span>Edit Data</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setWorkerToDelete(w)}
                                className="flex items-center gap-1 px-2.5 py-1.5 bg-red-50 hover:bg-red-100 dark:bg-red-950/60 dark:hover:bg-red-900/60 text-red-600 dark:text-red-400 font-bold rounded-lg text-xs transition cursor-pointer border border-red-200 dark:border-red-800 shadow-2xs"
                                title="Hapus pekerja ini dari sistem"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus</span>
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic">Hanya Baca</span>
                          )}
                        </td>
                      </tr>
                    ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: ADMIN ACCOUNTS MANAGEMENT ("edit siapa saja adminnya dan mengatur izinnya") */}
      {activeTab === 'admins' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <UserCog className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                  <span>Daftar Admin Akun Google ({adminAccounts.length})</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Daftarkan email Google yang berhak login sebagai Admin, kirim email undangan otomatis via Gmail, dan atur perannya.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onSyncAdminsFromCloud && (
                  <button
                    type="button"
                    disabled={isSyncingAdmins}
                    onClick={handleSyncAdminsClick}
                    className="flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 transition cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isSyncingAdmins ? 'animate-spin' : ''}`} />
                    <span>{isSyncingAdmins ? 'Menyinkronkan...' : 'Sinkronkan Cloud'}</span>
                  </button>
                )}

                {canManageRoles ? (
                  <button
                    type="button"
                    onClick={handleOpenAddAdmin}
                    className="flex items-center gap-1.5 px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-sm transition cursor-pointer"
                  >
                    <Plus className="w-4 h-4 stroke-[3]" />
                    <span>+ Tambah Admin Google</span>
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-semibold">
                    <Lock className="w-3.5 h-3.5" />
                    Hanya Super Admin yang dapat mengedit admin
                  </span>
                )}
              </div>
            </div>

            {/* 2-Step Admin Access & Invitation Guide */}
            <div className="p-3 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-900/60 text-[11px] text-indigo-900 dark:text-indigo-200 flex items-start gap-2.5">
              <Info className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0 mt-0.5" />
              <div className="space-y-1 leading-relaxed">
                <div className="font-bold">Cara Menambahkan Admin Baru (2 Langkah Penting):</div>
                <ol className="list-decimal pl-4 space-y-0.5">
                  <li>
                    Klik <strong>+ Tambah Admin Google</strong> di sini agar email tersebut terdaftar di database Neon Postgres sebagai Admin dan langsung dikirimkan <strong>email undangan via Gmail</strong>.
                  </li>
                  <li>
                    Jika aplikasi dibagikan dalam mode <em>Restricted</em>, pastikan email yang sama juga ditambahkan di menu <strong>Share</strong> agar calon admin dapat membuka tautan aplikasi lalu klik <strong>Login Admin (Google)</strong>.
                  </li>
                </ol>
              </div>
            </div>

            {/* Fallback Invite Delivery Card when Gmail API popup/scope fails */}
            {inviteFallbackCard && (() => {
              const fallbackPayload = getInvitePayloadForAdmin(inviteFallbackCard.account);
              const waShareUrl = `https://wa.me/?text=${encodeURIComponent(fallbackPayload.plainText)}`;
              return (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 text-amber-900 dark:text-amber-200">
                      <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold">
                          Admin {inviteFallbackCard.account.email} sudah aktif di database, kirim undangan secara manual:
                        </div>
                        {inviteFallbackCard.errorReason && (
                          <div className="text-[11px] text-amber-800/90 dark:text-amber-300/90 mt-0.5">
                            Info Gmail: {inviteFallbackCard.errorReason}
                          </div>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setInviteFallbackCard(null)}
                      className="p-1 text-amber-700 dark:text-amber-300 hover:bg-amber-200/50 rounded cursor-pointer"
                      aria-label="Tutup panel alternatif undangan"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={fallbackPayload.mailtoUrl}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-bold transition"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Buka Aplikasi Email (Mailto)</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => handleCopyAdminInvite(inviteFallbackCard.account)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-bold transition cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Salin Pesan &amp; Link Login</span>
                    </button>
                    <a
                      href={waShareUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Kirim via WhatsApp</span>
                    </a>
                  </div>
                </div>
              );
            })()}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 font-semibold uppercase tracking-wider text-[10px]">
                  <th className="py-3 px-4">Nama &amp; Email Google</th>
                  <th className="py-3 px-4">Peran (Role)</th>
                  <th className="py-3 px-4">Ringkasan Izin</th>
                  <th className="py-3 px-4">Status Akses</th>
                  <th className="py-3 px-4 text-right">Undangan &amp; Kelola</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {adminAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400 text-xs">
                      Belum ada daftar admin tambahan. Klik <strong>+ Tambah Admin Google</strong> untuk menentukan siapa saja admin yang diizinkan.
                    </td>
                  </tr>
                ) : (
                  adminAccounts.map((acc) => {
                    const isSelf =
                      normalizeAdminEmail(acc.email) === normalizeAdminEmail(currentAdminEmail);
                    const isOwner = isOwnerSuperAdminEmail(acc.email);
                    const permSummary = countActivePerms(acc);
                    const isSendingThis = sendingInviteId === acc.id;
                    return (
                      <tr
                        key={acc.id}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                      >
                        <td className="py-3 px-4">
                          <div className="font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-1.5">
                            <span>{acc.name}</span>
                            {isOwner && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/70 text-amber-800 dark:text-amber-300 text-[10px] font-bold border border-amber-300/60 dark:border-amber-800">
                                Pemilik Utama
                              </span>
                            )}
                            {isSelf && (
                              <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 text-[10px] font-bold">
                                Akun Anda
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 flex items-center gap-1 mt-0.5">
                            <Mail className="w-3 h-3" />
                            <span>{acc.email}</span>
                          </div>
                          {acc.inviteSentAt && (
                            <div className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-0.5 font-medium">
                              <CheckCircle2 className="w-3 h-3" />
                              <span>
                                Undangan email terkirim ({new Date(acc.inviteSentAt).toLocaleDateString('id-ID')})
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4">
                          <span
                            className={`inline-flex px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                              acc.role === 'SUPER_ADMIN'
                                ? 'bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800'
                                : acc.role === 'HR_MANAGER'
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                            }`}
                          >
                            {ROLE_LABELS[acc.role]}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">
                            {permSummary.count}/7 Izin Aktif
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            {permSummary.isCustom ? 'Izin Khusus (Kustom)' : 'Mengikuti Matriks Peran'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            disabled={!canManageRoles}
                            onClick={() => handleToggleAdminActiveQuick(acc)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                              acc.active
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-300 dark:border-slate-700'
                            }`}
                            title="Klik untuk mengaktifkan / menonaktifkan akses admin ini"
                          >
                            {acc.active ? 'Aktif' : 'Nonaktif'}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-right">
                          {canManageRoles ? (
                            <div className="flex flex-wrap items-center justify-end gap-1.5">
                              {!isSelf && onSendAdminInvite && (
                                <button
                                  type="button"
                                  disabled={isSendingThis}
                                  onClick={() => handleSendInviteQuick(acc)}
                                  className="flex items-center gap-1 px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 font-bold rounded-lg text-xs transition cursor-pointer border border-emerald-200 dark:border-emerald-800 disabled:opacity-50"
                                  title="Kirim email undangan admin via Gmail"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                  <span>{isSendingThis ? 'Mengirim...' : acc.inviteSentAt ? 'Kirim Ulang' : 'Kirim Undangan'}</span>
                                </button>
                              )}
                              {!isSelf && (
                                <button
                                  type="button"
                                  onClick={() => handleCopyAdminInvite(acc)}
                                  className="flex items-center gap-1 px-2 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold rounded-lg text-xs transition cursor-pointer border border-slate-200 dark:border-slate-700"
                                  title="Salin teks undangan & link login"
                                  aria-label={`Salin undangan untuk ${acc.email}`}
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleOpenEditAdmin(acc)}
                                className="flex items-center gap-1 px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 font-bold rounded-lg text-xs transition cursor-pointer border border-indigo-200 dark:border-indigo-800"
                              >
                                <Sliders className="w-3.5 h-3.5" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRequestDeleteAdmin(acc)}
                                className="flex items-center gap-1 px-2.5 py-1.5 bg-red-50 hover:bg-red-100 dark:bg-red-950/60 dark:hover:bg-red-900/60 text-red-600 dark:text-red-400 font-bold rounded-lg text-xs transition cursor-pointer border border-red-200 dark:border-red-800"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                <span>Hapus</span>
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400 italic">Terkunci</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: RBAC MATRIX */}
      {activeTab === 'matrix' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Matriks Hak Akses per Peran Pengguna
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Klik ikon centang atau silang untuk mengubah izin operasional standar tiap peran.
              </p>
            </div>

            {hasChanges && (
              <button
                type="button"
                onClick={handleSavePermissions}
                className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold shadow-xs transition cursor-pointer"
              >
                Simpan Perubahan Matriks
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 font-semibold uppercase tracking-wider text-[10px]">
                  <th className="py-3.5 px-4 w-1/2">Modul &amp; Hak Operasional</th>
                  <th className="py-3.5 px-4 text-center">Super Admin</th>
                  <th className="py-3.5 px-4 text-center">HR Manager (Personalia)</th>
                  <th className="py-3.5 px-4 text-center">Operator Pos Kios</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {PERMISSION_LIST.map((p) => (
                  <tr
                    key={p.key}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <div className="font-bold text-slate-900 dark:text-slate-100">{p.label}</div>
                      <div className="text-[11px] text-slate-500">{p.desc}</div>
                    </td>

                    {(['SUPER_ADMIN', 'HR_MANAGER', 'SITE_OPERATOR'] as AppUserRole[]).map((roleKey) => (
                      <td key={roleKey} className="py-3.5 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => togglePermission(roleKey, p.key)}
                          className={`w-7 h-7 rounded-lg inline-flex items-center justify-center transition cursor-pointer ${
                            localPermissions[roleKey][p.key]
                              ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-700'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                          }`}
                        >
                          {localPermissions[roleKey][p.key] ? (
                            <Check className="w-4 h-4 stroke-[3]" />
                          ) : (
                            <X className="w-4 h-4 stroke-[2]" />
                          )}
                        </button>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: MANAGE DIVISIONS & JOBS */}
      {activeTab === 'jobs' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Card: Kelola Divisi / Departemen (Editable + Deletable) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Building2 className="w-5 h-5 text-indigo-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Atur Divisi / Departemen ({departments.length})
                  </h3>
                  <p className="text-[11px] text-slate-500">Tambah, ubah nama, atau hapus divisi proyek.</p>
                </div>
              </div>
            </div>

            <form onSubmit={handleAddDeptSubmit} className="flex gap-2">
              <input
                type="text"
                placeholder="Nama divisi baru..."
                value={newDeptInput}
                onChange={(e) => setNewDeptInput(e.target.value)}
                className="flex-1 text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100"
              />
              <button
                type="submit"
                className="flex items-center gap-1 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition cursor-pointer shadow-xs"
              >
                <Plus className="w-4 h-4" />
                Tambah
              </button>
            </form>

            <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-1">
              {departments.map((d) => {
                const workerInDeptCount = workers.filter((w) => w.department === d).length;
                const isEditingDept = editingDeptOld === d;
                return (
                  <div
                    key={d}
                    className="flex items-center justify-between gap-2 p-2.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
                  >
                    {isEditingDept ? (
                      <div className="flex-1 flex items-center gap-1.5">
                        <input
                          type="text"
                          value={editingDeptValue}
                          onChange={(e) => setEditingDeptValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSaveRenameDept(d);
                            }
                          }}
                          className="flex-1 text-xs py-1 px-2 bg-white dark:bg-slate-900 border border-indigo-400 rounded-lg text-slate-900 dark:text-white font-semibold"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveRenameDept(d)}
                          className="p-1.5 bg-emerald-600 text-white rounded-lg cursor-pointer"
                          title="Simpan nama divisi"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDeptOld(null);
                            setEditingDeptValue('');
                          }}
                          className="p-1.5 bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg cursor-pointer"
                          title="Batal"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {d}
                          </div>
                          <div className="text-[10px] text-slate-400">
                            {workerInDeptCount} pekerja
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDeptOld(d);
                              setEditingDeptValue(d);
                            }}
                            className="text-slate-400 hover:text-indigo-600 p-1 rounded transition cursor-pointer"
                            title="Ubah Nama Divisi"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          {departments.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteDept(d);
                                showNotice('info', `Divisi "${d}" dihapus dari daftar.`);
                              }}
                              className="text-slate-400 hover:text-red-500 p-1 rounded transition cursor-pointer"
                              title="Hapus Divisi"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Card: Kelola Pekerjaan / Jabatan */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Briefcase className="w-5 h-5 text-indigo-600" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Daftar Pekerjaan / Jabatan ({roles.length})
                  </h3>
                  <p className="text-[11px] text-slate-500">Daftar keahlian / posisi pekerja lapangan.</p>
                </div>
              </div>
            </div>

            <form onSubmit={handleAddRoleSubmit} className="flex gap-2">
              <input
                type="text"
                placeholder="Contoh: Surveyor Lapangan, Drafter BIM..."
                value={newRoleInput}
                onChange={(e) => setNewRoleInput(e.target.value)}
                className="flex-1 text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100"
              />
              <button
                type="submit"
                className="flex items-center gap-1 px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition cursor-pointer shadow-xs"
              >
                <Plus className="w-4 h-4" />
                Tambah
              </button>
            </form>

            <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-1">
              {roles.map((r) => (
                <div
                  key={r}
                  className="flex items-center justify-between p-2.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-200 dark:border-slate-700 text-xs"
                >
                  <span className="font-semibold text-slate-900 dark:text-slate-100">{r}</span>
                  {roles.length > 2 && (
                    <button
                      type="button"
                      onClick={() => onDeleteRole(r)}
                      className="text-slate-400 hover:text-red-500 p-1 rounded transition cursor-pointer"
                      title="Hapus Jabatan"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* WORKER ADD/EDIT MODAL */}
      <WorkerFormModal
        isOpen={isWorkerModalOpen}
        onClose={() => setIsWorkerModalOpen(false)}
        workerToEdit={workerToEdit}
        onSaveWorker={onSaveWorker}
        onDeleteWorker={(id) => {
          onDeleteWorker(id);
          setIsWorkerModalOpen(false);
        }}
        roles={roles}
        departments={departments}
        supervisorGroups={supervisorGroups}
        allWorkers={workers}
        leaderNames={leaderNames}
        onAddNewRole={onAddNewRole}
        onAddNewDept={onAddNewDept}
        onAddNewSupervisorGroup={onAddNewSupervisorGroup}
        onAddNewLeaderName={onAddNewLeaderName}
        workersCount={workers.length}
      />

      {/* ADD / EDIT ADMIN & CUSTOM PERMISSIONS MODAL */}
      {isAdminModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl animate-scaleIn max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-indigo-600/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    {adminToEdit ? 'Edit Admin & Atur Izin' : 'Tambah Admin Google Baru'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Tentukan akun email Google yang diizinkan masuk dan hak aksesnya.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAdminModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveAdminSubmit} className="space-y-4 pt-4">
              {adminFormError && (
                <div className="p-2.5 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
                  <span>{adminFormError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Alamat Email Akun Google <span className="text-red-500">*</span>
                </label>
                <input
                  type="email"
                  required
                  value={adminEmailInput}
                  onChange={(e) => setAdminEmailInput(e.target.value)}
                  placeholder="contoh: hrd.proyek@gmail.com"
                  className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 font-mono"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nama Admin
                  </label>
                  <input
                    type="text"
                    value={adminNameInput}
                    onChange={(e) => setAdminNameInput(e.target.value)}
                    placeholder="Nama Lengkap"
                    className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Peran (Role)
                  </label>
                  <select
                    value={adminRoleInput}
                    onChange={(e) => handleAdminRoleSelectInModal(e.target.value as AppUserRole)}
                    className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-800 dark:text-slate-100 font-semibold"
                  >
                    <option value="SUPER_ADMIN">Super Admin (Penuh)</option>
                    <option value="HR_MANAGER">HR Manager (Personalia &amp; Pekerja)</option>
                    <option value="SITE_OPERATOR">Operator Pos Kios</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center justify-between p-3 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200 dark:border-slate-700 cursor-pointer">
                <div>
                  <div className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    Status Akun Admin Aktif
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Nonaktifkan jika admin ini sementara tidak boleh membuka dashboard
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={adminActiveInput}
                  onChange={(e) => setAdminActiveInput(e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 cursor-pointer"
                />
              </label>

              {/* Granular Per-Admin Permission Override */}
              <div className="p-3.5 bg-slate-50 dark:bg-slate-800/70 rounded-xl border border-slate-200 dark:border-slate-700 space-y-3">
                <label className="flex items-center justify-between cursor-pointer">
                  <div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      Atur Izin Khusus Per-Admin
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Aktifkan jika ingin mengatur izin secara spesifik di luar standar peran
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={useCustomPerms}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setUseCustomPerms(next);
                      if (next && !adminToEdit?.customPermissions) {
                        setCustomPermsDraft({ ...localPermissions[adminRoleInput] });
                      }
                    }}
                    className="w-4 h-4 accent-indigo-600 cursor-pointer"
                  />
                </label>

                {useCustomPerms && (
                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-700">
                    {PERMISSION_LIST.map((perm) => (
                      <label
                        key={perm.key}
                        className="flex items-center justify-between gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 cursor-pointer text-xs"
                      >
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {perm.label}
                        </span>
                        <input
                          type="checkbox"
                          checked={customPermsDraft[perm.key]}
                          onChange={(e) =>
                            setCustomPermsDraft((prev) => ({
                              ...prev,
                              [perm.key]: e.target.checked,
                            }))
                          }
                          className="w-4 h-4 accent-indigo-600 cursor-pointer shrink-0"
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>

              {/* Send Email Invitation via Gmail Option */}
              {normalizeAdminEmail(adminEmailInput) !== normalizeAdminEmail(currentAdminEmail) && (
                <label className="flex items-center justify-between p-3 bg-emerald-50/70 dark:bg-emerald-950/30 rounded-xl border border-emerald-200 dark:border-emerald-800/70 cursor-pointer">
                  <div className="pr-3">
                    <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1.5">
                      <Send className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>Kirim Email Undangan Admin via Gmail</span>
                    </div>
                    <div className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 mt-0.5">
                      Otomatis mengirim tautan aplikasi &amp; panduan login ke inbox email tujuan setelah disimpan.
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={sendInviteEmailInput}
                    onChange={(e) => setSendInviteEmailInput(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 cursor-pointer shrink-0"
                  />
                </label>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsSavingAdmin(false);
                    setIsAdminModalOpen(false);
                  }}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-xl transition cursor-pointer"
                >
                  {isSavingAdmin ? 'Tutup' : 'Batal'}
                </button>
                <button
                  type="submit"
                  disabled={isSavingAdmin}
                  className="inline-flex items-center gap-1.5 px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  {isSavingAdmin && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {isSavingAdmin
                      ? sendInviteEmailInput
                        ? 'Menyimpan & Mengirim Undangan...'
                        : 'Menyimpan ke Cloud...'
                      : sendInviteEmailInput &&
                        normalizeAdminEmail(adminEmailInput) !== normalizeAdminEmail(currentAdminEmail)
                      ? 'Simpan Admin & Kirim Undangan'
                      : 'Simpan Admin & Izin'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE WORKER MODAL */}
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
                  onError={(e) => {
                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                  }}
                  className="w-12 h-12 rounded-full object-cover border-2 border-red-500 shadow-xs bg-slate-200 shrink-0"
                />
              )}
              <div>
                <div className="font-bold text-slate-900 dark:text-white text-sm">
                  {workerToDelete.name}
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  Kode:{' '}
                  <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                    {workerToDelete.code}
                  </span>{' '}
                  • {workerToDelete.role}
                </div>
                <div className="text-[11px] text-slate-400">Divisi: {workerToDelete.department}</div>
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
                onClick={() => {
                  onDeleteWorker(workerToDelete.id);
                  setWorkerToDelete(null);
                }}
                className="flex items-center gap-1.5 px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl shadow-md transition cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Ya, Hapus Sekarang</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM CLEAR ALL WORKERS MODAL */}
      {showClearAllConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl animate-scaleIn space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                <Trash2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Kosongkan Semua Data Karyawan?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Seluruh {workers.length} karyawan saat ini akan dihapus agar Anda dapat mengisi atau mengimpor data baru.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowClearAllConfirm(false)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-xl transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  onClearAllWorkers();
                  setShowClearAllConfirm(false);
                  showNotice('info', 'Semua data karyawan telah dikosongkan.');
                }}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl shadow-md transition cursor-pointer"
              >
                Ya, Kosongkan Semua
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE ADMIN MODAL */}
      {adminToDelete && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl animate-scaleIn space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-xl bg-red-100 dark:bg-red-950/60 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                <UserCog className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Hapus Akses Admin?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Akun Google <strong>{adminToDelete.email}</strong> tidak lagi dapat mengakses halaman admin.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setAdminToDelete(null)}
                className="px-4 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-xl transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteAdminAccount(adminToDelete.id);
                  showNotice('info', `Admin ${adminToDelete.email} berhasil dihapus.`);
                  setAdminToDelete(null);
                }}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl shadow-md transition cursor-pointer"
              >
                Ya, Hapus Admin
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
