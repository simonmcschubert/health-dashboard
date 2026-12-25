import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMatcher } from './match.ts';
import type { MeshIndex } from './mesh.ts';
import type { MondoTerm } from './mondo.ts';
import { normalize } from './text.ts';

const disease = (id: string, name: string, extra: Partial<MondoTerm> = {}): MondoTerm => ({
  id,
  name,
  definition: null,
  exactSynonyms: [],
  exactAbbreviations: [],
  meshEquivalent: [],
  meshOther: [],
  parents: [],
  rare: false,
  obsolete: false,
  ...extra,
});

/** A MeSH index from descriptor ID → [heading, ...entry terms]. */
function meshIndex(records: Record<string, string[]>): MeshIndex {
  const byName = new Map<string, string>();
  const heading = new Map<string, string>();
  const names = new Map<string, string[]>();
  for (const [id, all] of Object.entries(records)) {
    heading.set(id, all[0]);
    names.set(id, all);
    for (const name of all) if (!byName.has(normalize(name))) byName.set(normalize(name), id);
  }
  return { byName, heading, names };
}

const trial = (meshIds: string[], conditions: string[] = [], title = '') => ({ meshIds, conditions, title });

test('a MeSH term Mondo marks as equivalent matches every disease that claims it', () => {
  const match = createMatcher(
    [disease('MONDO:1', 'asthma', { meshEquivalent: ['D1'] }), disease('MONDO:2', 'allergic asthma', { meshEquivalent: ['D1'] })],
    meshIndex({}),
  );
  assert.deepEqual(match.trial(trial(['D1'])), ['MONDO:1', 'MONDO:2']);
});

test('an equivalent cross-reference wins over other cross-references', () => {
  const match = createMatcher(
    [disease('MONDO:1', 'asthma', { meshEquivalent: ['D1'] }), disease('MONDO:2', 'wheeze', { meshOther: ['D1'] })],
    meshIndex({}),
  );
  assert.deepEqual(match.trial(trial(['D1'])), ['MONDO:1']);
});

test('another kind of cross-reference matches only when one disease claims it', () => {
  const one = createMatcher([disease('MONDO:1', 'asthma', { meshOther: ['D1'] })], meshIndex({}));
  assert.deepEqual(one.trial(trial(['D1'])), ['MONDO:1']);
  const two = createMatcher(
    [disease('MONDO:1', 'asthma', { meshOther: ['D1'] }), disease('MONDO:2', 'copd', { meshOther: ['D1'] })],
    meshIndex({}),
  );
  assert.deepEqual(two.trial(trial(['D1'])), []);
});

test('without a cross-reference, MeSH headings and entry terms match disease names, also un-inverted', () => {
  const match = createMatcher(
    [disease('MONDO:1', 'myeloid leukemia'), disease('MONDO:2', 'hay fever', { exactSynonyms: ['seasonal allergic rhinitis'] })],
    meshIndex({ D1: ['Leukemia, Myeloid'], D2: ['Rhinitis, Allergic, Seasonal', 'Seasonal Allergic Rhinitis'] }),
  );
  assert.deepEqual(match.trial(trial(['D1'])), ['MONDO:1']);
  assert.deepEqual(match.trial(trial(['D2'])), ['MONDO:2']);
});

test('condition names count only when no MeSH term matched', () => {
  const match = createMatcher(
    [disease('MONDO:1', 'asthma', { meshEquivalent: ['D1'] }), disease('MONDO:2', 'Rare Thing')],
    meshIndex({ D9: ['Unrelated'] }),
  );
  assert.deepEqual(match.trial(trial(['D9'], ['rare thing'])), ['MONDO:2']);
  assert.deepEqual(match.trial(trial(['D1'], ['Rare Thing'])), ['MONDO:1']);
  assert.deepEqual(match.trial(trial([], ['Nothing like it'])), []);
});

test("a disease's own name beats another disease's synonym, and a shared synonym matches neither", () => {
  const match = createMatcher(
    [
      disease('MONDO:1', 'gout'),
      disease('MONDO:2', 'podagra', { exactSynonyms: ['gout', 'arthritis urica'] }),
      disease('MONDO:3', 'tophaceous gout', { exactSynonyms: ['arthritis urica'] }),
    ],
    meshIndex({}),
  );
  assert.deepEqual(match.trial(trial([], ['Gout'])), ['MONDO:1']);
  assert.deepEqual(match.trial(trial([], ['Arthritis urica'])), []);
});

test('a trial condition can vary word hyphens only when the name is unambiguous', () => {
  const match = createMatcher([
    disease('1', 'HER2 positive breast carcinoma', { exactSynonyms: ['HER2 positive breast cancer'] }),
    disease('2', 'graft-versus-host disease'),
    disease('3', 'graft versus-host disease'),
    disease('4', 'example', { exactSynonyms: ['ETP ALL'], exactAbbreviations: ['ETP-ALL'] }),
  ], meshIndex({}));
  assert.deepEqual(match.trial(trial([], ['HER2-positive Breast Cancer'])), ['1']);
  assert.deepEqual(match.trial(trial([], ['HER2- positive breast cancer', 'HER2+ positive breast cancer'])), []);
  assert.deepEqual(match.trial(trial([], ['graft versus host disease'])), []);
  assert.deepEqual(match.trial(trial([], ['graft-versus-host disease'])), ['2']);
  assert.deepEqual(match.trial(trial([], ['ETP-ALL'])), []);
  assert.deepEqual(match.area('HER2-positive breast cancer'), []);
});

test('a unique exact abbreviation also needs a full disease name in the trial title', () => {
  const match = createMatcher([
    disease('1', 'non-small cell lung carcinoma', {
      exactSynonyms: ['non-small cell lung cancer'], exactAbbreviations: ['NSCLC', 'XYZ'],
    }),
    disease('2', 'other disease', { exactAbbreviations: ['XYZ'], meshEquivalent: ['D2'] }),
  ], meshIndex({}));
  const title = 'Study in Non-Small Cell Lung Cancer (NSCLC)';
  assert.deepEqual(match.trial(trial([], ['NSCLC'], title)), ['1']);
  assert.deepEqual(match.trial(trial([], ['NSCLC'], 'NSCLC alone')), []);
  assert.deepEqual(match.trial(trial([], ['NSCLC'], 'Non-small cell lung cancers')), []);
  assert.deepEqual(match.trial(trial([], ['XYZ', 'nsclc', 'advanced NSCLC'], title)), []);
  assert.deepEqual(match.trial(trial(['D2'], ['NSCLC'], title)), ['2']);
  assert.deepEqual(match.area('NSCLC'), []);
});

test('EMA therapeutic areas match through their MeSH heading, or else by name; misses are listed once', () => {
  const match = createMatcher(
    [disease('MONDO:1', 'hepatitis C', { meshEquivalent: ['D1'] }), disease('MONDO:2', 'myeloid leukemia')],
    meshIndex({ D1: ['Hepatitis C', 'Hepatitis C Virus Infection'] }),
  );
  assert.deepEqual(match.area('Hepatitis C Virus Infection'), ['MONDO:1']);
  assert.deepEqual(match.area('Leukemia, Myeloid'), ['MONDO:2']);
  assert.deepEqual(match.area('Vaccination'), []);
  assert.deepEqual(match.area('Vaccination'), []);
  assert.deepEqual(match.area('Anaesthesia'), []);
  assert.deepEqual(match.unmatchedAreas(), ['Anaesthesia', 'Vaccination']);
});
