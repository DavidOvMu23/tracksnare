# Roadmap

What is planned or being considered. Ideas and help are welcome: open an issue.

## Next

- **Band songs as an opt-in category.** Today a band's song only appears when there is proof the artist is on it. An optional "Their bands' songs" choice would add the rest, clearly labelled as band songs (The Jackson 5 for Michael Jackson, Extremoduro for Robe).
- **Search a new artist from the playlist wizard.** "Add another artist" currently lists only artists searched before.

- **Spotify support (in progress).** Spotify's platform limits us a lot: creating an app needs a Premium account, and an app in development mode only works for 5 users. We are looking for a free way to confirm songs and create playlists on Spotify. If you know one, open an issue.

## Later

- **Faster first searches for popular artists:** route MusicBrainz through the proxy with Cloudflare's shared cache, so an artist searched by one visitor is instant for the next.
- **Other platforms:** YouTube Music, Deezer, Amazon Music and Tidal, when there is a free and allowed way to confirm songs and create playlists. The code paths still exist (`ACTIVE_PLATFORMS`).
- **Discogs back on**, once it can run without slowing searches down (it allows 60 requests per minute and gives one record per request).

## Done recently

- **Public release** on Cloudflare Pages, at [tracksnare.dev-id.dev](https://tracksnare.dev-id.dev).

See [CHANGELOG.md](../CHANGELOG.md).
