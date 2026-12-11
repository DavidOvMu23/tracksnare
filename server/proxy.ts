/**
 * Tiny server-side proxy for the sources that need a private token (Genius, Discogs).
 * The tokens live only on the server (.env locally, Cloudflare secrets in production):
 * the browser calls /api/genius/... or /api/discogs/... and never sees them.
 * Only read-only GET paths that the app needs are allowed.
 *
 * It also relays MusicBrainz (no token) so its answers land in Cloudflare's shared cache: an
 * artist searched by one visitor comes back at once for the next. The browser falls back to
 * MusicBrainz directly whenever this relay fails (src/lib/sources.ts).
 */

import { handleShared, type KV } from './shared.ts';

export interface ProxyEnv {
  GENIUS_TOKEN?: string;
  DISCOGS_TOKEN?: string;
  /** Cloudflare KV for the searches shared between visitors (server/shared.ts). */
  SHARED?: KV;
}

const UA = 'Tracksnare/1.0 (+https://github.com/DavidOvMu23/tracksnare)';

/** Marks every answer of this proxy: the browser tells it apart from a page that is not it. */
export const PROXY_HEADER = 'x-tracksnare-proxy';
/** Set on answers served from Cloudflare's cache (functions/api). */
export const CACHE_HEADER = 'x-tracksnare-cache';

const json = (body: unknown, status = 200, maxAge = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store', [PROXY_HEADER]: '1' },
  });

const ALLOWED = {
  genius: /^(search|songs\/\d+|artists\/\d+(\/songs)?)$/,
  discogs: /^(artists\/\d+(\/releases)?|releases\/\d+|masters\/\d+(\/versions)?|database\/search)$/,
  // Only the lookups and browses the search makes (entity, or entity/<MBID>).
  musicbrainz: /^(artist|release|release-group|recording|work)(\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?$/,
};

/** How long Cloudflare keeps a MusicBrainz answer. "Search again" skips it (`fresh=1`). */
export const MUSICBRAINZ_EDGE_TTL = 24 * 60 * 60;

// Apple's feed sometimes takes 30 s to answer: kept in memory for 6 h, each try capped at 8 s,
// and an older copy is used when Apple does not answer.
let chart: { at: number; artists: { name: string; appleId?: string }[] } | undefined;
async function chartArtists() {
  if (chart && Date.now() - chart.at < 6 * 60 * 60 * 1000) return chart.artists;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch('https://rss.marketingtools.apple.com/api/v2/us/music/most-played/100/songs.json', { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const data = (await res.json()) as { feed?: { results?: { artistName: string; artistId?: string }[] } };
      const seen = new Set<string>();
      const artists: { name: string; appleId?: string }[] = [];
      for (const r of data.feed?.results ?? []) {
        const name = r.artistName.split(/\s*(?:,|&| x | feat\.? )\s*/i)[0].trim();
        if (!name || seen.has(name.toLowerCase())) continue;
        seen.add(name.toLowerCase());
        artists.push({ name, appleId: r.artistId });
      }
      if (artists.length) {
        chart = { at: Date.now(), artists: artists.slice(0, 30) };
        return chart.artists;
      }
    } catch {
      // timed out or no connection: try again, then fall back to the last copy
    }
  }
  return chart?.artists;
}

/**
 * Requests one address may send to Genius and Discogs per minute (answers from Cloudflare's cache
 * do not count). The app's own pace stays below (Genius one every 0.5 s, Discogs one a second);
 * a script using the tokens through here does not: Genius blocked the token for ~50 minutes at
 * ~8 requests a second, for every visitor. Counted per server instance, which is enough against
 * one address hammering it (a Cloudflare rate-limiting rule would count across all of them).
 */
export const UPSTREAM_PER_MINUTE = { genius: 150, discogs: 80 } as const;
const used = new Map<string, { minute: number; n: number }>();
export function upstreamAllowed(who: string, source: keyof typeof UPSTREAM_PER_MINUTE, now = Date.now()): boolean {
  const minute = Math.floor(now / 60_000);
  if (used.size > 5000) for (const [k, v] of used) if (v.minute !== minute) used.delete(k);
  const k = `${source}:${who}`;
  const u = used.get(k);
  if (!u || u.minute !== minute) {
    used.set(k, { minute, n: 1 });
    return true;
  }
  return ++u.n <= UPSTREAM_PER_MINUTE[source];
}

/** `who`: the visitor's address, for the Genius and Discogs limit (none: not limited, as in development). */
export async function handleApi(url: URL, env: ProxyEnv, who?: string): Promise<Response> {
  const path = url.pathname.replace(/^\/api\/?/, '');
  if (path === 'status') return json({ genius: !!env.GENIUS_TOKEN, discogs: !!env.DISCOGS_TOKEN });

  // Most played artists this week on Apple Music (Apple's public marketing feed, which has no
  // CORS headers, so it goes through here): first credited artist of each song, with Apple's ID.
  if (path === 'apple/chart-artists') {
    const artists = await chartArtists();
    return artists ? json({ artists }, 200, 6 * 60 * 60) : json({ error: 'apple chart unavailable' }, 502);
  }

  if (path.startsWith('shared/')) return handleShared({ method: 'GET', path: path.slice('shared/'.length) }, env.SHARED);

  const [source, ...rest] = path.split('/');
  const sub = rest.join('/');
  if (source !== 'genius' && source !== 'discogs' && source !== 'musicbrainz') return json({ error: 'not found' }, 404);
  if (!ALLOWED[source].test(sub)) return json({ error: 'path not allowed' }, 403);

  if (source === 'musicbrainz') {
    const upstream = new URL(`https://musicbrainz.org/ws/2/${sub}`);
    url.searchParams.forEach((v, k) => k !== 'fresh' && upstream.searchParams.set(k, v));
    upstream.searchParams.set('fmt', 'json');
    const res = await fetch(upstream, { headers: { 'user-agent': UA, accept: 'application/json' } });
    return new Response(await res.text(), {
      status: res.status,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        // A 404 (an id MusicBrainz does not have) is an answer too, and cached like one.
        'cache-control': res.ok || res.status === 404 ? `public, max-age=${MUSICBRAINZ_EDGE_TTL}` : 'no-store',
        [PROXY_HEADER]: '1',
        ...(res.headers.get('retry-after') ? { 'retry-after': res.headers.get('retry-after')! } : {}),
      },
    });
  }

  const token = source === 'genius' ? env.GENIUS_TOKEN : env.DISCOGS_TOKEN;
  if (!token) return json({ error: `${source} not configured` }, 503);
  if (who && !upstreamAllowed(who, source)) {
    const res = json({ error: 'too many requests' }, 429);
    res.headers.set('retry-after', '30');
    return res;
  }

  const upstream = new URL(source === 'genius' ? `https://api.genius.com/${sub}` : `https://api.discogs.com/${sub}`);
  url.searchParams.forEach((v, k) => k !== 'fresh' && upstream.searchParams.set(k, v));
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
      // Discogs' API terms: at most 6 hours.
      'cache-control': res.ok ? `public, max-age=${source === 'discogs' ? 6 * 60 * 60 : 604800}` : 'no-store',
      [PROXY_HEADER]: '1',
      ...(res.headers.get('retry-after') ? { 'retry-after': res.headers.get('retry-after')! } : {}),
    },
  });
}
