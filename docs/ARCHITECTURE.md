# Architecture

How Tracksnare finds an artist's songs, decides which ones are real and playable, and builds the playlist file. Every rule here is general: none is tuned for one artist. The real cases mentioned are the ones that revealed each rule.

## Overview

```
Browser (visitor)                                         Cloudflare Pages
┌──────────────────────────────────────────────┐          ┌──────────────────────┐
│ React UI (pages/, components/, three/)       │          │ static files (dist/) │
│        │                                     │          │                      │
│ useResearch ─► research.ts ─► merge.ts       │  /api/*  │ functions/api        │
│                    │                         │ ───────► │   server/proxy.ts    │
│ http.ts: one queue per source + IndexedDB    │          │   (tokens, chart,    │
│ cache (see "Caches")                         │          │   MusicBrainz relay) │
│                                              │          │   server/shared.ts   │
└────┬──────────────┬──────────────┬───────────┘          └──────────────────────┘
     ▼              ▼              ▼              ▼
 MusicBrainz      Deezer      iTunes Search    Wikidata /
 (1 req/s)       (JSONP)      (~20 req/min)    Wikimedia Commons
```

The search runs in the visitor's browser, so every visitor uses their own quota of the public APIs. The sources that need a private token go through the proxy, which allows a fixed list of read-only paths, caches answers at the edge, and only answers Tracksnare's own pages (`functions/api/[[path]].ts`), so the tokens are not an open relay. The proxy also serves Apple Music's most-played chart (Apple's feed has no CORS headers) for the home page. What reaches Genius and Discogs through it is limited per address (`UPSTREAM_PER_MINUTE` in `server/proxy.ts`: 150 Genius and 80 Discogs requests a minute, counted in memory by each Cloudflare instance; past that, 429), so a script that fakes the headers cannot use the tokens at full speed. `vite.config.ts` serves the same code during development, with shared searches kept in memory.

### MusicBrainz through the proxy

MusicBrainz allows one request per second, so a big artist's first search spends most of its time waiting for it. Its answers therefore go through the proxy too (`/api/musicbrainz/...`, a fixed list of read-only paths), where Cloudflare keeps them for a day and shares them between visitors:

- An answer from that cache costs MusicBrainz nothing, so the browser does not wait its one second before the next request (`x-tracksnare-cache: hit`).
- The browser's own cache (IndexedDB) keeps the source's URL as its key, so saved answers stay valid whichever way they came.
- **Fallback:** the browser asks MusicBrainz directly for the rest of the visit when the proxy is missing (a host without it, such as `vite preview`), fails, or is turned away twice in a row by MusicBrainz (its shared address over the limit). One "busy" answer is just retried, after the pause MusicBrainz asks for.
- "Search again" adds `fresh=1`: the proxy skips its cache and refreshes it.
- Suggestions while typing go directly (one hop less).
- Cost: Cloudflare's free plan allows 100,000 function requests a day. Past that the proxy fails and every visitor falls back to MusicBrainz directly, so it never costs money.

### Shared searches (`lib/shared.ts`, `server/shared.ts`)

A finished search is uploaded (`POST /api/shared/result/<mbid>`) and kept in Cloudflare KV (binding `SHARED`). Opening an artist starts with a window, except from a card on the home page: one of *Your artists* opens the search saved in the browser (`?guardada`) when it has no bands (with bands the window still asks: with them or the artist alone), and one of *Recently searched* opens that shared search (`?compartida`); either way the link becomes the artist's own, so reloading asks again. With no search saved in the browser it is "Which search?" (level and bands); with one, "Which search do you want to see?": the saved search as it was made (with its bands) or the artist alone (`showAlone`, not saved, so the original is offered again next time), both at once, and "Make another search" unfolds the level window. The saved search (shown behind; closing the window keeps it) and another visitor's are offered in the level window:

- each level one of them covers says so (a deep search covers both; the newest wins, saying whether it is the visitor's own), with its age (over a week old: their latest releases may be missing), and picking that level opens it at once; only the bands added are searched, each reused if anyone searched it this week;
- a switch searches from scratch instead;
- the page then says it is another visitor's search, and "Search again" makes a new one;
- nothing is redone on its own any more: an old search says so in the window, and the visitor picks.

Searches saved in a browser before sharing existed (or whose upload failed) are uploaded in the background a few seconds after the page loads (`shareSaved`), one by one, and remembered in localStorage so each goes up once; ones over 90 days old are not sent. An upload keeps the date the search was made (never later than now), so its age shows when it is offered, and it never replaces a newer one.

The home page lists the last searches by date (`GET /api/shared/recent`, at most 24). When a band is added to a search, a search of that band shared by anyone this week, at that level or deeper, is used instead of searching it (`bandSearch` in `useResearch.ts`).

Anyone can upload, so nothing uploaded is trusted:

- `sanitizeResult` rebuilds the result field by field: known fields only, bounded text and lists, known roles and sources, and links only over https to known services. It runs on the server before saving and again in the browser after downloading.
- The artist must exist on MusicBrainz, whose name and details replace the uploader's; the time it finished can be earlier than the upload but never later than now.
- Its songs are checked on the sources (`server/verify.ts`): a random sample of up to 30 songs with an Apple Music track. On MusicBrainz (songs with a MusicBrainz recording, one search): the recording exists, has that title and, for a song of theirs (lead, featured, as a member, of their band), credits the artist or one of the artists related to them (other names, bands). On Apple Music (one lookup per storefront): the track exists, has that title and, for a song of theirs, names the artist (its name, aliases or related artists). At least 80% of the checks must pass (real searches fail a few: a track Apple took down, a featuring Apple does not write); otherwise the upload is refused. From Cloudflare, MusicBrainz often answers "busy" (its addresses are shared with many sites), so each MusicBrainz request is asked up to 4 times with longer pauses (`mbGet`); still not answering refuses the upload for now (503), and the browser tries again twice in the same visit (after 1 and 3 minutes), then on the next visit. Apple Music not answering skips its part.
- Each address may upload 30 a day, refused uploads included. The count is kept under an HMAC of the address with a random key of the day (`ratekey:<date>` in KV, made by the day's first upload); the key and the counts expire after 2 days, so a count cannot be matched to an address by hashing every address, and once the key is gone not at all.
- A shared search is only replaced by a better one (`replaces`): a newer engine, a deep search over a quick one, and otherwise a newer one at most every 6 hours. A quick search never replaces a deep one under a week old.
- Deezer's and Discogs' data are not shared (their terms): the Deezer link and copies and every Discogs credit are left out.
- A shared search expires 90 days after the search it holds was made (KV `expirationTtl`), and the recent list drops what is older, so the free 1 GB never fills up.

What the sample cannot catch is a search that is mostly right: up to a fifth of songs that are not the artist's could still go through. It shows as "another visitor's search", and "Search again" replaces it.

## The search (`src/lib/research.ts`)

The engine collects **observations** ("MusicBrainz says recording X credits this artist as producer"). `merge.ts` turns them into songs. Phases:

1. **Identity.** The artist, their aliases and legal name, other spellings ("Travi$ Scott"), and their bands. Every name is used later to search Apple Music and Genius, because a record can be published under any of them.
2. **Records.** MusicBrainz releases *by* the artist and releases by others *where they appear* (`release?track_artist`). Both are needed: with only the second, "Rodeo" was missing and its songs took the album of a bootleg mixtape.
3. **Loose recordings, relationship credits and compositions** (producer, writer, engineer…).
4. **Genius** (and Discogs, off by default) in parallel. Genius adds featurings, uncredited vocals and exact Spotify/YouTube links.
5. **Deezer confirmation.** By ISRC or, without one, by title + artist + duration. Deezer says who performs, the ISRC, the length and the release date. Its covers, previews and artist pictures are not used, and its answers are only kept in memory (see "Sources' terms").
6. **Apple Music.** It runs in parallel from the start, on its own rate limit:
   - the artist's whole Apple catalogue by exact name;
   - the albums of songs found so far, by barcode (UPC from MusicBrainz or Deezer);
   - in a deep search, one search per song.

   At the end there is a sweep of what is left, the catalogues of other artists for songs on their records, and two last steps:
   - links from MusicBrainz/Genius that no longer open are removed;
   - songs with only such a link are turned into the exact track, or stop counting.
7. **Apple-only songs.** Tracks in the artist's Apple catalogue that no other source knows are added with Apple Music as their source (a release too new for MusicBrainz, a featuring credited only in the title). Only tracks clearly of this artist count: on a record with an already confirmed song, or by an Apple artist ID that at least two confirmed songs share. This keeps homonyms out.

**Search levels** (`Depth`): *Deep* has no caps and checks songs one by one on Apple Music. *Quick* uses the caps in `QUICK` (`research.ts`), and skips the one-by-one Apple Music searches:

| Cap | Quick |
|---|---|
| Identities searched (the artist, aliases, bands) | 20 |
| Release pages per identity | 80 |
| Band release pages | 4 |
| Compositions for other artists looked up | 40 |
| Loose recording pages | 30 |
| Release credits looked up | 25 |
| Deezer searches / checks | 400 / 900 |
| Genius pages / songs | 8 / 300 |
| Discogs pages / releases | 5 / 60 |

**Resilience:**
- Each source has its own queue and pace (`src/lib/http.ts`). Genius runs at 2 requests/s: at ~8/s it blocked the token for 50 minutes.
- If a source asks to wait more than 90 s, the search goes on without it and says so. The result records which token sources it had (`configured`), but nothing redoes it on its own any more (every visit starts with the level window): **Search again** fills the gap. The note shown for Genius and Discogs says so.
- Suggestions in the search box are marked `urgent` and skip the queue and the IndexedDB cache, so they appear at once even during a long search.
- The queues' waits (and the Deezer and Apple Music workers' pauses) are timed in a Web Worker (`clock.ts`): in a hidden tab the browser slows a page's own timers to one a second, and after 5 minutes to one a minute, which all but stopped a search left in another tab. A worker's timers are not slowed that way.

**Saved results** live in IndexedDB (`uad-results`). They are never redone on their own: each visit offers them in the level window with their age, and "Search again" ignores the caches to see new releases. A band's saved search is reused when the band is added to another search for 7 days (`STALE_MS` in `useResearch.ts`). Bump `RESULT_VERSION` (`lib/version.ts`) when the result format changes. When a saved result is opened it is cleaned without a new search (`useResearch.ts`): Deezer media from old versions is dropped (`withoutDeezerMedia`), and after 6 hours so is Discogs data, with the credits and songs that only Discogs supported (`withoutStaleDiscogs`).

### Caches (`src/lib/http.ts`)

| What | Where | How long |
|---|---|---|
| MusicBrainz and Genius answers (and the rest by default) | IndexedDB (`uad-http`), keyed by the source's URL | 7 days |
| iTunes Search API answers | IndexedDB | 30 days |
| Discogs answers | IndexedDB, and Cloudflare's cache in the proxy | 6 hours |
| Deezer and Wikidata/Commons answers | memory only, while the page is open | — |
| MusicBrainz answers through the proxy | Cloudflare's cache | 1 day |
| Genius answers through the proxy | Cloudflare's cache | 7 days |

Expired answers are deleted (`sweepHttpCache`, a few seconds after the page loads): Discogs' on every load, everything older than 31 days once a day. Suggestions while typing (`urgent`) skip the IndexedDB cache.

## Merging (`src/lib/merge.ts`)

Observations become one song when:

- they share an **ISRC**; or
- they lead to the **same Deezer track**; or
- they have the **same title and version**, **an artist in common**, and **a length within ±6 s**:
  - the researched artist counts under any of their names ("Ye" / "Kanye West");
  - the Deezer copy's length wins;
  - copies found only on compilations or DJ mixes join without comparing lengths;
  - copies without a length (Genius, Discogs, a few MusicBrainz recordings) join last: first the song on their own album, and never a song whose lengths disagree with the ones already joined, unless both are on the same record (two versions of one song, such as a bonus disc's: Don Toliver's "BANDIT", 2:28 and 3:48 on "HARDSTONE PSYCHO"). Otherwise one lengthless copy joined two different songs with the same title (Yeat's "Last Day" of 2021, 4:04, and of 2026, 2:32).

**Generic titles** ("Intro", "Outro", "Interlude", "Skit"…) only join by title when they share a record. Otherwise Drake's 2022 "Intro" merged with 2007 and 2010 mixtape intros and took their date.

Other rules:

- **Lead or featured:** the official title ("feat.") decides; otherwise the best-supported credit.
- **Confidence** per source: Deezer and Apple 3, MusicBrainz/Discogs/Genius 2.
- **Bands:** being a member is not proof. A band's song only counts as theirs when a source puts the artist on it. The rest are left out, unless the visitor **added that band to the search**: the "Which search?" window lists the artist's bands (`artistBands`, the same MusicBrainz request the search makes first, so it is cached), and the ticked ones (`ResearchResult.bands`) keep all their songs as **band songs** (role `band`, low confidence), under *Their bands* and in *All*, but not in the headline count. The choice is kept for "Search again" and preselected in the window next time.
- **An artist with bands is made of separate searches** (`bands.ts`, `useResearch.ts`): the artist's own search (without bands) plus each band's own search, joined by `combine()` (the songs the band sings become band songs; a song already in the artist's search stays theirs, once). Each piece is saved in the browser and shared under its own artist: `shareResult` and `loadShared` always handle the artist alone (`artistOnly`). So adding Extremoduro to a search of Robe someone already made only searches Extremoduro (or loads it, if anyone searched it this week at that level or deeper), and a search of Robe with Extremoduro gives a search of Robe alone to whoever opens Robe. The **Bands** button on the artist page (`setBandsTo`) adds or removes bands on a finished search without searching the artist again; "Search again" searches every piece anew.
- **Videos** (`video: true` on MusicBrainz) and **iTunes-only tracks** (`isStreamable: false`) are dropped.
- **Date:** the earliest of the official records and the Deezer copy. Then, in this order of fallback:
  - Apple Music's date, of the track's album rather than of the track: on a record of leaks each track carries the day it leaked ("Luh Leakyz Vol. 1", out in October 2026, has songs dated 2020 to 2026);
  - Genius's date, last, because it is often the first leak's ("Joni": August 2021 on Genius, released December 2024).

## "On Apple Music"

A song is only shown when it has its **exact Apple Music track** (`Song.apple`: link plus Apple's own title, artist and album). A Genius link or a MusicBrainz album page is not enough on its own. Instrumental versions do not count as songs where the artist sings or features; they still count for production or writing.

## The playlist file (`exporters.ts`, `clean.ts`, `apple.ts`)

Playlists are created by importing a CSV into **Soundiiz**, using Soundiiz's own export format:

```
title,artist,album,isrc,platform,trackId,duration,addedDate,addedBy,url
```

The wizard asks for the songs, the **sound** and the order. With the *Remastered* sound (`remasters.ts`), each song is swapped for its remaster or later re-recording found in the search, or else for a remastered record of the artist on Apple Music looked up when the file is prepared (`appleRemasters`); songs with neither keep their original. A remaster takes its original's place in the order, so both sounds give the same songs in the same order.

At export, each selected song goes through these steps:

1. **Apple's names** (`appleTags`): title, artist and album exactly as Apple Music writes them. Soundiiz matches by name, and MusicBrainz spellings failed.
2. **Apple's track as it is now** (`appleNow`, 150 tracks per request):
   - its length;
   - its release date (fills songs without one);
   - its place on its record (same-date songs keep the record's track order);
   - whether it still exists. Apple's flags are not always right, so a track it no longer finds stays in the file without the old track ID, and Soundiiz looks it up by name.
3. **The ISRC** (`originalIsrcs`). Soundiiz picks the exact recording by ISRC, and an ISRC Apple does not have makes it drop the song. Apple never says its ISRCs, so a code is only sent when:
   - Deezer says it is this song (same title and version, not the edited copy) with the Apple track's length (±6 s);
   - **and** Apple has the record it comes from (that record's barcode, looked up on Apple).

   If no candidate passes, the line goes without an ISRC.
4. **Originals first** (`appleOriginals`). When we only know Apple's clean copy, the original is looked for through its record's barcode. Without a known ISRC, the explicit copy with the same title and version is searched on Deezer, whatever its length, and accepted only on a record with the same name. In "Eaters" the clean mix is 4:21 and the original 3:43. When Deezer cannot lead to it, the artist's album list on Apple Music is checked: the album with the same name that is not the clean copy (Apple's search often hides it), and the track with the same title on it. Apple's clean copy is only used when it is the only one.
5. **One track order per record** (`appleNow`). Apple often has several albums with the same name and a different order ("JACKBOYS 2" with 17, 18 and 7 tracks: "OUTSIDE" is track 15 on one and 7 on another). When a record's songs come from different editions, or some only link to the album page, they all take their place from its most complete edition, by title (one request per such record).
6. **Apple track ID and link** in `platform`/`trackId`/`url`.
7. **Order and parts.** Sorted by the chosen field. Ties go by record and track number; ordered by date, each record goes at its first release (a Genius album date only counts when no other source dates the record: it is often the first leak's). The file is split into parts of 200 songs.

The full-data CSV export (not the Soundiiz file) writes a text that starts with `=`, `+`, `-`, `@`, a tab or a carriage return with a leading `'`, so a spreadsheet does not run it as a formula.


## Covers, previews and photos

- **Covers:** Apple Music's artwork of the exact track, then the Cover Art Archive (the song's own album), then coloured initials. Never a compilation's cover. The list uses 300 px covers; the song sheet asks for the large version (1000 px from Apple, 1200 px from the Cover Art Archive).
- **Previews:** 30 seconds, courtesy of iTunes, played only from the song sheet, next to the Apple Music badge (Apple's terms). The audio link is fetched when play is pressed, because stored links expire.
- **Artist photos** (`photo.ts`): the artist's Wikidata item, found by an exact identifier (the MusicBrainz ID, or for the home strip Apple's artist ID), never by name, so never a homonym. Its image (P18) comes from Wikimedia Commons with its author and license. For the home strip, when Wikidata does not know Apple's ID, the musician with that exact name is used; with namesakes, only one with Wikipedia articles in at least 3 times as many languages as any other (the strip lists the most-played artists), otherwise no photo. Thumbnails are asked for at Wikimedia's standard widths (500 px; 960 px on the artist page): other widths are made on request, slowly, and refused with 429 when many are asked at once. Which photo each artist has is remembered in the browser for 14 days, so photos show at once on the next visit. Photos are cropped like CSS `object-fit: cover` (in the 3D orbit too), keeping the upper part where the face usually is.

## Sources' terms

Each source's terms shape the code. In short:

| Source | What the code does |
|---|---|
| Apple Music / iTunes | Official badge, unmodified, in the page's language, next to covers and previews; previews streamed, never stored. |
| Deezer | Data only (no covers, previews or pictures); answers kept in memory only (`http.ts`), and Deezer answers saved by old versions are deleted once. Non-commercial use. |
| Discogs | Notice in the footer, legal page and README; "Data provided by Discogs" linked next to its data; 6-hour cache in the proxy and the browser; saved data older than 6 hours is not shown. Off by default (`DISCOGS_ENABLED`). |
| Genius | Official API only, credits only, no logo; "Data provided by Genius" linked next to its data. Non-commercial use. |
| Wikimedia Commons | Author, license (linked), source and "cropped" next to the photo on the artist page; every photo shown is listed on `#/fotos`. |
| MusicBrainz | At most one request per second; the site's origin is sent with each request and the legal page has a contact address. |

## Internationalisation (`src/lib/i18n.ts`)

UI texts live in `es` and `en` dictionaries with the same keys. The engine writes its messages in Spanish, and `tx()` translates them at display time through `EXACT` and `PATTERNS`. That way saved results work in both languages. English is the default; the visitor's choice is remembered.

## Front end

- React 19 + Vite + TypeScript.
- 3D scenes with three.js, loaded separately (`components/Stage.tsx`, `three/`): a wave of light points on the home page, and the artist's photo with their covers orbiting on the artist page.
- Motion with GSAP (`lib/motion.ts`), respecting `prefers-reduced-motion`. Each element's entrance plays once, with CSS transitions on `transform` paused while it runs.
- Pages load on demand (`React.lazy`): the home page loads neither the search engine nor the other pages; the artist page fetches the song sheet and the playlist wizard a moment after it shows. `RESULT_VERSION` lives in `lib/version.ts` so the home page does not pull in `research.ts`.
- Pages (hash routes in `App.tsx`): home, artist (`#/artista/<mbid>`), legal notice (`#/legal`), licenses (`#/licencias`, read from `third-party-licenses.json`, made by the build) and photo credits (`#/fotos`).
