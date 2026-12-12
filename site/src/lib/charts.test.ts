import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chartFiles, phaseRows } from './charts.ts';

const disease = { name: 'Example', slug: 'example' };
const site = new URL('https://dashboard.example/');
const date = '2026-03-19';

test('compact charts link to the direct counts even after a disease leaves the rankings', () => {
  const rows = phaseRows({ 1: 5, 2: 0, 3: 1234 });
  const direct = chartFiles({ kind: 'direct-trials-by-phase', disease, rows }, date, site)!;
  const rolled = chartFiles({ kind: 'trials-by-phase', disease, rows: phaseRows({ 1: 6, 2: 7, 3: 1234 }) }, date, site)!;
  assert.equal(direct.path, '/diseases/example/#direct-trials-by-phase');
  assert.equal(rolled.path, '/diseases/example/#trials-by-phase');
  assert.match(direct.csv, /"This disease only","Phase 2",0,/);
  assert.match(rolled.csv, /"Including more specific forms","Phase 2",7,/);
  assert.match(direct.csv, /"Phase 3",1234,/);
  assert.match(direct.svg, />1,234<\/text>/);
  for (const chart of [direct, rolled]) {
    for (const content of [chart.svg, chart.csv, chart.citation]) {
      assert.ok(content.includes(date));
      assert.ok(content.includes('ClinicalTrials.gov'));
      assert.ok(content.includes(new URL(chart.path, site).href));
    }
  }
});

test('the path distinguishes worldwide trials from EU approvals and never exports unknowns as zero', () => {
  const rows = [...phaseRows({ 1: 8, 2: 4, 3: 2 }), { label: 'EU-wide approval', value: 0 }];
  const path = chartFiles({ kind: 'medicine-path', rows }, date, site)!;
  assert.match(path.csv, /"Phase 3",2,"ClinicalTrials.gov"/);
  assert.match(path.csv, /"EU-wide approval",0,"European Medicines Agency"/);
  assert.ok(path.citation.includes('last 12 months'));
  assert.ok(path.citation.endsWith('https://dashboard.example/#medicine-path'));
  assert.equal(chartFiles({ kind: 'medicine-path', rows: [...rows, { label: 'Unknown', value: null }] }, date), null);
});

test('source text stays text in both spreadsheet cells and SVG', () => {
  const name = ' =1+1,"<script>" & β';
  const files = chartFiles({
    kind: 'trials-by-sponsor',
    disease: { ...disease, name },
    rows: [{ label: 'Companies', value: 12 }],
  }, date)!;
  assert.equal(files.path, '/diseases/example/#trials-by-sponsor');
  assert.ok(files.csv.includes(`"' =1+1,""<script>"" & β"`));
  assert.ok(!files.svg.includes('<script>'));
  assert.ok(files.svg.includes('&lt;script&gt;" &amp; β'));
  assert.ok(files.svg.includes('Companies: 12'));
  assert.ok(!files.citation.includes('localhost'));
});
