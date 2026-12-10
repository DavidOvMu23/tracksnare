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
