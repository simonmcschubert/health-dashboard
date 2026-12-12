Public site tracking progress toward curing all diseases.

- Keep it lightweight: static output, minimal client JavaScript.
- Site: Astro and Tailwind CSS only, with no client framework. Pipeline: Node.js standard library only. Ask Simon before adding any other package.
- Pin dependency versions exactly, and only to versions released at least 3 days ago. Check the release date before merging any update, including Dependabot's.
- No login, accounts, analytics or cookies of any kind.
- Every figure shown on the site must trace back to a named source.

## Layout
- `astro.config.mjs` and `tsconfig.json` sit at the repo root. Site sources are in `site/src`, static files in `site/public`, build output in `site/dist`.
- `scripts/` holds the check, smoke-test and local server scripts. Node runs the `.ts` files directly.
- `contract/` is the data contract: shapes in `types.ts`, rules in `validate.ts`. `null` means "not known", and only sample data has unknown figures. `pipeline/` writes `data/site/*.json` (`npm run pipeline`, `--offline` reuses `data/raw/`); the site only reads it, through `site/src/lib/data.ts`.
- Domain terms are defined in `CONTEXT.md`.
- Without pipeline output, the site builds from `site/src/fixtures/dataset.sample.json`.
- Reviewed treatment and prevention summaries live in `pipeline/curated.json`. Open the source for each claim. Keep any cure percentage with the patient group and treatment it covers.

## Before every PR
- Run `npm run verify`. It must pass.
- For visible changes, look at the pages with `npm run dev` (port 4321), and check the built site with `npm run build && npm run preview` (port 4322, production headers). Details in `docs/testing.md`.
- In a non-interactive shell, `npm run dev` starts Astro's dev server in the background. Stop it with `npm run dev:stop` when done.
- Work on a branch and open a PR. Never commit directly to `main`.

## Git
- NEVER push to remote without Simon explicitly saying so.
