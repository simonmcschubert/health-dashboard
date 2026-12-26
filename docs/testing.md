# Testing

Every change is tested locally before its PR is opened. CI runs the same command again on the PR.

## Before every PR

```sh
npm ci           # once, or after dependencies change
npm run verify   # unit tests, build, output checks, crawl of the built site
```

For any change people can see, also look at the affected pages:

1. `npm run dev` and open http://localhost:4321/. Changes reload instantly.
2. Check the page at desktop and phone width (about 375 px), in light and dark mode.
3. `npm run build && npm run preview` and open http://localhost:4322/. This serves the built files with the production headers, so any blocked inline script or style shows up as a content security policy error in the browser console.

Then tick the checklist in the PR template.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Astro dev server on port 4321. In a non-interactive shell, Astro 7 starts it in the background |
| `npm run dev:status`, `dev:logs`, `dev:stop` | Check, read or stop that background dev server |
| `npm run build` | Static build into `site/dist/` |
| `npm run preview` | Serves `site/dist/` the way Cloudflare does: same URLs, `404.html`, `_headers` |
| `npm test` | Unit tests (`node --test`, files named `*.test.ts`) |
| `npm run check:dist` | Checks the build output against the budgets below |
| `npm run smoke` | Crawls the built site through the local server and checks every response |
| `npm run smoke -- https://example.workers.dev` | Same crawl against a deployed site |
| `npm run verify` | All of the above in order. Must pass before a PR |

## What the checks enforce

| Check | Rule | Why |
| --- | --- | --- |
| File count | At most 20,000 files for `cloudflare-free`, 100,000 for `full`. Set the target with `DEPLOY_TARGET` or `--target` | Cloudflare Workers static asset limits |
| File size | No file over 25 MiB | Cloudflare per-file limit |
| CSS | Under 30 KB gzipped in total | Fast first load |
| JavaScript | Under 10 KB gzipped per script, and at most one script per page (the shared search dialog) | Content never needs JavaScript |
| Inline code | No inline `<script>`, `<style>` or `style=""` | Keeps the strict content security policy |
| Third parties | No scripts, styles, images or frames from other domains. Outbound links are fine | Privacy: no requests to other domains |
| Page basics | `<html lang>`, a `<title>`, exactly one `<h1>` | Accessibility and clear pages |
| Cookies | No response may send `Set-Cookie` | No cookies at all, including Cloudflare's bot and challenge cookies |
| Headers | Every page, including the 404, matches the five security headers in `site/public/_headers`, including the Trusted Types policy | Catch missing or changed policies on the deployed site |
| Search | The crawler requests `/search-index.json` even though only JavaScript loads it. It must return a non-empty JSON array with the JSON content type and no cookies | Catch a missing index or an HTML error page served with status 200 |
| Indexing | No `noindex` response header. With `SITE_URL` or a live URL, each crawled page must name its canonical URL | Catch launch settings that hide the site or reference the wrong host |
| 404 | Unknown URLs return status 404 with the site's 404 page | Matches Cloudflare's behaviour |

## Data during development

`npm run pipeline` downloads the sources and writes `data/site/dataset.json` and `data/site/search.json` (about a minute). The site requires both files if either exists. The search index must cover the human disease count and agree with the name and status of each disease page.

The pipeline stages the downloads and generated files under `data/` until validation passes. A download or validation failure leaves the last successful files available for `--offline`. If a file replacement fails, the pipeline uses local hard links to restore the previous files. Replacements are atomic per file. After a sudden shutdown during replacement, rerun the pipeline online before building.

Without pipeline output the site uses `site/src/fixtures/dataset.sample.json`. The sample holds only sourced statements. Its trial and medicine figures stay `null`, which means "not known", so the site shows dashes instead of claims. `contract/validate.ts` enforces this. The pipeline runs it before writing its output, and the site runs it on whatever it loads, so invalid data stops the build.

For changes to the pipeline or to how the site shows data, also run the checks on real data:

```sh
npm run pipeline -- --offline   # or without --offline for fresh sources
npm run build && npm run check:dist && SMOKE_MAX_PAGES=20000 npm run smoke
```

CI's `verify` job runs on the sample. The `Data and deploy` workflow runs the full pipeline on PRs that touch data or site code, and every day on `main`. It crawls local links up to the free plan's 20,000-file limit. The live check stays limited to 100 pages.
