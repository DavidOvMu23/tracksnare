import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';
import { handleApi } from './server/proxy.ts';
import { handleShared, type KV } from './server/shared.ts';

/** In development, shared searches live in memory (lost on restart); in production, Cloudflare KV. */
const memoryKv = (): KV => {
  const m = new Map<string, { v: string; until: number }>();
  return {
    get: async (k) => {
      const e = m.get(k);
      return e && e.until > Date.now() ? e.v : null;
    },
    put: async (k, v, o) => void m.set(k, { v, until: o?.expirationTtl ? Date.now() + o.expirationTtl * 1000 : Infinity }),
  };
};
const devKv = memoryKv();

/** In development, /api/* runs the same proxy as production, with tokens from .env (never bundled). */
function apiProxy(env: Record<string, string>): Plugin {
  return {
    name: 'uad-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        // The licence list is made by the build: in development, the one from the last build.
        if (req.url?.startsWith('/third-party-licenses.json')) {
          const file = path.resolve('dist/third-party-licenses.json');
          if (!fs.existsSync(file)) return next();
          res.setHeader('content-type', 'application/json; charset=utf-8');
          return res.end(fs.readFileSync(file));
        }
        if (!req.url?.startsWith('/api/')) return next();
        try {
          let r: Response;
          if (req.method === 'POST' && req.url.startsWith('/api/shared/')) {
            const chunks: Buffer[] = [];
            for await (const c of req) chunks.push(c as Buffer);
            r = await handleShared({ method: 'POST', path: req.url.slice('/api/shared/'.length), body: Buffer.concat(chunks).toString('utf8'), ip: req.socket.remoteAddress }, devKv);
          } else r = await handleApi(new URL(req.url, 'http://localhost'), { GENIUS_TOKEN: env.GENIUS_TOKEN, DISCOGS_TOKEN: env.DISCOGS_TOKEN, SHARED: devKv });
          res.statusCode = r.status;
          r.headers.forEach((v, k) => res.setHeader(k, v));
          res.end(await r.text());
        } catch (e) {
          res.statusCode = 502;
          res.end(JSON.stringify({ error: String(e) }));
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // '' prefix = read all variables, but only on the server side: nothing here reaches the bundle.
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), apiProxy(env)],
    server: { port: 5173 },
    // Licences of every bundled dependency, published with the site (MIT/ISC/Apache require the notices).
    build: { license: { fileName: 'third-party-licenses.json' } },
  };
});
