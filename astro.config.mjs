// @ts-check
import { defineConfig } from 'astro/config';

// Published on GitHub Pages at https://nicoladellavvocato.github.io/NDA/
export default defineConfig({
  site: 'https://nicoladellavvocato.github.io',
  base: '/NDA',
  build: {
    // Emit work-iss.html (not work-iss/index.html) so every existing URL keeps working.
    format: 'file',
  },
});
