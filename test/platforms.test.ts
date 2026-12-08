/** Strict matching of a song against Apple Music / Deezer search results. */
import { describe, expect, it } from 'vitest';
import { matchItunes, type ItunesTrack } from '../src/lib/platforms';

const song = { baseTitle: 'One More Time', version: undefined, mainArtists: ['Daft Punk'], featuredArtists: [], durationMs: 320_000 };
const r = (trackName: string, artistName = 'Daft Punk', trackTimeMillis = 320_357): ItunesTrack => ({ trackName, artistName, trackTimeMillis, trackViewUrl: `https://music.apple.com/x?i=${trackName.length}`, kind: 'song' });

describe('matchItunes', () => {
  it('accepts the same song', () => {
    expect(matchItunes(song, [r('One More Time')])).toBeTruthy();
  });
  it('rejects other versions, artists and durations', () => {
    expect(matchItunes(song, [r("One More Time (Romanthony's Unplugged)", 'Daft Punk', 220_587)])).toBeUndefined();
    expect(matchItunes(song, [r('One More Time', 'Karaoke Stars')])).toBeUndefined();
    expect(matchItunes(song, [r('One More Time', 'Daft Punk', 200_000)])).toBeUndefined();
    expect(matchItunes(song, [r('One More Time (Live)')])).toBeUndefined();
  });
  it('needs a known duration to be sure', () => {
    expect(matchItunes({ ...song, durationMs: undefined }, [r('One More Time')])).toBeUndefined();
  });
});

import { albumKey } from '../src/lib/platforms';
describe('albumKey', () => {
  it('ignores single/EP/deluxe suffixes', () => {
    expect(albumKey('Circles (Deluxe)')).toBe(albumKey('Circles'));
    expect(albumKey('Kool Aid & Frozen Pizza - Single')).toBe(albumKey('Kool Aid & Frozen Pizza'));
  });
});
