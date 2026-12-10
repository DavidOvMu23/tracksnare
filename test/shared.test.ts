/** Searches shared between visitors: what an upload may carry, and what the server keeps. */
import { describe, expect, it } from 'vitest';
import { handleShared, replaces, type KV } from '../server/shared';
import { safeUrl, sanitizeResult, SHARED_FRESH_MS } from '../src/lib/shared';
import { RESULT_VERSION } from '../src/lib/version';

const MBID = '11111111-1111-1111-1111-111111111111';
const DAY = 24 * 60 * 60 * 1000;

const song = (o: Record<string, unknown> = {}) => ({
  id: 'rec-1',
  title: 'Song A',
  baseTitle: 'Song A',
  artistCredit: 'Robe',
  mainArtists: ['Robe'],
  featuredArtists: [],
  durationMs: 200_000,
  date: '2021-03-12',
  releases: [],
  isrcs: ['ESA012100001'],
  recordingIds: ['rec-1'],
  credits: [{ role: 'main', label: 'Artista principal', credited: true, confidence: 'high', evidence: [{ source: 'musicbrainz', detail: 'x', scope: 'track', url: 'https://musicbrainz.org/recording/rec-1' }] }],
  roles: ['main'],
  confidence: 'high',
  sources: ['musicbrainz'],
  onStreaming: true,
  apple: { url: 'https://music.apple.com/es/album/x/1?i=2', title: 'Song A', artist: 'Robe', album: 'Mayéutica' },
  flags: { live: false, soundtrack: false, mixtape: false, unofficial: false, compilationOnly: false },
  ...o,
});
const upload = (o: Record<string, unknown> = {}, songs: unknown[] = [song()]) => ({
  artist: { mbid: MBID, name: 'Robe', aliases: [], identities: [], links: {} },
  songs,
  notes: [],
  depth: 'deep',
  finishedAt: Date.now(),
  version: RESULT_VERSION,
  ...o,
});

describe('what an upload may carry', () => {
  it('only https links to known services', () => {
    expect(safeUrl('https://music.apple.com/es/album/x/1?i=2')).toBeDefined();
    expect(safeUrl('javascript:alert(1)')).toBeUndefined();
    expect(safeUrl('http://music.apple.com/x')).toBeUndefined();
    expect(safeUrl('https://evil.example/music.apple.com')).toBeUndefined();
    expect(safeUrl('https://user:pw@music.apple.com/x')).toBeUndefined();
  });
  it('keeps known fields only, without Deezer or Discogs data', () => {
    const r = sanitizeResult(upload({ timing: { totalMs: 1 }, evil: '<script>' }, [
      song({
        deezer: { id: 1, url: 'https://www.deezer.com/track/1' },
        coverUrl: 'javascript:alert(1)',
        credits: [
          { role: 'main', label: 'Artista principal', credited: true, confidence: 'high', evidence: [{ source: 'discogs', detail: 'x', scope: 'track' }, { source: 'musicbrainz', detail: 'x', scope: 'track' }] },
          { role: 'boss', label: 'x', credited: true, confidence: 'high', evidence: [{ source: 'musicbrainz', detail: 'x', scope: 'track' }] },
        ],
      }),
      { id: 'no-credits', title: 'Nothing' },
    ]), MBID, RESULT_VERSION)!;
    expect(r).not.toHaveProperty('timing');
    expect(r).not.toHaveProperty('evil');
    expect(r.songs).toHaveLength(1);
    const s = r.songs[0];
    expect(s.deezer).toBeUndefined();
    expect(s.coverUrl).toBeUndefined();
    expect(s.credits.map((c) => c.role)).toEqual(['main']);
    expect(s.credits[0].evidence.map((e) => e.source)).toEqual(['musicbrainz']);
    expect(s.apple?.url).toBe('https://music.apple.com/es/album/x/1?i=2');
  });
  it('refuses a result for another artist, or from a newer engine', () => {
    expect(sanitizeResult(upload(), '22222222-2222-2222-2222-222222222222', RESULT_VERSION)).toBeNull();
    expect(sanitizeResult(upload({ version: RESULT_VERSION + 1 }), MBID, RESULT_VERSION)).toBeNull();
    expect(sanitizeResult('nope', MBID, RESULT_VERSION)).toBeNull();
  });
});

describe('which shared search stays', () => {
  const now = Date.now();
  it('a deep search beats a quick one; a quick one never beats a recent deep one', () => {
    expect(replaces({ depth: 'quick', finishedAt: now - DAY, version: 31 }, { depth: 'deep', finishedAt: now, version: 31 })).toBe(true);
    // ...unless the deep one is over a week older (an old saved search uploaded late).
    expect(replaces({ depth: 'quick', finishedAt: now, version: 31 }, { depth: 'deep', finishedAt: now - 10 * DAY, version: 31 })).toBe(false);
    expect(replaces({ depth: 'deep', finishedAt: now - DAY, version: 31 }, { depth: 'quick', finishedAt: now, version: 31 })).toBe(false);
    expect(replaces({ depth: 'deep', finishedAt: now - SHARED_FRESH_MS - DAY, version: 31 }, { depth: 'quick', finishedAt: now, version: 31 })).toBe(true);
  });
  it('a newer engine wins; the same search is not rewritten within 6 hours', () => {
    expect(replaces({ depth: 'deep', finishedAt: now, version: 30 }, { depth: 'quick', finishedAt: now, version: 31 })).toBe(true);
    expect(replaces({ depth: 'deep', finishedAt: now - 60_000, version: 31 }, { depth: 'deep', finishedAt: now, version: 31 })).toBe(false);
    expect(replaces({ depth: 'deep', finishedAt: now - DAY, version: 31 }, { depth: 'deep', finishedAt: now, version: 31 })).toBe(true);
  });
});

describe('the shared-search server', () => {
  const kv = (): KV & { m: Map<string, string> } => {
    const m = new Map<string, string>();
    return { m, get: async (k) => m.get(k) ?? null, put: async (k, v) => void m.set(k, v) };
  };
  const mb = (status = 200, name = 'Robe Iniesta') => (async () => new Response(JSON.stringify({ name, type: 'Person' }), { status })) as unknown as typeof fetch;
  const post = (store: KV, body: unknown, fetcher = mb(), ip = '1.2.3.4') => handleShared({ method: 'POST', path: `result/${MBID}`, body: JSON.stringify(body), ip }, store, fetcher);

  it('saves a search, with MusicBrainz\'s name, and lists it as recent', async () => {
    const store = kv();
    expect((await post(store, upload({ finishedAt: Date.now() + DAY }))).status).toBe(200);
    const got = await (await handleShared({ method: 'GET', path: `result/${MBID}` }, store)).json();
    expect(got.artist.name).toBe('Robe Iniesta');
    expect(got.finishedAt).toBeLessThanOrEqual(Date.now()); // never newer than it can be
    const recent = await (await handleShared({ method: 'GET', path: 'recent' }, store)).json();
    expect(recent.artists).toMatchObject([{ mbid: MBID, name: 'Robe Iniesta', songs: 1, depth: 'deep' }]);
  });
  it('a card counted the old way is counted again from the search kept', async () => {
    const store = kv();
    await post(store, upload());
    const list = JSON.parse(store.m.get('recent')!);
    store.m.set('recent', JSON.stringify(list.map((x: object) => ({ ...x, songs: 99, counted: undefined }))));
    const recent = await (await handleShared({ method: 'GET', path: 'recent' }, store)).json();
    expect(recent.artists).toMatchObject([{ mbid: MBID, songs: 1 }]);
    expect(recent.artists[0].counted).toBeUndefined();
    expect(JSON.parse(store.m.get('recent')!)[0].songs).toBe(1);
  });
  it('a search saved earlier keeps its date, expires 90 days after it, and goes in the list by date', async () => {
    const ttls = new Map<string, number | undefined>();
    const store = kv();
    const put = store.put;
    store.put = async (k, v, o) => (ttls.set(k, o?.expirationTtl), put(k, v, o));
    const OTHER = '33333333-3333-3333-3333-333333333333';
    await post(store, upload({ finishedAt: Date.now() - 20 * DAY }));
    await handleShared({ method: 'POST', path: `result/${OTHER}`, body: JSON.stringify({ ...upload(), artist: { ...upload().artist, mbid: OTHER } }), ip: 'x' }, store, mb(200, 'New'));
    const got = await (await handleShared({ method: 'GET', path: `result/${MBID}` }, store)).json();
    expect(Date.now() - got.finishedAt).toBeGreaterThan(19 * DAY);
    expect(ttls.get(`result:${MBID}`)! / 86400).toBeCloseTo(70, 0);
    const recent = await (await handleShared({ method: 'GET', path: 'recent' }, store)).json();
    expect(recent.artists.map((a: { name: string }) => a.name)).toEqual(['New', 'Robe Iniesta']);
    // Already expired: not taken. An older one never replaces a newer one.
    expect((await post(store, upload({ finishedAt: Date.now() - 91 * DAY }))).status).toBe(400);
    expect(await (await post(store, upload({ finishedAt: Date.now() - 30 * DAY }))).json()).toEqual({ kept: 'previous' });
  });
  it('refuses unknown artists, empty searches and junk', async () => {
    const store = kv();
    expect((await post(store, upload(), mb(404))).status).toBe(400);
    expect((await post(store, upload({}, []))).status).toBe(400);
    expect((await handleShared({ method: 'POST', path: `result/${MBID}`, body: '{nope', ip: 'x' }, store)).status).toBe(400);
    expect((await handleShared({ method: 'POST', path: 'result/../recent', body: '{}', ip: 'x' }, store)).status).toBe(404);
    expect(store.m.has(`result:${MBID}`)).toBe(false);
  });
  it('deletes shared searches 90 days after their last update, and drops them from the list', async () => {
    const ttls = new Map<string, number | undefined>();
    const store = kv();
    const put = store.put;
    store.put = async (k, v, o) => (ttls.set(k, o?.expirationTtl), put(k, v, o));
    await post(store, upload());
    expect(ttls.get(`result:${MBID}`)).toBe(90 * 24 * 3600);
    expect(ttls.get(`meta:${MBID}`)).toBe(90 * 24 * 3600);
    const old = { mbid: '22222222-2222-2222-2222-222222222222', name: 'Old', songs: 3, depth: 'deep', finishedAt: Date.now() - 91 * DAY };
    store.m.set('recent', JSON.stringify([...JSON.parse(store.m.get('recent')!), old]));
    const recent = await (await handleShared({ method: 'GET', path: 'recent' }, store)).json();
    expect(recent.artists.map((a: { name: string }) => a.name)).toEqual(['Robe Iniesta']);
  });
  it('limits uploads per address', async () => {
    const store = kv();
    let last = 0;
    for (let i = 0; i < 31; i++) last = (await post(store, upload())).status;
    expect(last).toBe(429);
    expect((await post(store, upload(), mb(), '5.6.7.8')).status).toBe(200);
  });
  it('says so when it is not set up', async () => {
    expect((await handleShared({ method: 'GET', path: 'recent' }, undefined)).status).toBe(503);
  });
});
