## What and why

<!-- What was wrong or missing, and what this changes. -->

## The general rule

<!-- Tracksnare never fixes one artist or one song by hand. Which rule explains the problem, and why does it hold for every artist? -->

## How I checked it

<!-- Artist(s) and songs before/after, screenshots for UI changes. -->

- [ ] `bun run typecheck`, `bun run test` and `bun run build` pass
- [ ] New or changed rules have a test
- [ ] UI texts are in `src/lib/i18n.ts`, in both Spanish and English
- [ ] No keys or tokens reach the browser bundle
- [ ] If the saved result format changed, `RESULT_VERSION` (`src/lib/version.ts`) was bumped
