# NDA — portfolio site

Live at https://nicoladellavvocato.github.io/NDA/ · built with [Astro](https://astro.build).

## Structure

```
src/
  layouts/Base.astro     <head>, nav, footer, dock: shared by every page
  components/            Nav, Footer, Dock
  data/site.ts           work menu, live feeds, contact links (edit once, applies everywhere)
  pages/*.astro          one file per page; the file name is the URL (work-fbg.astro → work-fbg.html)
public/                  served as-is: styles.css, main.js, images/, cv.pdf
```

## Everyday tasks

- **Run locally:** `npm install` once, then `npm run dev` → http://localhost:4321/NDA/
- **New project page:** copy `src/pages/work-f450.astro` to a new name, edit it, and add it to `workPages` in `src/data/site.ts`.
- **New newsletter issue:** copy `src/pages/news-2026-06.astro`, then add a card in `src/pages/archive.astro`.
- **Publish:** push to `main`. The GitHub Action builds the site and deploys it in about a minute.
