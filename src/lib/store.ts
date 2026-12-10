import { createStore, del, get, keys, set } from 'idb-keyval';
import { RESULT_VERSION } from './version';
import type { ResearchResult } from './types';

/** Finished (and partial) research results, kept in the visitor's browser. */
const results = createStore('uad-results', 'results');
const RECENT_KEY = 'uad.recent';

/**
 * Results made with an older engine are still shown (with a notice and an "update" button)
 * instead of being thrown away; only ones older than this, whose format differs, are dropped.
 */
const OLDEST_SHOWN = 23;

export async function loadResult(mbid: string): Promise<ResearchResult | undefined> {
  const r = (await get(mbid, results).catch(() => undefined)) as ResearchResult | undefined;
  return r && r.version >= OLDEST_SHOWN && r.version <= RESULT_VERSION ? r : undefined;
}

export async function saveResult(r: ResearchResult) {
  await set(r.artist.mbid, r, results).catch(() => {});
}

export async function deleteResult(mbid: string) {
  await del(mbid, results).catch(() => {});
}

export async function savedArtists(): Promise<string[]> {
  return ((await keys(results).catch(() => [])) as string[]).map(String);
}

/** filters.ts's COUNT_VERSION, here so the home page knows it without loading the search code. */
export const RECENT_COUNT_VERSION = 5;

export interface RecentArtist {
  mbid: string;
  name: string;
  image?: string;
  songs?: number;
  /** COUNT_VERSION (filters.ts, = RECENT_COUNT_VERSION) of `songs` (missing: counted recordings, before 2026-12). */
  counted?: number;
}

export function recentArtists(): RecentArtist[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
  } catch {
    return [];
  }
}

export function rememberArtist(a: RecentArtist) {
  const list = [a, ...recentArtists().filter((x) => x.mbid !== a.mbid)].slice(0, 8);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}

/** A new song count for an artist on the list, in place. */
export function recountArtist(mbid: string, songs: number, counted: number) {
  localStorage.setItem(RECENT_KEY, JSON.stringify(recentArtists().map((x) => (x.mbid === mbid ? { ...x, songs, counted } : x))));
}

export function forgetArtist(mbid: string) {
  localStorage.setItem(RECENT_KEY, JSON.stringify(recentArtists().filter((x) => x.mbid !== mbid)));
}
