import { describe, expect, it } from 'vitest';
import { DISCOGS_MAX_AGE, withoutStaleDiscogs } from '../src/lib/merge';
import type { Song } from '../src/lib/types';

const ev = (source: 'discogs' | 'musicbrainz') => ({ source, detail: 'Productor', scope: 'track' as const });
const song = (id: string, credits: { role: any; sources: ('discogs' | 'musicbrainz')[] }[]) =>
  ({
    id,
    credits: credits.map((c) => ({ role: c.role, label: c.role, credited: true, evidence: c.sources.map(ev), confidence: 'high' })),
    roles: credits.map((c) => c.role),
    sources: [...new Set(credits.flatMap((c) => c.sources))],
  }) as unknown as Song;

describe('Discogs data older than 6 hours (its API terms)', () => {
  const songs = [
    song('both', [{ role: 'main', sources: ['musicbrainz'] }, { role: 'producer', sources: ['discogs'] }]),
    song('agreed', [{ role: 'producer', sources: ['musicbrainz', 'discogs'] }]),
    song('only-discogs', [{ role: 'writer', sources: ['discogs'] }]),
  ];
  const now = 1_000_000_000_000;

  it('keeps everything while fresh', () => {
    const r = { songs, finishedAt: now - DISCOGS_MAX_AGE + 1000 };
    expect(withoutStaleDiscogs(r, now)).toBe(r);
  });

  it('drops Discogs evidence, credits and songs left without a source', () => {
    const r = withoutStaleDiscogs({ songs, finishedAt: now - DISCOGS_MAX_AGE - 1000 }, now);
    expect(r.songs.map((s) => s.id)).toEqual(['both', 'agreed']);
    expect(r.songs[0].roles).toEqual(['main']);
    expect(r.songs[1].credits[0].evidence.map((e) => e.source)).toEqual(['musicbrainz']);
    expect(r.songs.every((s) => !s.sources.includes('discogs'))).toBe(true);
  });
});
