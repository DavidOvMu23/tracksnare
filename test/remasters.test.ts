import { describe, expect, it } from 'vitest';
import { playlistRows } from '../src/lib/exporters';
import { oneEach } from '../src/lib/filters';
import { withRemasters } from '../src/lib/remasters';
import type { Song } from '../src/lib/types';

let n = 0;
const song = (title: string, o: Partial<Song> & { live?: boolean } = {}): Song => ({
  id: `r${++n}`, title, baseTitle: o.baseTitle ?? title, version: o.version, artistCredit: 'Extremoduro', mainArtists: ['Extremoduro'], featuredArtists: [],
  durationMs: o.durationMs ?? 200_000, date: o.date, year: o.date ? Number(o.date.slice(0, 4)) : undefined, album: o.album, releases: [], isrcs: [], recordingIds: [],
  credits: [], roles: ['main'], confidence: 'high', sources: ['musicbrainz'], onStreaming: true, apple: o.apple,
  flags: { live: !!o.live, soundtrack: false, mixtape: false, unofficial: false, compilationOnly: false },
});
const apple = (i: number, album: string, title = 't') => ({ url: `https://music.apple.com/es/album/x/1?i=${i}`, title, artist: 'Extremoduro', album });

describe('remastered sound', () => {
  const deltoya = { id: 'd', title: 'Deltoya' } as Song['album'];
  const papel = song('Papel secante', { date: '1992-06-08', album: deltoya, apple: apple(1, 'Deltoya', 'Papel Secante') });
  const papel2004 = song('Papel secante (versión 2004)', { baseTitle: 'Papel secante', version: 'Versión', date: '2004-11-15', apple: apple(2, 'Deltoya (2004)', 'Papel Secante (Versión 2004)') });
  const papelLive = song('Papel secante', { live: true, version: 'En directo', date: '2008-01-01', apple: apple(3, 'Directo') });
  const decidi = song('Decidí', { date: '1989-01-01', apple: apple(4, 'Rock Transgresivo', 'Decidí') });
  const all = [papel, papel2004, papelLive, decidi];
  const chosen = oneEach(all);
  it('takes the re-recording ("versión 2004") of each song that has one, never a live take', () => {
    const rem = withRemasters(chosen, all);
    expect(rem.map((s) => s.apple?.url)).toEqual([papel2004.apple!.url, decidi.apple!.url]);
    // With the original's date.
    expect(rem[0].date).toBe('1992-06-08');
  });
  it('same songs, same order as the originals', () => {
    const rem = withRemasters(chosen, all);
    const sortAs = new Map(rem.flatMap((s, i) => (s !== chosen[i] ? [[s.id, chosen[i]] as const] : [])));
    const a = playlistRows(chosen).map((r) => r.appleUrl);
    const b = playlistRows(rem, undefined, undefined, undefined, sortAs).map((r) => r.appleUrl);
    expect(b).toHaveLength(a.length);
    expect(b).toEqual([decidi.apple!.url, papel2004.apple!.url]);
    expect(a).toEqual([decidi.apple!.url, papel.apple!.url]);
  });
});

import { sortSongs } from '../src/lib/exporters';
describe('order by date', () => {
  it('a record goes at its first release, even when most of its songs are dated by a reissue', () => {
    const rel = (title: string, date: string) => ({ id: `${title}${date}`, title, date, secondary: [] });
    const rt = (title: string, date: string, extra = false) => ({
      ...song(title, { date, apple: apple(title.length + 100, 'Rock Transgresivo') }),
      releases: [rel('Rock transgresivo', '1994-08-26'), ...(extra ? [rel('Rock Transgresivo', '1989-01-01')] : [])],
    });
    const a = rt('Romperás', '1994-08-26');
    const b = rt('La hoguera', '1994-08-26');
    const c = rt('Jesucristo García', '1989-01-01', true);
    const somos = { ...song('Desidia', { date: '1991', apple: apple(900, 'Somos Unos Ánimales') }), releases: [rel('Somos unos animales', '1991')] };
    const amigos = { ...song('Sin dios ni amo', { date: '1993-09-17', apple: apple(901, 'Dónde Están Mis Amigos') }), releases: [rel('¿Dónde están mis amigos?', '1993-09-17')] };
    const order = sortSongs([amigos, somos, a, b, c], { by: 'date', desc: false }).map((s) => s.title);
    expect(order.slice(0, 3).sort()).toEqual(['Jesucristo García', 'La hoguera', 'Romperás']);
    expect(order.slice(3)).toEqual(['Desidia', 'Sin dios ni amo']);
  });
  it("Genius's date of a record only counts when no other source dates it", () => {
    const rel = (id: string, title: string, date: string) => ({ id, title, date, secondary: [] });
    // Genius dates "L8 To The Party, Vol. 3" by a leak (January 2023); Apple Music, by its release.
    const cover = { ...song('Call Out My Name', { date: '2025-02-18', apple: apple(910, 'L8 To The Party, Vol. 3') }), releases: [rel('genius-album:1', 'L8 To The Party, Vol. 3', '2023-01-26'), rel('apple:x', 'L8 To The Party, Vol. 3', '2025-02-18')] };
    const between = { ...song('Dollhouse', { date: '2024-06-01', apple: apple(911, 'The Idol') }), releases: [rel('m1', 'The Idol', '2024-06-01')] };
    // A record only Genius dates keeps that date.
    const onlyGenius = { ...song('Elastic Heart', { date: '2014-01-01', apple: apple(912, 'Catching Fire') }), releases: [rel('genius-album:2', 'Catching Fire', '2013-11-19')] };
    const order = sortSongs([cover, between, onlyGenius], { by: 'date', desc: false }).map((s) => s.title);
    expect(order).toEqual(['Elastic Heart', 'Dollhouse', 'Call Out My Name']);
  });
});

import { withRecordDates } from '../src/lib/merge';
describe("songs at their record's first release", () => {
  const rel = (title: string, date: string) => ({ id: `${title}${date}`, title, date, secondary: [], status: 'Official' });
  const rt = { id: 'rt', title: 'Rock transgresivo' } as Song['album'];
  it('moves a studio original dated by a reissue to the first release, not a re-recording', () => {
    const reissued = { ...song('Romperás', { date: '1994-08-26', album: rt }), releases: [rel('Rock transgresivo', '1994-08-26')] };
    const first = { ...song('Jesucristo García', { date: '1989-01-01', album: rt }), releases: [rel('Rock Transgresivo', '1989-01-01'), rel('Rock transgresivo', '1994-08-26')] };
    const take = { ...song('Arrebato (versión 2004)', { baseTitle: 'Arrebato', version: 'Versión', date: '2004-11-15', album: rt }), releases: [rel('Rock transgresivo', '2004-11-15')] };
    const out = withRecordDates([reissued, first, take]);
    expect(out.map((s) => s.date)).toEqual(['1989-01-01', '1989-01-01', '2004-11-15']);
    expect(out[0].year).toBe(1989);
  });
});

describe('records with the same name', () => {
  // Weezer's self-titled albums: three records called "Weezer" (1994, 2001, 2008).
  const rel = (group: string, date: string) => ({ id: `w${group}${date}`, groupId: group, title: 'Weezer', date, secondary: [], status: 'Official' });
  const w = (title: string, group: string, date: string, pos: number) => ({
    ...song(title, { date, album: rel(group, date) }),
    mainArtists: ['Weezer'],
    artistCredit: 'Weezer',
    trackPos: pos,
    releases: [rel(group, date)],
  });
  const blue = [w('My Name Is Jonas', 'blue', '1994-05-10', 1), w('Buddy Holly', 'blue', '1994-05-10', 4)];
  const green = [w("Don't Let Go", 'green', '2001-05-15', 1), w('Island in the Sun', 'green', '2001-05-15', 4)];
  const red = [w('Troublemaker', 'red', '2008-06-03', 1), w('Pork and Beans', 'red', '2008-06-03', 3)];
  const all = [...red, ...blue, ...green];
  it('keep their own dates', () => {
    expect(withRecordDates(all).map((s) => s.date)).toEqual(all.map((s) => s.date));
  });
  it('go each at its date, each in its track order', () => {
    expect(sortSongs(all, { by: 'date', desc: false }).map((s) => s.title)).toEqual([
      'My Name Is Jonas', 'Buddy Holly', "Don't Let Go", 'Island in the Sun', 'Troublemaker', 'Pork and Beans',
    ]);
  });
  it("a release with no group (Apple's) is not taken for either record", () => {
    const apple1994 = { id: 'apple-album:1', title: 'Weezer', date: '1994-05-10', secondary: [], status: 'Official' };
    const red2 = red.map((s) => ({ ...s, releases: [...s.releases, apple1994] }));
    expect(withRecordDates([...blue, ...red2]).slice(2).map((s) => s.date)).toEqual(['2008-06-03', '2008-06-03']);
  });
});
