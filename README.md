# Health Dashboard (working title)

A fast, minimal public site that tracks progress toward curing every disease. It shows who is working on each one, how far new treatments have come, and which medicines matched in European Medicines Agency data.

The goal is hope backed by evidence. Each page makes its point in five seconds and cites its sources.

<img src="docs/screenshots/home.png" alt="Home page: headline, the path to a new medicine with trial counts by phase, and headline totals" width="720"> <img src="docs/screenshots/disease-mobile.png" alt="Breast cancer page on a phone: status, key figures and trial counts" width="180">

## What it covers

- **23,000+ human diseases** from the Mondo Disease Ontology, all searchable.
- **[Healthy years lost in Germany](docs/burden.md)** in 2017 for 19 selected causes, from the Robert Koch Institute.
- **~31,600 active drug trials** (phases 1–3) from ClinicalTrials.gov, matched to diseases through MeSH terms.
- **EU-wide approvals** from the [European Medicines Agency](https://www.ema.europa.eu/en/medicines), including a feed of new medicines from the last 12 months. National-only approvals are missing, and disease matching can miss medicines.
- **Treatment and prevention** assessed separately for selected diseases using WHO and NHS sources. Cure percentages include the treatment and patient group they apply to.
- One page per disease with trial or medicine matches or a summary (about 3,500), counting more specific forms too.

## Principles

- No login, no accounts, no analytics, no cookies.
- Static pages, rebuilt daily from open data. Runs on free tiers.
- Minimal and fast for visitors: static HTML, one 2 KB search script, 6 KB of CSS. Few build-time dependencies (Astro, Tailwind CSS). The data pipeline uses the Node.js standard library only.
- Honest framing: show progress, and show gaps plainly.
- Open data in, public code and data out. No licence has been chosen yet, so all rights are reserved for now.

## Getting started

Requires Node.js 22 (see `.nvmrc`).

```sh
npm ci
npm run pipeline   # download sources and build data/site/*.json (about 1 minute)
npm run dev        # http://localhost:4321/
npm run verify     # run before every PR, see docs/testing.md
```

Without `npm run pipeline` the site builds from a small sample fixture and shows a "sample data" banner. `npm run pipeline -- --offline` rebuilds from the files already downloaded to `data/raw/`.

## How the data is built

```
Mondo (diseases) ──┐
MeSH (vocabulary) ─┤                   ┌ data/site/dataset.json ┐
EMA (medicines) ───┼─ pipeline/run.ts ─┤                        ├─ Astro ─ site/dist/ ─ Cloudflare
ClinicalTrials.gov ┤                   └ data/site/search.json ─┘
RKI (2017 extract) ┘
```

Details, sources and limitations are on the site's About page (`site/src/pages/about.astro`).

## Deploying

`.github/workflows/data.yml` rebuilds the site every day. It deploys to Cloudflare Workers static assets (free plan) once these exist in the GitHub repo settings:

| Setting | Kind | Value |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | Secret | API token from the "Edit Cloudflare Workers" template |
| `CLOUDFLARE_ACCOUNT_ID` | Secret | Cloudflare account ID |
| `SITE_URL` | Variable (optional) | Public URL, for canonical links, the sitemap and a post-deploy check |

Keep Bot Fight Mode and challenges off for the site: they set cookies.

Until the site has its final name, `site/public/_headers` sends `X-Robots-Tag: noindex` so search engines leave it out. Remove that line at launch.

## Layout

```
contract/       data contract shared by pipeline and site
pipeline/       fetch, match and classify open data for every disease
site/src/       Astro pages, layouts, components and styles
site/public/    static files, including Cloudflare _headers
scripts/        output checks, smoke test, local production-like server
data/           downloaded sources and pipeline output (not committed)
docs/           testing guide and screenshots
```
