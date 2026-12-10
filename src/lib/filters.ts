import { confidenceAtLeast, isProperRelease } from './merge';
import { fold } from './normalize';
import { farness, songIds, songKey, songTotal } from './songKey';

export { songKey, songIds, songTotal };
import type { Confidence, Platform, Role, Song } from './types';

/** The simple view the user picks with one tap. */
export type View = 'all' | 'main' | 'featured' | 'production' | 'writing' | 'more' | 'band';

export const VIEWS: { id: View; label: string; roles: Role[]; hint: string }[] = [
  // The songs where the artist is heard (theirs, collaborations, their bands' songs): the page's
  // count and the default playlist. What they only wrote, produced or mixed has its own tabs.
  { id: 'all', label: 'Todo', roles: ['main', 'featured', 'vocals', 'group', 'band'], hint: 'Todas las canciones en las que se le oye' },
  { id: 'main', label: 'Suyas', roles: ['main'], hint: 'Canciones donde es artista principal' },
  { id: 'featured', label: 'Colaboraciones', roles: ['featured', 'vocals'], hint: 'Featurings y voces en canciones de otros' },
  { id: 'production', label: 'Producción', roles: ['production'], hint: 'Canciones que produjo' },
  { id: 'writing', label: 'Composición', roles: ['writing'], hint: 'Canciones que escribió o compuso' },
  { id: 'more', label: 'Otros créditos', roles: ['group', 'remix', 'engineering', 'instrument'], hint: 'Solo mezcla, instrumentos, remixes o con su grupo' },
  // Their bands' songs: the ones they sing on as a member, and (bands added to the search) the rest.
  // Shown when there is any.
  { id: 'band', label: 'Sus grupos', roles: ['band', 'group'], hint: 'Canciones de los grupos que añadiste a la búsqueda' },
];

export type Sort = 'newest' | 'oldest' | 'title';

export interface Filters {
  view: View;
  query: string;
  sort: Sort;
  /**
   * Show every recording of a song (live, instrumental, remix, re-recording…). Off: each song
   * once, in its original recording (see `oneEach`).
   */
  versions: boolean;
  minConfidence: Confidence;
}

export const DEFAULT_FILTERS: Filters = { view: 'all', query: '', sort: 'newest', versions: false, minConfidence: 'low' };

const MAIN_ROLES: Role[] = ['main', 'featured', 'vocals', 'production', 'writing'];
const OTHER_ROLES: Role[] = ['group', 'remix', 'engineering', 'instrument'];

export function songMatches(s: Song, f: Filters, roles = VIEWS.find((v) => v.id === f.view)!.roles): boolean {
  // "Other credits" only holds songs where that is all the artist did: a song of their own
  // that they also mixed already belongs to its own tab.
  // Singing on a song of their own band is not a collaboration: it is the band's song
  // (Robe on Extremoduro's re-recordings, which MusicBrainz credits to him as vocals).
  const member = s.credits.some((c) => c.role === 'group');
  const own = member ? s.credits.map((c) => (c.role === 'vocals' ? { ...c, role: 'group' as Role } : c)) : s.credits;
  const credits = !roles.includes('band') && own.some((c) => MAIN_ROLES.includes(c.role)) ? own.filter((c) => !OTHER_ROLES.includes(c.role)) : own;
  // An instrumental version has no one singing: it does not count as a song where the artist
  // sings or features (Page's "I'm Still Fly (feat. Drake) [Instrumental]"), only for what they
  // did behind it (production, writing…).
  const instrumental = /instrumental/i.test(s.version ?? '');
  const sings = (r: string) => r === 'main' || r === 'featured' || r === 'vocals';
  if (!credits.some((c) => roles.includes(c.role) && !(instrumental && sings(c.role)) && confidenceAtLeast(c.confidence, f.minConfidence))) return false;
  // This is a tool to build streaming playlists: songs that are not on any platform never show.
  if (!s.onStreaming) return false;
  if (f.query) {
    const q = fold(f.query);
    const hay = fold(`${s.title} ${s.artistCredit} ${s.album?.title ?? ''} ${s.year ?? ''}`);
    if (!q.split(' ').every((w) => hay.includes(w))) return false;
  }
  return true;
}

const pad = (d?: string) => (d ? (d.length === 4 ? `${d}-12-31` : d.length === 7 ? `${d}-31` : d) : '');

export function sortSongs(songs: Song[], sort: Sort): Song[] {
  const out = [...songs];
  if (sort === 'title') return out.sort((a, b) => a.title.localeCompare(b.title, 'es'));
  // Undated songs always last.
  return out.sort((a, b) => {
    const da = pad(a.date);
    const db = pad(b.date);
    if (!da !== !db) return da ? -1 : 1;
    return sort === 'newest' ? db.localeCompare(da) : da.localeCompare(db);
  });
}

/** Each song once (see songKey.ts): its original recording, the earliest one when there are several. */
export function oneEach(songs: Song[]): Song[] {
  const ids = songIds(songs);
  const best = new Map<string, Song>();
  for (const s of songs) {
    const k = ids.get(s)!;
    const b = best.get(k);
    // The closest to the original; then one with its Apple Music track (what the playlist takes); then the oldest.
    const better = () => {
      if (farness(s) !== farness(b!)) return farness(s) < farness(b!);
      if (!!s.apple !== !!b!.apple) return !!s.apple;
      return !!pad(s.date) && (!pad(b!.date) || pad(s.date) < pad(b!.date));
    };
    if (!b || better()) best.set(k, s);
  }
  const keep = new Set(best.values());
  return songs.filter((s) => keep.has(s));
}

/** How many recordings the song of each recording has among `songs` (itself included). */
export function recordingsBySong(songs: Song[]): Map<Song, number> {
  const ids = songIds(songs);
  const n = new Map<string, number>();
  for (const id of ids.values()) n.set(id, (n.get(id) ?? 0) + 1);
  return new Map(songs.map((s) => [s, n.get(ids.get(s)!)!]));
}

export function applyFilters(songs: Song[], f: Filters): Song[] {
  const matched = songs.filter((s) => songMatches(s, f));
  return sortSongs(f.versions ? matched : oneEach(matched), f.sort);
}

/** What a song count means (the home page recounts entries saved with an older meaning). */
export const COUNT_VERSION = 7;

/** The number of songs shown for a search: each song once, as "All" counts them. */
export const shownCount = (songs: Song[]): number => countByView(songs, DEFAULT_FILTERS).all;

/**
 * While searching: the songs where the artist is heard found so far, confirmed on a platform
 * or not yet (counted like "All", so it never says more songs than the page will show).
 */
export const foundCount = (songs: Song[]): number => songTotal(songs.filter((s) => songMatches({ ...s, onStreaming: true }, DEFAULT_FILTERS)));

/** Every count of a search's songs on the visitor's platforms (the home page's list too). */
export const countOn = (r: { songs: Song[]; checked?: Platform[] }, mine: Platform[]): number =>
  shownCount(r.songs.filter((s) => onMyPlatforms(s, mine, r.checked)));

/** Songs per tab: always songs, never recordings (the versions switch only changes the list). */
export function countByView(songs: Song[], f: Filters): Record<View, number> {
  const out = {} as Record<View, number>;
  for (const v of VIEWS) out[v.id] = songTotal(songs.filter((s) => songMatches(s, { ...f, query: '' }, v.roles)));
  return out;
}

/**
 * Is the song on platform `p`?
 * - yes: verified (exact song found there, or a link from MusicBrainz/Genius).
 * - no: that platform's catalogue was checked and the song is not in it (Deezer, Apple Music).
 * - unknown: the platform cannot be checked for free (Spotify, YouTube Music, Amazon Music, Tidal).
 */
export function availability(s: Song, p: Platform, checked: Platform[] = []): 'yes' | 'no' | 'unknown' {
  // Apple Music: only the exact track found there (its link opens that song and its name is
  // known for the playlist file). A link from Genius or MusicBrainz alone is not enough: it can be
  // dead, from another country or the album page of a record where the song is spelled otherwise;
  // the search turns the good ones into an exact track (see research.ts).
  if (p === 'apple') return s.apple ? 'yes' : checked.includes(p) ? 'no' : 'unknown';
  if (s.trackLinks?.[p] || s.releases.some((r) => r.links?.[p] && isProperRelease(r)) || (p === 'deezer' && s.deezer)) return 'yes';
  return checked.includes(p) ? 'no' : 'unknown';
}

/** Platforms that can be checked song by song; the rest use Apple Music as reference. */
export const CHECKABLE: Platform[] = ['deezer', 'apple'];

/**
 * Only songs the visitor can add on the platforms they use: at least one of them has it.
 * For platforms that cannot be checked for free, a song counts when it is confirmed on
 * Apple Music (labels put the same catalogue on every service); this is said on the page.
 */
export function onMyPlatforms(s: Song, mine: Platform[], checked: Platform[] = []): boolean {
  if (!s.onStreaming) return false;
  if (!mine.length) return true;
  // Only confirmed songs, also while searching: nothing shown that cannot be opened there.
  if (mine.some((p) => availability(s, p, checked) === 'yes')) return true;
  return mine.some((p) => !CHECKABLE.includes(p)) && availability(s, 'apple', checked) === 'yes';
}
