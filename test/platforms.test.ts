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
  it("takes Apple's typo (one letter) only with the same length, to the second", () => {
    const juguete = { baseTitle: 'Juguete de Amor', version: undefined, mainArtists: ['Extrechinato y Tú'], featuredArtists: [], durationMs: 270_760 };
    expect(matchItunes(juguete, [r('Jugete de Amor', 'Extrechinato y Tu', 270_760)])).toBeTruthy();
    expect(matchItunes(juguete, [r('Jugete de Amor', 'Extrechinato y Tu', 274_000)])).toBeUndefined();
    expect(matchItunes({ ...juguete, durationMs: undefined }, [r('Jugete de Amor', 'Extrechinato y Tu', 270_760)], true)).toBeUndefined();
    expect(matchItunes({ ...song, baseTitle: 'Parte 1' }, [r('Parte 2')])).toBeUndefined();
  });
  it('names the artist in whole words, never inside another name', () => {
    const robe = { baseTitle: 'Amor', version: undefined, mainArtists: ['Robe'], featuredArtists: [], durationMs: 200_000 };
    expect(matchItunes(robe, [r('Amor', 'Roberto Carlos', 201_000)])).toBeUndefined();
    expect(matchItunes({ ...robe, mainArtists: ['Eve'] }, [r('Amor', 'Steve Aoki', 201_000)])).toBeUndefined();
    expect(matchItunes(robe, [r('Amor', 'Robe & Extremoduro', 201_000)])).toBeTruthy();
    expect(matchItunes({ ...robe, mainArtists: ['JID'] }, [r('Amor', 'J.I.D', 201_000)])).toBeTruthy();
    expect(matchItunes({ ...robe, mainArtists: ['AC/DC'] }, [r('Amor', 'AC/DC', 201_000)])).toBeTruthy();
    expect(matchItunes({ ...robe, mainArtists: ['Travis Scott'] }, [r('Amor', 'Travis Scott, Drake', 201_000)])).toBeTruthy();
    expect(matchItunes({ ...robe, mainArtists: ['Simon & Garfunkel'] }, [r('Amor', 'Simon & Garfunkel', 201_000)])).toBeTruthy();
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
