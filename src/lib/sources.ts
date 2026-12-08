import { fetchJson, fetchJsonp } from './http';
import { albumKey, key } from './normalize';

/** Thin, typed wrappers around the free public APIs used by the app. */

const MB = 'https://musicbrainz.org/ws/2';
const DZ = 'https://api.deezer.com';

export const mb = <T = any>(path: string, signal?: AbortSignal, ttlMs?: number, urgent?: boolean) =>
  fetchJson<T>(`${MB}/${path}${path.includes('?') ? '&' : '?'}fmt=json`, { lane: 'musicbrainz', signal, ttlMs, urgent });

export const dz = <T = any>(path: string, signal?: AbortSignal, ttlMs?: number, urgent?: boolean) =>
  fetchJsonp<T>(`${DZ}/${path}`, { lane: 'deezer', signal, ttlMs, urgent });

export interface ArtistCandidate {
  mbid: string;
  name: string;
  disambiguation?: string;
  country?: string;
  type?: string;
  years?: string;
  score: number;
  image?: string;
}

/** Artist search for the home page (MusicBrainz) with photos from Deezer when the name matches. */
export async function searchArtists(q: string, signal?: AbortSignal): Promise<ArtistCandidate[]> {
  const [mbRes, dzRes] = await Promise.all([
    mb<any>(`artist?query=${encodeURIComponent(q)}&limit=8`, signal, 60 * 60 * 1000, true),
    dz<any>(`search/artist?q=${encodeURIComponent(q)}&limit=10`, signal, 60 * 60 * 1000, true).catch(() => null),
  ]);
  const pics = new Map<string, string>();
  for (const a of dzRes?.data ?? []) {
    const k = a.name.toLowerCase();
    if (!pics.has(k) && a.picture_medium && !a.picture_medium.includes('/artist//')) pics.set(k, a.picture_medium);
  }
  return (mbRes?.artists ?? []).map((a: any) => ({
    mbid: a.id,
    name: a.name,
    disambiguation: a.disambiguation,
    country: a.area?.name ?? a.country,
    type: a.type,
    years: a['life-span']?.begin ? `${a['life-span'].begin.slice(0, 4)}${a['life-span'].ended ? `–${a['life-span'].end?.slice(0, 4) ?? ''}` : ''}` : undefined,
    score: a.score,
    image: pics.get(a.name.toLowerCase()),
  }));
}

/**
 * Photo for a suggestion the first Deezer search did not cover (it only returns the 10 best
 * matches for what was typed): Deezer artists with exactly that name, the one with most fans.
 * Only for people and groups: a MusicBrainz "Other" (a character, a bag…) is never a Deezer artist.
 */
export async function artistPicture(a: ArtistCandidate, signal?: AbortSignal): Promise<string | undefined> {
  if (a.type && a.type !== 'Person' && a.type !== 'Group') return undefined;
  const r = await dz<any>(`search/artist?q=${encodeURIComponent(a.name)}&limit=10`, signal, 24 * 60 * 60 * 1000, true).catch(() => null);
  const same = (r?.data ?? []).filter((d: any) => d.name?.toLowerCase() === a.name.toLowerCase() && d.picture_medium && !d.picture_medium.includes('/artist//'));
  same.sort((x: any, y: any) => (y.nb_fan ?? 0) - (x.nb_fan ?? 0));
  return same[0]?.picture_medium;
}

/** Cover Art Archive URL for a release group (redirect; may 404 → caller falls back). */
export const coverForGroup = (groupId?: string) => (groupId ? `https://coverartarchive.org/release-group/${groupId}/front-250` : undefined);

const albumCovers = new Map<string, Promise<string | undefined>>();

/**
 * Cover of an album found on Deezer, accepted only when the album title and the
 * artist match (never the first result blindly).
 */
export function findAlbumCover(artist: string, albumTitle: string, albumArtist?: string): Promise<string | undefined> {
  const wanted = albumKey(albumTitle);
  const id = `${key(artist)}|${wanted}`;
  let p = albumCovers.get(id);
  if (!p) {
    const q = `artist:"${artist}" album:"${albumTitle.replace(/"/g, '')}"`;
    const credit = key(albumArtist ?? artist);
    p = dz<any>(`search/album?q=${encodeURIComponent(q)}&limit=10`)
      .then((d) =>
        (d?.data ?? []).find((a: any) => {
          const name = key(a.artist?.name ?? '');
          return albumKey(a.title ?? '') === wanted && !!name && (credit.includes(name) || name.includes(key(artist)));
        })?.cover_medium as string | undefined,
      )
      .catch(() => undefined);
    albumCovers.set(id, p);
  }
  return p;
}
