---
name: site-check
description: Build the NDA portfolio site, check every internal link, and screenshot pages on desktop and phone to confirm a change works. Use after any edit to the site, before committing, or when asked to run, preview or check the site.
---

# Check the NDA site

1. **Build**: `npm run build`. It must report "9 page(s) built" (or more if pages were added) with no errors.
   If `npm` is not found in a fresh shell, prepend Node to PATH: `C:\Program Files\nodejs`.
2. **Links**: `python scripts/check-links.py`. It must report 0 broken links.
3. **Look at it**: `powershell -File scripts/screenshot.ps1 -Page <page>.html`, then Read the two PNGs it prints.
   Check the nav, the hero and anything you changed, on both desktop and phone. On phone, look for text overflowing the right edge.
   For content below the fold on the home page, the hero (100vh) and `.reveal` fade-ins hide it: make a temporary copy of
   `dist/index.html` in the scratchpad with `<base href="file:///.../dist/">` and
   `<style>.hero{height:520px!important;min-height:0!important}.reveal{opacity:1!important;transform:none!important}</style>`,
   then screenshot that copy in a tall window (e.g. 1366x9000).
4. **Live preview for the user**: `npm run dev` (in the background) → http://localhost:4321/NDA/

Report what you checked and what you saw. If a step fails, say so with the output.
