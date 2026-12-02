# NDA portfolio — notes for Claude

Personal portfolio of Nicola Dell'Avvocato (MSc Space Engineering, PoliTo), live at
https://nicoladellavvocato.github.io/NDA/. Astro static site, deployed to GitHub Pages by
`.github/workflows/deploy.yml` on every push to `main`. The owner speaks Italian; the site is in English.

## Audience and content rules
- The site is read by **recruiters at space agencies and in the space/defence industry** (ESA, ASI, Thales Alenia,
  Airbus, Leonardo, Avio, OHB…). Lead with space-relevant evidence; keep non-technical items in the collapsible
  "Other experience" block on the home page or on the timeline.
- **Never invent facts** (roles, results, dates, tools, awards). Ask the owner. Known facts: System Engineer in
  the CubeSat Team PoliTo, using Capella (MBSE); Project Manager at the 12th CASSINI Hackathon; available
  immediately; F450 is in continuous development.
- Technical claims must match the code: the Orbit Lab (`live.html`) ground-track studio propagates TLEs with SGP4
  (satellite.js; CelesTrak → tle.ivanstanojevic.me mirror → bundled fallback TLEs) and cross-checks the ISS against
  the live-position API wheretheiss.at. The Sentinel explorer queries Microsoft Planetary Computer (STAC + tiler)
  and computes indices / SAR products client-side on 8-bit renderings (exploration, not calibrated science).
  The 3D scenes on project pages (FBG plate, F450, CASCAID graph) are labelled illustrations: keep that wording.
- No WhatsApp or Instagram links.
- Keep site and CV consistent; the CV source is `../../CV/CV.tex`, the published PDF is `public/cv.pdf`.

## Code rules
- **File name = URL.** `src/pages/work-fbg.astro` → `work-fbg.html` (`build.format: 'file'`, `base: '/NDA'`).
  Never rename or move a page without being asked: shared links would break.
- Links between pages are **relative** (`work-fbg.html`, `index.html#work`), which works under `/NDA/`.
- Shared `<head>`, nav, footer and dock: `src/layouts/Base.astro` and `src/components/`. Menus and contact
  links: `src/data/site.ts`.
- `public/styles.css` and `public/main.js` are served as-is. `main.js` binds by element IDs and classes
  (`.reveal`, `[data-count]`, `[data-filter-bar]`, `#issMap`, `#newsForm`…), so keep them when editing markup.
- Page content must not contain `{` or `}` (Astro expressions); use `&#123;` / `&#125;` if needed.
  Scripts in pages need `is:inline`.

## Redesign architecture (Dec 2026)
- Design rules: `docs/design-brief.md` (ESA-inspired palette, Archivo + IBM Plex Mono, cinematic style, licensing).
- Styles: `src/styles/legacy.css` (old site) → `tokens.css` (palette, re-maps legacy vars) → `cinematic.css` (chapters, hero, HUD, QA fixes). Imported in Base.astro.
- Motion: `src/scripts/motion.ts` (GSAP ScrollTrigger + Lenis; hooks `data-split`, `data-decode`, `data-counter`, `.chapter`). `?shot=1` = QA mode without motion.
- 3D globe: `src/components/Globe.astro` + `src/scripts/globe/` (three.js, satellite.js); textures in `public/textures/`.
- Home scenes: `src/components/cine/Chapter.astro` (props `shift`, `tone="duotone"`, `caption`). Stock photos must carry an honest "Illustrative image" caption.
- Media: `src/data/media.ts` + `src/data/credits.ts` (every external image credited; credits page is generated). Paths inside CSS must use `asset()` from `src/data/asset.ts`.
- Brand: Wingspan symbol + "NDA" in the nav; exports in `public/brand/wingspan/`. Working files in `/brand` and `/media-work` are git-ignored.
- Orbit Lab: `src/pages/live.astro` + `src/styles/lab.css` + modules in `src/scripts/lab/` (`common.ts` helpers,
  `hero.ts`, `groundtrack.ts`, `sentinel.ts`, `atmosphere.ts` = CAMS via Open-Meteo, `mission.ts` = LL2, SWPC,
  NeoWs, EPIC, APOD). EOX s2cloudless basemap is CC BY-NC-SA (credited in credits.ts).
- Interaction layer: `src/scripts/fx.ts` + `src/styles/fx.css` (tilt, magnetic buttons, hero starfield, timeline
  trajectory). Project-page 3D scenes: `src/scripts/scenes/` (`plate.ts`, `quad.ts`, `cascade.ts`), mounted on `[data-scene]`.
- QA: `scripts/screenshot.ps1 [-Full] [-Port n]`, `scripts/check-links.py`.

## Workflow
- Work on the `redesign` branch, then fast-forward `main` and push only with the owner's OK: pushing to `main`
  publishes the site via GitHub Actions (Pages source = GitHub Actions).
- After every change run the **site-check** skill (build, link check, screenshots).
