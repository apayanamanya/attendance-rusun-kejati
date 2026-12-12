import { neon, type NeonQueryFunction } from '@neondatabase/serverless';

let cachedSql: NeonQueryFunction<false, false> | null = null;
let cachedUrl: string | null = null;

export function isDatabaseConfigured(): boolean {
  return Boolean((process.env.DATABASE_URL || '').trim());
}

export function getSql(): NeonQueryFunction<false, false> {
  const url = (process.env.DATABASE_URL || '').trim();
  if (!url) {
    throw new Error(
      'Variabel lingkungan DATABASE_URL belum dikonfigurasi. Tambahkan connection string Neon Postgres di Vercel Environment Variables.'
    );
  }
  if (!cachedSql || cachedUrl !== url) {
    cachedSql = neon(url);
    cachedUrl = url;
  }
  return cachedSql;
}

export function isTableMissingError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  const msg = err instanceof Error ? err.message : String(err);
  return code === '42P01' || /relation\s+"[^"]+"\s+does not exist/i.test(msg);
}
