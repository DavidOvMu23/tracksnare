// Cloudflare Pages Function: serves /api/* with the tokens stored as Cloudflare secrets.
import { CACHE_HEADER, handleApi, type ProxyEnv } from '../../server/proxy';
import { handleShared } from '../../server/shared';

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
  // "Search again" asks for a fresh answer (`fresh=1`): the cache is skipped, then refreshed.
  // What reaches Genius and Discogs, fresh or not, counts against the address's limit (handleApi).
  const fresh = url.searchParams.has('fresh');
  const keyUrl = new URL(url);
  keyUrl.searchParams.delete('fresh');
  const key = new Request(keyUrl.toString(), { method: 'GET' });
  const hit = fresh ? undefined : await cache.match(key);
  if (hit) {
    // Said to the browser: an answer from the cache does not count against MusicBrainz's pace.
    const res = new Response(hit.body, hit);
    res.headers.set(CACHE_HEADER, 'hit');
    return res;
  }
  const res = await handleApi(url, env, request.headers.get('cf-connecting-ip') ?? undefined);
  const cacheable = res.ok || (res.status === 404 && url.pathname.startsWith('/api/musicbrainz/'));
  if (cacheable && !url.pathname.endsWith('/status')) await cache.put(key, res.clone());
  return res;
};

/** A visitor's finished search, shared with the next ones (server/shared.ts). */
export const onRequestPost = async ({ request, env }: { request: Request; env: ProxyEnv }) => {
  const url = new URL(request.url);
  if (!fromOwnSite(request) || !url.pathname.startsWith('/api/shared/')) {
    return new Response(JSON.stringify({ error: 'forbidden' }), { status: 403, headers: { 'content-type': 'application/json' } });
  }
  const body = await request.text();
  return handleShared({ method: 'POST', path: url.pathname.slice('/api/shared/'.length), body, ip: request.headers.get('cf-connecting-ip') ?? undefined }, env.SHARED);
};
