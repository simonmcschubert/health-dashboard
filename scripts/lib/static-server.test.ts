import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { headersFor, parseHeaders, resolvePath, siteUrl, startServer } from './static-server.ts';

const HEADERS = `# comment
/*
  X-Frame-Options: DENY
  Cache-Control: no-cache

/_astro/*
  Cache-Control: immutable
`;

function fixtureSite() {
  const root = mkdtempSync(join(tmpdir(), 'hd-static-'));
  mkdirSync(join(root, 'diseases/als'), { recursive: true });
  writeFileSync(join(root, 'index.html'), '<h1>Home</h1>');
  writeFileSync(join(root, 'diseases/als/index.html'), '<h1>ALS</h1>');
  writeFileSync(join(root, '404.html'), '<h1>Page not found</h1>');
  writeFileSync(join(root, '_headers'), HEADERS);
  return root;
}

test('parses _headers rules and merges matches like Cloudflare', () => {
  const rules = parseHeaders(HEADERS);
  assert.equal(rules.length, 2);
  assert.deepEqual(headersFor(rules, '/'), { 'x-frame-options': 'DENY', 'cache-control': 'no-cache' });
  assert.equal(headersFor(rules, '/_astro/a.css')['cache-control'], 'no-cache, immutable');
});

test('only site paths can become crawl targets and preview redirects', () => {
  const base = new URL('https://dashboard.example/');
  assert.equal(siteUrl('/diseases/als/', base)?.href, 'https://dashboard.example/diseases/als/');
  for (const path of ['//other.example/', '/\\other.example/', '/a/..//other.example', '/\t/other.example', '//[']) {
    assert.equal(siteUrl(path, base), null);
  }
});

test('resolves directory URLs, redirects missing slashes, blocks traversal and config files', () => {
  const root = fixtureSite();
  try {
    assert.deepEqual(resolvePath(root, '/diseases/als/'), { kind: 'file', file: join(root, 'diseases/als/index.html') });
    assert.deepEqual(resolvePath(root, '/diseases/als'), { kind: 'redirect', location: '/diseases/als/' });
    assert.deepEqual(resolvePath(root, '/../etc/passwd'), { kind: 'notfound' });
    assert.deepEqual(resolvePath(root, '/_headers'), { kind: 'notfound' });
    assert.deepEqual(resolvePath(root, '/diseases%2F..%2F_headers'), { kind: 'notfound' });
    assert.deepEqual(resolvePath(root, '/%2Fdiseases/als'), { kind: 'notfound' });
    assert.deepEqual(resolvePath(root, '/%00%2F..%2Findex.html'), { kind: 'notfound' });
    assert.deepEqual(resolvePath(root, '/nope/'), { kind: 'notfound' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('serves pages with headers, the 404 page, and never a cookie', async () => {
  const root = fixtureSite();
  const server = await startServer({ root });
  try {
    const home = await fetch(`${server.url}/`);
    assert.equal(home.status, 200);
    assert.equal(home.headers.get('x-frame-options'), 'DENY');
    assert.equal(home.headers.get('set-cookie'), null);

    const missing = await fetch(`${server.url}/missing/`);
    assert.equal(missing.status, 404);
    assert.match(await missing.text(), /Page not found/);

    const redirect = await fetch(`${server.url}/diseases/als`, { redirect: 'manual' });
    assert.equal(redirect.status, 307);
    assert.equal(redirect.headers.get('location'), '/diseases/als/');
  } finally {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  }
});
