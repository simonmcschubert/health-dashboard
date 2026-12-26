import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { stageFiles } from './lib/stage.ts';

test('a failed download leaves the last offline inputs intact', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'refresh-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const raw = join(cwd, 'data/raw');
  mkdirSync(raw, { recursive: true });
  const ontology = join(raw, 'mondo.obo');
  writeFileSync(ontology, 'last known good');
  writeFileSync(join(cwd, 'sources.mjs'), `
    let calls = 0;
    globalThis.fetch = async (url) => {
      if (!url.startsWith('https://')) console.error('unencrypted download');
      return ++calls === 1 ? new Response('x'.repeat(2000)) : new Response(null, { status: 503 });
    };
  `);
  const result = spawnSync(process.execPath, ['--import', './sources.mjs', resolve('pipeline/run.ts')], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /HTTP 503/);
  assert.equal(readFileSync(ontology, 'utf8'), 'last known good');
  assert.doesNotMatch(result.stderr, /unencrypted download/);
  assert.deepEqual(readdirSync(raw), ['mondo.obo']);
});

test('if publishing search fails, restore the previous dataset and remove new files', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'publish-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dataset = join(root, 'dataset.json');
  const search = join(root, 'search.json');
  writeFileSync(dataset, 'old');
  mkdirSync(search); // Cannot replace a directory with a file.
  await assert.rejects(stageFiles(root, async (stage) => {
    writeFileSync(stage(dataset), 'new');
    writeFileSync(stage(join(root, 'report.json')), 'report');
    writeFileSync(stage(search), 'new');
  }));
  assert.equal(readFileSync(dataset, 'utf8'), 'old');
  assert.deepEqual(readdirSync(root).sort(), ['dataset.json', 'search.json']);
});
