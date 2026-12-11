/** Saved answers that can no longer be used are deleted (http.ts). */
import 'fake-indexeddb/auto';
import { createStore, get, set } from 'idb-keyval';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sweepHttpCache } from '../src/lib/http';

const store = createStore('uad-http', 'responses');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

describe('the saved answers', () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
  });
  it("Discogs' go after 6 hours, any after a month", async () => {
    const now = Date.now();
    await set('/api/discogs/releases/1', { t: now - 7 * HOUR, v: {} }, store);
    await set('/api/discogs/releases/2', { t: now - 1 * HOUR, v: {} }, store);
    await set('https://musicbrainz.org/ws/2/artist/x', { t: now - 40 * DAY, v: {} }, store);
    await set('https://musicbrainz.org/ws/2/artist/y', { t: now - 3 * DAY, v: {} }, store);
    await set('https://itunes.apple.com/lookup?id=1', { t: now - 29 * DAY, v: {} }, store);
    await sweepHttpCache(now);
    expect(await get('/api/discogs/releases/1', store)).toBeUndefined();
    expect(await get('/api/discogs/releases/2', store)).toBeDefined();
    expect(await get('https://musicbrainz.org/ws/2/artist/x', store)).toBeUndefined();
    expect(await get('https://musicbrainz.org/ws/2/artist/y', store)).toBeDefined();
    expect(await get('https://itunes.apple.com/lookup?id=1', store)).toBeDefined();
  });
  it('the whole store is read once a day at most', async () => {
    const now = Date.now();
    await sweepHttpCache(now);
    await set('https://musicbrainz.org/ws/2/artist/z', { t: now - 40 * DAY, v: {} }, store);
    await sweepHttpCache(now + HOUR);
    expect(await get('https://musicbrainz.org/ws/2/artist/z', store)).toBeDefined();
    await sweepHttpCache(now + 2 * DAY);
    expect(await get('https://musicbrainz.org/ws/2/artist/z', store)).toBeUndefined();
  });
});
