import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Dataset, SearchRow } from './types.ts';
import { validateDataset, validateSearch } from './validate.ts';

const trials = {
  total: 1,
  direct: 1,
  byPhase: { 1: 0, 2: 1, 3: 0 },
  directByPhase: { 1: 0, 2: 1, 3: 0 },
  recruiting: 1,
  byKind: { industry: 1, academic: 0, government: 0 },
  sponsors: [{ name: 'Sponsor', kind: 'industry', count: 1 }],
  list: [
    {
      nct: 'NCT01234567',
      title: 'A trial',
      phase: 2,
      phaseLabel: 'Phase 2',
      status: 'Recruiting',
      sponsor: 'Sponsor',
      sponsorKind: 'industry',
      start: '2025-03',
      interventions: ['x'],
    },
  ],
};
const noTrials = {
  total: 0,
  direct: 0,
  byPhase: { 1: 0, 2: 0, 3: 0 },
  directByPhase: { 1: 0, 2: 0, 3: 0 },
  recruiting: 0,
  byKind: { industry: 0, academic: 0, government: 0 },
  sponsors: [],
  list: [],
};
const medicines = [{ substance: 'x', names: ['X'], firstAuthorised: '2020-01-01', orphan: false, advancedTherapy: false, url: 'https://ema.europa.eu/x' }];

/** A pipeline-style disease: every figure known. */
const disease = (overrides: Record<string, unknown> = {}) => ({
  id: 'MONDO:0000001',
  slug: 'example-disease',
  name: 'Example',
  definition: null,
  synonyms: [],
  rare: false,
  trials: noTrials,
  medicines: [],
  curated: null,
  broader: [],
  narrower: [],
  sources: [{ label: 'Source', url: 'https://example.org/' }],
  ...overrides,
});

/** A pipeline-style dataset. Pass `diseases` to change the page count too. */
const dataset = ({ totals, ...overrides }: Record<string, any> = {}) => {
  const diseases = overrides.diseases ?? [disease()];
  return {
    sample: false,
    generatedAt: '2026-11-07',
    sourceVersions: { mondo: null, clinicalTrials: null, ema: null, mesh: null },
    totals: {
      humanDiseases: 1,
      diseasePages: diseases.length,
      withMedicines: 0,
      withTrials: 0,
      activeTrials: 0,
      trialsByPhase: { 1: 0, 2: 0, 3: 0 },
      newMedicines12m: 0,
      ...totals,
    },
    recentApprovals: [],
    ...overrides,
    diseases,
  };
};

/** Sample data: no figure known. */
const sampleDataset = (overrides: Record<string, any> = {}) =>
  dataset({
    sample: true,
    totals: { withMedicines: null, withTrials: null, activeTrials: null, trialsByPhase: null, newMedicines12m: null },
    recentApprovals: null,
    diseases: [disease({ trials: null, medicines: null })],
    ...overrides,
  });

test('the committed sample fixture is valid', () => {
  const fixture = JSON.parse(readFileSync('site/src/fixtures/dataset.sample.json', 'utf8'));
  assert.deepEqual(validateDataset(fixture), []);
});

test('a complete pipeline-style dataset is valid, including diseases with no trials or medicines', () => {
  assert.deepEqual(validateDataset(dataset({ diseases: [disease({ trials, medicines })] })), []);
  assert.deepEqual(validateDataset(dataset()), []);
  assert.deepEqual(validateDataset(sampleDataset()), []);
});

test('every disease and curated entry needs a source', () => {
  assert.match(validateDataset(dataset({ diseases: [disease({ sources: [] })] })).join(), /at least one source/);
  const curated = { summary: 's', ladder: 4, reason: 'r', sources: [{ label: 'x', url: 'http://a' }] };
  assert.match(validateDataset(dataset({ diseases: [disease({ curated })] })).join(), /https URL/);
});

test('sample data may not show trial counts, medicines, totals or approvals', () => {
  assert.match(validateDataset(sampleDataset({ diseases: [disease({ trials, medicines: null })] })).join(), /trials must be null in sample data/);
  assert.match(validateDataset(sampleDataset({ diseases: [disease({ trials: null, medicines })] })).join(), /medicines must be null in sample data/);
  assert.match(validateDataset(sampleDataset({ totals: { withTrials: 0 } })).join(), /totals.withTrials must be null in sample data/);
  assert.match(validateDataset(sampleDataset({ recentApprovals: [] })).join(), /recentApprovals must be null in sample data/);
});

test('pipeline output must know every figure: null would mean "not known"', () => {
  assert.match(validateDataset(dataset({ diseases: [disease({ trials: null })] })).join(), /trials must be known in pipeline output/);
  assert.match(validateDataset(dataset({ diseases: [disease({ medicines: null })] })).join(), /medicines must be known in pipeline output/);
  assert.match(validateDataset(dataset({ totals: { activeTrials: null } })).join(), /totals.activeTrials must be known/);
  assert.match(validateDataset(dataset({ recentApprovals: null })).join(), /recentApprovals must be known/);
});

test('rejects bad IDs, slugs, duplicates, trial fields and ladder levels', () => {
  const errors = validateDataset(
    dataset({
      diseases: [
        disease({ id: 'X:1', slug: 'Bad Slug' }),
        disease(),
        disease(),
        disease({ slug: 'z', curated: { summary: 's', ladder: 6, reason: 'r', sources: [{ label: 'a', url: 'https://a' }] } }),
        disease({ slug: 'y', trials: { ...trials, list: [{ nct: 'nope' }] } }),
        disease({ slug: 'x', trials: { ...trials, list: [{ ...trials.list[0], phase: 4 }] } }),
        disease({ slug: 'w', trials: { ...trials, direct: 2 } }),
      ],
    }),
  ).join();
  assert.match(errors, /Mondo ID/);
  assert.match(errors, /lowercase/);
  assert.match(errors, /duplicate slug/);
  assert.match(errors, /ladder must be 0 to 5/);
  assert.match(errors, /NCT number/);
  assert.match(errors, /listed trial NCT01234567 needs/);
  assert.match(errors, /no larger than the total/);
});

test('links must lead to a disease that has a page', () => {
  const parent = disease({ id: 'MONDO:0000002', slug: 'parent', narrower: [{ slug: 'example-disease', name: 'Example' }] });
  assert.deepEqual(validateDataset(dataset({ diseases: [disease(), parent] })), []);
  const dangling = disease({ broader: [{ slug: 'missing', name: 'Missing' }] });
  assert.match(validateDataset(dataset({ diseases: [dangling] })).join(), /broader links to "missing", which has no page/);
  const approval = {
    name: 'X',
    substance: 'x',
    date: '2026-01-01',
    newSubstance: true,
    orphan: false,
    advancedTherapy: false,
    conditional: false,
    url: 'https://ema.europa.eu/x',
    areas: ['Area'],
    diseases: [{ slug: 'missing', name: 'Missing' }],
  };
  assert.match(validateDataset(dataset({ recentApprovals: [approval] })).join(), /approval links to "missing"/);
});

test('the page count in the totals matches the diseases', () => {
  assert.match(validateDataset(dataset({ totals: { diseasePages: 2 } })).join(), /diseasePages must equal/);
});

test('search rows must lead to pages and cover every page', () => {
  const data = dataset({ diseases: [disease(), disease({ id: 'MONDO:0000002', slug: 'other' })] }) as unknown as Dataset;
  const rows: SearchRow[] = [
    ['Example', 'example-disease', 1, [], null],
    ['Narrower example', null, 0, ['Synonym'], 0],
    ['Other', 'other', 0, [], null],
  ];
  assert.deepEqual(validateSearch(rows, data), []);
  const errors = validateSearch(
    [
      ['Example', 'example-disease', 3, [], null],
      ['Narrower example', null, 0, [], 1],
      ['Ghost', 'ghost', 0, [], null],
    ],
    data,
  ).join();
  assert.match(errors, /status must be 0, 1 or 2/);
  assert.match(errors, /via must point to a row with a page/);
  assert.match(errors, /"ghost" has no page/);
  assert.match(errors, /"other" has no search row/);
});

test('sample search rows have no status, because sample figures are not known', () => {
  const data = sampleDataset() as unknown as Dataset;
  assert.deepEqual(validateSearch([['Example', 'example-disease', null, [], null]], data), []);
  assert.match(validateSearch([['Example', 'example-disease', 0, [], null]], data).join(), /status must be null in sample data/);
});
