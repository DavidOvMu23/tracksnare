# Privacy

Tracksnare has no accounts, no analytics and no database of its own. It is run by David O, contact: hello@dev-id.dev. The same policy is on the site at [tracksnare.dev-id.dev/#/legal](https://tracksnare.dev-id.dev/#/legal).

## What stays in your browser

- **Your searches and their results** (IndexedDB), and a cache of the answers from the music APIs: up to 7 days, 6 hours for Discogs, and none for Deezer, whose answers are only kept in memory while the page is open.
- **Your preferences:** language, search depth, playlist order, recent artists, and which Wikimedia photo belongs to each artist (localStorage).

They never leave your device. You can delete them by clearing the site's data in your browser.

## Who your browser talks to

To find songs, your browser asks these services directly. Each one receives your IP address and the artist or song being looked up, as with any website that uses them:

- [MusicBrainz](https://musicbrainz.org) ([privacy](https://metabrainz.org/privacy))
- [Deezer](https://www.deezer.com) ([privacy](https://www.deezer.com/legal/personal-datas))
- [Apple / iTunes Search](https://www.apple.com) ([privacy](https://www.apple.com/legal/privacy/))
- [Cover Art Archive](https://coverartarchive.org) ([terms](https://archive.org/about/terms))
- [Wikidata and Wikimedia Commons](https://commons.wikimedia.org), for artist photos ([privacy](https://foundation.wikimedia.org/wiki/Policy:Privacy_policy))

Requests to **Genius** and **Discogs**, and Apple Music's trending-artists chart, go through Tracksnare's own small proxy, which adds the private API keys. The proxy keeps no logs of its own and only caches the public answers (song and artist data) to share them between visitors. It runs on [Cloudflare](https://www.cloudflare.com/privacypolicy/).

## Playlists

The playlist file is created in your browser and downloaded to your device. You decide whether to upload it to [Soundiiz](https://soundiiz.com) or anywhere else. Tracksnare never sees your Apple Music or Soundiiz account.
