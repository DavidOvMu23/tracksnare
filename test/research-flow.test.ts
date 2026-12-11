/**
 * The whole search (research.ts) on a small made-up artist, with MusicBrainz, Deezer and Apple
 * Music answered from fixtures: identity and bands, own releases and featurings, the Deezer check,
 * the Apple Music catalogues, band songs kept apart, and the notes. Timers are faked so the pauses
 * between Apple Music rounds take no real time.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppleTrack } from '../src/lib/apple';

const ROBE = '11111111-1111-1111-1111-111111111111';
const BAND = '22222222-2222-2222-2222-222222222222';
const OTHER = '33333333-3333-3333-3333-333333333333';

const credit = (...names: [string, string, string?][]) => names.map(([id, name, joinphrase]) => ({ name, joinphrase: joinphrase ?? '', artist: { id, name } }));
const track = (id: string, title: string, length: number, isrc: string, ac: ReturnType<typeof credit>) => ({
  title,
  length,
  'artist-credit': ac,
  recording: { id, title, length, isrcs: [isrc], 'artist-credit': ac },
});
const release = (id: string, title: string, date: string, tracks: ReturnType<typeof track>[], artist = 'Robe') => ({
  id,
  title,
  date,
  status: 'Official',
  barcode: '',
  'artist-credit': [{ name: artist, joinphrase: '' }],
  'release-group': { id: `rg-${id}`, 'primary-type': 'Album', 'secondary-types': [] },
  media: [{ tracks }],
});

// MusicBrainz failing (its loose recordings), for the test of a search that fails.
const FAIL = { on: false };
// MusicBrainz, by the start of the path the engine asks for.
const MB: [RegExp, unknown][] = [
  [new RegExp(`^artist/${ROBE}\\?`), { id: ROBE, name: 'Robe', type: 'Person', aliases: [], relations: [{ 'target-type': 'artist', type: 'member of band', direction: 'forward', artist: { id: BAND, name: 'Extremoduro' } }] }],
  [new RegExp(`^artist/${BAND}\\?`), { id: BAND, name: 'Extremoduro', relations: [] }],
  [new RegExp(`^release\\?artist=${ROBE}&`), { 'release-count': 1, releases: [release('r1', 'Mayéutica', '2021-03-12', [track('rec-a', 'Song A', 200_000, 'ESA012100001', credit([ROBE, 'Robe']))])] }],
  [new RegExp(`^release\\?track_artist=${ROBE}&`), {
    'release-count': 1,
    releases: [release('r2', 'Other Album', '2019-05-01', [track('rec-f', 'Guest Song', 180_000, 'ESA011900002', credit([OTHER, 'Someone', ' feat. '], [ROBE, 'Robe']))], 'Someone')],
  }],
  [new RegExp(`^release\\?artist=${BAND}&`), {
    'release-count': 1,
    releases: [release('r3', 'Band Album', '1996-01-01', [
      track('rec-b1', 'Band Song 1', 240_000, 'ESA019600003', credit([BAND, 'Extremoduro'])),
      track('rec-b2', 'Band Song 2', 250_000, 'ESA019600004', credit([BAND, 'Extremoduro'])),
      track('rec-b3', 'Band Song 3', 260_000, 'ESA019600005', credit([BAND, 'Extremoduro'])),
    ], 'Extremoduro')],
  }],
];

// Deezer, by ISRC: who performs, length and album.
const DZ: Record<string, { title: string; duration: number; contributors: string[] }> = {
  ESA012100001: { title: 'Song A', duration: 200, contributors: ['Robe'] },
  ESA011900002: { title: 'Guest Song', duration: 180, contributors: ['Someone'] },
  ESA019600003: { title: 'Band Song 1', duration: 240, contributors: ['Extremoduro'] },
  // Deezer names him on this one: proof that he takes part.
  ESA019600004: { title: 'Band Song 2', duration: 250, contributors: ['Extremoduro', 'Robe'] },
  ESA019600005: { title: 'Band Song 3', duration: 260, contributors: ['Extremoduro'] },
};

let n = 0;
const apple = (title: string, artist: string, ms: number, album: string): AppleTrack =>
  ({ wrapperType: 'track', kind: 'song', isStreamable: true, trackName: title, artistName: artist, trackTimeMillis: ms, collectionName: album, collectionId: 900 + n, artistId: 10, releaseDate: '2021-03-12T00:00:00Z', trackViewUrl: `https://music.apple.com/es/album/x/${900 + n}?i=${++n}` }) as AppleTrack;

const appleSearch = vi.fn(async (_term: string) => [] as AppleTrack[]);

vi.mock('../src/lib/sources', async (orig) => ({
  ...(await orig<typeof import('../src/lib/sources')>()),
  mb: async (path: string) => {
    if (FAIL.on && path.startsWith('recording?artist=')) throw new Error('MusicBrainz 500');
    return MB.find(([re]) => re.test(path))?.[1] ?? (path.startsWith('recording?') ? { 'recording-count': 0, recordings: [] } : { 'release-count': 0, releases: [] });
  },
  dz: async (path: string) => {
    const isrc = path.match(/^track\/isrc:(\w+)/)?.[1];
    const d = isrc && DZ[isrc];
    if (d) return { id: Number(isrc!.slice(-3)), title: d.title, duration: d.duration, release_date: '2021-03-12', album: { id: 1, title: 'x' }, contributors: d.contributors.map((name) => ({ name, role: 'Main' })) };
    return path.startsWith('search') ? { data: [] } : null;
  },
}));
// Genius, off unless a test turns it on: an artist called "Robe" there, with the songs given.
const G = { on: false, songs: [] as string[] };
const geniusSong = (id: number, title: string) => ({ id, title, url: `https://genius.com/x-${id}`, primary_artist: { id: 7, name: 'Robe' }, featured_artists: [], producer_artists: [], writer_artists: [], media: [] });
vi.mock('../src/lib/extra-sources', async (orig) => ({
  ...(await orig<typeof import('../src/lib/extra-sources')>()),
  apiStatus: async () => ({ genius: G.on, discogs: false }),
  genius: async (path: string) => {
    if (path.startsWith('search')) return { response: { hits: [{ result: { primary_artist: { id: 7, name: 'Robe', url: 'https://genius.com/artists/Robe' } } }] } };
    if (path.startsWith('artists/7/songs')) return { response: { songs: G.songs.map((t, i) => ({ id: 70 + i, title: t })), next_page: null } };
    const id = Number(path.match(/^songs\/(\d+)/)?.[1]);
    return id ? { response: { song: geniusSong(id, G.songs[id - 70]) } } : null;
  },
}));
// Each rebuild of the song list (the Apple Music rounds rebuild it every few seconds).
const builds = { n: 0 };
vi.mock('../src/lib/merge', async (orig) => {
  const m = await orig<typeof import('../src/lib/merge')>();
  return { ...m, buildSongs: (...a: Parameters<typeof m.buildSongs>) => (builds.n++, m.buildSongs(...a)) };
});
vi.mock('../src/lib/photo', () => ({ artistPhoto: async () => undefined }));
vi.mock('../src/lib/apple', async (orig) => ({
  ...(await orig<typeof import('../src/lib/apple')>()),
  appleCatalog: async (names: string[]) =>
    names.includes('Robe')
      ? [apple('Song A', 'Robe', 200_000, 'Mayéutica'), apple('Guest Song (feat. Robe)', 'Someone', 180_000, 'Other Album')]
      : names.includes('Extremoduro')
        ? [apple('Band Song 1', 'Extremoduro', 240_000, 'Band Album'), apple('Band Song 2', 'Extremoduro', 250_000, 'Band Album')]
        : [],
  appleByUpc: async () => [],
  appleArtistSongs: async () => [],
  appleSearch,
  deadAppleLinks: async () => new Set<string>(),
  appleTags: async () => new Map(),
}));

const { research, RESULT_VERSION } = await import('../src/lib/research');
const { applyFilters, DEFAULT_FILTERS } = await import('../src/lib/filters');
const { artistOnly, combine } = await import('../src/lib/bands');

/** Runs the search, moving the fake clock on until it ends. */
async function run(bands: string[] = [], mbid = ROBE) {
  const partials: number[] = [];
  let done = false;
  const p = research(mbid, { depth: 'deep', bands, onProgress: () => {}, onPartial: (r) => partials.push(r.songs.length) }).finally(() => (done = true));
  for (let i = 0; i < 400 && !done; i++) await vi.advanceTimersByTimeAsync(500);
  return { result: await p, partials };
}

describe('the whole search', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('finds their songs and featurings, confirmed on Apple Music', async () => {
    const { result, partials } = await run();
    const byTitle = Object.fromEntries(result.songs.map((s) => [s.title, s]));
    expect(result.version).toBe(RESULT_VERSION);
    expect(result.finishedAt).toBeDefined();
    expect(partials.length).toBeGreaterThan(0);
    expect(byTitle['Song A'].roles).toEqual(['main']);
    expect(byTitle['Song A'].apple?.album).toBe('Mayéutica');
    expect(byTitle['Guest Song'].roles).toEqual(['featured']);
    expect(byTitle['Guest Song'].apple).toBeDefined();
    expect(result.checked).toContain('apple');
  });

  it('without the band added, leaves out its songs he is not on', async () => {
    const { result } = await run();
    const titles = result.songs.map((s) => s.title).sort();
    // Deezer names him on Band Song 2: his song too. The other two are left out, and said.
    expect(titles).toEqual(['Band Song 2', 'Guest Song', 'Song A']);
    expect(result.songs.find((s) => s.title === 'Band Song 2')!.roles).toEqual(expect.arrayContaining(['featured', 'group']));
    expect(result.notes.some((x) => x.startsWith('Se han dejado fuera 2 canciones de Extremoduro'))).toBe(true);
    expect(result.bands).toEqual([]);
  });

  it('with the band added, all its songs come in, confirmed on Apple Music', async () => {
    appleSearch.mockClear();
    const { result } = await run([BAND]);
    const byTitle = Object.fromEntries(result.songs.map((s) => [s.title, s]));
    expect(result.bands).toEqual([BAND]);
    // No proof he is on them: band songs, confirmed through the band's Apple Music catalogue.
    expect(byTitle['Band Song 1'].roles).toEqual(['band']);
    expect(byTitle['Band Song 1'].apple).toBeDefined();
    // Not in the band's catalogue: searched one by one, like any other song.
    expect(byTitle['Band Song 3'].roles).toEqual(['band']);
    expect(appleSearch.mock.calls.some(([term]) => /Band Song 3/.test(term))).toBe(true);
    expect(applyFilters(result.songs, DEFAULT_FILTERS).map((s) => s.title).sort()).toEqual(['Band Song 1', 'Band Song 2', 'Band Song 3', 'Guest Song', 'Song A']);
    expect(applyFilters(result.songs, { ...DEFAULT_FILTERS, view: 'band' }).map((s) => s.title).sort()).toEqual(['Band Song 1', 'Band Song 2', 'Band Song 3']);
    expect(result.notes.some((x) => x.startsWith('Se han dejado fuera'))).toBe(false);
  });

  it("adds the band's own search to his: his part is not searched again, and comes back alone", async () => {
    const { result: robe } = await run();
    const { result: band } = await run([], BAND);
    const both = combine(robe, [band]);
    const byTitle = Object.fromEntries(both.songs.map((s) => [s.title, s]));
    expect(both.bands).toEqual([BAND]);
    expect(both.finishedAt).toBe(robe.finishedAt);
    // Each song once: the one Deezer names him on stays his.
    expect(both.songs.map((s) => s.title).sort()).toEqual(['Band Song 1', 'Band Song 2', 'Band Song 3', 'Guest Song', 'Song A']);
    expect(byTitle['Band Song 2'].roles).toEqual(expect.arrayContaining(['featured', 'group']));
    expect(byTitle['Band Song 1'].roles).toEqual(['band']);
    expect(byTitle['Band Song 1'].apple).toBeDefined();
    expect(byTitle['Band Song 1'].credits[0].evidence[0].as).toBe('Extremoduro');
    expect(applyFilters(both.songs, { ...DEFAULT_FILTERS, view: 'band' }).map((s) => s.title).sort()).toEqual(['Band Song 1', 'Band Song 2', 'Band Song 3']);
    // The note about the band songs left out goes: the band is in.
    expect(both.notes.some((x) => x.startsWith('Se han dejado fuera'))).toBe(false);
    // His search alone, as whoever wants only him gets it.
    const alone = artistOnly(both);
    expect(alone.songs.map((s) => s.title).sort()).toEqual(['Band Song 2', 'Guest Song', 'Song A']);
    expect(alone.bands).toEqual([]);
  });

  it("a Genius artist with their name is theirs only if its songs are songs MusicBrainz found", async () => {
    G.on = true;
    try {
      // A homonym: none of its songs is his.
      G.songs = ['Foreign Hit', 'Other Hit'];
      let titles = (await run()).result.songs.map((s) => s.title);
      expect(titles).not.toContain('Foreign Hit');
      // Him: his songs are there, so the one only Genius knows comes in too.
      G.songs = ['Song A', 'Guest Song', 'Genius Only'];
      titles = (await run()).result.songs.map((s) => s.title);
      expect(titles).toContain('Genius Only');
    } finally {
      G.on = false;
    }
  });

  it('a search that fails stops: no more Apple Music rounds', async () => {
    FAIL.on = true;
    try {
      const p = research(ROBE, { depth: 'deep', onProgress: () => {}, onPartial: () => {} });
      const failed = p.then(() => false, () => true);
      for (let i = 0; i < 40; i++) await vi.advanceTimersByTimeAsync(500);
      expect(await failed).toBe(true);
      const at = builds.n;
      await vi.advanceTimersByTimeAsync(30_000);
      expect(builds.n).toBe(at);
    } finally {
      FAIL.on = false;
    }
  });

  it("a composition goes to their own song of that title, not to someone else's", async () => {
    const robe = MB[0][1] as { relations: unknown[] };
    const before = [...robe.relations];
    // He wrote "Song A" and a "Guest Song" that is not the one he features on (its work has no
    // recording of it on MusicBrainz).
    robe.relations.push(
      { 'target-type': 'work', type: 'composer', direction: 'forward', work: { id: 'w-a', title: 'Song A' } },
      { 'target-type': 'work', type: 'composer', direction: 'forward', work: { id: 'w-g', title: 'Guest Song' } },
    );
    try {
      const byTitle = Object.fromEntries((await run()).result.songs.map((s) => [s.title, s]));
      expect(byTitle['Song A'].roles).toContain('writing');
      expect(byTitle['Guest Song'].roles).not.toContain('writing');
    } finally {
      robe.relations = before;
    }
  });
});
