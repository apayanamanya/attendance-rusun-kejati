import {
  ACCESS_DENIED_MESSAGE,
  OAUTH_STATE_COOKIE_NAME,
  authorizeGoogleAdminEmail,
  clearAdminSessionCookie,
  clearOAuthStateCookie,
  setAdminSessionCookie,
  signAdminSessionToken,
} from '../_lib/auth.ts';
import {
  type ApiRequest,
  type ApiResponse,
  escapeHtml,
  getAppBaseUrl,
  getQueryParam,
  parseCookies,
  sendHtml,
} from '../_lib/http.ts';

function renderOAuthResultPage(params: {
  ok: boolean;
  message: string;
  user?: {
    id: string;
    email: string;
    name: string;
    picture?: string;
    role: string;
    isSuperAdmin: boolean;
  };
  errorCode?: string;
}): string {
  const payload = params.ok
    ? { type: 'OAUTH_AUTH_SUCCESS', user: params.user }
    : { type: 'OAUTH_AUTH_ERROR', error: params.message, code: params.errorCode || 'auth_failed' };

  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
  const redirectTarget = params.ok
    ? '/'
    : `/?auth_error=${encodeURIComponent(params.message)}`;

  return `<!doctype html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${params.ok ? 'Login Admin Berhasil' : 'Akses Ditolak'}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; }
    .card { max-width: 420px; width: 100%; background: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 24px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,0.4); }
    h1 { font-size: 18px; margin: 0 0 8px; color: ${params.ok ? '#34d399' : '#f87171'}; }
    p { font-size: 13px; color: #cbd5e1; line-height: 1.5; margin: 0 0 16px; }
    a { display: inline-block; padding: 10px 18px; border-radius: 10px; background: #4f46e5; color: #fff; text-decoration: none; font-size: 13px; font-weight: 700; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(params.ok ? 'Login Admin Berhasil' : 'Akses Ditolak')}</h1>
    <p>${escapeHtml(params.message)}</p>
    <a href="${escapeHtml(redirectTarget)}">Kembali ke Aplikasi</a>
  </div>
  <script>
    (function () {
      var payload = ${safeJson};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, '*');
          setTimeout(function () { window.close(); }, ${params.ok ? 250 : 1800});
          return;
        }
      } catch (e) {}
      setTimeout(function () {
        window.location.href = ${JSON.stringify(redirectTarget).replace(/</g, '\\u003c')};
      }, ${params.ok ? 300 : 1800});
    })();
  </script>
</body>
</html>`;
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  if ((req.method || 'GET').toUpperCase() !== 'GET') {
    return sendHtml(
      res,
      405,
      renderOAuthResultPage({ ok: false, message: 'Method not allowed.' })
    );
  }

  const oauthError = getQueryParam(req, 'error');
  if (oauthError) {
    clearOAuthStateCookie(res, req);
    return sendHtml(
      res,
      400,
      renderOAuthResultPage({
        ok: false,
        message: 'Proses login Google dibatalkan atau ditolak oleh pengguna.',
        errorCode: oauthError,
      })
    );
  }

  const code = getQueryParam(req, 'code');
  const state = getQueryParam(req, 'state');
  const cookies = parseCookies(req);
  const expectedState = cookies[OAUTH_STATE_COOKIE_NAME];
  clearOAuthStateCookie(res, req);

  if (!code) {
    return sendHtml(
      res,
      400,
      renderOAuthResultPage({
        ok: false,
        message: 'Kode otorisasi Google tidak ditemukan.',
      })
    );
  }

  if (expectedState && state !== expectedState) {
    return sendHtml(
      res,
      400,
      renderOAuthResultPage({
        ok: false,
        message: 'Validasi keamanan sesi OAuth gagal (state tidak cocok). Silakan coba login ulang.',
      })
    );
  }

  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    return sendHtml(
      res,
      503,
      renderOAuthResultPage({
        ok: false,
        message: 'GOOGLE_CLIENT_ID atau GOOGLE_CLIENT_SECRET belum dikonfigurasi di server.',
      })
    );
  }

  const baseUrl = getAppBaseUrl(req);
  const redirectUri = `${baseUrl}/api/auth/callback`;

  try {
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    const tokenData = (await tokenRes.json()) as {
      access_token?: string;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenData.access_token) {
      return sendHtml(
        res,
        401,
        renderOAuthResultPage({
          ok: false,
          message:
            tokenData.error_description ||
            'Gagal menukar kode otorisasi Google. Pastikan Redirect URI sudah sesuai.',
        })
      );
    }

    const userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    if (!userInfoRes.ok) {
      return sendHtml(
        res,
        401,
        renderOAuthResultPage({
          ok: false,
          message: 'Gagal membaca profil Akun Google Anda.',
        })
      );
    }

    const profile = (await userInfoRes.json()) as {
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    if (!profile.email || profile.email_verified === false) {
      clearAdminSessionCookie(res, req);
      return sendHtml(
        res,
        403,
        renderOAuthResultPage({
          ok: false,
          message: ACCESS_DENIED_MESSAGE,
          errorCode: 'email_unverified',
        })
      );
    }

    const authResult = await authorizeGoogleAdminEmail({
      email: profile.email,
      name: profile.name || profile.email,
      picture: profile.picture,
    });

    if (!authResult.allowed) {
      clearAdminSessionCookie(res, req);
      return sendHtml(
        res,
        403,
        renderOAuthResultPage({
          ok: false,
          message: ACCESS_DENIED_MESSAGE,
          errorCode: 'not_admin',
        })
      );
    }

    const jwt = await signAdminSessionToken(authResult.admin);
    setAdminSessionCookie(res, req, jwt);

    return sendHtml(
      res,
      200,
      renderOAuthResultPage({
        ok: true,
        message: `Selamat datang, ${authResult.admin.name} (${authResult.admin.email}). Mengalihkan ke aplikasi...`,
        user: authResult.admin,
      })
    );
  } catch (err) {
    clearAdminSessionCookie(res, req);
    return sendHtml(
      res,
      500,
      renderOAuthResultPage({
        ok: false,
        message:
          err instanceof Error
            ? `Terjadi kesalahan saat proses login Google: ${err.message}`
            : 'Terjadi kesalahan saat proses login Google.',
      })
    );
  }
}
