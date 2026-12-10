/** The browser's side of shared searches (src/lib/shared.ts, server/shared.ts). */
import { sanitizeResult, type SharedSummary } from './shared';
import type { ResearchResult } from './types';
import { RESULT_VERSION } from './version';

/** Uploads a search this browser has just finished. Never one it took from another visitor. */
export function shareResult(r: ResearchResult) {
  if (r.sharedFrom || !r.finishedAt || !r.songs.length) return;
  // Developer data stays here; the server rebuilds the rest field by field anyway.
  const { timing: _t, appleStats: _a, ...rest } = r;
  fetch(`/api/shared/result/${r.artist.mbid}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(rest) }).catch(() => {});
}

/** The shared search of an artist, checked again here, or null (none, or no answer in 6 s). */
export async function loadShared(mbid: string, signal?: AbortSignal): Promise<ResearchResult | null> {
  try {
    const timeout = AbortSignal.timeout(6000);
    const res = await fetch(`/api/shared/result/${mbid}`, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!res.ok || !res.headers.has('x-tracksnare-proxy')) return null;
    const r = sanitizeResult(await res.json(), mbid, RESULT_VERSION);
    return r?.finishedAt ? { ...r, sharedFrom: r.finishedAt } : null;
  } catch {
    return null;
  }
}

/** The searches anyone finished lately, newest first (home page). */
export async function recentShared(signal?: AbortSignal): Promise<SharedSummary[]> {
  try {
    const res = await fetch('/api/shared/recent', { signal });
    if (!res.ok || !res.headers.has('x-tracksnare-proxy')) return [];
    const list = ((await res.json()) as { artists?: unknown[] }).artists ?? [];
    return list.filter((x): x is SharedSummary => {
      const o = x as SharedSummary;
      return !!o && typeof o.mbid === 'string' && /^[0-9a-f-]{36}$/.test(o.mbid) && typeof o.name === 'string' && typeof o.songs === 'number' && typeof o.finishedAt === 'number' && (o.depth === 'quick' || o.depth === 'deep');
    }).map((o) => ({ mbid: o.mbid, name: o.name.slice(0, 200), songs: o.songs, depth: o.depth, finishedAt: o.finishedAt }));
  } catch {
    return [];
  }
}
