/** What the artist did on a song. Ordered from "sings it" to "behind the scenes". */
export type Role =
  | 'main' // lead artist
  | 'featured' // featured / guest artist
  | 'vocals' // vocals (additional, backing, or a voice not credited in the title)
  | 'production' // production
  | 'writing' // songwriting / lyrics
  | 'engineering' // mixing, recording, mastering
  | 'instrument' // instruments, programming
  | 'remix' // remix
  | 'group' // as a member of a band, with proof they take part in the song
  | 'band'; // a song by their band with no proof they are on it (shown apart, opt-in)

export type Confidence = 'high' | 'medium' | 'low';
export type Source = 'musicbrainz' | 'deezer' | 'discogs' | 'genius' | 'apple';
export const SOURCE_LABEL: Record<Source, string> = { musicbrainz: 'MusicBrainz', deezer: 'Deezer', discogs: 'Discogs', genius: 'Genius', apple: 'Apple Music' };

export interface Evidence {
  source: Source;
  /** Human text of what the source says, in Spanish (translated for display by `tx()`), e.g. "Productor". */
  detail: string;
  /** Alias / identity through which the credit was found (e.g. "Larry Fisherman"). */
  as?: string;
  /** track = credited on this recording; release = credited on the whole album; work = credited on the composition. */
  scope: 'track' | 'release' | 'work';
  url?: string;
}

export interface Credit {
  role: Role;
  /** Specific label shown to the user ("Coros", "Mezcla", "Guitarra"…). */
  label: string;
  /** false when the artist does not appear in the official artist credit (e.g. uncredited vocals). */
  credited: boolean;
  evidence: Evidence[];
  confidence: Confidence;
}

export interface Release {
  id: string;
  groupId?: string;
  title: string;
  date?: string;
  /** Album, Single, EP, Broadcast, Other. */
  type?: string;
  /** Compilation, Mixtape/Street, Live, Soundtrack, Remix, DJ-mix… */
  secondary: string[];
  status?: string; // Official, Promotion, Bootleg, Pseudo-Release
  artist?: string;
  /** Official streaming pages of this release, from MusicBrainz URL relationships. */
  links?: PlatformLinks;
  /** UPC/EAN of the release (MusicBrainz), used to find it on Apple Music. */
  barcode?: string;
}

export type Platform = 'spotify' | 'apple' | 'youtube' | 'deezer' | 'amazon' | 'tidal';
export type PlatformLinks = Partial<Record<Platform, string>>;
export const PLATFORM_LABEL: Record<Platform, string> = {
  spotify: 'Spotify',
  apple: 'Apple Music',
  youtube: 'YouTube Music',
  deezer: 'Deezer',
  amazon: 'Amazon Music',
  tidal: 'Tidal',
};
export const PLATFORM_ORDER: Platform[] = ['spotify', 'apple', 'youtube', 'deezer', 'amazon', 'tidal'];
/** For now the app is for personal use with Apple Music only; the rest will come later. */
export const ACTIVE_PLATFORMS: Platform[] = ['apple'];

export interface Song {
  /** Stable key (merged recordings share it). */
  id: string;
  title: string;
  /** Title without version or featuring parts. */
  baseTitle: string;
  /** Version label in Spanish ("Remix", "En directo" = live, "Acústica" = acoustic…), or undefined for the original. */
  version?: string;
  /** Artists exactly as credited on the recording (with join phrases). */
  artistCredit: string;
  mainArtists: string[];
  featuredArtists: string[];
  durationMs?: number;
  date?: string;
  year?: number;
  album?: Release;
  releases: Release[];
  isrcs: string[];
  /**
   * ISRC of the original (not Apple's or Deezer's clean copy): the original and its clean copy
   * have the same title and length, so they end up in one song with both codes. Playlist files
   * carry this one, which is how Soundiiz picks the right copy (tested December 2026).
   */
  originalIsrc?: string;
  recordingIds: string[];
  /** Place on its Apple Music record (disc × 1000 + track), filled at export to keep records in order. */
  trackPos?: number;
  credits: Credit[];
  roles: Role[];
  confidence: Confidence;
  sources: Source[];
  /** Available on streaming platforms (ISRC, official release or found on Deezer). */
  onStreaming: boolean;
  /** Exact links to this song on platforms (verified by a source, e.g. Genius). */
  trackLinks?: PlatformLinks;
  /** `cover`/`preview` only exist in searches saved by old versions: Deezer media is not used (its API terms). */
  deezer?: { id: number; url: string; cover?: string; preview?: string; durationMs?: number; explicit?: boolean };
  /**
   * Clean ("edited") version of a song with explicit lyrics, found on Deezer during the search:
   * its ISRC and album; null = only the explicit version exists. Missing = not explicit, or
   * not known (see `ResearchResult.cleanChecked`).
   */
  clean?: { isrc?: string; album?: string } | null;
  /** The song found on Apple Music (same title, version, artist and duration). */
  /** On Apple Music: the exact track, with its name, artist and album as Apple writes them (for the playlist file). */
  apple?: {
    url: string;
    /** Release date of the track on Apple Music (used when no record gives one). */
    date?: string;
    preview?: string;
    title?: string;
    artist?: string;
    album?: string;
    /** Apple's clean copy of this track (same names, no swearing), when there is one. */
    clean?: { url: string; title: string; artist: string; album: string };
    /** Apple Music only has the clean copy. */
    cleanOnly?: boolean;
    /** Apple marks the track explicit. */
    explicit?: boolean;
  };
  coverUrl?: string;
  flags: { live: boolean; soundtrack: boolean; mixtape: boolean; unofficial: boolean; compilationOnly: boolean };
}

export interface Identity {
  id: string;
  name: string;
  kind: 'main' | 'alias' | 'person' | 'group';
  /** How it is related to the main artist, in plain words. */
  note: string;
}

export interface ArtistInfo {
  mbid: string;
  name: string;
  disambiguation?: string;
  country?: string;
  type?: string;
  lifeSpan?: { begin?: string; end?: string; ended?: boolean };
  aliases: string[];
  identities: Identity[];
  links: { deezer?: string; spotify?: string; apple?: string; wikidata?: string; youtube?: string };
  image?: string;
}

export interface ResearchResult {
  artist: ArtistInfo;
  songs: Song[];
  finishedAt?: number;
  /** Developer data: how long the search took and what it asked (see the dev panel). */
  timing?: {
    totalMs: number;
    /** Time per step, in order (label of the progress message), and the songs found and
     *  confirmed on Apple Music when it ended (missing in searches made before this). */
    steps: [string, number, number?, number?][];
    /** Requests per source during this search: over the network, or from the cache. */
    requests: Record<string, { net: number; cached: number }>;
  };
  /** Songs confirmed on Apple Music by each step of the check (catalog, upc, search, final-…). */
  appleStats?: Record<string, number>;
  /** Search level it was made with (missing = deep). */
  depth?: Depth;
  /** Things we could not check, told to the user honestly. */
  notes: string[];
  /** Sources that were consulted for this result. */
  sources?: Source[];
  /** Which token-based sources were available when it was made (to redo it once they are). */
  configured?: { genius: boolean; discogs: boolean };
  /** Platforms whose catalogue was checked song by song (a song without a match is not there). */
  checked?: Platform[];
  /** Clean versions were looked up for the explicit songs (searches made before this lack it). */
  cleanChecked?: boolean;
  /** Songs with only a Genius/MusicBrainz link to Apple Music were turned into the exact track (or not counted). */
  linksResolved?: boolean;
  /** Taken from another visitor's shared search (when it finished there); never uploaded again. */
  sharedFrom?: number;
  /** Bands (MusicBrainz ids) the visitor added to the search (all their songs count). */
  bands?: string[];
  version: number;
}

export interface Progress {
  phase: 'identity' | 'releases' | 'credits' | 'writing' | 'verify' | 'done' | 'error';
  message: string;
  /** 0–1 */
  ratio: number;
  songs: number;
}

export const ROLE_ORDER: Role[] = ['main', 'featured', 'vocals', 'group', 'production', 'writing', 'remix', 'engineering', 'instrument', 'band'];

/** Only a song by one of their bands, with no proof the artist is on it (kept apart, opt-in). */
export const bandOnly = (s: { roles: Role[] }) => s.roles.length > 0 && s.roles.every((r) => r === 'band');

/** Roles where the artist's voice/performance is on the record. */
export const PERFORMING: Role[] = ['main', 'featured', 'vocals', 'group'];

/** Search level: quick keeps the old caps (a few minutes); deep has none (can take long). */
export type Depth = 'quick' | 'deep';
