import { confidenceAtLeast, isProperRelease } from './merge';
import { fold } from './normalize';
import type { Confidence, Platform, Role, Song } from './types';

/** The simple view the user picks with one tap. */
export type View = 'all' | 'main' | 'featured' | 'production' | 'writing' | 'more' | 'band';

export const VIEWS: { id: View; label: string; roles: Role[]; hint: string }[] = [
  { id: 'all', label: 'Todo', roles: ['main', 'featured', 'vocals', 'group', 'production', 'writing', 'remix', 'engineering', 'instrument'], hint: 'Todas sus contribuciones' },
  { id: 'main', label: 'Suyas', roles: ['main'], hint: 'Canciones donde es artista principal' },
  { id: 'featured', label: 'Colaboraciones', roles: ['featured', 'vocals'], hint: 'Featurings y voces en canciones de otros' },
  { id: 'production', label: 'Producción', roles: ['production'], hint: 'Canciones que produjo' },
  { id: 'writing', label: 'Composición', roles: ['writing'], hint: 'Canciones que escribió o compuso' },
  { id: 'more', label: 'Otros créditos', roles: ['group', 'remix', 'engineering', 'instrument'], hint: 'Solo mezcla, instrumentos, remixes o con su grupo' },
  // Not in "All": a band's song with no proof the artist is on it is only shown when asked for.
  { id: 'band', label: 'Sus grupos', roles: ['band'], hint: 'Canciones de sus grupos en las que no consta que participe' },
];

export type Sort = 'newest' | 'oldest' | 'title';

export interface Filters {
  view: View;
  query: string;
  sort: Sort;
  /** Show live versions, remixes and other alternate versions. */
  versions: boolean;
  minConfidence: Confidence;
}

export const DEFAULT_FILTERS: Filters = { view: 'all', query: '', sort: 'newest', versions: true, minConfidence: 'low' };

const MAIN_ROLES: Role[] = ['main', 'featured', 'vocals', 'production', 'writing'];
const OTHER_ROLES: Role[] = ['group', 'remix', 'engineering', 'instrument'];

export function songMatches(s: Song, f: Filters, roles = VIEWS.find((v) => v.id === f.view)!.roles): boolean {
  // "Other credits" only holds songs where that is all the artist did: a song of their own
  // that they also mixed already belongs to its own tab.
  const credits = s.credits.some((c) => MAIN_ROLES.includes(c.role)) ? s.credits.filter((c) => !OTHER_ROLES.includes(c.role)) : s.credits;
  // An instrumental version has no one singing: it does not count as a song where the artist
  // sings or features (Page's "I'm Still Fly (feat. Drake) [Instrumental]"), only for what they
  // did behind it (production, writing…).
  const instrumental = /instrumental/i.test(s.version ?? '');
  const sings = (r: string) => r === 'main' || r === 'featured' || r === 'vocals';
  if (!credits.some((c) => roles.includes(c.role) && !(instrumental && sings(c.role)) && confidenceAtLeast(c.confidence, f.minConfidence))) return false;
  // This is a tool to build streaming playlists: songs that are not on any platform never show.
  if (!s.onStreaming) return false;
  if (!f.versions && (s.version || s.flags.live)) return false;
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

export function applyFilters(songs: Song[], f: Filters): Song[] {
  return sortSongs(songs.filter((s) => songMatches(s, f)), f.sort);
}

export function countByView(songs: Song[], f: Filters): Record<View, number> {
  const out = {} as Record<View, number>;
  for (const v of VIEWS) out[v.id] = songs.filter((s) => songMatches(s, { ...f, query: '' }, v.roles)).length;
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
