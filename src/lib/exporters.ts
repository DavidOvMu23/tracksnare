/**
 * Everything that leaves the app as a file: the song list as CSV/JSON/M3U, and the playlist
 * file in Soundiiz's own CSV format (title, artist, album, ISRC, Apple Music track…) used to
 * create the playlist on Apple Music. Also the playlist order (`sortSongs`) and splitting into
 * parts of 200 songs (Soundiiz's free limit).
 */
import { albumKey, formatDuration, key } from './normalize';
import { isLive, songIds } from './songKey';
import { dict, getLang, tx, type Lang } from './i18n';
import { SOURCE_LABEL, type ResearchResult, type Song } from './types';

const CONF = { es: { high: 'Alta', medium: 'Media', low: 'Baja' }, en: { high: 'High', medium: 'Medium', low: 'Low' } } as const;
const HEAD = {
  es: ['Título', 'Versión', 'Artistas', 'Featuring', 'Álbum', 'Fecha', 'Duración', 'Rol', 'Detalle', 'Como (alias)', 'Confianza', 'Fuentes', 'Evidencias', 'En streaming', 'ISRC', 'Deezer', 'MusicBrainz'],
  en: ['Title', 'Version', 'Artists', 'Featuring', 'Album', 'Date', 'Length', 'Role', 'Detail', 'As (alias)', 'Confidence', 'Sources', 'Evidence', 'On streaming', 'ISRC', 'Deezer', 'MusicBrainz'],
};
/** MusicBrainz recording ids only (others come from Discogs or Genius). */
const mbIds = (s: Song) => s.recordingIds.filter((id) => !id.includes(':'));

function cell(v: string | number | undefined, sheet = false) {
  let s = String(v ?? '');
  // Opened in a spreadsheet, a cell starting with = + - @ is a formula: titles come from sources
  // anyone can edit (and from shared searches), so such a cell starts with ' (OWASP's advice).
  if (sheet && typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** `bom`: the file is for spreadsheets (the full data), not for an import service. */
function csv(rows: (string | number | undefined)[][], bom = true) {
  return (bom ? '\uFEFF' : '') + rows.map((r) => r.map((v) => cell(v, bom)).join(',')).join('\r\n') + '\r\n';
}

/** Full data: one row per song × role, with sources and confidence. */
export function toCsv(songs: Song[], lang: Lang = getLang()): string {
  const t = dict(lang);
  const rows: (string | number | undefined)[][] = [HEAD[lang]];
  for (const s of songs) {
    for (const c of s.credits) {
      rows.push([
        s.title, s.version ? tx(s.version, lang) : 'Original', s.mainArtists.join(', '), s.featuredArtists.join(', '), s.album?.title, s.date, formatDuration(s.durationMs),
        t.role[c.role], tx(c.label, lang), [...new Set(c.evidence.map((e) => e.as).filter(Boolean))].join(', '), CONF[lang][c.confidence],
        [...new Set(c.evidence.map((e) => SOURCE_LABEL[e.source]))].join(', '),
        c.evidence.map((e) => `${tx(e.detail, lang)}${e.url ? ` <${e.url}>` : ''}`).join(' | '),
        s.onStreaming ? (lang === 'es' ? 'sí' : 'yes') : 'no', s.isrcs.join(' '), s.deezer?.url, mbIds(s).map((id) => `https://musicbrainz.org/recording/${id}`).join(' '),
      ]);
    }
  }
  return csv(rows);
}

export function toJson(result: ResearchResult, songs: Song[]): string {
  return JSON.stringify({ exportedAt: new Date().toISOString(), artist: result.artist, notes: result.notes, songs }, null, 2);
}

export function toM3u(songs: Song[], name: string): string {
  const out = ['#EXTM3U', `#PLAYLIST:${name}`];
  for (const s of songs) {
    out.push(`#EXTINF:${s.durationMs ? Math.round(s.durationMs / 1000) : -1},${s.mainArtists.join(', ')} - ${s.title}`);
    const link = s.deezer?.url ?? s.trackLinks?.spotify ?? (mbIds(s)[0] ? `https://musicbrainz.org/recording/${mbIds(s)[0]}` : undefined);
    if (link) out.push(link);
    else out.pop();
  }
  return out.join('\n') + '\n';
}

// ---------- Playlist hand-off (Soundiiz / TuneMyMusic) ----------

export interface PlaylistRow {
  title: string;
  artist: string;
  album: string;
  isrc: string;
  durationMs?: number;
  /** The exact Apple Music track: in Soundiiz's own file format it says which track it is. */
  appleUrl?: string;
}

/** Order of a playlist: a field and a direction (random ignores the direction and uses the seed).
 *  Songs missing the field (no date, no album, no duration) always go last. Ties: date, then title. */
export type OrderBy = 'date' | 'title' | 'album' | 'artist' | 'duration' | 'random';
export interface PlaylistOrder { by: OrderBy; desc: boolean; seed?: number }
export const DEFAULT_ORDER: PlaylistOrder = { by: 'date', desc: false };

const cmpText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
const artistOf = (s: Song) => (s.mainArtists.length ? s.mainArtists : [s.artistCredit]).join(', ');
/** Small deterministic hash so a shuffle stays the same until the user asks for another one. */
const mix = (str: string, seed: number) => {
  let h = seed ^ 0x9e3779b9;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x5bd1e995) ^ (h >>> 15);
  return h >>> 0;
};

export function sortSongs(songs: Song[], order: PlaylistOrder = DEFAULT_ORDER): Song[] {
  const { by, desc, seed = 1 } = order;
  const field = (s: Song): string | number | undefined =>
    by === 'date' ? s.date : by === 'title' ? s.title : by === 'album' ? s.album?.title : by === 'artist' ? artistOf(s) : by === 'duration' ? s.durationMs : undefined;
  // Ties (same date: a whole record, or several released the same day): each record together,
  // in its own track order (Extremoduro's 2004 reissues went in alphabetical order, records mixed).
  const albumOf = (s: Song) => s.apple?.album ?? s.album?.title ?? '';
  const ties = (a: Song, b: Song) =>
    (by === 'album' && cmpText(a.album?.title ?? '', b.album?.title ?? '')) ||
    (!a.date || !b.date ? (a.date ? 0 : 1) - (b.date ? 0 : 1) : a.date.localeCompare(b.date)) ||
    cmpText(albumOf(a), albumOf(b)) ||
    (a.trackPos ?? 1e9) - (b.trackPos ?? 1e9) ||
    cmpText(a.title, b.title);
  if (by === 'date') {
    // Each record stays together and in its track order, placed at the record's release date
    // (the date most of its songs share), even if a song came out earlier as a single.
    // A record: Apple Music's album, or else the MusicBrainz release group (Weezer's three
    // self-titled albums are three records), or else its name.
    const keyOf = (s: Song) =>
      s.apple?.album ? s.apple.album.toLowerCase().trim() : s.album?.groupId ? `${s.album.title.toLowerCase().trim()}#${s.album.groupId}` : albumOf(s).toLowerCase().trim() || `song:${s.id}`;
    const groups = new Map<string, Song[]>();
    for (const s of songs) {
      const k = keyOf(s);
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(s);
    }
    const groupDate = new Map<string, string | undefined>();
    for (const [k, list] of groups) {
      // The record's first release under that name, from any of its songs ("Rock transgresivo",
      // 1989: MusicBrainz dates most of its songs by the 1994 reissue, and the record went after
      // 1993's "¿Dónde están mis amigos?"). A song released earlier as a single does not count:
      // only releases called like the record.
      const name = albumKey(k.replace(/#[^#]*$/, ''));
      // Releases of another record with the same name do not count.
      const own = new Set(list.map((x) => x.album?.groupId).filter((g): g is string => !!g));
      const named = list.flatMap((x) => x.releases.filter((r) => r.date && albumKey(r.title) === name && (!r.groupId || !own.size || own.has(r.groupId))));
      // Genius's album date is often the first leak's ("L8 To The Party, Vol. 3": January 2023 on
      // Genius, out in February 2025): it only counts when no other source dates the record.
      const sure = named.filter((r) => !r.id.startsWith('genius-album:'));
      const first = (sure.length ? sure : named).map((r) => r.date!).sort()[0];
      const n = new Map<string, number>();
      for (const x of list) if (x.date) n.set(x.date, (n.get(x.date) ?? 0) + 1);
      const most = [...n].sort((x, y) => y[1] - x[1] || y[0].localeCompare(x[0]))[0]?.[0];
      groupDate.set(k, first && (!most || first < most) ? first : most);
    }
    return [...songs].sort((a, b) => {
      const ka = keyOf(a), kb = keyOf(b);
      const x = groupDate.get(ka), y = groupDate.get(kb);
      if (!x || !y) { if (x || y) return x ? -1 : 1; }
      else if (x !== y) return desc ? y.localeCompare(x) : x.localeCompare(y);
      return cmpText(ka, kb) || (a.trackPos ?? 1e9) - (b.trackPos ?? 1e9) || cmpText(a.title, b.title);
    });
  }
  if (by === 'random') {
    const r = new Map(songs.map((s) => [s, mix(s.id ?? s.title, seed)]));
    return [...songs].sort((a, b) => r.get(a)! - r.get(b)! || cmpText(a.title, b.title));
  }
  return [...songs].sort((a, b) => {
    const x = field(a), y = field(b);
    if (x === undefined || x === '' || y === undefined || y === '') return (x === undefined || x === '' ? 1 : 0) - (y === undefined || y === '' ? 1 : 0) || ties(a, b);
    const c = typeof x === 'number' && typeof y === 'number' ? x - y : cmpText(String(x), String(y));
    return (desc ? -c : c) || ties(a, b);
  });
}

/** One row per distinct title + artist (versions keep their own title), in the chosen order. */
/**
 * The ISRC the playlist file carries: it is how Soundiiz picks the exact recording. Always the
 * original's (project decision, December 2026: the version with explicit lyrics, never the
 * clean one when both exist). When Apple Music only has the clean copy, none: the original's
 * would find nothing and Soundiiz drops the song (CHASE B's "Ring Ring"); by the name it takes
 * the clean copy, the only one there is.
 */
function isrcFor(s: Song, appleCleanOnly: boolean): string {
  if (appleCleanOnly) return '';
  return s.originalIsrc ?? s.isrcs[0] ?? '';
}

/**
 * Rows of the playlist file. With `tags` (Apple Music's own spelling of each song, see
 * `appleTags`), name, artist and album are written as Apple Music has them, so the importing
 * service finds that exact track.
 */
export function playlistRows(
  songs: Song[],
  order: PlaylistOrder = DEFAULT_ORDER,
  tags?: Map<string, { url?: string; title: string; artist: string; album: string; explicitness?: string; unplayable?: boolean; isrc?: string; durationMs?: number }>,
  /** Filled with the songs left out, and why: said in the wizard, never silently. */
  leftOut?: { song: Song; why: 'unplayable' | 'same'; as?: string }[],
  /** Songs placed where another one would go (a remaster where its original goes), by id. */
  sortAs?: Map<string, Song>,
): PlaylistRow[] {
  const seen = new Map<string, string>();
  const ids = songIds(songs);
  const rows: PlaylistRow[] = [];
  const proxy = new Map<Song, Song>();
  const sorted = sortAs?.size
    ? sortSongs(songs.map((s) => { const p = sortAs.get(s.id); if (!p) return s; proxy.set(p, s); return p; }), order).map((p) => proxy.get(p) ?? p)
    : sortSongs(songs, order);
  for (const s of sorted) {
    const tag = tags?.get(s.id);
    // Only sold on the iTunes Store, not on Apple Music: no playlist can have it.
    if (tag?.unplayable) {
      leftOut?.push({ song: s, why: 'unplayable' });
      continue;
    }
    const artist = tag?.artist ?? artistOf(s);
    const title = tag?.title ?? s.title;
    // The same song twice (same title, version and artist) goes once; a live or remixed version
    // is another song (with "include live and remixes" on, it was dropped next to the studio
    // one, and came back with Apple's titles: 194 songs before download, 202 after, for Robe).
    // The version is ours on both steps, so the count does not change once Apple's names arrive.
    // Each Apple Music track once, and each song once per take (the studio song on two records
    // goes once; its live version is another). Grouped as the page groups them (songIds), never
    // by Apple's names: two different songs called "Intro" both go, as the page counts them.
    const same = `song:${ids.get(s)}|${key(s.version ?? '')}|${isLive(s) ? 'live' : ''}`;
    const track = tag?.url || s.apple?.url;
    const dup = (track && seen.get(track)) || seen.get(same);
    if (dup) {
      leftOut?.push({ song: s, why: 'same', as: dup });
      continue;
    }
    if (track) seen.set(track, `${title} — ${artist}`);
    seen.set(same, `${title} — ${artist}`);
    rows.push({ title, artist, album: tag?.album ?? s.album?.title ?? '', isrc: tag?.isrc ?? isrcFor(s, tag?.explicitness === 'cleaned'), durationMs: tag?.durationMs ?? s.deezer?.durationMs ?? s.durationMs, appleUrl: tag?.url ?? s.apple?.url });
  }
  return rows;
}

export function splitParts<T>(rows: T[], size: number): T[][] {
  const parts: T[][] = [];
  for (let i = 0; i < rows.length; i += size) parts.push(rows.slice(i, i + size));
  return parts.length ? parts : [[]];
}

export const partTitle = (name: string, i: number, n: number) => (n > 1 ? `${name} (${i + 1}/${n})` : name);

/** CSV with the column names used by TuneMyMusic exports, which Soundiiz also reads. */
/**
 * Soundiiz's own file format (the columns of its exports). With it Soundiiz uses the ISRC to pick
 * the exact recording: tested in December 2026 with 11 songs whose clean copy Apple Music's
 * search shows first, 10 came in as the original (the old format, with an "ISRC" column, got the
 * clean copy). The playlist's name comes from the file name. Only the columns that worked are
 * filled.
 */
export function playlistCsv(rows: PlaylistRow[], _name?: string): string {
  return csv(
    [
      ['title', 'artist', 'album', 'isrc', 'platform', 'trackId', 'duration', 'addedDate', 'addedBy', 'url'],
      ...rows.map((r) => {
        // The Apple Music track itself (platform, its id and link), as Soundiiz writes the
        // platform's track in its own exports: one more way to find the exact track.
        const id = r.appleUrl?.match(/[?&]i=(\d+)/)?.[1];
        return [r.title, r.artist, r.album, r.isrc, id ? 'applemusic' : '', id ?? '', r.durationMs ? `${Math.round(r.durationMs / 1000)}s` : '', '', '', id ? r.appleUrl!.replace(/[?&]uo=\d+/, '') : ''];
      }),
    ],
    false,
  );
}

export function playlistText(rows: PlaylistRow[]): string {
  return rows.map((r) => `${r.artist} - ${r.title}`).join('\n') + '\n';
}

export function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function fileSlug(s: string) {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'playlist';
}
