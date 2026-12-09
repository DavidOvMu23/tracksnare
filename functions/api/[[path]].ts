// Cloudflare Pages Function: serves /api/* with the tokens stored as Cloudflare secrets.
import { handleApi, type ProxyEnv } from '../../server/proxy';

/** Only Tracksnare's own pages may use the proxy, so the private tokens are not an open relay
 *  for other sites or scripts (the API terms forbid sharing credentials with third parties). */
function fromOwnSite(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site');
  if (site) return site === 'same-origin';
  const ref = request.headers.get('referer') ?? request.headers.get('origin');
  try {
    return !!ref && new URL(ref).host === new URL(request.url).host;
  } catch {
    return false;
  }
}

export const onRequestGet = async ({ request, env }: { request: Request; env: ProxyEnv }) => {
  const url = new URL(request.url);
  if (!url.pathname.endsWith('/status') && !fromOwnSite(request)) {
    return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403, headers: { 'content-type': 'application/json' } });
  }
  const cache = (caches as unknown as { default: Cache }).default;
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await handleApi(url, env);
  if (res.ok && !url.pathname.endsWith('/status')) await cache.put(request, res.clone());
  return res;
};
