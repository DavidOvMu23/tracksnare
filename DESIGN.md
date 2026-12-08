---
name: Tracksnare
description: "Órbita" — a 3D stage per artist (a 3D sound-wave landscape on the home page, the artist's covers orbiting their photo), deep black, huge tight type, one acid accent.
colors:
  bg: "#050506"
  surface: "#0d0d10"
  surface-2: "#151519"
  surface-3: "#1d1d22"
  fg: "#f4f4f0"
  accent: "#c8ff3d"
  accent-hover: "#d8ff6e"
  accent-ink: "#0c1002"
  pink: "#ff5fa2"
  sky: "#6fd3ff"
  amber: "#ffcf4a"
  green: "#5be38f"
typography:
  display:
    fontFamily: "Inter Tight Variable, system-ui, sans-serif"
    fontSize: "clamp(54px, 10.2vw, 172px)"
    fontWeight: 820
    lineHeight: 0.86
    letterSpacing: "-0.06em"
  section:
    fontFamily: "Inter Tight Variable, system-ui, sans-serif"
    fontSize: "clamp(34px, 5vw, 72px)"
    fontWeight: 800
    letterSpacing: "-0.04em"
  body:
    fontFamily: "Inter Tight Variable, system-ui, sans-serif"
    fontSize: "15.5px"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  row: "14px"
  block: "18px"
  card: "26px"
  panel: "30px"
  pill: "999px"
spacing:
  gutter: "clamp(18px, 4vw, 48px)"
  wrap: "1280px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.pill}"
    height: "48px"
  button-secondary:
    backgroundColor: "transparent"
    textColor: "{colors.fg}"
    rounded: "{rounded.pill}"
    height: "48px"
  tab-on:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.pill}"
---

# Design System: Tracksnare — "Órbita"

## Overview

Each artist gets a 3D stage (three.js, loaded apart in `src/three/`, mounted by `src/components/Stage.tsx`):

- **Home — the sound wave** (`wave.ts`): a field of ~45,000 light points rolling smoothly like an audio wave toward the horizon (a beat pulse was tried and dropped: it looked like stutter), purple → pink → lime by height, with rings spreading from the pointer while it moves. It is a low horizon under the headline, sparse enough to read through; a soft shade sits behind the text. (Tried and dropped: a liquid-metal orb that hid the text, and a globe of album covers; covers belong on the artist page only.)
- **Artist — the orbit** (`orbit.ts`): the artist's photo as a disc with a lime halo at the centre; the covers of their songs (one per album, newest first, up to 96 on four rings; a quarter of the places for their studio albums — MusicBrainz albums with no other type, credited to them and found on Deezer — repeated far apart when there are few; `src/lib/orbitMix.ts`; a cover that fails to load is replaced by the next one) on tilted rings around it, fading with distance. Covers fly in as the search finds them, each only once its picture is ready (decoded off the main thread, one GPU upload per frame), and the others glide to make room; scrolling pulls the orbit back. It is the photo and the covers, never presented as a video.

Around the stage: deep black with film grain, huge tight headings, hairlines, one acid-lime accent. Motion by GSAP (`src/lib/motion.ts`): headings arrive letter by letter (SplitText), sections rise in on scroll (ScrollTrigger), stats count up; saved-artist cards tilt in 3D toward the pointer.

## Colors

- **Accent** `#c8ff3d` on ink `#0c1002`: the primary action, the active tab, switched-on toggles, the chosen option, the total count, progress. Never decoration elsewhere.
- **Role tints** on badges: main = accent, featuring = pink, production = amber, writing = sky.
- Text `#f4f4f0` at 100 / 68 / 46 %; hairlines white 10 / 18 %.
- Surfaces step up from `#0d0d10` (panels) to `#151519` (blocks, inputs) to `#1d1d22`.

## Typography

Inter Tight (variable, self-hosted via `@fontsource-variable/inter-tight`). Display 800–820 with −0.05 to −0.06 em tracking and leading under 0.9; outlined (`-webkit-text-stroke`) only for the step numbers and the year separators. Body at normal tracking. Data numbers tabular. No gradient text.

## Layout

- Fixed top bar over the stage; wrap 1280 px.
- Home: full-viewport stage with the headline at the bottom-left, search under it; an endless strip of the 25 artists of the world's most played songs (Deezer's official "Top Worldwide" playlist 3155776842, first 25 distinct artists, cached a day; fixed examples as fallback; chart/0 was dropped because it is per country) as pills (round Deezer photo + solid name; lime edge on hover; paused on hover; faded edges); saved artists as 4:5 photo cards; "how it works" in three cards with outlined numbers.
- Artist: full-viewport stage with name, facts, big counting stats and actions on the left (a dark gradient keeps them readable); the song list below in one dark panel. Under 760 px the stage sits on top (62 svh) and the copy follows.

## Search

The search bars (home hero and top bar) are triggers: pressing one, ⌘K/Ctrl+K or "/" opens the search in a panel near the top of the screen over a blurred, dimmed page (`SearchBox.tsx`); suggestions with photos below the input, arrows + Enter to pick, Esc or a click outside to close. A pill in the artist strip opens it with that name typed in.

## Motion & accessibility

One ease `cubic-bezier(0.16, 1, 0.3, 1)`. Under `prefers-reduced-motion` the 3D renders one still frame, no letter reveals, no marquee movement, no tilt. Scenes pause when off screen or in a background tab. Without WebGL the artist page shows the round photo instead.

## Do's and Don'ts

- Do let the real covers and photo carry the 3D.
- Do keep lime for the main action or the chosen thing.
- Don't call the stage a video; don't add gradient text or glassy cards.

## Logo

An open ring (the "snare") catching three sound bars, ink `#0c1002` on a lime rounded tile; wordmark "tracksnare" in lowercase, Inter Tight 820, −0.055 em. One drawing in three places: `Logo` in `src/components/Topbar.tsx`, `public/favicon.svg`, `public/apple-touch-icon.png` (180 px, full-bleed lime). The mark turns slightly on hover.
