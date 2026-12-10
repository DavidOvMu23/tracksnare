import { key } from './normalize.ts';
import type { Song } from './types.ts';

/**
 * The same song in another recording shares this key: the studio original, its live version,
 * its instrumental and a re-recording ("Amor castúo", "… [En directo]", "… (versión 2004)").
 * Same title (without the parts in brackets) by the same main artist.
 * (No other imports: the server counts shared searches with it too.)
 */
export function songKey(s: Pick<Song, 'title' | 'baseTitle' | 'mainArtists' | 'artistCredit'>): string {
  const title = s.baseTitle || s.title;
  const bare = key(title.replace(/\s*[([][^)\]]*[)\]]/g, ' ')) || key(title);
  return `${bare}|${key(s.mainArtists[0] ?? s.artistCredit)}`;
}
