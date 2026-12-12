import type { IncomingMessage, ServerResponse } from 'node:http';

export interface ApiRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
  cookies?: Record<string, string>;
  body?: unknown;
}

export interface ApiResponse extends ServerResponse {
  status?: (code: number) => ApiResponse;
  json?: (data: unknown) => void;
  send?: (body: string | Buffer) => void;
  redirect?: (statusOrUrl: number | string, url?: string) => void;
}

export function sendJson(res: ApiResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

export function sendHtml(res: ApiResponse, statusCode: number, html: string): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(html);
}

export function sendRedirect(res: ApiResponse, location: string, statusCode: number = 302): void {
  res.statusCode = statusCode;
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

export function appendSetCookie(res: ApiResponse, cookieHeader: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', [cookieHeader]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing.map(String), cookieHeader]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieHeader]);
  }
}

export function parseCookies(req: ApiRequest): Record<string, string> {
  if (req.cookies && typeof req.cookies === 'object') {
    return req.cookies;
  }
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header) return out;

  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

export function getQueryParam(req: ApiRequest, key: string): string | undefined {
  if (req.query && key in req.query) {
    const val = req.query[key];
    return Array.isArray(val) ? val[0] : val;
  }
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    const val = url.searchParams.get(key);
    return val === null ? undefined : val;
  } catch {
    return undefined;
  }
}

export async function readJsonBody<T = Record<string, unknown>>(req: ApiRequest): Promise<T> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      try {
        return JSON.parse(req.body) as T;
      } catch {
        return {} as T;
      }
    }
    return req.body as T;
  }

  return new Promise<T>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    const MAX_BYTES = 10 * 1024 * 1024; // 10MB max for JSON backup restore

    req.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_BYTES) {
        reject(new Error('Payload terlalu besar (maksimal 10 MB).'));
        return;
      }
      chunks.push(buf);
    });

    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({} as T);
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({} as T);
        return;
      }
      try {
        resolve(JSON.parse(raw) as T);
      } catch {
        reject(new Error('Format body JSON tidak valid.'));
      }
    });

    req.on('error', reject);
  });
}

function isLocalHostValue(raw: string): boolean {
  return /^(https?:\/\/)?(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?(\/|$)/i.test(raw.trim());
}

export function getAppBaseUrl(req: ApiRequest): string {
  const forwardedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();

  // 1. Live non-localhost host from Vercel / Cloud Run / custom domain proxy
  if (forwardedHost && !isLocalHostValue(forwardedHost)) {
    const proto = forwardedProto === 'http' ? 'http' : 'https';
    return `${proto}://${forwardedHost}`;
  }

  // 2. Platform-injected preview URL (e.g. AI Studio APP_URL) when running behind localhost dev port
  const appUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (appUrl && /^https?:\/\//i.test(appUrl) && !isLocalHostValue(appUrl)) {
    return appUrl;
  }

  // 3. Explicit non-localhost AUTH_URL
  const authUrl = (process.env.AUTH_URL || '').trim().replace(/\/+$/, '');
  if (authUrl && /^https?:\/\//i.test(authUrl) && !isLocalHostValue(authUrl)) {
    return authUrl;
  }

  // 4. Vercel deployment URL
  const vercelUrl = (process.env.VERCEL_URL || '').trim();
  if (vercelUrl) {
    return vercelUrl.startsWith('http')
      ? vercelUrl.replace(/\/+$/, '')
      : `https://${vercelUrl}`;
  }

  // 5. Local development fallback
  if (authUrl && /^https?:\/\//i.test(authUrl)) {
    return authUrl;
  }
  const proto = forwardedProto === 'https' ? 'https' : 'http';
  return `${proto}://${forwardedHost || 'localhost:3000'}`;
}

export function isHttpsRequest(req: ApiRequest): boolean {
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  if (proto.includes('https')) return true;
  if (process.env.VERCEL === '1') return true;
  return getAppBaseUrl(req).toLowerCase().startsWith('https://');
}

/**
 * Verifies same-origin or custom X-Requested-With header on cookie-authenticated mutations.
 */
export function verifyMutationOrigin(req: ApiRequest): boolean {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }

  const xrw = String(req.headers['x-requested-with'] || '').trim();
  if (xrw === 'XMLHttpRequest' || xrw === 'AbsensiClient') {
    return true;
  }

  const origin = String(req.headers.origin || '').trim();
  if (!origin) return true; // Same-origin non-CORS or server-to-server

  try {
    const originHost = new URL(origin).host.toLowerCase();
    const expectedHosts = new Set<string>();
    const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim().toLowerCase();
    if (rawHost) expectedHosts.add(rawHost);

    const authUrl = (process.env.AUTH_URL || process.env.APP_URL || '').trim();
    if (authUrl) {
      expectedHosts.add(new URL(authUrl).host.toLowerCase());
    }
    return expectedHosts.has(originHost);
  } catch {
    return false;
  }
}

export function buildCookieString(params: {
  name: string;
  value: string;
  maxAgeSeconds: number;
  req: ApiRequest;
}): string {
  const { name, value, maxAgeSeconds, req } = params;
  const secure = isHttpsRequest(req);
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  return parts.join('; ');
}

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
