import crypto from 'node:crypto';
import { getSql, isDatabaseConfigured } from '../_lib/db.ts';
import { type ApiRequest, type ApiResponse, readJsonBody, sendJson } from '../_lib/http.ts';
import {
  APP_TIMEZONE,
  evaluateCheckInStatusWita,
  evaluateDuplicateScan,
  getWitaDateString,
  getWitaTimeString,
} from '../_lib/timezone.ts';

interface ScanRequestBody {
  qr_code_token?: string;
  lokasi_lat?: number | null;
  lokasi_lng?: number | null;
  recorded_by?: string;
  verification_method?: string;
  biometric_score?: number;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if ((req.method || 'GET').toUpperCase() !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Gunakan metode POST untuk scan presensi.' });
  }

  if (!isDatabaseConfigured()) {
    return sendJson(res, 503, {
      ok: false,
      code: 'DB_NOT_CONFIGURED',
      error: 'Database Neon Postgres (DATABASE_URL) belum dikonfigurasi.',
    });
  }

  let body: ScanRequestBody;
  try {
    body = await readJsonBody<ScanRequestBody>(req);
  } catch (err) {
    return sendJson(res, 400, {
      ok: false,
      error: err instanceof Error ? err.message : 'Format JSON tidak valid.',
    });
  }

  const rawToken = typeof body.qr_code_token === 'string' ? body.qr_code_token.trim() : '';
  if (!rawToken || rawToken.length > 160) {
    return sendJson(res, 400, {
      ok: false,
      error: 'Token QR atau NIP pekerja wajib diisi.',
    });
  }

  const lat =
    typeof body.lokasi_lat === 'number' && Number.isFinite(body.lokasi_lat)
      ? body.lokasi_lat
      : null;
  const lng =
    typeof body.lokasi_lng === 'number' && Number.isFinite(body.lokasi_lng)
      ? body.lokasi_lng
      : null;

  try {
    const sql = getSql();

    // Public endpoint: strictly look up ONLY the single matching active employee (never expose full roster!)
    const empRows = await sql`
      SELECT id, nip, nama, divisi, jabatan, qr_code_token, metadata
      FROM employees
      WHERE status_aktif = TRUE
        AND (qr_code_token = ${rawToken} OR UPPER(nip) = UPPER(${rawToken}))
      LIMIT 1
    `;

    const employee = empRows[0] as
      | {
          id: string;
          nip: string;
          nama: string;
          divisi: string;
          jabatan: string;
          qr_code_token: string;
          metadata?: Record<string, unknown>;
        }
      | undefined;

    if (!employee) {
      return sendJson(res, 404, {
        ok: false,
        code: 'EMPLOYEE_NOT_FOUND',
        error: 'QR Code atau NIP pekerja tidak terdaftar atau sudah nonaktif.',
      });
    }

    const now = new Date();
    const tanggalWita = getWitaDateString(now);
    const timeWita = getWitaTimeString(now);

    const existingRows = await sql`
      SELECT id, tanggal, jam_masuk, jam_pulang, status, late_minutes
      FROM attendances
      WHERE employee_id = ${employee.id}
        AND tanggal = ${tanggalWita}::date
      LIMIT 1
    `;

    const existing = existingRows[0] as
      | {
          id: string;
          tanggal: string;
          jam_masuk: string | null;
          jam_pulang: string | null;
          status: string;
          late_minutes: number;
        }
      | undefined;

    const decision = evaluateDuplicateScan(existing?.jam_masuk, existing?.jam_pulang, now.getTime(), 5);

    if (decision.action === 'DUPLICATE_TOO_SOON') {
      return sendJson(res, 409, {
        ok: false,
        code: 'DUPLICATE_TOO_SOON',
        waitSecondsRemaining: decision.waitSecondsRemaining,
        waitMinutesRemaining: decision.waitMinutesRemaining,
        error: `Scan duplikat ditolak. Scan pulang baru dapat dilakukan minimal 5 menit setelah scan masuk (tunggu ~${decision.waitMinutesRemaining} menit lagi).`,
      });
    }

    if (decision.action === 'ALREADY_COMPLETED') {
      return sendJson(res, 409, {
        ok: false,
        code: 'ALREADY_COMPLETED',
        error: `${employee.nama} (${employee.nip}) sudah menyelesaikan absen masuk dan pulang hari ini.`,
      });
    }

    const recordedBy =
      typeof body.recorded_by === 'string' && body.recorded_by.trim()
        ? body.recorded_by.trim().slice(0, 120)
        : 'Terminal Kios QR';

    if (decision.action === 'CHECK_IN') {
      const shiftStart =
        typeof employee.metadata?.shiftStartTime === 'string'
          ? employee.metadata.shiftStartTime
          : '08:00';
      const evalStatus = evaluateCheckInStatusWita(timeWita, shiftStart, 10);
      const attendanceId = `att-${crypto.randomUUID().slice(0, 12)}`;
      const extraMeta = JSON.stringify({
        verificationMethod: body.verification_method || 'QR_SCAN',
        biometricMatchScore: typeof body.biometric_score === 'number' ? body.biometric_score : 95,
        timezone: APP_TIMEZONE,
      });

      const inserted = await sql`
        INSERT INTO attendances (
          id, employee_id, tanggal, jam_masuk, status,
          lokasi_lat, lokasi_lng, late_minutes, recorded_by, metadata
        )
        VALUES (
          ${attendanceId}, ${employee.id}, ${tanggalWita}::date, ${now.toISOString()}::timestamptz,
          ${evalStatus.status}, ${lat}, ${lng}, ${evalStatus.lateMinutes}, ${recordedBy}, ${extraMeta}::jsonb
        )
        RETURNING id, tanggal, jam_masuk, jam_pulang, status, late_minutes
      `;

      return sendJson(res, 200, {
        ok: true,
        action: 'CHECK_IN',
        timezone: APP_TIMEZONE,
        tanggal: tanggalWita,
        waktuWita: timeWita,
        employee: {
          id: employee.id,
          nip: employee.nip,
          nama: employee.nama,
          divisi: employee.divisi,
          jabatan: employee.jabatan,
        },
        attendance: inserted[0],
        message: `Absen masuk berhasil dicatat untuk ${employee.nama} pukul ${timeWita} WITA (${evalStatus.status}).`,
      });
    }

    // CHECK_OUT (>= 5 minutes since jam_masuk)
    const updated = await sql`
      UPDATE attendances
      SET jam_pulang = ${now.toISOString()}::timestamptz,
          productive_hours = ${decision.productiveHours},
          overtime_minutes = ${decision.overtimeMinutes},
          lokasi_lat = COALESCE(${lat}, lokasi_lat),
          lokasi_lng = COALESCE(${lng}, lokasi_lng)
      WHERE id = ${existing!.id}
      RETURNING id, tanggal, jam_masuk, jam_pulang, status, late_minutes, productive_hours, overtime_minutes
    `;

    return sendJson(res, 200, {
      ok: true,
      action: 'CHECK_OUT',
      timezone: APP_TIMEZONE,
      tanggal: tanggalWita,
      waktuWita: timeWita,
      employee: {
        id: employee.id,
        nip: employee.nip,
        nama: employee.nama,
        divisi: employee.divisi,
        jabatan: employee.jabatan,
      },
      attendance: updated[0],
      message: `Absen pulang berhasil dicatat untuk ${employee.nama} pukul ${timeWita} WITA.`,
    });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      error:
        err instanceof Error
          ? `Gagal memproses scan absensi: ${err.message}`
          : 'Gagal memproses scan absensi.',
    });
  }
}
