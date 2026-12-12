import crypto from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { getSql, isDatabaseConfigured, isTableMissingError } from './db.ts';
import {
  type ApiRequest,
  type ApiResponse,
  appendSetCookie,
  buildCookieString,
  parseCookies,
  sendJson,
  verifyMutationOrigin,
} from './http.ts';
import { isEmailAuthorizedAdmin, normalizeEmail, parseAdminEmailsEnv } from './timezone.ts';

export const SESSION_COOKIE_NAME = 'absensi_admin_session';
export const OAUTH_STATE_COOKIE_NAME = 'absensi_oauth_state';
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7; // 7 days
export const ACCESS_DENIED_MESSAGE =
  'Akses Ditolak: Akun Google Anda tidak terdaftar sebagai Admin';

export type SessionAdminRole = 'SUPER_ADMIN' | 'HR_MANAGER' | 'SITE_OPERATOR';

export interface SessionAdmin {
  id: string;
  email: string;
  name: string;
  picture?: string;
  role: SessionAdminRole;
  isSuperAdmin: boolean;
}

// Ephemeral fallback only for unconfigured local preview (never hardcoded!)
let ephemeralSecretBytes: Uint8Array | null = null;

function getJwtSecretBytes(): Uint8Array {
  const envSecret = (process.env.AUTH_SECRET || '').trim();
  if (envSecret.length >= 16) {
    return new TextEncoder().encode(envSecret);
  }
  if (!ephemeralSecretBytes) {
    ephemeralSecretBytes = crypto.randomBytes(32);
  }
  return ephemeralSecretBytes;
}

export async function signAdminSessionToken(admin: SessionAdmin): Promise<string> {
  return new SignJWT({
    email: admin.email,
    name: admin.name,
    picture: admin.picture || '',
    role: admin.role,
    isSuperAdmin: admin.isSuperAdmin,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(admin.id)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(getJwtSecretBytes());
}

export async function verifyAdminSessionToken(token: string): Promise<SessionAdmin | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes(), {
      algorithms: ['HS256'],
    });
    const email = normalizeEmail(typeof payload.email === 'string' ? payload.email : '');
    if (!email) return null;
    const roleRaw = typeof payload.role === 'string' ? payload.role : 'SITE_OPERATOR';
    const role: SessionAdminRole =
      roleRaw === 'SUPER_ADMIN' || roleRaw === 'HR_MANAGER' || roleRaw === 'SITE_OPERATOR'
        ? roleRaw
        : 'SITE_OPERATOR';

    return {
      id: typeof payload.sub === 'string' && payload.sub ? payload.sub : `adm-${email}`,
      email,
      name: typeof payload.name === 'string' && payload.name ? payload.name : email,
      picture: typeof payload.picture === 'string' && payload.picture ? payload.picture : undefined,
      role,
      isSuperAdmin: role === 'SUPER_ADMIN' || Boolean(payload.isSuperAdmin),
    };
  } catch {
    return null;
  }
}

export function setAdminSessionCookie(res: ApiResponse, req: ApiRequest, token: string): void {
  appendSetCookie(
    res,
    buildCookieString({
      name: SESSION_COOKIE_NAME,
      value: token,
      maxAgeSeconds: SESSION_MAX_AGE_SECONDS,
      req,
    })
  );
}

export function clearAdminSessionCookie(res: ApiResponse, req: ApiRequest): void {
  appendSetCookie(
    res,
    buildCookieString({
      name: SESSION_COOKIE_NAME,
      value: '',
      maxAgeSeconds: 0,
      req,
    })
  );
}

export function setOAuthStateCookie(res: ApiResponse, req: ApiRequest, state: string): void {
  appendSetCookie(
    res,
    buildCookieString({
      name: OAUTH_STATE_COOKIE_NAME,
      value: state,
      maxAgeSeconds: 600, // 10 minutes
      req,
    })
  );
}

export function clearOAuthStateCookie(res: ApiResponse, req: ApiRequest): void {
  appendSetCookie(
    res,
    buildCookieString({
      name: OAUTH_STATE_COOKIE_NAME,
      value: '',
      maxAgeSeconds: 0,
      req,
    })
  );
}

export async function getAuthenticatedAdmin(req: ApiRequest): Promise<SessionAdmin | null> {
  const cookies = parseCookies(req);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return null;
  return verifyAdminSessionToken(token);
}

export async function requireAdminSession(
  req: ApiRequest,
  res: ApiResponse,
  options?: { requireSuperAdmin?: boolean }
): Promise<SessionAdmin | null> {
  if (!verifyMutationOrigin(req)) {
    sendJson(res, 403, {
      ok: false,
      error: 'Permintaan lintas origin ditolak demi keamanan sesi.',
    });
    return null;
  }

  const session = await getAuthenticatedAdmin(req);
  if (!session) {
    sendJson(res, 401, {
      ok: false,
      error: 'Sesi Admin tidak valid atau sudah berakhir. Silakan login kembali dengan Google.',
    });
    return null;
  }

  if (options?.requireSuperAdmin && !session.isSuperAdmin) {
    sendJson(res, 403, {
      ok: false,
      error: 'Akses ditolak. Fitur ini khusus Super Admin.',
    });
    return null;
  }

  return session;
}

/**
 * Checks whether an email from Google OAuth is authorized via ADMIN_EMAILS or active DB admins table.
 * If authorized via ADMIN_EMAILS and DB is ready, ensures the admin row exists in Neon Postgres.
 */
export async function authorizeGoogleAdminEmail(params: {
  email: string;
  name: string;
  picture?: string;
}): Promise<
  | { allowed: true; admin: SessionAdmin }
  | { allowed: false; message: string }
> {
  const cleanEmail = normalizeEmail(params.email);
  if (!cleanEmail) {
    return { allowed: false, message: ACCESS_DENIED_MESSAGE };
  }

  let dbAdmins: Array<{
    id: string;
    email: string;
    nama: string;
    role: string;
    active: boolean;
  }> = [];

  if (isDatabaseConfigured()) {
    try {
      const sql = getSql();
      const rows = await sql`
        SELECT id, email, nama, role, active
        FROM admins
        WHERE LOWER(email) = ${cleanEmail}
        LIMIT 1
      `;
      dbAdmins = rows as Array<{
        id: string;
        email: string;
        nama: string;
        role: string;
        active: boolean;
      }>;
    } catch (err) {
      if (!isTableMissingError(err)) {
        console.warn('Neon admins lookup warning:', err instanceof Error ? err.message : String(err));
      }
    }
  }

  const check = isEmailAuthorizedAdmin(cleanEmail, process.env.ADMIN_EMAILS, dbAdmins);
  if (!check.authorized) {
    return { allowed: false, message: ACCESS_DENIED_MESSAGE };
  }

  const matchedDb = dbAdmins[0];
  const envAdmins = parseAdminEmailsEnv(process.env.ADMIN_EMAILS);
  const isEnvAdmin = envAdmins.includes(cleanEmail);

  const resolvedRole: SessionAdminRole = isEnvAdmin
    ? 'SUPER_ADMIN'
    : matchedDb?.role === 'SUPER_ADMIN' ||
      matchedDb?.role === 'HR_MANAGER' ||
      matchedDb?.role === 'SITE_OPERATOR'
    ? matchedDb.role
    : 'SITE_OPERATOR';

  const adminId =
    matchedDb?.id ||
    `adm-${crypto.createHash('sha256').update(cleanEmail).digest('hex').slice(0, 16)}`;
  const adminName = params.name?.trim() || matchedDb?.nama || cleanEmail;

  // Ensure env-whitelisted admin is persisted in admins table when DB is ready
  if (isDatabaseConfigured() && isEnvAdmin && !matchedDb) {
    try {
      const sql = getSql();
      await sql`
        INSERT INTO admins (id, email, nama, role, active, added_by)
        VALUES (${adminId}, ${cleanEmail}, ${adminName}, ${resolvedRole}, TRUE, 'ENV_ADMIN_EMAILS')
        ON CONFLICT (email) DO UPDATE
        SET nama = EXCLUDED.nama, active = TRUE
      `;
    } catch {
      // Non-fatal if schema.sql has not been executed yet
    }
  }

  return {
    allowed: true,
    admin: {
      id: adminId,
      email: cleanEmail,
      name: adminName,
      picture: params.picture,
      role: resolvedRole,
      isSuperAdmin: resolvedRole === 'SUPER_ADMIN',
    },
  };
}
