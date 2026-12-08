# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Music fans who want *everything* an artist has touched: their own songs, featurings, productions, songwriting, aliases and groups, not just the top tracks a streaming app shows. Today the owner uses it alone (personal phase); the next step is publishing it for anyone, so first-time visitors must understand it and want it within seconds. Desktop and phone both matter. The page opens in English by default (owner's decision, December 2026); Spanish via the ES/EN switch, which is remembered.

## Product Purpose

Type an artist, get their complete discography across roles, confirmed on Apple Music, and turn any slice of it into a playlist (CSV for Soundiiz, which creates it on the user's platform). Success: the visitor finds songs they never knew the artist was on, and leaves with a playlist.

## Positioning

It searches the credits, not the charts: MusicBrainz, Deezer, Genius and Apple Music combined, merged by strict rules, every song verified on streaming before it is shown. A deep search can take many minutes for big artists; results are saved and reopen instantly.

## Operating Context

- Flow: home (search box, recent artists) → artist page (hero with photo, live progress during the search, tabs by role, the song list, a song sheet with credits and preview, playlist wizard, downloads) → Soundiiz.
- Two search levels chosen before each new search: "A fondo" (deep, default) and "Rápida".
- Searches run in the visitor's browser; long searches show elapsed time and a per-step estimate.
- Current phase: Apple Music only (`ACTIVE_PLATFORMS = ['apple']`); other platforms return later.

## Capabilities and Constraints

- Zero cost for owner and users; no paid APIs (Apple MusicKit, Spotify API) and no scraping against terms of use.
- Imagery available: artist photo (Deezer), album covers (Deezer / Cover Art Archive), 30 s previews. Apple Music's animated artist videos are not available without the paid Apple Music API.
- Never claim the discography is 100 % complete; never invent collaborations; only verified links.
- Bilingual UI (`src/lib/i18n.ts`); engine messages are translated at display time.
- Functionality must stay exactly as it is through any redesign.

## Brand Commitments

- Name: Tracksnare. Owner's brief for the look: modern, eye-catching, "you enter and say: what a crazy thing" — the current look reads as AI-made and is to be discarded entirely. The artist is the protagonist of the artist page (photo and covers lead). No forbidden themes or modes.

## Evidence on Hand

Real data only: artist photos, covers, song counts and credits come from the search. No testimonials, user counts or press exist; do not invent them.

## Product Principles

1. The artist leads: their photo and covers carry each page, the interface frames them.
2. Honest about completeness and verification: say what was checked, never overclaim.
3. Long searches must feel alive: progress, findings appearing, time spent, never a frozen screen.
4. Zero friction from search to playlist.

## Accessibility & Inclusion

Keyboard reachable, visible focus, reduced-motion respected, readable contrast over photos.
