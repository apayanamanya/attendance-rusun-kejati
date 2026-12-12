import { getAuthenticatedAdmin } from '../_lib/auth.ts';
import { type ApiRequest, type ApiResponse, sendJson } from '../_lib/http.ts';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if ((req.method || 'GET').toUpperCase() !== 'GET') {
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  }

  const admin = await getAuthenticatedAdmin(req);
  if (!admin) {
    return sendJson(res, 200, {
      ok: true,
      authenticated: false,
      user: null,
    });
  }

  return sendJson(res, 200, {
    ok: true,
    authenticated: true,
    user: admin,
  });
}
