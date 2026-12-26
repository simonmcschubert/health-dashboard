import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeStudy, timelineStudy, type Trial } from './ctgov.ts';
import { parseEma } from './ema.ts';
import { readHistory, writeHistory } from './history.ts';
import { joinData, type CuratedEntry } from './join.ts';
import { parseMeshAscii } from './mesh.ts';
import { humanDiseases, parseObo } from './mondo.ts';
import { EMA, MESH, OBO, study } from './test-fixtures.ts';
import { validateDataset, validateSearch } from '../../contract/validate.ts';

const curated: CuratedEntry[] = [
  {
    id: 'MONDO:0005231',
    treatment: 'Antivirals cure most people.',
    prevention: 'Screening donated blood reduces risk.',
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
    usApprovals: { asOf: '2026-11-07', applications: [] },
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
  assert.equal(hcv.curated!.treatment, curated[0].treatment);
  assert.equal(hcv.curated!.prevention, curated[0].prevention);
  assert.equal(chronic.curated, null);
  assert.deepEqual(hcv.narrower, [{ slug: 'chronic-hepatitis-c-virus-infection', name: 'Chronic hepatitis C virus infection' }]);
  assert.deepEqual(validateDataset(dataset), []);
});

test('Breast Neoplasms records appear separately on Breast cancer without changing figures or search status', () => {
  const [base] = humanDiseases(parseObo(OBO));
  const breast = { ...base, id: 'MONDO:0021100', name: 'breast neoplasm', meshEquivalent: ['D001943'] };
  const cancer = { ...base, id: 'MONDO:0007254', name: 'breast cancer', parents: [breast.id] };
  const mesh = parseMeshAscii('MH = Breast Neoplasms\nENTRY = Breast Cancer|T191|NON|NRW\nUI = D001943');
  const url = 'https://www.ema.europa.eu/en/medicines/human/EPAR/herceptin';
  const medicine = { ...parseEma(EMA)[0], name: 'Herceptin', substance: 'trastuzumab', areas: ['Breast Neoplasms'], url };
  const trial = { ...normalizeStudy(study())!, conditions: [cancer.name], meshIds: ['D001943'] };
  const { dataset, search } = run({
    diseases: [breast, cancer],
    mesh,
    medicines: [medicine],
    trials: [trial, { ...trial, nct: 'NCT00000004', meshIds: [] }],
    curated: [],
  });
  const page = dataset.diseases.find((d) => d.slug === 'breast-cancer')!;
  assert.deepEqual(page.medicines, []);
  assert.equal(page.trials!.total, 1);
  assert.equal(page.trials!.direct, 1);
  assert.equal(search.find((row) => row[1] === page.slug)![2], 1);
  assert.deepEqual(page.broader, [{
    slug: 'breast-neoplasm',
    name: 'Breast neoplasm',
    relatedMedicines: { count: 1, examples: [{ label: 'Herceptin', url }] },
    relatedTrials: { count: 1, examples: [{ label: trial.nct, url: `https://clinicaltrials.gov/study/${trial.nct}` }] },
  }]);
  assert.deepEqual(validateDataset(dataset), []);
});

test('only direct parent matches count, once across parents and never if already counted through a subtype', () => {
  const [broad, specific, subtype] = humanDiseases(parseObo(OBO));
  const other = { ...broad, id: 'MONDO:0000101', name: 'another parent' };
  const sibling = { ...broad, id: 'MONDO:0000102', name: 'sibling', parents: [broad.id] };
  const [medicine] = parseEma(EMA);
  const both = [broad.name, other.name];
  const trial = { ...normalizeStudy(study())!, conditions: both, meshIds: [] };
  const { dataset } = run({
    diseases: [broad, other, sibling, { ...specific, parents: [broad.id, other.id] }, subtype],
    medicines: [
      medicine,
      { ...medicine, name: 'Same group', substance: 'velpatasvir;sofosbuvir', areas: both },
      { ...medicine, name: 'Sibling only', substance: 'sibling', areas: [sibling.name] },
      { ...medicine, name: 'Shared', substance: 'shared', areas: both },
    ],
    trials: [
      trial,
      { ...trial, nct: 'NCT00000002', conditions: [...both, subtype.name] },
      { ...trial, nct: 'NCT00000003', conditions: [sibling.name] },
    ],
    trialListSize: 0,
  });
  const page = dataset.diseases.find((d) => d.id === specific.id)!;
  assert.equal(page.trials!.total, 1);
  assert.deepEqual(page.trials!.list, []);
  assert.equal(page.medicines!.length, 1);
  const [first, second] = page.broader;
  assert.equal(first.relatedMedicines!.count, 1);
  assert.equal(first.relatedMedicines!.examples[0].label, 'Shared');
  assert.equal(first.relatedTrials!.count, 1);
  assert.equal(first.relatedTrials!.examples[0].label, trial.nct);
  assert.deepEqual(second, { slug: 'viral-hepatitis', name: 'Viral hepatitis' });
});

test('a disease page without matches says so with zero and an empty list, not null', () => {
  // Hepatitis C keeps its page through the curated entry alone.
  const { dataset, search } = run({ trials: [], medicines: [] });
  const hcv = dataset.diseases.find((d) => d.id === 'MONDO:0005231')!;
  assert.equal(hcv.trials!.total, 0);
  assert.deepEqual(hcv.trials!.list, []);
  assert.deepEqual(hcv.medicines, []);
  assert.ok(hcv.sources.some((s) => s.url === 'https://clinicaltrials.gov/'));
  assert.ok(hcv.sources.some((s) => s.url === 'https://www.ema.europa.eu/en/medicines/download-medicine-data'));
  assert.equal(hcv.curated!.treatment, curated[0].treatment);
  assert.equal(hcv.curated!.prevention, curated[0].prevention);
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

test('every synonym shown on a disease page is searchable, including long names', () => {
  const diseases = humanDiseases(parseObo(OBO));
  const names = ['First', 'Second', 'Third', 'A long name of a disease that exceeds fifty characters', 'Fifth'];
  diseases.find((d) => d.id === 'MONDO:0005231')!.exactSynonyms = names;
  const { dataset, search } = run({ diseases });
  const page = dataset.diseases.find((d) => d.id === 'MONDO:0005231')!;
  assert.deepEqual(page.synonyms, names);
  const row = search.find((r) => r[1] === page.slug)!;
  for (const synonym of names) assert.ok(row[3].includes(synonym), synonym);
});

test('common abbreviations and alternate names are search terms only', () => {
  const cases = [
    ['MONDO:0004976', 'amyotrophic lateral sclerosis', 'ALS', "Lou Gehrig's disease"],
    ['MONDO:0005002', 'chronic obstructive pulmonary disease', 'COPD'],
    ['MONDO:0005146', 'post-traumatic stress disorder', 'PTSD', 'posttraumatic stress disorder'],
    ['MONDO:0005301', 'multiple sclerosis', 'MS'],
    ['MONDO:0005404', 'myalgic encephalomeyelitis/chronic fatigue syndrome', 'ME/CFS', 'myalgic encephalomyelitis'],
    ['MONDO:0007743', 'attention deficit-hyperactivity disorder', 'ADHD', 'attention-deficit/hyperactivity disorder'],
    ['MONDO:0008487', 'polycystic ovary syndrome', 'PCOS', 'polycystic ovarian syndrome'],
    ['MONDO:0018076', 'tuberculosis', 'TB'],
  ];
  const base = parseObo(OBO).terms.get('MONDO:0000100')!;
  const diseases = cases.map(([id, name]) => ({ ...base, id, name, exactSynonyms: ['first name', 'second name'] }));
  const abbreviations = cases.map(([, , abbreviation]) => abbreviation);
  const { search, report } = run({
    diseases,
    curated: [],
    trials: [{ ...normalizeStudy(study())!, meshIds: [], conditions: abbreviations }],
    medicines: [{ ...parseEma(EMA)[0], areas: abbreviations }],
  });
  assert.equal(report.trialsMatched, 0);
  assert.equal(report.medicinesMatched, 0);
  for (const [, name, ...aliases] of cases) {
    const row = search.find(([label]) => label.toLowerCase() === name)!;
    for (const term of ['first name', 'second name', ...aliases]) assert.ok(row[3].includes(term), term);
  }
  assert.ok(!search.some((row) => row[3].includes('COLD')));
});

test('lists new medicines from the last 12 months only', () => {
  assert.equal(run().dataset.recentApprovals!.length, 0); // Epclusa is from 2016
  const { dataset } = run({ today: '2016-12-01' });
  assert.equal(dataset.recentApprovals![0].name, 'Epclusa');
  assert.equal(dataset.recentApprovals![0].newSubstance, true);
  assert.deepEqual(dataset.recentApprovals![0].diseases.map((d) => d.slug), ['chronic-hepatitis-c-virus-infection']);
});

test('a substance first seen in a combination is only new on its first approval date', () => {
  const [base] = parseEma(EMA);
  const earlier = { ...base, substance: 'A monohydrate; B', authorisedOn: '2010-01-01', authorised: false };
  for (const [substance, expected] of [['A', false], ['B;A', false], ['A;C', true], ['', false]] as const) {
    const { dataset } = run({ today: '2016-12-01', medicines: [earlier, { ...base, substance }] });
    assert.equal(dataset.recentApprovals![0].newSubstance, expected, substance);
  }
});

test('one group for repeated forms of a substance, with the source of its orphan designation', () => {
  const [base] = parseEma(EMA);
  const first = { ...base, substance: 'X; X monohydrate' };
  const other = {
    ...base, name: 'Other', product: 'EMEA/H/C/000002', substance: 'X', authorisedOn: '2020-01-01',
    orphan: true, url: 'https://www.ema.europa.eu/en/medicines/human/EPAR/other',
  };
  const { dataset } = run({ medicines: [first, other] });
  const groups = dataset.diseases.find((d) => d.id === 'MONDO:0005354')!.medicines!;
  assert.equal(groups.length, 1);
  assert.equal(groups[0].url, first.url);
  assert.deepEqual(groups[0].orphanSource, { label: other.name, url: other.url });
  assert.deepEqual(validateDataset(dataset), []);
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

test('the timeline uses all matches before limits, deduplicates roll-ups and reserves space for each kind', () => {
  const studies = Array.from({ length: 30 }, (_, i) => ({
    nct: 'NCT' + String(i).padStart(8, '0'),
    title: 'Study ' + i,
    meshIds: ['D006526', 'D019698'],
    conditions: [],
    registration: '2025-04-' + String(i + 1).padStart(2, '0'),
  }));
  const trials = studies.map((s) => ({ ...normalizeStudy(study())!, ...s }));
  const { dataset, history } = run({ trials, timelineStudies: studies });
  const page = dataset.diseases.find((d) => d.id === 'MONDO:0005231')!;
  assert.equal(page.trials!.list.length, 25);
  assert.ok(!page.trials!.list.some((t) => t.nct === studies[29].nct));
  assert.deepEqual(page.timeline!.map((e) => e.title), ['Study 29', 'Study 28', 'Study 27', 'Epclusa']);
  assert.equal(history.observations.length, 31);
  assert.deepEqual(validateDataset(dataset), []);
});

test('a later snapshot keeps earlier events, adds posted results and never infers an outcome from absence', () => {
  const first = timelineStudy(study({ statusModule: {
    startDateStruct: { type: 'ACTUAL', date: '2025-03' },
    studyFirstPostDateStruct: { type: 'ACTUAL', date: '2025-01-03' },
  } }));
  const baseline = run({ timelineStudies: [first] }).history;
  const previous = readHistory(writeHistory(baseline), '2026-11-08');
  const absent = run({ previous, today: '2026-11-08', trials: [], medicines: [] });
  assert.deepEqual(absent.history.observations, baseline.observations);
  const completed = {
    ...study({ statusModule: {
      overallStatus: 'COMPLETED',
      startDateStruct: { type: 'ACTUAL', date: '2025-03-02' },
      resultsFirstPostDateStruct: { type: 'ACTUAL', date: '2026-10-01' },
    } }),
    hasResults: true,
  };
  assert.equal(normalizeStudy(completed), null);
  const input = { today: '2026-11-09', trials: [], medicines: [], timelineStudies: [timelineStudy(completed)] };
  const { dataset, history } = run({ ...input, previous: absent.history });
  assert.equal(dataset.totals.activeTrials, 0);
  assert.deepEqual(dataset.diseases[0].medicines, []);
  assert.deepEqual(dataset.diseases[0].timeline!.map((e) => [e.kind, e.date, e.firstSeen]), [
    ['results', '2026-10-01', '2026-11-09'],
    ['start', '2025-03-02', '2026-11-07'],
    ['registration', '2025-01-03', '2026-11-07'],
    ['approval', '2016-07-06', '2026-11-07'],
  ]);
  assert.deepEqual(run({ ...input, previous: history }).history, history);
  assert.deepEqual(validateDataset(dataset), []);
});

test('an unreadable or newer snapshot must not silently become a new baseline', () => {
  const text = writeHistory(run().history);
  assert.throws(() => readHistory(text.split('\n')[0], '2026-11-07'), /Invalid timeline snapshot/);
  assert.throws(() => readHistory(text.replace('"versions":', '"missing":'), '2026-11-07'), /Invalid timeline snapshot/);
  assert.throws(() => readHistory(text, '2026-11-06'), /newer/);
  assert.throws(() => readHistory(text.replace('2016-07-06', '2016-02-30'), '2026-11-07'), /Invalid or duplicate/);
});

test('a corrected study retracts invalid milestones without erasing their first observation', () => {
  const reported = timelineStudy({
    ...study({ statusModule: {
      startDateStruct: { type: 'ACTUAL', date: '2025-01-02' },
      resultsFirstPostDateStruct: { type: 'ACTUAL', date: '2026-03-01' },
    } }),
    hasResults: true,
  });
  const first = run({ timelineStudies: [reported] });
  const corrected = timelineStudy({
    ...study({ statusModule: { startDateStruct: { type: 'ESTIMATED', date: '2025-01-02' } } }),
    hasResults: false,
  });
  const second = run({ previous: first.history, timelineStudies: [corrected], today: '2026-11-08' });
  assert.ok(second.dataset.diseases.every((d) => d.timeline!.every((e) => e.kind === 'approval')));
  const previous = readHistory(writeHistory(second.history), '2026-11-09');
  const absent = run({ previous, today: '2026-11-09' });
  assert.ok(absent.dataset.diseases.every((d) => d.timeline!.every((e) => e.kind === 'approval')));
  const confirmed = run({ previous, timelineStudies: [reported], today: '2026-11-10' });
  assert.deepEqual(confirmed.history.observations, first.history.observations);
});

test('corrected records with no disease match disappear from the old timeline and its parents', () => {
  const reported = { ...timelineStudy(study()), registration: '2025-01-02', start: '2025-02-01' };
  const first = run({ timelineStudies: [reported] });
  const corrected = run({
    previous: first.history,
    today: '2026-11-08',
    timelineStudies: [{ ...reported, meshIds: [], conditions: ['Other'], start: undefined }],
    medicines: [{ ...parseEma(EMA)[0], areas: ['Other'] }],
  });
  assert.equal(first.history.observations.length, 3);
  assert.ok(corrected.dataset.diseases.every((d) => d.timeline!.length === 0));
  const previous = readHistory(writeHistory(corrected.history), '2026-11-09');
  const confirmed = run({ previous, today: '2026-11-09', timelineStudies: [reported] });
  assert.deepEqual(confirmed.history.observations, first.history.observations);
});
