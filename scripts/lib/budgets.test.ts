import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCssTotal, checkFileCount, checkHtml, checkJsFile, isTarget } from './budgets.ts';

const page = (body: string, head = '') =>
  `<!DOCTYPE html><html lang="en"><head><title>T</title>${head}</head><body>${body}</body></html>`;

test('a clean page passes', () => {
  assert.deepEqual(checkHtml('index.html', page('<h1>Hello</h1><script type="module" src="/_astro/a.js"></script>')), []);
});

test('flags missing or repeated h1, title and lang', () => {
  assert.match(checkHtml('a.html', page('<p>no heading</p>')).join(), /exactly one <h1>, found 0/);
  assert.match(checkHtml('a.html', page('<h1>a</h1><h1>b</h1>')).join(), /found 2/);
  assert.match(checkHtml('a.html', '<html><head></head><body><h1>x</h1></body></html>').join(), /lang.*title|title/s);
});

test('flags inline scripts, inline styles and style attributes', () => {
  assert.match(checkHtml('a.html', page('<h1>x</h1><script>alert(1)</script>')).join(), /inline <script>/);
  assert.match(checkHtml('a.html', page('<h1>x</h1>', '<style>p{}</style>')).join(), /inline <style>/);
  assert.match(checkHtml('a.html', page('<h1 style="color:red">x</h1>')).join(), /style=""/);
});

test('flags resources from other domains but allows outbound and canonical links', () => {
  assert.match(checkHtml('a.html', page('<h1>x</h1><img src="https://cdn.example/a.png">')).join(), /another domain/);
  assert.match(checkHtml('a.html', page('<h1>x</h1>', '<link rel="stylesheet" href="//fonts.example/a.css">')).join(), /another domain/);
  assert.deepEqual(checkHtml('a.html', page('<h1>x</h1><a href="https://who.int">WHO</a>')), []);
  assert.deepEqual(checkHtml('a.html', page('<h1>x</h1>', '<link rel="canonical" href="https://example.org/a/">')), []);
  assert.match(checkHtml('a.html', page('<h1>x</h1>', '<link rel="icon" href="https://cdn.example/i.svg">')).join(), /another domain/);
});

test('pages may load at most one script', () => {
  const one = page('<h1>ALS</h1><script type="module" src="/_astro/search.js"></script>');
  assert.deepEqual(checkHtml('diseases/als/index.html', one), []);
  const two = page('<h1>ALS</h1><script type="module" src="/_astro/a.js"></script><script src="/b.js"></script>');
  assert.match(checkHtml('diseases/als/index.html', two).join(), /at most one/);
});

test('file count, CSS and JS budgets', () => {
  assert.deepEqual(checkFileCount(20_000, 'cloudflare-free'), []);
  assert.match(checkFileCount(20_001, 'cloudflare-free').join(), /exceed/);
  assert.deepEqual(checkFileCount(20_001, 'full'), []);
  assert.match(checkCssTotal(31 * 1024).join(), /CSS/);
  assert.match(checkJsFile('a.js', 11 * 1024).join(), /a\.js/);
  assert.equal(isTarget('full'), true);
  assert.equal(isTarget('nope'), false);
});
