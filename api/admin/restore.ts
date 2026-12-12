import { requireAdminSession } from '../_lib/auth.ts';
import { getSql, isDatabaseConfigured } from '../_lib/db.ts';
import { type ApiRequest, type ApiResponse, readJsonBody, sendJson } from '../_lib/http.ts';
import { normalizeEmail } from '../_lib/timezone.ts';

interface BackupPayload {
  tables?: {
    admins?: Array<Record<string, unknown>>;
    employees?: Array<Record<string, unknown>>;
    attendances?: Array<Record<string, unknown>>;
    leave_requests?: Array<Record<string, unknown>>;
    fraud_logs?: Array<Record<string, unknown>>;
    app_settings?: Array<Record<string, unknown>>;
  };
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  // Strictly Super Admin only!
  const session = await requireAdminSession(req, res, { requireSuperAdmin: true });
  if (!session) return;

  if ((req.method || 'POST').toUpperCase() !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  }

  if (!isDatabaseConfigured()) {
    return sendJson(res, 503, {
      ok: false,
      error: 'DATABASE_URL Neon Postgres belum dikonfigurasi.',
    });
  }

  let payload: BackupPayload;
  try {
    payload = await readJsonBody<BackupPayload>(req);
  } catch (err) {
    return sendJson(res, 400, {
      ok: false,
      error: err instanceof Error ? err.message : 'File backup JSON tidak valid.',
    });
  }

  const tables = payload?.tables;
  if (!tables || typeof tables !== 'object') {
    return sendJson(res, 400, {
      ok: false,
      error: 'Format file cadangan tidak valid (objek "tables" tidak ditemukan).',
    });
  }

  const sql = getSql();
  const restored = {
    admins: 0,
    employees: 0,
    attendances: 0,
    leave_requests: 0,
    fraud_logs: 0,
    app_settings: 0,
  };

  try {
    // 1. Restore admins
    if (Array.isArray(tables.admins)) {
      for (const a of tables.admins) {
        const id = String(a.id || '').trim();
        const email = normalizeEmail(String(a.email || ''));
        const nama = String(a.nama || a.name || email).trim();
        const role =
          a.role === 'SUPER_ADMIN' || a.role === 'HR_MANAGER' || a.role === 'SITE_OPERATOR'
            ? a.role
            : 'SITE_OPERATOR';
        const active = a.active !== false;
        const customPerms = a.custom_permissions
          ? JSON.stringify(a.custom_permissions)
          : a.customPermissions
          ? JSON.stringify(a.customPermissions)
          : null;
        if (!id || !email) continue;

        await sql`
          INSERT INTO admins (id, email, nama, role, active, custom_permissions, added_by)
          VALUES (${id}, ${email}, ${nama}, ${role}, ${active}, ${customPerms}::jsonb, ${String(a.added_by || a.addedBy || session.email)})
          ON CONFLICT (email) DO UPDATE SET
            nama = EXCLUDED.nama,
            role = EXCLUDED.role,
            active = EXCLUDED.active,
            custom_permissions = EXCLUDED.custom_permissions
        `;
        restored.admins++;
      }
    }

    // 2. Restore employees
    if (Array.isArray(tables.employees)) {
      for (const e of tables.employees) {
        const id = String(e.id || '').trim();
        const nip = String(e.nip || e.code || '').trim();
        const nama = String(e.nama || e.name || '').trim();
        const divisi = String(e.divisi || e.department || 'Umum').trim();
        const jabatan = String(e.jabatan || e.role || 'Pekerja Lapangan').trim();
        const qrToken = String(e.qr_code_token || e.qrCodeToken || nip || id).trim();
        const statusAktif = e.status_aktif !== undefined ? Boolean(e.status_aktif) : e.active !== false;
        const meta = JSON.stringify(e.metadata && typeof e.metadata === 'object' ? e.metadata : e);
        if (!id || !nip || !nama) continue;

        await sql`
          INSERT INTO employees (id, nip, nama, divisi, jabatan, qr_code_token, status_aktif, metadata, updated_at)
          VALUES (${id}, ${nip}, ${nama}, ${divisi}, ${jabatan}, ${qrToken}, ${statusAktif}, ${meta}::jsonb, NOW())
          ON CONFLICT (id) DO UPDATE SET
            nip = EXCLUDED.nip,
            nama = EXCLUDED.nama,
            divisi = EXCLUDED.divisi,
            jabatan = EXCLUDED.jabatan,
            qr_code_token = EXCLUDED.qr_code_token,
            status_aktif = EXCLUDED.status_aktif,
            metadata = EXCLUDED.metadata,
            updated_at = NOW()
        `;
        restored.employees++;
      }
    }

    // 3. Restore attendances
    if (Array.isArray(tables.attendances)) {
      for (const r of tables.attendances) {
        const id = String(r.id || '').trim();
        const empId = String(r.employee_id || r.workerId || '').trim();
        const tanggal = String(r.tanggal || r.date || '').slice(0, 10);
        if (!id || !empId || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) continue;

        const jamMasuk = r.jam_masuk ? String(r.jam_masuk) : null;
        const jamPulang = r.jam_pulang ? String(r.jam_pulang) : null;
        const status = String(r.status || 'Hadir');
        const lat = typeof r.lokasi_lat === 'number' ? r.lokasi_lat : null;
        const lng = typeof r.lokasi_lng === 'number' ? r.lokasi_lng : null;
        const lateMinutes = Number(r.late_minutes ?? r.lateMinutes ?? 0);
        const productiveHours = Number(r.productive_hours ?? r.productiveHours ?? 0);
        const overtimeMinutes = Number(r.overtime_minutes ?? r.overtimeMinutes ?? 0);
        const recordedBy = r.recorded_by ? String(r.recorded_by) : r.recordedBy ? String(r.recordedBy) : null;
        const notes = r.notes ? String(r.notes) : null;
        const meta = JSON.stringify(r.metadata && typeof r.metadata === 'object' ? r.metadata : r);

        await sql`
          INSERT INTO attendances (
            id, employee_id, tanggal, jam_masuk, jam_pulang, status,
            lokasi_lat, lokasi_lng, late_minutes, productive_hours,
            overtime_minutes, recorded_by, notes, metadata
          )
          VALUES (
            ${id}, ${empId}, ${tanggal}::date, ${jamMasuk}::timestamptz, ${jamPulang}::timestamptz,
            ${status}, ${lat}, ${lng}, ${lateMinutes}, ${productiveHours},
            ${overtimeMinutes}, ${recordedBy}, ${notes}, ${meta}::jsonb
          )
          ON CONFLICT (employee_id, tanggal) DO UPDATE SET
            jam_masuk = EXCLUDED.jam_masuk,
            jam_pulang = EXCLUDED.jam_pulang,
            status = EXCLUDED.status,
            lokasi_lat = EXCLUDED.lokasi_lat,
            lokasi_lng = EXCLUDED.lokasi_lng,
            late_minutes = EXCLUDED.late_minutes,
            productive_hours = EXCLUDED.productive_hours,
            overtime_minutes = EXCLUDED.overtime_minutes,
            recorded_by = EXCLUDED.recorded_by,
            notes = EXCLUDED.notes,
            metadata = EXCLUDED.metadata
        `;
        restored.attendances++;
      }
    }

    // 4. Restore leave_requests
    if (Array.isArray(tables.leave_requests)) {
      for (const lv of tables.leave_requests) {
        const id = String(lv.id || '').trim();
        const empId = String(lv.employee_id || '').trim();
        const start = String(lv.tanggal_mulai || '').slice(0, 10);
        const end = String(lv.tanggal_selesai || start).slice(0, 10);
        const jenis = String(lv.jenis || 'Izin');
        if (!id || !empId || !/^\d{4}-\d{2}-\d{2}$/.test(start)) continue;
        if (!['Izin', 'Sakit', 'Cuti', 'Absen'].includes(jenis)) continue;

        await sql`
          INSERT INTO leave_requests (
            id, employee_id, tanggal_mulai, tanggal_selesai, jenis,
            kategori, alasan, has_doctor_note, attachment_name, recorded_by
          )
          VALUES (
            ${id}, ${empId}, ${start}::date, ${end}::date, ${jenis},
            ${lv.kategori ? String(lv.kategori) : null},
            ${lv.alasan ? String(lv.alasan) : null},
            ${Boolean(lv.has_doctor_note)},
            ${lv.attachment_name ? String(lv.attachment_name) : null},
            ${lv.recorded_by ? String(lv.recorded_by) : session.email}
          )
          ON CONFLICT (id) DO UPDATE SET
            tanggal_mulai = EXCLUDED.tanggal_mulai,
            tanggal_selesai = EXCLUDED.tanggal_selesai,
            jenis = EXCLUDED.jenis,
            kategori = EXCLUDED.kategori,
            alasan = EXCLUDED.alasan,
            has_doctor_note = EXCLUDED.has_doctor_note,
            attachment_name = EXCLUDED.attachment_name
        `;
        restored.leave_requests++;
      }
    }

    // 5. Restore fraud_logs
    if (Array.isArray(tables.fraud_logs)) {
      for (const fl of tables.fraud_logs) {
        const id = String(fl.id || '').trim();
        const category = String(fl.category || 'ANOMALI');
        const severity = String(fl.severity || 'MEDIUM');
        const description = String(fl.description || '').trim();
        if (!id || !description) continue;

        await sql`
          INSERT INTO fraud_logs (
            id, employee_id, worker_code, worker_name, category, severity,
            description, resolved, resolved_by, resolved_at
          )
          VALUES (
            ${id},
            ${fl.employee_id ? String(fl.employee_id) : null},
            ${fl.worker_code ? String(fl.worker_code) : null},
            ${fl.worker_name ? String(fl.worker_name) : null},
            ${category}, ${severity}, ${description},
            ${Boolean(fl.resolved)},
            ${fl.resolved_by ? String(fl.resolved_by) : null},
            ${fl.resolved_at ? String(fl.resolved_at) : null}::timestamptz
          )
          ON CONFLICT (id) DO UPDATE SET
            description = EXCLUDED.description,
            resolved = EXCLUDED.resolved,
            resolved_by = EXCLUDED.resolved_by,
            resolved_at = EXCLUDED.resolved_at
        `;
        restored.fraud_logs++;
      }
    }

    // 6. Restore app_settings
    if (Array.isArray(tables.app_settings)) {
      for (const st of tables.app_settings) {
        const key = String(st.key || '').trim();
        if (!key || key.length > 80) continue;
        const val = JSON.stringify(st.value ?? {});
        await sql`
          INSERT INTO app_settings (key, value, updated_by, updated_at)
          VALUES (${key}, ${val}::jsonb, ${session.email}, NOW())
          ON CONFLICT (key) DO UPDATE SET
            value = EXCLUDED.value,
            updated_by = EXCLUDED.updated_by,
            updated_at = NOW()
        `;
        restored.app_settings++;
      }
    }

    return sendJson(res, 200, {
      ok: true,
      restoredBy: session.email,
      restored,
      message: `Pemulihan database selesai (${restored.employees} pekerja, ${restored.attendances} presensi, ${restored.admins} admin).`,
    });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal memulihkan cadangan JSON ke Neon Postgres.',
    });
  }
}
