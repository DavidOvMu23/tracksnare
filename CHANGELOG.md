# Changelog

Notable changes to Tracksnare. Dates are when the change landed on `main`.

## Unreleased

- Documentation for contributors: README, CONTRIBUTING, architecture, deployment, roadmap, privacy, issue and pull request templates.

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

## 2026-12-07

- First version:
  - the search engine (MusicBrainz, Deezer, Genius, Apple Music);
  - strict merging rules;
  - the "Órbita" 3D design;
  - Soundiiz playlist export;
  - two search levels;
  - English and Spanish.
