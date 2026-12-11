/** Parsing of Genius and Discogs answers into observations. */
import { describe, expect, it } from 'vitest';
import { buildSongs } from '../src/lib/merge';
import { cleanDiscogsName, discogsIdFrom, discogsObservations, discogsRole, geniusObservations, tracksInclude } from '../src/lib/extra-sources';
import { key } from '../src/lib/normalize';

describe('Discogs', () => {
  it('maps credit roles and ignores unknown ones', () => {
    expect(discogsRole('Producer')?.role).toBe('production');
    expect(discogsRole('Co-producer')?.label).toBe('Coproducción');
    expect(discogsRole('Written-By')?.role).toBe('writing');
    expect(discogsRole('Featuring')?.role).toBe('featured');
    expect(discogsRole('Mixed By')?.role).toBe('engineering');
    expect(discogsRole('Photography By')).toBeNull();
    expect(discogsRole('Design')).toBeNull();
  });
  it('reads track ranges', () => {
    const pos = ['A1', 'A2', 'A3', 'B1', 'B2'];
    expect(tracksInclude('A1 to A3, B2', 'A2', pos)).toBe(true);
    expect(tracksInclude('A1 to A3, B2', 'B1', pos)).toBe(false);
    expect(tracksInclude('', 'B1', pos)).toBe(true);
  });
  it('cleans names and finds the linked artist id', () => {
    expect(cleanDiscogsName('Mac Miller (2)')).toBe('Mac Miller');
    expect(discogsIdFrom([{ type: 'discogs', url: { resource: 'https://www.discogs.com/artist/1011823-Mac-Miller' } }])).toBe(1011823);
  });
  it('turns a release into credits only for the tracks the artist worked on', () => {
    const rel = {
      id: 99,
      title: 'Other Album',
      year: 2015,
      released: '2015-06-00',
      artists: [{ id: 1, name: 'Other Rapper', join: '' }],
      extraartists: [{ id: 7, name: 'Mac Miller', anv: 'Larry Fisherman', role: 'Producer', tracks: '2' }],
      tracklist: [
        { position: '1', type_: 'track', title: 'Intro', duration: '1:30' },
        { position: '2', type_: 'track', title: 'Hit', duration: '3:20', extraartists: [{ id: 7, name: 'Mac Miller', role: 'Featuring' }] },
        { position: '3', type_: 'track', title: 'Outro', duration: '2:00' },
      ],
    };
    const obs = discogsObservations(rel, new Set([7]));
    expect(obs.map((o) => `${o.title}:${o.credit!.role}`).sort()).toEqual(['Hit:featured', 'Hit:production']);
    expect(obs[0].lengthMs).toBe(200_000);
    expect(obs.find((o) => o.credit!.role === 'production')!.credit!.evidence.as).toBe('Larry Fisherman');
    expect(obs[0].release!.date).toBe('2015-06');
  });
});

describe('Genius', () => {
  const song = {
    id: 5,
    title: 'Hit',
    url: 'https://genius.com/x',
    release_date: '2015-06-10',
    primary_artist: { id: 1, name: 'Other Rapper' },
    featured_artists: [{ id: 7, name: 'Mac Miller' }],
    producer_artists: [{ id: 7, name: 'Mac Miller' }, { id: 9, name: 'Someone' }],
    writer_artists: [{ id: 1, name: 'Other Rapper' }],
    custom_performances: [{ label: 'Mixing Engineer', artists: [{ id: 7, name: 'Mac Miller' }] }, { label: 'Label', artists: [{ id: 7 }] }],
    album: { id: 3, name: 'Other Album' },
  };
  it('extracts only the roles of our artist', () => {
    const obs = geniusObservations(song, new Set([7]));
    expect(obs.map((o) => o.credit!.role).sort()).toEqual(['engineering', 'featured', 'production']);
    expect(geniusObservations(song, new Set([12345]))).toEqual([]);
  });
  it('merges with the same song found elsewhere and raises confidence', () => {
    const dg = discogsObservations(
      { id: 99, title: 'Other Album', artists: [{ id: 1, name: 'Other Rapper' }], tracklist: [{ position: '1', title: 'Hit', duration: '3:20', extraartists: [{ id: 7, name: 'Mac Miller', role: 'Producer' }] }] },
      new Set([7]),
    );
    const gn = geniusObservations(song, new Set([7]));
    const songs = buildSongs({ observations: [...dg, ...gn], artistNameKeys: new Set([key('Mac Miller')]) });
    expect(songs).toHaveLength(1);
    const prod = songs[0].credits.find((c) => c.role === 'production')!;
    expect(prod.evidence.map((e) => e.source).sort()).toEqual(['discogs', 'genius']);
    expect(prod.confidence).toBe('high');
  });
});

import { geniusObservations as gObs } from '../src/lib/extra-sources';
describe('Genius covers', () => {
  it('a cover by someone else does not count as writing or production', () => {
    const base = { id: 1, title: 'Open Arms', url: 'u', primary_artist: { id: 9, name: 'Vitamin String Quartet' }, writer_artists: [{ id: 5, name: 'Travis Scott' }], producer_artists: [{ id: 5, name: 'Travis Scott' }] };
    expect(gObs({ ...base, song_relationships: [{ relationship_type: 'cover_of', songs: [{ id: 2 }] }] }, new Set([5]))).toEqual([]);
    expect(gObs(base, new Set([5])).map((o) => o.credit?.role).sort()).toEqual(['production', 'writing']);
  });
});

describe('Genius samples', () => {
  it('their voice from a sample of their own song is not a credit; a real feature still is', () => {
    const song = {
      id: 3, title: "WHERE I'M FROM (Butterfly Effect)", url: 'u', primary_artist: { id: 9, name: 'Szlick' },
      custom_performances: [{ label: 'Additional Vocals', artists: [{ id: 5, name: 'Travis Scott' }] }],
      song_relationships: [{ relationship_type: 'samples', songs: [{ id: 4, primary_artist: { id: 5, name: 'Travis Scott' } }] }],
    };
    expect(gObs(song, new Set([5]))).toEqual([]);
    expect(gObs({ ...song, featured_artists: [{ id: 5, name: 'Travis Scott' }] }, new Set([5])).map((o) => o.credit?.role)).toEqual(['featured']);
  });
});

import { geniusSlugFrom, sameArtistBySongs } from '../src/lib/extra-sources';
describe('which Genius artist is theirs', () => {
  it('the page MusicBrainz links', () => {
    expect(geniusSlugFrom([{ type: 'lyrics', url: { resource: 'https://genius.com/artists/Travis-scott' } }])).toBe('travis-scott');
    expect(geniusSlugFrom([{ type: 'discogs', url: { resource: 'https://www.discogs.com/artist/1' } }])).toBeUndefined();
  });
  it('otherwise, one whose songs are theirs', () => {
    const known = new Set(['songa', 'guestsong', 'other']);
    expect(sameArtistBySongs(['Song A', 'Guest Song (feat. X)', 'New'], known)).toBe(true);
    expect(sameArtistBySongs(['Song A', 'Foreign Hit'], known)).toBe(false);
    expect(sameArtistBySongs(['Song A'], new Set(['songa']))).toBe(true);
    expect(sameArtistBySongs(['Anything'], new Set())).toBe(true);
  });
});
