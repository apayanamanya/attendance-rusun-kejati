import { getSql, isDatabaseConfigured, isTableMissingError } from './_lib/db.ts';
import { type ApiRequest, type ApiResponse, sendJson } from './_lib/http.ts';
import { APP_TIMEZONE, getWitaDateString, getWitaTimeString } from './_lib/timezone.ts';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if ((req.method || 'GET').toUpperCase() !== 'GET') {
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  }

  const now = new Date();
  const witaDate = getWitaDateString(now);
  const witaTime = getWitaTimeString(now);

  if (!isDatabaseConfigured()) {
    return sendJson(res, 200, {
      ok: false,
      configured: false,
      connected: false,
      schemaReady: false,
      timezone: APP_TIMEZONE,
      serverDateWita: witaDate,
      serverTimeWita: `${witaDate} ${witaTime} WITA`,
      counts: {
        admins: 0,
        employees: 0,
        attendances: 0,
        leave_requests: 0,
        fraud_logs: 0,
        app_settings: 0,
      },
      message:
        'DATABASE_URL belum diatur. Tambahkan Neon Postgres Connection String pada Environment Variables Vercel.',
    });
  }

  const startedAt = Date.now();
  try {
    const sql = getSql();
    await sql`SELECT 1 AS ping`;

    try {
      const [adminsRes, empRes, attRes, leaveRes, fraudRes, settingsRes] = await Promise.all([
        sql`SELECT COUNT(*)::int AS count FROM admins`,
        sql`SELECT COUNT(*)::int AS count FROM employees`,
        sql`SELECT COUNT(*)::int AS count FROM attendances`,
        sql`SELECT COUNT(*)::int AS count FROM leave_requests`,
        sql`SELECT COUNT(*)::int AS count FROM fraud_logs`,
        sql`SELECT COUNT(*)::int AS count FROM app_settings`,
      ]);

      return sendJson(res, 200, {
        ok: true,
        configured: true,
        connected: true,
        schemaReady: true,
        latencyMs: Date.now() - startedAt,
        timezone: APP_TIMEZONE,
        serverDateWita: witaDate,
        serverTimeWita: `${witaDate} ${witaTime} WITA`,
        counts: {
          admins: Number(adminsRes[0]?.count ?? 0),
          employees: Number(empRes[0]?.count ?? 0),
          attendances: Number(attRes[0]?.count ?? 0),
          leave_requests: Number(leaveRes[0]?.count ?? 0),
          fraud_logs: Number(fraudRes[0]?.count ?? 0),
          app_settings: Number(settingsRes[0]?.count ?? 0),
        },
        message: 'Terhubung ke database Neon Postgres.',
      });
    } catch (tableErr) {
      if (isTableMissingError(tableErr)) {
        return sendJson(res, 200, {
          ok: false,
          configured: true,
          connected: true,
          schemaReady: false,
          latencyMs: Date.now() - startedAt,
          timezone: APP_TIMEZONE,
          serverDateWita: witaDate,
          serverTimeWita: `${witaDate} ${witaTime} WITA`,
          counts: {
            admins: 0,
            employees: 0,
            attendances: 0,
            leave_requests: 0,
            fraud_logs: 0,
            app_settings: 0,
          },
          message:
            'Terhubung ke Neon Postgres, namun tabel belum dibuat. Jalankan skrip schema.sql di Neon SQL Editor.',
        });
      }
      throw tableErr;
    }
  } catch (err) {
    return sendJson(res, 503, {
      ok: false,
      configured: true,
      connected: false,
      schemaReady: false,
      latencyMs: Date.now() - startedAt,
      timezone: APP_TIMEZONE,
      serverDateWita: witaDate,
      serverTimeWita: `${witaDate} ${witaTime} WITA`,
      counts: {
        admins: 0,
        employees: 0,
        attendances: 0,
        leave_requests: 0,
        fraud_logs: 0,
        app_settings: 0,
      },
      message:
        err instanceof Error
          ? `Gagal terhubung ke Neon Postgres: ${err.message}`
          : 'Gagal terhubung ke Neon Postgres.',
    });
  }
}
