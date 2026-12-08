# Privacy

Tracksnare has no accounts, no analytics and no database of its own.

## What stays in your browser

- **Your searches and their results,** and a cache of the answers from the music APIs (IndexedDB, 7 days).
- **Your preferences:** language, platforms, playlist order, recent artists (localStorage).

They never leave your device. You can delete them by clearing the site's data in your browser.

## Who your browser talks to

To find songs, your browser asks these services directly. Each one receives your IP address and the artist or song being looked up, as with any website that uses them:

- [MusicBrainz](https://musicbrainz.org) ([privacy](https://metabrainz.org/privacy))
- [Deezer](https://www.deezer.com) ([privacy](https://www.deezer.com/legal/personal-datas))
- [Apple / iTunes Search](https://www.apple.com) ([privacy](https://www.apple.com/legal/privacy/))
- [Cover Art Archive](https://coverartarchive.org)

Requests to **Genius**, **Discogs** and **Last.fm** go through Tracksnare's own small proxy, which adds the private API keys. The proxy keeps no logs of its own and only caches the public answers (song and artist data) to share them between visitors. It runs on [Cloudflare](https://www.cloudflare.com/privacypolicy/).

## Playlists

The playlist file is created in your browser and downloaded to your device. You decide whether to upload it to [Soundiiz](https://soundiiz.com) or anywhere else. Tracksnare never sees your Apple Music or Soundiiz account.
