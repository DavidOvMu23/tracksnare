import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { handleApi } from './server/proxy';

/** In development, /api/* runs the same proxy as production, with tokens from .env (never bundled). */
function apiProxy(env: Record<string, string>): Plugin {
  return {
    name: 'uad-api',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/')) return next();
        try {
          const r = await handleApi(new URL(req.url, 'http://localhost'), { GENIUS_TOKEN: env.GENIUS_TOKEN, DISCOGS_TOKEN: env.DISCOGS_TOKEN, LASTFM_KEY: env.LASTFM_KEY });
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
  };
});
