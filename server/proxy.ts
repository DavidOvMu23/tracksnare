/**
 * Tiny server-side proxy for the sources that need a private token (Genius, Discogs).
 * The tokens live only on the server (.env locally, Cloudflare secrets in production):
 * the browser calls /api/genius/... or /api/discogs/... and never sees them.
 * Only read-only GET paths that the app needs are allowed.
 */

export interface ProxyEnv {
  GENIUS_TOKEN?: string;
  DISCOGS_TOKEN?: string;
}

const UA = 'Tracksnare/1.0 (+https://github.com/DavidOvMu23/tracksnare)';

const json = (body: unknown, status = 200, maxAge = 0) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store' },
  });

const ALLOWED = {
  genius: /^(search|songs\/\d+|artists\/\d+(\/songs)?)$/,
  discogs: /^(artists\/\d+(\/releases)?|releases\/\d+|masters\/\d+(\/versions)?|database\/search)$/,
};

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

export async function handleApi(url: URL, env: ProxyEnv): Promise<Response> {
  const path = url.pathname.replace(/^\/api\/?/, '');
  if (path === 'status') return json({ genius: !!env.GENIUS_TOKEN, discogs: !!env.DISCOGS_TOKEN });

  // Most played artists this week on Apple Music (Apple's public marketing feed, which has no
  // CORS headers, so it goes through here): first credited artist of each song, with Apple's ID.
  if (path === 'apple/chart-artists') {
    const artists = await chartArtists();
    return artists ? json({ artists }, 200, 6 * 60 * 60) : json({ error: 'apple chart unavailable' }, 502);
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
      // Discogs' API terms: at most 6 hours.
      'cache-control': res.ok ? `public, max-age=${source === 'discogs' ? 6 * 60 * 60 : 604800}` : 'no-store',
      ...(res.headers.get('retry-after') ? { 'retry-after': res.headers.get('retry-after')! } : {}),
    },
  });
}
