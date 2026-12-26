import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Dataset, SearchRow } from './types.ts';
import { validateDataset, validateSearch } from './validate.ts';
import globalBurden2023 from '../pipeline/global-burden-2023.json' with { type: 'json' };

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
      startType: 'unknown',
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
const emaUrl = 'https://www.ema.europa.eu/en/medicines/human/EPAR/x';
const medicines = [{ substance: 'x', names: ['X'], firstAuthorised: '2020-01-01', orphan: false, advancedTherapy: false, url: emaUrl }];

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
  timeline: [],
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
    germanBurden2017: [{ rkiId: 1, cause: 'Example', dalys: 3, lower: 2, upper: 4 }],
    globalBurden2023,
    recentApprovals: [],
    usApprovals: { asOf: '2026-11-07', applications: [] },
    ...overrides,
    diseases,
  };
};

/** Sample data: no figure known. */
const sampleDataset = (overrides: Record<string, any> = {}) =>
  dataset({
    sample: true,
    totals: { withMedicines: null, withTrials: null, activeTrials: null, trialsByPhase: null, newMedicines12m: null },
    germanBurden2017: null,
    globalBurden2023: null,
    recentApprovals: null,
    usApprovals: null,
    diseases: [disease({ trials: null, medicines: null, timeline: null })],
    ...overrides,
  });

test('the sample keeps the reviewed assessments and their sources together', () => {
  const fixture = JSON.parse(readFileSync('site/src/fixtures/dataset.sample.json', 'utf8'));
  assert.deepEqual(validateDataset(fixture), []);
  const entries = JSON.parse(readFileSync('pipeline/curated.json', 'utf8'));
  for (const { id, ...review } of entries) {
    const page = fixture.diseases.find((d: { id: string }) => d.id === id);
    assert.deepEqual(page?.curated, review, id);
  }
  const polio = entries.find((d: { id: string }) => d.id === 'MONDO:0017373');
  assert.match(polio.treatment, /no cure/i);
  assert.match(polio.prevention, /vaccin/i);
  const hepatitisC = entries.find((d: { id: string }) => d.id === 'MONDO:0005231');
  assert.match(hepatitisC.treatment, /more than 95% of people treated with direct-acting antivirals/i);
});

test('a complete pipeline-style dataset is valid, including diseases with no trials or medicines', () => {
  assert.deepEqual(validateDataset(dataset({ diseases: [disease({ trials, medicines })] })), []);
  assert.deepEqual(validateDataset(dataset()), []);
  assert.deepEqual(validateDataset(sampleDataset()), []);
});

test('US approvals need a dated source and unique applications in the last 365 days, newest first', () => {
  const row = { application: 'NDA211000', date: '2026-10-10', names: [], sponsor: 'Example' };
  const feed = { asOf: '2026-11-06', applications: [row] };
  const errors = (usApprovals: unknown) => validateDataset(dataset({ usApprovals })).join();
  assert.equal(errors(feed), '');
  assert.match(validateDataset(sampleDataset({ usApprovals: feed })).join(), /usApprovals must be null/);
  assert.match(errors(null), /must be known/);
  assert.match(errors({ ...feed, asOf: '2026-02-29' }), /source date/);
  for (const other of [row, { ...row, application: 'ANDA123456' }, { ...row, application: 'NDA222222', date: '2026-10-11' },
    { ...row, application: 'BLA123456', date: '2025-11-07' }]) {
    assert.match(errors({ ...feed, applications: [row, other] }), /US approval/);
  }
});

test('requires complete WHO rankings with totals, shares and rates in pipeline data only', () => {
  const errors = (globalBurden2023: unknown) => validateDataset(dataset({ globalBurden2023 })).join();
  assert.equal(errors(globalBurden2023), '');
  assert.match(validateDataset(sampleDataset({ globalBurden2023 })).join(), /globalBurden2023 must be null/);
  assert.match(errors(null), /must be known/);
  assert.match(errors(globalBurden2023.slice(1)), /WHO/);
  const [global, ...regions] = globalBurden2023;
  const [total, first, second, ...rest] = global.rows;
  assert.equal(first.cause, 'Ischaemic heart disease');
  assert.equal(first.dalysThousands, 212040.176978808);
  assert.equal(regions.at(-1)!.rows[1].cause, 'Stroke');
  for (const rows of [
    global.rows.slice(1),
    [total, second, first, ...rest],
    [total, first, first, ...rest],
    [total, { ...first, share: 99 }, second, ...rest],
    [total, { ...first, per100k: -1 }, second, ...rest],
  ]) {
    assert.match(errors([{ region: 'Global', rows }, ...regions]), /WHO/);
  }
});

test('requires a valid burden ranking only in pipeline data', () => {
  const row = { rkiId: 2, cause: 'Example', dalys: 3, lower: 2, upper: 4 };
  const errors = (germanBurden2017: unknown) => validateDataset(dataset({ germanBurden2017 })).join();
  assert.match(validateDataset(sampleDataset({ germanBurden2017: [row] })).join(), /must be null/);
  assert.match(errors(null), /must be known/);
  assert.match(errors([]), /non-empty ranking/);
  assert.match(errors([row, row]), /unique RKI ID/);
  assert.match(errors([{ ...row, dalys: null }]), /uncertainty interval/);
  assert.match(errors([{ ...row, lower: 4 }]), /uncertainty interval/);
  assert.match(errors([row, { ...row, rkiId: 3, dalys: 4 }]), /descending/);
  assert.match(errors([{ ...row, diseaseSlug: 'missing' }]), /missing page/);
});

test('every disease and curated entry needs a source', () => {
  assert.match(validateDataset(dataset({ diseases: [disease({ sources: [] })] })).join(), /at least one source/);
  for (const url of ['http://a', 'https://', 'https://user@other.example/', 'https://bad host/']) {
    const curated = { treatment: 't', prevention: 'p', sources: [{ label: 'x', url }] };
    assert.match(validateDataset(dataset({ diseases: [disease({ curated })] })).join(), /https URL/);
  }
});

test('medicine links in the dataset must lead to the EMA', () => {
  const check = (url: string) => {
    const page = disease({
      medicines: [{ ...medicines[0], url }],
      timeline: [{ kind: 'approval', date: '2026-01-01', firstSeen: '2026-11-07', title: 'X', product: 'EMEA/H/C/1', url }],
    });
    const approval = {
      name: 'X', substance: 'x', date: '2026-01-01', newSubstance: true, orphan: false,
      advancedTherapy: false, conditional: false, areas: [], diseases: [], url,
    };
    return validateDataset(dataset({ diseases: [page], recentApprovals: [approval] }));
  };
  assert.deepEqual(check(emaUrl), []);
  for (const url of ['https://www.ema.europa.eu.example/', 'https://www.ema.europa.eu@other.example/', 'https://www.ema.europa.eu:8443/']) {
    assert.match(check(url).join(), /medicine.*EMA URL.*timeline.*recentApprovals.*EMA URL/);
  }
});

test('a separate orphan designation source must also link to the EMA', () => {
  const check = (url: string) => {
    const medicine = { ...medicines[0], orphan: true, orphanSource: { label: 'Y', url } };
    return validateDataset(dataset({ diseases: [disease({ medicines: [medicine] })] }));
  };
  assert.deepEqual(check(emaUrl), []);
  assert.match(check('https://other.example/').join(), /medicine.*EMA URL/);
});

test('related examples must link to their respective registries', () => {
  const parent = { slug: 'parent', name: 'Parent' };
  const examples = (url: string) => ({ count: 1, examples: [{ label: 'X', url }] });
  const check = (ema: string, registry: string) => {
    const broader = [{ ...parent, relatedMedicines: examples(ema), relatedTrials: examples(registry) }];
    return validateDataset(dataset({ diseases: [disease(parent), disease({ broader })] }));
  };
  const trial = 'https://clinicaltrials.gov/study/NCT01234567';
  assert.deepEqual(check(emaUrl, trial), []);
  assert.match(check(trial, emaUrl).join(), /relatedMedicines.*EMA.*relatedTrials.*ClinicalTrials/);
});

test('each assessment needs text or an explicit gap in the reviewed evidence', () => {
  const check = (fields: object) => validateDataset(dataset({
    diseases: [disease({ curated: { sources: disease().sources, ...fields } })],
  }));
  assert.deepEqual(check({ treatment: 't', prevention: null }), []);
  assert.deepEqual(check({ treatment: null, prevention: 'p' }), []);
  assert.match(check({ treatment: 't' }).join(), /prevention/);
  assert.match(check({ treatment: 4, prevention: ' ' }).join(), /treatment.*prevention/);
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

test('rejects bad IDs, slugs, duplicates and trial fields', () => {
  const errors = validateDataset(
    dataset({
      diseases: [
        disease({ id: 'X:1', slug: 'Bad Slug' }),
        disease(),
        disease(),
        disease({ slug: 'y', trials: { ...trials, list: [{ nct: 'nope' }] } }),
        disease({ slug: 'x', trials: { ...trials, list: [{ ...trials.list[0], phase: 4 }] } }),
        disease({ slug: 'w', trials: { ...trials, direct: 2 } }),
      ],
    }),
  ).join();
  assert.match(errors, /Mondo ID/);
  assert.match(errors, /lowercase/);
  assert.match(errors, /duplicate slug/);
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
    url: emaUrl,
    areas: ['Area'],
    diseases: [{ slug: 'missing', name: 'Missing' }],
  };
  assert.match(validateDataset(dataset({ recentApprovals: [approval] })).join(), /approval links to "missing"/);
});

test('the page count in the totals matches the diseases', () => {
  assert.match(validateDataset(dataset({ totals: { diseasePages: 2 } })).join(), /diseasePages must equal/);
});

test('related evidence needs a count and linked examples and cannot appear in the sample', () => {
  const parent = { slug: 'parent', name: 'Parent' };
  const examples = [{ label: 'X', url: emaUrl }];
  const related = { ...parent, relatedMedicines: { count: 0, examples }, relatedTrials: { count: 1, examples: [] } };
  const errors = validateDataset(dataset({ diseases: [disease(parent), disease({ broader: [related] })] })).join();
  assert.match(errors, /relatedMedicines needs a positive count/);
  assert.match(errors, /relatedTrials needs at least one source/);
  const unknown = { trials: null, medicines: null };
  const broader = [{ ...parent, relatedMedicines: { count: 1, examples } }];
  const sample = sampleDataset({ diseases: [disease({ ...parent, ...unknown }), disease({ broader, ...unknown })] });
  assert.match(validateDataset(sample).join(), /relatedMedicines must be absent in sample data/);
});

test('search rows must lead to pages and cover every page', () => {
  const data = dataset({
    totals: { humanDiseases: 3 },
    diseases: [disease({ trials }), disease({ id: 'MONDO:0000002', name: 'Other', slug: 'other' })],
  }) as unknown as Dataset;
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

test('rejects a partial search index or one that disagrees with the published pages', () => {
  const data = dataset({ totals: { humanDiseases: 2 }, diseases: [disease({ trials, medicines })] }) as unknown as Dataset;
  const page: SearchRow = ['Example', 'example-disease', 2, [], null];
  const related: SearchRow = ['Narrower example', null, 0, [], 0];
  assert.deepEqual(validateSearch([page, related], data), []);
  assert.match(validateSearch([page], data).join(), /humanDiseases/);
  assert.match(validateSearch([page, page], data).join(), /duplicate slug/);
  assert.match(validateSearch([['Old name', page[1], 2, [], null], related], data).join(), /name.*page/);
  assert.match(validateSearch([['Example', page[1], 1, [], null], related], data).join(), /status.*page/);
});

test('sample search rows have no status, because sample figures are not known', () => {
  const data = sampleDataset() as unknown as Dataset;
  assert.deepEqual(validateSearch([['Example', 'example-disease', null, [], null]], data), []);
  assert.match(validateSearch([['Example', 'example-disease', 0, [], null]], data).join(), /status must be null in sample data/);
});

test('timeline events have a named source, real dates, a unique identity and newest-first ordering', () => {
  const event = { kind: 'results', title: 'Study', date: '2026-01-01', firstSeen: '2026-11-07', nct: 'NCT12345678' };
  const check = (timeline: unknown) => validateDataset(dataset({ diseases: [disease({ timeline })] }));
  assert.deepEqual(check([event]), []);
  for (const invalid of [
    null, [event, event], [{ ...event, nct: '' }], [{ ...event, firstSeen: '2026-11-08' }],
    [{ ...event, date: '2025-02-29' }], [{ ...event, date: '2025-03' }], [{ ...event, kind: 'approval' }],
    [event, { ...event, kind: 'start', date: '2026-02' }],
  ]) assert.match(check(invalid).join(), /timeline/);
  assert.match(validateDataset(sampleDataset({ diseases: [disease({ trials: null, medicines: null })] })).join(), /timeline must be null/);
});
