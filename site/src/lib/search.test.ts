import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSearchIndex } from './search.ts';

const row = ['Crohn’s disease', 'crohn-disease', 1, ['Crohn'], null];

test('a failed search stays failed on input and retries only when reopened', async () => {
  let calls = 0;
  const index = createSearchIndex(async () => {
    if (++calls === 1) throw new Error('offline');
    return Response.json([row]);
  });
  await index.load();
  assert.equal(index.current(), 'failed');
  assert.equal(index.current(), 'failed');
  assert.equal(calls, 1);

  const retry = index.load();
  assert.equal(index.current(), 'loading');
  await Promise.all([retry, index.load()]);
  assert.deepEqual(index.current(), { rows: [row], names: ['crohns disease'], synonyms: [['crohn']] });
  await index.load();
  assert.equal(calls, 2);
});

test('unusable responses leave no partial index', async () => {
  for (const response of [
    new Response(null, { status: 503 }),
    new Response('['),
    Response.json([]),
    Response.json(null),
    Response.json([row, ['Invalid', null, 0, null, null]]),
    Response.json([row, ['Orphan', null, 0, [], 2]]),
  ]) {
    const index = createSearchIndex(async () => response);
    await index.load();
    assert.equal(index.current(), 'failed');
  }
});
