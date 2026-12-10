/**
 * Searches shared between visitors. When a visitor's search finishes, its result is uploaded
 * (server/shared.ts keeps it in Cloudflare KV), and whoever opens that artist later can use it
 * instead of searching: at once when it is under a week old, or after asking when it is older.
 *
 * Anyone can upload, so nothing uploaded is trusted: `sanitizeResult` rebuilds a result field by
 * field (known fields only, bounded text and lists, links only to known https hosts). It runs on
 * the server before saving and again in the browser after downloading.
 */
import { songTotal } from './songKey.ts';
import type { ArtistInfo, Credit, Depth, Evidence, Identity, Platform, PlatformLinks, Release, ResearchResult, Role, Song, Source } from './types.ts';

/** A search older than this is offered, not used straight away (same week as saved searches). */
export const SHARED_FRESH_MS = 7 * 24 * 60 * 60 * 1000;

/** What the home page lists of each recently shared search. */
export interface SharedSummary {
  mbid: string;
  name: string;
  songs: number;
  depth: Depth;
  finishedAt: number;
  /** SHARED_COUNT of `songs` (missing: counted the old way, recounted on the next read). */
  counted?: number;
}

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isMbid = (x: unknown): x is string => typeof x === 'string' && MBID.test(x);

const ROLES: Role[] = ['main', 'featured', 'vocals', 'production', 'writing', 'engineering', 'instrument', 'remix', 'group', 'band'];
const SOURCES: Source[] = ['musicbrainz', 'deezer', 'discogs', 'genius', 'apple'];
const PLATFORMS: Platform[] = ['spotify', 'apple', 'youtube', 'deezer', 'amazon', 'tidal'];
const KINDS: Identity['kind'][] = ['main', 'alias', 'person', 'group'];

// Links shown or opened by the page: only these hosts, only https.
const HOSTS = [
  /^(music|itunes|geo\.music|embed\.music)\.apple\.com$/,
  /(^|\.)mzstatic\.com$/, // Apple Music covers
  /^audio-ssl\.itunes\.apple\.com$/, // previews
  /^(www\.)?musicbrainz\.org$/,
  /^coverartarchive\.org$/,
  /^(archive\.org|.*\.archive\.org)$/, // where the Cover Art Archive redirects
  /^(www\.)?genius\.com$/,
  /^(www\.)?discogs\.com$/,
  /^open\.spotify\.com$/,
  /^(www\.|music\.)?youtube\.com$/,
  /^youtu\.be$/,
  /^(www\.)?deezer\.com$/,
  /^music\.amazon\.[a-z.]+$/,
  /^(listen\.)?tidal\.com$/,
  /^(upload|commons)\.wikimedia\.org$/,
  /^(www\.)?wikidata\.org$/,
];

const str = (x: unknown, max = 300): string | undefined =>
  typeof x === 'string' && x.trim() ? x.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : undefined;
const num = (x: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): number | undefined =>
  typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max ? x : undefined;
const bool = (x: unknown) => (x === true ? true : undefined);
const oneOf = <T extends string>(x: unknown, list: readonly T[]): T | undefined => (list.includes(x as T) ? (x as T) : undefined);
const list = <T>(x: unknown, max: number, each: (v: unknown) => T | undefined): T[] =>
  Array.isArray(x) ? x.slice(0, max).map(each).filter((v): v is T => v !== undefined) : [];
const strs = (x: unknown, max: number, len = 300) => list(x, max, (v) => str(v, len));
const obj = (x: unknown): Record<string, unknown> | undefined => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined);
const date = (x: unknown) => {
  const s = str(x, 10);
  return s && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(s) ? s : undefined;
};

/** A link the page may show: https, to a known host. */
export function safeUrl(x: unknown): string | undefined {
  const s = str(x, 1000);
  if (!s) return;
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && !u.username && !u.password && HOSTS.some((re) => re.test(u.hostname)) ? u.toString() : undefined;
  } catch {
    return;
  }
}

function links(x: unknown): PlatformLinks | undefined {
  const o = obj(x);
  if (!o) return;
  const out: PlatformLinks = {};
  for (const p of PLATFORMS) {
    const u = safeUrl(o[p]);
    if (u) out[p] = u;
  }
  return Object.keys(out).length ? out : undefined;
}

function release(x: unknown): Release | undefined {
  const o = obj(x);
  const id = str(o?.id, 200);
  const title = str(o?.title);
  if (!o || !id || !title) return;
  return {
    id,
    groupId: str(o.groupId, 100),
    title,
    date: date(o.date),
    type: str(o.type, 40),
    secondary: strs(o.secondary, 10, 40),
    status: str(o.status, 40),
    artist: str(o.artist),
    links: links(o.links),
    barcode: typeof o.barcode === 'string' && /^\d{8,14}$/.test(o.barcode) ? o.barcode : undefined,
  };
}

function evidence(x: unknown): Evidence | undefined {
  const o = obj(x);
  const source = oneOf(o?.source, SOURCES);
  const detail = str(o?.detail);
  const scope = oneOf(o?.scope, ['track', 'release', 'work'] as const);
  // Discogs' terms: none of its data kept more than 6 hours, so none is shared.
  if (!o || !source || source === 'discogs' || !detail || !scope) return;
  return { source, detail, as: str(o.as), scope, url: safeUrl(o.url) };
}

function credit(x: unknown): Credit | undefined {
  const o = obj(x);
  const role = oneOf(o?.role, ROLES);
  const label = str(o?.label, 120);
  const ev = list(o?.evidence, 20, evidence);
  const confidence = oneOf(o?.confidence, ['high', 'medium', 'low'] as const);
  if (!o || !role || !label || !ev.length || !confidence) return;
  return { role, label, credited: o.credited === true, evidence: ev, confidence };
}

function apple(x: unknown): Song['apple'] {
  const o = obj(x);
  const url = safeUrl(o?.url);
  if (!o || !url) return;
  const c = obj(o.clean);
  const cleanUrl = safeUrl(c?.url);
  return {
    url,
    date: str(o.date, 30),
    preview: safeUrl(o.preview),
    title: str(o.title),
    artist: str(o.artist),
    album: str(o.album),
    clean: c && cleanUrl ? { url: cleanUrl, title: str(c.title) ?? '', artist: str(c.artist) ?? '', album: str(c.album) ?? '' } : undefined,
    cleanOnly: bool(o.cleanOnly),
    explicit: bool(o.explicit),
  };
}

function song(x: unknown): Song | undefined {
  const o = obj(x);
  const id = str(o?.id, 200);
  const title = str(o?.title);
  const credits = list(o?.credits, 20, credit);
  if (!o || !id || !title || !credits.length) return;
  const roles = [...new Set(credits.map((c) => c.role))];
  const f = obj(o.flags) ?? {};
  const d = date(o.date);
  return {
    id,
    title,
    baseTitle: str(o.baseTitle) ?? title,
    version: str(o.version, 120),
    artistCredit: str(o.artistCredit, 500) ?? '',
    mainArtists: strs(o.mainArtists, 20),
    featuredArtists: strs(o.featuredArtists, 30),
    durationMs: num(o.durationMs, 0, 24 * 3600 * 1000),
    date: d,
    year: d ? Number(d.slice(0, 4)) : undefined,
    album: release(o.album),
    releases: list(o.releases, 40, release),
    isrcs: strs(o.isrcs, 20, 15).filter((i) => /^[A-Z0-9]{12}$/i.test(i)),
    originalIsrc: typeof o.originalIsrc === 'string' && /^[A-Z0-9]{12}$/i.test(o.originalIsrc) ? o.originalIsrc : undefined,
    recordingIds: strs(o.recordingIds, 40, 200),
    credits,
    roles,
    confidence: credits.some((c) => c.confidence === 'high') ? 'high' : credits.some((c) => c.confidence === 'medium') ? 'medium' : 'low',
    sources: [...new Set(credits.flatMap((c) => c.evidence.map((e) => e.source)))],
    onStreaming: o.onStreaming === true,
    trackLinks: links(o.trackLinks),
    // Deezer's terms: its answers are not kept, so its link and copies are not shared.
    apple: apple(o.apple),
    coverUrl: safeUrl(o.coverUrl),
    flags: { live: f.live === true, soundtrack: f.soundtrack === true, mixtape: f.mixtape === true, unofficial: f.unofficial === true, compilationOnly: f.compilationOnly === true },
  };
}

function artist(x: unknown, mbid: string): ArtistInfo | undefined {
  const o = obj(x);
  const name = str(o?.name);
  if (!o || o.mbid !== mbid || !name) return;
  const ls = obj(o.lifeSpan);
  const l = obj(o.links) ?? {};
  return {
    mbid,
    name,
    disambiguation: str(o.disambiguation),
    country: str(o.country, 80),
    type: str(o.type, 40),
    lifeSpan: ls ? { begin: date(ls.begin), end: date(ls.end), ended: bool(ls.ended) } : undefined,
    aliases: strs(o.aliases, 40),
    identities: list(o.identities, 40, (v) => {
      const i = obj(v);
      const kind = oneOf(i?.kind, KINDS);
      const name = str(i?.name);
      return i && isMbid(i.id) && kind && name ? { id: i.id, name, kind, note: str(i.note, 80) ?? '' } : undefined;
    }),
    links: { spotify: safeUrl(l.spotify), apple: safeUrl(l.apple), wikidata: safeUrl(l.wikidata), youtube: safeUrl(l.youtube), deezer: typeof l.deezer === 'string' && /^\d{1,15}$/.test(l.deezer) ? l.deezer : undefined },
    image: safeUrl(o.image),
  };
}

/**
 * A clean copy of an uploaded result for artist `mbid`, or null if it is not one. Known fields
 * only; Deezer and Discogs data left out (their terms); timing and other developer data left out.
 */
export function sanitizeResult(raw: unknown, mbid: string, maxVersion: number): ResearchResult | null {
  const o = obj(raw);
  if (!o || !isMbid(mbid)) return null;
  const version = num(o.version, 23, maxVersion);
  const a = artist(o.artist, mbid);
  if (!version || !a || !Array.isArray(o.songs)) return null;
  const songs = list(o.songs, 20000, song);
  const c = obj(o.configured);
  return {
    artist: a,
    songs,
    finishedAt: num(o.finishedAt),
    depth: oneOf(o.depth, ['quick', 'deep'] as const) ?? 'deep',
    notes: strs(o.notes, 30, 600),
    sources: list(o.sources, 5, (v) => oneOf(v, SOURCES)).filter((s) => s !== 'discogs'),
    configured: { genius: c?.genius === true, discogs: false },
    checked: list(o.checked, 6, (v) => oneOf(v, PLATFORMS)),
    cleanChecked: bool(o.cleanChecked),
    linksResolved: bool(o.linksResolved),
    bands: list(o.bands, 20, (v) => (isMbid(v) ? v : undefined)),
    version,
  };
}

/** Songs on Apple Music where the artist is heard, each once (as the artist page's "All" counts them). */
/** Raise it whenever countShown counts otherwise (or songKey groups otherwise): the server recounts its list. */
export const SHARED_COUNT = 3;
const HEARD: Role[] = ['main', 'featured', 'vocals', 'group'];
export const countShown = (r: ResearchResult) => songTotal(r.songs.filter((s) => s.onStreaming && s.apple && s.roles.some((x) => HEARD.includes(x))));
