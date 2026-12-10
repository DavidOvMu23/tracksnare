/** Core logic: title parsing, artist credits, merging observations into songs, exports. */
import { describe, expect, it } from 'vitest';
import { mapRelationship, roleInArtistCredit, splitArtistCredit, type MBCredit } from '../src/lib/credits';
import { playlistCsv, playlistRows, splitParts } from '../src/lib/exporters';
import { applyFilters, DEFAULT_FILTERS } from '../src/lib/filters';
import { buildSongs, confidenceOf, type Observation } from '../src/lib/merge';
import { earlier, isImitation, key, parseTitle, splitNames } from '../src/lib/normalize';
import { streamingLinks } from '../src/lib/research';
import { bandOnly } from '../src/lib/types';

const ac = (...parts: [string, string, string?][]): MBCredit[] => parts.map(([id, name, joinphrase]) => ({ name, joinphrase, artist: { id, name } }));
const MAC = 'mac';
const rel = (id: string, title: string, date: string, extra: Partial<Observation['release']> = {}) => ({ id, title, date, secondary: [], status: 'Official', type: 'Album', ...extra });
const obs = (o: Partial<Observation> & { recordingId: string; title: string }, role: 'main' | 'featured' | 'production' | 'writing' = 'main', scope: 'track' | 'release' | 'work' = 'track'): Observation => ({
  isrcs: [],
  ...o,
  credit: { role, label: role, credited: true, evidence: { source: 'musicbrainz', detail: 'x', scope } },
});

describe('titles', () => {
  it('separates featuring and version, ignores remaster tags', () => {
    expect(parseTitle('Dang! (feat. Anderson .Paak)')).toMatchObject({ base: 'Dang!', featured: ['Anderson .Paak'], version: undefined });
    expect(parseTitle('Blue World - 2020 Remaster').version).toBeUndefined();
    expect(parseTitle('Self Care (Live)').version).toBe('En directo');
    expect(parseTitle("Love Story (Taylor's Version)").version).toBe("Taylor's Version");
    expect(parseTitle('Thats On Me - Remix').version).toBe('Remix');
  });
  it('does not take "with" inside a normal title as a featuring', () => {
    expect(parseTitle('Dancing with Myself').featured).toEqual([]);
  });
  it('splits artist lists but keeps known names together', () => {
    expect(splitNames('Tyler, The Creator & Kali Uchis')).toEqual(['Tyler, The Creator', 'Kali Uchis']);
    expect(splitNames('A x B, C')).toEqual(['A', 'B', 'C']);
  });
  it('detects karaoke / tribute releases', () => {
    expect(isImitation('Karaoke Hits Vol. 3')).toBe(true);
    expect(isImitation('Swimming')).toBe(false);
  });
  it('prefers a precise date over a bare year of the same year', () => {
    expect(earlier('2018', '2018-08-03')).toBe('2018-08-03');
    expect(key('Mac Miller')).toBe(key('mac  miller'));
  });
});

describe('credits', () => {
  it('reads main vs featured from the artist credit', () => {
    const ids = new Set([MAC]);
    expect(roleInArtistCredit(ac([MAC, 'Mac Miller', ' feat. '], ['x', 'X']), ids)?.role).toBe('main');
    expect(roleInArtistCredit(ac(['a', 'Ariana Grande', ' feat. '], [MAC, 'Mac Miller']), ids)?.role).toBe('featured');
    expect(roleInArtistCredit(ac(['a', 'Free Nationals', ' & '], [MAC, 'Mac Miller']), ids)?.role).toBe('main');
    expect(roleInArtistCredit(ac(['a', 'Someone']), ids)).toBeUndefined();
    expect(splitArtistCredit(ac(['a', 'A', ' feat. '], ['b', 'B', ' & '], ['c', 'C']))).toEqual({ main: ['A'], featured: ['B', 'C'], text: 'A feat. B & C' });
  });
  it('maps MusicBrainz relationships to roles', () => {
    expect(mapRelationship('producer', ['executive'])).toEqual({ role: 'production', label: 'Producción ejecutiva' });
    expect(mapRelationship('vocal', ['background vocals'])?.label).toBe('Coros');
    expect(mapRelationship('lyricist')?.role).toBe('writing');
    expect(mapRelationship('mix')?.role).toBe('engineering');
    expect(mapRelationship('unknown-type')).toBeUndefined();
  });
  it('scores confidence from sources and scope', () => {
    expect(confidenceOf([{ source: 'musicbrainz', detail: '', scope: 'track' }])).toBe('medium');
    expect(confidenceOf([{ source: 'musicbrainz', detail: '', scope: 'track' }, { source: 'deezer', detail: '', scope: 'track' }])).toBe('high');
    expect(confidenceOf([{ source: 'musicbrainz', detail: '', scope: 'work' }])).toBe('low');
  });
});

describe('merging', () => {
  const credit = ac([MAC, 'Mac Miller']);
  it('merges the same recording across releases and keeps remixes apart', () => {
    const songs = buildSongs({
      artistNameKeys: new Set([key('Mac Miller')]),
      observations: [
        obs({ recordingId: 'r1', title: 'Self Care', lengthMs: 345000, isrcs: ['USWB11801484'], artistCredit: credit, release: rel('a', 'Swimming', '2018-08-03') }),
        obs({ recordingId: 'r2', title: 'Self Care', lengthMs: 345500, isrcs: ['USWB11801484'], artistCredit: credit, release: rel('b', 'Swimming (Deluxe)', '2019', { secondary: [] }) }),
        obs({ recordingId: 'r3', title: 'Self Care (Remix)', lengthMs: 300000, artistCredit: credit, release: rel('c', 'Remixes', '2019') }),
      ],
    });
    expect(songs).toHaveLength(2);
    const orig = songs.find((s) => !s.version)!;
    expect(orig.releases).toHaveLength(2);
    expect(orig.album?.title).toBe('Swimming');
    expect(orig.date).toBe('2018-08-03');
    expect(songs.find((s) => s.version)?.version).toBe('Remix');
  });
  it('confirms a featuring with Deezer and marks it high confidence', () => {
    const [s] = buildSongs({
      artistNameKeys: new Set([key('Mac Miller')]),
      deezer: new Map([['USUM71600001', { id: 1, url: 'https://deezer.com/track/1', contributors: [{ name: 'Ariana Grande', role: 'Main' }, { name: 'Mac Miller', role: 'Featured' }] }]]),
      observations: [obs({ recordingId: 'r', title: 'The Way', isrcs: ['USUM71600001'], artistCredit: ac(['a', 'Ariana Grande', ' feat. '], [MAC, 'Mac Miller']), release: rel('x', 'Yours Truly', '2013-08-30') }, 'featured')],
    });
    expect(s.roles).toEqual(['featured']);
    expect(s.confidence).toBe('high');
    expect(s.onStreaming).toBe(true);
    expect(s.featuredArtists).toEqual(['Mac Miller']);
  });
  it('drops karaoke releases and keeps album-only production below high', () => {
    const songs = buildSongs({
      artistNameKeys: new Set(),
      observations: [
        obs({ recordingId: 'k', title: 'Song', artistCredit: credit, release: rel('k', 'Karaoke Party', '2010') }),
        obs({ recordingId: 'p', title: 'Prod', artistCredit: ac(['o', 'Other']), isrcs: ['USAAA1000001'], release: rel('p', 'Other Album', '2012') }, 'production', 'release'),
      ],
    });
    expect(songs.map((s) => s.title)).toEqual(['Prod']);
    expect(songs[0].confidence).toBe('low');
  });
});

describe('filters and playlist export', () => {
  const songs = buildSongs({
    artistNameKeys: new Set(),
    observations: [
      obs({ recordingId: '1', title: 'Old Mixtape Song', artistCredit: ac([MAC, 'Mac Miller']), release: rel('m', 'Mixtape', '2008', { status: 'Bootleg' }) }),
      obs({ recordingId: '2', title: 'Hit, "Live"', isrcs: ['USAAA2000001'], artistCredit: ac([MAC, 'Mac Miller']), release: rel('h', 'Album', '2016') }),
      obs({ recordingId: '3', title: 'Beat', isrcs: ['USAAA2000002'], artistCredit: ac(['o', 'Other']), release: rel('b', 'Theirs', '2014') }, 'production'),
    ],
  });
  it('filters by view and streaming availability, newest first', () => {
    expect(applyFilters(songs, { ...DEFAULT_FILTERS, view: 'main' }).map((s) => s.title)).toEqual(['Hit, "Live"']);
    // "All" = songs where the artist is heard; one they only produced is under "Production".
    expect(applyFilters(songs, DEFAULT_FILTERS).map((s) => s.title)).toEqual(['Hit, "Live"']);
    expect(applyFilters(songs, { ...DEFAULT_FILTERS, view: 'production' }).map((s) => s.title)).toEqual(['Beat']);
    expect(applyFilters(songs, { ...DEFAULT_FILTERS, view: 'production' }).map((s) => s.title)).toEqual(['Beat']);
  });
  it('writes Soundiiz/TuneMyMusic CSV parts', () => {
    const rows = playlistRows(songs);
    expect(rows.map((r) => r.title)).toEqual(['Old Mixtape Song', 'Beat', 'Hit, "Live"']);
    const csv = playlistCsv(rows.slice(2), 'Mix');
    // Soundiiz's own columns: with them it uses the ISRC to pick the exact recording.
    const [head, row] = csv.split('\r\n');
    expect(head).toBe('title,artist,album,isrc,platform,trackId,duration,addedDate,addedBy,url');
    expect(row).toMatch(/^"Hit, ""Live""",Mac Miller,Album,USAAA2000001,,,(\d+s)?,,,$/);
    expect(splitParts([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
  it('keeps a live version apart from the studio one, before and after Apple Music names them', () => {
    const base = songs.find((x) => x.title === 'Beat')!;
    const studio = { ...base, id: 'g1', title: 'Guerrero', baseTitle: 'Guerrero', version: undefined, mainArtists: ['Robe'], apple: { url: 'https://music.apple.com/es/album/x/1?i=1' } };
    const live = { ...studio, id: 'g2', version: 'En directo', apple: { url: 'https://music.apple.com/es/album/y/2?i=2' } };
    const twin = { ...studio, id: 'g3', apple: { url: 'https://music.apple.com/es/album/z/3?i=3' } };
    // The studio song on two records (two Apple links) still goes once; the live one is another song.
    expect(playlistRows([studio, live, twin])).toHaveLength(2);
    // Apple's names (here the same title for both) do not change the count.
    const tags = new Map([['g1', { title: 'Guerrero', artist: 'Robe', album: 'A' }], ['g2', { title: 'Guerrero', artist: 'Robe', album: 'B' }], ['g3', { title: 'Guerrero', artist: 'Robe', album: 'C' }]]);
    expect(playlistRows([studio, live, twin], undefined, tags)).toHaveLength(2);
  });
});

describe('streaming links from MusicBrainz', () => {
  it('keeps only streaming pages of the six platforms', () => {
    const rel = (type: string, resource: string) => ({ type, url: { resource } });
    expect(
      streamingLinks([
        rel('free streaming', 'https://open.spotify.com/album/abc'),
        rel('streaming', 'https://music.apple.com/us/album/123'),
        rel('streaming', 'https://tidal.com/album/9'),
        rel('amazon asin', 'https://www.amazon.com/dp/B0'),
        rel('free streaming', 'https://artist.bandcamp.com/album/x'),
        rel('discogs', 'https://www.discogs.com/release/1'),
      ]),
    ).toEqual({ spotify: 'https://open.spotify.com/album/abc', apple: 'https://music.apple.com/us/album/123', tidal: 'https://tidal.com/album/9' });
    expect(streamingLinks([])).toBeUndefined();
  });
});

describe('group songs', () => {
  const groupObs = (recordingId: string, isrc: string) =>
    ({
      recordingId,
      title: `Group song ${recordingId}`,
      isrcs: [isrc],
      artistCredit: ac(['hg', 'Hustle Gang']),
      release: rel(`r${recordingId}`, 'Hustle Gang Album', '2013'),
      credit: { role: 'group', label: 'Con Hustle Gang', credited: true, evidence: { source: 'musicbrainz', detail: 'Como miembro de Hustle Gang', scope: 'track' } },
    }) as Observation;
  const deezer = new Map([
    ['USAAA1300001', { id: 1, url: 'u', contributors: [{ name: 'Hustle Gang', role: 'Main' }, { name: 'Travis Scott', role: 'Main' }] }],
    ['USAAA1300002', { id: 2, url: 'u', contributors: [{ name: 'Hustle Gang', role: 'Main' }, { name: 'T.I.', role: 'Main' }] }],
  ]);
  it('a group song is theirs only when the artist personally takes part; the rest only if the band was added', () => {
    const stats = { groupSongsWithoutArtist: 0 };
    const songs = buildSongs({ artistNameKeys: new Set([key('Travis Scott')]), bandIds: new Set(), stats, observations: [groupObs('1', 'USAAA1300001'), groupObs('2', 'USAAA1300002')], deezer });
    expect(songs.map((s) => s.title)).toEqual(['Group song 1']);
    expect(songs[0].roles).toEqual(expect.arrayContaining(['featured', 'group']));
    expect(stats.groupSongsWithoutArtist).toBe(1);
  });
  it('with the band added to the search, its other songs stay as band songs, in "All" and their own tab', () => {
    const stats = { groupSongsWithoutArtist: 0 };
    const songs = buildSongs({ artistNameKeys: new Set([key('Travis Scott')]), bandIds: new Set(['hg']), stats, observations: [groupObs('1', 'USAAA1300001'), groupObs('2', 'USAAA1300002')], deezer });
    const band = songs.find((s) => s.title === 'Group song 2')!;
    expect(band.roles).toEqual(['band']);
    expect(band.confidence).toBe('low');
    expect(bandOnly(band)).toBe(true);
    expect(stats.groupSongsWithoutArtist).toBe(0);
    expect(applyFilters(songs, DEFAULT_FILTERS).map((s) => s.title).sort()).toEqual(['Group song 1', 'Group song 2']);
    expect(applyFilters(songs, { ...DEFAULT_FILTERS, view: 'band' }).map((s) => s.title).sort()).toEqual(['Group song 1', 'Group song 2']);
    // Song 1 is his (featured): under "Collaborations", not "Other credits".
    expect(applyFilters(songs, { ...DEFAULT_FILTERS, view: 'featured' }).map((s) => s.title)).toEqual(['Group song 1']);
  });
  it('the original of a band song is theirs when they sing on another recording of it (a re-recording)', () => {
    const stats = { groupSongsWithoutArtist: 0 };
    const group = (id: string, title: string, year: string, extra: Partial<Observation> = {}) =>
      ({ ...groupObs(id, `ESAAA${id}`), title, release: rel(`r${id}`, 'Deltoya', year), ...extra }) as Observation;
    const songs = buildSongs({
      artistNameKeys: new Set([key('Robe')]),
      bandIds: new Set(),
      stats,
      observations: [
        group('1', 'Papel secante', '1992'),
        // MusicBrainz credits his vocals on the 2004 re-recording only.
        group('2', 'Papel secante (versión 2004)', '2004'),
        { ...group('2', 'Papel secante (versión 2004)', '2004'), credit: { role: 'vocals', label: 'Voz', credited: true, evidence: { source: 'musicbrainz', detail: 'Voz', scope: 'track' } } } as Observation,
        // No recording of this one with proof: left out, as before.
        group('3', 'Otra del grupo', '1992'),
      ],
    });
    expect(songs.map((x) => x.title).sort()).toEqual(['Papel secante', 'Papel secante (versión 2004)']);
    expect(songs.find((x) => x.title === 'Papel secante')!.roles).toEqual(['group']);
    expect(applyFilters(songs, DEFAULT_FILTERS).map((x) => x.title)).toEqual(['Papel secante']);
    expect(stats.groupSongsWithoutArtist).toBe(1);
  });
  it('a group song he only produced counts as a production, not as his song', () => {
    const songs = buildSongs({
      artistNameKeys: new Set([key('Travis Scott')]),
      observations: [
        groupObs('3', 'USAAA1300003'),
        { ...groupObs('3', 'USAAA1300003'), credit: { role: 'production', label: 'Producción', credited: true, evidence: { source: 'genius', detail: 'Productor (en Genius)', scope: 'track' } } },
      ],
      deezer: new Map([['USAAA1300003', { id: 3, url: 'u', contributors: [{ name: 'Hustle Gang', role: 'Main' }] }]]),
    });
    expect(songs).toHaveLength(1);
    expect(songs[0].roles).toEqual(['production']);
  });
});

import { matchDeezer } from '../src/lib/platforms';
describe('preview search', () => {
  it('only accepts the same song on Deezer', () => {
    const song = { baseTitle: 'Self Care', version: undefined, mainArtists: ['Mac Miller'], featuredArtists: [], durationMs: 345_000 };
    const res = [
      { id: 1, title: 'Self Care', artist: { name: 'Karaoke Band' }, duration: 345, preview: 'x' },
      { id: 2, title: 'Self Care (Live)', artist: { name: 'Mac Miller' }, duration: 340, preview: 'y' },
      { id: 3, title: 'Self Care', artist: { name: 'Mac Miller' }, duration: 345, preview: 'z' },
    ];
    expect(matchDeezer(song, res)?.id).toBe(3);
    expect(matchDeezer(song, res.slice(0, 2))).toBeUndefined();
  });
});

describe('same song told differently by Genius and MusicBrainz', () => {
  const mbCredit = ac(['fu', 'Future'], ['dr', 'Drake'], ['ts', 'Travis Scott']);
  it('joins them and uses the official title to tell featuring from main', () => {
    const songs = buildSongs({
      artistNameKeys: new Set([key('Travis Scott')]),
      observations: [
        {
          recordingId: 'mb1', title: 'Ya Hit', lengthMs: 214_000, isrcs: ['USSM12605494'], artistCredit: mbCredit,
          release: rel('r1', 'Ya Hit (feat. Drake, Travis Scott & Loe Shimmy) - Single', '2026-11-04'),
          credit: { role: 'main', label: 'Artista principal', credited: true, evidence: { source: 'musicbrainz', detail: 'x', scope: 'track' } },
        },
        {
          recordingId: 'genius:1', title: 'Ya Hit', isrcs: [],
          artistCredit: [{ name: 'Future', joinphrase: ' feat. ', artist: { id: 'g1', name: 'Future' } }, { name: 'Travis Scott', joinphrase: '', artist: { id: 'g2', name: 'Travis Scott' } }] as any,
          credit: { role: 'featured', label: 'Featuring', credited: true, evidence: { source: 'genius', detail: 'y', scope: 'track' } },
        },
      ] as Observation[],
      deezer: new Map([['USSM12605494', { id: 9, url: 'u', title: 'Ya Hit (feat. Drake, Travis Scott & Loe Shimmy)', contributors: [{ name: 'Travis Scott', role: 'Main' }] }]]),
    });
    expect(songs).toHaveLength(1);
    expect(songs[0].roles).toEqual(['featured']);
    expect(songs[0].credits[0].evidence.map((e) => e.source).sort()).toEqual(['deezer', 'genius', 'musicbrainz']);
  });
});

describe('one song written three ways in MusicBrainz (GASS)', () => {
  const obs = (id: string, title: string, credit: MBCredit[], lengthMs: number, isrcs: string[] = []) =>
    ({ recordingId: id, title, lengthMs, isrcs, artistCredit: credit, release: rel(`r${id}`, 'LOCKED IN', '2026'),
       credit: { role: 'main', label: 'Artista principal', credited: true, evidence: { source: 'musicbrainz', detail: 'x', scope: 'track' } } }) as Observation;
  it('becomes one featuring', () => {
    const songs = buildSongs({
      artistNameKeys: new Set([key('Travis Scott')]),
      observations: [
        obs('a', 'GASS (feat. Travis Scott)', ac(['n', 'Nemzzz']), 114_000),
        obs('b', 'GASS', ac(['n', 'Nemzzz', ' & '], ['t', 'Travis Scott']), 116_571, ['GBAHS2600451']),
        obs('c', 'GASS', ac(['n', 'Nemzzz', ' feat. '], ['t', 'Travis Scott']), 117_000),
        obs('d', 'Intro', ac(['n', 'Nemzzz']), 60_000),
        obs('e', 'Intro', ac(['n', 'Nemzzz']), 150_000),
      ],
    });
    const gass = songs.filter((s) => s.baseTitle === 'GASS');
    expect(gass).toHaveLength(1);
    expect(gass[0].roles).toEqual(['featured']);
    expect(songs.filter((s) => s.baseTitle === 'Intro')).toHaveLength(2);
  });
});

describe('Genius combined artist ("¥$, Kanye West & Ty Dolla $ign")', () => {
  it('joins the MusicBrainz copy and trusts Deezer on who is a main artist', () => {
    const songs = buildSongs({
      artistNameKeys: new Set([key('Travis Scott')]),
      observations: [
        { recordingId: 'mb', title: 'FUK SUMN', lengthMs: 210_000, isrcs: ['QZ7XS2400010'], artistCredit: ac(['ys', '¥$']),
          credit: { role: 'main', label: 'Artista principal', credited: true, evidence: { source: 'musicbrainz', detail: 'x', scope: 'track' } } },
        { recordingId: 'genius:9', title: 'FUK SUMN', isrcs: [], artistCredit: ac(['g1', '¥$, Kanye West & Ty Dolla $ign', ' feat. '], ['g2', 'Travis Scott']),
          credit: { role: 'featured', label: 'Featuring', credited: true, evidence: { source: 'genius', detail: 'y', scope: 'track' } } },
      ] as Observation[],
      deezer: new Map([['QZ7XS2400010', { id: 1, url: 'u', title: 'FUK SUMN', contributors: [{ name: '¥$', role: 'Main' }, { name: 'Kanye West', role: 'Main' }, { name: 'Ty Dolla $ign', role: 'Main' }] }]]),
    });
    expect(songs).toHaveLength(1);
    expect(songs[0].roles).toEqual(['featured']);
  });
});

describe('album choice', () => {
  it("prefers the artist's own record over a DJ's mixtape marked official", () => {
    const credit = ac([MAC, 'Mac Miller']);
    const [s] = buildSongs({
      artistNameKeys: new Set([key('Mac Miller')]),
      observations: [
        obs({ recordingId: 'r1', title: 'I Can Tell', lengthMs: 235000, artistCredit: credit, release: rel('m', 'ATL Forever', '2015-06-01', { secondary: ['Mixtape/Street'], artist: 'DJ Somebody' }) }),
        obs({ recordingId: 'r1', title: 'I Can Tell', lengthMs: 235000, artistCredit: credit, release: rel('a', 'Rodeo', '2015-09-04', { artist: 'Mac Miller' }) }),
      ],
    });
    expect(s.album?.title).toBe('Rodeo');
  });
});

describe('playlist order', () => {
  const song = (title: string, date?: string) => ({ ...buildSongs({ artistNameKeys: new Set([key('Mac Miller')]), observations: [obs({ recordingId: title, title, artistCredit: ac([MAC, 'Mac Miller']) })] })[0], date });
  const list = [song('B', '2015-01-01'), song('C'), song('A', '2018-01-01')];
  it('oldest first by default, songs without date last', () => {
    expect(playlistRows(list).map((r) => r.title)).toEqual(['B', 'A', 'C']);
  });
  it('newest first and by title', () => {
    expect(playlistRows(list, { by: 'date', desc: true }).map((r) => r.title)).toEqual(['A', 'B', 'C']);
    expect(playlistRows(list, { by: 'title', desc: false }).map((r) => r.title)).toEqual(['A', 'B', 'C']);
    expect(playlistRows(list, { by: 'title', desc: true }).map((r) => r.title)).toEqual(['C', 'B', 'A']);
  });
  it('shuffle keeps every song and repeats with the same seed', () => {
    const a = playlistRows(list, { by: 'random', desc: false, seed: 7 }).map((r) => r.title);
    expect([...a].sort()).toEqual(['A', 'B', 'C']);
    expect(playlistRows(list, { by: 'random', desc: false, seed: 7 }).map((r) => r.title)).toEqual(a);
  });
});
