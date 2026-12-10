/**
 * An artist with some of their bands = the artist's own search + each band's own search.
 *
 * Every piece is a search of one artist, saved and shared under that artist alone: a search of
 * Robe is reused by whoever adds Extremoduro to it (only Extremoduro is searched then), and a
 * search of Robe with Extremoduro gives a search of Robe alone to whoever wants just that.
 */
import { songKey } from './songKey';
import { bandOnly, type Credit, type ResearchResult, type Role, type Song } from './types';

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

/** The artist's own part of a search: without the songs of their bands (nor what they added to theirs). */
export function artistOnly(r: ResearchResult): ResearchResult {
  if (!r.bands?.length && !r.songs.some((s) => s.roles.includes('band'))) return r;
  // Band songs whose other recording they sing on (the original of a 2004 re-recording) stay
  // theirs, as the search of the artist alone keeps them (merge.ts).
  const sung = new Set(r.songs.filter((s) => s.roles.includes('group') && s.roles.some((x) => x === 'main' || x === 'featured' || x === 'vocals' || x === 'instrument')).map(songKey));
  const asMember = (s: Song): Song => ({
    ...s,
    roles: ['group'],
    credits: s.credits.map((c) => ({ ...c, role: 'group' as Role, label: 'Otra grabación de una canción de su grupo en la que participa' })),
  });
  const songs = r.songs
    .filter((s) => !bandOnly(s) || sung.has(songKey(s)))
    .map((s) => (bandOnly(s) ? asMember(s) : s.roles.includes('band') ? { ...s, roles: s.roles.filter((x) => x !== 'band'), credits: s.credits.filter((c) => c.role !== 'band') } : s));
  return { ...r, songs, bands: [], notes: r.bands?.length ? groupNote(r, new Set()) : r.notes };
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

/** Roles where the artist is heard on the song: a band song adds nothing to those. */
const HEARD: Role[] = ['main', 'featured', 'vocals', 'group'];

/**
 * The same recording found by the artist's search and by a band's: the artist's copy stays, with
 * what the band's adds. A song they only wrote or produced (MusicBrainz does not say they sing
 * on it: Robe on Extremoduro's "Romperás") becomes a band song too, and the band's search may
 * have found it on Apple Music when the artist's did not ("Golfa").
 */
function withBandCopy(own: Song, band: Song): Song {
  const heard = own.roles.some((r) => HEARD.includes(r));
  return {
    ...own,
    apple: own.apple ?? band.apple,
    onStreaming: own.onStreaming || band.onStreaming,
    isrcs: [...new Set([...own.isrcs, ...band.isrcs])],
    ...(heard ? {} : { credits: [...own.credits, ...band.credits], roles: [...own.roles, 'band' as Role] }),
  };
}

/**
 * The artist's search with the songs of the given bands' searches. A band song the artist is
 * already on (found by their own search) stays theirs, once, with what the band's copy adds.
 */
export function combine(artist: ResearchResult, bands: ResearchResult[]): ResearchResult {
  const own = artistOnly(artist);
  if (!bands.length) return own;
  const songs = [...own.songs];
  // Where each recording is in `songs`: by id, recording, ISRC and Apple Music track.
  const where = new Map<string, number>();
  const keys = (s: Song) => [`id:${s.id}`, ...s.recordingIds.map((x) => `rec:${x}`), ...s.isrcs.map((x) => `isrc:${x}`), ...(s.apple?.url ? [`apple:${s.apple.url}`] : [])];
  const add = (s: Song, i: number) => keys(s).forEach((k) => !where.has(k) && where.set(k, i));
  songs.forEach(add);
  for (const b of bands) {
    for (const s of bandSongs(b)) {
      const i = keys(s).map((k) => where.get(k)).find((x) => x !== undefined);
      if (i !== undefined) {
        // Only the artist's own copy takes the band's (a band's copy found twice stays as it is).
        if (i < own.songs.length) songs[i] = withBandCopy(songs[i], s);
        add(songs[i], i);
        continue;
      }
      songs.push(s);
      add(s, songs.length - 1);
    }
  }
  const ids = new Set(bands.map((b) => b.artist.mbid));
  return { ...own, songs, notes: groupNote(own, ids), bands: [...ids] };
}

/**
 * A saved search with bands, joined again from the pieces saved in this browser (the artist's
 * and each band's): searches saved before a fix to how they are joined show it at once.
 * Unchanged when a piece is missing.
 */
export async function rejoined(r: ResearchResult, load: (mbid: string) => Promise<ResearchResult | undefined>): Promise<ResearchResult> {
  if (!r.bands?.length) return r;
  const parts = await Promise.all(r.bands.map((id) => load(id)));
  if (parts.some((p) => !p?.finishedAt)) return r;
  return { ...combine(r, parts.map((p) => artistOnly(p!))), finishedAt: r.finishedAt, depth: r.depth };
}
