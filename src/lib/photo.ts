/**
 * Artist photos from Wikimedia Commons, through the artist's Wikidata entry. The entry is found by
 * an exact identifier (the MusicBrainz ID, or Apple Music's artist ID), never by name, so never a
 * homonym. Free licences that require crediting the author: every photo comes with its author,
 * licence and file page, shown wherever the photo is.
 * These requests use only Wikimedia's APIs, so a photo never waits behind a MusicBrainz search.
 * (Deezer's API terms do not allow showing its artist pictures in another app.)
 */
import { fetchJson } from './http';

export interface Photo {
  url: string;
  /** "Author · Licence", plain text. */
  credit: string;
  /** Commons file page (author, licence and source). */
  page: string;
  author?: string;
  /** Licence name ("CC BY-SA 4.0", "Public domain"…) and its text, when it has one. */
  licence?: string;
  licenceUrl?: string;
}

const DAY = 24 * 60 * 60 * 1000;
const WD = 'https://www.wikidata.org/w/api.php';
const cache = new Map<string, Promise<Photo | undefined>>();
const strip = (html?: string) => (html ?? '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const api = (base: string, params: Record<string, string>) => `${base}?${new URLSearchParams({ ...params, format: 'json', origin: '*' })}`;
const claim = (ent: any, p: string): string | undefined => ent?.claims?.[p]?.[0]?.mainsnak?.datavalue?.value;

/** Wikidata items that have one of these values for property `p` (P434 MusicBrainz, P2850 Apple Music). */
async function itemsWith(p: string, values: string[], signal?: AbortSignal): Promise<any[]> {
  if (!values.length) return [];
  const q = values.map((v) => `${p}=${v}`).join('|');
  const s = await fetchJson<any>(api(WD, { action: 'query', list: 'search', srsearch: `haswbstatement:${q}`, srlimit: '50' }), { lane: 'wiki', signal, ttlMs: 7 * DAY });
  const ids: string[] = (s?.query?.search ?? []).map((x: any) => x.title).filter((t: string) => /^Q\d+$/.test(t));
  if (!ids.length) return [];
  const e = await fetchJson<any>(api(WD, { action: 'wbgetentities', ids: ids.join('|'), props: 'claims' }), { lane: 'wiki', signal, ttlMs: 7 * DAY });
  return Object.values(e?.entities ?? {});
}

/** Thumbnail, author and licence of Commons files, by file name. */
async function commons(files: string[], signal?: AbortSignal): Promise<Map<string, Photo>> {
  const out = new Map<string, Photo>();
  if (!files.length) return out;
  const r = await fetchJson<any>(
    api('https://commons.wikimedia.org/w/api.php', { action: 'query', titles: files.map((f) => `File:${f}`).join('|'), prop: 'imageinfo', iiprop: 'url|extmetadata', iiurlwidth: '600' }),
    { lane: 'wiki', signal, ttlMs: 7 * DAY },
  );
  // Commons normalizes titles (underscores, first letter): map them back to the names asked for.
  const back = new Map<string, string>((r?.query?.normalized ?? []).map((n: any) => [n.to, n.from]));
  for (const page of Object.values<any>(r?.query?.pages ?? {})) {
    const info = page?.imageinfo?.[0];
    if (!info?.thumburl) continue;
    const author = strip(info.extmetadata?.Artist?.value) || 'Wikimedia Commons';
    const licence = strip(info.extmetadata?.LicenseShortName?.value);
    const asked = (back.get(page.title) ?? page.title).replace(/^File:/, '');
    // Without Commons' tracking parameters (some content blockers refuse those URLs).
    const licenceUrl = strip(info.extmetadata?.LicenseUrl?.value) || undefined;
    out.set(asked, { url: String(info.thumburl).split('?')[0], credit: licence ? `${author} · ${licence}` : author, page: info.descriptionurl, author, licence: licence || undefined, licenceUrl });
  }
  return out;
}

// Which photo each artist has (its address and credit, not the image) is remembered in this
// browser, so the photos show at once on the next visit: 14 days, or 1 day for "has none".
const STORE = 'tracksnare-photos-v2'; // v2: with the licence link
type Saved = Record<string, { t: number; p: Photo | null }>;
let saved: Saved | undefined;
let saveTimer: ReturnType<typeof setTimeout> | undefined;
const fresh = (e: { t: number; p: Photo | null }) => Date.now() - e.t < (e.p ? 14 : 1) * DAY;
function store(): Saved {
  if (!saved) localStorage.removeItem('tracksnare-photos'); // the v1 list, without licence links
  if (!saved) {
    try {
      saved = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Saved;
    } catch {
      saved = {};
    }
  }
  return saved;
}
/** The remembered photo (null: known to have none), or undefined when not known. */
function remembered(key: string): Photo | null | undefined {
  const e = store()[key];
  return e && fresh(e) ? e.p : undefined;
}
function remember(key: string, p: Photo | undefined) {
  const all = store();
  all[key] = { t: Date.now(), p: p ?? null };
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    for (const k of Object.keys(all)) if (!fresh(all[k])) delete all[k];
    try {
      localStorage.setItem(STORE, JSON.stringify(all));
    } catch {
      // storage full or blocked: they are only looked up again next time
    }
  }, 300);
}

/** Every photo this browser has shown, once each, newest first (the photo credits page). */
export function shownPhotos(): Photo[] {
  const seen = new Set<string>();
  return Object.values(store())
    .filter((e) => e.p && fresh(e))
    .sort((a, b) => b.t - a.t)
    .map((e) => e.p as Photo)
    .filter((p) => !seen.has(p.url) && seen.add(p.url));
}

/** Photos of many MusicBrainz artists, a few requests for all of them; Commons file per MBID. */
async function lookUpMbids(mbids: string[], signal?: AbortSignal): Promise<Map<string, Photo | undefined>> {
  const out = new Map<string, Photo | undefined>();
  for (let i = 0; i < mbids.length; i += 50) {
    const part = mbids.slice(i, i + 50);
    const items = await itemsWith('P434', part, signal);
    const fileOf = new Map<string, string>();
    for (const it of items) {
      const file = claim(it, 'P18');
      for (const c of it?.claims?.P434 ?? []) {
        const id = c?.mainsnak?.datavalue?.value;
        if (file && part.includes(id)) fileOf.set(id, file);
      }
    }
    const photos = await commons([...new Set(fileOf.values())], signal);
    for (const id of part) {
      const f = fileOf.get(id);
      out.set(id, f ? photos.get(f) : undefined);
    }
  }
  return out;
}

/** Photo of a MusicBrainz artist, or undefined when Wikidata has none. */
export function artistPhoto(mbid: string, signal?: AbortSignal, _urgent?: boolean): Promise<Photo | undefined> {
  const known = remembered(`mb:${mbid}`);
  if (known !== undefined) return Promise.resolve(known ?? undefined);
  let p = cache.get(mbid);
  if (!p) {
    p = lookUpMbids([mbid], signal)
      .then((m) => {
        const ph = m.get(mbid);
        remember(`mb:${mbid}`, ph);
        return ph;
      })
      .catch(() => undefined);
    cache.set(mbid, p);
    p.then((x) => x === undefined && signal?.aborted && cache.delete(mbid));
  }
  return p;
}

/** Photos of many MusicBrainz artists (the home's recent artists), handed over as they are known. */
export async function photosByMbids(mbids: string[], onPhoto: (mbid: string, ph: Photo) => void, signal?: AbortSignal): Promise<void> {
  const rest: string[] = [];
  for (const id of mbids) {
    const known = remembered(`mb:${id}`);
    if (known) onPhoto(id, known);
    else if (known === undefined) rest.push(id);
  }
  if (!rest.length) return;
  const found = await lookUpMbids(rest, signal);
  for (const [id, ph] of found) {
    remember(`mb:${id}`, ph);
    if (ph && !signal?.aborted) onPhoto(id, ph);
  }
}
/**
 * The one musician (an item with a MusicBrainz artist ID) whose name is exactly `name`, or
 * undefined when there is none or more than one (a namesake's photo is worse than no photo).
 */
async function onlyMusicianNamed(name: string, signal?: AbortSignal): Promise<any | undefined> {
  const s = await fetchJson<any>(api(WD, { action: 'query', list: 'search', srsearch: `"${name.replace(/"/g, '')}" haswbstatement:P434`, srlimit: '10' }), { lane: 'wiki', signal, ttlMs: 7 * DAY });
  const ids: string[] = (s?.query?.search ?? []).map((x: any) => x.title).filter((t: string) => /^Q\d+$/.test(t));
  if (!ids.length) return undefined;
  const e = await fetchJson<any>(api(WD, { action: 'wbgetentities', ids: ids.join('|'), props: 'claims|labels' }), { lane: 'wiki', signal, ttlMs: 7 * DAY });
  const want = name.trim().toLowerCase();
  const same = Object.values<any>(e?.entities ?? {}).filter(
    (it) => claim(it, 'P434') && Object.values<any>(it?.labels ?? {}).some((l) => String(l?.value).trim().toLowerCase() === want),
  );
  return same.length === 1 ? same[0] : undefined;
}

/**
 * Photos for a list of artists (the home strip), handed to `onPhoto` as they are found: first by
 * Apple Music artist ID (exact, a few requests for all of them); then, for the rest, the only
 * musician with that exact name.
 */
export async function photosForArtists(list: { name: string; appleId?: string }[], onPhoto: (name: string, ph: Photo) => void, signal?: AbortSignal): Promise<void> {
  const todo = list.filter((a) => {
    const known = remembered(`name:${a.name.toLowerCase()}`);
    if (known) onPhoto(a.name, known);
    return known === undefined;
  });
  if (!todo.length) return;
  list = todo;
  const got = (name: string, ph: Photo | undefined) => {
    remember(`name:${name.toLowerCase()}`, ph);
    if (ph && !signal?.aborted) onPhoto(name, ph);
  };
  const fileOf = new Map<string, string>(); // name → Commons file
  const ids = list.map((a) => a.appleId).filter(Boolean) as string[];
  const items = await itemsWith('P2850', ids, signal).catch(() => []);
  for (const it of items) {
    const file = claim(it, 'P18');
    if (!file) continue;
    const theirs = (it?.claims?.P2850 ?? []).map((c: any) => c?.mainsnak?.datavalue?.value);
    for (const a of list) if (a.appleId && theirs.includes(a.appleId)) fileOf.set(a.name, file);
  }
  const files = [...new Set(fileOf.values())];
  for (let i = 0; i < files.length; i += 50) {
    const part = files.slice(i, i + 50);
    const photos = await commons(part, signal).catch(() => undefined);
    if (photos) for (const [name, file] of fileOf) if (part.includes(file)) got(name, photos.get(file));
  }
  for (const a of list) {
    if (fileOf.has(a.name) || signal?.aborted) continue;
    try {
      const it = await onlyMusicianNamed(a.name, signal);
      const file = it && claim(it, 'P18');
      got(a.name, file ? (await commons([file], signal)).get(file) : undefined);
    } catch {
      // not found this time (no connection): looked up again next visit
    }
  }
}
