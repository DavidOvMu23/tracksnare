/**
 * Tiny server-side proxy for the sources that need a private token (Genius, Discogs, Last.fm).
 * The tokens live only on the server (.env locally, Cloudflare secrets in production):
 * the browser calls /api/genius/... or /api/discogs/... and never sees them.
 * Only read-only GET paths that the app needs are allowed.
 */

export interface ProxyEnv {
  GENIUS_TOKEN?: string;
  DISCOGS_TOKEN?: string;
  LASTFM_KEY?: string;
}

const UA = 'Tracksnare/1.0 (+https://github.com/DavidOvMu23/ultimate-artist-discography)';

const json = (body: unknown, status = 200, maxAge = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store' },
  });

const ALLOWED = {
  genius: /^(search|songs\/\d+|artists\/\d+(\/songs)?)$/,
  discogs: /^(artists\/\d+(\/releases)?|releases\/\d+|masters\/\d+(\/versions)?|database\/search)$/,
};

export async function handleApi(url: URL, env: ProxyEnv): Promise<Response> {
  const path = url.pathname.replace(/^\/api\/?/, '');
  if (path === 'status') return json({ genius: !!env.GENIUS_TOKEN, discogs: !!env.DISCOGS_TOKEN, lastfm: !!env.LASTFM_KEY });

  // The world's most listened artists this week (Last.fm global chart), names only.
  if (path === 'lastfm/top-artists') {
    if (!env.LASTFM_KEY) return json({ error: 'lastfm not configured' }, 503);
    const u = new URL('https://ws.audioscrobbler.com/2.0/');
    u.search = new URLSearchParams({ method: 'chart.gettopartists', api_key: env.LASTFM_KEY, format: 'json', limit: '30' }).toString();
    const res = await fetch(u, { headers: { 'user-agent': UA, accept: 'application/json' } });
    if (!res.ok) return json({ error: `lastfm ${res.status}` }, 502);
    const data = (await res.json()) as { artists?: { artist?: { name: string }[] } };
    const names = (data.artists?.artist ?? []).map((a) => a.name).filter(Boolean);
    return json({ artists: names }, 200, 6 * 60 * 60);
  }

  const [source, ...rest] = path.split('/');
  const sub = rest.join('/');
  if (source !== 'genius' && source !== 'discogs') return json({ error: 'not found' }, 404);
  if (!ALLOWED[source].test(sub)) return json({ error: 'path not allowed' }, 403);

  const token = source === 'genius' ? env.GENIUS_TOKEN : env.DISCOGS_TOKEN;
  if (!token) return json({ error: `${source} not configured` }, 503);

  const upstream = new URL(source === 'genius' ? `https://api.genius.com/${sub}` : `https://api.discogs.com/${sub}`);
  url.searchParams.forEach((v, k) => upstream.searchParams.set(k, v));
  const res = await fetch(upstream, {
    headers: {
      'user-agent': UA,
      accept: 'application/json',
      authorization: source === 'genius' ? `Bearer ${token}` : `Discogs token=${token}`,
    },
  });
  const body = await res.text();
  return new Response(body, {
    status: res.status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      // Shared CDN cache in production: popular artists are served instantly to everyone.
      'cache-control': res.ok ? 'public, max-age=604800' : 'no-store',
      ...(res.headers.get('retry-after') ? { 'retry-after': res.headers.get('retry-after')! } : {}),
    },
  });
}
