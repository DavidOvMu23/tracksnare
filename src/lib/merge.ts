import type { AppleMatch } from './apple';
import { splitArtistCredit, type MBCredit } from './credits';
import { albumKey, splitNames, durationsClose, earlier, isImitation, key, parseTitle, yearOf } from './normalize';
import { isTake, songKey } from './songKey';
import { ROLE_ORDER, type Confidence, type Credit, type Evidence, type PlatformLinks, type Release, type Role, type Song, type Source } from './types';

/**
 * One fact found by a source about one recording ("Mac Miller is producer of recording X").
 * The engine collects observations; buildSongs() merges them into songs.
 */
export interface Observation {
  recordingId: string;
  title: string;
  lengthMs?: number;
  isrcs: string[];
  artistCredit?: MBCredit[];
  release?: Release;
  credit?: { role: Role; label: string; credited: boolean; evidence: Evidence };
  /** Exact links to this very song on streaming platforms (e.g. from Genius). */
  links?: PlatformLinks;
}

export interface DeezerMatch {
  id: number;
  /** Title of the Deezer copy (it may name a version MusicBrainz leaves out, e.g. "(Live)"). */
  title?: string;
  url: string;
  cover?: string;
  /** Album of the Deezer copy (often a compilation, so its cover is not always the right one). */
  albumTitle?: string;
  albumId?: number;
  /** Release date of the Deezer copy's album. */
  date?: string;
  /** Length of the streaming copy (MusicBrainz sometimes has the original mixtape's). */
  durationMs?: number;
  preview?: string;
  /** Contributors as Deezer lists them. */
  contributors: { name: string; role: string }[];
  /** Deezer's lyrics label: 1 explicit, 3 edited (clean), 0/2/6 not explicit or unknown. */
  explicit?: number;
}

interface RecordingAgg {
  id: string;
  title: string;
  lengthMs?: number;
  isrcs: Set<string>;
  artistCredit?: MBCredit[];
  releases: Map<string, Release>;
  credits: Credit[];
  links: PlatformLinks;
}

/** Titles every artist reuses: alone they do not make two recordings the same song. */
export const genericTitle = (t: string) =>
  /^(intro|outro|interlude|skit|prelude|prologue|epilogue|reprise|untitled|hidden track|bonus track|interlude skit|intro skit|outro skit)$/.test(parseTitle(t).baseKey);

const SOURCE_WEIGHT: Record<Source, number> = { deezer: 3, apple: 3, musicbrainz: 2, discogs: 2, genius: 2 };

/** Score of a credit from its evidence: official platform 3, curated database 2, indirect scope 1. */
export function confidenceOf(evidence: Evidence[]): Confidence {
  const bySource = new Map<Source, number>();
  for (const e of evidence) {
    const w = e.scope === 'track' ? SOURCE_WEIGHT[e.source] : 1;
    bySource.set(e.source, Math.max(bySource.get(e.source) ?? 0, w));
  }
  const score = [...bySource.values()].reduce((a, b) => a + b, 0);
  return score >= 3 ? 'high' : score >= 2 ? 'medium' : 'low';
}

const CONF_RANK: Record<Confidence, number> = { low: 1, medium: 2, high: 3 };
export const confidenceAtLeast = (c: Confidence, min: Confidence) => CONF_RANK[c] >= CONF_RANK[min];

function addCredit(list: Credit[], c: { role: Role; label: string; credited: boolean; evidence: Evidence }) {
  const same = list.find((x) => x.role === c.role && x.label === c.label);
  if (same) {
    if (!same.evidence.some((e) => e.source === c.evidence.source && e.detail === c.evidence.detail && e.scope === c.evidence.scope && e.as === c.evidence.as)) same.evidence.push(c.evidence);
    same.credited ||= c.credited;
  } else {
    list.push({ role: c.role, label: c.label, credited: c.credited, evidence: [c.evidence], confidence: 'low' });
  }
}

/** Same job told by several sources with different words → one credit, with the most precise name. */
const PRECISION: Partial<Record<Role, string[]>> = {
  production: ['Producción ejecutiva', 'Coproducción', 'Producción adicional'],
  vocals: ['Coros', 'Voces adicionales'],
};
const UNIFIED: Role[] = ['production', 'vocals', 'writing'];

export function unifyCredits(list: Credit[]): Credit[] {
  const out: Credit[] = [];
  for (const c of list) {
    const same = UNIFIED.includes(c.role) ? out.find((x) => x.role === c.role) : undefined;
    if (!same) {
      out.push({ ...c, evidence: [...c.evidence] });
      continue;
    }
    for (const e of c.evidence) if (!same.evidence.includes(e)) same.evidence.push(e);
    same.credited ||= c.credited;
    const rank = (l: string) => {
      const i = (PRECISION[c.role] ?? []).indexOf(l);
      return i < 0 ? (l.startsWith('Voces (') ? 50 : 99) : i;
    };
    if (c.role === 'writing') same.label = same.label === c.label ? c.label : 'Autoría';
    else if (rank(c.label) < rank(same.label)) same.label = c.label;
  }
  return out;
}

/** Same album, allowing a number or edition the database leaves out ("VULTURES" = "VULTURES 1"). */
export const sameAlbum = (a: string, b: string) => {
  const x = albumKey(a);
  const y = albumKey(b);
  return !!x && !!y && (x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)) && Math.abs(x.length - y.length) <= 2));
};

const isrcsOf = (members: { isrcs: Set<string> }[]) => [...new Set(members.flatMap((m) => [...m.isrcs]))];

/** A DJ set, as MusicBrainz marks it or as its title says ("Splash House, August 2022 (DJ Mix)"). */
const isDjMix = (r: Release) => r.secondary.includes('DJ-mix') || /\(dj[ -]?mix\)|\bdj[ -]?mix(ed)?\b/i.test(r.title);

/** A release whose streaming page stands for the song: not a DJ set, live show or compilation. */
export const isProperRelease = (r: Release) =>
  !isDjMix(r) && !r.secondary.some((x) => x === 'Live' || x === 'Compilation' || x === 'DJ-mix');

const releaseRank = (r: Release) =>
  (r.status && r.status !== 'Official' ? 100 : 0) +
  (r.secondary.includes('Compilation') ? 20 : 0) +
  (isDjMix(r) ? 30 : 0) +
  (r.secondary.some((s) => s === 'Live' || s === 'DJ-mix' || s === 'Remix') ? 5 : 0) +
  (r.type === 'Album' ? 0 : r.type === 'EP' ? 1 : r.type === 'Single' ? 2 : 3);

const padDate = (d?: string) => (d ? (d.length === 4 ? `${d}-12-31` : d.length === 7 ? `${d}-31` : d) : '9999');

/**
 * Best release to show as "the album": oldest official studio release, preferring one by the
 * song's own artists over someone else's (a DJ's mixtape marked official, e.g. "ATL Forever"
 * for two Rodeo songs). `byOthers` says whether a release belongs to someone else.
 */
export function pickAlbum(releases: Release[], byOthers: (r: Release) => boolean = () => false): Release | undefined {
  const rank = (r: Release) => releaseRank(r) + (byOthers(r) ? 10 : 0);
  return [...releases].sort((a, b) => rank(a) - rank(b) || padDate(a.date).localeCompare(padDate(b.date)))[0];
}

class UnionFind {
  parent = new Map<string, string>();
  find(x: string): string {
    if (!this.parent.has(x)) this.parent.set(x, x);
    const p = this.parent.get(x)!;
    if (p === x) return x;
    const r = this.find(p);
    this.parent.set(x, r);
    return r;
  }
  union(a: string, b: string) {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent.set(rb, ra);
  }
}

export interface BuildInput {
  observations: Observation[];
  deezer?: Map<string, DeezerMatch>; // by ISRC
  /** Deezer copies found by search (title + artist + duration) for recordings without ISRC. */
  deezerByRecording?: Map<string, DeezerMatch>;
  /** The same song found on Apple Music, by recording id. */
  appleByRecording?: Map<string, AppleMatch>;
  /** Clean versions of explicit songs, by the id of their Deezer copy. */
  cleanByDeezer?: Map<number, { isrc?: string; album?: string } | null>;
  /** Names of the artist and their aliases (never their groups), to verify Deezer contributors. */
  artistNameKeys: Set<string>;
  /**
   * Bands (MusicBrainz ids) the visitor added to the search: their songs with no proof the artist
   * is on them stay, as band songs. Other bands' such songs are left out. Missing = keep all.
   */
  bandIds?: Set<string>;
  /** Filled with how many group songs were left out because the artist is not on them. */
  stats?: { groupSongsWithoutArtist: number };
}

export function buildSongs({ observations, deezer, deezerByRecording, appleByRecording, cleanByDeezer, artistNameKeys, bandIds, stats }: BuildInput): Song[] {
  if (stats) stats.groupSongsWithoutArtist = 0;
  // 1. Aggregate per recording.
  const recs = new Map<string, RecordingAgg>();
  for (const o of observations) {
    if (o.release && isImitation(o.release.title, o.release.artist)) continue;
    let r = recs.get(o.recordingId);
    if (!r) {
      r = { id: o.recordingId, title: o.title, lengthMs: o.lengthMs, isrcs: new Set(), releases: new Map(), credits: [], links: {} };
      recs.set(o.recordingId, r);
    }
    r.lengthMs ??= o.lengthMs;
    if (o.links) r.links = { ...o.links, ...r.links };
    if (!r.artistCredit?.length && o.artistCredit?.length) r.artistCredit = o.artistCredit;
    o.isrcs.forEach((i) => r!.isrcs.add(i.toUpperCase()));
    if (o.release) r.releases.set(o.release.id, o.release);
    if (o.credit) addCredit(r.credits, o.credit);
  }
  const all = [...recs.values()].filter((r) => r.credits.length && !isImitation(r.title, splitArtistCredit(r.artistCredit).text));

  // 2. Merge recordings that are the same song version: shared ISRC, or same title + version + main artists + duration.
  const uf = new UnionFind();
  // Titles every artist reuses ("Intro" on a 2007 mixtape and on a 2022 album, both ~35 s): the
  // title, the artist and the length do not make them the same song. They join by title only
  // when they share a record (same album name); an ISRC or the same Deezer track still joins them.
  const albumsOf = (r: RecordingAgg) => new Set([...r.releases.values()].map((x) => albumKey(x.title)).filter(Boolean));
  const sameRecord = (a: RecordingAgg, b: RecordingAgg) => {
    if (!genericTitle(a.title)) return true;
    const mine = albumsOf(a);
    return [...albumsOf(b)].some((x) => mine.has(x));
  };
  const byIsrc = new Map<string, string>();
  const byKey = new Map<string, RecordingAgg[]>();
  for (const r of all) {
    uf.find(r.id);
    for (const i of r.isrcs) {
      const other = byIsrc.get(i);
      if (other) uf.union(other, r.id);
      else byIsrc.set(i, r.id);
    }
    const p = parseTitle(r.title);
    const main = splitArtistCredit(r.artistCredit).main.map(key).sort().join('+');
    const k = `${p.baseKey}|${p.version ?? ''}|${main}`;
    const bucket = byKey.get(k) ?? [];
    const twin = bucket.find((b) => durationsClose(b.lengthMs, r.lengthMs, 6000) && sameRecord(b, r));
    if (twin) uf.union(twin.id, r.id);
    bucket.push(r);
    byKey.set(k, bucket);
  }
  // The same song is often written down differently by each source ("Future feat. Travis Scott",
  // "Future & Travis Scott", "Ye" / "Kanye West", "Travi$ Scott"…). Same title (with its version)
  // + a shared artist + a close length is the same song. Notes:
  // - the researched artist under any of their names counts as a shared artist;
  // - the length of the Deezer copy wins (MusicBrainz sometimes has a wrong one);
  // - Genius and Discogs never have a length; a copy that is not on Deezer (cut on a hits
  //   compilation or a DJ mix) joins the song without comparing lengths.
  const nameKey = (n: string) => {
    const k = n.toLowerCase().replace(/\s*\([^)]*\)\s*/g, ' ').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}$]+/gu, '');
    if (artistNameKeys.has(key(n)) || artistNameKeys.has(k)) return '@artist';
    // Names made only of symbols ("¥$") are compared as written.
    return k || n.trim().toLowerCase().replace(/\s+/g, '');
  };
  const titleKey = (t: string) => key(t.replace(/\s*[([]\s*(?:feat\.?|ft\.?|featuring|with)\s[^)\]]*[)\]]/gi, ''));
  const byTitle = new Map<string, RecordingAgg[]>();
  for (const r of all) {
    const k = titleKey(r.title);
    (byTitle.get(k) ?? byTitle.set(k, []).get(k)!).push(r);
  }
  const artistsOf = (r: RecordingAgg) => {
    const ac = splitArtistCredit(r.artistCredit);
    // Genius sometimes has one combined artist ("¥$, Kanye West & Ty Dolla $ign"): split it.
    return new Set([...ac.main, ...ac.featured, ...parseTitle(r.title).featured].flatMap((n) => [n, ...splitNames(n)]).map(nameKey).filter(Boolean));
  };
  const dzOf = (r: RecordingAgg) => [...r.isrcs].map((i) => deezer?.get(i)).find(Boolean) ?? deezerByRecording?.get(r.id);
  const lengthOf = (r: RecordingAgg) => dzOf(r)?.durationMs ?? r.lengthMs;
  const noLength = (r: RecordingAgg) => /^(genius|discogs):/.test(r.id);
  const onlyOnCompilations = (r: RecordingAgg) =>
    r.releases.size > 0 && [...r.releases.values()].every((x) => x.secondary.includes('Compilation') || isDjMix(x));
  // Copies that lead to the very same Deezer track are the same recording (a promo "clean edit"
  // or a mislabelled "remix" that carries the original's ISRC).
  const byDeezer = new Map<number, string>();
  for (const r of all) {
    const d = dzOf(r);
    if (!d) continue;
    const other = byDeezer.get(d.id);
    if (other) uf.union(other, r.id);
    else byDeezer.set(d.id, r.id);
  }
  // The lengths each group of copies already has, so a copy without a length never joins two
  // different songs that share a title: Yeat has a "Last Day" of 4:04 (Alivë, 2021) and another
  // of 2:32 (Luh Leakyz Vol. 1, 2026), and Genius' "Last Day", with no length, joined both, so
  // one of them was missing (December 2026).
  // Two versions of one song on the same record (Don Toliver's "BANDIT", 2:28 and 3:48 on
  // "HARDSTONE PSYCHO", main and bonus disc) still join: they are one song.
  const lengthsIn = new Map<string, number[]>();
  const albumsIn = new Map<string, Set<string>>();
  for (const r of all) {
    const root = uf.find(r.id);
    const l = lengthOf(r);
    if (l && !noLength(r)) (lengthsIn.get(root) ?? lengthsIn.set(root, []).get(root)!).push(l);
    const albums = albumsIn.get(root) ?? albumsIn.set(root, new Set()).get(root)!;
    albumsOf(r).forEach((x) => albums.add(x));
  }
  const join = (a: string, b: string) => {
    const [ra, rb] = [uf.find(a), uf.find(b)];
    if (ra === rb) return;
    const lengths = [...(lengthsIn.get(ra) ?? []), ...(lengthsIn.get(rb) ?? [])];
    const albums = new Set([...(albumsIn.get(ra) ?? []), ...(albumsIn.get(rb) ?? [])]);
    uf.union(a, b);
    lengthsIn.delete(ra);
    lengthsIn.delete(rb);
    albumsIn.delete(ra);
    albumsIn.delete(rb);
    lengthsIn.set(uf.find(a), lengths);
    albumsIn.set(uf.find(a), albums);
  };
  /**
   * Groups that can be one song: their lengths agree (some length of one is close to some length
   * of the other), one has none, or they are on the same record.
   */
  const fits = (a: string, b: string) => {
    const [la, lb] = [lengthsIn.get(uf.find(a)) ?? [], lengthsIn.get(uf.find(b)) ?? []];
    if (!la.length || !lb.length || la.some((x) => lb.some((y) => durationsClose(x, y, 6000)))) return true;
    const [aa, ab] = [albumsIn.get(uf.find(a)) ?? new Set<string>(), albumsIn.get(uf.find(b)) ?? new Set<string>()];
    return [...aa].some((x) => ab.has(x));
  };
  const candidates = (r: RecordingAgg) => {
    const mine = artistsOf(r);
    return (byTitle.get(titleKey(r.title)) ?? []).filter((o) => o !== r && [...artistsOf(o)].some((a) => mine.has(a)) && sameRecord(r, o));
  };
  const lengthless: RecordingAgg[] = [];
  for (const r of all) {
    const lr = lengthOf(r);
    if (noLength(r) || !lr) {
      lengthless.push(r);
      continue;
    }
    for (const o of candidates(r)) {
      if (uf.find(o.id) === uf.find(r.id)) continue;
      const lo = lengthOf(o);
      // One is on Deezer and the other only appears on hits compilations or DJ mixes (a cut).
      const cut = (!!dzOf(r) && onlyOnCompilations(o)) || (!!dzOf(o) && onlyOnCompilations(r));
      if (cut || (!noLength(o) && !!lo && durationsClose(lr, lo, 6000))) join(o.id, r.id);
    }
  }
  // Then the copies without a length (Genius, Discogs, a few MusicBrainz recordings): first with
  // a copy on the same album, and never into a group whose lengths disagree with theirs.
  for (const r of lengthless) {
    const mine = albumsOf(r);
    const shares = (o: RecordingAgg) => [...albumsOf(o)].some((x) => mine.has(x));
    const list = candidates(r).sort((a, b) => Number(shares(b)) - Number(shares(a)));
    for (const o of list) if (uf.find(o.id) !== uf.find(r.id) && fits(o.id, r.id)) join(o.id, r.id);
  }

  const groups = new Map<string, RecordingAgg[]>();
  for (const r of all) {
    const root = uf.find(r.id);
    (groups.get(root) ?? groups.set(root, []).get(root)!).push(r);
  }

  // 3. Build songs.
  const songs: Song[] = [];
  // Group credits without proof the artist takes part in that recording (see below).
  const unproven = new Set<Credit>();
  for (const members of groups.values()) {
    const releases = [...new Map(members.flatMap((m) => [...m.releases.entries()])).values()];
    const apple = members.map((m) => appleByRecording?.get(m.id)).find(Boolean);
    const songArtists = new Set(members.flatMap((m) => [...artistsOf(m)]));
    const byOthers = (r: Release) => !!r.artist && ![r.artist, ...splitNames(r.artist)].map(nameKey).some((k) => songArtists.has(k));
    let album = pickAlbum(releases, byOthers);
    // Genius' album is sometimes a playlist-like page ("iFruit Radio", or another artist's album):
    // the album of the copy verified on Apple Music or Deezer is better.
    const dzEarly = isrcsOf(members).map((i) => deezer?.get(i)).find(Boolean) ?? members.map((m) => deezerByRecording?.get(m.id)).find(Boolean);
    if (!album || album.id.startsWith('genius-album:')) {
      const title = apple?.album ?? dzEarly?.albumTitle;
      if (title) {
        album = { id: `${apple?.album ? 'apple' : 'deezer'}:${title}`, title, date: (apple?.album ? apple.date : undefined) ?? album?.date, type: 'Album', secondary: [], status: 'Official', artist: album?.artist };
        releases.push(album);
      }
    }
    // Title/credit from the recording on the chosen album, else the first one.
    const lead = members.find((m) => album && m.releases.has(album.id)) ?? members[0];
    const parsed = parseTitle(lead.title);
    const ac = splitArtistCredit(lead.artistCredit);
    const isrcs = [...new Set(members.flatMap((m) => [...m.isrcs]))];

    const credits: Credit[] = [];
    for (const m of members) for (const c of m.credits) for (const e of c.evidence) addCredit(credits, { role: c.role, label: c.label, credited: c.credited, evidence: e });

    // Deezer: official confirmation of main/featured, plus link and cover.
    // The original and its clean copy share title and length and land in one song: Deezer's lyrics
    // label tells their codes apart (1 explicit, 3 edited). The original is this song's copy.
    const dzCopies = isrcs.flatMap((i) => {
      const d = deezer?.get(i);
      return d ? [{ isrc: i, d }] : [];
    });
    const origCopy = dzCopies.find((c) => c.d.explicit === 1) ?? dzCopies.find((c) => c.d.explicit !== 3);
    const editedCopy = dzCopies.find((c) => c.d.explicit === 3);
    const originalIsrc = origCopy?.isrc ?? isrcs.find((i) => deezer?.get(i)?.explicit !== 3);
    const dzm = (origCopy ?? dzCopies[0])?.d ?? members.map((m) => deezerByRecording?.get(m.id)).find(Boolean);
    if (dzm) {
      const contributor = dzm.contributors.find((c) => artistNameKeys.has(key(c.name)));
      if (contributor) {
        // On a group's song, Deezer naming the artist personally shows they take part in it.
        const groupSong = credits.some((c) => c.role === 'group');
        const role: Role = contributor.role === 'Featured' || groupSong ? 'featured' : 'main';
        // "Featured" on Deezer goes with the featuring credit; "Main" with whichever exists.
        const existing = role === 'featured' ? credits.find((c) => c.role === 'featured') : credits.find((c) => c.role === 'main') ?? credits.find((c) => c.role === 'featured');
        addCredit(credits, {
          role: existing?.role ?? role,
          label: existing?.label ?? (groupSong ? 'Participa en la canción' : role === 'main' ? 'Artista principal' : 'Featuring'),
          credited: true,
          evidence: { source: 'deezer', detail: contributor.role === 'Featured' ? 'Artista invitado en Deezer' : 'Artista en Deezer', scope: 'track', url: dzm.url },
        });
      }
    }

    // Main or featuring? The official title decides ("Ya Hit (feat. Drake, Travis Scott…)"),
    // even when a database lists every artist as main. Otherwise the best-supported one stays.
    {
      const titles = [...members.map((m) => m.title), dzm?.title, apple?.title, ...releases.filter((r) => albumKey(r.title) === parsed.baseKey).map((r) => r.title)];
      const featByTitle = titles.some((t) => t && parseTitle(t).featured.some((f) => artistNameKeys.has(key(f))));
      const main = credits.find((c) => c.role === 'main');
      const feat = credits.find((c) => c.role === 'featured' && c.label === 'Featuring');
      const weight = (c: Credit) => new Set(c.evidence.map((e) => e.source)).size + (c.evidence.some((e) => e.source === 'deezer') ? 2 : 0);
      // Deezer lists every main artist: if it does not name them, they are not a main artist.
      const notMainOnDeezer = !!dzm?.contributors.length && !dzm.contributors.some((c) => artistNameKeys.has(key(c.name)));
      if (main && (featByTitle || (feat && (weight(feat) > weight(main) || notMainOnDeezer)))) {
        main.role = 'featured';
        main.label = 'Featuring';
        if (feat) {
          for (const e of feat.evidence) if (!main.evidence.includes(e)) main.evidence.push(e);
          credits.splice(credits.indexOf(feat), 1);
        }
      } else if (main && feat) {
        for (const e of feat.evidence) if (!main.evidence.includes(e)) main.evidence.push(e);
        credits.splice(credits.indexOf(feat), 1);
      }
    }

    // A "vocals" credit adds nothing when the artist is already main/featured on the song: of course they sing.
    const performs = credits.some((c) => c.role === 'main' || c.role === 'featured');
    const finalCredits = unifyCredits(credits)
      .filter((c) => !(performs && c.role === 'vocals'))
      .map((c) => ({ ...c, confidence: confidenceOf(c.evidence) }));
    // Release-only production is weaker than a track credit; never let it be "high" on its own.
    for (const c of finalCredits) if (c.evidence.every((e) => e.scope !== 'track') && c.confidence === 'high') c.confidence = 'medium';
    finalCredits.sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
    // Being a member of a group does not mean singing on every one of its songs: a group
    // song counts as theirs only with evidence that the artist personally takes part in it.
    // Without it, a song they also produced or wrote stays under that credit; one with nothing
    // else becomes a "band song" (role `band`), kept apart: never in "All" nor in a playlist
    // unless the visitor asks for their bands' songs.
    const takesPart = finalCredits.some((c) => c.role === 'main' || c.role === 'featured' || c.role === 'vocals' || c.role === 'instrument');
    if (!takesPart && finalCredits.some((c) => c.role === 'group')) {
      const others = finalCredits.filter((c) => c.role !== 'group');
      // Only the bands the visitor added to the search keep the rest of their songs.
      const wanted = !bandIds || members.some((m) => (m.artistCredit ?? []).some((c) => !!c.artist?.id && bandIds.has(c.artist.id)));
      if (others.length || !wanted) {
        // Kept for now: when another recording of the same song proves they take part (Robe sings
        // Extremoduro's 2004 re-recording of "Papel secante"), this one is theirs too: the
        // original, not only the re-recording. Decided once every song is built (below).
        for (const c of finalCredits) if (c.role === 'group') unproven.add(c);
      } else {
        for (const c of finalCredits) {
          c.role = 'band';
          c.label = 'Canción de su grupo';
          c.confidence = 'low';
        }
      }
    }
    if (!finalCredits.length) continue;

    const dzVersion = dzm?.title ? parseTitle(dzm.title).version : undefined;
    const version = parsed.version ?? dzVersion ?? (releases.length && releases.every((r) => r.secondary.includes('Live')) ? 'En directo' : undefined);
    // Genius dates a song by its first leak or snippet ("Joni": August 2021 on Genius, released in
    // December 2024), so its date is only used when no record or streaming copy has one.
    const fromGenius = (r: Release) => r.id.startsWith('genius-album:');
    const dated = (list: Release[]) => {
      const official = list.filter((r) => !r.status || r.status === 'Official').map((r) => r.date);
      return official.length ? official : list.map((r) => r.date);
    };
    // The streaming copy's release date counts too (a database may only know a later reissue).
    const earliest = (list: (string | undefined)[]) => list.reduce<string | undefined>((a, b) => earlier(a, b), undefined);
    // Songs found by name (Genius, no ISRC) can lack any record date: Apple Music's release date of
    // the track then (without one the song went to the end of a playlist sorted by date: "durag
    // activity", 2021, after 2026 songs).
    const date = earliest([...dated(releases.filter((r) => !fromGenius(r))), dzm?.date]) ?? apple?.date ?? earliest(dated(releases.filter(fromGenius)));
    const roles = [...new Set(finalCredits.map((c) => c.role))];
    const confidence = finalCredits.reduce<Confidence>((best, c) => (CONF_RANK[c.confidence] > CONF_RANK[best] ? c.confidence : best), 'low');
    const sources = [...new Set(finalCredits.flatMap((c) => c.evidence.map((e) => e.source)))];
    const featured = [...new Set([...ac.featured, ...parsed.featured])].filter((f) => !ac.main.some((m) => key(m) === key(f)));
    const unofficial = releases.length > 0 && releases.every((r) => r.status && r.status !== 'Official') && !isrcs.length && !dzm;
    // Only inside a DJ mix and nowhere on Deezer/Apple: an excerpt of a set, not a song you can add.
    const djMixOnly = (releases.length > 0 && releases.every(isDjMix) && !dzm && !apple) || /\[unknown\]/i.test(lead.title);

    songs.push({
      id: members.map((m) => m.id).sort()[0],
      title: lead.title,
      baseTitle: parsed.base,
      version: version,
      artistCredit: ac.text || ac.main.join(', '),
      mainArtists: ac.main,
      featuredArtists: featured,
      // The streaming copy's length (databases sometimes list a wrong one).
      durationMs: dzm?.durationMs ?? lead.lengthMs ?? members.find((m) => m.lengthMs)?.lengthMs,
      date,
      year: yearOf(date),
      album,
      releases: releases.sort((a, b) => padDate(a.date).localeCompare(padDate(b.date))),
      isrcs,
      recordingIds: members.map((m) => m.id),
      credits: finalCredits,
      roles,
      confidence,
      sources,
      trackLinks: Object.assign({}, ...members.map((m) => m.links)),
      // A YouTube video alone is not proof (it can be anyone's upload of an unreleased song).
      onStreaming: !djMixOnly && (!!dzm || !!apple || members.some((m) => Object.keys(m.links).some((p) => p !== 'youtube')) || (isrcs.length > 0 && !unofficial) || releases.some((r) => r.links && isProperRelease(r))),
      deezer: dzm ? { id: dzm.id, url: dzm.url, durationMs: dzm.durationMs, explicit: dzm.explicit === 1 || undefined } : undefined,
      originalIsrc,
      clean: dzm?.explicit === 1 ? (cleanByDeezer?.get(dzm.id) ?? (editedCopy ? { isrc: editedCopy.isrc, album: editedCopy.d.albumTitle } : undefined)) : undefined,
      apple: apple ? { url: apple.url, preview: apple.preview, title: apple.title, artist: apple.artist, album: apple.album, date: apple.date, clean: apple.clean, cleanOnly: apple.cleanOnly, explicit: apple.explicit } : undefined,
      // Apple Music's cover of the exact track (its terms allow artwork next to its badge).
      // Deezer covers are not used: its API terms do not allow showing them in another app.
      coverUrl: apple?.cover,
      flags: {
        live: version?.includes('En directo') || (releases.length > 0 && releases.every((r) => r.secondary.includes('Live'))),
        soundtrack: releases.some((r) => r.secondary.includes('Soundtrack')),
        mixtape: releases.some((r) => r.secondary.includes('Mixtape/Street')),
        unofficial,
        compilationOnly: releases.length > 0 && releases.every((r) => r.secondary.includes('Compilation')),
      },
    });
  }
  // A group song without proof for its recording is theirs when another recording of the same
  // song has it (the original of a re-recording they sing on, a single of an album track…).
  // Otherwise only its other credits stay (writing, production…), or it is left out.
  const proven = new Set(songs.filter((x) => x.credits.some((c) => c.role === 'group' && !unproven.has(c)) && x.roles.some((r) => r === 'main' || r === 'featured' || r === 'vocals' || r === 'instrument')).map(songKey));
  const out: Song[] = [];
  for (const x of songs) {
    if (!x.credits.some((c) => unproven.has(c))) {
      out.push(x);
      continue;
    }
    if (proven.has(songKey(x))) {
      for (const c of x.credits) if (unproven.has(c)) c.label = 'Otra grabación de una canción de su grupo en la que participa';
    } else {
      x.credits = x.credits.filter((c) => !unproven.has(c));
      if (!x.credits.length) {
        if (stats) stats.groupSongsWithoutArtist++;
        continue;
      }
    }
    x.roles = [...new Set(x.credits.map((c) => c.role))];
    x.confidence = x.credits.reduce<Confidence>((best, c) => (CONF_RANK[c.confidence] > CONF_RANK[best] ? c.confidence : best), 'low');
    x.sources = [...new Set(x.credits.flatMap((c) => c.evidence.map((e) => e.source)))];
    out.push(x);
  }
  return out.sort((a, b) => padDate(b.date).localeCompare(padDate(a.date)));
}

/**
 * The same date rule for searches saved before it (December 2026): a song whose date came from a
 * Genius leak date takes the earliest date of its records, or of its streaming album, instead.
 * Cheap (no requests), done each time a saved search is opened.
 */
export function redateSaved(songs: Song[]): Song[] {
  return songs.map((s) => {
    // "Intro" joined with other records' intros (2007, 2010) before generic titles stopped
    // joining by title: the date of the record Apple Music has it on.
    if (genericTitle(s.title) && s.apple?.album) {
      const mine = albumKey(s.apple.album);
      const date = s.releases.filter((r) => albumKey(r.title) === mine).map((r) => r.date).reduce<string | undefined>((a, b) => earlier(a, b), undefined) ?? s.apple.date;
      if (date && date !== s.date) return { ...s, date, year: yearOf(date) };
      if (date) return s;
    }
    if (s.date && !s.releases.some((r) => r.id.startsWith('genius-album:'))) return s;
    const others = s.releases.filter((r) => !r.id.startsWith('genius-album:'));
    const official = others.filter((r) => !r.status || r.status === 'Official');
    const dates = [...(official.length ? official : others).map((r) => r.date), s.album?.id.startsWith('apple:') ? s.album.date : undefined];
    const date = dates.reduce<string | undefined>((a, b) => earlier(a, b), undefined) ?? s.apple?.date;
    return date && date !== s.date ? { ...s, date, year: yearOf(date) } : s;
  });
}

/** Deezer's API terms forbid keeping copies of its content: searches saved by earlier versions
 *  lose Deezer's covers, preview links and artist photo when opened (the rest is our own data). */
/** Discogs' API terms: none of its data is shown once it is more than 6 hours old. */
export const DISCOGS_MAX_AGE = 6 * 60 * 60 * 1000;

/**
 * A saved search older than 6 hours without what came from Discogs: its evidence goes, credits
 * left with no other source go, and songs left with no credit go. "Search again" brings it back.
 */
export function withoutStaleDiscogs<R extends { songs: Song[]; finishedAt?: number }>(r: R, now = Date.now()): R {
  if (!r.finishedAt || now - r.finishedAt <= DISCOGS_MAX_AGE) return r;
  if (!r.songs.some((s) => s.credits.some((c) => c.evidence.some((e) => e.source === 'discogs')))) return r;
  const songs: Song[] = [];
  for (const s of r.songs) {
    const credits = s.credits
      .map((c) => ({ ...c, evidence: c.evidence.filter((e) => e.source !== 'discogs') }))
      .filter((c) => c.evidence.length > 0);
    if (!credits.length) continue;
    songs.push({
      ...s,
      credits,
      roles: s.roles.filter((role) => credits.some((c) => c.role === role)),
      sources: s.sources.filter((x) => x !== 'discogs'),
    });
  }
  return { ...r, songs };
}

export function withoutDeezerMedia<R extends { songs: Song[]; artist?: { image?: string } }>(r: R): R {
  const dz = (u?: string) => !!u && /dzcdn\.net|deezer\.com/.test(u);
  return {
    ...r,
    artist: r.artist && dz(r.artist.image) ? { ...r.artist, image: undefined } : r.artist,
    songs: r.songs.map((s) => ({
      ...s,
      coverUrl: dz(s.coverUrl) ? undefined : s.coverUrl,
      deezer: s.deezer && { id: s.deezer.id, url: s.deezer.url, durationMs: s.deezer.durationMs, explicit: s.deezer.explicit },
    })),
  };
}

/**
 * Each song at its record's first release. MusicBrainz often lists only a reissue for some
 * songs of a record and the first edition for others: most of Extremoduro's "Rock transgresivo"
 * (1989) is dated by its 1994 reissue, so those songs showed and sorted in 1994, after records
 * of 1991–1993. A studio original takes the earliest date of its own record: the releases of its
 * MusicBrainz release group, and the releases with no group (Apple Music's) called like it, only
 * when the artist has a single record by that name (Weezer's self-titled albums of 1994, 2001 and
 * 2008 are three records). Official releases only; never a later date.
 */
export function withRecordDates(songs: Song[]): Song[] {
  const artistOf = (s: Song) => key(s.mainArtists[0] ?? s.artistCredit);
  const byGroup = new Map<string, string>();
  const byName = new Map<string, string>();
  const groupsNamed = new Map<string, Set<string>>();
  for (const s of songs)
    for (const r of s.releases) {
      if (!r.date || (r.status && r.status !== 'Official') || r.id.startsWith('genius-album:')) continue;
      const name = `${albumKey(r.title)}|${artistOf(s)}`;
      if (r.groupId) {
        (groupsNamed.get(name) ?? groupsNamed.set(name, new Set()).get(name)!).add(r.groupId);
        const d = earlier(byGroup.get(r.groupId), r.date);
        if (d) byGroup.set(r.groupId, d);
      } else {
        const d = earlier(byName.get(name), r.date);
        if (d) byName.set(name, d);
      }
    }
  const firstOf = (s: Song): string | undefined => {
    const name = `${albumKey(s.album!.title)}|${artistOf(s)}`;
    const groups = groupsNamed.get(name) ?? new Set<string>();
    const group = s.album!.groupId ?? (groups.size === 1 ? [...groups][0] : undefined);
    // Two records by that name: a release with no group could be of either.
    const unique = groups.size === 0 || (groups.size === 1 && (!group || groups.has(group)));
    const own = group ? byGroup.get(group) : undefined;
    const named = unique ? byName.get(name) : undefined;
    return earlier(own, named);
  };
  let changed = false;
  const out = songs.map((s) => {
    // Studio originals only: a re-recording ("versión 2004") or an instrumental is of its own year.
    if (!s.album?.title || !s.date || isTake(s)) return s;
    const d = firstOf(s);
    if (!d || earlier(d, s.date) !== d || d === s.date || yearOf(d) === yearOf(s.date)) return s;
    changed = true;
    return { ...s, date: d, year: yearOf(d) };
  });
  return changed ? out : songs;
}
