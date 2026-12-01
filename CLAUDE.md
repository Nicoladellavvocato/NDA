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
- Technical claims must match the code: the ISS tracker reads a live-position API (wheretheiss.at); only the
  Satellite Tracker propagates TLEs with SGP4 (satellite.js).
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

## Workflow
- Work on a branch, never directly on `main`; do not push or merge without the owner's OK (pushing to `main`
  publishes the site).
- After every change run the **site-check** skill (build, link check, screenshots).
