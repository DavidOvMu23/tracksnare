import { mapRelationship, roleInArtistCredit, type MBCredit } from './credits';
import { buildSongs, isProperRelease, type DeezerMatch, type Observation } from './merge';
import type { CleanPick } from './clean';
import { fold, key, nameId, parseTitle, sameTitle, splitNames } from './normalize';

/**
 * Whether a track found by ISRC has the song's title (an ISRC in a database can be wrong: a
 * Boiler Room cut of "Champions" carried the code of an ocean-sounds track). Featurings, versions,
 * punctuation and case ignored; one title may add words at the end of the other ("Song" and "Song
 * Part II"), never letters to a word ("A" is not "Amor"); Deezer's asterisks stand for letters.
 * Not normalize.ts's `sameTitle`, which is exact.
 */
export const isrcTitleFits = (a = '', b = '') => {
  const x = parseTitle(a);
  const y = parseTitle(b);
  if (!x.baseKey || !y.baseKey) return false;
  if (x.baseKey === y.baseKey || sameTitle(x.base, y.base) || sameTitle(y.base, x.base)) return true;
  const words = (t: string) => fold(t).split(/[^a-z0-9$]+/).filter(Boolean);
  const [p, q] = [words(x.base), words(y.base)].sort((m, n) => m.length - n.length);
  return p.length > 0 && p.every((w, i) => w === q[i]);
};
import { AppleIndex, appleArtistSongs, appleByUpc, albumDateOf, appleCatalog, appleOnlySongs, appleSearch, appleTags, deadAppleLinks, toMatch, type AppleMatch, type AppleTags, type AppleTrack } from './apple';
import { apiStatus, discogs, discogsIdFrom, discogsObservations, genius, geniusObservations, geniusSlugFrom, sameArtistBySongs } from './extra-sources';
import { isBlocked, requestCounts } from './http';
import { cleanUrl, matchDeezer } from './platforms';
import { ARTIST_INC, dz, mb } from './sources';
import { artistPhoto } from './photo';
import { type ArtistInfo, type Depth, type Identity, type Platform, type PlatformLinks, type Progress, type Release, type ResearchResult, type Role, type Song, type Source } from './types';

/**
 * Research of one artist, entirely in the browser:
 *  1. Identity: MusicBrainz artist + every other name of the same person (pseudonyms, legal name)
 *     and their direct credits (producer, vocals, instruments, writing…) — 1 request per identity.
 *  2. Songs: every release where any identity appears on a track (own albums, singles, other
 *     artists' songs) with tracks, ISRCs and credits — ~100 tracks per request.
 *  3. Credits not on those releases: batched lookups (25 recordings per request).
 *  4. Writing credits: compositions matched to songs already found; the rest looked up.
 *  5. Deezer check by ISRC: confirms main/featured officially, adds the ISRC, length and date (data only: no covers or previews).
 * Results are emitted progressively so the user can use them before the end.
 */

import { RESULT_VERSION } from './version';
export { RESULT_VERSION };

// Two levels. Quick: caps that keep a big artist within a few minutes. Deep: no caps at all
// plus a song-by-song Apple Music pass (results come before speed, December 2026).
const QUICK = {
  MAX_IDENTITIES: 20,
  MAX_RELEASE_PAGES_PER_IDENTITY: 80,
  MAX_GROUP_PAGES: 4,
  MAX_UNMATCHED_WORKS: 40,
  MAX_RECORDING_PAGES: 30,
  MAX_RELEASE_CREDITS: 25,
  MAX_DEEZER_SEARCHES: 400,
  MAX_DISCOGS_PAGES: 5,
  MAX_DISCOGS_RELEASES: 60,
  MAX_GENIUS_PAGES: 8,
  MAX_GENIUS_SONGS: 300,
  MAX_DEEZER_CHECKS: 900,
};
const DEEP = Object.fromEntries(Object.keys(QUICK).map((k) => [k, Infinity])) as typeof QUICK;

export interface ResearchCallbacks {
  onProgress: (p: Progress) => void;
  onPartial: (r: ResearchResult) => void;
  signal?: AbortSignal;
  depth?: Depth;
  /**
   * Bands (MusicBrainz ids) whose songs the visitor added to the search: all their songs count,
   * as band songs, even with no proof the artist is on them. Other bands' songs only count with
   * that proof.
   */
  bands?: string[];
}

/** Names once each (case and accents ignored; scripts with no Latin letters kept as they are), without `except`. */
function uniqueNames(names: string[], except?: string): string[] {
  const id = nameId;
  const out: string[] = [];
  for (const n of names) if (n && id(n) !== id(except ?? '') && !out.some((m) => id(m) === id(n))) out.push(n);
  return out;
}

/** Runs `fn` over `items` with at most `n` running at once. */
async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}

function toRelease(r: any, artistName?: string): Release {
  const rg = r['release-group'] ?? {};
  return {
    id: r.id,
    groupId: rg.id,
    title: r.title,
    date: r.date || rg['first-release-date'] || undefined,
    type: rg['primary-type'] ?? undefined,
    secondary: rg['secondary-types'] ?? [],
    status: r.status ?? undefined,
    artist: artistName ?? r['artist-credit']?.map((c: any) => c.name + (c.joinphrase ?? '')).join(''),
    links: streamingLinks(r.relations),
    barcode: /^\d{8,14}$/.test(r.barcode ?? '') ? r.barcode : undefined,
  };
}

const STREAMING_HOSTS: [RegExp, Platform][] = [
  [/^open\.spotify\.com$/, 'spotify'],
  [/^(music|itunes|geo\.music)\.apple\.com$/, 'apple'],
  [/^music\.youtube\.com$/, 'youtube'],
  [/^(www\.)?deezer\.com$/, 'deezer'],
  [/^music\.amazon\.[a-z.]+$/, 'amazon'],
  [/^(listen\.)?tidal\.com$/, 'tidal'],
];

/** Streaming pages linked to a release in MusicBrainz (verified by its editors). */
export function streamingLinks(relations: any[] = []): PlatformLinks | undefined {
  const links: PlatformLinks = {};
  for (const rel of relations) {
    if (rel.type !== 'streaming' && rel.type !== 'free streaming') continue;
    const url = rel.url?.resource as string | undefined;
    if (!url) continue;
    let host: string;
    try {
      host = new URL(url).hostname;
    } catch {
      continue;
    }
    const hit = STREAMING_HOSTS.find(([re]) => re.test(host));
    if (hit && !links[hit[1]]) links[hit[1]] = url;
  }
  return Object.keys(links).length ? links : undefined;
}

function linksFromUrls(relations: any[] = []): ArtistInfo['links'] {
  const links: ArtistInfo['links'] = {};
  for (const r of relations) {
    const u: string = r.url?.resource ?? '';
    if (/deezer\.com\/(?:\w+\/)?artist\/(\d+)/.test(u)) links.deezer ??= u.match(/artist\/(\d+)/)![1];
    else if (/open\.spotify\.com\/artist\//.test(u)) links.spotify ??= u;
    else if (/music\.apple\.com\/.*artist\//.test(u)) links.apple ??= u;
    else if (/wikidata\.org\/wiki\/Q/.test(u)) links.wikidata ??= u;
    else if (/youtube\.com\//.test(u)) links.youtube ??= u;
  }
  return links;
}

export async function research(mbid: string, cb: ResearchCallbacks): Promise<ResearchResult> {
  const { signal } = cb;
  const depth: Depth = cb.depth ?? 'deep';
  const bandIds = new Set(cb.bands ?? []);
  const {
    MAX_IDENTITIES, MAX_RELEASE_PAGES_PER_IDENTITY, MAX_GROUP_PAGES, MAX_UNMATCHED_WORKS, MAX_RECORDING_PAGES, MAX_RELEASE_CREDITS,
    MAX_DEEZER_SEARCHES, MAX_DISCOGS_PAGES, MAX_DISCOGS_RELEASES, MAX_GENIUS_PAGES, MAX_GENIUS_SONGS, MAX_DEEZER_CHECKS,
  } = depth === 'quick' ? QUICK : DEEP;
  const observations: Observation[] = [];
  const deezer = new Map<string, DeezerMatch>();
  const notes: string[] = [];
  let artist!: ArtistInfo;
  let lastEmit = 0;
  let phase: Progress['phase'] = 'identity';
  let ratio = 0;
  let message = 'Identificando al artista…';
  let songs: Song[] = [];

  const nameKeys = new Set<string>();
  const buildStats = { groupSongsWithoutArtist: 0 };
  const sourcesUsed: Source[] = ['musicbrainz', 'deezer'];
  let configured = { genius: false, discogs: false };
  const checked: Platform[] = ['deezer'];
  let appleStats: Record<string, number> | undefined;
  // Developer timing: time per step (by the label of its message) and requests per source.
  const startedAt = Date.now();
  const requestsBefore = requestCounts();
  const stepTimes = new Map<string, number>();
  const stepSongs = new Map<string, [number, number]>();
  let stepLabel = 'Identificando al artista';
  let stepSince = startedAt;
  const closeStep = (next: string) => {
    if (next === stepLabel) return;
    stepTimes.set(stepLabel, (stepTimes.get(stepLabel) ?? 0) + Date.now() - stepSince);
    stepSongs.set(stepLabel, [songs.length, songs.filter((s) => s.apple).length]);
    stepLabel = next;
    stepSince = Date.now();
  };
  let timing: ResearchResult['timing'];
  const result = (): ResearchResult => ({ artist, songs, notes, sources: sourcesUsed, configured, checked, cleanChecked, linksResolved: true, depth, bands: [...bandIds], appleStats, timing, version: RESULT_VERSION });
  const appleByRecording = new Map<string, AppleMatch>();
  const cleanByDeezer = new Map<number, CleanPick>();
  let cleanChecked = false;
  const appleIndex = new AppleIndex();
  const rebuild = () => {
    songs = buildSongs({ observations, deezer, deezerByRecording, appleByRecording, cleanByDeezer, artistNameKeys: nameKeys, bandIds, stats: buildStats });
    return songs;
  };
  const progress = (force = false) => {
    cb.onProgress({ phase, message, ratio, songs: songs.length });
    if (artist && (force || Date.now() - lastEmit > 1200)) {
      lastEmit = Date.now();
      rebuild();
      cb.onPartial(result());
      cb.onProgress({ phase, message, ratio, songs: songs.length });
    }
  };
  const step = (p: Progress['phase'], r: number, m: string) => {
    closeStep(m.split(/[:…]/)[0].trim());
    phase = p;
    ratio = r;
    message = m;
    progress();
  };

  // ---------- Deezer check, running in parallel with MusicBrainz (different rate limits) ----------
  // Two kinds of work share Deezer's rate limit: ISRC checks, and searches for songs
  // without ISRC (accepted only when title, version, artist and duration match).
  const dzQueue: ({ isrcs: string[]; title: string } | { song: Song })[] = [];
  const dzQueued = new Set<string>();
  const dzSearched = new Set<string>();
  const deezerByRecording = new Map<string, DeezerMatch>();
  const queueSearches = () => {
    rebuild();
    const pending = songs
      .filter((s) => !s.isrcs.length && !s.deezer && s.mainArtists.length && !s.recordingIds.some((id) => dzSearched.has(id)))
      .sort((a, b) => Number(b.roles.includes('main') || b.roles.includes('featured')) - Number(a.roles.includes('main') || a.roles.includes('featured')));
    for (const s of pending) {
      if (dzSearched.size >= MAX_DEEZER_SEARCHES) break;
      s.recordingIds.forEach((id) => dzSearched.add(id));
      dzJobs++;
      dzQueue.push({ song: s });
    }
  };
  let dzChecked = 0;
  let dzJobs = 0;
  let dzStop = false;
  // A recording can have several ISRCs and Deezer may know only one of them: they are tried in order.
  const verifyIsrc = (isrcs: string[], title: string) => {
    const list = [...new Set(isrcs.map((i) => i.toUpperCase()))];
    if (!list.length || list.some((u) => dzQueued.has(u)) || dzQueued.size >= MAX_DEEZER_CHECKS) return;
    list.forEach((u) => dzQueued.add(u));
    dzJobs++;
    dzQueue.push({ isrcs: list, title });
  };
  // Three requests in flight; the Deezer lane keeps the pace under its limit (50 per 5 s).
  const dzOne = async () => {
    while (!signal?.aborted) {
      const job = dzQueue.shift();
      if (!job) {
        if (dzStop) break;
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      if ('song' in job) {
        const s = job.song;
        const q = `artist:"${s.mainArtists[0].replace(/"/g, '')}" track:"${s.baseTitle.replace(/"/g, '')}"`;
        const d = await dz<any>(`search?q=${encodeURIComponent(q)}&limit=25`, signal).catch(() => null);
        let hit = matchDeezer(s, d?.data ?? [], true);
        // Deezer may spell the artist differently ("J.I.D" for "JID"): a free-text search,
        // with the same strict matching of title, version, artist and duration.
        if (!hit) {
          const d2 = await dz<any>(`search?q=${encodeURIComponent(`${s.mainArtists[0]} ${s.baseTitle}`)}&limit=25`, signal).catch(() => null);
          hit = matchDeezer(s, d2?.data ?? [], true);
        }
        dzChecked++;
        if (hit) {
          const m: DeezerMatch = {
            id: hit.id,
            title: hit.title,
            url: hit.link ?? `https://www.deezer.com/track/${hit.id}`,
            cover: hit.album?.cover_medium,
            albumTitle: hit.album?.title,
            albumId: hit.album?.id,
            durationMs: hit.duration ? hit.duration * 1000 : undefined,
            preview: hit.preview || undefined,
            contributors: [],
            explicit: hit.explicit_content_lyrics,
          };
          for (const id of s.recordingIds) deezerByRecording.set(id, m);
        }
        continue;
      }
      let t: any = null;
      let isrc = '';
      for (const i of job.isrcs) {
        t = await dz<any>(`track/isrc:${i}`, signal).catch(() => null);
        isrc = i;
        // ISRCs in databases are sometimes wrong (a Boiler Room cut of "Champions" carries the
        // code of an ocean-sounds track): the title has to match too.
        if (t?.id && !isrcTitleFits(t.title, job.title)) t = null;
        if (t?.id) break;
      }
      dzChecked++;
      if (t?.id) {
        deezer.set(isrc, {
          id: t.id,
          title: t.title,
          url: t.link ?? `https://www.deezer.com/track/${t.id}`,
          cover: t.album?.cover_medium,
          albumTitle: t.album?.title,
          albumId: t.album?.id,
          date: t.release_date || undefined,
          durationMs: t.duration ? t.duration * 1000 : undefined,
          preview: t.preview || undefined,
          contributors: (t.contributors ?? []).map((c: any) => ({ name: c.name, role: c.role })),
          explicit: t.explicit_content_lyrics,
        });
      }
    }
  };
  const dzWorker = Promise.all([dzOne(), dzOne(), dzOne()]);
  // The Apple Music rounds run until this is set (the last sweep, or the search failing).
  let appleFinal = false;
  const pushObs = (o: Observation) => {
    observations.push(o);
    verifyIsrc(o.isrcs, o.title);
  };

  try {
  // ---------- 1. Identity ----------
  step('identity', 0.02, 'Identificando al artista y sus otros nombres…');
  const INC = ARTIST_INC;
  const main = await mb<any>(`artist/${mbid}?inc=${INC}`, signal);
  if (!main) throw new Error('No se ha encontrado el artista en MusicBrainz.');

  const identities: Identity[] = [{ id: main.id, name: main.name, kind: 'main', note: 'Artista' }];
  const lookups = new Map<string, any>([[main.id, main]]);
  const queue: any[] = [main];
  while (queue.length && identities.length < MAX_IDENTITIES) {
    const a = queue.shift();
    for (const r of a.relations ?? []) {
      if (r['target-type'] !== 'artist' || identities.some((i) => i.id === r.artist.id)) continue;
      if (r.type === 'is person') {
        // Backward from a stage name = the real person; forward from the person = another stage name.
        const isLegalName = r.direction === 'backward';
        identities.push({ id: r.artist.id, name: r.artist.name, kind: isLegalName ? 'person' : 'alias', note: isLegalName ? 'Nombre real' : `Otro nombre artístico` });
        step('identity', 0.02 + identities.length * 0.005, `Encontrado otro nombre: ${r.artist.name}…`);
        const full = await mb<any>(`artist/${r.artist.id}?inc=${INC}`, signal);
        if (full) {
          lookups.set(full.id, full);
          queue.push(full);
        }
      } else if (r.type === 'member of band' && r.direction === 'forward' && a.id === main.id) {
        identities.push({ id: r.artist.id, name: r.artist.name, kind: 'group', note: 'Grupo del que es miembro' });
        const full = await mb<any>(`artist/${r.artist.id}?inc=url-rels`, signal);
        if (full) lookups.set(full.id, full);
      }
    }
  }
  for (const i of identities) if (i.kind !== 'group') nameKeys.add(key(i.name));
  for (const a of main.aliases ?? []) nameKeys.add(key(a.name));
  const performIds = new Set(identities.filter((i) => i.kind !== 'group').map((i) => i.id));

  // Every name MusicBrainz knows (spellings, legal name, other scripts): Apple and Genius search
  // by name, and a record may be published under any of them.
  const searchNames = uniqueNames((main.aliases ?? []).map((a: any) => a.name), main.name);

  artist = {
    mbid: main.id,
    name: main.name,
    disambiguation: main.disambiguation || undefined,
    country: main.area?.name ?? main.country,
    type: main.type,
    lifeSpan: main['life-span'],
    // Shown: the names it really uses (artist and legal names), not misspellings or hints.
    // Searched: all of them (see searchNames).
    aliases: uniqueNames((main.aliases ?? []).filter((a: any) => a.type === 'Artist name' || a.type === 'Legal name').map((a: any) => a.name), main.name),
    identities,
    links: linksFromUrls(main.relations),
  };
  // The photo is not taken from Deezer (its terms do not allow it): Wikimedia Commons, with its
  // author and licence (photo.ts). Not awaited: it only asks Wikimedia and never delays the search.
  const shown = artist;
  void artistPhoto(main.id).then((ph) => {
    if (ph) shown.image = ph.url;
  });
  progress(true);

  // ---------- Apple Music: the artist's whole catalogue, in parallel (its own rate limit) ----------
  // Every name: a record may be published as "Travi$ Scott". A homonym's catalogue does no harm,
  // since a song still has to match title, artist and duration.
  const appleNames = uniqueNames([...identities.filter((i) => i.kind === 'main' || i.kind === 'alias').map((i) => i.name), ...searchNames]);
  // Kept for the end: songs of it that no other source knows are added (step 6).
  let appleCatalogTracks: AppleTrack[] = [];
  const appleCatalogTask = appleCatalog(appleNames, signal)
    .then((tracks) => {
      appleCatalogTracks = tracks;
      appleIndex.add(tracks);
    })
    .then(() => true, (e) => {
      if ((e as Error).name === 'AbortError') throw e;
      return false;
    });
  // The catalogues of the bands added to the search, after theirs: their songs are confirmed on
  // Apple Music from them first (and, like any song, from their albums' barcodes and searches).
  const bandNames = uniqueNames(identities.filter((i) => i.kind === 'group' && bandIds.has(i.id)).map((i) => i.name));
  let bandCatalogFailed = false;
  const bandCatalogTask = appleCatalogTask
    .then(async () => {
      if (bandNames.length) appleIndex.add(await appleCatalog(bandNames, signal));
    })
    .catch((e) => {
      if ((e as Error).name === 'AbortError') throw e;
      bandCatalogFailed = true;
    });
  bandCatalogTask.catch(() => {}); // an abort is reported by the main flow

  // Apple Music works while MusicBrainz is still searching (separate rate limits): each round
  // checks by barcode the albums of the songs found so far and, in a deep search, searches one by
  // one the songs Deezer has already confirmed. Nothing is asked twice. The final sweep
  // (appleRound(true)) does the rest and the catalogues of the other artists.
  let appleOk = false;
  let appleErrors = 0;
  const appleDone = { upcs: new Set<string>(), dzAlbums: new Set<number>(), terms: new Set<string>(), artists: new Set<string>() };
  // A failed request is not marked as done: the next round (and the final sweep) tries it again.
  const soft = async <T,>(p: Promise<T[]>, undo: () => void): Promise<T[]> =>
    p.catch((e) => {
      if ((e as Error).name === 'AbortError') throw e;
      appleErrors++;
      undo();
      return [];
    });
  const matchApple = () => {
    rebuild();
    for (const s of songs) {
      if (s.apple || !s.onStreaming) continue;
      const m = appleIndex.match(s);
      if (m) s.recordingIds.forEach((id) => appleByRecording.set(id, m));
    }
    rebuild();
  };
  const missingOnApple = () => songs.filter((s) => s.onStreaming && !s.apple);
  const deezerOf = (s: Song) => s.isrcs.map((i) => deezer.get(i)).find(Boolean) ?? s.recordingIds.map((id) => deezerByRecording.get(id)).find(Boolean);
  const appleRound = async (final: boolean, report?: (m: string) => void) => {
    const stage = (name: string) => (final ? `final-${name}` : name);
    // Only what still fails in the last sweep is reported.
    if (final) appleErrors = 0;
    matchApple();
    let missing = missingOnApple();
    // Barcodes: of the MusicBrainz releases, and of the Deezer albums (their digital edition,
    // the one Apple sells).
    const dzIds = [...new Set(missing.map((s) => deezerOf(s)?.albumId).filter((x): x is number => !!x))].filter((id) => !appleDone.dzAlbums.has(id));
    const upcs = new Set<string>();
    let got = 0;
    await pool(dzIds, 3, async (id) => {
      appleDone.dzAlbums.add(id);
      const a = await dz<any>(`album/${id}`, signal).catch((e) => {
        if ((e as Error).name === 'AbortError') throw e;
        appleDone.dzAlbums.delete(id);
        return null;
      });
      if (a?.upc) upcs.add(String(a.upc));
      report?.(`Comprobando en Apple Music: ${++got} de ${dzIds.length} discos…`);
    });
    for (const s of missing) for (const r of [s.album, ...s.releases]) if (r?.barcode) upcs.add(r.barcode);
    const newUpcs = [...upcs].filter((u) => !appleDone.upcs.has(u));
    newUpcs.forEach((u) => appleDone.upcs.add(u));
    if (newUpcs.length) {
      appleIndex.add(await soft(appleByUpc(newUpcs, signal, (n) => report?.(`Comprobando en Apple Music: ${n} de ${newUpcs.length} discos…`)), () => newUpcs.forEach((u) => appleDone.upcs.delete(u))), stage('upc'));
      matchApple();
    }
    if (depth !== 'deep') return;
    // One search per song still missing. Before the end, only songs Deezer has confirmed (their
    // album barcode is already checked, so the search is really needed).
    missing = missingOnApple().filter((s) => final || deezerOf(s));
    const terms = [...new Set(missing.map((s) => `${s.mainArtists[0] ?? artist.name} ${s.baseTitle}`))].filter((t) => !appleDone.terms.has(t));
    for (let i = 0; i < terms.length; i++) {
      appleDone.terms.add(terms[i]);
      const term = terms[i];
      appleIndex.add(await soft(appleSearch(term, signal), () => appleDone.terms.delete(term)), stage('search'));
      report?.(`Buscando en Apple Music canción a canción: ${i + 1} de ${terms.length}…`);
      if ((i + 1) % 25 === 0) matchApple();
    }
    matchApple();
    if (!final) return;
    // Songs on someone else's records: first a quick list of that artist's songs (one request);
    // only if the song is still missing, that artist's whole catalogue, as before. Nothing is lost
    // and most collaborations are found by the quick list. (Searching the one record by name was
    // tried in December 2026: it found 1 song of 13.)
    const othersOf = () => {
      const m = new Map<string, string>();
      for (const s of missingOnApple()) for (const n of s.mainArtists) if (!nameKeys.has(key(n))) m.set(nameId(n), n);
      return m;
    };
    const quick = [...othersOf()].filter(([id]) => !appleDone.artists.has(`top:${id}`));
    for (let i = 0; i < quick.length; i++) {
      const [id, name] = quick[i];
      appleDone.artists.add(`top:${id}`);
      appleIndex.add(await soft(appleArtistSongs(name, signal), () => appleDone.artists.delete(`top:${id}`)), stage('others-top'));
      report?.(`Revisando en Apple Music las canciones de otros artistas: ${i + 1} de ${quick.length}…`);
      if ((i + 1) % 10 === 0) matchApple();
    }
    matchApple();
    const full = [...othersOf()].filter(([id]) => !appleDone.artists.has(id));
    for (let i = 0; i < full.length; i++) {
      const [id, name] = full[i];
      appleDone.artists.add(id);
      appleIndex.add(await soft(appleCatalog([name], signal), () => appleDone.artists.delete(id)), stage('others'));
      report?.(`Revisando en Apple Music los discos de otros artistas: ${i + 1} de ${full.length}…`);
    }
    matchApple();
  };
  const appleWorker = (async () => {
    appleOk = await appleCatalogTask;
    while (!appleFinal) {
      signal?.throwIfAborted();
      const t0 = Date.now();
      // Once the rest of the search is over, the round still running shows its counter.
      await appleRound(false, (m) => appleFinal && step('verify', 0.975, m));
      // A new round every few seconds at most: each one rebuilds the song list.
      if (!appleFinal) await new Promise((r) => setTimeout(r, Math.max(1000, 5000 - (Date.now() - t0))));
    }
  })();
  appleWorker.catch(() => {}); // an abort is reported by the main flow

  // ---------- Genius and Discogs (only if the server has their tokens), in parallel ----------
  const status = await apiStatus();
  configured = status;
  const extra = { done: 0, total: 0 };
  const persons = identities.filter((i) => i.kind !== 'group');

  // MusicBrainz's songs are in (its releases and loose recordings): a Genius artist found only
  // by name is checked against them.
  let songsFoundNow!: () => void;
  const songsFound = new Promise<void>((ok) => (songsFoundNow = ok));

  const discogsTask = (async () => {
    if (!status.discogs) return;
    const ids = new Set(persons.map((i) => discogsIdFrom(lookups.get(i.id)?.relations)).filter((x): x is number => !!x));
    if (!ids.size) {
      notes.push('Discogs: este artista no tiene su ficha de Discogs enlazada en MusicBrainz, así que no se ha consultado (para no confundirlo con otro del mismo nombre).');
      return;
    }
    sourcesUsed.push('discogs');
    // Releases where the artist is credited without being the main artist (production, features, writing…).
    const releaseIds: { id: number; role: string }[] = [];
    for (const id of ids) {
      for (let page = 1; page <= MAX_DISCOGS_PAGES; page++) {
        const r = await discogs<any>(`artists/${id}/releases?per_page=100&page=${page}&sort=year&sort_order=desc`, signal).catch(() => null);
        for (const x of r?.releases ?? []) {
          if (x.role === 'Main' || x.role === 'UnofficialRelease') continue;
          const rid = x.type === 'master' ? x.main_release : x.id;
          if (rid && !releaseIds.some((y) => y.id === rid)) releaseIds.push({ id: rid, role: x.role });
        }
        if (!r || page >= (r.pagination?.pages ?? 1)) break;
      }
    }
    // Productions and track credits first: they are what other sources miss most.
    const rank = (role: string) => (role === 'Producer' ? 0 : role === 'TrackAppearance' ? 1 : role === 'Appearance' ? 2 : 3);
    const todo = releaseIds.sort((a, b) => rank(a.role) - rank(b.role)).slice(0, MAX_DISCOGS_RELEASES);
    extra.total += todo.length;
    // Two requests in flight; the lane still spaces them to Discogs' 60/minute.
    await pool(todo, 2, async ({ id }) => {
      const rel = await discogs<any>(`releases/${id}`, signal).catch(() => null);
      if (rel) discogsObservations(rel, ids).forEach(pushObs);
      extra.done++;
    });
    if (releaseIds.length > todo.length) notes.push(`Discogs: se revisaron los ${todo.length} discos más recientes de ${releaseIds.length} en los que aparece acreditado.`);
  })().catch((e) => {
    if ((e as Error).name === 'AbortError') throw e;
    notes.push('Discogs no respondió; los resultados no incluyen sus créditos.');
  });

  const geniusTask = (async () => {
    if (!status.genius) return;
    // The Genius artist of each name (main name and aliases with music of their own): the page
    // MusicBrainz links when it links one; otherwise the one with that exact name, only if enough
    // of its songs are songs MusicBrainz found of them (a homonym's are not).
    const gids = new Set<number>();
    for (const ident of persons) {
      const r = await genius<any>(`search?q=${encodeURIComponent(ident.name)}&per_page=20`, signal).catch(() => null);
      const found: any[] = (r?.response?.hits ?? []).map((h: any) => h.result?.primary_artist).filter(Boolean);
      const slug = geniusSlugFrom(lookups.get(ident.id)?.relations);
      // (A link to a page Genius has since renamed finds nothing: then by name, checked.)
      const linked = slug && found.find((a) => String(a.url ?? '').toLowerCase().endsWith(`/artists/${slug}`));
      if (linked) {
        gids.add(linked.id);
        continue;
      }
      const hit = found.find((a) => key(a.name) === key(ident.name));
      if (!hit || gids.has(hit.id)) continue;
      await songsFound;
      const page = await genius<any>(`artists/${hit.id}/songs?per_page=50&page=1&sort=popularity`, signal).catch(() => null);
      const known = new Set(observations.filter((o) => o.credit?.evidence.source === 'musicbrainz').map((o) => parseTitle(o.title).baseKey));
      if (sameArtistBySongs((page?.response?.songs ?? []).map((x: any) => x.title ?? ''), known)) gids.add(hit.id);
    }
    // The other names too, but a Genius page with that name counts only if it says it is the
    // same person (the main name among its alternate names): "T. Scott" may be someone else.
    for (const name of searchNames.filter((n) => !persons.some((p) => key(p.name) === key(n)))) {
      const r = await genius<any>(`search?q=${encodeURIComponent(name)}&per_page=20`, signal).catch(() => null);
      const hit = (r?.response?.hits ?? []).map((h: any) => h.result?.primary_artist).find((a: any) => a && nameId(a.name) === nameId(name));
      if (!hit || gids.has(hit.id)) continue;
      const page = await genius<any>(`artists/${hit.id}`, signal).catch(() => null);
      const alt: string[] = page?.response?.artist?.alternate_names ?? [];
      if (alt.some((n) => key(n) === key(artist.name))) gids.add(hit.id);
    }
    if (!gids.size) return;
    sourcesUsed.push('genius');
    const songIds: number[] = [];
    for (const gid of gids) {
      for (let page = 1; page && page <= MAX_GENIUS_PAGES; ) {
        const r = await genius<any>(`artists/${gid}/songs?per_page=50&page=${page}&sort=popularity`, signal).catch(() => null);
        for (const s of r?.response?.songs ?? []) if (!songIds.includes(s.id)) songIds.push(s.id);
        page = r?.response?.next_page ?? 0;
      }
    }
    const todo = songIds.slice(0, MAX_GENIUS_SONGS);
    extra.total += todo.length;
    await pool(todo, 6, async (id) => {
      const r = await genius<any>(`songs/${id}?text_format=plain`, signal).catch(() => null);
      if (r?.response?.song) geniusObservations(r.response.song, gids).forEach(pushObs);
      extra.done++;
    });
    if (songIds.length > todo.length) notes.push(`Genius: se revisaron las ${todo.length} canciones más populares de ${songIds.length}.`);
  })().catch((e) => {
    if ((e as Error).name === 'AbortError') throw e;
    notes.push('Genius no respondió; los resultados no incluyen sus créditos.');
  });

  // ---------- 2. Songs from releases ----------
  const seenRecordings = new Set<string>();
  const withReleases = new Set<string>();
  // The legal-name identity rarely has tracks of its own but is cheap to check (one empty page).
  const people = identities;
  const totalIdentities = people.length;
  let idx = 0;
  for (const ident of people) {
    idx++;
    const isGroup = ident.kind === 'group';
    // Two browses: `artist` = its own releases (Rodeo); `track_artist` = releases of others where it
    // is on a track (features, compilations, DJ mixtapes). The second leaves out the first: with
    // only it, a song also found on a bootleg mixtape showed that mixtape as its album.
    for (const by of ['artist', 'track_artist'] as const) {
      let offset = 0;
      let total = Infinity;
      let pages = 0;
      const maxPages = isGroup ? MAX_GROUP_PAGES : MAX_RELEASE_PAGES_PER_IDENTITY;
      while (offset < total && pages < maxPages) {
        const res = await mb<any>(`release?${by}=${ident.id}&inc=recordings+artist-credits+isrcs+release-groups+url-rels&limit=100&offset=${offset}`, signal);
        pages++;
        if (!res) break;
        total = res['release-count'] ?? 0;
        const rels: any[] = res.releases ?? [];
        if (!rels.length) break;
        offset += rels.length;
        for (const r of rels) {
          const release = toRelease(r);
          for (const medium of r.media ?? []) {
            for (const t of medium.tracks ?? []) {
              const rec = t.recording;
              // Videos (music videos, documentaries on a digital deluxe) are not songs.
              if (!rec || rec.video) continue;
              const ac: MBCredit[] = t['artist-credit'] ?? rec['artist-credit'] ?? [];
              const found = roleInArtistCredit(ac, isGroup ? new Set([ident.id]) : performIds);
              if (!found) continue;
              seenRecordings.add(rec.id);
              const viaIdentity = identities.find((i) => i.id === found.artistId)!;
              const role: Role = isGroup ? 'group' : found.role;
              pushObs({
                recordingId: rec.id,
                title: rec.title ?? t.title,
                lengthMs: rec.length ?? t.length,
                isrcs: rec.isrcs ?? [],
                artistCredit: rec['artist-credit'] ?? ac,
                release,
                credit: {
                  role,
                  label: role === 'main' ? 'Artista principal' : role === 'featured' ? 'Featuring' : `Con ${ident.name}`,
                  credited: true,
                  evidence: {
                    source: 'musicbrainz',
                    detail: role === 'group' ? `Como miembro de ${ident.name}` : 'Aparece en el crédito de la canción',
                    as: viaIdentity.kind !== 'main' ? viaIdentity.name : found.creditedAs !== artist.name ? found.creditedAs : undefined,
                    scope: 'track',
                    url: `https://musicbrainz.org/recording/${rec.id}`,
                  },
                },
              });
            }
          }
        }
        const shown = Number.isFinite(total) && total ? Math.min(1, offset / total) : 1;
        step('releases', 0.1 + 0.5 * ((idx - 1 + shown) / totalIdentities), `Revisando discos${ident.kind === 'main' ? '' : ` de ${ident.name}`}: ${Math.min(offset, total)} de ${total}…`);
      }
      if (offset < total) notes.push(`${ident.name}: se revisaron ${offset} de ${total} lanzamientos (límite para no saturar MusicBrainz).`);
      if (Number.isFinite(total) && total > 0) withReleases.add(ident.id);
    }
  }

  queueSearches();

  // ---------- 2b. Recordings outside any release (singles only on streaming, leaks, freestyles…) ----------
  for (const ident of identities.filter((i) => i.kind !== 'group' && (i.kind === 'main' || withReleases.has(i.id)))) {
    let offset = 0;
    let total = Infinity;
    let pages = 0;
    while (offset < total && pages < MAX_RECORDING_PAGES) {
      const res = await mb<any>(`recording?artist=${ident.id}&inc=artist-credits+isrcs&limit=100&offset=${offset}`, signal);
      pages++;
      if (!res?.recordings?.length) break;
      total = res['recording-count'] ?? 0;
      offset += res.recordings.length;
      for (const rec of res.recordings) {
        if (seenRecordings.has(rec.id) || rec.video) continue;
        const found = roleInArtistCredit(rec['artist-credit'], performIds);
        if (!found) continue;
        seenRecordings.add(rec.id);
        const viaIdentity = identities.find((i) => i.id === found.artistId)!;
        pushObs({
          recordingId: rec.id,
          title: rec.title,
          lengthMs: rec.length,
          isrcs: rec.isrcs ?? [],
          artistCredit: rec['artist-credit'],
          credit: {
            role: found.role,
            label: found.role === 'main' ? 'Artista principal' : 'Featuring',
            credited: true,
            evidence: { source: 'musicbrainz', detail: 'Aparece en el crédito de la grabación', as: viaIdentity.kind !== 'main' ? viaIdentity.name : undefined, scope: 'track', url: `https://musicbrainz.org/recording/${rec.id}` },
          },
        });
      }
      step('releases', 0.6, `Buscando grabaciones sueltas${ident.kind === 'main' ? '' : ` de ${ident.name}`}: ${Math.min(offset, total)} de ${total}…`);
    }
  }

  queueSearches();
  songsFoundNow();

  // ---------- 3. Direct credits (producer, vocals, mix…) ----------
  step('credits', 0.62, 'Buscando producciones, colaboraciones y otros créditos…');
  const pendingRecordings = new Map<string, { role: Role; label: string; detail: string; as?: string }[]>();
  const releaseCredits: { releaseId: string; role: Role; label: string; detail: string; as?: string }[] = [];
  const works: { id: string; title: string; role: Role; label: string; as?: string }[] = [];
  for (const ident of identities) {
    if (ident.kind === 'group') continue;
    const a = lookups.get(ident.id);
    const as = ident.kind === 'main' ? undefined : ident.name;
    for (const r of a?.relations ?? []) {
      const mapped = mapRelationship(r.type, r.attributes);
      if (!mapped) continue;
      const detail = `${mapped.label} (ficha de MusicBrainz)`;
      if (r['target-type'] === 'recording') {
        const list = pendingRecordings.get(r.recording.id) ?? [];
        list.push({ ...mapped, detail, as });
        pendingRecordings.set(r.recording.id, list);
      } else if (r['target-type'] === 'release') {
        releaseCredits.push({ releaseId: r.release.id, ...mapped, detail: `${mapped.label} del álbum`, as });
      } else if (r['target-type'] === 'work') {
        works.push({ id: r.work.id, title: r.work.title, ...mapped, as });
      }
    }
  }
  // Recordings we already have: attach the credit directly. Others: batch lookup.
  const missing: string[] = [];
  const recordingInfo = new Map<string, Omit<Observation, 'credit'>[]>();
  for (const o of observations) {
    const list = recordingInfo.get(o.recordingId) ?? [];
    if (list.length < 3) list.push({ recordingId: o.recordingId, title: o.title, lengthMs: o.lengthMs, isrcs: o.isrcs, artistCredit: o.artistCredit, release: o.release });
    recordingInfo.set(o.recordingId, list);
  }
  for (const id of pendingRecordings.keys()) if (!seenRecordings.has(id)) missing.push(id);
  for (let i = 0; i < missing.length; i += 25) {
    const chunk = missing.slice(i, i + 25);
    const res = await mb<any>(`recording?query=${encodeURIComponent(chunk.map((id) => `rid:${id}`).join(' OR '))}&limit=100`, signal);
    for (const rec of res?.recordings ?? []) {
      if (rec.video) continue;
      const rels: any[] = rec.releases ?? [];
      const infos = (rels.length ? rels : [undefined]).map((r) => ({
        recordingId: rec.id,
        title: rec.title,
        lengthMs: rec.length,
        isrcs: rec.isrcs ?? [],
        artistCredit: rec['artist-credit'],
        release: r ? toRelease(r) : undefined,
      }));
      recordingInfo.set(rec.id, infos);
    }
    step('credits', 0.62 + 0.1 * Math.min(1, (i + 25) / missing.length), `Completando créditos: ${Math.min(i + 25, missing.length)} de ${missing.length}…`);
  }
  for (const [id, creds] of pendingRecordings) {
    const infos = recordingInfo.get(id);
    if (!infos?.length) continue;
    for (const c of creds) {
      for (const info of infos) {
        pushObs({
          ...info,
          credit: { role: c.role, label: c.label, credited: true, evidence: { source: 'musicbrainz', detail: c.detail, as: c.as, scope: 'track', url: `https://musicbrainz.org/recording/${id}` } },
        });
      }
    }
  }
  // Album-level credits (e.g. executive producer of a whole album).
  for (const rc of releaseCredits.slice(0, MAX_RELEASE_CREDITS)) {
    const r = await mb<any>(`release/${rc.releaseId}?inc=recordings+artist-credits+isrcs+release-groups+url-rels`, signal);
    if (!r) continue;
    const release = toRelease(r);
    for (const medium of r.media ?? []) {
      for (const t of medium.tracks ?? []) {
        if (!t.recording || t.recording.video) continue;
        pushObs({
          recordingId: t.recording.id,
          title: t.recording.title,
          lengthMs: t.recording.length,
          isrcs: t.recording.isrcs ?? [],
          artistCredit: t['artist-credit'] ?? t.recording['artist-credit'],
          release,
          credit: { role: rc.role, label: rc.label, credited: true, evidence: { source: 'musicbrainz', detail: rc.detail, as: rc.as, scope: 'release', url: `https://musicbrainz.org/release/${r.id}` } },
        });
      }
    }
  }
  if (releaseCredits.length > MAX_RELEASE_CREDITS) notes.push(`Hay ${releaseCredits.length} créditos de álbum completo; se revisaron ${MAX_RELEASE_CREDITS}.`);
  progress(true);

  queueSearches();

  // ---------- 4. Writing credits (compositions) ----------
  if (works.length) {
    step('writing', 0.75, `Emparejando ${works.length} composiciones con sus canciones…`);
    rebuild();
    const songsByBase = new Map<string, Song[]>();
    for (const s of songs) (songsByBase.get(key(s.baseTitle)) ?? songsByBase.set(key(s.baseTitle), []).get(key(s.baseTitle))!).push(s);
    const unmatched: typeof works = [];
    // A title is not proof enough for someone else's song: a composition called "Intro" is not
    // every "Intro" they feature on. Their own songs with that title take it; when someone else's
    // has it too, the work is looked up (its recordings, below), which says exactly which.
    const credited = new Set<string>();
    for (const w of works) {
      const matches = songsByBase.get(parseTitle(w.title).baseKey) ?? [];
      const own = matches.filter((s) => s.roles.includes('main') || s.roles.includes('group'));
      if (own.length < matches.length || !matches.length) unmatched.push(w);
      for (const s of own) {
        s.recordingIds.forEach((id) => credited.add(`${w.id}|${id}`));
        const info = recordingInfo.get(s.recordingIds[0])?.[0];
        if (!info) continue;
        pushObs({
          ...info,
          credit: { role: w.role, label: w.label, credited: true, evidence: { source: 'musicbrainz', detail: `${w.label} de la obra «${w.title}»`, as: w.as, scope: 'work', url: `https://musicbrainz.org/work/${w.id}` } },
        });
      }
    }
    const toLook = unmatched.slice(0, MAX_UNMATCHED_WORKS);
    const workRecs = new Map<string, typeof works[number]>();
    for (let i = 0; i < toLook.length; i++) {
      const w = toLook[i];
      const res = await mb<any>(`work/${w.id}?inc=recording-rels`, signal);
      // Not the covers other people recorded (MusicBrainz marks them): writing the song is not
      // writing that version for them.
      for (const r of (res?.relations ?? []).filter((r: any) => r['target-type'] === 'recording' && !(r.attributes ?? []).includes('cover'))) {
        if (!credited.has(`${w.id}|${r.recording.id}`)) workRecs.set(r.recording.id, w);
      }
      step('writing', 0.75 + 0.08 * ((i + 1) / toLook.length), `Composiciones para otros artistas: ${i + 1} de ${toLook.length}…`);
    }
    if (unmatched.length > MAX_UNMATCHED_WORKS) notes.push(`De ${unmatched.length} composiciones para otros artistas se revisaron ${MAX_UNMATCHED_WORKS}.`);
    const ids = [...workRecs.keys()];
    for (let i = 0; i < ids.length; i += 25) {
      const res = await mb<any>(`recording?query=${encodeURIComponent(ids.slice(i, i + 25).map((id) => `rid:${id}`).join(' OR '))}&limit=100`, signal);
      for (const rec of res?.recordings ?? []) {
        const w = workRecs.get(rec.id);
        if (!w || rec.video) continue;
        const rels: any[] = rec.releases ?? [];
        for (const r of rels.length ? rels : [undefined]) {
          pushObs({
            recordingId: rec.id,
            title: rec.title,
            lengthMs: rec.length,
            isrcs: rec.isrcs ?? [],
            artistCredit: rec['artist-credit'],
            release: r ? toRelease(r) : undefined,
            credit: { role: w.role, label: w.label, credited: true, evidence: { source: 'musicbrainz', detail: `${w.label} de la obra «${w.title}»`, as: w.as, scope: 'work', url: `https://musicbrainz.org/work/${w.id}` } },
          });
        }
      }
    }
    progress(true);
  }

  {
    const names = [status.genius && 'Genius', status.discogs && 'Discogs'].filter(Boolean).join(' y ');
    const t = setInterval(() => step('credits', 0.86, `Buscando créditos en ${names}${extra.total ? `: ${extra.done} de ${extra.total}` : ''}…`), 1000);
    await Promise.all([discogsTask, geniusTask]).finally(() => clearInterval(t));
    // Asked to come back later: finish without them, and mark the result so it is redone next time.
    if (status.genius && isBlocked('genius')) {
      notes.push('Genius ha pedido una pausa por exceso de consultas, así que faltan parte de sus datos. La búsqueda se completará sola la próxima vez que abras este artista.');
      configured = { ...configured, genius: false };
    }
    if (status.discogs && isBlocked('discogs')) {
      notes.push('Discogs ha pedido una pausa por exceso de consultas, así que faltan parte de sus datos. La búsqueda se completará sola la próxima vez que abras este artista.');
      configured = { ...configured, discogs: false };
    }
  }
  queueSearches();

  // ---------- 5. Finish the Deezer check ----------
  dzStop = true;
  const drain = setInterval(() => step('verify', 0.92 + 0.08 * (dzChecked / Math.max(1, dzJobs)), `Comprobando en Deezer: ${dzChecked} de ${dzJobs}…`), 1000);
  await dzWorker;
  clearInterval(drain);
  signal?.throwIfAborted();
  if (dzQueued.size >= MAX_DEEZER_CHECKS) notes.push(`Se comprobaron en Deezer las primeras ${MAX_DEEZER_CHECKS} grabaciones con ISRC.`);

  // (Clean versions are no longer looked up: playlists always take the original, December 2026.)

  // ---------- 6. Apple Music: last sweep (what appeared at the end, other artists' catalogues) ----------
  step('verify', 0.97, 'Comprobando en Apple Music…');
  appleFinal = true;
  await appleWorker;
  await bandCatalogTask;
  await appleRound(true, (m) => step('verify', 0.98, m));
  if (appleOk) checked.push('apple');
  // How many songs on Apple Music each step confirmed (first step that brought the track).
  appleStats = {};
  for (const s of songs) {
    const m = s.apple && appleByRecording.get(s.recordingIds.find((id) => appleByRecording.has(id)) ?? '');
    if (m && s.onStreaming) appleStats[m.origin ?? 'catalog'] = (appleStats[m.origin ?? 'catalog'] ?? 0) + 1;
  }
  // Apple Music links taken from MusicBrainz or Genius: only those that still open (an album
  // Apple took down keeps its link on MusicBrainz, and the song would show a dead link).
  step('verify', 0.99, 'Comprobando los enlaces de Apple Music…');
  const linked = observations.flatMap((o) => [o.links?.apple, o.release?.links?.apple]).filter((l): l is string => !!l);
  const dead = linked.length ? await deadAppleLinks(linked, signal) : undefined;
  if (dead?.size) {
    for (const o of observations) {
      if (o.links?.apple && dead.has(o.links.apple)) delete o.links.apple;
      if (o.release?.links?.apple && dead.has(o.release.links.apple)) delete o.release.links.apple;
    }
  }
  // Songs that only have such a link (Genius, or the album page on MusicBrainz) are on Apple
  // Music only if the exact track is found: through the link (track id, or the track with that
  // title and version on that album) or a search, with the strict match. Only then they count
  // as on Apple Music, with a link that opens the song and its name for the playlist file.
  rebuild();
  const onlyLinked = songs.filter((s) => !s.apple && (s.trackLinks?.apple || s.releases.some((r) => r.links?.apple && isProperRelease(r))));
  if (onlyLinked.length) {
    step('verify', 0.99, `Buscando en Apple Music las canciones con enlace: ${onlyLinked.length}…`);
    const exact = await appleTags(onlyLinked, signal).catch((e) => {
      if (signal?.aborted) throw e;
      return new Map<string, AppleTags>();
    });
    for (const s of onlyLinked) {
      const t = exact.get(s.id);
      if (!t?.url || t.unplayable) continue;
      const m: AppleMatch = { url: t.url, title: t.title, artist: t.artist, album: t.album, preview: t.preview, cover: t.cover, origin: 'links', cleanOnly: t.explicitness === 'cleaned' || undefined, explicit: t.explicitness === 'explicit' || undefined, clean: t.clean?.url ? { ...t.clean, url: t.clean.url } : undefined };
      for (const id of s.recordingIds) appleByRecording.set(id, m);
    }
  }
  // Songs of the artist's own Apple Music catalogue that no other source knows (a release too
  // new for MusicBrainz, a featuring only Apple credits): added with Apple as their source. Its
  // catalogue is already downloaded, so this costs no request.
  rebuild();
  const confirmedUrls = new Set(songs.map((s) => s.apple?.url).filter((u): u is string => !!u));
  const appleOnly = appleOnlySongs(appleCatalogTracks, confirmedUrls, (n) => nameKeys.has(key(n)));
  if (appleOnly.length) sourcesUsed.push('apple');
  for (const { track: t, clean, role } of appleOnly) {
    const recordingId = `apple:${t.trackViewUrl.match(/[?&]i=(\d+)/)?.[1] ?? cleanUrl(t.trackViewUrl)}`;
    const p = parseTitle(t.trackName);
    const mains = splitNames(t.artistName);
    const artistCredit = [
      ...mains.map((n, i) => ({ name: n, joinphrase: i < mains.length - 1 ? ' & ' : p.featured.length ? ' feat. ' : '', artist: { id: `apple:${nameId(n)}`, name: n } })),
      ...p.featured.map((n, i) => ({ name: n, joinphrase: i < p.featured.length - 1 ? ', ' : '', artist: { id: `apple:${nameId(n)}`, name: n } })),
    ];
    const album = t.collectionName ?? '';
    const release: Release = {
      id: `apple-album:${t.collectionId ?? album}`,
      title: album.replace(/ - (Single|EP)$/, ''),
      // The album's date, not the track's (see albumDateOf): a song out earlier on a single still
      // gets that earlier date, from the single's own record.
      date: albumDateOf(t) ?? t.releaseDate?.slice(0, 10),
      type: / - Single$/.test(album) ? 'Single' : / - EP$/.test(album) ? 'EP' : 'Album',
      secondary: [],
      status: 'Official',
      artist: t.collectionArtistName ?? t.artistName,
    };
    observations.push({
      recordingId,
      title: t.trackName,
      lengthMs: t.trackTimeMillis,
      isrcs: [],
      artistCredit,
      release,
      credit: {
        role,
        label: role === 'main' ? 'Artista principal' : 'Featuring',
        credited: true,
        evidence: { source: 'apple', detail: role === 'main' ? 'Artista principal (en Apple Music)' : 'Artista invitado (en Apple Music)', scope: 'track', url: cleanUrl(t.trackViewUrl) },
      },
    });
    appleByRecording.set(recordingId, toMatch(t, clean, 'apple-only'));
  }
  if (appleErrors || bandCatalogFailed) notes.push('Apple Music no respondió a algunas consultas; puede que falte alguna canción. Vuelve a buscar más tarde para completarla.');
  rebuild();
  // Songs of the bands not added to the search, with no proof the artist is on them.
  const groups = identities.filter((i) => i.kind === 'group' && !bandIds.has(i.id)).map((i) => i.name);
  if (buildStats.groupSongsWithoutArtist && groups.length) {
    notes.push(`Se han dejado fuera ${buildStats.groupSongsWithoutArtist} canciones de ${groups.join(', ')} en las que no consta que ${artist.name} participe (ser miembro del grupo no significa cantar en todas sus canciones).`);
  }

  closeStep('fin');
  const after = requestCounts();
  const requests: Record<string, { net: number; cached: number }> = {};
  for (const [lane, c] of Object.entries(after)) {
    const b = requestsBefore[lane] ?? { net: 0, cached: 0 };
    if (c.net - b.net || c.cached - b.cached) requests[lane] = { net: c.net - b.net, cached: c.cached - b.cached };
  }
  timing = { totalMs: Date.now() - startedAt, steps: [...stepTimes.entries()].map(([l, ms]) => [l, ms, ...(stepSongs.get(l) ?? [])] as [string, number, number?, number?]), requests };

  phase = 'done';
  ratio = 1;
  message = 'Listo';
  const final = { ...result(), finishedAt: Date.now() };
  cb.onPartial(final);
  cb.onProgress({ phase, message, ratio, songs: songs.length });
  return final;
  } finally {
    // A search that fails or is cancelled stops its workers: the Deezer queue is dropped and the
    // Apple Music rounds end (they kept rebuilding the list and asking Apple every few seconds
    // for as long as the page stayed on the error).
    dzStop = true;
    dzQueue.length = 0;
    appleFinal = true;
  }
}

/**
 * The same step for a search saved before it existed: songs with only a Genius or MusicBrainz
 * link to Apple Music get the exact track (link and names) when Apple has it, without redoing the
 * search (a few requests). The ones not found stop counting as on Apple Music, as in a new search.
 */
export async function resolveLinkedApple(saved: ResearchResult, signal?: AbortSignal): Promise<ResearchResult> {
  const onlyLinked = saved.songs.filter((s) => !s.apple && (s.trackLinks?.apple || s.releases.some((r) => r.links?.apple && isProperRelease(r))));
  const exact = onlyLinked.length ? await appleTags(onlyLinked, signal) : new Map<string, AppleTags>();
  const songs = saved.songs.map((s) => {
    const t = exact.get(s.id);
    if (!t?.url || t.unplayable) return s;
    return { ...s, apple: { url: t.url, preview: t.preview, title: t.title, artist: t.artist, album: t.album, cleanOnly: t.explicitness === 'cleaned' || undefined, explicit: t.explicitness === 'explicit' || undefined, clean: t.clean?.url ? { ...t.clean, url: t.clean.url } : undefined } };
  });
  return { ...saved, songs, linksResolved: true };
}
