/** The original is found on Apple Music itself when Deezer cannot lead to it. */
import { describe, expect, it, vi } from 'vitest';

const ALBUM = 'Birds In The Trap Sing McKnight';
vi.mock('../src/lib/sources', async (orig) => ({ ...(await orig<typeof import('../src/lib/sources')>()), dz: async () => null }));
vi.mock('../src/lib/platforms', async (orig) => ({
  ...(await orig<typeof import('../src/lib/platforms')>()),
  itunes: async (path: string) => {
    if (path === 'lookup?id=111') return [{ wrapperType: 'track', trackId: 111, artistId: 549236696 }];
    if (path.startsWith('lookup?id=549236696&entity=album'))
      return [
        { wrapperType: 'artist' },
        { wrapperType: 'collection', collectionId: 1151481435, collectionName: ALBUM, collectionExplicitness: 'cleaned' },
        { wrapperType: 'collection', collectionId: 1150135681, collectionName: ALBUM, collectionExplicitness: 'explicit' },
      ];
    if (path.startsWith('lookup?id=1150135681&entity=song'))
      return [
        { wrapperType: 'collection' },
        { wrapperType: 'track', trackId: 222, trackName: 'outside', artistName: 'Travis Scott', collectionName: ALBUM, trackExplicitness: 'explicit', trackViewUrl: 'https://music.apple.com/us/album/outside/1150135681?i=222' },
      ];
    return [];
  },
}));

describe('originals on Apple Music', () => {
  it('a clean copy is replaced by the original from the artist\'s album list', async () => {
    const { appleOriginals } = await import('../src/lib/clean');
    const song = { id: 's1', title: 'outside', baseTitle: 'outside', mainArtists: [], apple: { url: 'https://music.apple.com/us/album/outside/1151481435?i=111' } } as any;
    const tags = new Map([['s1', { title: 'outside', artist: 'Travis Scott', album: ALBUM, explicitness: 'cleaned' }]]);
    const out = await appleOriginals([song], tags as any, new Map());
    expect(out.get('s1')?.explicitness).toBe('explicit');
    expect(out.get('s1')?.url).toContain('i=222');
  });
});
