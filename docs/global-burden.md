# Healthy years lost worldwide

The [WHO regional DALY workbook](https://cdn.who.int/media/docs/default-source/gho-documents/global-health-estimates/daly_whoregion_2026-09-30.xlsx?sfvrsn=d60672da_1) has a Top20 sheet. We extract its seven complete 2023 tables, covering the world and each WHO region. Columns A–E give rank, cause, DALYs in thousands, percentage of all DALYs and DALYs per 100,000 people. The all-causes total comes first, followed by ranks 1–20 in WHO order. The adjoining columns are for 2000.

WHO excluded member states with fewer than 90,000 people in 2023. A DALY represents a year of full health lost. The estimates combine early deaths with time in poor health weighted by severity. The site rounds for display and keeps WHO’s own cause categories separate from Mondo diseases and the [RKI study of Germany](burden.md).

## Reproduce the extract

The daily pipeline uses the checked-in extract. To reproduce it, download the workbook and unpack the shared strings and the Top20 worksheet from the repository root.

```sh
mkdir -p data/raw
curl -fL 'https://cdn.who.int/media/docs/default-source/gho-documents/global-health-estimates/daly_whoregion_2026-09-30.xlsx?sfvrsn=d60672da_1' -o data/raw/daly-whoregion.xlsx
unzip -p data/raw/daly-whoregion.xlsx xl/sharedStrings.xml > data/raw/who-strings.xml
unzip -p data/raw/daly-whoregion.xlsx xl/worksheets/sheet2.xml > data/raw/who-top20.xml
node pipeline/extract-global-burden.ts
git diff -- pipeline/global-burden-2023.json
```

The importer verifies both XML files by SHA-256 before reading the layout specific to this release. The original workbook has SHA-256 `9677a3897da01a2d1bc54e51a51a7d41bffa310f4443f004c41eb6ec5634931b`.

## Source and acknowledgement

World Health Organization, [Global Health Estimates 2023](https://www.who.int/data/gho/data/themes/mortality-and-global-health-estimates/global-health-estimates-leading-causes-of-dalys), disease burden by cause, age, sex, country and region, 2000–2023. Geneva, 2026. Accessed 25 December 2026. We acknowledge the countries listed on the workbook’s Notes sheet for contributing the underlying data. © World Health Organization, 2026. [WHO data terms](https://www.who.int/about/policies/publishing/data-policy/terms-and-conditions).
