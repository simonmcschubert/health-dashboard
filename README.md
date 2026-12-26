# Health Dashboard

[Visit the public beta](https://health-dashboard.simonmcschubert.workers.dev/) · [Report a data error](https://health-dashboard.simonmcschubert.workers.dev/about/#corrections)

A fast, minimal public site that tracks progress toward curing every disease. It shows who is working on each one, how far new treatments have come, and which medicines matched in European Medicines Agency data.

The goal is hope backed by evidence. Each page makes its point in five seconds and cites its sources.

<img src="docs/screenshots/home.png" alt="Home page: headline, the path to a new medicine with trial counts by phase, and headline totals" width="720"> <img src="docs/screenshots/disease-mobile.png" alt="Breast cancer page on a phone: status, key figures and trial counts" width="180">

## What it covers

- **23,000+ human diseases** from the Mondo Disease Ontology, all searchable.
- **[Healthy years lost worldwide](docs/global-burden.md)** in 2023, with the 20 leading causes worldwide and in each of six WHO regions.
- **[Healthy years lost in Germany](docs/burden.md)** in 2017 for 19 selected causes, from the Robert Koch Institute.
- **~31,600 active drug trials** (phases 1–3) from ClinicalTrials.gov, matched to diseases through MeSH terms.
- **EU-wide approvals** from the [European Medicines Agency](https://www.ema.europa.eu/en/medicines), including a feed of new medicines from the last 12 months. National-only approvals are missing, and disease matching can miss medicines.
- **US drug approvals** from the [Drugs@FDA bulk export](https://open.fda.gov/apis/drug/drugsfda/download/). Each NDA or BLA appears once if its earliest approved original submission falls in the last 365 days. The list is separate from EU totals and disease matching.
- **Treatment and prevention** assessed separately for selected diseases using WHO and NHS sources. Cure percentages include the treatment and patient group they apply to.
- One page per disease with trial or medicine matches or a summary (about 3,500), counting more specific forms too.

## Principles

- No login, no accounts, no analytics, no cookies.
- Static pages, rebuilt daily from open data. Runs on free tiers.
- Minimal and fast for visitors: static HTML, one 2 KB search script, 6 KB of CSS. Few build-time dependencies (Astro, Tailwind CSS). The data pipeline uses the Node.js standard library only.
- Honest framing: show progress, and show gaps plainly.
- Open data in, public code and data out. No licence has been chosen yet, so all rights are reserved for now.

## Getting started

Requires Node.js 22.23.4 or newer in the 22 series (see `.nvmrc`).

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
Drugs@FDA ─────────┤
WHO (2023 extract) ┤
RKI (2017 extract) ┘
```

Details, sources and limitations are on the site's About page (`site/src/pages/about.astro`).

Downloads use HTTPS. Only Mondo follows redirects, through GitHub’s release service. The pipeline stops if a bulk download or a ClinicalTrials.gov query exceeds 128 MiB after HTTP decoding. Each registry query also has a limit of 200 pages of up to 8 MiB each. Medicine links must point to the European Medicines Agency. If a provider changes its hosting or export size, check the source before adjusting these limits.

## Disease timelines

The first run records a baseline from all active trials, current EMA products and a second ClinicalTrials.gov query for records or results first posted in the past 365 days at **any** status. Later runs also fetch records updated since a week before the previous snapshot, so corrections to older trials are included. Both queries use the same phase, study type and intervention filters. Only actual dates qualify. The registry posting date differs from a trial start or journal publication. EMA dates apply to products and can predate approval for a particular use.

`data/history.jsonl` holds a dated header with source versions and one line per matched event. The key is the NCT number and event kind, or the EMA product number. Each event keeps its first observation date even after source corrections. A missing record stays in history without implying an outcome. An explicit correction such as an actual start changing to estimated hides the event until it is confirmed again. Direct Mondo IDs are stored before roll-up and page limits. Pages show up to three events per kind. History does not affect current counts or page selection.

The daily workflow reads the latest snapshot on the `timeline-history` branch. The first validated main run creates that branch. Only the separate writer on main has write access. It commits just the new snapshot on top of the exact revision read by the build. Git retains past versions and rejects competing updates. A missing file on an existing branch, malformed history or a snapshot newer than the build stops the run. Inspect the previous commit if recovery is needed. The short-lived workflow artifact only transfers the file between jobs.

Local runs use the local snapshot. To start from the published history in a fresh checkout, run `git fetch --depth=1 origin timeline-history`, then `mkdir -p data` and `git show FETCH_HEAD:history.jsonl > data/history.jsonl` before the pipeline. `--offline` reuses both queries in `data/raw/ctgov-studies.json` and leaves an existing snapshot untouched. Refresh pre-timeline downloads once for registration and results dates. No raw downloads or snapshots ship as static assets.

## Deploying

`.github/workflows/data.yml` rebuilds the site every day. It deploys to Cloudflare Workers static assets (free plan) once these exist in the GitHub repo settings:

| Setting | Kind | Value |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | Secret | API token from the "Edit Cloudflare Workers" template |
| `CLOUDFLARE_ACCOUNT_ID` | Secret | Cloudflare account ID |
| `SITE_URL` | Variable | `https://health-dashboard.simonmcschubert.workers.dev` for canonical links, the sitemap and the post-deploy check |

With both Cloudflare secrets absent, the workflow skips deployment. With only one set, it fails so an incomplete credential change is visible.

Keep Bot Fight Mode and challenges off for the site: they set cookies.

The public beta allows indexing. Sample builds include a `noindex` meta tag. After a credential change, run **Data and deploy** on `main` and check that both deployment and the live crawl pass.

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
