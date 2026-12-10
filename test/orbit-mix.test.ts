import { describe, expect, it } from 'vitest';
import { mixCovers, ORBIT_COVERS } from '../src/lib/orbitMix';

const urls = (p: string, n: number) => Array.from({ length: n }, (_, i) => `${p}${i}`);

describe('orbit covers', () => {
  it('fills every place even with few covers, each one shown about as often', () => {
    const out = mixCovers(urls('own', 3), urls('song', 10));
    expect(out).toHaveLength(ORBIT_COVERS);
    // Every song cover repeats to fill it, and none is left out.
    for (const u of urls('song', 10)) expect(out.filter((x) => x === u).length).toBeGreaterThanOrEqual(7);
    // The studio albums keep a quarter of the places.
    expect(out.filter((x) => x.startsWith('own')).length).toBe(24);
  });

  it('fills it with studio albums alone, too', () => {
    expect(mixCovers(urls('own', 4), [])).toHaveLength(ORBIT_COVERS);
  });

  it('repeats the whole list, so copies of a cover are far apart', () => {
    const out = mixCovers([], urls('song', 30));
    expect(out).toHaveLength(ORBIT_COVERS);
    expect(out.slice(30, 60)).toEqual(out.slice(0, 30));
  });

  it('keeps the first covers when there are more than places', () => {
    const out = mixCovers(urls('own', 5), urls('song', 200));
    expect(out).toHaveLength(ORBIT_COVERS);
    expect(new Set(out.filter((x) => x.startsWith('song'))).size).toBe(out.filter((x) => x.startsWith('song')).length);
  });

  it('is empty with no covers at all', () => {
    expect(mixCovers([], [])).toEqual([]);
  });
});
