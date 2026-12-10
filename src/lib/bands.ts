/**
 * An artist with some of their bands = the artist's own search + each band's own search.
 *
 * Every piece is a search of one artist, saved and shared under that artist alone: a search of
 * Robe is reused by whoever adds Extremoduro to it (only Extremoduro is searched then), and a
 * search of Robe with Extremoduro gives a search of Robe alone to whoever wants just that.
 */
import { bandOnly, type Credit, type ResearchResult, type Song } from './types';

/** Starts the note about the group songs left out: research.ts's, or combine's. */
const LEFT_OUT = /^(Se han dejado fuera \d+|No se incluyen las) canciones de /;

/** The note about the group songs left out, naming only the bands not added (`added`). */
function groupNote(r: ResearchResult, added: Set<string>): string[] {
  const notes = r.notes.filter((n) => !LEFT_OUT.test(n));
  if (!r.notes.some((n) => LEFT_OUT.test(n))) return notes;
  const rest = r.artist.identities.filter((i) => i.kind === 'group' && !added.has(i.id)).map((i) => i.name);
  if (rest.length) notes.push(`No se incluyen las canciones de ${rest.join(', ')} en las que no consta que ${r.artist.name} participe (ser miembro del grupo no significa cantar en todas sus canciones).`);
  return notes;
}

/** The artist's own part of a search: without the songs of their bands. */
export function artistOnly(r: ResearchResult): ResearchResult {
  if (!r.bands?.length && !r.songs.some(bandOnly)) return r;
  return { ...r, songs: r.songs.filter((s) => !bandOnly(s)), bands: [], notes: r.bands?.length ? groupNote(r, new Set()) : r.notes };
}

/** The songs a band sings (main or featured) in its own search, as band songs of the artist. */
export function bandSongs(band: ResearchResult): Song[] {
  return band.songs
    .filter((s) => s.roles.includes('main') || s.roles.includes('featured'))
    .map((s) => {
      const credit: Credit = {
        role: 'band',
        label: 'Canción de su grupo',
        credited: false,
        evidence: [{ source: 'musicbrainz', detail: 'Canción de su grupo', as: band.artist.name, scope: 'track' }],
        confidence: 'low',
      };
      return { ...s, credits: [credit], roles: ['band'], confidence: 'low' };
    });
}

/**
 * The artist's search with the songs of the given bands' searches. A band song the artist is
 * already on (found by their own search) stays theirs, once.
 */
export function combine(artist: ResearchResult, bands: ResearchResult[]): ResearchResult {
  const own = artistOnly(artist);
  if (!bands.length) return own;
  const seen = { ids: new Set<string>(), recordings: new Set<string>(), isrcs: new Set<string>(), apple: new Set<string>() };
  const known = (s: Song) =>
    seen.ids.has(s.id) || s.recordingIds.some((x) => seen.recordings.has(x)) || s.isrcs.some((x) => seen.isrcs.has(x)) || (!!s.apple?.url && seen.apple.has(s.apple.url));
  const add = (s: Song) => {
    seen.ids.add(s.id);
    s.recordingIds.forEach((x) => seen.recordings.add(x));
    s.isrcs.forEach((x) => seen.isrcs.add(x));
    if (s.apple?.url) seen.apple.add(s.apple.url);
  };
  own.songs.forEach(add);
  const extra: Song[] = [];
  for (const b of bands) {
    for (const s of bandSongs(b)) {
      if (known(s)) continue;
      add(s);
      extra.push(s);
    }
  }
  const ids = new Set(bands.map((b) => b.artist.mbid));
  return { ...own, songs: [...own.songs, ...extra], notes: groupNote(own, ids), bands: [...ids] };
}
