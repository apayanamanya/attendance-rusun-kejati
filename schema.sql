-- ============================================================================
-- SKEMA DATABASE NEON POSTGRES — SISTEM PRESENSI PEKERJA & KIOS QR BIOMETRIK
-- Zona Waktu Operasional: Asia/Makassar (WITA / UTC+8)
-- Jalankan seluruh skrip ini di Neon SQL Editor (100% Idempotent / Aman diulang)
-- ============================================================================

-- 1. Tabel Administrator (RBAC & Whitelist Google OAuth 2.0)
CREATE TABLE IF NOT EXISTS admins (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'SITE_OPERATOR'
    CHECK (role IN ('SUPER_ADMIN', 'HR_MANAGER', 'SITE_OPERATOR')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  custom_permissions JSONB,
  added_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admins_email_lower ON admins (LOWER(email));

-- 2. Tabel Master Pekerja (Employees)
CREATE TABLE IF NOT EXISTS employees (
  id TEXT PRIMARY KEY,
  nip TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  divisi TEXT NOT NULL,
  jabatan TEXT NOT NULL DEFAULT 'Pekerja Lapangan',
  qr_code_token TEXT NOT NULL UNIQUE,
  status_aktif BOOLEAN NOT NULL DEFAULT TRUE,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_employees_qr_token ON employees (qr_code_token);
CREATE INDEX IF NOT EXISTS idx_employees_divisi ON employees (divisi);

-- 3. Tabel Presensi Harian (Attendances — 1 baris per pekerja per tanggal WITA)
CREATE TABLE IF NOT EXISTS attendances (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  tanggal DATE NOT NULL,
  jam_masuk TIMESTAMPTZ,
  jam_pulang TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'Hadir',
  lokasi_lat DOUBLE PRECISION,
  lokasi_lng DOUBLE PRECISION,
  late_minutes INTEGER NOT NULL DEFAULT 0,
  productive_hours NUMERIC(6, 2) NOT NULL DEFAULT 0,
  overtime_minutes INTEGER NOT NULL DEFAULT 0,
  recorded_by TEXT,
  notes TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_attendances_employee_tanggal UNIQUE (employee_id, tanggal)
);

CREATE INDEX IF NOT EXISTS idx_attendances_tanggal ON attendances (tanggal DESC);
CREATE INDEX IF NOT EXISTS idx_attendances_employee_date ON attendances (employee_id, tanggal DESC);

-- 4. Tabel Pengajuan / Catatan Izin, Sakit, Cuti & Ketidakhadiran
CREATE TABLE IF NOT EXISTS leave_requests (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
  tanggal_mulai DATE NOT NULL,
  tanggal_selesai DATE NOT NULL,
  jenis TEXT NOT NULL CHECK (jenis IN ('Izin', 'Sakit', 'Cuti', 'Absen')),
  kategori TEXT,
  alasan TEXT,
  has_doctor_note BOOLEAN NOT NULL DEFAULT FALSE,
  attachment_name TEXT,
  recorded_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_leave_requests_employee ON leave_requests (employee_id, tanggal_mulai DESC);

-- 5. Tabel Log Audit & Anomali Kecurangan
CREATE TABLE IF NOT EXISTS fraud_logs (
  id TEXT PRIMARY KEY,
  employee_id TEXT REFERENCES employees(id) ON DELETE SET NULL,
  worker_code TEXT,
  worker_name TEXT,
  category TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'MEDIUM',
  description TEXT NOT NULL,
  resolved BOOLEAN NOT NULL DEFAULT FALSE,
  resolved_by TEXT,
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_fraud_logs_resolved ON fraud_logs (resolved, created_at DESC);

-- 6. Tabel Pengaturan Aplikasi (Profil Perusahaan, Geofence, Matriks RBAC, Digest)
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
