# Privacy

Tracksnare has no accounts and no analytics, and keeps no personal data on its server. It is run by David O, contact: hello@dev-id.dev. The same policy is on the site at [tracksnare.dev-id.dev/#/legal](https://tracksnare.dev-id.dev/#/legal).

## What stays in your browser

- **Your searches and their results** (IndexedDB), and a cache of the answers from the music APIs: up to 7 days (a month for Apple Music's), 6 hours for Discogs, and none for Deezer, whose answers are only kept in memory while the page is open. Answers past that are deleted from your browser (Discogs' on every visit, the rest once a day).
- **Your preferences:** language, search depth, playlist order, recent artists, and which Wikimedia photo belongs to each artist (localStorage).

They never leave your device, except a finished search (below). You can delete them by clearing the site's data in your browser.

## Shared searches

When you finish searching an artist, the result is uploaded (searches already saved in your browser from the last 90 days are uploaded too, in the background, keeping their date) to Tracksnare's server (Cloudflare KV) so the next visitor who opens that artist sees it at once, and the artist appears in the public **Recently searched** list on the home page. It holds music data only (songs, credits, records, links), nothing about you, and nobody can tell who made it. Deezer's and Discogs' data are left out (their terms). A shared search is deleted 90 days after its last update.

To limit abuse, uploads are counted per IP address for one day: the address is stored only as an irreversible hash, which is deleted after 2 days.

## Who your browser talks to

To find songs, your browser asks these services directly. Each one receives your IP address and the artist or song being looked up, as with any website that uses them:

- [MusicBrainz](https://musicbrainz.org) ([privacy](https://metabrainz.org/privacy))
- [Deezer](https://www.deezer.com) ([privacy](https://www.deezer.com/legal/personal-datas))
- [Apple / iTunes Search](https://www.apple.com) ([privacy](https://www.apple.com/legal/privacy/))
- [Cover Art Archive](https://coverartarchive.org) ([terms](https://archive.org/about/terms))
- [Wikidata and Wikimedia Commons](https://commons.wikimedia.org), for artist photos ([privacy](https://foundation.wikimedia.org/wiki/Policy:Privacy_policy))

Requests to **MusicBrainz**, **Genius** and **Discogs**, and Apple Music's trending-artists chart, go through Tracksnare's own small proxy, which adds the private API keys (MusicBrainz needs none: it goes through the proxy only so its answers are shared between visitors, and your browser asks MusicBrainz directly when the proxy fails). The proxy keeps no logs of its own and only caches the public answers (song and artist data) to share them between visitors. It runs on [Cloudflare](https://www.cloudflare.com/privacypolicy/).

## Playlists

The playlist file is created in your browser and downloaded to your device. You decide whether to upload it to [Soundiiz](https://soundiiz.com) or anywhere else. Tracksnare never sees your Apple Music or Soundiiz account.
