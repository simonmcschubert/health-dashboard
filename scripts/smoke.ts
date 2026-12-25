// Crawls the site and checks every response: status, content type, security
// headers, and that nothing ever sets a cookie.
// Usage:
//   node scripts/smoke.ts                 serve site/dist locally (with _headers) and crawl it
//   node scripts/smoke.ts https://...     crawl a deployed site instead
import { existsSync } from 'node:fs';
import { startServer, type RunningServer } from './lib/static-server.ts';

const MAX_PAGES = Number(process.env.SMOKE_MAX_PAGES ?? 200);
const MISSING_PATH = '/this-page-does-not-exist-smoke-test/';

async function main() {
  const remote = process.argv[2];
  let server: RunningServer | undefined;
  if (!remote && !existsSync('site/dist')) {
    console.error('No build found in site/dist. Run npm run build first.');
    process.exit(1);
  }
  const base = remote ?? (server = await startServer({ root: 'site/dist' })).url;
  const errors: string[] = [];
  const seen = new Set<string>();
  const queue = ['/'];
  let pages = 0;
  let assets = 0;

  try {
    while (queue.length > 0 && pages < MAX_PAGES) {
      const path = queue.shift()!;
      if (seen.has(path)) continue;
      seen.add(path);

      const response = await fetch(new URL(path, base), { redirect: 'manual' });
      const fail = (message: string) => errors.push(`${path}: ${message}`);
      if (response.headers.has('set-cookie')) fail('response sets a cookie');
      if (response.status !== 200) {
        fail(`status ${response.status}`);
        continue;
      }
      const type = response.headers.get('content-type') ?? '';
      if (!type.startsWith('text/html')) {
        assets += 1;
        continue;
      }
      pages += 1;
      if (!response.headers.get('content-security-policy')) fail('missing Content-Security-Policy header');
      if (/\bnoindex\b/i.test(response.headers.get('x-robots-tag') ?? '')) fail('search indexing disabled');
      const html = await response.text();
      const site = remote ?? process.env.SITE_URL;
      if (site && !html.includes(`<link rel="canonical" href="${new URL(path, site).href}"`)) {
        fail('missing or incorrect canonical URL');
      }
      for (const match of html.matchAll(/\b(?:href|src)="(\/[^"#?]*)/g)) {
        if (!seen.has(match[1])) queue.push(match[1]);
      }
    }

    const missing = await fetch(new URL(MISSING_PATH, base), { redirect: 'manual' });
    if (missing.status !== 404) errors.push(`${MISSING_PATH}: expected 404, got ${missing.status}`);
    if (missing.headers.has('set-cookie')) errors.push(`${MISSING_PATH}: response sets a cookie`);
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
