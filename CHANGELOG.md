# Changelog

Notable changes to Tracksnare. Dates are when the change landed on `main`.

## 2026-12-11

### Added
- **Sound of the playlist: original or remastered.** The playlist wizard asks for the sound: *Original* (each song in its original recording, as before) or *Remastered*: each song in its remaster or later re-recording when there is one (Extremoduro's "versión 2004", found in the search; otherwise a remastered record of the artist on Apple Music, looked up when the file is prepared), and the original when there is none. Same songs, same count and the very same order with either: a remaster goes where its original goes (its date and its place on its record). Step 3 says how many go remastered.

### Changed
- **"Your artists" opens your search at once:** a card there opens the search saved in the browser with no "Which search?" window, as a "Recently searched" card already did, when it is the artist alone. When bands were added, the window still asks whether to see the search with them or the artist alone. Opening the artist any other way (or reloading the page) still asks.
- **The search keeps its pace in a background tab:** in another tab, or with the window minimised, the browser slowed down the short waits that pace each source's requests, to one a second at once and to one a minute after 5 minutes, so a search left running there all but stopped. Those waits are now timed in a Web Worker, which the browser does not slow down that way (measured in a hidden tab: 100 requests in 12 seconds, against 12 before).

### Security
- **Uploaders' addresses really pseudonymised:** the daily count of uploads per address was kept under a plain hash of the address and the date, which anyone could undo by hashing every address (the code is public), though the privacy policy called it irreversible. It is now an HMAC with a random key of the day, deleted with the counts after 2 days. The legal page and the privacy policy say so.
- **Shared searches are checked before they are shared:** anyone can upload a search, and a made-up one (songs that are not the artist's, Apple Music links to other tracks) reached every visitor who opened that artist, its "Recently searched" card and their playlists. The server now checks a random sample of up to 30 songs on MusicBrainz (the recording exists, has that title and credits the artist, one of their other names or bands) and on Apple Music (the track exists, has that title and names them); at least 80% of the checks must pass. Refused uploads count against the address's 30 a day.
- **The proxy's tokens are not a free relay:** the check that a request comes from Tracksnare's own page relies on headers any script can send, so the Genius and Discogs tokens could be used from anywhere, fast enough to get them blocked for every visitor (Genius blocked the token for ~50 minutes at ~8 requests a second). Each address may now send at most 150 requests a minute to Genius and 80 to Discogs through it (answers from Cloudflare's cache do not count); past that it is told to come back in 30 seconds. A search stays well below.
- **No formulas in the CSV export:** a title starting with `=`, `+`, `-` or `@` (MusicBrainz and Genius are open to edits, and shared searches come from anyone) was written as it was, and a spreadsheet opening the song list ran it as a formula. Such cells now start with `'` in the full-data CSV; the playlist file for Soundiiz keeps titles as they are.

### Fixed
- **The legal page lists every right, the right to object on its own:** it named access, rectification and erasure only. It now also names restriction and objection (with the right to object explained apart, as the GDPR asks when the basis is legitimate interest) and how long each piece of data is kept. PRIVACY.md has the same section.
- **Records placed by their real release in a playlist ordered by date:** a record went at the earliest date any source gave it, and Genius often dates an album by its first leak, so Open Till L8's "L8 To The Party, Vol. 3" (February 2025) went in January 2023 and its songs fell into the wrong part of the file. Genius's date now only counts when no other source dates the record; Extremoduro's "Rock transgresivo" stays in 1989, and "Agila" goes in 1996, not 1993.
- **Finished searches reach "Recently searched" again:** since shared searches are checked on MusicBrainz before they are kept, most uploads were refused, because MusicBrainz answers "busy" to about half the requests from Cloudflare's servers (shared with many other sites), and the server asked it again only once. It now asks up to 4 times with longer pauses, and the browser tries an upload the server could not take again in the same visit, after 1 and 3 minutes, instead of only on the next visit. Searches saved since then are uploaded on the next visit.
- **The Genius and Discogs pause notice tells the truth:** it said the search would complete itself the next time the artist was opened, which no longer happens (every visit asks for the level). It now says to use "Search again" later.
- **Legal page and privacy policy up to date:** they now say that shared searches are checked on MusicBrainz and Apple Music before they are kept, that the proxy counts Genius and Discogs requests per address (in memory only), which preferences are kept in the browser, and that a shared search is deleted 90 days after it was made.
- **Docs match the code:** saved searches are not redone on their own, cache lengths per source, the Quick search's caps, the "Remastered" sound, Node 22.12+ for the tests, KV writes per upload, and the project structure.
- **Stricter check of a Deezer track found by ISRC:** its title only had to start like the song's, so a one-letter title ("A") fitted any title starting with that letter. One title may still add whole words to the other ("Song" and "Song Part II"), not letters to a word. The check is also renamed (`isrcTitleFits`), apart from `normalize.ts`'s exact `sameTitle`.
- **Songwriting credits by title only on their own songs:** a composition was credited to every song in the search with its title, so writing an "Intro" credited every "Intro" they feature on. Their own songs with that title still take it; when someone else's has it too, the composition's recordings on MusicBrainz say exactly which.
- **Expired answers are deleted:** the browser's cache of API answers only ignored the expired ones, so it grew for ever and kept Discogs' answers past the 6 hours its terms allow. Discogs' answers over 6 hours old are deleted on every visit, and any answer over a month old once a day.
- **"Recently searched" within Cloudflare's time:** after a change to how songs are counted, one request recounted every card from its whole search (up to 24 of them), which a big artist's search could take past the CPU time a request has, failing the list again on every visit. It recounts 2 cards per request now, the rest on the next ones; a card whose search expired is no longer looked for each time.
- **A band's own search is not overwritten:** adding a band to an artist's search saved the band's new search under the band, replacing the search the visitor had made of that band with its own bands ("your search, as you made it" lost them). That search now stays, with its band part updated.
- **A failed search stops:** when a search failed (MusicBrainz not answering, say), its Apple Music rounds kept going, rebuilding the song list and asking Apple every few seconds for as long as the page stayed on the error, and the Deezer queue kept draining. They stop now with the search.
- **Genius homonyms:** the Genius artist was the first one with the same name, so a namesake's songs could come in as the artist's (and, having no length, be matched on Apple Music by title and name alone). It is now the Genius page MusicBrainz links for the artist when there is one; otherwise the one with that name only when enough of its most popular songs are songs MusicBrainz found of them.
- **An artist's name inside another's no longer matches:** a song was matched on Apple Music and Deezer when the track's artist merely contained the name ("Robe" in "Roberto Carlos", "Eve" in "Steve Aoki"), so it could get another artist's track. The name must now be whole words of the credit ("Robe & Extremoduro", "J.I.D", "Travis Scott, Drake" still match).
- **Records with the same name stay apart:** an artist's records called alike (Weezer's self-titled albums of 1994, 2001 and 2008) were taken for one record: songs of the later ones showed under the first one's date, and a playlist ordered by date mixed them. Each record is now its own MusicBrainz release group; a release with no group (Apple Music's) only dates a record when the artist has a single record by that name.
- **Songs dated by a reissue take their record's first release:** MusicBrainz lists only the 1994 reissue for most songs of Extremoduro's "Rock transgresivo" (1989), so they showed under 1994 on the artist page. A studio original whose record (same name, same artist) came out earlier on another of the artist's songs now takes that date, on the page and in the playlist; re-recordings and instrumentals keep their own year.
- **Records ordered by their first release:** a playlist ordered by date places each record at its first release under that name, not at the date most of its songs carry: MusicBrainz dates most of Extremoduro's "Rock transgresivo" (1989) by its 1994 reissue, so it went after 1993's "¿Dónde están mis amigos?" and "Amor castúo" (1990) came first.
- **Playlist wizard warnings fold:** "N songs are not in the file" and "N songs could not be matched to their Apple Music name" are one line each; the songs show when it is opened (all of them, in a scrolling list), instead of up to 12 spread over the step. The songs in those lists no longer take the steps' numbered circles, which also numbered the steps wrong ("Open Soundiiz" came out as step 4).

## 2026-12-10

### Added
- **Shared searches:** a finished search is shared, so the next visitor who opens that artist can use it at once: the "Which search?" window, now shown every time an artist is opened (with the bands to add). For an artist already searched in the browser it asks **which search to see** instead: the search as it was made (with its bands) or the artist alone, both at once (the original stays saved), with "Make another search" below, which swaps the searches already made for the level and bands (with a link back to them). It marks the levels the saved or shared search covers, and a switch searches from scratch instead. A saved search over a week old is no longer redone on its own: the window says how old it is. The home page has a **Recently searched** list (a compact list, below the visitor's own artists), and the playlist wizard reuses shared searches too. Uploads are rebuilt and checked on the server (known fields, safe links, the artist checked on MusicBrainz, 30 a day per address) and carry no Deezer or Discogs data. Searches already saved in the browser (last 90 days) are shared too, in the background, keeping their date. Shared searches expire 90 days after they were made. Needs a Cloudflare KV binding `SHARED` (see docs/DEPLOY.md).
- **Add the artist's bands to the search:** the "Which search?" window lists the artist's bands (from MusicBrainz) to tick. A ticked band's songs all come in, even with no proof the artist is on them, under a new **Their bands** tab and in *All* (not in the headline count), and the playlist wizard picks them by default. Unticked bands' songs only count with that proof, as before. The choice is kept and preselected next time (result version 32). Each band is a search of its own, saved and shared under the band: adding a band to an artist already searched (by you or anyone) only searches the band, a band someone searched this week loads at once, and a search with bands is shared as the artist alone, so whoever wants just the artist gets it. A **Bands** button on the artist page adds or removes bands without searching the artist again. The bands added also show among *Your artists* on the home page.
- **Faster first searches:** MusicBrainz answers go through the proxy and Cloudflare's shared cache (one day), and answers from that cache skip MusicBrainz's one-second pace. The browser asks MusicBrainz directly whenever the proxy is missing or fails.

### Changed
- **"Recently searched" opens that search at once:** a card there opens the shared search with no "Which search?" window (it still shows for the visitor's own artists and new searches). Reloading the page asks again, like any visit.
- **The original, not only the re-recording:** MusicBrainz credits Robe's vocals on Extremoduro's 2004 re-recordings but not on the 1989–1993 originals, so searching Robe alone found only the "(versión 2004)" takes. A band song without proof for its recording is now theirs when another recording of the same song has it, so the original shows (with "+2 versions"). New searches do it, and the artist alone shown from a saved search with bands does it at once.
- The artist's photo on the record while searching was squeezed into the label; it is cropped to a square now.
- **Covers in the 3D orbit lean 25°** instead of standing straight, so the ones at the sides are not seen edge-on as thin slivers.
- **Censored titles on Apple Music:** Apple writes some titles with asterisks ("P**a" for Extremoduro's "Puta"), and those songs were never confirmed there. Each asterisk now stands for one letter when matching.
- **Missing band songs:** when the artist's search and a band's found the same recording, the band's copy was dropped. A song the artist only wrote for the band (Robe on Extremoduro's "Romperás": MusicBrainz does not credit his vocals) then stayed a songwriting credit only, outside *All*, and one the artist's search had not found on Apple Music ("Golfa") was hidden. The artist's copy now takes the band's: it becomes a band song too and keeps the band's Apple Music track (Robe with Extremoduro: 79 → 107 of its songs). Searches saved before are joined again from their saved pieces when opened, and the home page cards are recounted.
- **Their songs and their bands' songs apart:** the headline shows the artist's songs (their own and collaborations) and then "+ 86 from the bands" ("from the band" with one), which add up to *All*; only when bands were added to the search (alone, the band songs the artist sings on count as their songs). The band names under the title no longer open the band's page (that left the search): they show that band's songs in the list below.
- **Counting fixes after a full review:** two studio songs that share a title but not a length ("Intro" on two records) count as two songs; a live take is known by its title or album too ("(Directo Desde Madrid…)", "Bienvenidos al Temporal (Directo)") and is never shown instead of the studio one; the tabs always count songs, and with every recording shown the list says "141 songs · 205 recordings"; the hidden-songs notes count songs where the artist is heard, like the rest. After "Search again" the caches are used again once that search ends (they were skipped for the rest of the visit), and the level window no longer pops up again mid-search on a slow connection.
- **"All" is the songs where the artist is heard:** their own, their collaborations and their bands' songs. The headline count, *All*, the home page cards, the default playlist and the progress card while searching ("on Apple Music" / "found") all count those, each song once, so they match. Songs they only wrote, produced or mixed stay under *Songwriting*, *Production* and *Other credits*, and in the playlist when ticked.
- **No stale tabs:** a tab left open while a new version is published notices it (every 5 minutes and when the tab comes back) and reloads on the next page change, instead of running the old code.
- **Songs, not recordings:** the counts, the tabs and the list show each song once, in its original studio recording, with "+2 versions" next to it (a tap shows them). The same title by the same artist is one song: its live version, instrumental and re-recordings ("Amor castúo (versión 2004)") no longer count again (Robe with his bands: 228 → 163). A filter shows every recording. The playlist also takes each song once unless "Also include live, instrumental and re-recorded versions" is on, and opened from *All* it takes the same songs, so both counts match. The cards in *Your artists* and *Recently searched* count the same way (older counts are redone once, from the saved search).
- **Singing in their own band is not a collaboration:** a band song where MusicBrainz credits the artist's vocals goes under *Their bands*, not *Collabs* (Robe on Extremoduro: 89 → 11 collaborations). The headline count matches *All*.
- **Lighter home page:** the artist, legal, licenses and photo-credit pages, the song sheet and the playlist wizard load on demand, and the home page no longer loads the search engine (main script 539 → 427 kB, 183 → 147 kB compressed).

### Removed
- **Several artists in one playlist** ("Add another artist" in the playlist wizard): adding the artist's bands to the search replaces it.

### Fixed
- **Apple Music's censored titles are the same song:** "P**a" (Extremoduro, *Grandes éxitos y fracasos*) and "Segundo movimiento: M****a de filosofía" (Robe) were counted apart from "Puta" and "…Mierda de filosofía", and the playlist file then dropped one of each (169 on the page, 167 in the file). A censored title now joins the song it hides (each * one letter, and the same length within 8 s), and of two equal copies the one with its Apple Music track is the one shown and exported (count version 7, shared count version 4).
- **The page counts exactly what the playlist file holds:** recordings that are one Apple Music track count as one song (the file can only hold that track once), and the file no longer drops a song because Apple Music gives it the same name as another one (two songs called "Intro" both go): it groups songs as the page does. Checked on Robe with and without his bands, on Apple Music and on any platform: "All", the wizard and the file give the same number (count version 6, shared count version 3).
- **"Recently searched" cards count like the page:** cards counted the old way (174 for Robe, whose page shows about 131) are counted again on the server from the search kept, once (shared count version 2).
- **The playlist wizard says which songs it leaves out of the file, and why:** songs Apple Music no longer plays in the visitor's country (checked when the file is prepared, so the page can still count them) and songs that are the same Apple Music track as another one in the list. Before, the file just had fewer songs than "All" with no word why.
- **Apple Music's typos are matched:** a title one letter apart from the song's (Apple's "Jugete de Amor" for Extrechinato y Tú's "Juguete de Amor") is its Apple Music track when both last the same, to the second. It used to be left out of the playlist.
- **The headline with bands added is the artist's own number:** "N songs" counts every song where the artist is heard, the band songs they sing on included (the same number as searching the artist alone), and "+M from the bands" only the band songs they are not shown to be on. Before, the band songs they sing on went into the "+M".
- **One song spelt in two ways counts once:** Apple Music's typos ("Quemando Tus Recuerdo", "Sali" for "Salir"; one letter apart and the same length within 8 s), a leading article ("La Pedra (Fragmento)" is "Pedrá") and a subtitle only one recording keeps in brackets ("Correcaminos (Estate al loro) [En Directo]") are grouped with the song, so they no longer show up twice in the list, the counts or the playlist (count version 5).
- **"Search from scratch" really starts from scratch:** it only skipped the saved or shared search of the artist; the answers saved in the browser, the proxy's shared cache and the bands' saved searches were still used. Now it works like "Search again": every source is asked anew, the bands too, and Genius and Discogs also skip the proxy's cache (so does "Search again").
- The playlist wizard dropped live and remixed versions next to the studio song of the same title (with "include live and remixes" on), and some came back with Apple Music's names on download: Robe with his bands showed 194 songs and downloaded 202, instead of 204 both times. The version now counts on both steps.
- Artist suggestions were slow while MusicBrainz sheds searches (busy answers): they now go through Cloudflare's shared cache, a refused one is retried after the second MusicBrainz asks (not 1.5, 3, 6… s) without pausing the search's own requests, and artists already searched (yours and other visitors') show at once while it answers.
- The artist page keeps the artist's name alone as its title; the bands added to the search show under it by name ("+ Extremoduro"), two at most and the rest behind "+ N more".
- The covers orbiting the artist always fill the whole orbit: with few covers they repeat (far apart), and new ones found during the search take the copies' places. Before, an artist with few albums got rows with one or two covers.
- Cards of artists with no free photo show their initials on a record, centred, instead of large letters in a corner.
- Vite warned that `vite.config.ts` imported the proxy without a file extension.

## 2026-12-09

### Added
- **Artist photos** from Wikimedia Commons, found through Wikidata by the artist's MusicBrainz or Apple Music ID (never by a loose name match), on the artist page, the trending strip and the recent searches. Each photo shows its author and license; all photos shown are listed on a new **photo credits** page (`#/fotos`).
- **Trending artists** on the home page, from Apple Music's most-played chart (served by the proxy, cached 6 hours).
- **30-second previews** in the song sheet, next to the Apple Music badge. The sheet shows the large cover.
- **Licenses page** (`#/licencias`) with the open-source libraries in the build and their licenses.
- Apple Music badge in Spanish for Spanish visitors.
- "Data provided by Discogs / Genius" links next to their data, and Discogs' notice in the footer, legal page and README.

### Changed
- Deezer only gives data now (performers, ISRC, length, date): its covers, previews and pictures are no longer used, its answers are only kept in memory, and the ones saved by old versions are deleted once.
- Discogs data is cached at most 6 hours, and older saved Discogs data is no longer shown.
- Photos are cropped keeping the upper part (faces were cut), in the 3D orbit too.
- The stats on the artist page stay in one row on wide screens.
- Songs Apple Music no longer finds stay in the playlist file without the old track ID, so Soundiiz looks them up by name.
- The legal notice and PRIVACY.md list Wikidata/Wikimedia Commons, the Cover Art Archive and what the browser stores.

### Fixed
- **Albums out of order in the playlist:** Apple often has several albums with the same name and a different order ("JACKBOYS 2" with 17, 18 and 7 tracks), and songs linked to different ones went in mixed up; songs linked only to the album page went last. A record's songs now follow its most complete edition.
- **Clean versions where the original exists:** when only Apple's clean copy was known and Deezer could not lead to the original, the clean one went in. The original is now also looked for in the artist's own album list on Apple Music, where it shows even when Apple's search hides it ("Birds In The Trap Sing McKnight").
- **Two songs with the same title** were joined through a copy with no length (Genius, Discogs), so one went missing (Yeat's two "Last Day"). Copies without a length now join last, the song on their own album first, and never two songs whose lengths disagree, unless they are on the same record (versions of one song on a bonus disc stay one song).
- **Songs only Apple Music knows** take their album's date, not the track's: on a record of leaks Apple dates each song when it leaked, and the album was split over several years.
- Artist photos loaded slowly or not at all: thumbnails now use Wikimedia's standard widths, the home strip loads its photos at once, and its lookups run in parallel. Namesakes ("Andy Williams") get a photo when one is far better known.
- Entrance animations played twice on some cards.
- The platform picker leftovers are gone; Tracksnare is Apple Music only for now.

## 2026-12-08

### Added
- **Several artists in one playlist** ("Add another artist" in the playlist wizard). A track found in both searches goes in once.
- **Songs only Apple Music knows** are added from the artist's own Apple catalogue (new releases, featurings credited only in the title).
- The playlist file carries the **Apple Music track ID and link** in Soundiiz's own columns.
- The wizard points out the most faithful choice (their songs + collaborations).

### Fixed
- **ISRCs are checked before going into the playlist file:** same song, same length as the Apple track, and on a record Apple Music has. A wrong ISRC made Soundiiz drop the song ("Amen", "Headlines").
- **Originals first:** the explicit version is found even when the clean one is a different mix with another length ("Eaters").
- Songs Apple Music **took down** are left out of the file and listed.
- **Dates:**
  - Genius leak dates no longer date a song.
  - Songs without a record date take Apple Music's (they went to the end of the playlist).
  - Generic titles ("Intro", "Outro"…) no longer merge across records.
  - Same-date songs keep their record's track order.
- Instrumental versions no longer count as songs where the artist sings.
- Artist suggestions appear at once even while a long search is running.

### Docs
- Documentation for contributors: README, CONTRIBUTING, architecture, deployment, roadmap, privacy, issue and pull request templates. Architecture explains covers, previews, photos and each source's terms.

## 2026-12-07

- First version:
  - the search engine (MusicBrainz, Deezer, Genius, Apple Music);
  - strict merging rules;
  - the "Órbita" 3D design;
  - Soundiiz playlist export;
  - two search levels;
  - English and Spanish.
