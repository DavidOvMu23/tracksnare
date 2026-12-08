import { useSyncExternalStore } from 'react';
import { ACTIVE_PLATFORMS, PLATFORM_ORDER, type Depth, type Platform } from './types';

/** The streaming platforms the visitor uses, remembered in this browser. */

const KEY = 'uad.platforms';
const listeners = new Set<() => void>();
let cache: Platform[] | null = null;

export function getPlatforms(): Platform[] {
  // Only Apple Music for now (personal use): no choice to make.
  if (ACTIVE_PLATFORMS.length === 1) return ACTIVE_PLATFORMS;
  if (cache) return cache;
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    cache = Array.isArray(v) ? PLATFORM_ORDER.filter((p) => v.includes(p)) : [];
  } catch {
    cache = [];
  }
  return cache;
}

export function setPlatforms(list: Platform[]) {
  cache = PLATFORM_ORDER.filter((p) => list.includes(p));
  localStorage.setItem(KEY, JSON.stringify(cache));
  listeners.forEach((l) => l());
}

export function togglePlatform(p: Platform) {
  const cur = getPlatforms();
  setPlatforms(cur.includes(p) ? cur.filter((x) => x !== p) : [...cur, p]);
}

export function usePlatforms(): Platform[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getPlatforms,
  );
}

/** Search level for new searches (deep unless the owner picks quick). */
const DEPTH_KEY = 'uad.depth';
export const getDepth = (): Depth => (localStorage.getItem(DEPTH_KEY) === 'quick' ? 'quick' : 'deep');
export const setDepth = (d: Depth) => localStorage.setItem(DEPTH_KEY, d);


/** Last playlist order the visitor chose (field + direction). */
const ORDER_KEY = 'uad.order';
const ORDER_BY = ['date', 'title', 'album', 'artist', 'duration', 'random'] as const;
export function getOrder(): { by: (typeof ORDER_BY)[number]; desc: boolean } {
  try {
    const v = JSON.parse(localStorage.getItem(ORDER_KEY) ?? 'null');
    if (v && ORDER_BY.includes(v.by)) return { by: v.by, desc: !!v.desc };
  } catch { /* default */ }
  return { by: 'date', desc: false };
}
export const setOrder = (o: { by: string; desc: boolean }) => localStorage.setItem(ORDER_KEY, JSON.stringify({ by: o.by, desc: o.desc }));

