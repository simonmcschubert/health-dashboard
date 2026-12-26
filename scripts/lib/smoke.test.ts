import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer, type ServerResponse } from 'node:http';
import { promisify } from 'node:util';
import { headersFor, parseHeaders } from './static-server.ts';

const rules = parseHeaders(readFileSync('site/public/_headers', 'utf8'));

// Run the deployed-site check against a loopback fixture, with one response changed at a time.
async function smoke(change?: (path: string, response: ServerResponse) => string | void, maxPages = 1) {
  const server = createServer((request, response) => {
    const path = request.url!;
    const index = path === '/search-index.json';
    const home = path === '/';
    response.statusCode = home || index ? 200 : 404;
    for (const [name, value] of Object.entries(headersFor(rules, path))) response.setHeader(name, value);
    response.setHeader('content-type', index ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8');
    const page = `<link rel="canonical" href="http://${request.headers.host}/"><a href="//localhost:${request.socket.localPort}/outside/">Outside</a>`;
    response.end(change?.(path, response) ?? (home ? page : index ? '[["ALS","als",null,[],null]]' : 'Page not found'));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  try {
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    return await promisify(execFile)(process.execPath, ['scripts/smoke.ts', `http://127.0.0.1:${address.port}`], {
      env: { ...process.env, SMOKE_MAX_PAGES: String(maxPages) },
    });
  } finally {
    server.close();
  }
}

test('the published policy restricts scripts, policies and framing', () => {
  const headers = headersFor(rules, '/');
  const directives = headers['content-security-policy'].split(';').map((part) => part.trim());
  // Require a single instance of each rule so a duplicate cannot mask a weaker one.
  for (const rule of ["script-src 'self'", "frame-ancestors 'none'", "require-trusted-types-for 'script'", "trusted-types 'none'"]) {
    const name = rule.split(' ')[0];
    assert.deepEqual(directives.filter((d) => d.split(/\s/)[0].toLowerCase() === name), [rule]);
  }
  assert.equal(headers['referrer-policy'], 'no-referrer');
  assert.equal(headers['x-content-type-options'], 'nosniff');
});

test('smoke stays on the supplied origin and accepts reordered security directives', async () => {
  const { stdout } = await smoke((path, response) => {
    const csp = String(response.getHeader('Content-Security-Policy'));
    response.setHeader('Content-Security-Policy', csp.split(';').reverse().join(' ;  ') + ';');
    const permissions = String(response.getHeader('Permissions-Policy'));
    response.setHeader('Permissions-Policy', permissions.split(',').reverse().join(','));
  }, 2);
  assert.match(stdout, /1 pages and 1 assets checked/);
});

test('smoke checks the search index for cookies even at a one-page limit', async () => {
  await assert.rejects(smoke((path, response) => {
    if (path === '/search-index.json') response.setHeader('Set-Cookie', 'fixture=1');
  }), /search-index.json: response sets a cookie/);
});

test('smoke requires a successful, non-empty JSON search index', async () => {
  await assert.rejects(smoke((path, response) => {
    if (path === '/search-index.json') response.statusCode = 503;
  }), /search-index.json: status 503/);
  await assert.rejects(smoke((path, response) => {
    if (path === '/search-index.json') response.setHeader('Content-Type', 'text/html');
  }), /search-index.json: expected application\/json/);
  for (const body of ['[]', '{}', 'invalid']) {
    await assert.rejects(smoke((path) => path === '/search-index.json' ? body : undefined), /search-index.json: .*JSON/);
  }
});

test('smoke checks the policy on pages and the 404 response', async () => {
  await assert.rejects(smoke((path, response) => {
    if (path === '/') response.setHeader('Content-Security-Policy', "object-src 'none'");
  }), /\/: .*Content-Security-Policy/);
  await assert.rejects(smoke((path, response) => {
    if (response.statusCode === 404) response.removeHeader('Referrer-Policy');
  }), /smoke-test\/: .*Referrer-Policy/);
});

test('smoke requires HTML even when the response has the right status', async () => {
  await assert.rejects(smoke((path, response) => {
    if (path === '/') response.setHeader('Content-Type', 'text/plain');
  }), /\/: expected text\/html/);
  await assert.rejects(smoke((path, response) => {
    if (response.statusCode === 404) response.setHeader('Content-Type', 'text/plain');
  }), /smoke-test\/: expected text\/html/);
});
