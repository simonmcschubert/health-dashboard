import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

test('scheduled builds exchange only history across fresh checkouts and reject stale writers', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'timeline-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const remote = join(root, 'remote');
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();
  git(root, 'init', '--bare', remote);
  function checkout() {
    const cwd = mkdtempSync(join(root, 'checkout-'));
    git(cwd, 'init');
    git(cwd, 'remote', 'add', 'origin', remote);
    const file = join(cwd, 'data/history.jsonl');
    const output = join(cwd, 'outputs');
    const run = (action: string, parent = '') => execFileSync('bash', [resolve('scripts/timeline-history.sh'), action], {
      cwd, stdio: 'pipe', env: { ...process.env, GITHUB_OUTPUT: output, GITHUB_SHA: 'test', PARENT: parent },
    });
    run('restore');
    const parent = readFileSync(output, 'utf8').trim().slice('parent='.length);
    return {
      parent,
      read: () => readFileSync(file, 'utf8'),
      save(text: string) {
        mkdirSync(join(cwd, 'data'), { recursive: true });
        writeFileSync(file, text);
        run('save', parent);
      },
    };
  }
  const first = checkout();
  assert.equal(first.parent, '');
  first.save('baseline');
  const second = checkout();
  const concurrent = checkout();
  assert.equal(second.read(), 'baseline');
  second.save('next snapshot');
  assert.throws(() => concurrent.save('stale'), /rejected/);
  assert.equal(checkout().read(), 'next snapshot');
  assert.equal(git(remote, 'show', 'timeline-history^:history.jsonl'), 'baseline');
  assert.equal(git(remote, 'ls-tree', '--name-only', 'timeline-history'), 'history.jsonl');
});
