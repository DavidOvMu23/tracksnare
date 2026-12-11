/** Text helpers shared by the research engine and its tests. */

/** Lowercase, no accents, unified quotes/dashes, single spaces. */
export function fold(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’‘`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐‑‒–—―]/g, '-')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Key for comparing names/titles: letters and digits only ("$" kept: A$AP). */
export function key(s: string): string {
  return fold(s).replace(/&/g, ' and ').replace(/[^a-z0-9$]+/g, '');
}

/**
 * Same title, also when Apple Music writes it censored: "P**a" is Extremoduro's "Puta" (each *
 * stands for one letter or digit).
 */
export function sameTitle(written: string, title: string): boolean {
  if (key(written) === key(title)) return true;
  if (!written.includes('*')) return false;
  const letters = (x: string) => fold(x).replace(/[^a-z0-9*]+/g, '');
  return new RegExp(`^${letters(written).replace(/\*/g, '[a-z0-9]')}$`).test(letters(title));
}

/**
 * Two keys one letter apart (added, missing or changed), not a digit ("Parte 1", "Parte 2"):
 * Apple Music's typos ("Jugete de Amor" for "Juguete de Amor"). Only short of a match: callers
 * also check the length of the recording.
 */
export function oneTypo(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < a.length - i && j < b.length - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const da = a.slice(i, a.length - j);
  const db = b.slice(i, b.length - j);
  return da.length <= 1 && db.length <= 1 && !/[0-9]/.test(da + db);
}

/**
 * Whether a credit ("Robe & Extremoduro", "J.I.D", "Travis Scott, Drake") names the artist whose
 * `key` is `nameKey`: whole words of it, never part of a word ("Robe" is not in "Roberto Carlos",
 * nor "Eve" in "Steve Aoki").
 */
export function namedIn(credit: string, nameKey: string): boolean {
  if (!nameKey) return false;
  const words = fold(credit).replace(/&/g, ' and ').split(/[^a-z0-9$]+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    let joined = '';
    for (let j = i; j < words.length && joined.length < nameKey.length; j++) {
      joined += words[j];
      if (joined === nameKey) return true;
    }
  }
  return false;
}

/** Like `key` for names, but names in other scripts (トラヴィス・スコット) are kept instead of emptied. */
export function nameId(s: string): string {
  return key(s) || s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu, '');
}

const FEAT_BRACKET = /\s*[([]\s*(?:feat\.?|ft\.?|featuring|with)\s+([^)\]]+)[)\]]\s*/i;
const FEAT_TAIL = /\s+(?:feat\.?|ft\.?|featuring)\s+(.+)$/i;

/** Version tags that make a different recording. Remaster/clean/explicit do not. */
const VERSION_TAGS: [RegExp, string][] = [
  [/\b(?:re)?mix\b|\bremixed\b|\brework\b|\bflip\b|\bbootleg mix\b/, 'Remix'],
  [/\blive\b|\ben directo\b|\ben vivo\b|\bunplugged\b/, 'En directo'],
  [/\bacoustic\b|\bacustic[oa]\b/, 'Acústica'],
  [/\binstrumental\b/, 'Instrumental'],
  [/\ba ?cappella\b|\bacapella\b/, 'A cappella'],
  [/\bsped ?up\b|\bspeed ?up\b/, 'Sped up'],
  [/\bslowed\b|\breverb\b|\bchopped\b|\bscrewed\b/, 'Slowed'],
  [/\bradio edit\b|\bradio version\b/, 'Radio edit'],
  [/\bextended\b|\bclub mix\b/, 'Extendida'],
  [/\bdemo\b/, 'Demo'],
  [/\bfreestyle\b/, 'Freestyle'],
  [/\btaylor'?s version\b/, "Taylor's Version"],
  [/\bversion\b|\bversión\b|\bversao\b/, 'Versión'],
];
const IGNORED = /\b(?:remaster(?:ed)?(?: \d{4})?|\d{4} remaster|clean|explicit|dirty|album version|single version|original version|original mix|mono|stereo|bonus track|deluxe)\b/;

export interface ParsedTitle {
  base: string;
  baseKey: string;
  /** Featured names written in the title. */
  featured: string[];
  /** Version label ("Remix", "En directo"…), undefined = original. */
  version?: string;
}

export function parseTitle(title: string): ParsedTitle {
  let t = title;
  const featured: string[] = [];
  for (const re of [FEAT_BRACKET, FEAT_TAIL]) {
    const m = t.match(re);
    if (m) {
      featured.push(...splitNames(m[1]));
      t = t.replace(m[0], ' ');
    }
  }
  const versions = new Set<string>();
  // Bracketed parts and " - suffix" parts are candidates for version info.
  const parts: string[] = [];
  t = t.replace(/[([]([^)\]]*)[)\]]/g, (_, inner: string) => {
    parts.push(inner);
    return ' ';
  });
  const dash = t.match(/\s[-–—]\s(.+)$/);
  if (dash) {
    parts.push(dash[1]);
    t = t.slice(0, dash.index);
  }
  for (const p of parts) {
    const f = fold(p).replace(IGNORED, ' ');
    const tag = VERSION_TAGS.find(([re]) => re.test(f));
    if (tag) versions.add(tag[1]);
  }
  const base = t.replace(/\s+/g, ' ').trim() || title.trim();
  return { base, baseKey: key(base), featured, version: versions.size ? [...versions].sort().join(' · ') : undefined };
}

/** "A, B & C" / "A x B" / "A and B" → [A, B, C]. Keeps "Tyler, The Creator" together. */
export function splitNames(s: string): string[] {
  const protectedNames = ['tyler, the creator', 'earth, wind & fire', 'crosby, stills, nash & young', 'simon & garfunkel', 'hall & oates'];
  let work = s;
  const kept: string[] = [];
  for (const n of protectedNames) {
    const i = fold(work).indexOf(n);
    if (i >= 0) {
      kept.push(work.slice(i, i + n.length));
      work = work.slice(0, i) + work.slice(i + n.length);
    }
  }
  return [
    ...kept,
    ...work
      .split(/\s*(?:,|&|\band\b|\bx\b|\by\b|\bfeat\.?|\bft\.?|\bwith\b|\/)\s*/i)
      .map((x) => x.trim())
      .filter(Boolean),
  ];
}

/** True for karaoke/tribute/cover-band style releases that only imitate the artist. */
export function isImitation(...texts: (string | undefined)[]): boolean {
  const t = fold(texts.filter(Boolean).join(' '));
  return /karaoke|made famous by|in the style of|originally performed|tribute to|as made famous|backing track|lullaby renditions|8-bit|piano tribute|instrumental tribute/.test(t);
}

export function yearOf(date?: string): number | undefined {
  const y = date ? Number(date.slice(0, 4)) : NaN;
  return Number.isFinite(y) && y > 1800 ? y : undefined;
}

/** Earlier of two partial dates; a bare year counts as the end of that year. */
export function earlier(a?: string, b?: string): string | undefined {
  if (!a) return b;
  if (!b) return a;
  const pad = (d: string) => (d.length === 4 ? `${d}-12-31` : d.length === 7 ? `${d}-31` : d);
  return pad(a) <= pad(b) ? a : b;
}

export function durationsClose(a?: number, b?: number, tolMs = 5000): boolean {
  return !a || !b || Math.abs(a - b) <= tolMs;
}

export function formatDuration(ms?: number): string {
  if (!ms) return '';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** "Swimming (Deluxe) - Single" → key of "Swimming". */
export const albumKey = (name: string) => parseTitle(name.replace(/\s+-\s+(single|ep)$/i, '')).baseKey;
