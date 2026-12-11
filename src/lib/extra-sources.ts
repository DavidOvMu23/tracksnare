import type { MBCredit } from './credits';
import { fetchJson, wantsFresh } from './http';
import type { Observation } from './merge';
import { parseTitle } from './normalize';
import type { PlatformLinks, Release, Role } from './types';

/**
 * Genius and Discogs: richer credits (featurings, producers, writers, engineers).
 * Both need a private token, so they are called through our own /api proxy, which
 * adds the token on the server. Without tokens they are simply not used.
 */

export interface ApiStatus {
  genius: boolean;
  discogs: boolean;
}

let statusPromise: Promise<ApiStatus> | undefined;
/**
 * Discogs is switched off (project decision, December 2026): it is by far the slowest source
 * (60 requests/minute, one per release) and adds mainly behind-the-scenes credits. Set to true
 * to use it again; its token stays on the server.
 */
export const DISCOGS_ENABLED = false;

export function apiStatus(): Promise<ApiStatus> {
  statusPromise ??= fetch('/api/status')
    .then((r) => (r.ok ? r.json() : { genius: false, discogs: false }))
    .catch(() => ({ genius: false, discogs: false }))
    .then((s: ApiStatus) => ({ ...s, discogs: DISCOGS_ENABLED && s.discogs }));
  return statusPromise;
}

/** "Search again" / "From scratch": the proxy's shared cache is skipped too (`fresh=1`). */
const fresh = (path: string) => (wantsFresh() ? `${path}${path.includes('?') ? '&' : '?'}fresh=1` : path);

export const genius = <T = any>(path: string, signal?: AbortSignal) => fetchJson<T>(`/api/genius/${fresh(path)}`, { lane: 'genius', signal });
// Discogs' API terms: nothing of theirs is kept (or shown) more than 6 hours.
export const discogs = <T = any>(path: string, signal?: AbortSignal) => fetchJson<T>(`/api/discogs/${fresh(path)}`, { lane: 'discogs', signal, ttlMs: 6 * 60 * 60 * 1000 });

/** Discogs disambiguates homonyms with " (2)". */
export const cleanDiscogsName = (n: string) => n.replace(/\s+\(\d+\)$/, '').trim();

/** Discogs artist id from a MusicBrainz URL relationship. */
export function discogsIdFrom(relations: any[] = []): number | undefined {
  for (const r of relations) {
    const m = String(r.url?.resource ?? '').match(/discogs\.com\/artist\/(\d+)/);
    if (r.type === 'discogs' && m) return Number(m[1]);
  }
  return undefined;
}

/** The Genius page linked to an artist on MusicBrainz ("https://genius.com/artists/Travis-scott" → "travis-scott"). */
export function geniusSlugFrom(relations: any[] = []): string | undefined {
  for (const r of relations) {
    const m = String(r.url?.resource ?? '').match(/genius\.com\/artists\/([^/?#]+)/i);
    if (m) return decodeURIComponent(m[1]).toLowerCase();
  }
  return undefined;
}

/**
 * Whether a Genius artist found by name is the artist: enough of its songs (its most popular
 * page) are songs MusicBrainz already found of them. A homonym has none of them.
 */
export function sameArtistBySongs(geniusTitles: string[], known: Set<string>): boolean {
  if (!known.size) return true;
  const hits = new Set(geniusTitles.map((t) => parseTitle(t).baseKey).filter((k) => k && known.has(k))).size;
  return hits >= Math.min(2, known.size);
}

/** Discogs credit role → our role. Unknown roles are ignored (never guessed). */
export function discogsRole(raw: string): { role: Role; label: string } | null {
  const r = raw.toLowerCase();
  if (/\bexecutive[- ]producer\b/.test(r)) return { role: 'production', label: 'Producción ejecutiva' };
  if (/\bco-?producer\b/.test(r)) return { role: 'production', label: 'Coproducción' };
  if (/\bproduc/.test(r)) return { role: 'production', label: /additional/.test(r) ? 'Producción adicional' : 'Producción' };
  if (/\bfeaturing\b/.test(r)) return { role: 'featured', label: 'Featuring' };
  if (/written-by|songwriter|lyrics by|music by|composed by|words by|written by/.test(r)) return { role: 'writing', label: 'Autoría' };
  if (/\bremix/.test(r)) return { role: 'remix', label: 'Remix' };
  if (/backing vocals|chorus/.test(r)) return { role: 'vocals', label: 'Coros' };
  if (/\bvocals\b|\brap\b|\bvoice\b/.test(r)) return { role: 'vocals', label: /additional/.test(r) ? 'Voces adicionales' : 'Voz' };
  if (/mixed by|\bmix\b/.test(r)) return { role: 'engineering', label: 'Mezcla' };
  if (/mastered by/.test(r)) return { role: 'engineering', label: 'Mastering' };
  if (/recorded by|engineer/.test(r)) return { role: 'engineering', label: 'Ingeniería' };
  if (/programmed by|scratches|keyboards|guitar|bass|drums|piano|synth|arranged by/.test(r)) return { role: 'instrument', label: 'Instrumentos / programación' };
  return null;
}

/** "A1 to A3, B2" → does it include position "A2"? Empty = whole release. */
export function tracksInclude(spec: string | undefined, position: string, allPositions: string[]): boolean {
  if (!spec?.trim()) return true;
  for (const part of spec.split(',').map((p) => p.trim()).filter(Boolean)) {
    const range = part.split(/\s+to\s+/i);
    if (range.length === 2) {
      const a = allPositions.indexOf(range[0]);
      const b = allPositions.indexOf(range[1]);
      const i = allPositions.indexOf(position);
      if (a >= 0 && b >= 0 && i >= Math.min(a, b) && i <= Math.max(a, b)) return true;
    } else if (part === position) return true;
  }
  return false;
}

const durationMs = (d?: string) => {
  const m = d?.match(/^(\d+):(\d{2})(?::(\d{2}))?$/);
  if (!m) return undefined;
  return m[3] ? (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000 : (Number(m[1]) * 60 + Number(m[2])) * 1000;
};

const discogsCredit = (artists: any[] = []): MBCredit[] =>
  artists.map((a, i) => ({
    name: cleanDiscogsName(a.anv || a.name),
    joinphrase: i < artists.length - 1 ? (a.join?.trim() === ',' ? ', ' : a.join ? ` ${a.join.trim()} ` : ' & ') : '',
    artist: { id: `discogs:${a.id}`, name: cleanDiscogsName(a.name) },
  }));

/** Observations for the tracks of one Discogs release where one of `ids` is credited. */
export function discogsObservations(rel: any, ids: Set<number>): Observation[] {
  const tracks = (rel.tracklist ?? []).filter((t: any) => (t.type_ ?? 'track') === 'track' && t.title);
  const positions = tracks.map((t: any) => t.position as string);
  const release: Release = {
    id: `discogs:${rel.id}`,
    title: rel.title,
    date: rel.released && rel.released !== '0' ? rel.released.replace(/-00/g, '') : rel.year ? String(rel.year) : undefined,
    type: (rel.formats ?? []).some((f: any) => (f.descriptions ?? []).includes('Single')) ? 'Single' : 'Album',
    secondary: (rel.formats ?? []).some((f: any) => (f.descriptions ?? []).includes('Compilation')) ? ['Compilation'] : [],
    status: 'Official',
    artist: discogsCredit(rel.artists).map((c) => c.name + c.joinphrase).join(''),
  };
  const url = rel.uri ?? `https://www.discogs.com/release/${rel.id}`;
  const out: Observation[] = [];
  for (const t of tracks) {
    const credits: { role: Role; label: string; detail: string; scope: 'track' | 'release'; as?: string }[] = [];
    for (const x of t.extraartists ?? []) {
      if (!ids.has(x.id)) continue;
      for (const raw of String(x.role ?? '').split(',')) {
        const m = discogsRole(raw);
        if (m) credits.push({ ...m, detail: `${raw.trim()} (en Discogs)`, scope: 'track', as: x.anv || undefined });
      }
    }
    for (const x of rel.extraartists ?? []) {
      if (!ids.has(x.id) || !tracksInclude(x.tracks, t.position, positions)) continue;
      for (const raw of String(x.role ?? '').split(',')) {
        const m = discogsRole(raw);
        if (m) credits.push({ ...m, detail: `${raw.trim()} (en Discogs)`, scope: x.tracks?.trim() ? 'track' : 'release', as: x.anv || undefined });
      }
    }
    const artists = t.artists?.length ? t.artists : rel.artists ?? [];
    const credited = artists.find((a: any) => ids.has(a.id));
    if (credited) {
      const before = artists.slice(0, artists.indexOf(credited));
      const featured = before.some((a: any) => /feat|ft\.|with/i.test(a.join ?? ''));
      credits.push({ role: featured ? 'featured' : 'main', label: featured ? 'Featuring' : 'Artista principal', detail: 'Aparece en el crédito de la canción (en Discogs)', scope: 'track', as: credited.anv || undefined });
    }
    for (const c of credits) {
      out.push({
        recordingId: `discogs:${rel.id}:${t.position}`,
        title: t.title,
        lengthMs: durationMs(t.duration),
        isrcs: [],
        artistCredit: discogsCredit(artists),
        release,
        credit: {
          role: c.role,
          label: c.label,
          credited: true,
          evidence: { source: 'discogs', detail: c.detail, scope: c.scope, url, as: c.as ? cleanDiscogsName(c.as) : undefined },
        },
      });
    }
  }
  return out;
}

/** Observations for one Genius song where one of `ids` takes part. */
export function geniusObservations(song: any, ids: Set<number>): Observation[] {
  const primaries: any[] = song.primary_artists?.length ? song.primary_artists : song.primary_artist ? [song.primary_artist] : [];
  const featured: any[] = song.featured_artists ?? [];
  const credits: { role: Role; label: string; detail: string }[] = [];
  if (primaries.some((a) => ids.has(a.id))) credits.push({ role: 'main', label: 'Artista principal', detail: 'Artista principal (en Genius)' });
  if (featured.some((a) => ids.has(a.id))) credits.push({ role: 'featured', label: 'Featuring', detail: 'Artista invitado (en Genius)' });
  // A cover by someone else ("Open Arms" by Vitamin String Quartet) copies the writers and
  // producers of the original: they did not write or produce this version for anyone.
  const cover = (song.song_relationships ?? []).some((r: any) => r.relationship_type === 'cover_of' && r.songs?.length);
  if (!cover && (song.producer_artists ?? []).some((a: any) => ids.has(a.id))) credits.push({ role: 'production', label: 'Producción', detail: 'Productor (en Genius)' });
  if (!cover && (song.writer_artists ?? []).some((a: any) => ids.has(a.id))) credits.push({ role: 'writing', label: 'Autoría', detail: 'Compositor (en Genius)' });
  // Their voice only because the song samples or interpolates one of theirs ("WHERE I'M FROM
  // (Butterfly Effect)" uses "BUTTERFLY EFFECT"): they did not record anything for it.
  const ownSampled = (song.song_relationships ?? []).some(
    (r: any) => (r.relationship_type === 'samples' || r.relationship_type === 'interpolates') &&
      (r.songs ?? []).some((x: any) => [x.primary_artist, ...(x.primary_artists ?? []), ...(x.featured_artists ?? [])].some((a: any) => a && ids.has(a.id))),
  );
  for (const p of song.custom_performances ?? []) {
    if (ownSampled) break;
    if (!(p.artists ?? []).some((a: any) => ids.has(a.id))) continue;
    const m = discogsRole(p.label ?? '');
    if (m && m.role !== 'writing' && m.role !== 'production') credits.push({ ...m, detail: `${p.label} (en Genius)` });
  }
  if (!credits.length) return [];
  const artistCredit: MBCredit[] = [
    ...primaries.map((a, i) => ({ name: a.name, joinphrase: i < primaries.length - 1 ? ' & ' : featured.length ? ' feat. ' : '', artist: { id: `genius:${a.id}`, name: a.name } })),
    ...featured.map((a, i) => ({ name: a.name, joinphrase: i < featured.length - 1 ? ', ' : '', artist: { id: `genius:${a.id}`, name: a.name } })),
  ];
  const date = song.release_date ?? undefined;
  const release: Release | undefined = song.album
    ? { id: `genius-album:${song.album.id}`, title: song.album.name, date, type: 'Album', secondary: [], status: 'Official', artist: song.album.artist?.name }
    : undefined;
  // Genius lists the official Spotify track and YouTube video of the song.
  const links: PlatformLinks = {};
  for (const m of song.media ?? []) {
    if (m.provider === 'spotify' && /open\.spotify\.com\/track\//.test(m.url ?? '')) links.spotify = m.url;
    const yt = String(m.url ?? '').match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{11})/);
    if (m.provider === 'youtube' && yt) links.youtube = `https://music.youtube.com/watch?v=${yt[1]}`;
  }
  return credits.map((c) => ({
    recordingId: `genius:${song.id}`,
    links: Object.keys(links).length ? links : undefined,
    title: song.title,
    lengthMs: undefined,
    isrcs: [],
    artistCredit,
    release,
    credit: { role: c.role, label: c.label, credited: true, evidence: { source: 'genius', detail: c.detail, scope: 'track', url: song.url } },
  }));
}
