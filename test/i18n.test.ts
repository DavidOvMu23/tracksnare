/** The Spanish and English dictionaries stay in sync, and engine messages get translated. */
import { describe, expect, it } from 'vitest';
import { dict, listJoin, tx } from '../src/lib/i18n';

describe('i18n', () => {
  it('has the same interface keys in both languages', () => {
    expect(Object.keys(dict('en')).sort()).toEqual(Object.keys(dict('es')).sort());
  });
  it('translates engine texts to English and leaves Spanish alone', () => {
    expect(tx('Producción ejecutiva', 'en')).toBe('Executive production');
    expect(tx('Producción ejecutiva', 'es')).toBe('Producción ejecutiva');
    expect(tx('Revisando discos de Larry Fisherman: 9 de 9…', 'en')).toBe('Checking releases by Larry Fisherman: 9 of 9…');
    expect(tx('Producción del álbum', 'en')).toBe('Production on the album');
    expect(tx('Producción (ficha de MusicBrainz)', 'en')).toBe('Production (MusicBrainz entry)');
    expect(tx('Autoría de la obra «Stoned»', 'en')).toBe('Songwriting of the work “Stoned”');
    expect(tx('Producer (en Discogs)', 'en')).toBe('Producer (on Discogs)');
    expect(tx('En directo · Remix', 'en')).toBe('Live · Remix');
    expect(tx('Genius: se revisaron las 300 canciones más populares de 412.', 'en')).toBe('Genius: checked the 300 most popular of 412 songs.');
  });
  it('joins lists in each language', () => {
    expect(listJoin(['MusicBrainz', 'Deezer', 'Genius'], 'es')).toBe('MusicBrainz, Deezer y Genius');
    expect(listJoin(['MusicBrainz', 'Deezer', 'Genius'], 'en')).toBe('MusicBrainz, Deezer and Genius');
  });
});
