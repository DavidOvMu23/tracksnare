import { createStore, del, get, promisifyRequest, set } from 'idb-keyval';
// Waits timed in a worker: a hidden tab does not slow the queues down (clock.ts).
import { sleep } from './clock';

/**
 * Network layer that runs in the visitor's browser.
 * - One queue per API with its own pace, so we never exceed public rate limits
 *   (each visitor uses their own quota: no shared server to saturate).
 * - Responses are cached in IndexedDB, so repeating a search is instant and an
 *   interrupted research resumes from where it was (cached calls cost nothing). Exceptions,
 *   by the sources' terms: Deezer answers stay in memory only, Discogs ones 6 hours at most;
 *   Wikimedia lookups stay in memory too (photo.ts remembers the results).
 * - Retries with backoff on 429/503 and network errors.
 */

const cache = createStore('uad-http', 'responses');
const DAY = 24 * 60 * 60 * 1000;

interface Lane {
  /** Minimum ms between request starts. */
  gap: number;
  last: number;
  /** Requests waiting for their turn; urgent ones (what the visitor is typing) go first. */
  waiting: { go: () => void; urgent: boolean; signal?: AbortSignal }[];
  pumping?: boolean;
  /** Extra pause after a rate-limit answer. */
  pauseUntil: number;
  /** A long "come back later": requests fail at once until then instead of hanging the search. */
  blockedUntil?: number;
}

/** Longest rate-limit pause worth waiting for; beyond it the source is skipped for now. */
const MAX_WAIT = 90 * 1000;
/** Longest wait for one answer (big Apple lookups take a few seconds at most). */
const TIMEOUT_MS = 30 * 1000;
export const isBlocked = (name: keyof typeof lanes) => (lanes[name].blockedUntil ?? 0) > Date.now();

const lanes: Record<string, Lane> = {
  // MusicBrainz asks for ≤1 request/second per client.
  musicbrainz: { gap: 1050, last: 0, waiting: [], pauseUntil: 0 },
  // Deezer allows 50 requests / 5 s; we stay well below.
  deezer: { gap: 110, last: 0, waiting: [], pauseUntil: 0 },
  coverart: { gap: 50, last: 0, waiting: [], pauseUntil: 0 },
  // iTunes Search allows roughly 20 requests/minute.
  itunes: { gap: 3000, last: 0, waiting: [], pauseUntil: 0 },
  // Discogs: 60 requests/minute with a token.
  discogs: { gap: 1050, last: 0, waiting: [], pauseUntil: 0 },
  // ListenBrainz labs API (Spotify ids of MusicBrainz recordings): one batch per second.
  listenbrainz: { gap: 1000, last: 0, waiting: [], pauseUntil: 0 },
  // Genius publishes no limit, but ~8/s got the token blocked for ~50 min (December 2026).
  genius: { gap: 500, last: 0, waiting: [], pauseUntil: 0 },
  // Wikidata / Wikimedia Commons (artist photos): a few requests per page, kept gentle.
  wiki: { gap: 200, last: 0, waiting: [], pauseUntil: 0 },
};


/**
 * Waits for this lane's turn (one at a time, at the lane's pace). Urgent requests (the artist
 * suggestions while typing) go before the ones already waiting: during a search hundreds of
 * MusicBrainz requests are queued, and a suggestion waited behind all of them. Requests whose
 * search was cancelled leave the queue without using a turn.
 */
function turn(name: keyof typeof lanes, urgent = false, signal?: AbortSignal): Promise<void> {
  const lane = lanes[name];
  return new Promise<void>((go) => {
    const w = { go, urgent, signal };
    const at = urgent ? lane.waiting.findIndex((x) => !x.urgent) : -1;
    if (at >= 0) lane.waiting.splice(at, 0, w);
    else lane.waiting.push(w);
    void pump(lane);
  });
}

async function pump(lane: Lane) {
  if (lane.pumping) return;
  lane.pumping = true;
  try {
    while (lane.waiting.length) {
      // Cancelled ones leave at once (their caller sees the abort and stops).
      const gone = lane.waiting.filter((w) => w.signal?.aborted);
      if (gone.length) {
        lane.waiting = lane.waiting.filter((w) => !w.signal?.aborted);
        gone.forEach((w) => w.go());
        continue;
      }
      // A rate-limit pause can arrive while waiting: check again after each sleep.
      // A pause asked for the search's requests does not hold back what the visitor types.
      const wait = Math.max(lane.last + lane.gap, lane.waiting[0].urgent ? 0 : lane.pauseUntil) - Date.now();
      if (wait > 0) {
        await sleep(Math.min(wait, 250));
        continue;
      }
      lane.last = Date.now();
      lane.waiting.shift()!.go();
    }
  } finally {
    lane.pumping = false;
  }
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface FetchOptions {
  lane: keyof typeof lanes;
  ttlMs?: number;
  signal?: AbortSignal;
  /** Treat this status as "no data" (cached) instead of an error. */
  notFound?: number[];
  /** Goes before the requests already waiting (what the visitor is typing). */
  urgent?: boolean;
  /** JSON body: the request becomes a POST (the body is part of the cache key). */
  body?: unknown;
  /**
   * Our own relay of `url` (MusicBrainz through Cloudflare's shared cache). `url` stays the cache
   * key, and `url` itself is asked whenever the relay fails or is not there (`onViaFailed`).
   */
  via?: string;
  onViaFailed?: () => void;
}

/** Headers the relay (server/proxy.ts) puts on its answers. */
const PROXY_HEADER = 'x-tracksnare-proxy';
const CACHE_HEADER = 'x-tracksnare-cache';

/** "Search again" is on: the relay must skip its shared cache too. */
export const wantsFresh = () => fresh;

/** Saved answers older than this are ignored ("Search again" must see new releases). */
let floor = 0;
let fresh = false;
export const ignoreCacheBefore = (t: number) => {
  floor = Math.max(floor, t);
  fresh = true;
};
/**
 * That search is over: later ones (another artist, in the same tab) use the caches again,
 * instead of asking every source anew for the rest of the visit.
 */
export const cachesBack = () => {
  floor = 0;
  fresh = false;
};

/** Requests per source since the page loaded: sent over the network, or answered by the cache. */
const counts: Record<string, { net: number; cached: number }> = {};
export const requestCounts = () => JSON.parse(JSON.stringify(counts)) as typeof counts;

async function cached<T>(url: string, ttlMs: number, load: () => Promise<T>, lane = 'other'): Promise<T> {
  const c = (counts[lane] ??= { net: 0, cached: 0 });
  const hit = (await get(url, cache).catch(() => undefined)) as { t: number; v: T } | undefined;
  if (hit && hit.t >= floor && Date.now() - hit.t < ttlMs) {
    c.cached++;
    return hit.v;
  }
  c.net++;
  const v = await load();
  set(url, { t: Date.now(), v }, cache).catch(() => {});
  return v;
}

// Deezer's API terms forbid keeping local copies of its content: its answers are only kept in
// memory while the page is open (an interrupted search still resumes fast in the same visit).
const cachedIn = <T,>(lane: string, url: string, ttlMs: number, load: () => Promise<T>, urgent?: boolean) =>
  urgent || lane === 'deezer' || lane === 'wiki' ? memo(url, ttlMs, load) : cached(url, ttlMs, load, lane);

/**
 * Urgent requests (suggestions while typing) skip the IndexedDB cache: during a big search it is
 * busy saving thousands of answers, and a suggestion could wait behind them. Kept in memory.
 */
const memory = new Map<string, { t: number; v: Promise<unknown> }>();
function memo<T>(url: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const hit = memory.get(url);
  if (hit && Date.now() - hit.t < ttlMs) return hit.v as Promise<T>;
  const v = load();
  memory.set(url, { t: Date.now(), v });
  v.catch(() => memory.delete(url));
  return v;
}

/**
 * Deezer answers saved by earlier versions are removed once per browser (see `cachedIn`): one
 * range delete, a few seconds after the page loads, so it never holds up the page's own reads.
 */
const PURGED = 'uad-deezer-purged';
if (typeof indexedDB !== 'undefined' && typeof localStorage !== 'undefined' && !localStorage.getItem(PURGED)) {
  setTimeout(() => {
    cache('readwrite', (store) => {
      store.delete(IDBKeyRange.bound('https://api.deezer.com', 'https://api.deezer.com\uffff'));
      return promisifyRequest(store.transaction);
    })
      .then(() => localStorage.setItem(PURGED, '1'))
      .catch(() => {});
  }, 5000);
}

/** Longest any answer is used (Apple Music's, a month): older ones are only taking space. */
const MAX_TTL = 31 * DAY;
/** Discogs' terms: none of its data kept more than 6 hours. */
const DISCOGS_TTL = 6 * 60 * 60 * 1000;
const SWEPT = 'uad-http-swept';

/**
 * Deletes saved answers that can no longer be used: Discogs ones over 6 hours old (its terms; on
 * every visit, a small range), and any over a month old (once a day: it reads the whole store).
 * Expired answers were only ignored, so the store grew for ever and kept Discogs data for good.
 */
export async function sweepHttpCache(now = Date.now()) {
  const sweep = (range: IDBKeyRange | null, maxAge: number) =>
    cache('readwrite', (store) => {
      const req = store.openCursor(range);
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return;
        const t = (c.value as { t?: number } | undefined)?.t;
        if (typeof t !== 'number' || now - t > maxAge) c.delete();
        c.continue();
      };
      return promisifyRequest(store.transaction);
    });
  await sweep(IDBKeyRange.bound('/api/discogs/', '/api/discogs/\uffff'), DISCOGS_TTL);
  const last = Number(localStorage.getItem(SWEPT) ?? 0);
  if (now - last > DAY) {
    await sweep(null, MAX_TTL);
    localStorage.setItem(SWEPT, String(now));
  }
}
if (typeof indexedDB !== 'undefined' && typeof localStorage !== 'undefined') setTimeout(() => void sweepHttpCache().catch(() => {}), 8000);

export function fetchJson<T = any>(url: string, opts: FetchOptions): Promise<T | null> {
  const body = opts.body === undefined ? undefined : JSON.stringify(opts.body);
  return cachedIn(opts.lane, body ? `${url} ${body}` : url, opts.ttlMs ?? 7 * DAY, async () => {
    let target = opts.via ?? url;
    // The relay failed: the source itself is asked, without counting it as a failed try.
    const leaveRelay = () => {
      opts.onViaFailed?.();
      target = url;
    };
    // The source turning the relay away again and again (its shared address over the source's
    // limit) is a reason to leave it too; once is just the source being busy.
    let relayRefused = 0;
    for (let attempt = 0; ; attempt++) {
      opts.signal?.throwIfAborted();
      if (isBlocked(opts.lane)) throw new HttpError(429, `${opts.lane} ha pedido una pausa`);
      await turn(opts.lane, opts.urgent, opts.signal);
      opts.signal?.throwIfAborted();
      let res: Response;
      // A server that never answers must not hang the search: give up after a while and retry.
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      const signal = opts.signal ? AbortSignal.any([opts.signal, timeout]) : timeout;
      try {
        res = await fetch(
          target,
          body
            ? { method: 'POST', body, headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, signal }
            : { headers: { Accept: 'application/json' }, signal },
        );
        if (target !== url) {
          // Not our relay (a host without it answers with its page, a broken relay with a bare
          // error), or the source keeps turning it away: the source itself, at once.
          const refused = res.status === 429 || res.status === 503;
          if (refused) relayRefused++;
          if (!res.headers.has(PROXY_HEADER) || (!res.ok && res.status !== 404 && !refused) || relayRefused >= 2) {
            leaveRelay();
            attempt--;
            continue;
          }
          // Answered from the shared cache: it cost the source nothing, so the next request
          // does not wait for the source's pace.
          if (res.headers.get(CACHE_HEADER) === 'hit') lanes[opts.lane].last = 0;
        }
        if (res.ok) return (await res.json()) as T;
      } catch (e) {
        if (opts.signal?.aborted) throw e;
        if (target !== url) {
          leaveRelay();
          attempt--;
          continue;
        }
        if (attempt < 4) {
          await sleep(1000 * 2 ** attempt);
          continue;
        }
        throw new HttpError(0, 'Sin conexión con el servidor de datos.');
      }
      if (opts.notFound?.includes(res.status) || res.status === 404) return null;
      if ((res.status === 503 || res.status === 429 || res.status >= 500) && attempt < 6) {
        const ra = Number(res.headers.get('retry-after'));
        // What the visitor is typing: again after what the source asks (about a second), never
        // longer, and without pausing everything else (MusicBrainz sheds searches when busy).
        if (opts.urgent) {
          await sleep(Math.min(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 800, 1500));
          continue;
        }
        const wait = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 1500 * 2 ** Math.min(attempt, 4);
        if (wait > MAX_WAIT) {
          lanes[opts.lane].blockedUntil = Date.now() + wait;
          throw new HttpError(429, `${opts.lane} ha pedido una pausa`);
        }
        lanes[opts.lane].pauseUntil = Date.now() + wait;
        continue;
      }
      throw new HttpError(res.status, `Error ${res.status} al consultar ${new URL(url).hostname}`);
    }
  }, opts.urgent);
}

let jsonpSeq = 0;

/** Deezer's API has no CORS headers but supports JSONP (output=jsonp). */
export function fetchJsonp<T = any>(url: string, opts: FetchOptions): Promise<T | null> {
  return cachedIn(opts.lane, url, opts.ttlMs ?? 7 * DAY, async () => {
    for (let attempt = 0; ; attempt++) {
      opts.signal?.throwIfAborted();
      await turn(opts.lane, opts.urgent, opts.signal);
      opts.signal?.throwIfAborted();
      const data = await new Promise<any>((resolve, reject) => {
        const cb = `__uad_jsonp_${++jsonpSeq}`;
        const script = document.createElement('script');
        const cleanup = () => {
          delete (window as any)[cb];
          script.remove();
          clearTimeout(timer);
        };
        const timer = setTimeout(() => {
          cleanup();
          reject(new HttpError(0, 'Tiempo de espera agotado'));
        }, 15_000);
        (window as any)[cb] = (d: any) => {
          cleanup();
          resolve(d);
        };
        script.onerror = () => {
          cleanup();
          reject(new HttpError(0, 'No se pudo contactar con Deezer'));
        };
        script.src = `${url}${url.includes('?') ? '&' : '?'}output=jsonp&callback=${cb}`;
        document.head.appendChild(script);
      }).catch((e) => ({ __error: e }));
      if (data?.__error) {
        if (attempt < 3) {
          await sleep(1000 * 2 ** attempt);
          continue;
        }
        throw data.__error;
      }
      // Deezer reports errors inside a 200 response.
      const err = data?.error;
      if (err) {
        if (err.code === 800 || err.type === 'DataException') return null; // not found
        if (err.code === 4 && attempt < 5) {
          // quota exceeded
          lanes[opts.lane].pauseUntil = Date.now() + 5000;
          continue;
        }
        return null;
      }
      return data as T;
    }
  }, opts.urgent);
}

export async function clearHttpCache(url: string) {
  await del(url, cache);
}
