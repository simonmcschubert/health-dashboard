import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Curated, Dataset, Disease, SearchRow } from '../../../contract/types.ts';
import { validateDataset, validateSearch } from '../../../contract/validate.ts';
import sample from '../fixtures/dataset.sample.json' with { type: 'json' };

export type * from '../../../contract/types.ts';

export interface SiteData {
  dataset: Dataset;
  search: SearchRow[];
}

function assertValid(errors: string[], what: string) {
  if (errors.length > 0) throw new Error(`${what} is invalid:\n- ${errors.slice(0, 20).join('\n- ')}`);
}

/**
 * Opens the site data under `root`: the pipeline output in data/site/ when it
 * exists, otherwise the sample fixture. Both files come from the same source,
 * and both are checked against the contract, so pages can trust what they get.
 */
export function openSiteData(root: string): SiteData {
  const datasetFile = join(root, 'data/site/dataset.json');
  const searchFile = join(root, 'data/site/search.json');
  if (!existsSync(datasetFile)) {
    if (existsSync(searchFile)) throw new Error(`${datasetFile} is missing. Run \`npm run pipeline\` again to write both files.`);
    assertValid(validateDataset(sample), 'site/src/fixtures/dataset.sample.json');
    const dataset = sample as Dataset;
    // Sample search covers the sample diseases only. Their figures are not known, so neither is their status.
    const search = dataset.diseases
      .map((d): SearchRow => [d.name, d.slug, null, d.synonyms.slice(0, 2), null])
      .sort((a, b) => a[0].localeCompare(b[0]));
    return { dataset, search };
  }
  if (!existsSync(searchFile)) throw new Error(`${searchFile} is missing. Run \`npm run pipeline\` again to write both files.`);
  const dataset: unknown = JSON.parse(readFileSync(datasetFile, 'utf8'));
  assertValid(validateDataset(dataset), datasetFile);
  const search: unknown = JSON.parse(readFileSync(searchFile, 'utf8'));
  assertValid(validateSearch(search, dataset as Dataset), searchFile);
  return { dataset: dataset as Dataset, search: search as SearchRow[] };
}

// Paths resolve from the repository root, where npm scripts run. Opened once per build.
let cached: SiteData | null = null;
const siteData = () => (cached ??= openSiteData(process.cwd()));

export const loadDataset = (): Dataset => siteData().dataset;
export const loadSearch = (): SearchRow[] => siteData().search;

const bySlug = () => new Map(loadDataset().diseases.map((d) => [d.slug, d]));
let slugIndex: Map<string, Disease> | null = null;

export function diseaseBySlug(slug: string): Disease | undefined {
  slugIndex ??= bySlug();
  return slugIndex.get(slug);
}

/** Specific diseases with the most active trials registered for exactly that disease. */
export function mostResearched(limit: number): Disease[] {
  return [...loadDataset().diseases]
    .filter((d) => d.trials && d.trials.direct > 0)
    .sort((a, b) => b.trials!.direct - a.trials!.direct || a.name.localeCompare(b.name))
    .slice(0, limit);
}

/** Broad areas shown on the home and browse pages, by Mondo ID. Missing ones are skipped. */
const AREAS: [id: string, label: string][] = [
  ['MONDO:0004992', 'Cancer'],
  ['MONDO:0005071', 'Nervous system'],
  ['MONDO:0004995', 'Heart and blood vessels'],
  ['MONDO:0005550', 'Infections'],
  ['MONDO:0005046', 'Immune system'],
  ['MONDO:0005066', 'Metabolism'],
  ['MONDO:0002025', 'Mental health'],
  ['MONDO:0005087', 'Lungs and breathing'],
  ['MONDO:0004335', 'Digestive system'],
  ['MONDO:0005093', 'Skin'],
  ['MONDO:0005570', 'Blood'],
  ['MONDO:0005151', 'Hormones'],
  ['MONDO:0002081', 'Bones, joints and muscles'],
  ['MONDO:0005328', 'Eyes'],
  ['MONDO:0005240', 'Kidneys'],
  ['MONDO:0003847', 'Inherited diseases'],
];

export function areas(): { label: string; disease: Disease }[] {
  const byId = new Map(loadDataset().diseases.map((d) => [d.id, d]));
  return AREAS.flatMap(([id, label]) => {
    const disease = byId.get(id);
    return disease ? [{ label, disease }] : [];
  });
}

export function curatedDiseases() {
  return loadDataset()
    .diseases.filter((d): d is Disease & { curated: Curated } => d.curated !== null)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Use the same qualification on the home page, disease page and in link previews. */
export function assessmentText(review: Curated) {
  return {
    treatment: review.treatment ?? 'The reviewed sources give too little information to assess treatment.',
    prevention: review.prevention ?? 'The reviewed sources give too little information to assess prevention.',
  };
}

/** First letter used for browsing: A–Z, or "0-9" for names starting with anything else. */
export function letterOf(name: string): string {
  const first = name.normalize('NFKD').charAt(0).toUpperCase();
  return /[A-Z]/.test(first) ? first : '0-9';
}

export const LETTERS = ['0-9', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
