# Tracksnare

**Every song an artist is on, turned into a playlist.** Try it at [tracksnare.dev-id.dev](https://tracksnare.dev-id.dev).

![Tracksnare home page](docs/assets/screenshot.jpg)

[Documentation](docs/README.md) • [Architecture](docs/ARCHITECTURE.md) • [Deploy](docs/DEPLOY.md) • [Roadmap](docs/ROADMAP.md) • [Changelog](CHANGELOG.md) • [Privacy](PRIVACY.md) • [Contributing](CONTRIBUTING.md)

Type an artist and Tracksnare finds every song they took part in: their own songs, featurings, guest vocals, productions, songwriting, songs released under aliases, and songs by their bands (only when there is proof they took part). It checks each song against Apple Music and exports a playlist file that [Soundiiz](https://soundiiz.com) imports into Apple Music for free.

> 🇪🇸 **En español:** Tracksnare encuentra todas las canciones de un artista (propias, colaboraciones, producciones, composiciones, alias y grupos), comprueba cuáles están en Apple Music y las convierte en una playlist que Soundiiz importa gratis. La web está en inglés y en español (botón ES/EN). Para colaborar, lee [CONTRIBUTING.md](CONTRIBUTING.md).

---

## Why

Streaming apps show an artist's own releases and a handful of "appears on" records. The rest is scattered: a featuring credited only in the title, a production credit on someone else's album, an early single released under another name. Tracksnare searches the **credits**, not the charts, and combines several open databases to put it all in one list.

## Features

- **Complete discography across roles:** lead artist, featured, vocals, production, songwriting, engineering, instruments, remixes.
- **Aliases and real names:** "Travi$ Scott", "Ye" / "Kanye West", pseudonyms and other scripts are all the same artist.
- **Only songs you can actually play:** every song in the list is matched to its exact Apple Music track. Nothing that Apple Music does not have is shown.
- **No invented collaborations:** a song is only listed when a source credits the artist. Being a member of a band is not enough; there has to be proof they are on that song.
- **Playlists in one click:** choose which songs (their own, collaborations, productions…), the sound (*Original* or *Remastered*), the order (date, title, album, artist, duration or shuffle) and the name. Ordered by date, each record goes at its first release, with its songs in track order. You get a CSV in Soundiiz's own format, split into parts of 200 songs (Soundiiz's free limit at the time of writing).
- **Original or remastered sound:** with *Remastered*, each song goes in its remaster or later re-recording when there is one, and in its original otherwise. Same songs and same order with either.
- **Add their bands to the search:** before searching, tick any of the artist's bands (Extremoduro for Robe, The Jacksons for Michael Jackson). All the band's songs come in, under *Their bands*, even the ones with no proof the artist is on them. Bands can also be added or removed later with the **Bands** button: only the new band is searched, and not even that if someone searched it this week.
- **Originals first:** when Apple Music has an explicit original and a clean version, the playlist gets the original. The clean one is only used when it is the only one.
- **Two search levels:** *Deep* (no limits, every song checked one by one on Apple Music; big artists can take tens of minutes the first time) and *Quick* (fixed caps per step, see [Architecture](docs/ARCHITECTURE.md#the-search-srclibresearchts)). First results appear within seconds in both.
- **Saved and resumable:** results are kept in your browser. Nothing is redone on its own. Opening an artist from *Your artists* on the home page shows your search at once (when you added bands, it asks whether to show them); otherwise a window offers the saved search (with its age; over a week old, the latest releases may be missing) and the level. **Search again** asks every source anew. An interrupted search resumes from the answers already cached.
- **Keeps going in the background:** a search left in another tab or a minimised window keeps its pace.
- **Shared searches:** a finished search is shared, so the next visitor who opens that artist can use it at once: the search window marks it, and they still choose the level and the bands (or search from scratch). The home page lists the artists searched recently, and a card there opens that search directly. Before a search is shared, the server checks the artist and a sample of its songs on MusicBrainz and Apple Music. It holds music data only, nothing about who searched.
- **30-second previews:** play a song from its sheet, next to the official Apple Music badge (previews courtesy of iTunes).
- **Artist photos** from Wikimedia Commons, each with its author and license (listed on the site's *Photo credits* page).
- **What's trending:** the home page suggests the artists of Apple Music's most-played chart.
- **Bilingual:** English by default, Spanish with the ES/EN switch.
- **3D interface:** a sound-wave landscape on the home page and an orbit of covers on each artist page (three.js + GSAP).

## How it works

Almost everything runs **in the visitor's browser**: each visitor uses their own share of the public APIs, so there is no server to pay for or to overload. A tiny proxy only exists for the sources that need a private token.

```
artist ──► identity (aliases, real name, bands)                MusicBrainz
       ──► records by the artist and records they appear on    MusicBrainz
       ──► loose recordings, credits, compositions             MusicBrainz
       ──► credits and featurings                              Genius (token)
       ──► confirmation: who sings, ISRC, duration             Deezer
       ──► exact track on Apple Music                          iTunes Search API
       ──► songs only Apple Music knows (clearly the artist's) iTunes Search API
       ──► merged into songs (strict, general rules)           src/lib/merge.ts
       ──► photo, by MusicBrainz ID                            Wikidata → Wikimedia Commons
       ──► finished search shared with the next visitors       Cloudflare KV (server/shared.ts)
```

| Source | Used for | Key needed |
|---|---|---|
| [MusicBrainz](https://musicbrainz.org/doc/MusicBrainz_API) | Identity, discography, credits (1 request/second; through the proxy's shared cache) | No |
| [Deezer API](https://developers.deezer.com/api) | Confirming songs and performers, ISRCs, lengths (data only: no covers, previews or photos) | No |
| [iTunes Search API](https://performance-partners.apple.com/search-api) | The exact Apple Music track, its official names, cover and 30-second preview | No |
| [Cover Art Archive](https://coverartarchive.org) | Album covers when Apple Music has none | No |
| [Wikidata](https://www.wikidata.org) + [Wikimedia Commons](https://commons.wikimedia.org) | Artist photos, with author and license | No |
| [Apple Music RSS](https://rss.marketingtools.apple.com) | Trending artists on the home page (through the proxy) | No |
| [Genius API](https://docs.genius.com) | Extra credits and featurings | Yes (free) |
| [Discogs API](https://www.discogs.com/developers) | Production and writing credits (**off by default**: slow) | Yes (free) |

Every request goes through a per-source queue that keeps to that source's rate limit. Answers are cached in the browser (IndexedDB), so an interrupted search resumes quickly: 7 days by default and 30 days for the iTunes Search API, except where a source's terms say otherwise. Deezer answers (and Wikidata's) are only kept in memory while the page is open, and Discogs data is never kept or shown more than 6 hours. Expired answers are deleted from the browser.

When you export a playlist, each song is checked again against Apple Music. The file carries:
- Apple Music's own spelling of the title, artist and album, so Soundiiz finds the track by name;
- the Apple Music track ID and link;
- the ISRC, only when Apple Music has the very record it comes from (a wrong ISRC makes Soundiiz drop the song).

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the details.

## Quick start

Requirements: [Bun](https://bun.sh) (the repository has a `bun.lock`) or [Node.js](https://nodejs.org) 22.12+ with npm. Vite alone runs on Node 20.19+, but the test runner (Vitest 5) needs 22.12+.

```bash
git clone https://github.com/DavidOvMu23/tracksnare.git
cd tracksnare
bun install          # or: npm install
cp .env.example .env # optional: add your free Genius / Discogs keys
bun run dev          # or: npm run dev → http://127.0.0.1:5173
```

It works without any key: MusicBrainz, Deezer and Apple Music need none. With a Genius token you get more credits and featurings. The development server also serves the `/api` proxy and keeps shared searches in memory (they are lost when it restarts).

### Environment variables

All of them are optional and **server-side only**. They are read by the proxy (`server/proxy.ts`) and never reach the browser bundle.

| Variable | What it enables | Where to get it |
|---|---|---|
| `GENIUS_TOKEN` | Credits and featurings from Genius | [genius.com/api-clients](https://genius.com/api-clients) → New API Client → Generate Access Token |
| `DISCOGS_TOKEN` | Discogs credits (also set `DISCOGS_ENABLED` in `src/lib/extra-sources.ts`) | [discogs.com/settings/developers](https://www.discogs.com/settings/developers) |

### Scripts

| Command | What it does |
|---|---|
| `bun run dev` | Development server with the `/api` proxy |
| `bun run test` | Unit tests (Vitest, in `test/`) |
| `bun run typecheck` | TypeScript check |
| `bun run build` | Type check + production build into `dist/` |
| `bun run preview` | Serves the built `dist/`. It has no `/api` proxy: MusicBrainz is asked directly, and Genius, the trending chart and shared searches are missing |
| `LIVE=1 bunx vitest run --testTimeout=900000` | Optional: a real search (MusicBrainz live, Deezer stubbed) run in Node, for checking engine changes (`scripts/live.spec.ts`). Takes minutes. `MBID=<artist mbid>` picks the artist |

## Project structure

```
src/
  lib/            the engine and everything without UI (main files)
    research.ts     the search: phases, queues, progress, Apple Music checks
    useResearch.ts  the artist page's search: saved, shared and band searches, "Search again"
    merge.ts        observations → songs (merging rules, dates, confidence)
    bands.ts        an artist's search joined with their bands' searches
    apple.ts        Apple Music matching, catalogue, track checks at export
    clean.ts        ISRC choice for the playlist file, original vs clean versions
    remasters.ts    the "Remastered" sound of the playlist
    exporters.ts    CSV/JSON/M3U files, the Soundiiz playlist file, playlist order
    filters.ts      tabs, filters, availability per platform
    http.ts         per-source request queues, retries, IndexedDB cache
    clock.ts        waits timed in a Web Worker (not slowed in a background tab)
    store.ts        saved results (IndexedDB) and recent artists (localStorage)
    shared.ts       shared searches: sanitising, which one replaces which
    sharedClient.ts uploading and downloading shared searches
    photo.ts        artist photos from Wikidata / Wikimedia Commons, with their credits
    sources.ts      MusicBrainz and Deezer wrappers, artist search
    extra-sources.ts Genius and Discogs parsers
    i18n.ts         Spanish and English UI texts, translation of engine messages
    version.ts      RESULT_VERSION, the saved result format
    types.ts        shared types
  components/     React components (search box, playlist wizard, song sheet…)
  pages/          Home, Artist, Legal, Licenses and Photo credits pages
  three/          three.js scenes (home wave, artist orbit)
server/
  proxy.ts        the token proxy, the MusicBrainz relay and the Apple Music chart
  shared.ts       shared searches in Cloudflare KV (upload limits, recent list)
  verify.ts       checks an uploaded search's songs on MusicBrainz and Apple Music
functions/api/    Cloudflare Pages Function that serves server/ in production (own site only)
public/           static files: _headers (security headers), brand/ (Apple Music badges and icon)
scripts/          the optional live search (live.spec.ts)
test/             unit tests (Vitest)
docs/             architecture and deployment guides
```

`vite.config.ts` serves the same `server/` code during development.

## Deploying

Tracksnare is a static site plus one small serverless function. It deploys for free on **Cloudflare Pages**, on a subdomain of a domain you already own (for example `tracksnare.yourdomain.com`). Step-by-step instructions are in [docs/DEPLOY.md](docs/DEPLOY.md).

## Limitations (honestly)

- **No discography is guaranteed to be 100 % complete.** A song only appears if some source credits the artist on it. Uncredited vocals that no database records cannot be found.
- **Apple Music only, for now.** YouTube Music, Amazon Music and Tidal have no free API that could confirm a song. The code for them is still there (`ACTIVE_PLATFORMS` in `src/lib/types.ts`) for when that changes.
- **Spotify support is planned** (there is no Spotify code yet). Spotify's platform limits us a lot: creating an app needs a Premium account, and an app in development mode only works for 5 users. We are looking for a way around this. Ideas are welcome in the issues.
- **Big artists take time on a Deep search.** MusicBrainz allows one request per second and the iTunes Search API about 20 per minute.
- **A Quick search can miss songs** of artists with very large discographies: it stops each step at a fixed cap.
- **Shared searches are checked by sample.** Before a search is shared, a random sample of its songs is checked on MusicBrainz and Apple Music; a search that is mostly right but partly wrong can still get through. It is marked as another visitor's search, and **Search again** replaces it.
- **Playlists depend on Soundiiz's free plan:** 200 songs per playlist at the time of writing, and free transfers are sometimes paused for a while when its servers are busy. Its limits can change.

## Contributing

Contributions are welcome: bug reports, missing songs (with the artist and song), new sources, translations, design. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first. It explains the project's rules (zero cost, no scraping, no invented credits, general rules only) and how to get started.

## License

[MIT](LICENSE). Song data comes from the services listed above and stays subject to their own terms.

## Legal and attribution

**Privacy, in short:** no accounts, cookies or analytics. Searches, preferences and the API cache stay in your browser. A finished search is shared without anything about you. To limit abuse, your IP address is used to count your uploads for a day, pseudonymised with a random key that changes every day and deleted after 2 days, and to limit requests to Genius and Discogs per minute, in memory only. You can exercise your rights of access, rectification, erasure, restriction and objection by email. Details in [PRIVACY.md](PRIVACY.md).

The site has a legal notice and privacy policy (`#/legal`), the licenses of the bundled libraries (`#/licencias`, generated at build time) and the credits of every artist photo shown (`#/fotos`). In short, what Tracksnare does to respect each source's terms:

- **Apple Music:** the official, unmodified badge in the page's language next to covers and previews; previews streamed, never stored; Apple's trademark line.
- **Deezer:** data only (no covers, previews or artist photos); answers not stored.
- **Wikimedia Commons:** author, license (linked) and source for every photo, noted as cropped.
- **Discogs:** the notice it asks for, "Data provided by Discogs" next to its data, nothing older than 6 hours.
- **Genius:** official API only, credits only (no lyrics), no logo.
- **Proxy:** answers only Tracksnare's own pages, and limits how many Genius and Discogs requests each address can send per minute, so the private tokens are not an open relay.

## Credits

- Data: [MusicBrainz](https://musicbrainz.org) (CC0 core data), [Deezer](https://www.deezer.com), [Apple Music / iTunes Search API](https://www.apple.com/apple-music/), [Genius](https://genius.com), [Discogs](https://www.discogs.com).
- Apple Music badge and icon: Apple's official artwork, unmodified.
- Built with React, Vite, TypeScript, three.js and [GSAP](https://gsap.com) ([standard no-charge license](https://gsap.com/standard-license)). Font: Inter Tight (SIL OFL 1.1). Licences of every bundled library are listed on the site (`#/licencias`), generated at build time.
- 30-second previews courtesy of iTunes. Artist photos from Wikimedia Commons, credited on each photo.

Apple and Apple Music are trademarks of Apple Inc., registered in the U.S. and other countries. Tracksnare is not affiliated with Apple, Deezer, Genius, MusicBrainz, Discogs, Spotify or Soundiiz. See the [legal notice and privacy policy](https://tracksnare.dev-id.dev/#/legal).

This application uses Discogs’ API but is not affiliated with, sponsored or endorsed by Discogs. ‘Discogs’ is a trademark of Zink Media, LLC. Discogs data is cached for at most 6 hours.
