/** A record's songs keep one track order even when Apple has several editions of it. */
import { describe, expect, it, vi } from 'vitest';

const big = ['JB2 RADIO', 'CHAMPAIN & VACAY', '2000 EXCURSION', 'KICK OUT', 'DUMBO', 'MM3', 'VELOUR', 'CONTEST', 'ILMB', 'WHERE WAS YOU', 'NO COMMENTS', 'BEEP BEEP', 'PBT', 'SHYNE', 'OUTSIDE', 'CANT STOP', 'FLORIDA FLOW', 'DA WIZARD'];
const small = ['CHAMPAIN & VACAY', '2000 EXCURSION', 'KICK OUT', 'DUMBO', 'WHERE WAS YOU', 'BEEP BEEP', 'OUTSIDE'];
const track = (collectionId: number, trackCount: number, title: string, n: number) => ({
  wrapperType: 'track',
  kind: 'song',
  trackId: collectionId * 100 + n,
  trackName: title,
  trackNumber: n,
  discNumber: 1,
  trackCount,
  collectionId,
  collectionName: 'JACKBOYS 2',
  trackTimeMillis: 180_000,
});
const BIG = big.map((t, i) => track(1887965185, 18, t, i + 1));
const SMALL = small.map((t, i) => track(1826343906, 7, t, i + 1));

vi.mock('../src/lib/platforms', async (orig) => ({
  ...(await orig<typeof import('../src/lib/platforms')>()),
  itunes: async (path: string) => {
    if (path.includes('entity=song')) return path.includes('1887965185') ? [{ wrapperType: 'collection' }, ...BIG] : [];
    const ids = new Set(path.match(/id=([\d,]+)/)![1].split(','));
    return [...BIG, ...SMALL].filter((t) => ids.has(String(t.trackId)));
  },
}));

describe('one track order per record', () => {
  it('songs linked to different editions of "JACKBOYS 2" follow the most complete one', async () => {
    const { appleNow } = await import('../src/lib/apple');
    // OUTSIDE and WHERE WAS YOU linked to the 7-track edition, the rest to the 18-track one.
    const pick = [...SMALL.filter((t) => ['OUTSIDE', 'WHERE WAS YOU'].includes(t.trackName)), ...BIG.filter((t) => ['JB2 RADIO', 'DUMBO', 'SHYNE', 'FLORIDA FLOW'].includes(t.trackName))];
    const songs = pick.map((t) => ({ id: t.trackName, title: t.trackName, releases: [], apple: { url: `https://music.apple.com/es/album/x/${t.collectionId}?i=${t.trackId}`, title: t.trackName, album: 'JACKBOYS 2' } })) as any[];
    const { pos } = await appleNow(songs);
    const order = [...songs].sort((a, b) => pos.get(a.id)! - pos.get(b.id)!).map((s) => s.title);
    expect(order).toEqual(['JB2 RADIO', 'DUMBO', 'WHERE WAS YOU', 'SHYNE', 'OUTSIDE', 'FLORIDA FLOW']);
  });
});
