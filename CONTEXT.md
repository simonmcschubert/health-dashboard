# Context

The domain language of this project. Use these terms in code, docs and PRs.

## Diseases

- **Disease**: a human disease in the Mondo Disease Ontology, identified by its Mondo ID (for example `MONDO:0005231`). Mondo lists about 23,000.
- **Broader / narrower disease**: Mondo's parent and child terms. "Chronic hepatitis C" is narrower than "hepatitis C".
- **Disease page**: a disease that gets its own page because it, or a narrower form, has an active trial, a medicine match or a curated summary, within the page budget. Every other disease is only in search.
- **Nearest page**: for a disease without a page, the closest broader disease that has one. Search sends people there (`via` in a search row).

## What the site counts

- **Active trial**: an interventional drug trial in phase 1, 2 or 3 that is recruiting, about to recruit, or running, from ClinicalTrials.gov.
- **Medicine match**: a medicine with current EU-wide approval in European Medicines Agency (EMA) data whose therapeutic area we matched to a disease. Disease counts group matches by active substance. Matching can miss medicines, and the [EMA data](https://www.ema.europa.eu/en/medicines) excludes national-only approvals. A zero says nothing about whether treatment exists.
- **New medicine**: a current EU-wide approval in EMA data from the last 12 months, leaving out generics and biosimilars. It brings a **new active substance** when at least one of its ingredients did not appear in an earlier approval, including combinations and withdrawn products.
- **US drug approval** counts the earliest approved original submission (`ORIG`, `AP`) per NDA or BLA in [Drugs@FDA](https://open.fda.gov/apis/drug/drugsfda/). The 365-day window includes the build date. Applications may cover multiple products and existing active substances. They stay separate from EU counts, disease pages and timelines.
- **Roll-up**: the counts on a disease page include its narrower forms. **Direct** counts include only what is registered for exactly that disease. Home page totals use direct counts.
- **Matching**: connecting trials and medicines to diseases through MeSH terms. For trials with no MeSH match, use registered condition names. Allow unambiguous word hyphen variants. A Mondo abbreviation needs a unique match and a full disease name in the trial title. Search aliases stay separate.
- **Related evidence**: direct matches to a broader Mondo term, shown separately from the disease's figures. Each trial or active substance group appears under at most one parent, excluding any already counted for the disease or its narrower forms.

## Figures

- **Disability-adjusted life year (DALY)** means one year of full health lost. WHO ranks the leading causes worldwide and by region in 2023. Its totals are in thousands. The RKI study of selected causes in Germany in 2017 reports absolute years.
- **Figure**: any number or claim the site shows about the data. Every figure traces back to a named source.
- **Known / not known**: a figure is not known when there is no data behind it. In the data contract that is `null`, and only sample data has it. "None found" is a known figure: a trial total of 0 or an empty medicine list.
- **Status**: matches for a disease and its narrower forms. An "EMA medicine match" takes priority over "Active drug trials". If neither matched, the status is "No trial or medicine matches" (`site/src/lib/disease.ts`).
- **Sample data**: the hand-written fixture (`site/src/fixtures/dataset.sample.json`) the site builds from when the pipeline has not run. It holds sourced statements only, and none of its trial or medicine figures are known.

## Reviewed content

- **Curated summary**: two independent assessments checked against the sources in `pipeline/curated.json`. They apply only to the named disease. Trial and approval counts never determine them.
- **Treatment** describes what care can do for someone who has the disease. Give a cure percentage only when the source reports it, in the same sentence as the treatment and the patients it covers.
- **Prevention** describes ways to prevent the disease or reduce risk.
- **Evidence gaps**: `curated: null` means the disease has yet to be reviewed. A `null` treatment or prevention field means the cited sources gave too little information for that assessment. A claim that no option exists needs evidence.

## Data files

- **Dataset**: `data/site/dataset.json`, the disease pages, totals and new medicines the site renders.
- **Search rows**: `data/site/search.json`, one row per disease, with or without a page.
