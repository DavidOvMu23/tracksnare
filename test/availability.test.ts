/** When a song counts as available on a platform, and which songs each tab/filter shows. */
import { describe, expect, it } from 'vitest';
import { AppleIndex, type AppleTrack } from '../src/lib/apple';
import { availability, onMyPlatforms } from '../src/lib/filters';
import type { Song } from '../src/lib/types';

const base = (p: Partial<Song> = {}): Song => ({
  id: 'x', title: 'Self Care', baseTitle: 'Self Care', artistCredit: 'Mac Miller', mainArtists: ['Mac Miller'], featuredArtists: [],
  durationMs: 345_000, releases: [], isrcs: [], recordingIds: ['x'], credits: [], roles: ['main'], confidence: 'high', sources: [],
  onStreaming: true, flags: { live: false, soundtrack: false, mixtape: false, unofficial: false, compilationOnly: false }, ...p,
});
const dz = { id: 1, url: 'https://www.deezer.com/track/1' };
const ap = { url: 'https://music.apple.com/es/album/x/1?i=2' };

describe('platform filter', () => {
  it('while searching, a song not yet confirmed on Apple Music is not shown', () => {
    expect(onMyPlatforms(base(), ['apple'], ['deezer'])).toBe(false);
    expect(onMyPlatforms(base({ apple: ap }), ['apple'], ['deezer'])).toBe(true);
  });
  it('Deezer-only songs are hidden for Apple Music users', () => {
    const s = base({ deezer: dz });
    expect(availability(s, 'apple', ['deezer', 'apple'])).toBe('no');
    expect(onMyPlatforms(s, ['apple'], ['deezer', 'apple'])).toBe(false);
    expect(onMyPlatforms(s, ['apple', 'deezer'], ['deezer', 'apple'])).toBe(true);
  });
  it('several platforms: a song on any of them is shown', () => {
    expect(onMyPlatforms(base({ apple: ap }), ['spotify', 'apple'], ['deezer', 'apple'])).toBe(true);
  });
  it('platforms that cannot be checked use Apple Music as reference', () => {
    expect(onMyPlatforms(base({ deezer: dz }), ['spotify'], ['deezer', 'apple'])).toBe(false);
    expect(onMyPlatforms(base({ deezer: dz, apple: ap }), ['spotify'], ['deezer', 'apple'])).toBe(true);
    expect(onMyPlatforms(base({ deezer: dz, trackLinks: { spotify: 'https://open.spotify.com/track/1' } }), ['spotify'], ['deezer', 'apple'])).toBe(true);
  });
  it('without platforms chosen, everything on streaming', () => {
    expect(onMyPlatforms(base({ deezer: dz }), [], ['deezer', 'apple'])).toBe(true);
    expect(onMyPlatforms(base({ onStreaming: false }), [], [])).toBe(false);
  });
});

describe('AppleIndex', () => {
  const t = (trackName: string, collectionName: string, ms = 345_500, collectionArtistName?: string): AppleTrack => ({
    wrapperType: 'track', kind: 'song', trackName, artistName: 'Mac Miller', trackTimeMillis: ms, collectionName, collectionArtistName,
    trackViewUrl: `https://music.apple.com/es/album/${encodeURIComponent(collectionName)}/1?i=${trackName.length}&uo=4`, artworkUrl100: 'https://a/100x100bb.jpg',
  });
  it('prefers the copy on the song own album, never a compilation', () => {
    const idx = new AppleIndex();
    idx.add([t('Self Care', 'Hits 2018', 345_500, 'Various Artists'), t('Self Care', 'Swimming')]);
    const m = idx.match(base({ album: { id: 'r', title: 'Swimming', secondary: [] } }))!;
    expect(m.album).toBe('Swimming');
    expect(m.url).not.toContain('uo=');
    expect(m.cover).toContain('300x300bb');
  });
  it('rejects a different duration or version', () => {
    const idx = new AppleIndex();
    idx.add([t('Self Care', 'Swimming', 300_000), t('Self Care (Live)', 'Live', 345_000)]);
    expect(idx.match(base())).toBeUndefined();
  });
});

import { DEFAULT_FILTERS, songMatches } from '../src/lib/filters';
describe('other credits tab', () => {
  const credit = (role: any) => ({ role, label: role, credited: true, evidence: [], confidence: 'high' as const });
  it('only holds songs where that is all the artist did', () => {
    const own = base({ credits: [credit('main'), credit('engineering')] });
    const mixed = base({ credits: [credit('engineering')] });
    const f = { ...DEFAULT_FILTERS, view: 'more' as const };
    expect(songMatches(own, f)).toBe(false);
    expect(songMatches(mixed, f)).toBe(true);
    expect(songMatches(own, { ...DEFAULT_FILTERS, view: 'main' })).toBe(true);
  });
  it('an instrumental is not a song where the artist sings, only behind it', () => {
    const inst = base({ version: 'Instrumental', credits: [credit('featured'), credit('production')] });
    expect(songMatches(inst, { ...DEFAULT_FILTERS, view: 'featured', versions: true })).toBe(false);
    expect(songMatches(inst, { ...DEFAULT_FILTERS, view: 'production', versions: true })).toBe(true);
  });
});

import { unifyCredits } from '../src/lib/merge';
describe('unifyCredits', () => {
  const c = (role: any, label: string, source: any) => ({ role, label, credited: true, confidence: 'low' as const, evidence: [{ source, detail: label, scope: 'track' as const }] });
  it('one credit per job, with the most precise name and every source', () => {
    const out = unifyCredits([
      c('vocals', 'Voz', 'genius'), c('vocals', 'Voces adicionales', 'musicbrainz'),
      c('production', 'Producción', 'discogs'), c('production', 'Producción adicional', 'musicbrainz'),
      c('writing', 'Autoría', 'genius'), c('writing', 'Autoría', 'musicbrainz'),
      c('instrument', 'Guitarra', 'musicbrainz'), c('instrument', 'Bajo', 'musicbrainz'),
    ]);
    expect(out.map((x) => x.label)).toEqual(['Voces adicionales', 'Producción adicional', 'Autoría', 'Guitarra', 'Bajo']);
    expect(out[0].evidence).toHaveLength(2);
  });
});

import { isrcTitleFits } from '../src/lib/research';
describe('isrcTitleFits (to trust an ISRC hit on Deezer)', () => {
  it('rejects a different song under a wrong ISRC', () => {
    expect(isrcTitleFits('Monterey Bay Waves V', 'Champions')).toBe(false);
    expect(isrcTitleFits('Champions', 'Champions')).toBe(true);
    expect(isrcTitleFits('GASS (feat. Travis Scott)', 'GASS')).toBe(true);
  });
  it('lets one title add words, never letters to a word', () => {
    expect(isrcTitleFits('Song', 'Song Part II')).toBe(true);
    expect(isrcTitleFits('A', 'Amor')).toBe(false);
    expect(isrcTitleFits('Am', 'Amor castúo')).toBe(false);
    expect(isrcTitleFits('P**a', 'Puta')).toBe(true);
  });
});

import { nameId } from '../src/lib/normalize';
describe('nameId', () => {
  it('keeps names in other scripts apart instead of emptying them', () => {
    expect(nameId('トラヴィス・スコット')).not.toBe('');
    expect(nameId('トラヴィス・スコット')).not.toBe(nameId('ザ・ウィークエンド'));
    expect(nameId('Travi$ Scott')).toBe(nameId('travi$ scott'));
  });
});
