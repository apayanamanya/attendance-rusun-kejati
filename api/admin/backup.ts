import { requireAdminSession } from '../_lib/auth.ts';
import { getSql, isDatabaseConfigured } from '../_lib/db.ts';
import { type ApiRequest, type ApiResponse, sendJson } from '../_lib/http.ts';
import { APP_TIMEZONE, getWitaDateString } from '../_lib/timezone.ts';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const session = await requireAdminSession(req, res);
  if (!session) return;

  if ((req.method || 'GET').toUpperCase() !== 'GET') {
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  }

  if (!isDatabaseConfigured()) {
    return sendJson(res, 503, {
      ok: false,
      error: 'DATABASE_URL Neon Postgres belum dikonfigurasi.',
    });
  }

  try {
    const sql = getSql();
    const [admins, employees, attendances, leave_requests, fraud_logs, app_settings] =
      await Promise.all([
        sql`SELECT * FROM admins ORDER BY created_at ASC`,
        sql`SELECT * FROM employees ORDER BY nama ASC`,
        sql`SELECT * FROM attendances ORDER BY tanggal DESC, created_at DESC`,
        sql`SELECT * FROM leave_requests ORDER BY tanggal_mulai DESC`,
        sql`SELECT * FROM fraud_logs ORDER BY created_at DESC`,
        sql`SELECT * FROM app_settings ORDER BY key ASC`,
      ]);

    const backupDateWita = getWitaDateString(new Date());

    return sendJson(res, 200, {
      ok: true,
      backupVersion: 'neon-postgres-v1',
      exportedAt: new Date().toISOString(),
      exportedBy: session.email,
      timezone: APP_TIMEZONE,
      backupDateWita,
      filename: `backup-absensi-${backupDateWita}.json`,
      counts: {
        admins: admins.length,
        employees: employees.length,
        attendances: attendances.length,
        leave_requests: leave_requests.length,
        fraud_logs: fraud_logs.length,
        app_settings: app_settings.length,
      },
      tables: {
        admins,
        employees,
        attendances,
        leave_requests,
        fraud_logs,
        app_settings,
      },
    });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal membuat backup JSON dari Neon Postgres.',
    });
  }
}
