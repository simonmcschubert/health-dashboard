import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeStudy, type Trial } from './ctgov.ts';
import { parseEma } from './ema.ts';
import { joinData, type CuratedEntry } from './join.ts';
import { parseMeshAscii } from './mesh.ts';
import { humanDiseases, parseObo } from './mondo.ts';
import { EMA, MESH, OBO, study } from './test-fixtures.ts';
import { validateDataset, validateSearch } from '../../contract/validate.ts';

const curated: CuratedEntry[] = [
  {
    id: 'MONDO:0005231',
    summary: 'Curable.',
    ladder: 4,
    reason: 'Antivirals cure most people.',
    sources: [{ label: 'WHO', url: 'https://www.who.int/' }],
  },
];

function run(overrides: Partial<Parameters<typeof joinData>[0]> = {}) {
  const trial = normalizeStudy(study()) as Trial;
  const chronicTrial = normalizeStudy(
    study({ identificationModule: { nctId: 'NCT07654321', briefTitle: 'Chronic' }, designModule: { phases: ['PHASE3'] } }),
  ) as Trial;
  chronicTrial.meshIds = ['D019698'];
  return joinData({
    diseases: humanDiseases(parseObo(OBO)),
    mesh: parseMeshAscii(MESH),
    medicines: parseEma(EMA),
    trials: [trial, chronicTrial],
    curated,
    today: '2026-11-07',
    versions: { mondo: '2026-11-03', clinicalTrials: null, ema: null, mesh: '2025' },
    maxPages: 100,
    ...overrides,
  });
}

test('matches trials and medicines to diseases and rolls narrower forms up', () => {
  const { dataset, report } = run();
  const hcv = dataset.diseases.find((d) => d.id === 'MONDO:0005231')!;
  const chronic = dataset.diseases.find((d) => d.id === 'MONDO:0005354')!;
  assert.equal(report.trialsMatched, 2);
  assert.equal(chronic.trials!.total, 1);
  assert.equal(chronic.medicines![0].names[0], 'Epclusa');
  // The parent includes its narrower form: both trials and the medicine.
  assert.equal(hcv.trials!.total, 2);
  assert.equal(hcv.trials!.direct, 1);
  assert.deepEqual(hcv.trials!.directByPhase, { 1: 0, 2: 1, 3: 0 });
  assert.deepEqual(hcv.trials!.byPhase, { 1: 0, 2: 1, 3: 1 });
  assert.equal(hcv.trials!.list[0].phase, 3);
  assert.equal(hcv.medicines![0].substance, 'sofosbuvir;velpatasvir');
  assert.equal(hcv.curated!.ladder, 4);
  assert.deepEqual(hcv.narrower, [{ slug: 'chronic-hepatitis-c-virus-infection', name: 'Chronic hepatitis C virus infection' }]);
  assert.deepEqual(validateDataset(dataset), []);
});

test('a disease page without matches says so with zero and an empty list, not null', () => {
  // Hepatitis C keeps its page through the curated entry alone.
  const { dataset, search } = run({ trials: [], medicines: [] });
  const hcv = dataset.diseases.find((d) => d.id === 'MONDO:0005231')!;
  assert.equal(hcv.trials!.total, 0);
  assert.deepEqual(hcv.trials!.list, []);
  assert.deepEqual(hcv.medicines, []);
  assert.ok(hcv.sources.some((s) => s.url === 'https://www.ema.europa.eu/en/medicines/download-medicine-data'));
  assert.deepEqual(validateDataset(dataset), []);
  assert.deepEqual(validateSearch(search, dataset), []);
});

test('totals count diseases with their own data, not rolled-up parents', () => {
  const { dataset } = run();
  assert.equal(dataset.totals.humanDiseases, 3);
  assert.equal(dataset.totals.withTrials, 2);
  assert.equal(dataset.totals.withMedicines, 1);
  assert.equal(dataset.totals.activeTrials, 2);
  assert.deepEqual(dataset.totals.trialsByPhase, { 1: 0, 2: 1, 3: 1 });
});

test('search covers every disease and points page-less ones to the nearest page', () => {
  const { dataset, search } = run({ maxPages: 1, curated: [] });
  assert.deepEqual(validateSearch(search, dataset), []);
  assert.equal(search.length, 3);
  const withPage = search.filter((row) => row[1] !== null);
  assert.equal(withPage.length, 1);
  for (const row of search.filter((r) => r[1] === null && r[4] !== null)) {
    assert.ok(search[row[4]!][1], 'via must point to a row with a page');
  }
});

test('lists new medicines from the last 12 months only', () => {
  assert.equal(run().dataset.recentApprovals!.length, 0); // Epclusa is from 2016
  const { dataset } = run({ today: '2016-12-01' });
  assert.equal(dataset.recentApprovals![0].name, 'Epclusa');
  assert.equal(dataset.recentApprovals![0].newSubstance, true);
  assert.deepEqual(dataset.recentApprovals![0].diseases.map((d) => d.slug), ['chronic-hepatitis-c-virus-infection']);
});

test('a withdrawn earlier medicine with the same substances is history, not a listing', () => {
  const [epclusa] = parseEma(EMA);
  // Same combination authorised earlier, listed in the other order, since withdrawn.
  const predecessor = { ...epclusa, name: 'Predecessor', substance: 'velpatasvir;sofosbuvir', authorisedOn: '2010-01-01', authorised: false };
  const { dataset } = run({ today: '2016-12-01', medicines: [epclusa, predecessor] });
  assert.equal(dataset.recentApprovals!.length, 1);
  assert.equal(dataset.recentApprovals![0].name, 'Epclusa');
  assert.equal(dataset.recentApprovals![0].newSubstance, false);
  const chronic = dataset.diseases.find((d) => d.id === 'MONDO:0005354')!;
  assert.deepEqual(chronic.medicines![0].names, ['Epclusa']);
  assert.equal(chronic.medicines![0].firstAuthorised, '2016-07-06');
});

test('groups medicines with the same substances listed in a different order', () => {
  const [epclusa] = parseEma(EMA);
  const reordered = { ...epclusa, name: 'Second brand', substance: 'velpatasvir;sofosbuvir', authorisedOn: '2020-01-01' };
  const { dataset } = run({ medicines: [epclusa, reordered] });
  const chronic = dataset.diseases.find((d) => d.id === 'MONDO:0005354')!;
  assert.equal(chronic.medicines!.length, 1);
  assert.deepEqual(chronic.medicines![0].names, ['Epclusa', 'Second brand']);
});

test('rejects curated entries for unknown diseases', () => {
  assert.throws(() => run({ curated: [{ ...curated[0], id: 'MONDO:9999999' }] }), /not a human disease/);
});
