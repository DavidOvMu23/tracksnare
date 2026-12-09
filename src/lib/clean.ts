import { isCleanCopy, type AppleTags, type AppleTrack } from './apple';
import { cleanUrl, itunes } from './platforms';
import { albumKey, key, parseTitle } from './normalize';
import { dz } from './sources';
import type { Song } from './types';

/**
 * Clean ("edited") versions for a playlist without swearing. A clean version almost always
 * has the same name as the explicit one, so what tells them apart for a service importing the
 * file is its ISRC (each recording has its own). Deezer marks every track's lyrics (explicit,
 * edited, clean…) and gives its ISRC, so the clean copy is looked up there: same title and
 * version, same artist, length within 6 s.
 *
 * Result per song: absent = keep it as it is (no swearing, or nothing known); an object = use
 * that clean copy; null = only the explicit version exists, so it is left out.
 */
export type CleanPick = { isrc?: string; album?: string } | null;

export const DZ_EXPLICIT = 1;
const DZ_EDITED = 3;
const DAY = 24 * 3600 * 1000;

/**
 * Fallback for searches saved before clean versions were looked up during the search
 * (`ResearchResult.cleanChecked`): the same lookup, at export time.
 */
export async function cleanVersions(
  songs: Song[],
  tags: Map<string, AppleTags>,
  signal?: AbortSignal,
  onProgress?: (done: number, total: number) => void,
): Promise<Map<string, CleanPick>> {
  const out = new Map<string, CleanPick>();
  // Apple Music already says whether its copy has explicit lyrics: no need to ask about the rest.
  const todo = songs.filter((s) => {
    const e = tags.get(s.id)?.explicitness;
    return e !== 'notExplicit' && e !== 'cleaned';
  });
  let done = 0;
  onProgress?.(0, todo.length);
  await Promise.all(
    todo.map(async (s) => {
      try {
        const pick = await findClean(s, tags.get(s.id)?.artist ?? s.mainArtists[0], signal);
        if (pick !== undefined) out.set(s.id, pick);
      } catch {
        /* unknown: keep as it is */
      }
      onProgress?.(++done, todo.length);
    }),
  );
  return out;
}

/**
 * The clean copy of a song on Deezer. undefined = no explicit copy found (keep the song as it
 * is); null = only the explicit version exists; otherwise its ISRC and album.
 */
export async function findClean(s: Pick<Song, 'baseTitle' | 'version' | 'durationMs' | 'deezer'>, artist: string | undefined, signal?: AbortSignal): Promise<CleanPick | undefined> {
  if (!artist) return undefined;
  const q = `artist:"${artist.replace(/"/g, '')}" track:"${s.baseTitle.replace(/"/g, '')}"`;
  const r = await dz<any>(`search?q=${encodeURIComponent(q)}&limit=50`, signal, DAY);
  const ref = s.deezer?.durationMs ?? s.durationMs;
  const version = s.version ? key(s.version) : '';
  const same = (r?.data ?? []).filter((d: any) => {
    const p = parseTitle(`${d.title ?? ''}`);
    return (
      p.baseKey === key(s.baseTitle) &&
      (p.version ? key(p.version) : '') === version &&
      (!ref || !d.duration || Math.abs(d.duration * 1000 - ref) <= 6000)
    );
  });
  if (!same.length) return undefined;
  const explicit = s.deezer?.explicit || same.some((d: any) => d.explicit_content_lyrics === DZ_EXPLICIT || d.explicit_lyrics === true);
  if (!explicit) return undefined; // no swearing: keep it
  const edited = same.find((d: any) => d.explicit_content_lyrics === DZ_EDITED);
  if (!edited) return null; // only the explicit version
  const full = await dz<any>(`track/${edited.id}`, signal, DAY);
  return { isrc: full?.isrc || undefined, album: edited.album?.title };
}

/**
 * The ISRC each song's line in the playlist file carries: it is how Soundiiz picks the exact
 * recording, and a code Apple Music does not have makes it drop the song. Apple never says the
 * ISRC of its tracks, so a code is only sent when Apple has the very record it comes from:
 *  - Deezer says it is this song (same title and version), not the clean copy, with the length
 *    of the Apple Music track (±6 s, `refMs`) ("Amen" by Drake carried Meek Mill's "Amen");
 *  - and Apple Music has that record (its barcode on Deezer, looked up on Apple): "Headlines"
 *    carried the code of an unofficial compilation of the same length that Apple does not have,
 *    and Slim Thug's "Give It Up" one of an edition Apple does not sell (Apple has another).
 * Candidates, in this order: the song's own codes (the one Deezer labels explicit first: the
 * original and its clean copy share title and length, so a song can hold both), its Deezer copy,
 * then a Deezer search for the same title, version and length. '' = none is on Apple: the line
 * goes without a code and Soundiiz finds the song by its Apple Music name and track id. If Apple
 * does not answer, the first candidate that fits is taken, as before.
 */
export async function originalIsrcs(songs: Song[], signal?: AbortSignal, artistOf?: (s: Song) => string | undefined, refMs?: Map<string, number>): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ask = (path: string) =>
    dz<any>(path, signal, 7 * DAY).catch((e) => {
      if (signal?.aborted) throw e;
      return null;
    });
  // "(Clean)", "[Edited]"… in a title: never for a song that does not say so itself.
  const cleanWord = /\b(clean|edited|radio edit)\b/i;
  type Cand = { isrc?: string; trackId: number; albumId?: number; explicit?: number };
  const fitsFor = (s: Song) => {
    const ref = refMs?.get(s.id) ?? s.durationMs ?? s.deezer?.durationMs;
    const version = s.version ? key(s.version) : '';
    return (d: any) => {
      if (!d?.id) return false;
      const p = parseTitle(`${d.title ?? ''}`);
      return (
        p.baseKey === key(s.baseTitle) &&
        (p.version ? key(p.version) : '') === version &&
        (!cleanWord.test(d.title) || cleanWord.test(s.title)) &&
        d.explicit_content_lyrics !== DZ_EDITED &&
        (!ref || !d.duration || Math.abs(d.duration * 1000 - ref) <= 6000)
      );
    };
  };
  const byExplicit = (list: Cand[]) => [...list.filter((c) => c.explicit === DZ_EXPLICIT), ...list.filter((c) => c.explicit !== DZ_EXPLICIT)];
  // Own codes and Deezer copy.
  const ownCands = async (s: Song): Promise<Cand[]> => {
    const fits = fitsFor(s);
    const list: Cand[] = [];
    for (const isrc of [...new Set([s.originalIsrc, ...s.isrcs].filter((x): x is string => !!x))].slice(0, 6)) {
      const t = await ask(`track/isrc:${isrc}`);
      if (fits(t)) list.push({ isrc, trackId: t.id, albumId: t.album?.id, explicit: t.explicit_content_lyrics });
    }
    if (s.deezer?.id && !list.some((c) => c.trackId === s.deezer!.id)) {
      const t = await ask(`track/${s.deezer.id}`);
      if (t?.isrc && fits(t)) list.push({ isrc: t.isrc, trackId: t.id, albumId: t.album?.id, explicit: t.explicit_content_lyrics });
    }
    return byExplicit(list);
  };
  // The same song found by a Deezer search (its code is asked only if it is chosen).
  const searchCands = async (s: Song): Promise<Cand[]> => {
    const artist = artistOf?.(s) ?? s.mainArtists[0];
    if (!artist) return [];
    const fits = fitsFor(s);
    let r = await ask(`search?q=${encodeURIComponent(`artist:"${artist.replace(/"/g, '')}" track:"${s.baseTitle.replace(/"/g, '')}"`)}&limit=50`);
    // Deezer's field search sometimes answers nothing (December 2026, "Headlines" by Drake):
    // a plain search then, with the same checks.
    if (!(r?.data ?? []).some(fits)) r = await ask(`search?q=${encodeURIComponent(`${artist} ${s.baseTitle}`)}&limit=50`);
    return byExplicit((r?.data ?? []).filter(fits).slice(0, 8).map((d: any) => ({ trackId: d.id, albumId: d.album?.id, explicit: d.explicit_content_lyrics })));
  };
  // Is this Deezer record on Apple Music? Its barcode, looked up on Apple 150 at a time (the
  // answer does not repeat the barcode: a record counts when Apple returns one with its name).
  const onApple = new Map<number, boolean>();
  let appleOk = true;
  const checkAlbums = async (ids: number[]) => {
    const todo = [...new Set(ids)].filter((id) => !onApple.has(id));
    const info = new Map<number, { upc: string; name: string }>();
    await pool(todo, 4, async (id) => {
      const a = await ask(`album/${id}`);
      if (a?.upc) info.set(id, { upc: String(a.upc), name: albumKey(a.title ?? '') });
      else onApple.set(id, false);
    });
    const list = [...info.entries()];
    for (let i = 0; i < list.length; i += 150) {
      const batch = list.slice(i, i + 150);
      const found = await itunes<{ wrapperType?: string; collectionName?: string }>(`lookup?upc=${batch.map(([, x]) => x.upc).join(',')}`, signal, 7 * DAY).catch((e) => {
        if (signal?.aborted) throw e;
        return null;
      });
      if (!found) {
        appleOk = false;
        continue;
      }
      const names = new Set(found.filter((c) => c.wrapperType === 'collection').map((c) => albumKey(c.collectionName ?? '')));
      for (const [id, x] of batch) onApple.set(id, names.has(x.name));
    }
  };
  const choose = async (s: Song, cands: Cand[]): Promise<boolean> => {
    const hit = cands.find((c) => c.albumId && onApple.get(c.albumId));
    if (!hit) return false;
    const isrc = hit.isrc ?? (await ask(`track/${hit.trackId}`))?.isrc;
    if (isrc) out.set(s.id, isrc);
    return !!isrc;
  };
  // 1. Own codes and Deezer copies, every song; their records checked on Apple together.
  const own = new Map<string, Cand[]>();
  await pool(songs, 4, async (s) => void own.set(s.id, await ownCands(s)));
  await checkAlbums([...own.values()].flat().map((c) => c.albumId!).filter(Boolean));
  const rest: Song[] = [];
  for (const s of songs) if (!(await choose(s, own.get(s.id) ?? []))) rest.push(s);
  // 2. The others: a Deezer search, its records checked on Apple too.
  const found = new Map<string, Cand[]>();
  await pool(rest, 4, async (s) => void found.set(s.id, await searchCands(s)));
  await checkAlbums([...found.values()].flat().map((c) => c.albumId!).filter(Boolean));
  for (const s of rest) {
    if (await choose(s, found.get(s.id) ?? [])) continue;
    // Apple did not answer: the first candidate that fits, as before the check existed.
    const first: Cand | undefined = appleOk ? undefined : [...(own.get(s.id) ?? []), ...(found.get(s.id) ?? [])][0];
    const isrc = first ? (first.isrc ?? (await ask(`track/${first.trackId}`))?.isrc) : undefined;
    out.set(s.id, isrc ?? '');
  }
  return out;
}

/** Runs `work` over `items`, `n` at a time. */
async function pool<T>(items: T[], n: number, work: (x: T) => Promise<void>) {
  const queue = [...items];
  await Promise.all(Array.from({ length: n }, async () => {
    for (let x = queue.shift(); x !== undefined; x = queue.shift()) await work(x);
  }));
}

/**
 * Songs whose Apple Music copy we know is the clean one ("cleaned"): is the original there too?
 * Apple's search often shows only the clean copy ("Fair Trade", "Big Shot"…) though the original
 * is there, and then the file would go without the original's code and bring in the clean one.
 * Reliable check: the original's record on Deezer (by its ISRC) → its barcode → that record on
 * Apple Music; if it has the track and it is not the clean copy, the original is there: its
 * names go in the file. If not (CHASE B's "Ring Ring"), Apple only has the clean copy.
 */
export async function appleOriginals(songs: Song[], tags: Map<string, AppleTags>, originals: Map<string, string>, signal?: AbortSignal): Promise<Map<string, AppleTags>> {
  const out = new Map(tags);
  const ask = <T>(load: () => Promise<T>) =>
    load().catch((e) => {
      if (signal?.aborted) throw e;
      return null;
    });
  const sameName = (s: Song, title: string) => {
    const p = parseTitle(title);
    return p.baseKey === key(s.baseTitle) && (p.version ? key(p.version) : '') === (s.version ? key(s.version) : '');
  };
  // A Deezer track → its record's barcode → that record on Apple Music: its original copy, if any.
  const onApple = async (s: Song, tag: AppleTags, dzTrack: any, sameAlbumOnly: boolean): Promise<AppleTrack | undefined> => {
    if (!dzTrack?.album?.id || dzTrack.explicit_content_lyrics === DZ_EDITED) return;
    const album = await ask(() => dz<any>(`album/${dzTrack.album.id}`, signal, 7 * DAY));
    if (!album?.upc) return;
    const found = (await ask(() => itunes<AppleTrack>(`lookup?upc=${album.upc}&entity=song&limit=200`, signal))) ?? [];
    const same = found.filter((x) => x.wrapperType === 'track' && x.isStreamable !== false && !isCleanCopy(x) && sameName(s, x.trackName));
    // The copy on the record with the same name as the clean one's first (Apple can list the
    // track on several records with that barcode).
    return same.find((x) => x.collectionName === tag.album) ?? (sameAlbumOnly ? undefined : same[0]);
  };
  for (const s of songs) {
    const tag = tags.get(s.id);
    if (tag?.explicitness !== 'cleaned') continue;
    let hit: AppleTrack | undefined;
    let found: string | undefined;
    const isrc = originals.get(s.id) ?? s.originalIsrc;
    if (isrc) hit = await onApple(s, tag, await ask(() => dz<any>(`track/isrc:${isrc}`, signal, 7 * DAY)), false);
    // No original known: the clean copy can be a different mix with another length ("Eaters":
    // 4:21 clean, 3:43 original), so it was not found by length. Deezer's explicit copy with the
    // same title and version, by the same artist, whatever its length; accepted only on a record
    // with the same name as the clean copy's on Apple Music.
    if (!hit) {
      const artists = [...new Set([...s.mainArtists.slice(0, 3), ...tag.artist.split(/\s*(?:,|&)\s*/).slice(0, 2)])].filter(Boolean);
      for (const a of artists) {
        const r = await ask(() => dz<any>(`search?q=${encodeURIComponent(`artist:"${a.replace(/"/g, '')}" track:"${s.baseTitle.replace(/"/g, '')}"`)}&limit=50`, signal, 7 * DAY));
        const cands = (r?.data ?? []).filter((d: any) => d.explicit_content_lyrics === DZ_EXPLICIT && sameName(s, `${d.title ?? ''}`)).slice(0, 3);
        for (const d of cands) {
          if (hit) break;
          hit = await onApple(s, tag, d, true);
          if (hit) found = (await ask(() => dz<any>(`track/${d.id}`, signal, 7 * DAY)))?.isrc || undefined;
        }
        if (hit) break;
      }
    }
    // Without Deezer (it lacks the record, or its barcode is not Apple's): Apple's own original
    // of that record. Apple's search often hides it ("Birds In The Trap Sing McKnight" only shows
    // its clean copy), but the artist's album list has both: the album with the same name that is
    // not the clean copy, and on it the track with the same title and version.
    const cleanId = (tag.url ?? s.apple?.url ?? '').match(/[?&]i=(\d+)/)?.[1];
    if (!hit && tag.album && cleanId) {
      const artistId = (await ask(() => itunes<AppleTrack>(`lookup?id=${cleanId}`, signal, 7 * DAY)))?.[0]?.artistId;
      const albums = artistId
        ? (await Promise.all([`lookup?id=${artistId}&entity=album&limit=200`, `lookup?id=${artistId}&entity=album&limit=200&sort=recent`].map((q) => ask(() => itunes<any>(q, signal, 7 * DAY))))).flat()
        : [];
      const originalsOf = [...new Map(albums.filter((x: any) => x?.wrapperType === 'collection' && x.collectionName === tag.album && x.collectionExplicitness !== 'cleaned').map((x: any) => [x.collectionId, x])).values()];
      for (const x of originalsOf.slice(0, 3)) {
        const tracks = (await ask(() => itunes<AppleTrack>(`lookup?id=${x.collectionId}&entity=song&limit=200`, signal, 7 * DAY))) ?? [];
        hit = tracks.find((t) => t.wrapperType === 'track' && t.isStreamable !== false && !isCleanCopy(t) && sameName(s, t.trackName));
        if (hit) break;
      }
    }
    if (hit?.artistName) out.set(s.id, { ...tag, url: cleanUrl(hit.trackViewUrl), title: hit.trackName, artist: hit.artistName, album: hit.collectionName ?? tag.album, explicitness: hit.trackExplicitness ?? 'explicit', ...(found && { isrc: found, durationMs: hit.trackTimeMillis }) });
  }
  return out;
}
