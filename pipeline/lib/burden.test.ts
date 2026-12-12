import { test } from 'node:test';
import assert from 'node:assert/strict';
import { germanBurden } from './burden.ts';

test('ranks the 19 RKI level 3 causes once, by national DALYs before rounding', () => {
  const rows = germanBurden(() => null);
  assert.deepEqual(rows.map((r) => r.rkiId), [
    3060, 3221, 3018, 3128, 3086, 3171, 3064, 3123, 3007, 3149, 3224, 3025, 3145, 3163, 3068, 3029, 2020, 4002, 4008,
  ]);
  assert.deepEqual(rows[0], {
    rkiId: 3060, cause: 'Coronary heart disease', dalys: 1918193.38, lower: 1897796, upper: 2033859.25,
  });
  assert.ok(rows.every((r) => !r.diseaseSlug));
});

test('only links reviewed causes with a page, never a narrower example', () => {
  const rows = germanBurden((id) => ({ slug: id, name: id }));
  const slug = (id: number) => rows.find((r) => r.rkiId === id)!.diseaseSlug;
  assert.equal(slug(3060), 'MONDO:0005010');
  assert.equal(slug(3171), 'MONDO:0005015'); // Diabetes mellitus, both types
  assert.equal(slug(3018), undefined); // Tracheal, bronchial and lung cancer
  assert.equal(slug(3221), undefined); // Low back pain
});
