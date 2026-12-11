/** A finished search the server could not take now is uploaded again in the same visit (sharedClient.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shareResult, shareRetry } from '../src/lib/sharedClient';
import { RESULT_VERSION } from '../src/lib/version';
import type { ResearchResult } from '../src/lib/types';

const MBID = '11111111-1111-1111-1111-111111111111';
const search = { artist: { mbid: MBID, name: 'A', aliases: [], identities: [], links: {} }, songs: [{ id: 's', roles: ['main'], credits: [] }], bands: [], notes: [], sources: [], checked: [], depth: 'deep', finishedAt: Date.now(), version: RESULT_VERSION } as unknown as ResearchResult;

beforeEach(() => {
  shareRetry.waits = [0, 0];
  const ls = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => void ls.set(k, v), removeItem: (k: string) => void ls.delete(k) });
});
afterEach(() => vi.unstubAllGlobals());

const answers = (...statuses: (number | 'offline')[]) => {
  const asked: number[] = [];
  vi.stubGlobal('fetch', async () => {
    const s = statuses[Math.min(asked.length, statuses.length - 1)];
    asked.push(asked.length);
    if (s === 'offline') throw new TypeError('Failed to fetch');
    return new Response('{}', { status: s });
  });
  return asked;
};

describe('uploading a finished search', () => {
  it('asks again in this visit while the server is busy (MusicBrainz busy behind it) or offline', async () => {
    const asked = answers(503, 'offline', 200);
    expect(await shareResult(search)).toBe('done');
    expect(asked).toHaveLength(3);
  });
  it('gives up for this visit after a few tries, and never retries the daily limit', async () => {
    const busy = answers(503);
    expect(await shareResult(search)).toBe('later');
    expect(busy).toHaveLength(3);
    const limit = answers(429);
    expect(await shareResult(search)).toBe('later');
    expect(limit).toHaveLength(1);
  });
});
