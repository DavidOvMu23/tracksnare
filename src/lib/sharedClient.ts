/** The browser's side of shared searches (src/lib/shared.ts, server/shared.ts). */
import { artistOnly } from './bands';
import { sleep } from './clock';
import { sanitizeResult, type SharedSummary } from './shared';
import type { ResearchResult } from './types';
import { RESULT_VERSION } from './version';

// Which saved searches this browser has already shared (artist → when that search finished).
const SHARED_KEY = 'uad.shared';
const sharedMarks = (): Record<string, number> => {
  try {
    return JSON.parse(localStorage.getItem(SHARED_KEY) ?? '{}');
  } catch {
    return {};
  }
};
const markShared = (r: ResearchResult) => localStorage.setItem(SHARED_KEY, JSON.stringify({ ...sharedMarks(), [r.artist.mbid]: r.finishedAt }));

/**
 * Pauses before asking again when the server could not take an upload (MusicBrainz busy, which
 * from Cloudflare is often, or offline): in this same visit, not only on the next one. Changed by
 * the tests.
 */
export const shareRetry = { waits: [60_000, 180_000] };

/**
 * Uploads a search this browser made (never one it took from another visitor). 'done' when the
 * server has answered for good (kept, a better one already there, or refused as invalid);
 * 'later' when it could not take it now (busy, daily limit, offline): a busy server or no
 * connection is asked again a couple of times in this visit, and the rest on the next visit.
 */
export async function shareResult(r: ResearchResult): Promise<'done' | 'later'> {
  for (let i = 0; ; i++) {
    const got = await shareOnce(r);
    if (got !== 'busy') return got;
    if (i >= shareRetry.waits.length) return 'later';
    await sleep(shareRetry.waits[i]);
  }
}

async function shareOnce(r: ResearchResult): Promise<'done' | 'later' | 'busy'> {
  if (r.sharedFrom || !r.finishedAt || !r.songs.length) return 'done';
  // The artist alone: each band added to it is shared as a search of its own (bands.ts).
  // Developer data stays here; the server rebuilds the rest field by field anyway.
  const { timing: _t, appleStats: _a, ...rest } = artistOnly(r);
  try {
    const res = await fetch(`/api/shared/result/${r.artist.mbid}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(rest) });
    // The daily limit: not before tomorrow.
    if (res.status === 429) return 'later';
    if (res.status >= 500) return 'busy';
    markShared(r);
    return 'done';
  } catch {
    return 'busy';
  }
}

/**
 * Searches saved in this browser before sharing existed (or whose upload failed) are shared too,
 * one by one, once per visit. Each keeps the date it was made, so an old one is offered to the
 * next visitor rather than used at once; ones over 90 days old are not sent (they would expire).
 */
let sharingSaved = false;
export async function shareSaved() {
  if (sharingSaved) return;
  sharingSaved = true;
  const { loadResult, savedArtists } = await import('./store');
  const marks = sharedMarks();
  for (const mbid of await savedArtists()) {
    const r = await loadResult(mbid);
    if (!r?.finishedAt || r.sharedFrom || marks[mbid] === r.finishedAt) continue;
    if (Date.now() - r.finishedAt > 89 * 24 * 60 * 60 * 1000) continue;
    if ((await shareResult(r)) === 'later') return;
  }
}

/** The shared search of an artist, checked again here, or null (none, or no answer in 6 s). */
export async function loadShared(mbid: string, signal?: AbortSignal): Promise<ResearchResult | null> {
  try {
    const timeout = AbortSignal.timeout(6000);
    const res = await fetch(`/api/shared/result/${mbid}`, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!res.ok || !res.headers.has('x-tracksnare-proxy')) return null;
    const r = sanitizeResult(await res.json(), mbid, RESULT_VERSION);
    // The artist alone (searches shared before bands were shared apart may carry theirs).
    return r?.finishedAt ? { ...artistOnly(r), sharedFrom: r.finishedAt } : null;
  } catch {
    return null;
  }
}

/** recentShared, asked once per visit (the search box's instant suggestions). */
let recentOnce: Promise<SharedSummary[]> | undefined;
export const recentSharedOnce = () => (recentOnce ??= recentShared());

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
