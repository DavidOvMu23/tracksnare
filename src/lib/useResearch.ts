import { useCallback, useEffect, useRef, useState } from 'react';
import { apiStatus } from './extra-sources';
import { ignoreCacheBefore } from './http';
import { getDepth, getPlatforms, setDepth } from './prefs';
import { RESULT_VERSION, research, resolveLinkedApple } from './research';
import { redateSaved, withoutDeezerMedia, withoutStaleDiscogs } from './merge';
import { loadResult, rememberArtist, saveResult } from './store';
import { SHARED_FRESH_MS } from './shared';
import { loadShared, shareResult } from './sharedClient';
import { bandOnly, type Depth, type Progress, type ResearchResult } from './types';
import { onMyPlatforms } from './filters';

/** Recent artists on the home page, with the same count as the list (songs on the user's platforms). */
const remember = (r: ResearchResult) =>
  rememberArtist({ mbid: r.artist.mbid, name: r.artist.name, image: r.artist.image, songs: r.songs.filter((s) => !bandOnly(s) && onMyPlatforms(s, getPlatforms(), r.checked)).length });

// A week: new music comes out every Friday (and the HTTP cache lasts a week too).
const STALE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Loads a saved result instantly. A new search waits for the visitor to pick its level
 * (`needsChoice`); a saved one that is old or incomplete is redone at its own level.
 */
export function useResearch(mbid: string) {
  const [result, setResult] = useState<ResearchResult | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ctrl = useRef<AbortController | null>(null);
  // Level of the result on screen, or of the search running.
  const [depth, setShown] = useState<Depth>(getDepth);
  const [needsChoice, setNeedsChoice] = useState(false);
  // Another visitor's search of this artist, over a week old: the visitor decides whether to use it.
  const [offer, setOffer] = useState<ResearchResult | null>(null);
  // Bands added to the search on screen (or running): kept for "Search again" and updates.
  const [bands, setBands] = useState<string[]>([]);

  /** Uses another visitor's search as if it were this browser's own. */
  const adopt = useCallback((r: ResearchResult) => {
    setOffer(null);
    setNeedsChoice(false);
    setResult(r);
    setShown(r.depth ?? 'deep');
    setBands(r.bands ?? []);
    setProgress({ phase: 'done', message: 'Listo', ratio: 1, songs: r.songs.length });
    remember(r);
    void saveResult(r);
  }, []);

  const run = useCallback(async (level: Depth, withBands: string[]) => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setError(null);
    setNeedsChoice(false);
    setOffer(null);
    setShown(level);
    setBands(withBands);
    try {
      const final = await research(mbid, {
        signal: c.signal,
        depth: level,
        bands: withBands,
        onProgress: (p) => !c.signal.aborted && setProgress(p),
        onPartial: (r) => {
          if (c.signal.aborted) return;
          setResult(r);
        },
      });
      await saveResult(final);
      // Only once finished: a half-done search would show a count that is not the real one.
      remember(final);
      // For the next visitor who opens this artist.
      void shareResult(final);
    } catch (e) {
      if ((e as Error).name === 'AbortError' || c.signal.aborted) return;
      setError((e as Error).message || 'Algo ha fallado.');
      setProgress((p) => (p ? { ...p, phase: 'error' } : p));
    }
  }, [mbid]);

  useEffect(() => {
    let cancelled = false;
    const shared = new AbortController();
    Promise.all([loadResult(mbid), apiStatus()]).then(async ([stored, status]) => {
      if (cancelled) return;
      // Dates taken from Genius leaks in searches saved before that was fixed.
      // Discogs data is not shown once it is more than 6 hours old (its API terms).
      const saved = stored ? withoutStaleDiscogs(withoutDeezerMedia({ ...stored, songs: redateSaved(stored.songs) })) : stored;
      if (saved && stored && JSON.stringify(saved.songs) !== JSON.stringify(stored.songs)) void saveResult(saved);
      if (saved?.finishedAt) {
        setResult(saved);
        setShown(saved.depth ?? 'deep');
        setBands(saved.bands ?? []);
        setProgress({ phase: 'done', message: 'Listo', ratio: 1, songs: saved.songs.length });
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
              await saveResult(r);
              remember(r);
            })
            .catch(() => {});
        }
        // Made by an older engine: shown as it is, with a notice; the visitor decides when to update.
        if (saved.version < RESULT_VERSION) return;
        // Redo it when it is old, or when Genius/Discogs became available after it was made,
        // unless another visitor has shared a newer search from this week: that one, at once.
        const newSource = (status.genius && !saved.configured?.genius) || (status.discogs && !saved.configured?.discogs);
        if (Date.now() - saved.finishedAt > STALE_MS || newSource) {
          const other = await loadShared(mbid, shared.signal);
          if (cancelled) return;
          const better = other?.finishedAt && other.finishedAt > saved.finishedAt && Date.now() - other.finishedAt < SHARED_FRESH_MS && other.version >= saved.version && (other.depth === 'deep' || saved.depth === 'quick');
          if (better && !newSource) adopt(other);
          else run(saved.depth ?? 'deep', saved.bands ?? []);
        }
        return;
      }
      // Never searched here: another visitor's search, if there is one. From this week, used at
      // once; older, offered (use it, or search anew).
      const other = await loadShared(mbid, shared.signal);
      if (cancelled) return;
      if (other?.finishedAt && Date.now() - other.finishedAt < SHARED_FRESH_MS) adopt(other);
      else if (other) setOffer(other);
      else setNeedsChoice(true);
    });
    return () => {
      cancelled = true;
      shared.abort();
      ctrl.current?.abort();
    };
  }, [mbid, run, adopt]);

  /** The visitor would rather search anew than use the old shared search. */
  const declineOffer = useCallback(() => {
    setOffer(null);
    setNeedsChoice(true);
  }, []);

  /**
   * Starts a search at the chosen level. `again` ("Search again") asks every source anew
   * instead of reusing this week's saved answers, so new releases show up.
   */
  const start = useCallback(
    (d: Depth, again = false, withBands: string[] = []) => {
      setDepth(d);
      if (again) ignoreCacheBefore(Date.now());
      run(d, withBands);
    },
    [run],
  );

  // "Try again" after an error: same level, saved answers kept.
  const retry = useCallback(() => run(depth, bands), [run, depth, bands]);

  return { result, progress, error, depth, bands, start, retry, needsChoice, offer, acceptOffer: () => offer && adopt(offer), declineOffer, running: !!progress && progress.phase !== 'done' && progress.phase !== 'error' };
}
