# Redesign brief — Nicola Dell'Avvocato portfolio

Shared reference for everyone working on the redesign (branch `redesign`). Read it fully before starting.

## Owner's choices (from the questionnaire)
- **Direction: cinematic.** Every section is a full-bleed photo or video, with very large uppercase headlines, minimal UI chrome
  and chapter-like scrolling. Inspired by the *genre* of modern launch-company sites, but **original**: never copy any
  company's layout pixel-for-pixel, logos, names, wording or assets.
- **Animation: maximum, on every device.** A 3D Earth/orbit hero (WebGL), cinematic scroll (pinned sections, zooms, parallax),
  animated text (line/char reveals, counters, telemetry-style "decode"), and page transitions.
  Still honour `prefers-reduced-motion: reduce` with a calm fallback. That is an accessibility requirement, not optional.
- **Palette: ESA-inspired full set.** Use our own values below. **Never use the ESA logo, the ESA name as branding, or
  anything implying an official affiliation.**
- **Brand: symbol + wordmark "Nicola Dell'Avvocato".** The symbol evokes a **satellite / CubeSat** and must work alone
  (favicon, avatar, stamp). It must look like a sellable, professional brand mark, not a clip-art icon.
- **Media:** free-licensed images/videos (NASA public domain, ESA CC BY-SA 3.0 IGO, Wikimedia Commons with a compatible
  licence), plus the owner's own images already in `public/images/cassini` and `public/images/thesis`.
  Every external asset must be credited in `src/data/credits.ts`.
- **Language:** English only. **Audience:** recruiters at space agencies and in the space/defence industry.

## Design tokens
| Token | Value | Use |
|---|---|---|
| `--c-void` | `#02070D` | page background, cinematic black |
| `--c-deep` | `#003247` | deep ESA-style blue: panels, overlays, gradients |
| `--c-navy` | `#0B2238` | cards, nav backdrop |
| `--c-cyan` | `#00A9CE` | primary accent: links, active states, key lines |
| `--c-teal` | `#00AE9D` | secondary accent: data, success, orbits |
| `--c-amber` | `#F5A623` | rare highlight: live/"now" markers, one key number per view |
| `--c-white` | `#FFFFFF` | headlines |
| `--c-mist` | `#A7B4C2` | body text on dark |

**Type:** `Archivo` (Google Fonts, variable: `wdth` 62–125, `wght` 100–900).
- Headlines: Archivo, uppercase, `wdth` 112–125 (expanded), `wght` 600–800, tight leading (0.9–0.95).
- Body: Archivo `wdth` 100, `wght` 400.
- Labels and telemetry: `IBM Plex Mono` 400/500, uppercase, letter-spacing 0.12–0.2em.

## Technical constraints
- Astro 5 static site; `base: '/NDA'`, `build.format: 'file'`; file name = URL; **relative links** between pages.
- Libraries already installed: `three@0.170`, `gsap@3.12` (ScrollTrigger, SplitText not available, so split manually),
  `lenis@1.1`, `satellite.js@5`. Don't add other dependencies without a strong reason.
- Client scripts go in `src/scripts/*.ts`, imported from components with a normal `<script>` (bundled by Astro).
- Page transitions: native cross-document View Transitions (`@view-transition { navigation: auto; }`) plus
  `view-transition-name` on shared elements. No SPA router.
- Never invent facts about the owner. Content facts are in `src/pages/*.astro` and `CLAUDE.md`.

## Ownership while agents work in parallel (don't touch other areas)
- Brand agent: `brand/` (working files) and `public/brand/` (final exports).
- Media agent: `public/media/`, `src/data/credits.ts`, `src/data/media.ts`.
- Globe agent: `src/components/Globe.astro`, `src/scripts/globe/`, `public/textures/`.
- Lead (main session): everything else (layout, pages, styles, motion system).
