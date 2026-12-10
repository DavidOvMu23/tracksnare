import { key, oneTypo, sameTitle } from './normalize.ts';
import type { Song } from './types.ts';

/**
 * Which recordings are the same song: the studio original, its live version, its instrumental,
 * a re-recording ("Amor castúo", "… [En directo]", "… (versión 2004)") and a copy on a
 * compilation. Same title (without the parts in brackets) by the same main artist, except two
 * studio originals of clearly different length: two songs that share a title ("Intro" on two
 * records). No other imports: the server counts shared searches with it too.
 */
export type Recording = Pick<Song, 'title' | 'baseTitle' | 'mainArtists' | 'artistCredit' | 'version' | 'flags' | 'durationMs' | 'date' | 'album'> & { apple?: { url: string } };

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
  joinSpellings(byKey);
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
  return oneTrackOneSong(out);
}

/**
 * Recordings that are the same Apple Music track are one song: a playlist can only have that
 * track once, so the page counts it once too (the count is what the playlist file holds).
 */
function oneTrackOneSong<T extends Recording>(ids: Map<T, string>): Map<T, string> {
  const parent = new Map<string, string>();
  const root = (k: string): string => {
    let r = k;
    while (parent.has(r)) r = parent.get(r)!;
    return r;
  };
  const byTrack = new Map<string, string>();
  for (const [s, id] of ids) {
    const url = s.apple?.url;
    if (!url) continue;
    const other = byTrack.get(url);
    if (!other) byTrack.set(url, id);
    else if (root(other) !== root(id)) parent.set(root(id), root(other));
  }
  if (!parent.size) return ids;
  return new Map([...ids].map(([s, id]) => [s, root(id)]));
}

const ARTICLE = /^\s*(el|la|los|las|lo|the|a|an)\s+/i;
/** The title without a leading article: "La Pedra" is "Pedrá". */
const noArticle = (t: string) => key(t.replace(ARTICLE, '')) || key(t);
/** The title with the subtitle in brackets but not the take: "Correcaminos (Estate al loro) [En Directo]". */
const withSubtitle = (t: string) => noArticle(t.replace(BRACKETS, (m) => (TAKE.test(m) ? ' ' : ` ${m.slice(1, -1)} `)));

/** Within this, two recordings of titles one letter apart are one song ("Sali", "Salir"). */
const SAME_TAKE_MS = 8_000;

/**
 * Joins the groups of one song spelt in two ways: Apple Music's typos ("Quemando Tus Recuerdo"),
 * a leading article ("La Pedra (Fragmento)", "Pedrá") or a subtitle only one of them keeps in
 * brackets ("Correcaminos (Estate al loro) [En Directo]", "Correcaminos ¡Estate al loro!").
 */
function joinSpellings<T extends Recording>(byKey: Map<string, T[]>) {
  const byArtist = new Map<string, string[]>();
  for (const k of byKey.keys()) {
    const artist = k.slice(k.lastIndexOf('|') + 1);
    byArtist.set(artist, [...(byArtist.get(artist) ?? []), k]);
  }
  const parent = new Map<string, string>();
  const root = (k: string): string => {
    let r = k;
    while (parent.has(r)) r = parent.get(r)!;
    return r;
  };
  const join = (a: string, b: string) => {
    const ra = root(a);
    const rb = root(b);
    if (ra === rb) return;
    // The group with more recordings keeps its key (the usual spelling).
    if (byKey.get(ra)!.length >= byKey.get(rb)!.length) parent.set(rb, ra);
    else parent.set(ra, rb);
  };
  for (const keys of byArtist.values()) {
    if (keys.length < 2) continue;
    const forms = keys.map((k) => {
      const list = byKey.get(k)!;
      const bare = new Set(list.map((s) => noArticle((s.baseTitle || s.title).replace(BRACKETS, ' '))));
      const full = new Set(list.map((s) => withSubtitle(s.title)));
      // As written, for Apple's censored titles ("P**a" is "Puta"; each * one letter).
      const written = new Set(list.map((s) => (s.baseTitle || s.title).replace(BRACKETS, ' ').trim()));
      return { k, list, bare, full, written };
    });
    const byForm = new Map<string, string>();
    for (const f of forms)
      for (const t of [...f.bare, ...f.full]) {
        if (!t) continue;
        const other = byForm.get(t);
        if (other) join(other, f.k);
        else byForm.set(t, f.k);
      }
    for (let x = 0; x < forms.length; x++)
      for (let y = x + 1; y < forms.length; y++) {
        const a = forms[x];
        const b = forms[y];
        if (root(a.k) === root(b.k)) continue;
        const censored = [...a.written].some((ta) => [...b.written].some((tb) => (ta.includes('*') && sameTitle(ta, tb)) || (tb.includes('*') && sameTitle(tb, ta))));
        const typo = censored || [...a.bare].some((ta) => [...b.bare].some((tb) => oneTypo(ta, tb)));
        if (!typo) continue;
        const near = a.list.some((sa) => b.list.some((sb) => sa.durationMs != null && sb.durationMs != null && Math.abs(sa.durationMs - sb.durationMs) <= SAME_TAKE_MS));
        if (near) join(a.k, b.k);
      }
  }
  for (const k of [...byKey.keys()]) {
    const r = root(k);
    if (r === k) continue;
    byKey.get(r)!.push(...byKey.get(k)!);
    byKey.delete(k);
  }
}

/** How many different songs `songs` holds. */
export const songTotal = (songs: Recording[]) => new Set(songIds(songs).values()).size;
