import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assessmentText, openSiteData } from './data.ts';
import globalBurden2023 from '../../../pipeline/global-burden-2023.json' with { type: 'json' };

const dataset = {
  sample: false,
  generatedAt: '2026-11-07',
  sourceVersions: { mondo: '2026-11-03', clinicalTrials: null, ema: null, mesh: '2025' },
  totals: {
    humanDiseases: 2,
    diseasePages: 1,
    withMedicines: 0,
    withTrials: 0,
    activeTrials: 0,
    trialsByPhase: { 1: 0, 2: 0, 3: 0 },
    newMedicines12m: 0,
  },
  recentApprovals: [],
  usApprovals: { asOf: '2026-11-07', applications: [] },
  germanBurden2017: [{ rkiId: 1, cause: 'Example', dalys: 3, lower: 2, upper: 4 }],
  globalBurden2023,
  diseases: [
    {
      id: 'MONDO:0000001',
      slug: 'example',
      name: 'Example',
      definition: null,
      synonyms: [],
      rare: false,
      trials: {
        total: 0,
        direct: 0,
        byPhase: { 1: 0, 2: 0, 3: 0 },
        directByPhase: { 1: 0, 2: 0, 3: 0 },
        recruiting: 0,
        byKind: { industry: 0, academic: 0, government: 0 },
        sponsors: [],
        list: [],
      },
      medicines: [],
      timeline: [],
      curated: null,
      broader: [],
      narrower: [],
      sources: [{ label: 'Mondo', url: 'https://monarchinitiative.org/MONDO:0000001' }],
    },
  ],
};
const search = [
  ['Example', 'example', 0, [], null],
  ['Narrower example', null, 0, [], 0],
];

/** A repository root with the given files under data/site/. */
function root(files: Record<string, unknown> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), 'site-data-'));
  if (Object.keys(files).length > 0) mkdirSync(join(dir, 'data/site'), { recursive: true });
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, 'data/site', name), JSON.stringify(content));
  return dir;
}

test('without pipeline output, opens the sample with unknown trial and medicine counts', () => {
  const { dataset: data, search: rows } = openSiteData(root());
  assert.equal(data.sample, true);
  assert.ok(data.diseases.every((d) => d.trials === null && d.medicines === null));
  assert.equal(rows.length, data.diseases.length);
  assert.ok(rows.every((row) => row[2] === null && row[1] !== null));
});

test('a gap in one assessment leaves the other intact', () => {
  const sources = dataset.diseases[0].sources;
  const review = assessmentText({ treatment: 'Care can ease symptoms.', prevention: null, sources });
  assert.equal(review.treatment, 'Care can ease symptoms.');
  assert.match(review.prevention, /too little information to assess prevention/);
  const other = assessmentText({ treatment: null, prevention: 'Vaccination reduces risk.', sources });
  assert.match(other.treatment, /too little information to assess treatment/);
  assert.equal(other.prevention, 'Vaccination reduces risk.');
});

test('opens pipeline output when both files are there', () => {
  const { dataset: data, search: rows } = openSiteData(root({ 'dataset.json': dataset, 'search.json': search }));
  assert.equal(data.sample, false);
  assert.equal(data.diseases[0].trials!.total, 0);
  assert.equal(rows.length, 2);
});

test('refuses pipeline output without its search file instead of mixing in sample search', () => {
  assert.throws(() => openSiteData(root({ 'dataset.json': dataset })), /search\.json is missing/);
});

test('refuses a leftover search index when its dataset is missing', () => {
  assert.throws(() => openSiteData(root({ 'search.json': search })), /dataset\.json is missing/);
});

test('stops the build on invalid data, naming the file and the problem', () => {
  const broken = { ...dataset, diseases: [{ ...dataset.diseases[0], trials: null }] };
  assert.throws(() => openSiteData(root({ 'dataset.json': broken, 'search.json': search })), /dataset\.json is invalid:\n- .*trials must be known/);
  const ghost = [search[0], ['Ghost', 'ghost', 0, [], null]];
  assert.throws(() => openSiteData(root({ 'dataset.json': dataset, 'search.json': ghost })), /search\.json is invalid:\n- .*"ghost" has no page/);
});
