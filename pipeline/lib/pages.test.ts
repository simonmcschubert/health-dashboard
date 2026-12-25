import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { MondoTerm } from './mondo.ts';
import { planPages, type Activity } from './pages.ts';

const disease = (id: string, name: string, parents: string[] = []): MondoTerm => ({
  id,
  name,
  definition: null,
  exactSynonyms: [],
  exactAbbreviations: [],
  meshEquivalent: [],
  meshOther: [],
  parents,
  rare: false,
  obsolete: false,
});

const none: Activity = { trials: 0, medicines: 0, curated: false };
const activity = (byId: Record<string, Partial<Activity>>) => (id: string): Activity => ({ ...none, ...byId[id] });
const ids = (plan: ReturnType<typeof planPages>) => plan.pages.map((d) => d.id);

test('diseases with trials, medicines or a curated summary get a page, in Mondo ID order', () => {
  const diseases = [disease('MONDO:3', 'c'), disease('MONDO:1', 'a'), disease('MONDO:2', 'b'), disease('MONDO:4', 'd')];
  const plan = planPages(diseases, activity({ 'MONDO:3': { trials: 1 }, 'MONDO:1': { medicines: 1 }, 'MONDO:4': { curated: true } }), 10);
  assert.deepEqual(ids(plan), ['MONDO:1', 'MONDO:3', 'MONDO:4']);
  assert.equal(plan.link('MONDO:2'), null);
});

test('over the budget, curated diseases come first, then medicines ×5 plus trials, then Mondo ID', () => {
  const diseases = ['1', '2', '3', '4', '5'].map((n) => disease(`MONDO:${n}`, `disease ${n}`));
  const plan = planPages(
    diseases,
    activity({
      'MONDO:1': { trials: 3 },
      'MONDO:2': { trials: 10 },
      'MONDO:3': { medicines: 2 },
      'MONDO:4': { curated: true },
      'MONDO:5': { trials: 9 },
    }),
    3,
  );
  // Curated MONDO:4 first; MONDO:2 (10) and MONDO:3 (2 × 5) tie and both fit; MONDO:5 (9) and MONDO:1 (3) miss out.
  assert.deepEqual(ids(plan), ['MONDO:2', 'MONDO:3', 'MONDO:4']);
});

test('a slug is the name; names shared with any other human disease get the Mondo number', () => {
  const diseases = [
    disease('MONDO:0000001', 'Asthma'),
    disease('MONDO:0000002', 'T-B- severe combined immunodeficiency'),
    disease('MONDO:0000003', 'T-B+ severe combined immunodeficiency'),
    disease('MONDO:0000004', 'Ωμέγα'),
  ];
  const plan = planPages(diseases, activity({ 'MONDO:0000001': { trials: 1 }, 'MONDO:0000002': { trials: 1 }, 'MONDO:0000004': { trials: 1 } }), 10);
  assert.deepEqual(plan.link('MONDO:0000001'), { slug: 'asthma', name: 'Asthma' });
  assert.equal(plan.link('MONDO:0000002')!.slug, 't-b-severe-combined-immunodeficiency-0000002');
  assert.equal(plan.link('MONDO:0000004')!.slug, 'mondo-0000004');
});

test("a page's URL stays the same when a namesake gains or loses a page", () => {
  const diseases = [disease('MONDO:0000002', 'T-B- SCID'), disease('MONDO:0000003', 'T-B+ SCID')];
  const alone = planPages(diseases, activity({ 'MONDO:0000002': { trials: 1 } }), 10);
  const both = planPages(diseases, activity({ 'MONDO:0000002': { trials: 1 }, 'MONDO:0000003': { trials: 1 } }), 10);
  assert.equal(alone.link('MONDO:0000002')!.slug, both.link('MONDO:0000002')!.slug);
});

test('search sends a disease without a page to the closest broader disease that has one', () => {
  const diseases = [
    disease('MONDO:1', 'liver disease'),
    disease('MONDO:2', 'hepatitis', ['MONDO:1']),
    disease('MONDO:3', 'hepatitis C', ['MONDO:2']),
    disease('MONDO:4', 'chronic hepatitis C', ['MONDO:3']),
    disease('MONDO:5', 'unrelated'),
  ];
  const plan = planPages(diseases, activity({ 'MONDO:1': { curated: true }, 'MONDO:3': { curated: true } }), 10);
  assert.equal(plan.nearestPage('MONDO:4'), 'MONDO:3');
  assert.equal(plan.nearestPage('MONDO:2'), 'MONDO:1');
  assert.equal(plan.nearestPage('MONDO:5'), null);
});
