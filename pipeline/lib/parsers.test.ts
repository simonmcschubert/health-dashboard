import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchTrials, normalizeStudy, parseTrialCache, phaseLabel, sponsorKind, studiesUrl, timelineStudy } from './ctgov.ts';
import { parseEma } from './ema.ts';
import { parseMeshAscii } from './mesh.ts';
import { humanDiseases, parseObo } from './mondo.ts';
import { EMA, MESH, OBO, study } from './test-fixtures.ts';
import { displayName, emaDate, normalize, slugify, substanceKey, uninvertMeshName } from './text.ts';

test('parses Mondo terms: definition, exact synonyms, MeSH xrefs, parents, rare subset', () => {
  const release = parseObo(OBO);
  assert.equal(release.version, '2026-11-03');
  const hcv = release.terms.get('MONDO:0005231')!;
  assert.equal(hcv.definition, 'A viral infection caused by the "hepatitis C" virus.');
  assert.deepEqual(hcv.exactSynonyms, ['hepatitis C infection']);
  assert.deepEqual(hcv.exactAbbreviations, ['NANBH']);
  assert.deepEqual(hcv.meshEquivalent, ['D006526']);
  assert.deepEqual(hcv.meshOther, ['D999999']);
  assert.deepEqual(hcv.parents, ['MONDO:0000100']);
  assert.equal(release.terms.get('MONDO:0005354')!.rare, true);
  assert.equal(release.terms.has('RO:0002200'), false);
});

test('human diseases are the non-obsolete descendants of the root', () => {
  const ids = humanDiseases(parseObo(OBO)).map((d) => d.id).sort();
  assert.deepEqual(ids, ['MONDO:0000100', 'MONDO:0005231', 'MONDO:0005354']);
});

test('parses MeSH headings and entry terms', () => {
  const mesh = parseMeshAscii(MESH);
  assert.equal(mesh.byName.get('hepatitis c, chronic'), 'D019698');
  assert.equal(mesh.byName.get('chronic hepatitis c'), 'D019698');
  assert.equal(mesh.heading.get('D016553'), 'Purpura, Thrombocytopenic, Idiopathic');
  assert.deepEqual(mesh.names.get('D016553'), [
    'Purpura, Thrombocytopenic, Idiopathic',
    'Idiopathic Thrombocytopenic Purpura',
    'Immune Thrombocytopenia',
  ]);
});

test('rejects unexpected EMA link destinations without silently changing medicine counts', () => {
  const report = (medicine_url: string) => ({ meta: { total_records: 2 }, data: [EMA.data[0], { ...EMA.data[0], medicine_url }] });
  assert.equal(parseEma(report('')).length, 1);
  assert.throws(() => parseEma(report('https://other.example/medicine')), /EMA medicine URL/);
});

test('parses human medicines that ever held an EU authorisation, marking the current ones', () => {
  const medicines = parseEma(EMA);
  assert.equal(medicines.length, 2); // veterinary and undated rows are skipped
  assert.deepEqual(
    medicines.map((m) => [m.name, m.authorised]),
    [
      ['Epclusa', true],
      ['Old', false],
    ],
  );
  assert.deepEqual(medicines[0], {
    name: 'Epclusa',
    product: 'EMEA/H/C/000001',
    substance: 'sofosbuvir;velpatasvir',
    areas: ['Hepatitis C, Chronic'],
    authorisedOn: '2016-07-06',
    generic: false,
    biosimilar: false,
    orphan: false,
    advancedTherapy: false,
    conditional: false,
    url: 'https://www.ema.europa.eu/en/medicines/human/EPAR/epclusa',
    authorised: true,
  });
  assert.throws(() => parseEma({}), /no "data" array/);
});

test('rejects incomplete EMA reports before filtering out non-human and undated records', () => {
  assert.throws(() => parseEma({ ...EMA, data: EMA.data.slice(0, 2) }), /incomplete/i);
  assert.throws(() => parseEma({ data: EMA.data }), /incomplete/i);
  assert.throws(() => parseEma({ data: [], meta: { total_records: 0 } }), /incomplete/i);
  assert.throws(() => parseEma({ data: EMA.data.slice(1), meta: { total_records: 3 } }), /no authorised human/i);
});

test('stops a ClinicalTrials.gov page token cycle even when the pages contain different studies', async (t) => {
  const pages = [
    { dataTimestamp: null },
    { studies: [study()], nextPageToken: 'next' },
    { studies: [study({ identificationModule: { nctId: 'NCT00000002' } })], nextPageToken: 'next' },
  ];
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json(pages.shift() ?? { studies: [study()] }));
  await assert.rejects(fetchTrials('2026-01-01', undefined, () => {}), /repeated.*page token/i);
  assert.equal(fetch.mock.callCount(), 3); // Version and two pages.
});

test('rejects a repeated study across ClinicalTrials.gov pages with different tokens', async (t) => {
  const pages = [{ dataTimestamp: null }, { studies: [study()], nextPageToken: 'next' }, { studies: [study()] }];
  t.mock.method(globalThis, 'fetch', async () => Response.json(pages.shift() ?? { studies: [study()] }));
  await assert.rejects(fetchTrials('2026-01-01', undefined, () => {}), /duplicate.*NCT01234567/i);
});

test('rejects a posting without a study ID before caching the download', async (t) => {
  const pages = [{ dataTimestamp: null }, { studies: [study()] }, { studies: [study({ identificationModule: {} })] }];
  t.mock.method(globalThis, 'fetch', async () => Response.json(pages.shift()));
  await assert.rejects(fetchTrials('2026-01-01', undefined, () => {}), /study ID/i);
});

test('active and posting queries can share study IDs and tokens', async (t) => {
  const pages = [
    { studies: [study()], nextPageToken: 'next' },
    { studies: [study({ identificationModule: { nctId: 'NCT00000002' } })] },
  ];
  const responses = [{ dataTimestamp: null }, ...pages, ...pages];
  t.mock.method(globalThis, 'fetch', async () => Response.json(responses.shift()));
  const fetched = await fetchTrials('2026-01-01', undefined, () => {});
  assert.equal(fetched.studies.length, 2);
  assert.deepEqual(fetched.studies, fetched.postings);
  assert.deepEqual(parseTrialCache(fetched), fetched);
});

test('checks both cached queries and still accepts older caches without postings', () => {
  const old = { dataTimestamp: null, studies: [study()] };
  assert.deepEqual(parseTrialCache(old), old);
  for (const key of ['studies', 'postings']) {
    assert.throws(() => parseTrialCache({ ...old, [key]: [] }), /empty/i);
    assert.throws(() => parseTrialCache({ ...old, [key]: [study(), study()] }), /duplicate/i);
    assert.throws(() => parseTrialCache({ ...old, [key]: [study({ identificationModule: {} })] }), /study ID/i);
  }
});

test('normalises a ClinicalTrials.gov study', () => {
  assert.deepEqual(normalizeStudy(study()), {
    nct: 'NCT01234567',
    title: 'A Study of Drug X',
    phase: 2,
    phaseLabel: 'Phase 1/2',
    status: 'Recruiting',
    sponsor: 'Acme Pharma',
    sponsorKind: 'industry',
    start: '2025-03',
    startType: 'unknown',
    interventions: ['Drug X'],
    conditions: ['Hepatitis C'],
    meshIds: ['D006526'],
  });
  assert.equal(normalizeStudy(study({ designModule: { phases: ['NA'] } })), null);
  assert.equal(normalizeStudy(study({ statusModule: { overallStatus: 'COMPLETED' } })), null);
});

test('maps phases and sponsor classes, and builds the API query', () => {
  assert.equal(phaseLabel(['EARLY_PHASE1']), 'Early phase 1');
  assert.equal(phaseLabel(['PHASE3']), 'Phase 3');
  assert.equal(sponsorKind('NIH'), 'government');
  assert.equal(sponsorKind('OTHER'), 'academic');
  const url = new URL(studiesUrl('abc'));
  assert.equal(url.searchParams.get('pageToken'), 'abc');
  assert.match(url.searchParams.get('filter.advanced')!, /InterventionType/);
});

test('text helpers', () => {
  assert.equal(normalize('  Crohn’s   Disease '), "crohn's disease");
  assert.equal(slugify('Alzheimer’s disease (late onset)'), 'alzheimers-disease-late-onset');
  assert.equal(displayName('hepatitis C virus infection'), 'Hepatitis C virus infection');
  assert.equal(displayName('ACTH deficiency'), 'ACTH deficiency');
  assert.equal(uninvertMeshName('Leukemia, Myeloid'), 'Myeloid Leukemia');
  assert.equal(uninvertMeshName('Purpura, Thrombocytopenic, Idiopathic'), null);
  assert.equal(emaDate('06/07/2016'), '2016-07-06');
  assert.equal(emaDate(''), null);
  assert.equal(substanceKey('levodopa;carbidopa'), substanceKey('Carbidopa monohydrate; levodopa'));
  assert.equal(substanceKey('icotrokinra hydrochloride'), 'icotrokinra');
  assert.notEqual(substanceKey('sofosbuvir'), substanceKey('sofosbuvir;velpatasvir'));
});

test('timeline query includes completed studies but keeps the active feed’s phase and intervention scope', () => {
  const params = new URL(studiesUrl('next', '2025-11-07')).searchParams;
  assert.equal(params.has('filter.overallStatus'), false);
  assert.equal(params.get('pageToken'), 'next');
  assert.match(params.get('filter.advanced')!, /InterventionType.*StudyFirstPostDate.* OR .*ResultsFirstPostDate.*2025-11-07/);
  assert.match(params.get('fields')!, /resultsFirstPostDateStruct/);
  assert.doesNotMatch(params.get('fields')!, /Sponsor|Contacts/);
  assert.ok(new URL(studiesUrl()).searchParams.has('filter.overallStatus'));
});

test('only actual dates count, and results need both a first posting and posted results', () => {
  const source = study({
    statusModule: {
      overallStatus: 'RECRUITING',
      studyFirstPostDateStruct: { type: 'ACTUAL', date: '2024-12-01' },
      startDateStruct: { type: 'ESTIMATED', date: '2025-02-01' },
      resultsFirstPostDateStruct: { type: 'ACTUAL', date: '2026-03-01' },
    },
  });
  assert.equal(normalizeStudy(source)?.startType, 'estimated');
  assert.equal(timelineStudy(source).registration, '2024-12-01');
  assert.equal(timelineStudy(source).start, null);
  assert.equal(timelineStudy(source).results, undefined);
  assert.equal(timelineStudy({ ...source, hasResults: true }).results, '2026-03-01');
  assert.equal(timelineStudy({ ...study(), hasResults: true }).results, undefined);
});

test('later runs refresh corrections to completed studies outside the first posting window', () => {
  const params = new URL(studiesUrl(undefined, '2025-11-07', '2026-10-30')).searchParams;
  assert.match(params.get('filter.advanced')!, /OR AREA\[LastUpdatePostDate\]RANGE\[2026-10-30, MAX\]/);
  assert.equal(params.has('filter.overallStatus'), false);
});
