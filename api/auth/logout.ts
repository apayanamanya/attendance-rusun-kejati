import { clearAdminSessionCookie } from '../_lib/auth.ts';
import { type ApiRequest, type ApiResponse, sendJson } from '../_lib/http.ts';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  const method = (req.method || 'POST').toUpperCase();
  if (method !== 'POST' && method !== 'GET') {
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  }

  clearAdminSessionCookie(res, req);
  return sendJson(res, 200, { ok: true, message: 'Logout berhasil.' });
}
