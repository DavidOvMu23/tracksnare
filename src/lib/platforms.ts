import { fetchJson } from './http';
import { dz } from './sources';
import { albumKey, durationsClose, key, parseTitle } from './normalize';
import type { Song } from './types';

/**
 * Direct links only for platforms where the song has actually been found.
 * - Deezer: the exact track, confirmed by ISRC during the research.
 * - Apple Music: the free iTunes Search API, accepted only when title, version,
 *   artist and duration all match (it cannot be queried by ISRC).
 */

export interface ItunesTrack {
  trackName: string;
  artistName: string;
  trackTimeMillis?: number;
  trackViewUrl: string;
  previewUrl?: string;
  kind?: string;
  /** False for tracks sold on the iTunes Store but not playable on Apple Music (e.g. some a cappella versions). */
  isStreamable?: boolean;
}

type Wanted = Pick<Song, 'baseTitle' | 'version' | 'mainArtists' | 'featuredArtists' | 'durationMs'>;

export function matchItunes(song: Wanted, results: ItunesTrack[], allowUnknownDuration = false): ItunesTrack | undefined {
  const titleKey = key(song.baseTitle);
  const versionKey = song.version ? key(song.version) : '';
  const artistKeys = [...song.mainArtists, ...song.featuredArtists].map(key).filter(Boolean);
  return results.find((r) => {
    if (r.kind && r.kind !== 'song') return false;
    // Only on sale, not on Apple Music: a playlist cannot have it.
    if (r.isStreamable === false) return false;
    const p = parseTitle(r.trackName);
    if (p.baseKey !== titleKey) return false;
    if ((p.version ? key(p.version) : '') !== versionKey) return false;
    const credit = key(r.artistName);
    if (!artistKeys.some((a) => credit.includes(a))) return false;
    // Without a known duration (Genius has none) only an exact title + version + artist match is accepted.
    if (!song.durationMs) return allowUnknownDuration;
    return !!r.trackTimeMillis && durationsClose(song.durationMs, r.trackTimeMillis, 4000);
  });
}

/** Apple Music storefront for the visitor (es-ES → es). */
export function storefront(): string {
  const langs = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [];
  for (const l of langs) {
    const region = l.split('-')[1];
    if (region && /^[a-z]{2}$/i.test(region)) return region.toLowerCase();
  }
  return 'us';
}

const MONTH = 30 * 24 * 3600 * 1000;
export const itunes = <T>(path: string, signal?: AbortSignal, ttlMs = MONTH) =>
  fetchJson<{ results: T[] }>(`https://itunes.apple.com/${path}&country=${storefront()}`, { lane: 'itunes', ttlMs, signal }).then((d) => d?.results ?? []);

export { albumKey } from './normalize';

export const cleanUrl = (u: string) => u.replace(/([?&])uo=\d+&?/, '$1').replace(/[?&]$/, '');

async function findAppleTrack(song: Song): Promise<ItunesTrack | null> {
  const artist = song.mainArtists[0];
  if (!artist || !song.durationMs) return null;

  // 1) Song search: quick, but Apple's index misses many tracks.
  const songs = await itunes<ItunesTrack>(`search?term=${encodeURIComponent(`${artist} ${song.baseTitle}`)}&entity=song&limit=25`);
  const hit = matchItunes(song, songs);
  if (hit) return hit;

  // 2) Through the artist's albums (lookups by id are complete).
  if (!song.album?.title) return null;
  const wantedAlbum = albumKey(song.album.title);
  const artists = (await itunes<{ artistId: number; artistName: string }>(`search?term=${encodeURIComponent(artist)}&entity=musicArtist&limit=5`))
    .filter((a) => key(a.artistName) === key(artist))
    .slice(0, 2);
  for (const a of artists) {
    const albums = (await itunes<{ wrapperType: string; collectionId: number; collectionName: string }>(`lookup?id=${a.artistId}&entity=album&limit=200`))
      .filter((c) => c.wrapperType === 'collection' && albumKey(c.collectionName) === wantedAlbum)
      .slice(0, 3);
    for (const c of albums) {
      const tracks = await itunes<ItunesTrack & { wrapperType: string }>(`lookup?id=${c.collectionId}&entity=song`);
      const t = matchItunes(song, tracks.filter((x) => x.wrapperType === 'track'));
      if (t) return t;
    }
  }
  return null;
}

const appleCache = new Map<string, Promise<ItunesTrack | null>>();
const appleTrack = (song: Song) => {
  let p = appleCache.get(song.id);
  if (!p) {
    p = findAppleTrack(song).catch(() => null);
    appleCache.set(song.id, p);
  }
  return p;
};

export async function findOnAppleMusic(song: Song): Promise<string | null> {
  if (song.apple) return song.apple.url;
  const t = await appleTrack(song);
  return t ? cleanUrl(t.trackViewUrl) : null;
}

const HOURS = 3600 * 1000;

/** Deezer search hit accepted only if title, version, artist and duration match. */
export function matchDeezer(song: Wanted, results: any[], allowUnknownDuration = false): any | undefined {
  const asTrack = (r: any): ItunesTrack => ({ trackName: r.title ?? '', artistName: r.artist?.name ?? '', trackTimeMillis: (r.duration ?? 0) * 1000, trackViewUrl: '' });
  return results.find((r) => matchItunes(song, [asTrack(r)], allowUnknownDuration));
}

/**
 * A playable 30-second preview, fetched fresh when the user presses play
 * (Deezer's preview links expire after a few hours, so stored ones go stale):
 * Deezer track found by ISRC → Deezer search (same song) → Apple Music preview.
 */
export async function getPreview(song: Song): Promise<string | null> {
  if (song.deezer) {
    const t = await dz<any>(`track/${song.deezer.id}`, undefined, 2 * HOURS).catch(() => null);
    if (t?.preview) return t.preview;
  }
  const artist = song.mainArtists[0];
  if (artist && song.durationMs) {
    const q = `artist:"${artist.replace(/"/g, '')}" track:"${song.baseTitle.replace(/"/g, '')}"`;
    const d = await dz<any>(`search?q=${encodeURIComponent(q)}&limit=25`, undefined, 2 * HOURS).catch(() => null);
    const hit = matchDeezer(song, d?.data ?? []);
    if (hit?.preview) return hit.preview;
  }
  if (song.apple?.preview) return song.apple.preview;
  const a = await appleTrack(song);
  return a?.previewUrl ?? null;
}
