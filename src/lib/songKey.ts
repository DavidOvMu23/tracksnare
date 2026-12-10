import { key } from './normalize.ts';
import type { Song } from './types.ts';

/**
 * Which recordings are the same song: the studio original, its live version, its instrumental,
 * a re-recording ("Amor castúo", "… [En directo]", "… (versión 2004)") and a copy on a
 * compilation. Same title (without the parts in brackets) by the same main artist, except two
 * studio originals of clearly different length: two songs that share a title ("Intro" on two
 * records). No other imports: the server counts shared searches with it too.
 */
export type Recording = Pick<Song, 'title' | 'baseTitle' | 'mainArtists' | 'artistCredit' | 'version' | 'flags' | 'durationMs' | 'date' | 'album'>;

/** Title (without the parts in brackets) and main artist. */
export function songKey(s: Pick<Song, 'title' | 'baseTitle' | 'mainArtists' | 'artistCredit'>): string {
  const title = s.baseTitle || s.title;
  const bare = key(title.replace(/\s*[([][^)\]]*[)\]]/g, ' ')) || key(title);
  return `${bare}|${key(s.mainArtists[0] ?? s.artistCredit)}`;
}

const BRACKETS = /[([][^)\]]*[)\]]/g;
/** Words in brackets that mark another take of a song ("(Directo Desde Madrid, WiZink Center)"). */
const TAKE = /\b(directo|en vivo|live|concierto|unplugged|ac[uú]stic[ao]?|acoustic|demo|fragmento|maqueta|remaster(izad[ao])?|versi[oó]n|edit|remix|mix|instrumental)\b/i;
const LIVE = /\b(directo|en vivo|live|concierto|unplugged)\b/i;
const LIVE_ALBUM = /\b(en directo|directo|en vivo|live at|live from|live in|en concierto|unplugged)\b/i;

/** The parts in brackets of the title (a song's own subtitle has none of the TAKE words). */
const extras = (s: Recording) => (s.title.match(BRACKETS) ?? []).join(' ');

/** A live recording, also when only its title or album says so. */
export const isLive = (s: Recording) => s.flags.live || LIVE.test(extras(s)) || LIVE_ALBUM.test(s.album?.title ?? '');

/** Not the studio original: live, instrumental, remix, re-recording, fragment, demo… */
export const isTake = (s: Recording) => !!s.version || isLive(s) || TAKE.test(extras(s));

/** How far a recording is from the original (lower is closer): studio, own record, official. */
export const farness = (s: Recording) =>
  (isLive(s) ? 4 : 0) + (isTake(s) ? 2 : 0) + (s.flags.compilationOnly ? 1 : 0) + (s.flags.unofficial ? 1 : 0);

const day = (d?: string) => (d ? (d.length === 4 ? `${d}-12-31` : d.length === 7 ? `${d}-31` : d) : '9999');

/** Two studio originals more than this apart are two songs. */
const SAME_SONG_MS = 30_000;

/** The song each recording is (same id = same song), within `songs`. */
export function songIds<T extends Recording>(songs: T[]): Map<T, string> {
  const byKey = new Map<string, T[]>();
  for (const s of songs) {
    const k = songKey(s);
    const l = byKey.get(k);
    if (l) l.push(s);
    else byKey.set(k, [s]);
  }
  const out = new Map<T, string>();
  for (const [k, list] of byKey) {
    if (list.length === 1) {
      out.set(list[0], k);
      continue;
    }
    // Studio originals, earliest first: one song per length.
    const originals = list.filter((s) => !isTake(s)).sort((a, b) => day(a.date).localeCompare(day(b.date)));
    const lengths: { ms?: number; id: string }[] = [];
    for (const o of originals) {
      let c = lengths.find((x) => x.ms == null || o.durationMs == null || Math.abs(x.ms - o.durationMs) <= SAME_SONG_MS);
      if (!c) lengths.push((c = { ms: o.durationMs, id: `${k}#${lengths.length}` }));
      else if (c.ms == null) c.ms = o.durationMs;
      out.set(o, c.id);
    }
    // Other takes go with the first (earliest) original: which one they were is not known.
    for (const s of list) if (!out.has(s)) out.set(s, lengths[0]?.id ?? k);
  }
  return out;
}

/** How many different songs `songs` holds. */
export const songTotal = (songs: Recording[]) => new Set(songIds(songs).values()).size;
