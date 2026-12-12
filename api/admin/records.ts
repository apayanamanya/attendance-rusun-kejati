import { requireAdminSession } from '../_lib/auth.ts';
import { getSql, isDatabaseConfigured } from '../_lib/db.ts';
import {
  type ApiRequest,
  type ApiResponse,
  getQueryParam,
  readJsonBody,
  sendJson,
} from '../_lib/http.ts';
import { getMailerConfigStatus, sendAutomatedEmail } from '../_lib/mailer.ts';
import { normalizeEmail } from '../_lib/timezone.ts';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const session = await requireAdminSession(req, res);
  if (!session) return;

  const resource = (getQueryParam(req, 'resource') || '').trim().toLowerCase();
  const method = (req.method || 'GET').toUpperCase();

  // 0. AUTOMATED BACKGROUND EMAIL SENDER (Gmail SMTP App Password / Resend)
  if (resource === 'send_email') {
    if (method === 'GET') {
      const status = getMailerConfigStatus();
      return sendJson(res, 200, { ok: true, ...status });
    }
    if (method === 'POST') {
      try {
        const body = await readJsonBody<{
          to?: string | string[];
          subject?: string;
          text?: string;
          html?: string;
          fromName?: string;
          replyTo?: string;
        }>(req);

        const result = await sendAutomatedEmail({
          to: body.to || [],
          subject: body.subject || '',
          text: body.text,
          html: body.html,
          fromName: body.fromName,
          replyTo: body.replyTo || session.email,
        });

        const httpStatus = result.ok
          ? 200
          : result.code === 'MAILER_NOT_CONFIGURED'
          ? 503
          : result.code === 'INVALID_INPUT'
          ? 400
          : 502;
        return sendJson(res, httpStatus, result);
      } catch (err) {
        return sendJson(res, 400, {
          ok: false,
          error: err instanceof Error ? err.message : 'Format permintaan email tidak valid.',
        });
      }
    }
    return sendJson(res, 405, { ok: false, error: 'Gunakan GET atau POST untuk send_email.' });
  }

  if (!isDatabaseConfigured()) {
    return sendJson(res, 503, {
      ok: false,
      error: 'DATABASE_URL Neon Postgres belum dikonfigurasi.',
    });
  }

  const sql = getSql();

  try {
    // 1. ADMINS (RBAC Whitelist Management)
    if (resource === 'admins') {
      if (method === 'GET') {
        const rows = await sql`
          SELECT id, email, nama, role, active, custom_permissions, added_by, created_at
          FROM admins
          ORDER BY created_at ASC
        `;
        return sendJson(res, 200, {
          ok: true,
          admins: rows.map((r) => ({
            id: String(r.id),
            email: String(r.email),
            name: String(r.nama),
            role: String(r.role),
            active: r.active !== false,
            ...(r.custom_permissions ? { customPermissions: r.custom_permissions } : {}),
            addedBy: r.added_by ? String(r.added_by) : 'Sistem',
            addedAt: r.created_at ? new Date(String(r.created_at)).toISOString() : new Date().toISOString(),
          })),
        });
      }

      if (method === 'POST' || method === 'PUT') {
        const body = await readJsonBody<{
          admins?: Array<{
            id: string;
            email: string;
            name?: string;
            nama?: string;
            role?: string;
            active?: boolean;
            customPermissions?: unknown;
            addedBy?: string;
          }>;
        }>(req);

        const list = Array.isArray(body.admins) ? body.admins : [];
        if (list.length === 0) {
          return sendJson(res, 400, { ok: false, error: 'Daftar admin kosong.' });
        }

        let savedCount = 0;
        for (const acc of list) {
          const email = normalizeEmail(acc.email);
          const id = String(acc.id || '').trim();
          const nama = String(acc.nama || acc.name || email).trim();
          const role =
            acc.role === 'SUPER_ADMIN' || acc.role === 'HR_MANAGER' || acc.role === 'SITE_OPERATOR'
              ? acc.role
              : 'SITE_OPERATOR';
          const active = acc.active !== false;
          const customPerms = acc.customPermissions ? JSON.stringify(acc.customPermissions) : null;
          const addedBy = String(acc.addedBy || session.email);

          if (!id || !email || !email.includes('@')) continue;

          await sql`
            INSERT INTO admins (id, email, nama, role, active, custom_permissions, added_by)
            VALUES (${id}, ${email}, ${nama}, ${role}, ${active}, ${customPerms}::jsonb, ${addedBy})
            ON CONFLICT (email) DO UPDATE SET
              nama = EXCLUDED.nama,
              role = EXCLUDED.role,
              active = EXCLUDED.active,
              custom_permissions = EXCLUDED.custom_permissions
          `;
          savedCount++;
        }

        return sendJson(res, 200, { ok: true, savedCount });
      }

      if (method === 'DELETE') {
        const id = getQueryParam(req, 'id');
        if (!id) {
          return sendJson(res, 400, { ok: false, error: 'ID admin wajib diisi.' });
        }
        await sql`DELETE FROM admins WHERE id = ${id}`;
        return sendJson(res, 200, { ok: true });
      }
    }

    // 2. APP SETTINGS (Company Profile, Geofence, Role Permissions, Daily Digest)
    if (resource === 'settings') {
      if (method === 'GET') {
        const key = getQueryParam(req, 'key');
        if (key) {
          const rows = await sql`
            SELECT key, value, updated_by, updated_at
            FROM app_settings
            WHERE key = ${key}
            LIMIT 1
          `;
          return sendJson(res, 200, {
            ok: true,
            setting: rows[0] || null,
          });
        }
        const rows = await sql`SELECT key, value, updated_by, updated_at FROM app_settings`;
        const settingsMap: Record<string, unknown> = {};
        for (const r of rows) {
          settingsMap[String(r.key)] = r.value;
        }
        return sendJson(res, 200, { ok: true, settings: settingsMap });
      }

      if (method === 'POST' || method === 'PUT') {
        const body = await readJsonBody<{ key?: string; value?: unknown }>(req);
        const key = typeof body.key === 'string' ? body.key.trim() : '';
        if (!key || key.length > 80 || !/^[a-z0-9_:-]+$/i.test(key)) {
          return sendJson(res, 400, { ok: false, error: 'Key pengaturan tidak valid.' });
        }
        const valJson = JSON.stringify(body.value ?? {});
        await sql`
          INSERT INTO app_settings (key, value, updated_by, updated_at)
          VALUES (${key}, ${valJson}::jsonb, ${session.email}, NOW())
          ON CONFLICT (key) DO UPDATE SET
            value = EXCLUDED.value,
            updated_by = EXCLUDED.updated_by,
            updated_at = NOW()
        `;
        return sendJson(res, 200, { ok: true, key });
      }
    }

    // 3. FRAUD LOGS
    if (resource === 'fraud_logs') {
      if (method === 'GET') {
        const rows = await sql`
          SELECT id, employee_id, worker_code, worker_name, category, severity, description, resolved, resolved_by, resolved_at, created_at
          FROM fraud_logs
          ORDER BY created_at DESC
          LIMIT 500
        `;
        return sendJson(res, 200, { ok: true, fraud_logs: rows });
      }

      if (method === 'POST' || method === 'PUT') {
        const body = await readJsonBody<{
          id?: string;
          employeeId?: string;
          workerCode?: string;
          workerName?: string;
          category?: string;
          severity?: string;
          description?: string;
          resolved?: boolean;
          resolvedBy?: string;
          resolvedAt?: string;
        }>(req);

        const id = String(body.id || `fraud-${Date.now()}`).trim();
        const category = String(body.category || 'ANOMALI').trim();
        const severity = String(body.severity || 'MEDIUM').trim();
        const description = String(body.description || '').trim();
        if (!description) {
          return sendJson(res, 400, { ok: false, error: 'Deskripsi log kecurangan wajib diisi.' });
        }

        await sql`
          INSERT INTO fraud_logs (
            id, employee_id, worker_code, worker_name, category, severity,
            description, resolved, resolved_by, resolved_at
          )
          VALUES (
            ${id}, ${body.employeeId || null}, ${body.workerCode || null}, ${body.workerName || null},
            ${category}, ${severity}, ${description}, ${Boolean(body.resolved)},
            ${body.resolvedBy || null}, ${body.resolvedAt || null}::timestamptz
          )
          ON CONFLICT (id) DO UPDATE SET
            description = EXCLUDED.description,
            resolved = EXCLUDED.resolved,
            resolved_by = EXCLUDED.resolved_by,
            resolved_at = EXCLUDED.resolved_at
        `;
        return sendJson(res, 200, { ok: true, id });
      }
    }

    // 4. LEAVE REQUESTS
    if (resource === 'leaves') {
      if (method === 'GET') {
        const rows = await sql`
          SELECT id, employee_id, tanggal_mulai, tanggal_selesai, jenis, kategori, alasan, has_doctor_note, attachment_name, recorded_by, created_at
          FROM leave_requests
          ORDER BY tanggal_mulai DESC
          LIMIT 500
        `;
        return sendJson(res, 200, { ok: true, leave_requests: rows });
      }
    }

    return sendJson(res, 400, {
      ok: false,
      error: 'Parameter resource tidak dikenal. Gunakan admins, settings, fraud_logs, atau leaves.',
    });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal mengakses database Neon Postgres.',
    });
  }
}
