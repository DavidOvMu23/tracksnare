import { useEffect, useState } from 'react';
import { searchArtists, type ArtistCandidate } from './sources';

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
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const r = await searchArtists(q.trim(), ctrl.signal);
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
