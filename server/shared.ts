/**
 * Shared searches (see src/lib/shared.ts), kept in Cloudflare KV (binding `SHARED`):
 *   GET  /api/shared/recent        the last searches finished by anyone (home page)
 *   GET  /api/shared/result/<mbid> the shared search of one artist
 *   POST /api/shared/result/<mbid> a visitor's finished search
 *
 * Anyone can upload, so an upload is rebuilt field by field (sanitizeResult), its artist must
 * exist on MusicBrainz (whose name wins), a sample of its songs is checked on MusicBrainz and Apple
 * Music (server/verify.ts), each address may upload a few a day (refused uploads count too), and a
 * shared search is only replaced by a better or newer one.
 */
import { countShown, isMbid, sanitizeResult, SHARED_COUNT, SHARED_FRESH_MS, type SharedSummary } from '../src/lib/shared.ts';
import { RESULT_VERSION } from '../src/lib/version.ts';
import { mbGet, verifySongs, type MbArtist } from './verify.ts';

/** The part of Cloudflare's KV this uses (the dev server passes an in-memory one). */
export interface KV {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
}

const MAX_BYTES = 20 * 1024 * 1024; // KV allows 25 MiB a value
const UPLOADS_PER_DAY = 30;
const RECENT_MAX = 24;
/** Cards of the recent list recounted per request (see GET recent). */
export const RECOUNT_PER_REQUEST = 2;
const DAY = 24 * 60 * 60 * 1000;
/** A shared search is deleted 90 days after it was last replaced (KV's free space is 1 GB). */
export const SHARED_TTL_DAYS = 90;
const TTL_MS = SHARED_TTL_DAYS * DAY;
const alive = (x: SharedSummary) => Date.now() - x.finishedAt < TTL_MS;

type Meta = { depth: 'quick' | 'deep'; finishedAt: number; version: number };

const reply = (body: unknown, status = 200, maxAge = 0, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': maxAge ? `public, max-age=${maxAge}` : 'no-store', 'x-tracksnare-proxy': '1', ...extra },
  });

/**
 * Whether `next` should replace the shared search `prev`: a newer engine always does; a deep
 * search beats a quick one unless it is over a week older; a quick one never replaces a deep one
 * under a week old; otherwise the newer one, at most once every 6 hours (a stream of uploads
 * cannot keep rewriting an artist). An older search uploaded late never replaces a newer one.
 */
export function replaces(prev: Meta | null, next: Meta): boolean {
  if (!prev) return true;
  if (next.version !== prev.version) return next.version > prev.version;
  if (next.depth === 'deep' && prev.depth === 'quick') return prev.finishedAt - next.finishedAt < SHARED_FRESH_MS;
  if (next.depth === 'quick' && prev.depth === 'deep' && next.finishedAt - prev.finishedAt < SHARED_FRESH_MS) return false;
  return next.finishedAt - prev.finishedAt > 6 * 60 * 60 * 1000;
}

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

/**
 * The day's secret key for the uploaders' addresses: random, made by the first upload of the day,
 * and deleted with the counts after 2 days. A plain hash of an address can be undone by hashing
 * every address (there are only about 4 billion, and this code is public); one made with a key
 * nobody else has cannot, and once the key is gone, not even by whoever holds the counts.
 */
async function dayKey(kv: KV): Promise<string> {
  const name = `ratekey:${new Date().toISOString().slice(0, 10)}`;
  const kept = await kv.get(name);
  if (kept) return kept;
  const key = hex(crypto.getRandomValues(new Uint8Array(32)));
  await kv.put(name, key, { expirationTtl: 2 * DAY / 1000 });
  return key;
}

/** The address of the uploader, pseudonymised with the day's key: only used to count uploads, for a day. */
export async function hashed(ip: string, kv: KV) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(await dayKey(kv)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(ip))).slice(0, 24);
}

const UA = 'Tracksnare/1.0 (+https://github.com/DavidOvMu23/tracksnare)';

export async function handleShared(req: { method: string; path: string; body?: string; ip?: string }, kv: KV | undefined, fetcher: typeof fetch = fetch): Promise<Response> {
  if (!kv) return reply({ error: 'sharing not configured' }, 503);
  if (req.method === 'GET' && req.path === 'recent') {
    const list = (JSON.parse((await kv.get('recent')) ?? '[]') as SharedSummary[]).filter(alive);
    // Counted the old way: counted again from the search kept, once, so the card says what the
    // page shows when it is opened. A few per request (each is a whole search to read, and a
    // request has little CPU time): the rest on the next ones, a minute apart (the list's cache).
    let changed = false;
    let budget = RECOUNT_PER_REQUEST;
    for (const x of list) {
      if (x.counted === SHARED_COUNT) continue;
      if (budget-- <= 0) break;
      const kept = await kv.get(`result:${x.mbid}`);
      try {
        // Its search is gone (expired): nothing to count it from, and not looked for again.
        if (kept) x.songs = countShown(JSON.parse(kept));
      } catch {
        // Unreadable: left as it was.
      }
      x.counted = SHARED_COUNT;
      changed = true;
    }
    if (changed) await kv.put('recent', JSON.stringify(list));
    return reply({ artists: list.map(({ counted: _, ...x }) => x) }, 200, 60);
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
  const who = `rate:${await hashed(req.ip ?? 'unknown', kv)}`;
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
  // Counted before anything is asked of the sources: refused uploads count too.
  await kv.put(who, String(used + 1), { expirationTtl: 2 * DAY / 1000 });

  // The artist must exist; its name and details are MusicBrainz's, not the uploader's (its other
  // names and bands are what its songs are checked against).
  const mbRes = await mbGet(fetcher, `https://musicbrainz.org/ws/2/artist/${mbid}?inc=aliases+artist-rels&fmt=json`, UA);
  if (!mbRes?.ok) return reply({ error: mbRes?.status === 404 ? 'unknown artist' : 'musicbrainz unavailable' }, mbRes?.status === 404 ? 400 : 503);
  const mbArtist = (await mbRes.json()) as MbArtist;
  if (!mbArtist.name) return reply({ error: 'unknown artist' }, 400);
  clean.artist = { ...clean.artist, name: mbArtist.name, disambiguation: mbArtist.disambiguation || undefined, type: mbArtist.type ?? clean.artist.type };
  // When it finished: never later than now (a search cannot pass itself off as newer than it
  // is), and searches that would already have expired are not taken. Saved searches uploaded
  // later keep their real date, so an old one is offered, not used straight away.
  const now = Date.now();
  clean.finishedAt = Math.min(clean.finishedAt ?? now, now);
  if (now - clean.finishedAt >= TTL_MS) return reply({ error: 'too old' }, 400);
  // Deleted 90 days after it finished (KV wants at least 60 s).
  const ttl = { expirationTtl: Math.max(60, Math.round((clean.finishedAt + TTL_MS - now) / 1000)) };

  const meta: Meta = { depth: clean.depth ?? 'deep', finishedAt: clean.finishedAt, version: clean.version };
  const prev = JSON.parse((await kv.get(`meta:${mbid}`)) ?? 'null') as Meta | null;
  if (!replaces(prev, meta)) return reply({ kept: 'previous' }, 200);
  // Its songs, checked on the sources (only when it would be kept).
  const verdict = await verifySongs(clean, mbid, mbArtist, fetcher, UA);
  if (verdict === 'unavailable') return reply({ error: 'musicbrainz unavailable' }, 503);
  if (verdict === 'bad') return reply({ error: 'songs not verified' }, 400);

  await kv.put(`result:${mbid}`, JSON.stringify(clean), ttl);
  await kv.put(`meta:${mbid}`, JSON.stringify(meta), ttl);
  const entry: SharedSummary = { mbid, name: clean.artist.name, songs: countShown(clean), depth: meta.depth, finishedAt: meta.finishedAt, counted: SHARED_COUNT };
  const recent = (JSON.parse((await kv.get('recent')) ?? '[]') as SharedSummary[]).filter((x) => x.mbid !== mbid && alive(x));
  // Newest first: a saved search uploaded late takes its place by date.
  await kv.put('recent', JSON.stringify([entry, ...recent].sort((a, b) => b.finishedAt - a.finishedAt).slice(0, RECENT_MAX)));
  return reply({ saved: true }, 200);
}
