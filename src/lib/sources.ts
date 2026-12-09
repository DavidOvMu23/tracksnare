import { fetchJson, fetchJsonp } from './http';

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
  /** Author and licence of the photo (Wikimedia Commons). */
  credit?: string;
}

/** Artist search for the home page (MusicBrainz). Photos come later, from Wikimedia (photo.ts). */
export async function searchArtists(q: string, signal?: AbortSignal): Promise<ArtistCandidate[]> {
  const mbRes = await mb<any>(`artist?query=${encodeURIComponent(q)}&limit=8`, signal, 60 * 60 * 1000, true);
  return (mbRes?.artists ?? []).map((a: any) => ({
    mbid: a.id,
    name: a.name,
    disambiguation: a.disambiguation,
    country: a.area?.name ?? a.country,
    type: a.type,
    years: a['life-span']?.begin ? `${a['life-span'].begin.slice(0, 4)}${a['life-span'].ended ? `–${a['life-span'].end?.slice(0, 4) ?? ''}` : ''}` : undefined,
    score: a.score,
  }));
}

/** Cover Art Archive URL for a release group (redirect; may 404 → caller falls back). */
export const coverForGroup = (groupId?: string) => (groupId ? `https://coverartarchive.org/release-group/${groupId}/front-250` : undefined);
