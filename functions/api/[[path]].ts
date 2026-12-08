// Cloudflare Pages Function: serves /api/* with the tokens stored as Cloudflare secrets.
import { handleApi, type ProxyEnv } from '../../server/proxy';

export const onRequestGet = async ({ request, env }: { request: Request; env: ProxyEnv }) => {
  const cache = (caches as unknown as { default: Cache }).default;
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await handleApi(new URL(request.url), env);
  if (res.ok && !new URL(request.url).pathname.endsWith('/status')) await cache.put(request, res.clone());
  return res;
};
