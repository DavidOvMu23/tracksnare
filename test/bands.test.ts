import { describe, expect, it } from 'vitest';
import { artistOnly, bandSongs, combine } from '../src/lib/bands';
import type { ResearchResult, Role, Song } from '../src/lib/types';

const song = (id: string, roles: Role[], extra: Partial<Song> = {}): Song =>
  ({ id, title: id, baseTitle: id, artistCredit: '', mainArtists: [], featuredArtists: [], releases: [], isrcs: [], recordingIds: [id], credits: roles.map((role) => ({ role, label: role, credited: true, evidence: [], confidence: 'high' })), roles, confidence: 'high', sources: ['musicbrainz'], onStreaming: true, flags: { live: false, soundtrack: false, mixtape: false, unofficial: false, compilationOnly: false }, ...extra }) as Song;

const search = (mbid: string, name: string, songs: Song[], more: Partial<ResearchResult> = {}): ResearchResult =>
  ({ artist: { mbid, name, aliases: [], identities: [{ id: mbid, name, kind: 'main', note: '' }], links: {} }, songs, notes: [], sources: ['musicbrainz'], checked: [], depth: 'deep', bands: [], version: 32, finishedAt: 1000, ...more }) as ResearchResult;

const ROBE = 'robe';
const EXTRE = 'extremoduro';
const EXTRECH = 'extrechinato';
const robe = search(ROBE, 'Robe', [song('mine', ['main']), song('group-proof', ['featured', 'group'], { isrcs: ['ISRC2'] })], {
  artist: { mbid: ROBE, name: 'Robe', aliases: [], links: {}, identities: [{ id: ROBE, name: 'Robe', kind: 'main', note: '' }, { id: EXTRE, name: 'Extremoduro', kind: 'group', note: '' }, { id: EXTRECH, name: 'Extrechinato y Tú', kind: 'group', note: '' }] },
  notes: ['Se han dejado fuera 7 canciones de Extremoduro, Extrechinato y Tú en las que no consta que Robe participe (ser miembro del grupo no significa cantar en todas sus canciones).'],
});
const extremoduro = search(EXTRE, 'Extremoduro', [
  song('b1', ['main'], { apple: { url: 'https://music.apple.com/x?i=1' } }),
  // The same recording as his own song: stays his, once.
  song('other-id', ['main'], { isrcs: ['ISRC2'] }),
  // Only produced by the band: not one of its songs.
  song('b-prod', ['production']),
  song('b-feat', ['featured']),
]);

describe('artist + bands', () => {
  it('takes the songs the band sings, as band songs', () => {
    const s = bandSongs(extremoduro);
    expect(s.map((x) => x.id)).toEqual(['b1', 'other-id', 'b-feat']);
    expect(s.every((x) => x.roles.length === 1 && x.roles[0] === 'band' && x.confidence === 'low')).toBe(true);
    expect(s[0].credits[0].evidence[0].as).toBe('Extremoduro');
    expect(s[0].apple?.url).toBe('https://music.apple.com/x?i=1');
  });

  it('a band song the artist only wrote becomes a band song too, with the band copy on Apple Music', () => {
    // Robe's search: he wrote "Romperás" (no vocals credit) and Apple Music was not found for it.
    const wrote = search(ROBE, 'Robe', [song('romperas', ['writing'], { isrcs: ['ES1'] }), song('golfa', ['vocals', 'group'], { isrcs: ['ES2'] })]);
    const band = search(EXTRE, 'Extremoduro', [
      song('ext-romperas', ['main'], { isrcs: ['ES1'], apple: { url: 'https://music.apple.com/x?i=7' } }),
      song('ext-golfa', ['main'], { isrcs: ['ES2'], apple: { url: 'https://music.apple.com/x?i=8' } }),
    ]);
    const both = combine(wrote, [band]);
    expect(both.songs.map((x) => x.id)).toEqual(['romperas', 'golfa']);
    expect(both.songs[0].roles).toEqual(['writing', 'band']);
    expect(both.songs[0].apple?.url).toBe('https://music.apple.com/x?i=7');
    // He sings on it: it stays his as it was, only the Apple Music track is taken.
    expect(both.songs[1].roles).toEqual(['vocals', 'group']);
    expect(both.songs[1].apple?.url).toBe('https://music.apple.com/x?i=8');
    // And alone again: the band song added to his is gone.
    expect(artistOnly(both).songs[0].roles).toEqual(['writing']);
  });

  it('joins them without repeating a song, and names only the bands left out', () => {
    const both = combine(robe, [extremoduro]);
    expect(both.songs.map((x) => x.id)).toEqual(['mine', 'group-proof', 'b1', 'b-feat']);
    expect(both.bands).toEqual([EXTRE]);
    expect(both.finishedAt).toBe(1000);
    expect(both.notes).toEqual(['No se incluyen las canciones de Extrechinato y Tú en las que no consta que Robe participe (ser miembro del grupo no significa cantar en todas sus canciones).']);
    // Every band in: no note.
    expect(combine(robe, [extremoduro, search(EXTRECH, 'Extrechinato y Tú', [])]).notes).toEqual([]);
  });

  it('gives back the artist alone, from a search with bands', () => {
    const both = combine(robe, [extremoduro]);
    const alone = artistOnly(both);
    expect(alone.songs.map((x) => x.id)).toEqual(['mine', 'group-proof']);
    expect(alone.bands).toEqual([]);
    expect(alone.notes).toEqual(['No se incluyen las canciones de Extremoduro, Extrechinato y Tú en las que no consta que Robe participe (ser miembro del grupo no significa cantar en todas sus canciones).']);
    // Joining again starts from the artist alone: no song twice, nothing left of the old band.
    expect(combine(both, []).songs.map((x) => x.id)).toEqual(['mine', 'group-proof']);
    expect(combine(both, [extremoduro]).notes).toEqual(combine(robe, [extremoduro]).notes);
    expect(combine(both, [extremoduro]).songs.map((x) => x.id)).toEqual(['mine', 'group-proof', 'b1', 'b-feat']);
  });

  it('leaves a search without bands as it is', () => {
    expect(artistOnly(robe)).toBe(robe);
    expect(combine(robe, [])).toBe(robe);
  });
});

describe("a band's former name", async () => {
  const { formerName } = await import('../src/lib/sources');
  const alias = (name: string, begin: string | null, ended: boolean, type = 'Artist name') => ({ name, begin, ended, end: ended ? '1976' : null, type });

  it('is its old artist name, not a spelling of the current one', () => {
    // The Jacksons on MusicBrainz (December 2026), trimmed.
    const jacksons = {
      name: 'The Jacksons',
      aliases: [alias('ジャクソン5', '1966', true), alias('Cekson 5', null, false), alias('Jackson 5', '1966', true), alias('Jackson 5 (The)', null, false, 'Search hint'), alias('Jackson Five', '1966', true), alias('Jacksons', '1976', false), alias('The Jackson 5', '1966', true)],
    };
    expect(formerName(jacksons)).toBe('Jackson 5');
  });

  it('is nothing for a band that never changed name', () => {
    expect(formerName({ name: 'Extremoduro', aliases: [alias('Extremo Duro', null, false, 'Search hint')] })).toBeUndefined();
    expect(formerName({ name: 'The Beatles', aliases: [alias('Beatles', '1960', true)] })).toBeUndefined();
    expect(formerName({ name: 'X' })).toBeUndefined();
  });
});
