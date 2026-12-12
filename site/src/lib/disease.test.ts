import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SEARCH_STATUS, type Disease, type TrialSummary } from '../../../contract/types.ts';
import {
  STATUS_LABEL,
  diseaseUrl,
  figures,
  medicinesText,
  searchStatusLabel,
  statusLine,
  trialsHint,
  trialsText,
  trialsUnit,
} from './disease.ts';

const summary = (total: number, direct: number, phase3 = 0): TrialSummary => ({
  total,
  direct,
  byPhase: { 1: total - phase3, 2: 0, 3: phase3 },
  directByPhase: { 1: direct, 2: 0, 3: 0 },
  recruiting: 0,
  byKind: { industry: total, academic: 0, government: 0 },
  sponsors: [],
  list: [],
});
const medicine = { substance: 'x', names: ['X'], firstAuthorised: '2020-01-01', orphan: false, advancedTherapy: false, url: 'https://ema.europa.eu/x' };

const disease = (trials: TrialSummary | null, medicines: number | null): Disease => ({
  id: 'MONDO:0000001',
  slug: 'example',
  name: 'Example',
  definition: null,
  synonyms: [],
  rare: false,
  trials,
  medicines: medicines === null ? null : Array.from({ length: medicines }, () => medicine),
  curated: null,
  timeline: trials ? [] : null,
  broader: [],
  narrower: [],
  sources: [{ label: 'Mondo', url: 'https://monarchinitiative.org/MONDO:0000001' }],
});

test('sample data: nothing is known, so nothing is claimed', () => {
  const d = disease(null, null);
  assert.deepEqual(figures(d), { status: null, trials: null, byPhase: null, medicines: null });
  assert.equal(statusLine(d), 'Trial and medicine figures are unknown in this sample.');
});

test('status: medicine matches beat trials, and "none" means no matches', () => {
  assert.equal(figures(disease(summary(0, 0), 0)).status, 'none');
  assert.equal(figures(disease(summary(3, 1), 0)).status, 'trials');
  assert.equal(figures(disease(summary(3, 1), 2)).status, 'medicines');
});

test('trial counts include narrower forms unless asked for this exact disease', () => {
  const d = disease(summary(12, 4, 2), 1);
  assert.equal(figures(d).trials, 12);
  assert.equal(figures(d).byPhase![3], 2);
  assert.equal(figures(d, { direct: true }).trials, 4);
  assert.deepEqual(figures(d, { direct: true }).byPhase, { 1: 4, 2: 0, 3: 0 });
  // The status still counts narrower forms, as search does.
  assert.equal(figures(disease(summary(5, 0), 0), { direct: true }).status, 'trials');
});

test('counts read naturally for zero, one and many', () => {
  assert.equal(trialsText(0), 'No active trials');
  assert.equal(trialsText(1), '1 active trial');
  assert.equal(trialsText(1234), '1,234 active trials');
  assert.equal(trialsUnit(1), 'active trial');
  assert.equal(trialsUnit(2), 'active trials');
  assert.equal(medicinesText(1), '1 medicine matched in EMA data');
  assert.equal(medicinesText(3), '3 medicines matched in EMA data');
});

test('the status line reports only what matched in EMA data, regardless of trial activity', () => {
  assert.equal(statusLine(disease(summary(0, 0), 0)), 'We found no matching medicines in EMA data. No active drug trials found.');
  assert.equal(statusLine(disease(summary(1, 1), 1)), '1 medicine matched in EMA data. 1 active drug trial.');
  assert.equal(statusLine(disease(summary(30, 30, 4), 0)), 'We found no matching medicines in EMA data. 30 active drug trials, 4 in phase 3.');
});

test('the trial hint says whether the count covers narrower forms', () => {
  assert.equal(trialsHint(disease(summary(5, 5), 0)), 'phases 1 to 3');
  assert.equal(trialsHint(disease(summary(5, 0), 0)), 'all for more specific forms');
  assert.equal(trialsHint(disease(summary(5, 2), 0)), '2 for this exact disease');
  assert.equal(trialsHint(disease(null, null)), 'phases 1 to 3');
});

test('search rows use the same status labels as the pages', () => {
  assert.equal(STATUS_LABEL.none, 'No trial or medicine matches');
  assert.equal(STATUS_LABEL.medicines, 'EMA medicine match');
  assert.deepEqual(
    SEARCH_STATUS.map((_, i) => searchStatusLabel(i as 0 | 1 | 2)),
    [STATUS_LABEL.none, STATUS_LABEL.trials, STATUS_LABEL.medicines],
  );
  assert.equal(searchStatusLabel(null), null);
});

test('disease pages live under /diseases/', () => {
  assert.equal(diseaseUrl('hepatitis-c-virus-infection'), '/diseases/hepatitis-c-virus-infection/');
});
