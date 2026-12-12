# Healthy years lost in Germany

The ranking uses the Robert Koch Institute’s [BURDEN 2020 results](https://doi.org/10.5281/zenodo.14750006) (11 March 2025 release, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). The reporting year is 2017. The [RKI portal](https://www.daly.rki.de/) has newer results. We use the versioned open dataset so readers can reproduce the ranking and check its reuse terms.

One disability-adjusted life year (DALY) is one year of full health lost. RKI adds years lost to early death and time lived with illness or injury weighted by severity. These are national totals. Healthy life expectancy measures how long an individual can expect to live in good health.

## Reproduce the extract

The daily pipeline uses the small checked-in extract. To regenerate it from the original CSV, run the following from the repository root.

```sh
mkdir -p data/raw
curl -fL https://zenodo.org/records/14750006/files/BURDEN2020_Ergebnisdaten.csv -o data/raw/BURDEN2020_Ergebnisdaten.csv
node pipeline/extract-burden.ts
git diff -- pipeline/burden-2017.json
```

The importer verifies the file’s SHA-256 and keeps only 2017 DALYs for Germany (`0,Deutschland,Land`), combined sex and age groups (`Gesamt,Gesamt`), absolute counts (`Absolut`) and cause level 3. It keeps RKI’s cause ID, German name, estimate and 95% uncertainty limits (`Wert`, `UI_unten`, `UI_oben`). The extract has all 19 such rows, including other transport injuries. Level 4 subtypes would duplicate parts of their parents.

[Study methods](https://doi.org/10.3238/arztebl.m2022.0314) describe cause-specific age and sex restrictions. The study selected a subset of causes for DALYs. A missing cause tells us nothing about its burden.

`pipeline/lib/burden.ts` translates the labels, orders the unrounded estimates and links reviewed Mondo IDs only when a page exists. For example, RKI’s combined tracheal, bronchial and lung cancer category cannot be linked to lung cancer alone. The dataset carries this ranking separately from trial and medicine counts in `germanBurden2017`. The sample keeps it null.
