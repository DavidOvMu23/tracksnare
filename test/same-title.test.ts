/** Two different songs with the same title must not be joined through a copy without a length. */
import { describe, expect, it } from 'vitest';
import { buildSongs } from '../src/lib/merge';
import { key } from '../src/lib/normalize';

const credit = { role: 'main' as const, label: 'Artista principal', credited: true, evidence: { source: 'musicbrainz' as const, detail: 'Artista principal', scope: 'track' as const } };
const yeat = [{ name: 'Yeat', joinphrase: '', artist: { id: 'yeat', name: 'Yeat' } }];
const release = (id: string, title: string, date: string) => ({ id, title, date, type: 'Album', secondary: [], status: 'Official', artist: 'Yeat' });
const obs = (recordingId: string, lengthMs: number | undefined, album: string, date: string) => ({
  recordingId,
  title: 'Last Day',
  lengthMs,
  isrcs: [],
  artistCredit: yeat,
  release: release(`${recordingId}-rel`, album, date),
  credit,
});

describe('same title, different songs', () => {
  it('a copy without a length joins the song on its own album, not both', () => {
    const songs = buildSongs({
      observations: [
        obs('mb:alive', 244_000, 'Alivë', '2021-04-02'),
        obs('apple:luh', 152_000, 'Luh Leakyz Vol. 1', '2026-10-23'),
        obs('genius:1', undefined, 'Alivë', '2021-04-02') as any,
      ],
      artistNameKeys: new Set([key('Yeat')]),
    } as any);
    expect(songs).toHaveLength(2);
    const alive = songs.find((s) => s.recordingIds.includes('mb:alive'));
    expect(alive?.recordingIds.sort()).toEqual(['genius:1', 'mb:alive']);
  });

  it('lengths 6.8 s apart are two songs, even with a lengthless copy (Travis Scott\'s "outside", 2016, and "OUTSIDE", 2025)', () => {
    const ac = (...n: string[]) => n.map((x, i) => ({ name: x, joinphrase: i < n.length - 1 ? ' & ' : '', artist: { id: key(x), name: x } }));
    const o = (id: string, title: string, lengthMs: number | undefined, album: string, artists: string[]) => ({ ...obs(id, lengthMs, album, '2016-09-02'), title, artistCredit: ac(...artists) });
    const songs = buildSongs({
      observations: [
        o('mb:bitt', 'outside', 176_488, 'Birds in the Trap Sing McKnight', ['Travis Scott', '21 Savage']),
        o('mb:jb2', 'OUTSIDE', 183_321, 'JACKBOYS 2', ['Travis Scott', 'YoungBoy Never Broke Again']),
        o('genius:3', 'outside', undefined, 'Birds in the Trap Sing McKnight', ['Travis Scott']) as any,
      ],
      artistNameKeys: new Set([key('Travis Scott')]),
    } as any);
    expect(songs).toHaveLength(2);
  });

  it('two versions on the same record are still one song (Don Toliver\'s "BANDIT", 2:28 and 3:48 on "HARDSTONE PSYCHO")', () => {
    const o = (id: string, lengthMs: number | undefined) => ({ ...obs(id, lengthMs, 'HARDSTONE PSYCHO', '2024-06-14'), title: 'BANDIT' });
    const songs = buildSongs({ observations: [o('mb:main', 148_000), o('mb:bonus', 228_000), o('genius:4', undefined) as any], artistNameKeys: new Set([key('Yeat')]) } as any);
    expect(songs).toHaveLength(1);
  });

  it('copies of the same song still join', () => {
    const songs = buildSongs({
      observations: [obs('mb:a', 152_000, 'Luh Leakyz Vol. 1', '2026-10-23'), obs('apple:b', 154_000, 'Luh Leakyz Vol. 1', '2026-10-23'), obs('genius:2', undefined, 'Luh Leakyz Vol. 1', '2026-10-23') as any],
      artistNameKeys: new Set([key('Yeat')]),
    } as any);
    expect(songs).toHaveLength(1);
  });
});
