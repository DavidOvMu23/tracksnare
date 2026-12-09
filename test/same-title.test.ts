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

  it('copies of the same song still join', () => {
    const songs = buildSongs({
      observations: [obs('mb:a', 152_000, 'Luh Leakyz Vol. 1', '2026-10-23'), obs('apple:b', 154_000, 'Luh Leakyz Vol. 1', '2026-10-23'), obs('genius:2', undefined, 'Luh Leakyz Vol. 1', '2026-10-23') as any],
      artistNameKeys: new Set([key('Yeat')]),
    } as any);
    expect(songs).toHaveLength(1);
  });
});
