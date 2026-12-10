import { useEffect, useState } from 'react';
import { nameId } from './normalize';
import { recentSharedOnce } from './sharedClient';
import { searchArtists, type ArtistCandidate } from './sources';
import { recentArtists } from './store';

/**
 * Artists already searched (the visitor's own, then anyone's lately) whose name contains what is
 * typed: shown at once, while MusicBrainz answers (it can take seconds when it is busy).
 */
async function knownMatches(q: string): Promise<ArtistCandidate[]> {
  const k = nameId(q);
  if (!k) return [];
  const own = recentArtists().map((a) => ({ mbid: a.mbid, name: a.name, image: a.image, score: 100 }));
  const others = (await recentSharedOnce().catch(() => [])).map((a) => ({ mbid: a.mbid, name: a.name, score: 100 }));
  const out: ArtistCandidate[] = [];
  for (const a of [...own, ...others]) if (nameId(a.name).includes(k) && !out.some((x) => x.mbid === a.mbid)) out.push(a);
  return out.slice(0, 4);
}

/**
 * Artist suggestions as the visitor types (MusicBrainz): debounced to respect its rate limit,
 * and the previous request is cancelled when the text changes. `onFound` runs with each new
 * list and the request's signal (the search box uses it to fetch photos).
 */
export function useArtistSearch(q: string, onFound?: (items: ArtistCandidate[], signal: AbortSignal) => void) {
  const [items, setItems] = useState<ArtistCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    setDone(false);
    if (q.trim().length < 2) {
      setItems([]);
      return;
    }
    const ctrl = new AbortController();
    // Known artists at once; MusicBrainz's list replaces them, keeping them first.
    let known: ArtistCandidate[] = [];
    void knownMatches(q.trim()).then((m) => {
      if (ctrl.signal.aborted || !m.length) return;
      known = m;
      setItems(m);
    });
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const found = await searchArtists(q.trim(), ctrl.signal);
        const r = [...known.map((k) => found.find((f) => f.mbid === k.mbid) ?? k), ...found.filter((f) => !known.some((k) => k.mbid === f.mbid))].slice(0, 8);
        setItems(r);
        setDone(true);
        onFound?.(r, ctrl.signal);
      } catch {
        /* aborted or offline */
      } finally {
        if (!ctrl.signal.aborted) setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
    // onFound is read when the answer arrives; it does not start a new search.
  }, [q]);

  return { items, setItems, loading, done };
}
