import { useEffect, useState } from 'react';
import { mb } from './sources';
import { artistPhoto } from './photo';

/**
 * Name and photo of an artist before their search starts: what the search suggestions already
 * showed, or (opened from a link) MusicBrainz' name and the artist's Wikimedia Commons photo.
 */
type Preview = { name: string; image?: string; credit?: string; page?: string };
const known = new Map<string, Preview>();

export const rememberPreview = (mbid: string, p: Preview) => known.set(mbid, p);

/** The preview, and whether its photo is ready to show (loaded, missing, or slow: 3 s). */
export function useArtistPreview(mbid: string, wanted: boolean) {
  const [preview, setPreview] = useState<Preview | undefined>(() => known.get(mbid));
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setPreview(known.get(mbid));
    setReady(false);
  }, [mbid]);

  useEffect(() => {
    if (!wanted || preview) return;
    const ctrl = new AbortController();
    mb<any>(`artist/${mbid}`, ctrl.signal, 7 * 24 * 60 * 60 * 1000)
      .then(async (a) => {
        if (!a?.name) return setReady(true);
        const ph = await artistPhoto(mbid, ctrl.signal).catch(() => undefined);
        if (ctrl.signal.aborted) return;
        const p = { name: a.name, image: ph?.big ?? ph?.url, credit: ph?.credit, page: ph?.page };
        known.set(mbid, p);
        setPreview(p);
      })
      .catch(() => !ctrl.signal.aborted && setReady(true));
    return () => ctrl.abort();
  }, [mbid, wanted, preview]);

  useEffect(() => {
    if (!wanted || !preview || ready) return;
    if (!preview.image) return setReady(true);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      // A moment for the stage to put the photo in place before the question appears.
      setTimeout(() => setReady(true), 350);
    };
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = img.onerror = finish;
    img.src = preview.image;
    const slow = setTimeout(finish, 3000);
    return () => clearTimeout(slow);
  }, [wanted, preview, ready]);

  return { preview, ready: ready || !wanted };
}
