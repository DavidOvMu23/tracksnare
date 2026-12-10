import { describe, expect, it } from 'vitest';
import { applyFilters, countByView, DEFAULT_FILTERS, foundCount, oneEach, songKey } from '../src/lib/filters';
import type { Credit, Role, Song } from '../src/lib/types';

const credit = (role: Role): Credit => ({ role, label: role, credited: true, evidence: [{ source: 'musicbrainz', detail: '', scope: 'track' }], confidence: 'high' });
let n = 0;
const ms = (m: number, sec = 0) => (m * 60 + sec) * 1000;
const song = (title: string, o: Partial<Song> & { live?: boolean; compilation?: boolean; roles?: Role[] } = {}): Song => {
  const roles = o.roles ?? ['main'];
  return {
    id: `s${++n}`, title, baseTitle: o.baseTitle ?? title, version: o.version, artistCredit: 'Extremoduro', mainArtists: ['Extremoduro'], featuredArtists: [],
    durationMs: o.durationMs, date: o.date, album: o.album, releases: [], isrcs: [], recordingIds: [], credits: roles.map(credit), roles, confidence: 'high', sources: ['musicbrainz'], onStreaming: true,
    flags: { live: !!o.live, soundtrack: false, mixtape: false, unofficial: false, compilationOnly: !!o.compilation },
  };
};

describe('each song once', () => {
  const original = song('Amor castúo', { date: '1989-01-01' });
  const songs = [
    song('Amor castúo (versión 2004)', { baseTitle: 'Amor castúo', version: 'Versión', date: '2004-01-01' }),
    song('Amor castúo (Instrumental)', { baseTitle: 'Amor castúo', version: 'Instrumental', date: '2011-01-01', roles: ['band'] }),
    song('Amor castúo', { live: true, version: 'En directo', date: '1997-01-01' }),
    original,
    song('Decidí', { date: '1989-01-01' }),
  ];
  it('live, instrumental and re-recorded versions are the same song', () => {
    expect(new Set(songs.slice(0, 4).map(songKey)).size).toBe(1);
    expect(songKey(songs[4])).not.toBe(songKey(original));
  });
  it('keeps the original studio recording', () => {
    expect(oneEach(songs).map((s) => s.id)).toEqual([original.id, songs[4].id]);
  });
  it('the list and the tab counts show songs, not recordings, unless every recording is asked for', () => {
    expect(applyFilters(songs, DEFAULT_FILTERS)).toHaveLength(2);
    expect(countByView(songs, DEFAULT_FILTERS).all).toBe(2);
    expect(applyFilters(songs, { ...DEFAULT_FILTERS, versions: true })).toHaveLength(5);
    // The tabs always count songs: the switch only shows every recording in the list.
    expect(countByView(songs, { ...DEFAULT_FILTERS, versions: true }).all).toBe(2);
  });
  it('"All" holds the songs where the artist is heard, not the ones they only wrote', () => {
    const written = song('Otra', { roles: ['writing'] });
    expect(applyFilters([written], DEFAULT_FILTERS)).toHaveLength(0);
    expect(applyFilters([written], { ...DEFAULT_FILTERS, view: 'writing' })).toHaveLength(1);
  });
  it('while searching, the songs found are counted like the page: not yet confirmed ones too', () => {
    const unconfirmed = { ...song('Decidí'), onStreaming: false };
    const written = song('Otra', { roles: ['writing'] });
    expect(foundCount([...songs, unconfirmed, written])).toBe(2);
    expect(foundCount([song('Nueva'), { ...song('Sin confirmar'), onStreaming: false }])).toBe(2);
  });
  it('two studio songs that share a title but not a length are two songs ("Intro" on two records)', () => {
    const a = song('Intro', { date: '2015-01-01', durationMs: ms(1, 20) });
    const b = song('Intro', { date: '2019-01-01', durationMs: ms(3, 5) });
    const sameOnCompilation = song('Intro', { date: '2020-01-01', durationMs: ms(1, 22), compilation: true });
    expect(countByView([a, b, sameOnCompilation], DEFAULT_FILTERS).all).toBe(2);
    expect(oneEach([a, b, sameOnCompilation]).map((s) => s.id)).toEqual([a.id, b.id]);
  });
  it('a live take is known by its title or album too, and never shown instead of the studio one', () => {
    const studio = song('Cartas desde Gaia', { date: '2016-01-01', durationMs: ms(4, 3) });
    const live = song('Cartas Desde Gaia (Directo Desde Madrid, WiZink Center)', { baseTitle: 'Cartas Desde Gaia (Directo Desde Madrid, WiZink Center)', date: '2015-01-01', durationMs: ms(4, 22) });
    const onLiveAlbum = song('Cartas desde Gaia', { date: '2014-01-01', durationMs: ms(5, 40), album: { id: 'x', title: 'Bienvenidos al Temporal (Directo)' } as Song['album'] });
    expect(countByView([studio, live, onLiveAlbum], DEFAULT_FILTERS).all).toBe(1);
    expect(oneEach([live, onLiveAlbum, studio]).map((s) => s.id)).toEqual([studio.id]);
  });
  it('singing on a song of their own band is the band song, not a collaboration', () => {
    const member = song('Sucede', { roles: ['vocals', 'group', 'writing'] });
    expect(applyFilters([member], DEFAULT_FILTERS)).toHaveLength(1);
    expect(applyFilters([member], { ...DEFAULT_FILTERS, view: 'featured' })).toHaveLength(0);
    expect(applyFilters([member], { ...DEFAULT_FILTERS, view: 'band' })).toHaveLength(1);
    expect(applyFilters([member], { ...DEFAULT_FILTERS, view: 'writing' })).toHaveLength(1);
  });
});

import { sameTitle } from '../src/lib/normalize';
describe('censored titles on Apple Music', () => {
  it('"P**a" is "Puta", letter by letter', () => {
    expect(sameTitle('P**a', 'Puta')).toBe(true);
    expect(sameTitle('P**a', 'Pausa')).toBe(false);
    expect(sameTitle('P**a Humanidad', 'Puta humanidad')).toBe(true);
    expect(sameTitle('Golfa', 'Golfa')).toBe(true);
  });
});
