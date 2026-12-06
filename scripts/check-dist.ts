// Checks the built site in site/dist against the budgets in docs/testing.md.
// Usage: node scripts/check-dist.ts [--target cloudflare-free|full]
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  checkCssTotal,
  checkFileCount,
  checkFileSize,
  checkHtml,
  checkJsFile,
  isTarget,
  type Target,
} from './lib/budgets.ts';

const DIST = 'site/dist';

function parseTarget(argv: string[]): Target {
  const flag = argv.indexOf('--target');
  const value = flag === -1 ? (process.env.DEPLOY_TARGET ?? 'cloudflare-free') : argv[flag + 1];
  if (!value || !isTarget(value)) throw new Error(`Unknown target "${value}". Use cloudflare-free or full.`);
  return value;
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

const target = parseTarget(process.argv.slice(2));
if (!existsSync(DIST)) {
  console.error(`No build found in ${DIST}. Run npm run build first.`);
  process.exit(1);
}

const files = walk(DIST);
const errors: string[] = [...checkFileCount(files.length, target)];
let pages = 0;
let cssGzip = 0;
let jsFiles = 0;

for (const file of files) {
  const rel = relative(DIST, file);
  errors.push(...checkFileSize(rel, statSync(file).size));
  if (rel.endsWith('.html')) {
    pages += 1;
    errors.push(...checkHtml(rel, readFileSync(file, 'utf8')));
  } else if (rel.endsWith('.css')) {
    cssGzip += gzipSync(readFileSync(file), { level: 9 }).length;
  } else if (rel.endsWith('.js') || rel.endsWith('.mjs')) {
    jsFiles += 1;
    errors.push(...checkJsFile(rel, gzipSync(readFileSync(file), { level: 9 }).length));
  }
}
errors.push(...checkCssTotal(cssGzip));

console.log(
  `check:dist (${target}): ${files.length} files, ${pages} pages, CSS ${(cssGzip / 1024).toFixed(1)} KB gzipped, ${jsFiles} script files`,
);
if (errors.length > 0) {
  console.error(`\n${errors.length} problem(s):\n- ${errors.join('\n- ')}`);
  process.exit(1);
}
console.log('check:dist passed');
