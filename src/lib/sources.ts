import { fetchJson, fetchJsonp, wantsFresh } from './http';
import { nameId } from './normalize';

/** Thin, typed wrappers around the free public APIs used by the app. */

const MB = 'https://musicbrainz.org/ws/2';
const DZ = 'https://api.deezer.com';

/**
 * MusicBrainz goes through our relay (/api/musicbrainz), whose answers Cloudflare keeps for a
 * day and shares between visitors: an artist someone searched today comes back at once, without
 * MusicBrainz's one-request-a-second pace. If the relay fails once, MusicBrainz is asked directly
 * for the rest of the visit. Suggestions while typing go directly (one hop less).
 */
let relay = typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
export const mb = <T = any>(path: string, signal?: AbortSignal, ttlMs?: number, urgent?: boolean) => {
  const query = `${path}${path.includes('?') ? '&' : '?'}fmt=json`;
  // Suggestions too: a name someone already typed comes from Cloudflare's shared cache at once.
  // Only the search's own requests turn the relay off for the rest of the visit.
  const via = relay ? `/api/musicbrainz/${query}${wantsFresh() && !urgent ? '&fresh=1' : ''}` : undefined;
  return fetchJson<T>(`${MB}/${query}`, { lane: 'musicbrainz', signal, ttlMs, urgent, via, onViaFailed: urgent ? undefined : () => (relay = false) });
};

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

/** What the search asks MusicBrainz about the artist (research.ts): the same request, so its answer is cached. */
export const ARTIST_INC = 'aliases+url-rels+artist-rels+recording-rels+release-rels+work-rels';

export interface Band {
  id: string;
  name: string;
  /** "1987–2019", when MusicBrainz knows it. */
  years?: string;
  /** The name it had before ("Jackson 5"), filled in after the list (bandFormerName). */
  formerly?: string;
}

/**
 * The name a band had before, from its MusicBrainz aliases (an artist name no longer in use, such
 * as The Jacksons' "Jackson 5"): other services, Apple Music among them, may list it as another
 * artist. Spellings of the current name, "The …" variants and names in another script are
 * skipped; the shortest of the oldest is given. Undefined when it never changed name.
 */
export function formerName(band: { name: string; aliases?: any[] }): string | undefined {
  if (typeof band?.name !== 'string' || !Array.isArray(band.aliases)) return undefined;
  const bare = (s: string) => nameId(s.replace(/^the\s+/i, ''));
  const now = bare(band.name);
  // In the same script as the current name (not "ジャクソン5" for The Jacksons).
  const latin = /[a-z]/i.test(band.name);
  const old = band.aliases
    .filter((a) => a?.type === 'Artist name' && (a.ended || a.end) && typeof a.name === 'string' && bare(a.name) !== now && (!latin || /[a-z]/i.test(a.name)))
    .sort((a, b) => String(a.begin ?? '9999').localeCompare(String(b.begin ?? '9999')) || a.name.length - b.name.length);
  return old[0]?.name;
}

/** A band's former name (formerName), asked to MusicBrainz. */
export async function bandFormerName(id: string, signal?: AbortSignal): Promise<string | undefined> {
  const a = await mb<any>(`artist/${id}?inc=aliases`, signal);
  return a ? formerName(a) : undefined;
}

/** The bands the artist is (or was) a member of, from MusicBrainz, in the order it lists them. */
export async function artistBands(mbid: string, signal?: AbortSignal): Promise<Band[]> {
  const a = await mb<any>(`artist/${mbid}?inc=${ARTIST_INC}`, signal);
  const out: Band[] = [];
  for (const r of a?.relations ?? []) {
    if (r['target-type'] !== 'artist' || r.type !== 'member of band' || r.direction !== 'forward' || out.some((b) => b.id === r.artist.id)) continue;
    const from = r.begin?.slice(0, 4);
    const to = r.end?.slice(0, 4);
    out.push({ id: r.artist.id, name: r.artist.name, years: from ? `${from}–${to ?? ''}` : undefined });
  }
  return out;
}
