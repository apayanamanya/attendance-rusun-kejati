import React, { useState, useEffect } from 'react';
import {
  User,
  HardHat,
  Upload,
  Image as ImageIcon,
  Check,
  X,
  Plus,
  Briefcase,
  Building2,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import {
  Worker,
  validateWorker,
  DEFAULT_SILHOUETTE_AVATAR,
  DEFAULT_SUPERVISOR_GROUPS,
  resolveWorkerSupervisorGroup,
  resolveDefaultHelmetColor,
  hasWorkerPhoto,
} from '../utils/attendanceLogic';
import { SearchableDepartmentSelect } from './SearchableDepartmentSelect';

interface WorkerFormModalProps {
  isOpen: boolean;
  onClose: () => void;
  workerToEdit?: Worker | null;
  onSaveWorker: (worker: Worker) => void;
  onDeleteWorker?: (workerId: string) => void;
  roles: string[];
  departments: string[];
  supervisorGroups?: string[];
  allWorkers?: Worker[];
  leaderNames?: string[];
  onAddNewRole: (role: string) => void;
  onAddNewDept: (dept: string) => void;
  onAddNewSupervisorGroup?: (group: string) => void;
  onAddNewLeaderName?: (name: string) => void;
  workersCount: number;
}

export const WorkerFormModal: React.FC<WorkerFormModalProps> = ({
  isOpen,
  onClose,
  workerToEdit,
  onSaveWorker,
  onDeleteWorker,
  roles,
  departments,
  supervisorGroups = DEFAULT_SUPERVISOR_GROUPS,
  allWorkers = [],
  leaderNames = [],
  onAddNewRole,
  onAddNewDept,
  onAddNewSupervisorGroup,
  onAddNewLeaderName,
  workersCount,
}) => {
  const isEditing = Boolean(workerToEdit);

  // Form states
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [department, setDepartment] = useState('');
  const [supervisorGroup, setSupervisorGroup] = useState('Kepala Tukang');
  const [bloodType, setBloodType] = useState('');
  const [helmetColor, setHelmetColor] = useState<Worker['helmetColor']>('Kuning');
  const [personalPhone, setPersonalPhone] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [shiftStartTime, setShiftStartTime] = useState('08:00');
  const [shiftEndTime, setShiftEndTime] = useState('17:00');
  const [active, setActive] = useState(true);

  // Inline quick-add role and dept states
  const [isAddingNewRoleInline, setIsAddingNewRoleInline] = useState(false);
  const [inlineNewRole, setInlineNewRole] = useState('');
  const [isAddingNewDeptInline, setIsAddingNewDeptInline] = useState(false);
  const [inlineNewDept, setInlineNewDept] = useState('');

  // Inline error feedback
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Populate or reset form whenever modal opens or workerToEdit changes
  useEffect(() => {
    if (!isOpen) return;

    if (workerToEdit) {
      setCode(workerToEdit.code);
      setName(workerToEdit.name);
      setRole(workerToEdit.role);
      setDepartment(workerToEdit.department);
      setSupervisorGroup(resolveWorkerSupervisorGroup(workerToEdit));
      setBloodType(workerToEdit.bloodType || '');
      setHelmetColor(workerToEdit.helmetColor);
      setPersonalPhone(workerToEdit.personalPhone || '');
      setEmergencyContact(workerToEdit.emergencyContact === 'Belum diisi' ? '' : workerToEdit.emergencyContact || '');
      setAvatarUrl(workerToEdit.avatarUrl || '');
      setShiftStartTime(workerToEdit.shiftStartTime || '08:00');
      setShiftEndTime(workerToEdit.shiftEndTime || '17:00');
      setActive(workerToEdit.active);
    } else {
      const initialRole = roles[0] || 'Mandor Sipil';
      const initialGroup = resolveWorkerSupervisorGroup({ role: initialRole });
      setCode(`EMP-${100 + workersCount + 1}`);
      setName('');
      setRole(initialRole);
      setDepartment(departments[0] || 'Konstruksi Sipil');
      setSupervisorGroup(initialGroup);
      setBloodType('');
      setHelmetColor(resolveDefaultHelmetColor(initialRole, initialGroup));
      setPersonalPhone('');
      setEmergencyContact('');
      setAvatarUrl('');
      setShiftStartTime('08:00');
      setShiftEndTime('17:00');
      setActive(true);
    }
    setValidationErrors([]);
    setUploadError(null);
    setIsAddingNewRoleInline(false);
    setIsAddingNewDeptInline(false);
  }, [workerToEdit, isOpen]);

  if (!isOpen) return null;

  // Handle local file upload for worker photo
  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setUploadError('Mohon pilih file gambar yang valid (PNG, JPG, WebP).');
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      setUploadError('Ukuran file foto maksimal 2 MB.');
      return;
    }

    setUploadError(null);
    const reader = new FileReader();
    reader.onload = (event) => {
      if (typeof event.target?.result === 'string') {
        setAvatarUrl(event.target.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleRoleChange = (nextRole: string) => {
    setRole(nextRole);
    const nextGroup = resolveWorkerSupervisorGroup({ role: nextRole });
    setSupervisorGroup(nextGroup);
    if (!isEditing) {
      setHelmetColor(resolveDefaultHelmetColor(nextRole, nextGroup));
    }
  };

  const handleInlineSaveRole = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!inlineNewRole.trim()) return;
    const cleaned = inlineNewRole.trim();
    onAddNewRole(cleaned);
    handleRoleChange(cleaned);
    setInlineNewRole('');
    setIsAddingNewRoleInline(false);
  };

  const handleInlineSaveDept = (e: React.MouseEvent) => {
    e.preventDefault();
    if (!inlineNewDept.trim()) return;
    onAddNewDept(inlineNewDept.trim());
    setDepartment(inlineNewDept.trim());
    setInlineNewDept('');
    setIsAddingNewDeptInline(false);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const validation = validateWorker({
      name,
      code,
      role,
      department,
    });

    if (!validation.valid) {
      setValidationErrors(validation.errors);
      return;
    }
    setValidationErrors([]);

    const savedWorker: Worker = {
      id: workerToEdit ? workerToEdit.id : `w-${Date.now()}`,
      code: code.trim().toUpperCase(),
      name: name.trim(),
      role: role.trim(),
      department: department.trim(),
      supervisorGroup: supervisorGroup.trim() || resolveWorkerSupervisorGroup({ role }),
      bloodType,
      helmetColor,
      personalPhone: personalPhone.trim() || undefined,
      emergencyContact: emergencyContact.trim() || 'Belum diisi',
      avatarUrl: hasWorkerPhoto(avatarUrl) ? avatarUrl.trim() : '',
      shiftStartTime,
      shiftEndTime,
      faceFeatureToken: workerToEdit ? workerToEdit.faceFeatureToken : `token_${Date.now()}`,
      active,
    };

    onSaveWorker(savedWorker);
    onClose();
  };

  const presetAvatars = [
    'https://images.unsplash.com/photo-1540569014015-19a7be504e3a?w=150&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150&auto=format&fit=crop&q=80',
    'https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=150&auto=format&fit=crop&q=80',
  ];

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full p-6 shadow-2xl animate-scaleIn max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-indigo-600/10 dark:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <HardHat className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {isEditing ? 'Edit Data Pekerja' : 'Tambah Tenaga Kerja Baru'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {isEditing
                  ? `Perbarui profil, jabatan, shift, dan foto ${workerToEdit?.name}`
                  : 'Daftarkan pekerja proyek untuk dibuatkan QR Code & Stiker Helm'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 pt-4">
          {/* Validation & Upload Errors Banner */}
          {validationErrors.length > 0 && (
            <div className="p-3 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 rounded-xl text-xs text-red-700 dark:text-red-300 space-y-1 animate-fadeIn">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-red-500 shrink-0" />
                <span>Mohon lengkapi data wajib berikut:</span>
              </div>
              <ul className="list-disc list-inside text-[11px] space-y-0.5 pl-1">
                {validationErrors.map((err, i) => (
                  <li key={i}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          {uploadError && (
            <div className="p-2.5 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 rounded-xl text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>{uploadError}</span>
            </div>
          )}

          {/* Photo & Avatar Section (Opsional) */}
          <div className="flex items-center gap-4 p-3 bg-slate-50 dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700">
            {hasWorkerPhoto(avatarUrl) && (
              <div className="relative shrink-0">
                <img
                  src={avatarUrl.trim()}
                  alt="Worker Preview"
                  onError={() => setAvatarUrl('')}
                  className="w-16 h-16 rounded-full object-cover border-2 border-indigo-600 shadow-xs bg-slate-200"
                />
                {bloodType.trim() && (
                  <span className="absolute -bottom-1 -right-1 text-[9px] font-bold px-1.5 py-0.2 rounded-full bg-slate-900 text-white border border-white">
                    {bloodType}
                  </span>
                )}
              </div>
            )}

            <div className="flex-1 space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-xs font-semibold cursor-pointer transition shadow-xs">
                  <Upload className="w-3.5 h-3.5" />
                  Unggah Foto (Opsional)
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>
                {hasWorkerPhoto(avatarUrl) ? (
                  <button
                    type="button"
                    onClick={() => setAvatarUrl('')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold cursor-pointer transition"
                    title="Hapus foto pekerja"
                  >
                    <X className="w-3.5 h-3.5" />
                    Hapus Foto
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Tanpa foto — nama &amp; QR tetap tampil rapi
                  </span>
                )}
              </div>

              <input
                type="url"
                placeholder="Atau URL foto (kosongkan jika tidak ada foto)"
                value={avatarUrl === DEFAULT_SILHOUETTE_AVATAR ? '' : avatarUrl}
                onChange={(e) => setAvatarUrl(e.target.value)}
                className="w-full text-xs py-1 px-2.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100"
              />

              <div className="flex items-center gap-1.5 pt-0.5">
                <span className="text-[10px] text-slate-400">Contoh URL:</span>
                {presetAvatars.map((url, i) => (
                  <img
                    key={i}
                    src={url}
                    alt={`Preset ${i}`}
                    onClick={() => setAvatarUrl(url)}
                    className="w-5 h-5 rounded-full object-cover cursor-pointer hover:scale-110 transition border"
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Code & Blood Type */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="worker-code-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Kode ID Pekerja <span className="text-red-500">*</span>
              </label>
              <input
                id="worker-code-input"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="EMP-101"
                className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 font-mono font-bold"
                required
              />
            </div>

            <div>
              <label htmlFor="worker-bloodtype-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Golongan Darah <span className="text-slate-400 font-normal">(Opsional)</span>
              </label>
              <select
                id="worker-bloodtype-select"
                value={bloodType}
                onChange={(e) => setBloodType(e.target.value)}
                className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 font-semibold"
              >
                <option value="">— Kosongkan (Tidak Ada) —</option>
                {/* Standar Tanpa Rhesus */}
                <option value="A">Gol. A (Tanpa Rhesus)</option>
                <option value="B">Gol. B (Tanpa Rhesus)</option>
                <option value="AB">Gol. AB (Tanpa Rhesus)</option>
                <option value="O">Gol. O (Tanpa Rhesus)</option>
                {/* Rhesus Positif (+) */}
                <option value="A+">Gol. A (Rh+)</option>
                <option value="B+">Gol. B (Rh+)</option>
                <option value="AB+">Gol. AB (Rh+)</option>
                <option value="O+">Gol. O (Rh+)</option>
                {/* Rhesus Negatif (-) */}
                <option value="A-">Gol. A (Rh-)</option>
                <option value="B-">Gol. B (Rh-)</option>
                <option value="AB-">Gol. AB (Rh-)</option>
                <option value="O-">Gol. O (Rh-)</option>
              </select>
            </div>
          </div>

          {/* Full Name */}
          <div>
            <label htmlFor="worker-name-input" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
              Nama Lengkap Pekerja <span className="text-red-500">*</span>
            </label>
            <input
              id="worker-name-input"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Bambang Santoso"
              className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 font-bold"
              required
            />
          </div>

          {/* Role / Jabatan (Pekerjaan) with Quick Inline Add */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Pekerjaan / Jabatan <span className="text-red-500">*</span>
              </label>
              <button
                type="button"
                onClick={() => setIsAddingNewRoleInline(!isAddingNewRoleInline)}
                className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                {isAddingNewRoleInline ? 'Batal Tambah' : '+ Tambah Pekerjaan Baru'}
              </button>
            </div>

            {isAddingNewRoleInline ? (
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Ketik nama pekerjaan / jabatan baru..."
                  value={inlineNewRole}
                  onChange={(e) => setInlineNewRole(e.target.value)}
                  className="flex-1 text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-indigo-400 rounded-lg text-slate-800 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleInlineSaveRole}
                  className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-semibold"
                >
                  Simpan
                </button>
              </div>
            ) : (
              <select
                value={role}
                onChange={(e) => handleRoleChange(e.target.value)}
                className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100"
                required
              >
                {Array.from(new Set([...roles, role].filter(Boolean))).map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Department / Divisi with Quick Inline Add */}
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Divisi / Departemen Proyek <span className="text-red-500">*</span>
              </label>
              <button
                type="button"
                onClick={() => setIsAddingNewDeptInline(!isAddingNewDeptInline)}
                className="text-[11px] text-indigo-600 dark:text-indigo-400 font-semibold hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                {isAddingNewDeptInline ? 'Batal Tambah' : '+ Tambah Divisi Baru'}
              </button>
            </div>

            {isAddingNewDeptInline ? (
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Ketik nama divisi / departemen baru..."
                  value={inlineNewDept}
                  onChange={(e) => setInlineNewDept(e.target.value)}
                  className="flex-1 text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-indigo-400 rounded-lg text-slate-800 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={handleInlineSaveDept}
                  className="px-3 py-1.5 bg-indigo-600 text-white rounded-lg text-xs font-semibold"
                >
                  Simpan
                </button>
              </div>
            ) : (
              <SearchableDepartmentSelect
                options={departments}
                value={department}
                onChange={setDepartment}
                allowAdd
                onAddNew={(val) => {
                  onAddNewDept(val);
                  setDepartment(val);
                }}
                placeholder="Pilih atau cari divisi / departemen..."
              />
            )}
          </div>

          {/* Personal Phone & Emergency Contact */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="worker-personal-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Nomor Pribadi / WhatsApp
              </label>
              <input
                id="worker-personal-phone"
                type="tel"
                placeholder="Contoh: 0812-3456-7890"
                value={personalPhone}
                onChange={(e) => setPersonalPhone(e.target.value)}
                className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="worker-emergency-contact" className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Nomor Darurat (Keluarga / Kerabat)
              </label>
              <input
                id="worker-emergency-contact"
                type="text"
                placeholder="Nama & No. HP Darurat"
                value={emergencyContact}
                onChange={(e) => setEmergencyContact(e.target.value)}
                className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100"
              />
            </div>
          </div>

          {/* Shift & Overtime Rate */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Jam Masuk Shift
              </label>
              <input
                type="time"
                value={shiftStartTime}
                onChange={(e) => setShiftStartTime(e.target.value)}
                className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Jam Pulang Shift
              </label>
              <input
                type="time"
                value={shiftEndTime}
                onChange={(e) => setShiftEndTime(e.target.value)}
                className="w-full text-xs py-2 px-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-800 dark:text-slate-100 font-mono"
              />
            </div>
          </div>

          {/* Actions */}
          <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
            {isEditing && workerToEdit && onDeleteWorker ? (
              <button
                type="button"
                onClick={() => {
                  onDeleteWorker(workerToEdit.id);
                  onClose();
                }}
                className="flex items-center gap-1 px-3 py-2 bg-red-50 hover:bg-red-100 dark:bg-red-950/40 dark:hover:bg-red-900/40 text-red-600 dark:text-red-400 text-xs font-bold rounded-lg border border-red-200 dark:border-red-800 transition cursor-pointer"
                title="Hapus pekerja ini dari sistem"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus Pekerja Ini</span>
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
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
                {isEditing ? 'Simpan Perubahan Data' : 'Daftarkan Pekerja Baru'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
