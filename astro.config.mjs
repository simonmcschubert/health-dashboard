import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';

// The config lives at the repo root so every tool runs from the same directory.
// Site sources are in site/. Output is static only, and every asset ships as an
// external file so the strict CSP in site/public/_headers needs no 'unsafe-inline'.
export default defineConfig({
  // The public URL, set in CI from the SITE_URL variable. Used for canonical links and the sitemap.
  site: process.env.SITE_URL || undefined,
  srcDir: './site/src',
  publicDir: './site/public',
  outDir: './site/dist',
  output: 'static',
  trailingSlash: 'always',
  build: {
    format: 'directory',
    inlineStylesheets: 'never',
  },
  devToolbar: { enabled: false },
  vite: {
    plugins: [tailwindcss()],
    build: { assetsInlineLimit: 0 },
  },
});
