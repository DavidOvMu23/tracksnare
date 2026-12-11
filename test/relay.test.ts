/** MusicBrainz through our relay (server/proxy.ts) and the browser's fallback to it (http.ts). */
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleApi } from '../server/proxy';
import { fetchJson } from '../src/lib/http';

afterEach(() => vi.unstubAllGlobals());

const answer = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

describe('relay (server)', () => {
  it('forwards allowed MusicBrainz paths, without "fresh", and marks the answer', async () => {
    const seen: string[] = [];
    vi.stubGlobal('fetch', async (u: URL) => (seen.push(String(u)), answer({ ok: 1 })));
    const res = await handleApi(new URL('https://x.dev/api/musicbrainz/release?artist=11111111-1111-1111-1111-111111111111&limit=100&fresh=1&fmt=json'), {});
    expect(res.status).toBe(200);
    expect(res.headers.get('x-tracksnare-proxy')).toBe('1');
    expect(res.headers.get('cache-control')).toMatch(/max-age=86400/);
    expect(seen).toEqual(['https://musicbrainz.org/ws/2/release?artist=11111111-1111-1111-1111-111111111111&limit=100&fmt=json']);
  });
  it('does not pass "fresh" on to Genius either', async () => {
    const seen: string[] = [];
    vi.stubGlobal('fetch', async (u: URL) => (seen.push(String(u)), answer({ ok: 1 })));
    const res = await handleApi(new URL('https://x.dev/api/genius/search?q=robe&fresh=1'), { GENIUS_TOKEN: 't' });
    expect(res.status).toBe(200);
    expect(seen).toEqual(['https://api.genius.com/search?q=robe']);
  });
  it('refuses anything else', async () => {
    const upstream = vi.fn(async () => answer({}));
    vi.stubGlobal('fetch', upstream);
    expect((await handleApi(new URL('https://x.dev/api/musicbrainz/collection'), {})).status).toBe(403);
    expect((await handleApi(new URL('https://x.dev/api/musicbrainz/artist%2F..%2Foauth2'), {})).status).toBe(403);
    expect((await handleApi(new URL('https://x.dev/api/musicbrainz/artist/../../oauth2'), {})).ok).toBe(false);
    expect(upstream).not.toHaveBeenCalled();
  });
  it('does not keep MusicBrainz errors in the cache', async () => {
    vi.stubGlobal('fetch', async () => answer({ error: 'slow down' }, 503, { 'retry-after': '2' }));
    const res = await handleApi(new URL('https://x.dev/api/musicbrainz/artist?query=x'), {});
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(res.headers.get('retry-after')).toBe('2');
  });
});

describe('relay (browser)', () => {
  it('uses the relay, keyed by the source URL', async () => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => (asked.push(u), answer({ via: true }, 200, { 'x-tracksnare-proxy': '1' })));
    const d = await fetchJson('https://musicbrainz.org/ws/2/a?fmt=json', { lane: 'coverart', via: '/api/musicbrainz/a?fmt=json' });
    expect(d).toEqual({ via: true });
    expect(asked).toEqual(['/api/musicbrainz/a?fmt=json']);
  });
  it('asks the source itself when the relay is not there or fails', async () => {
    for (const relayAnswer of [
      () => answer('<html>', 200), // a host without the relay serves its page
      () => answer({ error: 'x' }, 502, { 'x-tracksnare-proxy': '1' }), // the relay could not reach it
      () => Promise.reject(new TypeError('network')), // no answer
    ]) {
      const asked: string[] = [];
      const failed = vi.fn();
      vi.stubGlobal('fetch', async (u: string) => (asked.push(u), u.startsWith('/api/') ? relayAnswer() : answer({ direct: true })));
      const url = `https://musicbrainz.org/ws/2/b${asked.length}${Math.random()}?fmt=json`;
      const d = await fetchJson(url, { lane: 'coverart', via: '/api/musicbrainz/b?fmt=json', onViaFailed: failed });
      expect(d).toEqual({ direct: true });
      expect(asked).toEqual(['/api/musicbrainz/b?fmt=json', url]);
      expect(failed).toHaveBeenCalledOnce();
    }
  });
  it('a busy source once is retried through the relay; twice, the source is asked directly', async () => {
    // Its own lane: the pause the busy answer sets is in fake time.
    vi.useFakeTimers();
    try {
      for (const [refusals, expected] of [[1, ['relay', 'relay']], [2, ['relay', 'relay', 'direct']]] as const) {
        const asked: string[] = [];
        let left = refusals;
        vi.stubGlobal('fetch', async (u: string) => {
          asked.push(u.startsWith('/api/') ? 'relay' : 'direct');
          if (u.startsWith('/api/') && left-- > 0) return answer({ error: 'busy' }, 503, { 'x-tracksnare-proxy': '1', 'retry-after': '1' });
          return answer({ ok: true }, 200, u.startsWith('/api/') ? { 'x-tracksnare-proxy': '1' } : {});
        });
        // Busy twice in a row: the second try is also refused.
        if (refusals === 2) left = 2;
        const p = fetchJson(`https://musicbrainz.org/ws/2/d${refusals}?fmt=json`, { lane: 'listenbrainz', via: `/api/musicbrainz/d${refusals}?fmt=json` });
        await vi.advanceTimersByTimeAsync(5000);
        expect(await p).toEqual({ ok: true });
        expect(asked).toEqual(expected);
      }
    } finally {
      vi.useRealTimers();
    }
  });
  it('what the visitor types is retried at once when the source is busy, without pausing the rest', async () => {
    // Its own lane (genius): the waits are in fake time.
    vi.useFakeTimers();
    try {
      let refusals = 3;
      vi.stubGlobal('fetch', async () => (refusals-- > 0 ? answer({ error: 'busy' }, 503) : answer({ ok: true })));
      let done = false;
      const p = fetchJson('https://example.org/suggest?q=robe', { lane: 'genius', urgent: true }).finally(() => (done = true));
      // Three refusals: under a second each (a search request would wait 1.5 + 3 + 6 s).
      await vi.advanceTimersByTimeAsync(4000);
      expect(done).toBe(true);
      expect(await p).toEqual({ ok: true });
      // The lane is not paused for the requests that come next.
      vi.stubGlobal('fetch', async () => answer({ next: true }));
      let next = false;
      const q = fetchJson('https://example.org/other', { lane: 'genius' }).finally(() => (next = true));
      await vi.advanceTimersByTimeAsync(1000);
      expect(next).toBe(true);
      expect(await q).toEqual({ next: true });
    } finally {
      vi.useRealTimers();
    }
  });
  it('a real "not found" from the relay is an answer, not a failure', async () => {
    const failed = vi.fn();
    vi.stubGlobal('fetch', async () => answer({ error: 'Not Found' }, 404, { 'x-tracksnare-proxy': '1' }));
    expect(await fetchJson('https://musicbrainz.org/ws/2/c?fmt=json', { lane: 'coverart', via: '/api/musicbrainz/c?fmt=json', onViaFailed: failed })).toBeNull();
    expect(failed).not.toHaveBeenCalled();
  });
});

import { UPSTREAM_PER_MINUTE, upstreamAllowed } from '../server/proxy';
describe('relay limit', () => {
  it('an address may send Genius and Discogs only so many requests a minute', async () => {
    const t = Date.UTC(2026, 11, 11, 12, 0, 5);
    for (let i = 0; i < UPSTREAM_PER_MINUTE.genius; i++) expect(upstreamAllowed('1.1.1.1', 'genius', t)).toBe(true);
    expect(upstreamAllowed('1.1.1.1', 'genius', t)).toBe(false);
    // Another address, another source, the next minute: their own count.
    expect(upstreamAllowed('2.2.2.2', 'genius', t)).toBe(true);
    expect(upstreamAllowed('1.1.1.1', 'discogs', t)).toBe(true);
    expect(upstreamAllowed('1.1.1.1', 'genius', t + 60_000)).toBe(true);
  });
  it('past it, the answer is "come back in a while" and Genius is not asked', async () => {
    const upstream = vi.fn(async () => answer({ ok: 1 }));
    vi.stubGlobal('fetch', upstream);
    const url = new URL('https://x.dev/api/genius/search?q=robe');
    let last: Response | undefined;
    for (let i = 0; i <= UPSTREAM_PER_MINUTE.genius; i++) last = await handleApi(url, { GENIUS_TOKEN: 't' }, '9.9.9.9');
    expect(last!.status).toBe(429);
    expect(last!.headers.get('retry-after')).toBe('30');
    expect(upstream).toHaveBeenCalledTimes(UPSTREAM_PER_MINUTE.genius);
    // Without an address (development): not limited.
    expect((await handleApi(url, { GENIUS_TOKEN: 't' })).status).toBe(200);
  });
});
