/** Searches shared between visitors: what an upload may carry, and what the server keeps. */
import { beforeAll, describe, expect, it } from 'vitest';
import { handleShared, hashed, RECOUNT_PER_REQUEST, replaces, type KV } from '../server/shared';
import { safeUrl, sanitizeResult, SHARED_FRESH_MS } from '../src/lib/shared';
import { RESULT_VERSION } from '../src/lib/version';
import { mbRetry } from '../server/verify';

// No real pauses between MusicBrainz retries in the tests.
beforeAll(() => {
  mbRetry.waits = [0, 0, 0];
});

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
  // MusicBrainz (the artist, its recordings) and Apple Music (its tracks), as the server asks them.
  const REC = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const BAND = '44444444-4444-4444-4444-444444444444';
  type Src = { recordings?: { id: string; title: string; credit: string }[]; tracks?: { trackId: number; trackName: string; artistName: string }[]; recordingStatus?: number };
  const mb = (status = 200, name = 'Robe Iniesta', src: Src = {}) =>
    (async (url: string) => {
      if (url.includes('itunes.apple.com')) {
        const tracks = src.tracks ?? [{ trackId: 2, trackName: 'Song A', artistName: 'Robe' }];
        return new Response(JSON.stringify({ results: tracks }));
      }
      if (url.includes('/recording?')) {
        const recs = src.recordings ?? [{ id: REC, title: 'Song A', credit: MBID }];
        return new Response(JSON.stringify({ recordings: recs.map((r) => ({ id: r.id, title: r.title, 'artist-credit': [{ artist: { id: r.credit } }] })) }), { status: src.recordingStatus ?? 200 });
      }
      return new Response(JSON.stringify({ name, type: 'Person', aliases: [{ name: 'Robe' }], relations: [{ 'target-type': 'artist', artist: { id: BAND, name: 'Extremoduro' } }] }), { status });
    }) as unknown as typeof fetch;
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
  it('recounts only a few cards per request, the rest on the next ones', async () => {
    const store = kv();
    const ids = Array.from({ length: 5 }, (_, i) => `${i}${MBID.slice(1)}`);
    for (const id of ids) store.m.set(`result:${id}`, JSON.stringify(sanitizeResult(upload({ artist: { ...upload().artist, mbid: id } }), id, RESULT_VERSION)));
    store.m.set('recent', JSON.stringify(ids.map((mbid) => ({ mbid, name: 'x', songs: 99, depth: 'deep', finishedAt: Date.now() }))));
    const recount = async () => (await (await handleShared({ method: 'GET', path: 'recent' }, store)).json()).artists.map((a: { songs: number }) => a.songs);
    expect(await recount()).toEqual([...Array(RECOUNT_PER_REQUEST).fill(1), ...Array(5 - RECOUNT_PER_REQUEST).fill(99)]);
    await recount();
    expect(await recount()).toEqual(Array(5).fill(1));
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
  it('checks its songs on MusicBrainz and Apple Music before sharing it', async () => {
    const real = upload({}, [song({ recordingIds: [REC] })]);
    expect((await post(kv(), real)).status).toBe(200);
    // Apple Music links to other tracks, or to another artist's song.
    expect((await post(kv(), real, mb(200, 'Robe Iniesta', { tracks: [{ trackId: 2, trackName: 'Spam', artistName: 'Robe' }] }))).status).toBe(400);
    expect((await post(kv(), real, mb(200, 'Robe Iniesta', { tracks: [{ trackId: 2, trackName: 'Song A', artistName: 'Someone Else' }] }))).status).toBe(400);
    // A MusicBrainz recording of someone else, or one that does not exist.
    expect((await post(kv(), real, mb(200, 'Robe Iniesta', { recordings: [{ id: REC, title: 'Song A', credit: '99999999-9999-9999-9999-999999999999' }] }))).status).toBe(400);
    expect((await post(kv(), real, mb(200, 'Robe Iniesta', { recordings: [] }))).status).toBe(400);
    // Their band's song, credited to the band; a song they only produced, credited to another.
    const band = song({ recordingIds: [REC], roles: ['band'], credits: [{ ...song().credits[0], role: 'band' }] });
    expect((await post(kv(), upload({}, [band]), mb(200, 'Robe Iniesta', { recordings: [{ id: REC, title: 'Song A', credit: BAND }], tracks: [{ trackId: 2, trackName: 'Song A', artistName: 'Extremoduro' }] }))).status).toBe(200);
    const produced = song({ recordingIds: [REC], roles: ['production'], credits: [{ ...song().credits[0], role: 'production' }] });
    expect((await post(kv(), upload({}, [produced]), mb(200, 'Robe Iniesta', { recordings: [{ id: REC, title: 'Song A', credit: BAND.replace(/4/g, '5') }], tracks: [{ trackId: 2, trackName: 'Song A', artistName: 'Other' }] }))).status).toBe(200);
    // MusicBrainz not answering: not shared now (asked again later).
    expect((await post(kv(), real, mb(200, 'Robe Iniesta', { recordingStatus: 500 }))).status).toBe(503);
  });
  it('MusicBrainz busy a few times (as it often is from Cloudflare): asked again, and shared', async () => {
    // The first answers of each request "busy", then the real one.
    const busy = (times: number, match: (url: string) => boolean, inner = mb()) => {
      let n = 0;
      return (async (url: string, init?: RequestInit) => (match(url) && n++ < times ? new Response('busy', { status: 503 }) : inner(url, init))) as unknown as typeof fetch;
    };
    const real = upload({}, [song({ recordingIds: [REC] })]);
    expect((await post(kv(), real, busy(2, (u) => u.includes('/artist/')))).status).toBe(200);
    expect((await post(kv(), real, busy(3, (u) => u.includes('/recording?')))).status).toBe(200);
    // Busy every time: not shared now (the browser tries again).
    expect((await post(kv(), real, busy(99, (u) => u.includes('/recording?')))).status).toBe(503);
  });
  it('a few songs failing the check is fine (a track Apple took down)', async () => {
    const songs = Array.from({ length: 10 }, (_, i) => song({ id: `s${i}`, apple: { ...song().apple, url: `https://music.apple.com/es/album/x/1?i=${100 + i}` } }));
    const tracks = songs.slice(1).map((_, i) => ({ trackId: 101 + i, trackName: 'Song A', artistName: 'Robe' }));
    expect((await post(kv(), upload({}, songs), mb(200, 'Robe Iniesta', { tracks }))).status).toBe(200);
    expect((await post(kv(), upload({}, songs), mb(200, 'Robe Iniesta', { tracks: tracks.slice(0, 5) }))).status).toBe(400);
  });
  it('refused uploads count against the daily limit', async () => {
    const store = kv();
    const bad = mb(200, 'Robe Iniesta', { tracks: [] });
    for (let i = 0; i < 30; i++) await post(store, upload(), bad);
    expect((await post(store, upload())).status).toBe(429);
  });
  it("an uploader's address is kept only under a secret key of the day, never as a plain hash", async () => {
    const store = kv();
    await post(store, upload(), mb(), '1.2.3.4');
    await post(store, upload(), mb(), '1.2.3.4');
    const day = new Date().toISOString().slice(0, 10);
    const rates = [...store.m.keys()].filter((k) => k.startsWith('rate:'));
    // One count for the address (both uploads), and the day's key next to it.
    expect(rates).toHaveLength(1);
    expect(store.m.get(rates[0])).toBe('2');
    expect(store.m.get(`ratekey:${day}`)).toMatch(/^[0-9a-f]{64}$/);
    // Not the plain hash anyone could recompute from the address (the code is public).
    const plain = async (text: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].map((x) => x.toString(16).padStart(2, '0')).join('');
    for (const guess of [`tracksnare:1.2.3.4:${day}`, '1.2.3.4']) expect(rates[0]).not.toContain((await plain(guess)).slice(0, 24));
    // Another day's key gives another name: yesterday's counts cannot be matched to today's.
    expect(await hashed('1.2.3.4', kv())).not.toBe(rates[0].slice('rate:'.length));
  });
  it('says so when it is not set up', async () => {
    expect((await handleShared({ method: 'GET', path: 'recent' }, undefined)).status).toBe(503);
  });
});
