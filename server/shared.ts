/**
 * Shared searches (see src/lib/shared.ts), kept in Cloudflare KV (binding `SHARED`):
 *   GET  /api/shared/recent        the last searches finished by anyone (home page)
 *   GET  /api/shared/result/<mbid> the shared search of one artist
 *   POST /api/shared/result/<mbid> a visitor's finished search
 *
 * Anyone can upload, so an upload is rebuilt field by field (sanitizeResult), its artist must
 * exist on MusicBrainz (whose name wins), each address may upload a few a day, and a shared
 * search is only replaced by a better or newer one.
 */
import { countShown, isMbid, sanitizeResult, SHARED_FRESH_MS, type SharedSummary } from '../src/lib/shared.ts';
import { RESULT_VERSION } from '../src/lib/version.ts';

/** The part of Cloudflare's KV this uses (the dev server passes an in-memory one). */
export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

const MAX_BYTES = 20 * 1024 * 1024; // KV allows 25 MiB a value
const UPLOADS_PER_DAY = 30;
const RECENT_MAX = 24;
const DAY = 24 * 60 * 60 * 1000;
/** A shared search is deleted 90 days after it was last replaced (KV's free space is 1 GB). */
export const SHARED_TTL_DAYS = 90;
const TTL_S = SHARED_TTL_DAYS * DAY / 1000;
const alive = (x: SharedSummary) => Date.now() - x.finishedAt < SHARED_TTL_DAYS * DAY;

type Meta = { depth: 'quick' | 'deep'; finishedAt: number; version: number };

const reply = (body: unknown, status = 200, maxAge = 0, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store', 'x-tracksnare-proxy': '1', ...extra },
  });

/**
 * Whether `next` should replace the shared search `prev`: a newer engine, or a deep search over a
 * quick one always do; a quick one never replaces a deep one under a week old; otherwise the
 * newer one, at most once every 6 hours (a stream of uploads cannot keep rewriting an artist).
 */
export function replaces(prev: Meta | null, next: Meta): boolean {
  if (!prev) return true;
  if (next.version !== prev.version) return next.version > prev.version;
  if (next.depth === 'deep' && prev.depth === 'quick') return true;
  if (next.depth === 'quick' && prev.depth === 'deep' && next.finishedAt - prev.finishedAt < SHARED_FRESH_MS) return false;
  return next.finishedAt - prev.finishedAt > 6 * 60 * 60 * 1000;
}

/** The address of the uploader, hashed: only used to count uploads, for a day. */
async function hashed(ip: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`tracksnare:${ip}:${new Date().toISOString().slice(0, 10)}`));
  return [...new Uint8Array(d)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

const UA = 'Tracksnare/1.0 (+https://github.com/DavidOvMu23/tracksnare)';

export async function handleShared(req: { method: string; path: string; body?: string; ip?: string }, kv: KV | undefined, fetcher: typeof fetch = fetch): Promise<Response> {
  if (!kv) return reply({ error: 'sharing not configured' }, 503);
  if (req.method === 'GET' && req.path === 'recent') {
    return reply({ artists: (JSON.parse((await kv.get('recent')) ?? '[]') as SharedSummary[]).filter(alive) }, 200, 60);
  }
  const mbid = req.path.match(/^result\/(.+)$/)?.[1];
  if (!isMbid(mbid)) return reply({ error: 'not found' }, 404);

  if (req.method === 'GET') {
    const v = await kv.get(`result:${mbid}`);
    return v ? new Response(v, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=120', 'x-tracksnare-proxy': '1' } }) : reply({ error: 'not found' }, 404, 120);
  }
  if (req.method !== 'POST') return reply({ error: 'method not allowed' }, 405);

  if (!req.body || req.body.length > MAX_BYTES) return reply({ error: 'too large' }, 413);
  // A few uploads a day per address.
  const who = `rate:${await hashed(req.ip ?? 'unknown')}`;
  const used = Number((await kv.get(who)) ?? 0);
  if (used >= UPLOADS_PER_DAY) return reply({ error: 'too many uploads' }, 429, 0, { 'retry-after': '3600' });

  let raw: unknown;
  try {
    raw = JSON.parse(req.body);
  } catch {
    return reply({ error: 'bad json' }, 400);
  }
  const clean = sanitizeResult(raw, mbid, RESULT_VERSION);
  if (!clean || !clean.songs.length) return reply({ error: 'not a search' }, 400);

  // The artist must exist; its name and details are MusicBrainz's, not the uploader's.
  const mbRes = await fetcher(`https://musicbrainz.org/ws/2/artist/${mbid}?fmt=json`, { headers: { 'user-agent': UA, accept: 'application/json' } }).catch(() => null);
  if (!mbRes?.ok) return reply({ error: mbRes?.status === 404 ? 'unknown artist' : 'musicbrainz unavailable' }, mbRes?.status === 404 ? 400 : 503);
  const mbArtist = (await mbRes.json()) as { name?: string; disambiguation?: string; type?: string };
  if (!mbArtist.name) return reply({ error: 'unknown artist' }, 400);
  clean.artist = { ...clean.artist, name: mbArtist.name, disambiguation: mbArtist.disambiguation || undefined, type: mbArtist.type ?? clean.artist.type };
  // It finished now: the uploader's clock is not trusted.
  clean.finishedAt = Date.now();

  const meta: Meta = { depth: clean.depth ?? 'deep', finishedAt: clean.finishedAt, version: clean.version };
  const prev = JSON.parse((await kv.get(`meta:${mbid}`)) ?? 'null') as Meta | null;
  await kv.put(who, String(used + 1), { expirationTtl: 2 * DAY / 1000 });
  if (!replaces(prev, meta)) return reply({ kept: 'previous' }, 200);

  await kv.put(`result:${mbid}`, JSON.stringify(clean), { expirationTtl: TTL_S });
  await kv.put(`meta:${mbid}`, JSON.stringify(meta), { expirationTtl: TTL_S });
  const entry: SharedSummary = { mbid, name: clean.artist.name, songs: countShown(clean), depth: meta.depth, finishedAt: meta.finishedAt };
  const recent = (JSON.parse((await kv.get('recent')) ?? '[]') as SharedSummary[]).filter((x) => x.mbid !== mbid && alive(x));
  await kv.put('recent', JSON.stringify([entry, ...recent].slice(0, RECENT_MAX)));
  return reply({ saved: true }, 200);
}
