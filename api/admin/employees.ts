import { requireAdminSession } from '../_lib/auth.ts';
import { getSql, isDatabaseConfigured } from '../_lib/db.ts';
import {
  type ApiRequest,
  type ApiResponse,
  getQueryParam,
  readJsonBody,
  sendJson,
} from '../_lib/http.ts';

interface WorkerPayload {
  id: string;
  code?: string;
  nip?: string;
  name?: string;
  nama?: string;
  department?: string;
  divisi?: string;
  role?: string;
  jabatan?: string;
  qr_code_token?: string;
  active?: boolean;
  status_aktif?: boolean;
  [key: string]: unknown;
}

function rowToWorker(row: Record<string, unknown>) {
  const meta =
    row.metadata && typeof row.metadata === 'object'
      ? (row.metadata as Record<string, unknown>)
      : {};

  return {
    ...meta,
    id: String(row.id),
    code: String(row.nip),
    name: String(row.nama),
    department: String(row.divisi),
    role: String(row.jabatan || meta.role || 'Pekerja Lapangan'),
    active: row.status_aktif !== false,
    qrCodeToken: String(row.qr_code_token || row.nip),
  };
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
        SELECT id, nip, nama, divisi, jabatan, qr_code_token, status_aktif, metadata, created_at
        FROM employees
        ORDER BY nama ASC
      `;
      return sendJson(res, 200, {
        ok: true,
        employees: rows.map((r) => rowToWorker(r as Record<string, unknown>)),
      });
    }

    if (method === 'POST' || method === 'PUT') {
      const body = await readJsonBody<{ worker?: WorkerPayload; workers?: WorkerPayload[] }>(req);
      const list: WorkerPayload[] = Array.isArray(body.workers)
        ? body.workers
        : body.worker
        ? [body.worker]
        : [];

      if (list.length === 0) {
        return sendJson(res, 400, { ok: false, error: 'Data pekerja tidak boleh kosong.' });
      }

      let savedCount = 0;
      for (const item of list) {
        const id = String(item.id || '').trim();
        const nip = String(item.nip || item.code || '').trim();
        const nama = String(item.nama || item.name || '').trim();
        const divisi = String(item.divisi || item.department || 'Umum').trim();
        const jabatan = String(item.jabatan || item.role || 'Pekerja Lapangan').trim();
        const qrToken = String(item.qr_code_token || item.qrCodeToken || nip || id).trim();
        const statusAktif = item.status_aktif !== undefined ? Boolean(item.status_aktif) : item.active !== false;

        if (!id || !nip || !nama) continue;

        const metadataJson = JSON.stringify(item);

        await sql`
          INSERT INTO employees (id, nip, nama, divisi, jabatan, qr_code_token, status_aktif, metadata, updated_at)
          VALUES (${id}, ${nip}, ${nama}, ${divisi}, ${jabatan}, ${qrToken}, ${statusAktif}, ${metadataJson}::jsonb, NOW())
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
        savedCount++;
      }

      return sendJson(res, 200, { ok: true, savedCount });
    }

    if (method === 'DELETE') {
      const id = getQueryParam(req, 'id');
      const body = id ? {} : await readJsonBody<{ id?: string; ids?: string[] }>(req);
      const idsToDelete: string[] = [];
      if (id) idsToDelete.push(id);
      if (body.id) idsToDelete.push(body.id);
      if (Array.isArray(body.ids)) {
        body.ids.forEach((v) => {
          if (typeof v === 'string' && v.trim()) idsToDelete.push(v.trim());
        });
      }

      if (idsToDelete.length === 0) {
        return sendJson(res, 400, { ok: false, error: 'ID pekerja wajib disertakan.' });
      }

      for (const targetId of idsToDelete) {
        await sql`DELETE FROM employees WHERE id = ${targetId}`;
      }

      return sendJson(res, 200, { ok: true, deletedCount: idsToDelete.length });
    }

    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal memproses data pekerja di Neon Postgres.',
    });
  }
}
