import { requireAdminSession } from '../_lib/auth.ts';
import { getSql, isDatabaseConfigured } from '../_lib/db.ts';
import { type ApiRequest, type ApiResponse, readJsonBody, sendJson } from '../_lib/http.ts';
import { getWitaDateString, getWitaTimeString } from '../_lib/timezone.ts';

interface AttendancePayload {
  id: string;
  workerId?: string;
  employee_id?: string;
  workerCode?: string;
  workerName?: string;
  department?: string;
  role?: string;
  date?: string;
  tanggal?: string;
  checkInTime?: string;
  checkOutTime?: string;
  status?: string;
  lateMinutes?: number;
  productiveHours?: number;
  overtimeMinutes?: number;
  recordedBy?: string;
  notes?: string;
  lokasi_lat?: number | null;
  lokasi_lng?: number | null;
  [key: string]: unknown;
}

function buildWitaTimestamptz(dateStr: string, timeStr?: string | null): string | null {
  if (!timeStr || !timeStr.trim() || timeStr === '-' || timeStr === '--:--') return null;
  const cleanTime = timeStr.trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(cleanTime)) return cleanTime;
  const match = /^(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(cleanTime);
  if (!match) return null;
  const hh = match[1].padStart(2, '0');
  const mm = match[2];
  const ss = match[3] || '00';
  return `${dateStr}T${hh}:${mm}:${ss}+08:00`;
}

function rowToAttendanceRecord(row: Record<string, unknown>) {
  const meta =
    row.metadata && typeof row.metadata === 'object'
      ? (row.metadata as Record<string, unknown>)
      : {};

  const rawDate = row.tanggal instanceof Date
    ? getWitaDateString(row.tanggal)
    : String(row.tanggal || '').slice(0, 10);

  const checkInTime =
    typeof meta.checkInTime === 'string' && meta.checkInTime
      ? meta.checkInTime
      : row.jam_masuk
      ? getWitaTimeString(new Date(String(row.jam_masuk)))
      : '';

  const checkOutTime =
    typeof meta.checkOutTime === 'string' && meta.checkOutTime
      ? meta.checkOutTime
      : row.jam_pulang
      ? getWitaTimeString(new Date(String(row.jam_pulang)))
      : undefined;

  return {
    ...meta,
    id: String(row.id),
    workerId: String(row.employee_id),
    workerCode: String(row.nip || meta.workerCode || ''),
    workerName: String(row.nama || meta.workerName || ''),
    department: String(row.divisi || meta.department || ''),
    role: String(row.jabatan || meta.role || ''),
    date: rawDate,
    checkInTime,
    ...(checkOutTime ? { checkOutTime } : {}),
    status: String(row.status || 'Hadir'),
    lateMinutes: Number(row.late_minutes || 0),
    productiveHours: Number(row.productive_hours || 0),
    overtimeMinutes: Number(row.overtime_minutes || 0),
    recordedBy: row.recorded_by ? String(row.recorded_by) : undefined,
    notes: row.notes ? String(row.notes) : undefined,
  };
}

function stripInlinePhotoFields(rec: AttendancePayload): Record<string, unknown> {
  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rec)) {
    if (key === 'faceSnapshot' || key === 'capturedPhotoUrl' || key === 'photoDataUrl') {
      continue;
    }
    if (typeof value === 'string' && value.startsWith('data:image/')) {
      continue;
    }
    sanitized[key] = value;
  }
  return sanitized;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const session = await requireAdminSession(req, res);
  if (!session) return;

  if (!isDatabaseConfigured()) {
    return sendJson(res, 503, {
      ok: false,
      error: 'DATABASE_URL Neon Postgres belum dikonfigurasi.',
    });
  }

  const method = (req.method || 'GET').toUpperCase();
  const sql = getSql();

  try {
    if (method === 'GET') {
      const rows = await sql`
        SELECT
          a.id, a.employee_id, a.tanggal, a.jam_masuk, a.jam_pulang, a.status,
          a.lokasi_lat, a.lokasi_lng, a.late_minutes, a.productive_hours,
          a.overtime_minutes, a.recorded_by, a.notes, a.metadata,
          e.nip, e.nama, e.divisi, e.jabatan
        FROM attendances a
        LEFT JOIN employees e ON e.id = a.employee_id
        ORDER BY a.tanggal DESC, a.created_at DESC
        LIMIT 10000
      `;
      return sendJson(res, 200, {
        ok: true,
        attendances: rows.map((r) => rowToAttendanceRecord(r as Record<string, unknown>)),
      });
    }

    if (method === 'POST' || method === 'PUT') {
      const body = await readJsonBody<{
        record?: AttendancePayload;
        records?: AttendancePayload[];
      }>(req);

      const list: AttendancePayload[] = Array.isArray(body.records)
        ? body.records
        : body.record
        ? [body.record]
        : [];

      if (list.length === 0) {
        return sendJson(res, 400, { ok: false, error: 'Data presensi tidak boleh kosong.' });
      }

      let savedCount = 0;
      for (const rec of list) {
        const id = String(rec.id || '').trim();
        const employeeId = String(rec.employee_id || rec.workerId || '').trim();
        const tanggal = String(rec.tanggal || rec.date || getWitaDateString()).slice(0, 10);
        if (!id || !employeeId || !/^\d{4}-\d{2}-\d{2}$/.test(tanggal)) continue;

        const jamMasuk = buildWitaTimestamptz(tanggal, rec.checkInTime);
        const jamPulang = buildWitaTimestamptz(tanggal, rec.checkOutTime);
        const status = String(rec.status || 'Hadir');
        const lateMinutes = Number(rec.lateMinutes || 0);
        const productiveHours = Number(rec.productiveHours || 0);
        const overtimeMinutes = Number(rec.overtimeMinutes || 0);
        const recordedBy = rec.recordedBy ? String(rec.recordedBy) : session.name;
        const notes = rec.notes ? String(rec.notes) : null;
        const lat = typeof rec.lokasi_lat === 'number' ? rec.lokasi_lat : null;
        const lng = typeof rec.lokasi_lng === 'number' ? rec.lokasi_lng : null;
        const metadataJson = JSON.stringify(stripInlinePhotoFields(rec));

        await sql`
          INSERT INTO attendances (
            id, employee_id, tanggal, jam_masuk, jam_pulang, status,
            lokasi_lat, lokasi_lng, late_minutes, productive_hours,
            overtime_minutes, recorded_by, notes, metadata
          )
          VALUES (
            ${id}, ${employeeId}, ${tanggal}::date, ${jamMasuk}::timestamptz, ${jamPulang}::timestamptz,
            ${status}, ${lat}, ${lng}, ${lateMinutes}, ${productiveHours},
            ${overtimeMinutes}, ${recordedBy}, ${notes}, ${metadataJson}::jsonb
          )
          ON CONFLICT (employee_id, tanggal) DO UPDATE SET
            jam_masuk = COALESCE(EXCLUDED.jam_masuk, attendances.jam_masuk),
            jam_pulang = COALESCE(EXCLUDED.jam_pulang, attendances.jam_pulang),
            status = EXCLUDED.status,
            lokasi_lat = COALESCE(EXCLUDED.lokasi_lat, attendances.lokasi_lat),
            lokasi_lng = COALESCE(EXCLUDED.lokasi_lng, attendances.lokasi_lng),
            late_minutes = EXCLUDED.late_minutes,
            productive_hours = EXCLUDED.productive_hours,
            overtime_minutes = EXCLUDED.overtime_minutes,
            recorded_by = EXCLUDED.recorded_by,
            notes = EXCLUDED.notes,
            metadata = EXCLUDED.metadata
        `;

        // Also mirror leave/absence entries into leave_requests for structured reporting
        if (['Izin', 'Sakit', 'Cuti', 'Absen'].includes(status)) {
          const kategori = typeof rec.absenceCategory === 'string' ? rec.absenceCategory : status;
          const alasan = typeof rec.absenceReason === 'string' ? rec.absenceReason : notes || '';
          const hasDoctor = Boolean(rec.hasDoctorNote);
          const attachment =
            typeof rec.attachmentFileName === 'string' ? rec.attachmentFileName : null;

          await sql`
            INSERT INTO leave_requests (
              id, employee_id, tanggal_mulai, tanggal_selesai, jenis,
              kategori, alasan, has_doctor_note, attachment_name, recorded_by
            )
            VALUES (
              ${id}, ${employeeId}, ${tanggal}::date, ${tanggal}::date, ${status},
              ${kategori}, ${alasan}, ${hasDoctor}, ${attachment}, ${recordedBy}
            )
            ON CONFLICT (id) DO UPDATE SET
              jenis = EXCLUDED.jenis,
              kategori = EXCLUDED.kategori,
              alasan = EXCLUDED.alasan,
              has_doctor_note = EXCLUDED.has_doctor_note,
              attachment_name = EXCLUDED.attachment_name,
              recorded_by = EXCLUDED.recorded_by
          `;
        }

        savedCount++;
      }

      return sendJson(res, 200, { ok: true, savedCount });
    }

    if (method === 'DELETE') {
      const body = await readJsonBody<{ ids?: string[] }>(req);
      const ids = Array.isArray(body.ids)
        ? body.ids.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        : [];
      if (ids.length === 0) {
        return sendJson(res, 400, { ok: false, error: 'Daftar ID presensi wajib diisi.' });
      }
      for (const id of ids) {
        await sql`DELETE FROM attendances WHERE id = ${id}`;
        await sql`DELETE FROM leave_requests WHERE id = ${id}`;
      }
      return sendJson(res, 200, { ok: true, deletedCount: ids.length });
    }

    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal memproses data presensi di Neon Postgres.',
    });
  }
}
