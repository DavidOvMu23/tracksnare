import { albumKey, key, nameId, oneTypo, parseTitle, sameTitle, splitNames } from './normalize';
import { cleanUrl, itunes, matchItunes, type ItunesTrack } from './platforms';
import type { Song } from './types';
import { sleep } from './clock';
import { isProperRelease } from './merge';

/**
 * Apple Music catalogue check with the free iTunes Search API (no key). It cannot be
 * queried by ISRC, but it can return whole albums at once, ~40 per request:
 *  - every album of the artist's Apple Music page (exact name), and
 *  - the albums of the other songs, by their barcode (UPC) from MusicBrainz or Deezer.
 *  - last, one search per song still missing, and the whole catalogue of the other main
 *    artists of those songs (features and productions on someone else's records).
 * A song counts as "on Apple Music" only if title, version, artist and duration match.
 */

export interface AppleTrack extends ItunesTrack {
  wrapperType?: string;
  /** explicit, cleaned or notExplicit. */
  trackExplicitness?: string;
  collectionExplicitness?: string;
  collectionId?: number;
  collectionName?: string;
  collectionArtistName?: string;
  artistId?: number;
  artworkUrl100?: string;
  releaseDate?: string;
}

const WEEK = 7 * 24 * 3600 * 1000;
const BATCH = 40;
/**
 * Apple Music keeps two copies of many records: the original and a clean one ("cleaned", same
 * title, same album name). Playlists take the original unless clean versions are asked for.
 */
export const isCleanCopy = (t: AppleTrack) => t.trackExplicitness === 'cleaned' || t.collectionExplicitness === 'cleaned';
/** Originals first, keeping the order otherwise. */
const originalsFirst = <T extends AppleTrack>(list: T[]) => [...list].sort((a, b) => Number(isCleanCopy(a)) - Number(isCleanCopy(b)));
// Songs playable on Apple Music: tracks only sold on the iTunes Store (isStreamable false, like
// the a cappella of "Creepin' (Remix)") are not, and a playlist import never finds them.
const tracksOnly = (list: AppleTrack[]) => list.filter((t) => t.wrapperType === 'track' && (!t.kind || t.kind === 'song') && t.isStreamable !== false);

/**
 * Release date of each Apple Music album seen while downloading catalogues. A track's own date
 * can be much older than its album's: on a record of leaks each song carries the day it leaked
 * (Yeat's "Luh Leakyz Vol. 1", out 23 Oct 2026, has songs dated 2020, 2023, 2024…), and the
 * playlist split one album over several years.
 */
const albumDates = new Map<number, string>();
/** The date of the album a track is on, when its catalogue was downloaded. */
export const albumDateOf = (t: { collectionId?: number }) => (t.collectionId ? albumDates.get(t.collectionId) : undefined);

/** All songs of the Apple Music artists named exactly like one of `names`. */
export async function appleCatalog(names: string[], signal?: AbortSignal): Promise<AppleTrack[]> {
  const artists = new Map<number, string>();
  for (const name of names) {
    const found = await itunes<{ artistId: number; artistName: string }>(`search?term=${encodeURIComponent(name)}&entity=musicArtist&limit=10`, signal, WEEK);
    // Homonyms are possible: a song still has to match title, artist and duration.
    found.filter((a) => nameId(a.artistName) === nameId(name)).forEach((a) => artists.set(a.artistId, a.artistName));
  }
  // No single request gives the whole catalogue (at most 200, and the plain lookup leaves some
  // out: 94 of Gucci Mane's albums, 157 with the three together), so three ways are combined.
  type Album = { wrapperType: string; collectionId: number; artistId?: number };
  const albumIds: number[] = [];
  for (const [id, name] of artists) {
    const lists = [
      await itunes<Album>(`lookup?id=${id}&entity=album&limit=200`, signal, WEEK),
      await itunes<Album>(`lookup?id=${id}&entity=album&limit=200&sort=recent`, signal, WEEK),
      (await itunes<Album>(`search?term=${encodeURIComponent(name)}&entity=album&attribute=artistTerm&limit=200`, signal, WEEK)).filter((a) => a.artistId === id),
    ];
    for (const a of lists.flat()) if (a.wrapperType === 'collection' && !albumIds.includes(a.collectionId)) albumIds.push(a.collectionId);
  }
  const out: AppleTrack[] = [];
  for (let i = 0; i < albumIds.length; i += BATCH) {
    const found = await itunes<AppleTrack>(`lookup?id=${albumIds.slice(i, i + BATCH).join(',')}&entity=song&limit=200`, signal, WEEK);
    for (const a of found) if (a.wrapperType === 'collection' && a.collectionId && a.releaseDate) albumDates.set(a.collectionId, a.releaseDate.slice(0, 10));
    out.push(...tracksOnly(found));
  }
  return out;
}

/**
 * Up to 200 songs of the Apple Music artists named exactly `name`, in one request each (Apple
 * returns no more). A quick first look before that artist's whole catalogue.
 */
export async function appleArtistSongs(name: string, signal?: AbortSignal): Promise<AppleTrack[]> {
  // Same request as in appleCatalog: answered by the cache when the catalogue comes next.
  const found = await itunes<{ artistId: number; artistName: string }>(`search?term=${encodeURIComponent(name)}&entity=musicArtist&limit=10`, signal, WEEK);
  const out: AppleTrack[] = [];
  for (const a of found.filter((x) => nameId(x.artistName) === nameId(name))) {
    out.push(...tracksOnly(await itunes<AppleTrack>(`lookup?id=${a.artistId}&entity=song&limit=200`, signal, WEEK)));
  }
  return out;
}

/** Songs of the albums with these barcodes. */
export async function appleByUpc(upcs: string[], signal?: AbortSignal, onBatch?: (done: number) => void): Promise<AppleTrack[]> {
  const out: AppleTrack[] = [];
  for (let i = 0; i < upcs.length; i += BATCH) {
    out.push(...tracksOnly(await itunes<AppleTrack>(`lookup?upc=${upcs.slice(i, i + BATCH).join(',')}&entity=song&limit=200`, signal, WEEK)));
    onBatch?.(Math.min(upcs.length, i + BATCH));
  }
  return out;
}

/** Song search (title + artist): Apple's search index misses some tracks, so it is the last resort. */
export async function appleSearch(term: string, signal?: AbortSignal): Promise<AppleTrack[]> {
  return tracksOnly(await itunes<AppleTrack>(`search?term=${encodeURIComponent(term)}&entity=song&limit=50`, signal, WEEK));
}

export interface AppleMatch {
  url: string;
  /** Title on Apple Music (it may say "feat."). */
  title?: string;
  /** Artist as Apple Music writes it. */
  artist?: string;
  preview?: string;
  album?: string;
  cover?: string;
  date?: string;
  /** Which step of the check brought this track (to measure what each step is worth). */
  origin?: string;
  /** Apple's clean copy of the same track, when there is one (for playlists of clean versions). */
  clean?: { url: string; title: string; artist: string; album: string };
  /** Apple Music only has the clean copy (e.g. CHASE B's "Ring Ring"): the original's ISRC finds nothing there. */
  cleanOnly?: boolean;
  /** Apple marks this track explicit. */
  explicit?: boolean;
}

/** Index of Apple tracks by base title, to match thousands of songs quickly. */
export class AppleIndex {
  private byTitle = new Map<string, AppleTrack[]>();
  /** Titles Apple writes censored ("P**a"): matched letter by letter (sameTitle). */
  private censored: AppleTrack[] = [];
  private seen = new Map<string, string>();
  add(tracks: AppleTrack[], origin = 'catalog') {
    for (const t of tracks) {
      if (this.seen.has(t.trackViewUrl)) continue;
      this.seen.set(t.trackViewUrl, origin);
      const p = parseTitle(t.trackName);
      if (p.base.includes('*')) this.censored.push(t);
      (this.byTitle.get(p.baseKey) ?? this.byTitle.set(p.baseKey, []).get(p.baseKey)!).push(t);
    }
  }
  match(song: Song): AppleMatch | undefined {
    // The length of the Deezer copy counts too: it is the streaming edition (a re-released
    // mixtape can differ by seconds from the original that MusicBrainz lists).
    const alt = song.deezer?.durationMs ? { ...song, durationMs: song.deezer.durationMs } : undefined;
    const same = [...(this.byTitle.get(key(song.baseTitle)) ?? []), ...this.censored.filter((t) => sameTitle(parseTitle(t.trackName).base, song.baseTitle))];
    let hits = same.filter((t) => matchItunes(song, [t], true) || (alt && matchItunes(alt, [t])));
    // Apple's typos ("Jugete de Amor"): a title one letter apart, checked for length by matchItunes.
    if (!hits.length) {
      const k = key(song.baseTitle);
      const near = [...this.byTitle].filter(([t]) => oneTypo(t, k)).flatMap(([, l]) => l);
      hits = near.filter((t) => matchItunes(song, [t]) || (alt && matchItunes(alt, [t])));
    }
    if (!hits.length) return;
    // The copy on the song's own album first; never a "Various Artists" compilation if avoidable;
    // the original before Apple's clean copy (both have the same names, and taking whichever came
    // first put clean versions in playlists meant to be the originals).
    const wanted = song.album ? albumKey(song.album.title) : '';
    const pick = (list: AppleTrack[]) =>
      list.find((h) => wanted && albumKey(h.collectionName ?? '') === wanted) ??
      list.find((h) => !/various artists/i.test(h.collectionArtistName ?? '')) ??
      list[0];
    const t = pick(originalsFirst(hits));
    return toMatch(t, isCleanCopy(t) ? undefined : pick(hits.filter(isCleanCopy)), this.seen.get(t.trackViewUrl));
  }
}

/** What a song keeps of its Apple Music track (and of Apple's clean copy of it, if any). */
export function toMatch(t: AppleTrack, c?: AppleTrack, origin?: string): AppleMatch {
  return {
    clean: c ? { url: cleanUrl(c.trackViewUrl), title: c.trackName, artist: c.artistName, album: c.collectionName ?? '' } : undefined,
    cleanOnly: isCleanCopy(t) || undefined,
    explicit: t.trackExplicitness === 'explicit' || undefined,
    url: cleanUrl(t.trackViewUrl),
    title: t.trackName,
    artist: t.artistName,
    preview: t.previewUrl,
    album: t.collectionName,
    cover: t.artworkUrl100?.replace(/\/\d+x\d+bb\./, '/300x300bb.'),
    date: albumDateOf(t) ?? t.releaseDate?.slice(0, 10),
    origin,
  };
}

/**
 * Songs of the artist's Apple Music catalogue that no other source knows (a release too new for
 * MusicBrainz, a featuring Apple credits in the title). Apple crediting the artist is the proof;
 * nothing is guessed:
 *  - only tracks of the artist's own Apple artist: on a record where a song we already confirmed
 *    is, or by an Apple artist id that at least two confirmed songs have (a homonym's catalogue
 *    is downloaded too, and has neither);
 *  - the artist named in the track's artist or in its "feat." (lead or featured);
 *  - one per song: same title, version and length (±6 s) are one, the original before the clean copy.
 */
export function appleOnlySongs(catalog: AppleTrack[], confirmedUrls: Set<string>, isArtist: (name: string) => boolean): { track: AppleTrack; clean?: AppleTrack; role: 'main' | 'featured' }[] {
  const tracks = tracksOnly(catalog);
  const albums = new Set<number>();
  const ids = new Map<number, number>();
  for (const t of tracks) {
    if (!confirmedUrls.has(cleanUrl(t.trackViewUrl))) continue;
    if (t.collectionId) albums.add(t.collectionId);
    if (t.artistId) ids.set(t.artistId, (ids.get(t.artistId) ?? 0) + 1);
  }
  const groups: { key: string; ms?: number; list: { track: AppleTrack; role: 'main' | 'featured' }[] }[] = [];
  for (const t of tracks) {
    if (confirmedUrls.has(cleanUrl(t.trackViewUrl))) continue;
    if (!((t.collectionId && albums.has(t.collectionId)) || (t.artistId && (ids.get(t.artistId) ?? 0) >= 2))) continue;
    const p = parseTitle(t.trackName);
    const role = splitNames(t.artistName).some(isArtist) ? 'main' : p.featured.some(isArtist) ? 'featured' : undefined;
    if (!role) continue;
    const k = `${p.baseKey}|${p.version ?? ''}`;
    const g = groups.find((x) => x.key === k && (!x.ms || !t.trackTimeMillis || Math.abs(x.ms - t.trackTimeMillis) <= 6000));
    if (g) g.list.push({ track: t, role });
    else groups.push({ key: k, ms: t.trackTimeMillis, list: [{ track: t, role }] });
  }
  return groups.map((g) => {
    const first = g.list.find((x) => !isCleanCopy(x.track)) ?? g.list[0];
    const clean = isCleanCopy(first.track) ? undefined : g.list.find((x) => isCleanCopy(x.track))?.track;
    return { ...first, clean };
  });
}

/** A song's name, artist and album exactly as Apple Music writes them. */
export type AppleTags = {
  /** The original's ISRC and length, when it was found at export and differs from the song's (a different mix). */
  isrc?: string;
  durationMs?: number;
  /** Link to the exact track (not set for names kept by the search, which has its own link). */
  url?: string;
  preview?: string;
  cover?: string;
  title: string;
  artist: string;
  album: string;
  explicitness?: string;
  /** Apple's clean copy, used when the playlist asks for clean versions. */
  clean?: { url?: string; title: string; artist: string; album: string };
  /** Sold on the iTunes Store but not playable on Apple Music: left out of playlists. */
  unplayable?: boolean;
};

/**
 * Apple Music's own name, artist and album for every song of a playlist, so a service importing
 * the file (Soundiiz searches by name) finds exactly that track: MusicBrainz' spelling ("feat."
 * written otherwise, an edition or a compilation as the album) makes it miss songs that are on
 * Apple Music. In order, cheapest first:
 *  1. what the search already kept from Apple Music (songs found there since December 2026);
 *  2. the link to the exact track (?i= or /song/): one request per 150 songs;
 *  3. the link to the album page: one request per album, the track with that title;
 *  4. the rest, one search each (each main artist + title), strict match (title, version,
 *     artist, duration).
 * Apple's requests are retried when they fail, so one bad answer does not leave songs with the
 * other spelling.
 */
export async function appleTags(songs: Song[], signal?: AbortSignal): Promise<Map<string, AppleTags>> {
  const out = new Map<string, AppleTags>();
  const tag = (t: AppleTrack): AppleTags => ({
    url: cleanUrl(t.trackViewUrl),
    preview: t.previewUrl,
    cover: t.artworkUrl100?.replace(/\/\d+x\d+bb\./, '/300x300bb.'),
    title: t.trackName,
    artist: t.artistName!,
    album: t.collectionName ?? '',
    explicitness: t.trackExplicitness,
  });
  type T = AppleTrack & { trackId?: number };
  const ask = async <R>(load: () => Promise<R[]>): Promise<R[]> => {
    for (let i = 0; ; i++) {
      try {
        return await load();
      } catch (e) {
        if (signal?.aborted || i === 2) {
          if (signal?.aborted) throw e;
          return [];
        }
        await sleep(2000 * (i + 1));
      }
    }
  };

  // 1. Kept by the search.
  for (const s of songs) if (s.apple?.title && s.apple.artist) out.set(s.id, { title: s.apple.title, artist: s.apple.artist, album: s.apple.album ?? '', clean: s.apple.clean, explicitness: s.apple.cleanOnly ? 'cleaned' : s.apple.explicit ? 'explicit' : undefined });
  // Searches saved before December 2026 may have kept Apple's clean copy: that copy is kept as the
  // clean one and the original is looked for in step 4.
  const cleanOf = new Map<string, AppleTags['clean']>();
  const put = (sid: string, t: AppleTrack) => {
    if (isCleanCopy(t)) cleanOf.set(sid, { url: cleanUrl(t.trackViewUrl), title: t.trackName, artist: t.artistName!, album: t.collectionName ?? '' });
    else out.set(sid, tag(t));
  };

  // 2 and 3. Links to the exact track carry its id; links to the album page only the album's id.
  const byTrack = new Map<string, string[]>();
  const byAlbum = new Map<string, Song[]>();
  for (const s of songs) {
    if (out.has(s.id)) continue;
    // The Apple Music link the page shows: ours (checked track), one from Genius, or the page of
    // an official release from MusicBrainz.
    const link = s.apple?.url ?? s.trackLinks?.apple ?? s.releases.find((r) => r.links?.apple && isProperRelease(r))?.links?.apple;
    if (!link) continue;
    let u: URL;
    try {
      u = new URL(link);
    } catch {
      continue;
    }
    const track = u.searchParams.get('i') ?? u.pathname.match(/\/song\/(?:[^/]+\/)?(\d+)\/?$/)?.[1];
    const album = u.pathname.match(/\/album\/(?:[^/]+\/)?(?:id)?(\d+)\/?$/)?.[1];
    if (track) (byTrack.get(track) ?? byTrack.set(track, []).get(track)!).push(s.id);
    else if (album) (byAlbum.get(album) ?? byAlbum.set(album, []).get(album)!).push(s);
  }
  const ids = [...byTrack.keys()];
  for (let i = 0; i < ids.length; i += 150) {
    const found = await ask(() => itunes<T>(`lookup?id=${ids.slice(i, i + 150).join(',')}&entity=song`, signal, WEEK));
    for (const t of found) {
      if (t.wrapperType && t.wrapperType !== 'track') continue;
      const songIds = t.trackId ? byTrack.get(String(t.trackId)) : undefined;
      if (!songIds || !t.trackName || !t.artistName) continue;
      // Searches saved before this was checked may hold a track only sold on the iTunes Store.
      if (t.isStreamable === false) for (const sid of songIds) out.set(sid, { ...tag(t), unplayable: true });
      else for (const sid of songIds) put(sid, t);
    }
  }
  for (const [album, list] of byAlbum) {
    const found = await ask(() => itunes<T>(`lookup?id=${album}&entity=song&limit=200`, signal, WEEK));
    const tracks = tracksOnly(found).filter((t) => t.trackName && t.artistName);
    for (const s of list) {
      // Same title and same version (a remix is not the original); several: the strict match.
      const same = tracks.filter((t) => {
        const p = parseTitle(t.trackName);
        return sameTitle(p.base, s.baseTitle) && (p.version ? key(p.version) : '') === (s.version ? key(s.version) : '');
      });
      const t = same.length === 1 ? same[0] : ((same.find((x) => matchItunes(s, [x], true)) ?? (same.length ? undefined : tracks.find((x) => matchItunes(s, [x])))) as T | undefined);
      if (t) put(s.id, t);
    }
  }

  // 4. The rest: a search per song. ("Creepin' (Remix)" went out as MusicBrainz' "Creepin' (feat.
  // The Weeknd, Diddy & 21 Savage) [Remix]" by "Metro Boomin", and the import missed it.)
  for (const s of songs) {
    if (out.has(s.id)) continue;
    const alt = s.deezer?.durationMs ? { ...s, durationMs: s.deezer.durationMs } : undefined;
    for (const who of [...new Set(s.mainArtists.length ? s.mainArtists : [s.artistCredit])].slice(0, 3)) {
      const found = originalsFirst(await ask(() => appleSearch(`${who} ${s.baseTitle}`, signal)));
      const t = matchItunes(s, found, true) ?? (alt && matchItunes(alt, found));
      if (t?.artistName) {
        const c = found.filter(isCleanCopy);
        const ct = (matchItunes(s, c, true) ?? (alt && matchItunes(alt, c))) as AppleTrack | undefined;
        if (ct && !cleanOf.has(s.id)) cleanOf.set(s.id, { url: cleanUrl(ct.trackViewUrl), title: ct.trackName, artist: ct.artistName, album: ct.collectionName ?? '' });
        out.set(s.id, tag(t));
        break;
      }
    }
  }
  for (const [sid, c] of cleanOf) {
    const t = out.get(sid);
    if (t) {
      if (!t.clean) out.set(sid, { ...t, clean: c });
    } else if (c) out.set(sid, { ...c, explicitness: 'cleaned', clean: c }); // no original found: the clean copy is what there is
  }
  return out;
}

/** The Apple Music id a link points to: the track (?i=) or else the album. */
export function appleLinkId(link: string): string | undefined {
  try {
    const u = new URL(link);
    return u.searchParams.get('i') ?? u.pathname.match(/\/album\/(?:[^/]+\/)?(?:id)?(\d+)\/?$/)?.[1] ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Each song's Apple Music track as it is now, at export (one request per 150 tracks):
 *  - its length, to check the ISRC the file carries (a wrong one makes Soundiiz drop the song:
 *    Drake's "Amen" carried Meek Mill's "Amen", 4:49 for 2:21);
 *  - its release date, for songs without a record date (they went to the end of a playlist
 *    sorted by date: "durag activity", 2021, after 2026 songs);
 *  - its place on its record (disc and track), to keep a record's songs in order;
 *  - `gone`: tracks Apple no longer has (Slim Thug's "Give It Up", taken down after the search).
 *    Only when Apple answered: a failed request marks nothing as gone.
 * A record's songs take their place from one edition of it (see below).
 */
export async function appleNow(songs: Song[], signal?: AbortSignal): Promise<{ durationMs: Map<string, number>; date: Map<string, string>; gone: Set<string>; pos: Map<string, number> }> {
  const out = { durationMs: new Map<string, number>(), date: new Map<string, string>(), gone: new Set<string>(), pos: new Map<string, number>() };
  const byId = new Map<string, Song[]>();
  for (const s of songs) {
    const id = s.apple?.url ? appleLinkId(s.apple.url) : undefined;
    if (id && /[?&]i=/.test(s.apple!.url)) (byId.get(id) ?? byId.set(id, []).get(id)!).push(s);
  }
  const ids = [...byId.keys()];
  // Editions of each record seen (record name → its Apple albums and their number of tracks).
  const editions = new Map<string, Map<number, number>>();
  const editionOf = new Map<string, number>();
  for (let i = 0; i < ids.length; i += 150) {
    const batch = ids.slice(i, i + 150);
    const found = await itunes<AppleTrack & { trackId?: number; trackNumber?: number; discNumber?: number; trackCount?: number }>(`lookup?id=${batch.join(',')}`, signal, 24 * 3600 * 1000).catch((e) => {
      if (signal?.aborted) throw e;
      return undefined;
    });
    if (!found) continue;
    const seen = new Set<string>();
    for (const t of found) {
      if (!t.trackId) continue;
      seen.add(String(t.trackId));
      if (t.collectionId && t.collectionName) {
        const k = t.collectionName.toLowerCase().trim();
        (editions.get(k) ?? editions.set(k, new Map()).get(k)!).set(t.collectionId, t.trackCount ?? 0);
      }
      for (const s of byId.get(String(t.trackId)) ?? []) {
        if (t.collectionId) editionOf.set(s.id, t.collectionId);
        if (t.isStreamable === false) out.gone.add(s.id);
        if (t.trackTimeMillis) out.durationMs.set(s.id, t.trackTimeMillis);
        if (t.trackNumber) out.pos.set(s.id, (t.discNumber ?? 1) * 1000 + t.trackNumber);
        const date = t.releaseDate?.slice(0, 10);
        if (date && (!s.date || s.releases.filter((r) => r.date).every((r) => r.id.startsWith('genius-album:')))) out.date.set(s.id, date);
      }
    }
    for (const id of batch) if (!seen.has(id)) for (const s of byId.get(id) ?? []) out.gone.add(s.id);
  }
  await oneTrackOrder(songs, out, editions, editionOf, signal);
  return out;
}

/**
 * One track order per record. Apple often has several albums with the same name and a different
 * order: "JACKBOYS 2" exists with 17, 18 and 7 tracks, and "OUTSIDE" is track 15 on one and 7 on
 * another. Songs linked to different ones went into the playlist mixed up, and songs linked to
 * the album page (no track number) went last. When that happens, the record's songs take their
 * place from its most complete edition, by title (one request per such record); a song that
 * edition does not have goes after the others.
 */
async function oneTrackOrder(songs: Song[], out: { pos: Map<string, number>; gone: Set<string> }, editions: Map<string, Map<number, number>>, editionOf: Map<string, number>, signal?: AbortSignal) {
  const records = new Map<string, Song[]>();
  for (const s of songs) {
    const name = s.apple?.album?.toLowerCase().trim();
    if (name && !out.gone.has(s.id)) (records.get(name) ?? records.set(name, []).get(name)!).push(s);
  }
  for (const [name, list] of records) {
    if (list.length < 2) continue;
    const eds = editions.get(name);
    if ((eds?.size ?? 0) < 2 && list.every((s) => out.pos.has(s.id))) continue;
    const albumPage = list.map((s) => (s.apple?.url && !/[?&]i=/.test(s.apple.url) ? Number(appleLinkId(s.apple.url)) : NaN)).find((x) => x > 0);
    const ref = (eds && [...eds].sort((a, b) => b[1] - a[1])[0]?.[0]) || albumPage;
    if (!ref) continue;
    const tracks = await itunes<AppleTrack & { trackNumber?: number; discNumber?: number }>(`lookup?id=${ref}&entity=song`, signal, WEEK).catch((e) => {
      if (signal?.aborted) throw e;
      return undefined;
    });
    if (!tracks) continue;
    const at = new Map<string, number>();
    for (const t of tracks) if (t.wrapperType === 'track' && t.trackNumber) at.set(key(t.trackName), (t.discNumber ?? 1) * 1000 + t.trackNumber);
    if (!at.size) continue;
    for (const s of list) {
      if (editionOf.get(s.id) === ref && out.pos.has(s.id)) continue;
      const p = at.get(key(s.apple?.title ?? s.title)) ?? at.get(key(s.title));
      if (p) out.pos.set(s.id, p);
      else out.pos.set(s.id, 1_000_000 + (out.pos.get(s.id) ?? 999));
    }
  }
}

/**
 * Apple Music links from MusicBrainz or Genius that no longer open: the album or track was
 * taken down (Travis Scott's 2024 "DAYS BEFORE RODEO" deluxe, listed on MusicBrainz, is gone
 * from Apple Music). One request per 150 links, in the visitor's storefront. Returns undefined
 * when Apple did not answer, so nothing is dropped by mistake.
 */
export async function deadAppleLinks(links: string[], signal?: AbortSignal): Promise<Set<string> | undefined> {
  const ids = new Map<string, string[]>();
  for (const l of new Set(links)) {
    const id = appleLinkId(l);
    if (id) (ids.get(id) ?? ids.set(id, []).get(id)!).push(l);
  }
  const all = [...ids.keys()];
  const alive = new Set<string>();
  try {
    for (let i = 0; i < all.length; i += 150) {
      type T = { trackId?: number; collectionId?: number; wrapperType?: string };
      // No cache across searches: a takedown must show up when the search is redone.
      const found = await itunes<T>(`lookup?id=${all.slice(i, i + 150).join(',')}`, signal, 3600 * 1000);
      for (const t of found) {
        if (t.wrapperType === 'track' && t.trackId) alive.add(String(t.trackId));
        if (t.wrapperType === 'collection' && t.collectionId) alive.add(String(t.collectionId));
      }
    }
  } catch (e) {
    if (signal?.aborted) throw e;
    return undefined;
  }
  return new Set(all.filter((id) => !alive.has(id)).flatMap((id) => ids.get(id)!));
}

/** A remastered record or track on Apple Music ("Remastered 2011", "Remasterizado", "(2015 Remaster)"). */
export const REMASTER = /\bremaster|\bremasteriza/i;

/**
 * Each song's remastered track on Apple Music, for a playlist that sounds like the remasters
 * (it keeps the original's date, so the order does not change). MusicBrainz keeps a remaster as
 * the same recording, so the search does not have them: they are looked for now, on Apple, among
 * the remastered records of the songs' artists (a few requests per artist, not one per song).
 * A song goes with one when Apple has it on a record or track called remastered, by the same
 * artist, with the same title and version (Apple's "- Remastered 2011" is not a version) and a
 * length within 20 s. Songs with none keep their track.
 */
export async function appleRemasters(songs: Song[], signal?: AbortSignal): Promise<Map<string, AppleTrack>> {
  const out = new Map<string, AppleTrack>();
  const ask = <T>(path: string) =>
    itunes<T>(path, signal, WEEK).catch((e) => {
      if (signal?.aborted) throw e;
      return [] as T[];
    });
  // The artists of the songs' tracks (Apple's own ids), most songs first.
  const byId = new Map<string, Song[]>();
  for (const s of songs) {
    const id = s.apple?.url ? appleLinkId(s.apple.url) : undefined;
    if (id && /[?&]i=/.test(s.apple!.url)) (byId.get(id) ?? byId.set(id, []).get(id)!).push(s);
  }
  const ids = [...byId.keys()];
  const artistOf = new Map<string, number>();
  const songsOf = new Map<number, number>();
  for (let i = 0; i < ids.length; i += 150) {
    for (const t of await ask<AppleTrack & { trackId?: number }>(`lookup?id=${ids.slice(i, i + 150).join(',')}`)) {
      if (!t.trackId || !t.artistId) continue;
      for (const s of byId.get(String(t.trackId)) ?? []) {
        artistOf.set(s.id, t.artistId);
        songsOf.set(t.artistId, (songsOf.get(t.artistId) ?? 0) + 1);
      }
    }
  }
  const artists = [...songsOf].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([a]) => a);
  // Their remastered records, then those records' tracks.
  const tracks = new Map<number, AppleTrack[]>();
  for (const artist of artists) {
    const albums = (await ask<AppleTrack & { wrapperType?: string }>(`lookup?id=${artist}&entity=album&limit=200`)).filter(
      (a) => a.wrapperType === 'collection' && a.collectionId && REMASTER.test(a.collectionName ?? ''),
    );
    const list: AppleTrack[] = [];
    for (let i = 0; i < albums.length; i += 10) {
      const found = await ask<AppleTrack>(`lookup?id=${albums.slice(i, i + 10).map((a) => a.collectionId).join(',')}&entity=song&limit=200`);
      list.push(...found.filter((t) => t.wrapperType === 'track' && t.artistId === artist));
    }
    // Remastered tracks on ordinary records too ("Song - Remastered 2015" on a compilation).
    tracks.set(artist, list);
  }
  for (const s of songs) {
    const artist = artistOf.get(s.id);
    const list = artist ? tracks.get(artist) : undefined;
    if (!list?.length) continue;
    const ref = s.durationMs ?? s.deezer?.durationMs;
    const version = s.version ? key(s.version) : '';
    const t = originalsFirst(list).find((x) => {
      if (x.isStreamable === false || !x.trackName || cleanUrl(x.trackViewUrl) === s.apple?.url) return false;
      const p = parseTitle(x.trackName);
      if (!(p.baseKey === key(s.baseTitle) || sameTitle(p.base, s.baseTitle))) return false;
      if ((p.version ? key(p.version) : '') !== version) return false;
      return !ref || !x.trackTimeMillis || Math.abs(x.trackTimeMillis - ref) <= 20_000;
    });
    if (t) out.set(s.id, t);
  }
  return out;
}
