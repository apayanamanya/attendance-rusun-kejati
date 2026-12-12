import crypto from 'node:crypto';
import { setOAuthStateCookie } from '../_lib/auth.ts';
import {
  type ApiRequest,
  type ApiResponse,
  getAppBaseUrl,
  getQueryParam,
  sendJson,
  sendRedirect,
} from '../_lib/http.ts';

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if ((req.method || 'GET').toUpperCase() !== 'GET') {
    return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
  }

  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();

  if (!clientId || !clientSecret) {
    return sendJson(res, 503, {
      ok: false,
      error:
        'Google OAuth 2.0 belum dikonfigurasi. Tambahkan GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET di Environment Variables Vercel.',
    });
  }

  const baseUrl = getAppBaseUrl(req);
  const redirectUri = `${baseUrl}/api/auth/callback`;
  const state = crypto.randomBytes(24).toString('hex');

  setOAuthStateCookie(res, req, state);

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    access_type: 'online',
    prompt: 'select_account',
    state,
  });

  const authUrl = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  const format = getQueryParam(req, 'format');

  if (format === 'json') {
    return sendJson(res, 200, { ok: true, url: authUrl, redirectUri });
  }

  return sendRedirect(res, authUrl, 302);
}
