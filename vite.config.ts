import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';

const ROOT_DIR = path.dirname(fileURLToPath(import.meta.url));

/**
 * Lightweight Vite dev-only middleware so Vercel Serverless Functions in /api/*
 * execute locally on port 3000 without needing Express or Vercel CLI.
 */
function vercelApiDevPlugin(envVars: Record<string, string>): Plugin {
  return {
    name: 'vercel-api-dev-middleware',
    configureServer(server) {
      // Populate server-side process.env from .env files in dev
      for (const [k, v] of Object.entries(envVars)) {
        if (process.env[k] === undefined && v !== '') {
          process.env[k] = v;
        }
      }

      server.middlewares.use(async (req, res, next) => {
        const rawUrl = req.url || '';
        if (!rawUrl.startsWith('/api/')) {
          return next();
        }

        const parsedUrl = new URL(rawUrl, 'http://localhost:3000');
        const cleanPath = parsedUrl.pathname.replace(/^\/+|\/+$/g, ''); // e.g. api/health or api/auth/me
        const candidatePath = path.resolve(ROOT_DIR, `${cleanPath}.ts`);
        const apiRoot = path.resolve(ROOT_DIR, 'api');

        // Strict path confinement inside /api directory
        if (!candidatePath.startsWith(apiRoot + path.sep) || !fs.existsSync(candidatePath)) {
          res.statusCode = 404;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.end(JSON.stringify({ ok: false, error: `API route /${cleanPath} tidak ditemukan.` }));
          return;
        }

        try {
          const mod = await server.ssrLoadModule(candidatePath);
          const handler = mod.default;
          if (typeof handler !== 'function') {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ ok: false, error: 'Handler API tidak valid.' }));
            return;
          }

          const queryObj: Record<string, string> = {};
          parsedUrl.searchParams.forEach((v, k) => {
            queryObj[k] = v;
          });
          (req as unknown as { query?: Record<string, string> }).query = queryObj;

          await handler(req, res);
        } catch (err) {
          if (!res.writableEnded) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(
              JSON.stringify({
                ok: false,
                error: err instanceof Error ? err.message : 'Internal API error',
              })
            );
          }
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const mapsApiKey =
    env.VITE_GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    env.GOOGLE_MAPS_API_KEY ||
    process.env.GOOGLE_MAPS_API_KEY ||
    '';

  return {
    plugins: [react(), tailwindcss(), vercelApiDevPlugin(env)],
    define: mapsApiKey
      ? {
          'import.meta.env.VITE_GOOGLE_MAPS_API_KEY': JSON.stringify(mapsApiKey),
        }
      : undefined,
    build: {
      chunkSizeWarningLimit: 2000,
    },
    resolve: {
      alias: [
        {
          find: '../lib/googleWorkspace',
          replacement: path.resolve(ROOT_DIR, 'src/compat/lib/googleWorkspace.ts'),
        },
        {
          find: '@',
          replacement: path.resolve(ROOT_DIR, '.'),
        },
      ],
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
