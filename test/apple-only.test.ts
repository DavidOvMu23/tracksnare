/** Apple Music discovery, saved-search date fixes and the playlist file's Apple columns. */
import { describe, expect, it } from 'vitest';
import { appleOnlySongs, type AppleTrack } from '../src/lib/apple';
import { key } from '../src/lib/normalize';

const tr = (id: number, name: string, artist: string, o: Partial<AppleTrack> = {}): AppleTrack => ({
  wrapperType: 'track', kind: 'song', isStreamable: true, trackName: name, artistName: artist, trackTimeMillis: 200000,
  trackViewUrl: `https://music.apple.com/us/album/x/${o.collectionId ?? 1}?i=${id}`, collectionId: 1, artistId: 10, ...o,
});
const me = (n: string) => key(n) === key('Travis Scott');

describe('appleOnlySongs', () => {
  const known = [tr(1, 'SICKO MODE', 'Travis Scott'), tr(2, 'STARGAZING', 'Travis Scott')];
  const confirmed = new Set(known.map((t) => t.trackViewUrl.replace(/&uo=\d+/, '')));
  it('adds his own unknown songs and featurings Apple credits, never a homonym', () => {
    const out = appleOnlySongs([
      ...known,
      tr(3, 'NEW SONG', 'Travis Scott', { collectionId: 5 }), // new single, his artist id
      tr(4, 'Guest (feat. Travis Scott)', 'Someone', { collectionId: 1, artistId: 99 }), // on a confirmed album
      tr(5, 'Other', 'Travis Scott', { collectionId: 7, artistId: 555 }), // homonym
      tr(6, 'Skit', 'Someone Else', { collectionId: 1, artistId: 99 }), // not him
    ], confirmed, me);
    expect(out.map((x) => [x.track.trackName, x.role])).toEqual([['NEW SONG', 'main'], ['Guest (feat. Travis Scott)', 'featured']]);
  });
  it('one per song, the original before the clean copy', () => {
    const out = appleOnlySongs([
      ...known,
      tr(7, 'NEW', 'Travis Scott', { collectionId: 8, trackExplicitness: 'cleaned' }),
      tr(8, 'NEW', 'Travis Scott', { collectionId: 9, trackExplicitness: 'explicit', trackTimeMillis: 201000 }),
    ], confirmed, me);
    expect(out).toHaveLength(1);
    expect(out[0].track.trackExplicitness).toBe('explicit');
    expect(out[0].clean?.trackExplicitness).toBe('cleaned');
  });
});

import { redateSaved } from '../src/lib/merge';
import type { Song } from '../src/lib/types';

describe('redateSaved', () => {
  it('a Genius leak date does not date the song', () => {
    const s = {
      id: 'joni', title: 'Joni', date: '2021-08-22', year: 2021,
      releases: [
        { id: 'genius-album:1', title: 'SOS', date: '2021-08-22', secondary: [], status: 'Official' },
        { id: 'mb-1', title: 'SOS Deluxe: LANA', date: '2024-12-20', secondary: [], status: 'Official' },
      ],
    } as unknown as Song;
    expect(redateSaved([s])[0]).toMatchObject({ date: '2024-12-20', year: 2024 });
  });
});

import { playlistCsv } from '../src/lib/exporters';
describe('playlistCsv', () => {
  it('carries the Apple Music track id and link', () => {
    const out = playlistCsv([{ title: 'Headlines', artist: 'Drake', album: 'Take Care', isrc: '', durationMs: 236000, appleUrl: 'https://music.apple.com/es/album/headlines/1440642493?i=1440642731&uo=4' }]);
    expect(out.split('\n')[1].trim()).toBe('Headlines,Drake,Take Care,,applemusic,1440642731,236s,,,https://music.apple.com/es/album/headlines/1440642493?i=1440642731');
  });
});

describe('generic titles', () => {
  it('a saved "Intro" takes the date of the record Apple has it on', () => {
    const s = {
      id: 'i', title: 'Intro', date: '2007-09-01', year: 2007, apple: { url: 'x', album: 'Honestly, Nevermind' },
      releases: [
        { id: 'a', title: 'Comeback Season', date: '2007-09-01', secondary: [], status: 'Official' },
        { id: 'b', title: 'Honestly, Nevermind', date: '2022-06-17', secondary: [], status: 'Official' },
      ],
    } as unknown as Song;
    expect(redateSaved([s])[0]).toMatchObject({ date: '2022-06-17', year: 2022 });
  });
});

import { toCsv } from '../src/lib/exporters';
describe('toCsv', () => {
  const s = (title: string) => ({
    id: 'x', title, baseTitle: title, artistCredit: 'A', mainArtists: ['A'], featuredArtists: [], releases: [], isrcs: [], recordingIds: [], roles: ['main'], confidence: 'high', sources: [], onStreaming: false,
    credits: [{ role: 'main', label: 'Artista principal', credited: true, confidence: 'high', evidence: [] }],
    flags: { live: false, soundtrack: false, mixtape: false, unofficial: false, compilationOnly: false },
  }) as unknown as Song;
  it('never writes a formula a spreadsheet would run', () => {
    const rows = toCsv([s('=HYPERLINK("http://x","y")'), s('+1'), s('-ism'), s('@SUM(A1)'), s('Normal')], 'en').split('\r\n');
    expect(rows[1].startsWith(`"'=HYPERLINK`)).toBe(true);
    expect(rows[2].startsWith("'+1,")).toBe(true);
    expect(rows[3].startsWith("'-ism,")).toBe(true);
    expect(rows[4].startsWith("'@SUM")).toBe(true);
    expect(rows[5].startsWith('Normal,')).toBe(true);
  });
  it('the playlist file keeps titles as they are (the import service reads them)', () => {
    expect(playlistCsv([{ title: '-ism', artist: 'A', album: '', isrc: '' }]).split('\r\n')[1].startsWith('-ism,')).toBe(true);
  });
});
