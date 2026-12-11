/**
 * An uploaded search is checked against the sources before it is shared (server/shared.ts):
 * anyone can upload, and a made-up search (songs that are not the artist's, Apple Music links to
 * other tracks) would reach every visitor who opens that artist, and their playlists.
 *
 * A random sample of the songs with an Apple Music track (the ones a playlist takes) is checked:
 *  - on MusicBrainz, when the song has a MusicBrainz recording: it exists, has that title, and a
 *    song of theirs (lead, featured, as a member, of their band) credits them or one of their
 *    other names or bands;
 *  - on Apple Music: the track exists, has that title, and a song of theirs names them.
 * Most checks must pass (a few fail for real searches: a track Apple took down, a featuring Apple
 * does not write). The sample is random, so an upload cannot know which songs are checked.
 */
import { key, parseTitle, sameTitle } from '../src/lib/normalize.ts';
import type { ResearchResult, Role, Song } from '../src/lib/types.ts';

export const SAMPLE = 30;
export const MIN_SHARE = 0.8;

/**
 * MusicBrainz from Cloudflare: its servers share their addresses with many other sites, so
 * MusicBrainz often answers "busy" (503; about half the requests in a test of December 2026),
 * and an upload refused for that never reached "Recently searched". Asked again a few times, with
 * longer pauses (waiting costs Cloudflare no CPU time). `waits` is changed by the tests.
 */
export const mbRetry = { waits: [1100, 2000, 4000] };
export async function mbGet(fetcher: typeof fetch, url: string, ua: string): Promise<Response | null> {
  for (let i = 0; ; i++) {
    const res = await fetcher(url, { headers: { 'user-agent': ua, accept: 'application/json' } }).catch(() => null);
    const busy = !res || res.status === 429 || res.status >= 500;
    if (!busy || i >= mbRetry.waits.length) return res;
    await new Promise((ok) => setTimeout(ok, mbRetry.waits[i]));
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Roles where the song is theirs: its credit names them, or one of their other names or bands. */
const THEIRS: Role[] = ['main', 'featured', 'group', 'band'];

/** What the server reads of the artist on MusicBrainz (`?inc=aliases+artist-rels`). */
export interface MbArtist {
  name?: string;
  disambiguation?: string;
  type?: string;
  aliases?: { name?: string }[];
  relations?: { 'target-type'?: string; artist?: { id?: string; name?: string } }[];
}

export type Verdict = 'ok' | 'bad' | 'unavailable';

/** Same title, allowing what one side adds ("Song" and "Song (Remastered)"), and Apple's asterisks. */
const sameSong = (a = '', b = '') => {
  const x = parseTitle(a).baseKey;
  const y = parseTitle(b).baseKey;
  return (!!x && !!y && (x === y || x.startsWith(y) || y.startsWith(x))) || sameTitle(parseTitle(a).base, parseTitle(b).base) || sameTitle(parseTitle(b).base, parseTitle(a).base);
};

function sample<T>(list: T[], n: number): T[] {
  const a = [...list];
  const r = new Uint32Array(a.length);
  crypto.getRandomValues(r);
  for (let i = a.length - 1; i > 0; i--) {
    const j = r[i] % (i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

const appleId = (s: Song) => s.apple?.url.match(/[?&]i=(\d+)/)?.[1];
const storeOf = (s: Song) => s.apple?.url.match(/music\.apple\.com\/([a-z]{2})\//)?.[1] ?? 'us';

export async function verifySongs(r: ResearchResult, mbid: string, artist: MbArtist, fetcher: typeof fetch, ua: string): Promise<Verdict> {
  const picked = sample(r.songs.filter((s) => appleId(s)), SAMPLE);
  if (!picked.length) return 'ok';
  const ids = new Set([mbid, ...(artist.relations ?? []).filter((x) => x['target-type'] === 'artist' && x.artist?.id).map((x) => x.artist!.id!)]);
  const names = [artist.name, ...(artist.aliases ?? []).map((a) => a.name), ...(artist.relations ?? []).map((x) => x.artist?.name)]
    .map((n) => key(n ?? ''))
    .filter((n) => n.length >= 2);
  const theirs = (s: Song) => s.roles.some((x) => THEIRS.includes(x));
  let passed = 0;
  let total = 0;
  const check = (ok: boolean) => {
    total++;
    if (ok) passed++;
  };

  // MusicBrainz: one search for the sampled recordings.
  const withRec = picked.map((s) => [s, s.recordingIds.find((id) => UUID.test(id))] as const).filter((x): x is readonly [Song, string] => !!x[1]);
  if (withRec.length) {
    const q = withRec.map(([, id]) => `rid:${id}`).join(' OR ');
    const url = `https://musicbrainz.org/ws/2/recording?query=${encodeURIComponent(q)}&limit=100&fmt=json`;
    // MusicBrainz asks for a second between requests (the artist was just asked).
    await new Promise((ok) => setTimeout(ok, mbRetry.waits[0] ?? 0));
    const res = await mbGet(fetcher, url, ua);
    if (!res?.ok) return 'unavailable';
    const data = (await res.json().catch(() => null)) as { recordings?: { id: string; title?: string; 'artist-credit'?: { artist?: { id?: string } }[] }[] } | null;
    if (!data) return 'unavailable';
    const found = new Map((data.recordings ?? []).map((x) => [x.id, x]));
    for (const [s, id] of withRec) {
      const rec = found.get(id);
      check(!!rec && sameSong(rec.title, s.title) && (!theirs(s) || (rec['artist-credit'] ?? []).some((c) => ids.has(c.artist?.id ?? ''))));
    }
  }

  // Apple Music: one lookup per storefront (almost always one). Unavailable: not checked.
  const byStore = new Map<string, Song[]>();
  for (const s of picked) (byStore.get(storeOf(s)) ?? byStore.set(storeOf(s), []).get(storeOf(s))!).push(s);
  for (const [store, list] of byStore) {
    const res = await fetcher(`https://itunes.apple.com/lookup?id=${list.map(appleId).join(',')}&country=${store}`, { headers: { 'user-agent': ua } }).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { results?: { trackId?: number; trackName?: string; artistName?: string; collectionArtistName?: string }[] } | null) : null;
    if (!data?.results) continue;
    const tracks = new Map(data.results.filter((t) => t.trackId).map((t) => [String(t.trackId), t]));
    for (const s of list) {
      const t = tracks.get(appleId(s)!);
      const said = key(`${t?.artistName ?? ''} ${t?.trackName ?? ''} ${t?.collectionArtistName ?? ''}`);
      check(!!t && sameSong(t.trackName, s.title) && (!theirs(s) || names.some((n) => said.includes(n))));
    }
  }

  return !total || passed / total >= MIN_SHARE ? 'ok' : 'bad';
}
