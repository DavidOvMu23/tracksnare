/**
 * The "remastered" sound of a playlist: each song goes as its remaster or later re-recording
 * when there is one (Extremoduro's "versión 2004"), keeping its original's date, so the playlist
 * has the same songs in the same order as with the originals. Songs with none keep the original.
 */
import type { AppleTrack } from './apple';
import { cleanUrl } from './platforms';
import { isLive, songIds } from './songKey';
import type { Song } from './types';

/** A remaster or a re-recording of the same song by the artist ("Papel secante (versión 2004)"). */
const RE_RECORDED = /\b(versi[oó]n \d{4}|\d{4} version|re-?recorded|regrabad[ao]|remaster|remasteriza)/i;

/**
 * `selected` (one recording per song) with each song's re-recording or remaster from `all` (every
 * recording found): the newest one on Apple Music, never a live or instrumental take.
 */
export function withRemasters(selected: Song[], all: Song[]): Song[] {
  const ids = songIds(all);
  const bySong = new Map<string, Song[]>();
  for (const s of all) {
    const id = ids.get(s)!;
    (bySong.get(id) ?? bySong.set(id, []).get(id)!).push(s);
  }
  return selected.map((s) => {
    const id = ids.get(s);
    const alt = (id ? bySong.get(id) ?? [] : [])
      .filter(
        (c) =>
          c !== s &&
          !!c.apple &&
          !isLive(c) &&
          !/instrumental/i.test(`${c.version ?? ''} ${c.title}`) &&
          RE_RECORDED.test(`${c.title} ${c.album?.title ?? ''} ${c.apple?.title ?? ''} ${c.apple?.album ?? ''}`),
      )
      .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
    return alt.length ? { ...alt[0], date: s.date, year: s.year } : s;
  });
}

/** `s` on another Apple Music track (its remaster): that track's codes are found again for the file. */
export const onTrack = (s: Song, t: AppleTrack): Song => ({
  ...s,
  apple: { url: cleanUrl(t.trackViewUrl), title: t.trackName, artist: t.artistName, album: t.collectionName },
  isrcs: [],
  originalIsrc: undefined,
  deezer: undefined,
  durationMs: t.trackTimeMillis ?? s.durationMs,
});
