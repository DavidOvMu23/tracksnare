# Contributing to Tracksnare

Thanks for wanting to help! This guide explains how the project works and the few rules that keep it trustworthy.

> 🇪🇸 Puedes abrir issues y pull requests en español o en inglés. El código y sus comentarios van en inglés; los textos de la interfaz, en los dos idiomas.

## Ways to help

- **Report a missing or wrong song.** Tell us the artist, the song, and what is wrong: missing, shown but not on Apple Music, wrong date, wrong version, a song by someone else… If you can, add a link to the song on Apple Music, MusicBrainz or Genius. These reports are the most useful thing you can send.
- **Fix a bug or improve the engine.** See "Rules" below. Fixes must be general.
- **Improve translations** in `src/lib/i18n.ts`.
- **Add data to MusicBrainz.** Many gaps are missing credits there. Adding them on [musicbrainz.org](https://musicbrainz.org) improves Tracksnare and everyone else who uses it.

## Getting started

```bash
bun install            # or npm install (Node 22.12+)
cp .env.example .env   # optional keys, see README
bun run dev            # http://127.0.0.1:5173
```

Before opening a pull request:

```bash
bun run typecheck
bun run test
bun run build
```

## Rules

These rules are the core of the project and are not up for negotiation. A pull request that breaks one will not be merged.

1. **Zero cost.** Nothing that the maintainers or the users have to pay for: no paid APIs (Apple MusicKit, Spotify Premium apps…), no paid servers, no paid plans of transfer services.
2. **No scraping against terms of use.** Only official, public APIs, within their rate limits. Each source has its own queue in `src/lib/http.ts`. Keep its pace: Genius blocked our token for ~50 minutes when we went faster.
3. **Never expose keys in the frontend.** Tokens live in `.env` (locally) or Cloudflare secrets (production). They are only used by `server/proxy.ts`. Nothing secret may reach the browser bundle.
4. **Do not invent collaborations.** A song is only listed for an artist when a source credits them. Being a band member is not proof of being on a song. Never claim a discography is complete.
5. **Only songs that are on streaming, with verified links.** A link must lead to the exact track, or to the album page marked as such. Search links are not allowed: they can lead to a song that is not there.
6. **General rules only.** Never fix one artist or one song by hand (no lists of exceptions, no special cases by name). Find the rule that explains the error and fix it for everyone. Real examples in comments are welcome; they explain *why* a rule exists.
7. **Results over speed**, but first results must still appear within seconds.
8. **Respect each source's terms.** See "Sources' terms" in [ARCHITECTURE.md](docs/ARCHITECTURE.md). In short: credit every source next to its data; Discogs data lives at most 6 hours; no Deezer covers, previews or pictures, and no stored Deezer answers; every Wikimedia photo shows its author and license; covers and previews go with the official, unmodified Apple Music badge. A new source needs its terms read first.

## Code conventions

- **TypeScript, React 19, Vite.** Prefer small pure functions in `src/lib/`; keep components thin.
- **Comments in English.** Explain *why*, with the real case that motivated a rule when there is one.
- **UI texts go through `src/lib/i18n.ts`,** in both `es` and `en`, with the same keys. Engine messages are generated in Spanish and translated for display by `tx()`. If you add a new engine message, add its translation to `EXACT` or `PATTERNS`. A test checks that the two dictionaries stay in sync.
- **Changing the saved result format?** Bump `RESULT_VERSION` in `src/lib/version.ts` (re-exported by `research.ts`). Prefer fixes that also work on saved results (at open or export time), so users do not have to redo hour-long searches.
- **Design:** the "Órbita" design language: black background, Inter Tight, the acid green accent (`#c8ff3d`) only for the main action or the selected item, and respect for `prefers-reduced-motion`.
- **Tests** live in `test/` (Vitest). Add one for every rule you add or change: merging, matching, dates, export columns…

## Being kind to the APIs while developing

The public APIs are shared by everyone. Please:

- avoid running many deep searches of big artists in a row;
- use the cache: an interrupted search resumes from cached answers;
- for engine changes, run the live test once (`LIVE=1 bunx vitest run --testTimeout=900000`, see `scripts/live.spec.ts`) instead of many manual searches.

## Pull requests

1. Fork the repository and create a branch from `main`.
2. Keep the change focused. Explain what was wrong, the general rule you applied, and how you checked it (artist, songs, before/after).
3. Make sure type check, tests and build pass.
4. Screenshots or a short video help for UI changes.

By sending a pull request you agree that your contribution is released under the project's [MIT license](LICENSE).

## Questions

Open an issue. Spanish or English are both fine.
