// Crawls the site and checks every response: status, content type, security
// headers, and that nothing ever sets a cookie.
// Usage:
//   node scripts/smoke.ts                 serve site/dist locally (with _headers) and crawl it
//   node scripts/smoke.ts https://...     crawl a deployed site instead
import { existsSync, readFileSync } from 'node:fs';
import { headersFor, parseHeaders, startServer, type RunningServer } from './lib/static-server.ts';

const MAX_PAGES = Number(process.env.SMOKE_MAX_PAGES ?? 200);
const MISSING_PATH = '/this-page-does-not-exist-smoke-test/';
const SEARCH_PATH = '/search-index.json';
const rules = parseHeaders(readFileSync(new URL('../site/public/_headers', import.meta.url), 'utf8'));
const expected = headersFor(rules, '/');
const pageHeaders = [
  'Content-Security-Policy',
  'Referrer-Policy',
  'X-Content-Type-Options',
  'Permissions-Policy',
  'Cross-Origin-Opener-Policy',
];

function policy(name: string, value: string) {
  // CSP and Permissions-Policy directives may arrive in a different order.
  if (name === 'Content-Security-Policy') {
    return value.split(';').map((part) => {
      const [directive, ...sources] = part.trim().split(/\s+/);
      return [directive.toLowerCase(), ...sources.sort()].join(' ');
    }).filter(Boolean).sort().join(';');
  }
  if (name === 'Permissions-Policy') return value.replace(/\s/g, '').split(',').sort().join(',');
  return value.trim().toLowerCase();
}

function checkPageHeaders(headers: Headers, fail: (message: string) => void) {
  for (const name of pageHeaders) {
    const actual = headers.get(name);
    const required = expected[name.toLowerCase()];
    if (!actual) fail(`missing ${name} header`);
    else if (!required || policy(name, actual) !== policy(name, required)) fail(`incorrect ${name} header`);
  }
}

function mime(response: Response) {
  return response.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
}

async function main() {
  if (!Number.isInteger(MAX_PAGES) || MAX_PAGES < 1) throw new Error('SMOKE_MAX_PAGES must be a positive whole number');
  const remote = process.argv[2];
  let server: RunningServer | undefined;
  if (!remote && !existsSync('site/dist')) {
    console.error('No build found in site/dist. Run npm run build first.');
    process.exit(1);
  }
  const base = new URL(remote ?? (server = await startServer({ root: 'site/dist' })).url);
  const errors: string[] = [];
  // Search loads on demand, so no page links to the index. Check it before the page limit.
  const queue = new Set([SEARCH_PATH, '/']);
  let pages = 0;
  let assets = 0;

  try {
    for (const path of queue) {
      if (pages >= MAX_PAGES) break;
      const url = new URL(path, base);
      if (url.origin !== base.origin) continue;

      const response = await fetch(url, { redirect: 'manual' });
      const fail = (message: string) => errors.push(`${path}: ${message}`);
      if (response.headers.has('set-cookie')) fail('response sets a cookie');
      if (response.status !== 200) {
        fail(`status ${response.status}`);
        continue;
      }
      const type = mime(response);
      if (path === SEARCH_PATH) {
        if (type !== 'application/json') fail('expected application/json');
        const rows: unknown = await response.json().catch(() => null);
        if (!Array.isArray(rows) || !rows.length) fail('expected a non-empty JSON array');
        assets += 1;
        continue;
      }
      if (type !== 'text/html') {
        if (path.endsWith('/')) fail('expected text/html');
        assets += 1;
        continue;
      }
      pages += 1;
      checkPageHeaders(response.headers, fail);
      if (/\bnoindex\b/i.test(response.headers.get('x-robots-tag') ?? '')) fail('search indexing disabled');
      const html = await response.text();
      const site = remote ?? process.env.SITE_URL;
      if (site && !html.includes(`<link rel="canonical" href="${new URL(path, site).href}"`)) {
        fail('missing or incorrect canonical URL');
      }
      for (const match of html.matchAll(/\b(?:href|src)="(\/[^"#?]*)/g)) {
        queue.add(match[1]);
      }
    }

    const missing = await fetch(new URL(MISSING_PATH, base), { redirect: 'manual' });
    if (missing.status !== 404) errors.push(`${MISSING_PATH}: expected 404, got ${missing.status}`);
    if (mime(missing) !== 'text/html') errors.push(`${MISSING_PATH}: expected text/html`);
    if (missing.headers.has('set-cookie')) errors.push(`${MISSING_PATH}: response sets a cookie`);
    checkPageHeaders(missing.headers, (message) => errors.push(`${MISSING_PATH}: ${message}`));
    if (!/Page not found/.test(await missing.text())) errors.push(`${MISSING_PATH}: 404 page content missing`);
  } finally {
    await server?.close();
  }

  console.log(`smoke (${remote ?? 'local build'}): ${pages} pages and ${assets} assets checked, plus the 404 page`);
  if (errors.length > 0) {
    console.error(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
    process.exit(1);
  }
  console.log('smoke passed');
}

await main();
