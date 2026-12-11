import { useCallback, useEffect, useRef, useState } from 'react';
import { ignoreCacheBefore, cachesBack } from './http';
import { getDepth, getPlatforms, setDepth } from './prefs';
import { RESULT_VERSION, research, resolveLinkedApple } from './research';
import { redateSaved, withoutDeezerMedia, withoutStaleDiscogs } from './merge';
import { loadResult, recentArtists, rememberArtist, saveResult } from './store';
import { SHARED_FRESH_MS } from './shared';
import { loadShared, shareResult } from './sharedClient';
import { artistOnly, combine, rejoined } from './bands';
import type { Depth, Progress, ResearchResult } from './types';
import { COUNT_VERSION, countOn } from './filters';

/** Recent artists on the home page, with the same count as the artist page ("All", on the user's platforms). */
const countFor = (r: ResearchResult) => countOn(r, getPlatforms());
const remember = (r: ResearchResult) =>
  rememberArtist({ mbid: r.artist.mbid, name: r.artist.name, image: r.artist.image, songs: countFor(r), counted: COUNT_VERSION });

// A week: new music comes out every Friday (and the HTTP cache lasts a week too).
const STALE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * A band's own search, to add to the artist's: saved in this browser or shared by another visitor
 * this week when there is one (at the level asked or deeper), otherwise searched now, then saved
 * and shared under the band alone. `fresh` ("Search again") always searches it anew.
 */
/**
 * Saves a band's own search (`r`, the band alone) under the band. When the search saved there is
 * one the visitor made of the band with its own bands, it stays that: its band part is the new one,
 * joined again with its bands' saved searches (left as it was when one of those is missing).
 */
export async function saveBand(id: string, r: ResearchResult) {
  const saved = await loadResult(id);
  if (!saved?.bands?.length) return saveResult(r);
  const asked = { ...r, bands: saved.bands };
  const joined = await rejoined(asked, loadResult);
  if (joined !== asked) await saveResult(joined);
}

async function bandSearch(
  id: string,
  level: Depth,
  fresh: boolean,
  signal: AbortSignal,
  onPartial: (r: ResearchResult) => void,
  onProgress: (p: Progress) => void,
): Promise<ResearchResult> {
  const usable = (r: ResearchResult | null | undefined, maxAge: number): r is ResearchResult =>
    !!r?.finishedAt && r.version >= RESULT_VERSION && (r.depth === 'deep' || level === 'quick') && Date.now() - r.finishedAt < maxAge;
  if (!fresh) {
    const saved = await loadResult(id);
    if (usable(saved, STALE_MS)) return artistOnly(saved);
    const other = await loadShared(id, signal);
    if (usable(other, SHARED_FRESH_MS)) {
      void saveBand(id, other);
      return other;
    }
  }
  const r = await research(id, { signal, depth: level, onPartial, onProgress });
  await saveBand(id, r);
  void shareResult(r);
  return r;
}

/**
 * Shows a saved result instantly, and always asks for the level and bands (`needsChoice`), with
 * the saved search and another visitor's offered: picking one that covers the level opens it at
 * once (only bands not searched yet are searched).
 */
export function useResearch(mbid: string, openShared = false, openSaved = false) {
  const [result, setResult] = useState<ResearchResult | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  // Level of the result on screen, or of the search running.
  const [depth, setShown] = useState<Depth>(getDepth);
  const [needsChoice, setNeedsChoice] = useState(false);
  // This browser's saved search, offered in the level window with another visitor's (`shared`).
  const [saved, setSaved] = useState<ResearchResult | null>(null);
  // Another visitor's search of this artist, offered in the level window (`shared`).
  const [offer, setOffer] = useState<ResearchResult | null>(null);
  // Bands added to the search on screen (or running): kept for "Search again" and updates.
  const [bands, setBands] = useState<string[]>([]);
  // A search was started on this page (the window is not asked again when the shared one arrives).
  const chosen = useRef(false);

  /**
   * The artist's search with the bands asked for. The artist is searched only without `base` (a
   * search of them already made: only the bands are added to it then); each band is its own
   * search (bandSearch), so one already made by anyone is not searched again.
   */
  const run = useCallback(async (level: Depth, withBands: string[], fresh = false, base?: ResearchResult) => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    chosen.current = true;
    setError(null);
    setNeedsChoice(false);
    setOffer(null);
    setShown(level);
    setBands(withBands);
    // The search is not over until the last band is in.
    const report = (prefix: string, last: boolean) => (p: Progress) => {
      if (c.signal.aborted) return;
      const done = p.phase === 'done' && !last;
      setProgress({ ...p, phase: done ? 'verify' : p.phase, message: prefix && p.phase !== 'done' ? `${prefix}: ${p.message}` : p.message });
    };
    try {
      let own = base ? artistOnly(base) : undefined;
      if (own) {
        setResult(own);
        if (!withBands.length) setProgress({ phase: 'done', message: 'Listo', ratio: 1, songs: own.songs.length });
      } else {
        own = await research(mbid, {
          signal: c.signal,
          depth: level,
          onProgress: report('', !withBands.length),
          onPartial: (r) => !c.signal.aborted && setResult(r),
        });
        await saveResult(own);
        // For the next visitor who opens this artist (alone: each band is shared on its own).
        void shareResult(own);
      }
      const artist = own;
      const parts: ResearchResult[] = [];
      for (const [i, id] of withBands.entries()) {
        const name = artist.artist.identities.find((x) => x.id === id)?.name ?? '';
        const part = await bandSearch(id, level, fresh, c.signal, (r) => !c.signal.aborted && setResult(combine(artist, [...parts, r])), report(name, i === withBands.length - 1));
        parts.push(part);
        // Also among the visitor's artists (saved here, it opens at once); the artist goes first.
        remember(part);
        if (!c.signal.aborted) setResult(combine(artist, parts));
      }
      const final = combine(artist, parts);
      if (c.signal.aborted) return;
      setResult(final);
      setProgress({ phase: 'done', message: 'Listo', ratio: 1, songs: final.songs.length });
      await saveResult(final);
      // The search saved here is this one now: "Your search, as you made it" opens it.
      if (!c.signal.aborted) setSaved(final);
      // Only once finished: a half-done search would show a count that is not the real one.
      remember(final);
    } catch (e) {
      if ((e as Error).name === 'AbortError' || c.signal.aborted) return;
      // Whatever of this search is still asking (a band's search, Apple Music) stops too.
      c.abort();
      setError((e as Error).message || 'Algo ha fallado.');
      setProgress((p) => (p ? { ...p, phase: 'error' } : p));
    } finally {
      // A fresh search ("Search again", "From scratch") only skips the caches while it runs.
      if (ctrl.current === c) cachesBack();
    }
  }, [mbid]);

  useEffect(() => {
    let cancelled = false;
    const shared = new AbortController();
    loadResult(mbid).then(async (stored) => {
      if (cancelled) return;
      // Dates taken from Genius leaks in searches saved before that was fixed.
      // Discogs data is not shown once it is more than 6 hours old (its API terms).
      const cleaned = stored ? withoutStaleDiscogs(withoutDeezerMedia({ ...stored, songs: redateSaved(stored.songs) })) : stored;
      const saved = cleaned ? await rejoined(cleaned, loadResult) : cleaned;
      if (cancelled) return;
      if (saved && stored && JSON.stringify(saved.songs) !== JSON.stringify(stored.songs)) void saveResult(saved);
      if (saved?.finishedAt) {
        setResult(saved);
        setShown(saved.depth ?? 'deep');
        setBands(saved.bands ?? []);
        setProgress({ phase: 'done', message: 'Listo', ratio: 1, songs: saved.songs.length });
        // Its bands too, when saved here and not listed yet (searches made before they were listed).
        const listed = new Set(recentArtists().map((x) => x.mbid));
        const missing = (await Promise.all((saved.bands ?? []).filter((id) => !listed.has(id)).map((id) => loadResult(id)))).filter((b): b is ResearchResult => !!b?.finishedAt);
        if (cancelled) return;
        missing.forEach(remember);
        remember(saved);
        // Saved before songs with only a Genius/MusicBrainz link were checked against Apple Music:
        // checked now (seconds), so none of them is hidden or kept by mistake.
        if (!saved.linksResolved) {
          const c = new AbortController();
          ctrl.current = c;
          resolveLinkedApple(saved, c.signal)
            .then(async (r) => {
              if (c.signal.aborted || cancelled) return;
              setResult(r);
              if (r.version >= RESULT_VERSION) setSaved(r);
              await saveResult(r);
              remember(r);
            })
            .catch(() => {});
        }
        // Then, like any visit, the level window (below), with this search offered in it.
      }
      // Every visit starts with the level window (level and bands), where the search saved here
      // (`saved`) and another visitor's (`shared`) are offered: each opens at once when picked.
      const mine = saved?.finishedAt && saved.version >= RESULT_VERSION ? saved : null;
      setSaved(mine);
      // Opened from "Your artists": the search saved here at once (it is already on screen), when
      // there is nothing to choose. With bands the window still asks: with them or the artist alone.
      // The link becomes the artist's own, so reloading asks again like any visit.
      if (openSaved && !chosen.current) history.replaceState(null, '', `#/artista/${mbid}`);
      if (openSaved && mine && !mine.bands?.length && !chosen.current) chosen.current = true;
      const other = await loadShared(mbid, shared.signal);
      if (cancelled) return;
      setOffer(other?.finishedAt ? other : null);
      // Opened from "Recently searched": that search, at once. The link becomes the artist's own,
      // so reloading the page asks again like any visit.
      if (openShared && !chosen.current) history.replaceState(null, '', `#/artista/${mbid}`);
      if (openShared && other?.finishedAt && !chosen.current) run(other.depth ?? 'deep', [], false, other);
      else if (!chosen.current) setNeedsChoice(true);
    });
    return () => {
      cancelled = true;
      shared.abort();
      ctrl.current?.abort();
    };
  }, [mbid, run, openShared, openSaved]);

  /**
   * Starts a search at the chosen level. `again` ("Search again") asks every source anew
   * instead of reusing this week's saved answers, so new releases show up. `base`: another
   * visitor's search of the artist, used instead of searching them (only the bands are added).
   */
  const start = useCallback(
    (d: Depth, again = false, withBands: string[] = [], base?: ResearchResult) => {
      setDepth(d);
      if (again) ignoreCacheBefore(Date.now());
      run(base?.depth ?? d, withBands, again, base);
    },
    [run],
  );

  /**
   * Adds or removes bands without searching the artist again: only the bands not searched yet
   * (by this browser or anyone this week) are searched.
   */
  const setBandsTo = useCallback(
    (withBands: string[]) => {
      if (result?.finishedAt) run(depth, withBands, false, result);
    },
    [run, depth, result],
  );

  /**
   * Shows the saved search without its bands, without saving that: the search saved here stays
   * as it was made, and is offered again next visit.
   */
  /** The search as it was made (with its bands), also after showing the artist alone. */
  const showSaved = useCallback(() => {
    chosen.current = true;
    setNeedsChoice(false);
    if (!saved) return;
    setResult(saved);
    setBands(saved.bands ?? []);
    setShown(saved.depth ?? 'deep');
    setProgress({ phase: 'done', message: 'Listo', ratio: 1, songs: saved.songs.length });
  }, [saved]);

  const showAlone = useCallback(() => {
    chosen.current = true;
    if (!saved) return;
    const alone = artistOnly(saved);
    setNeedsChoice(false);
    setResult(alone);
    setBands([]);
    setShown(alone.depth ?? 'deep');
    setProgress({ phase: 'done', message: 'Listo', ratio: 1, songs: alone.songs.length });
  }, [saved]);

  // "Try again" after an error: same level, saved answers kept.
  // A finished artist search is kept: only the bands still missing are searched again.
  const retry = useCallback(() => run(depth, bands, false, result?.finishedAt ? result : undefined), [run, depth, bands, result]);

  return { result, progress, error, depth, bands, start, retry, setBandsTo, needsChoice, closeChoice: () => setNeedsChoice(false), showSaved, showAlone, saved, shared: offer, running: !!progress && progress.phase !== 'done' && progress.phase !== 'error' };
}
