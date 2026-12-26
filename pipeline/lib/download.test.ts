import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fetchTrials } from './ctgov.ts';
import { fetchBytes } from './download.ts';

const source = 'https://source.example/data';
const options = { timeoutMs: 1000, maxBytes: 4, redirectOrigins: ['https://files.example'] };

test('follows approved HTTPS redirects, including relative ones, under one deadline', async (t) => {
  const requests: string[] = [];
  const signals = new Set<AbortSignal>();
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(init.redirect, 'manual');
    signals.add(init.signal!);
    requests.push(url);
    if (requests.length === 1) return Response.redirect('https://files.example/latest');
    if (requests.length === 2) return new Response(null, { status: 307, headers: { location: '/file' } });
    return new Response('data');
  });
  assert.equal((await fetchBytes(source, options)).toString(), 'data');
  assert.deepEqual(requests, [source, 'https://files.example/latest', 'https://files.example/file']);
  assert.equal(signals.size, 1);
});

test('rejects insecure or unexpected destinations before contacting them', async (t) => {
  const redirects = ['http://files.example/', 'https://other.example/', 'https://files.example:444/', 'https://user@files.example/'];
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => Response.redirect(redirects[requests++]));
  await assert.rejects(fetchBytes('http://source.example/data', options), /destination/);
  assert.equal(requests, 0);
  for (const _ of redirects) await assert.rejects(fetchBytes(source, options), /destination/);
  assert.equal(requests, redirects.length);
});

test('stops redirect loops and refuses partial downloads', async (t) => {
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return requests <= 6 ? Response.redirect('https://files.example/loop') : new Response('data', { status: 206 });
  });
  await assert.rejects(fetchBytes(source, options), /HTTP 302/);
  assert.equal(requests, 6);
  await assert.rejects(fetchBytes(source, options), /HTTP 206/);
});

test('counts actual bytes across chunks and cancels an oversized response', async (t) => {
  let cancelled = false;
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(Buffer.from('123'));
      controller.enqueue(Buffer.from('45'));
    },
    cancel() { cancelled = true; },
  }), { headers: { 'content-length': '2' } }));
  await assert.rejects(fetchBytes(source, options), /exceeds 4 bytes/);
  assert.ok(cancelled);
});

test('does not retry rejected registry destinations or oversized responses', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async () => Response.redirect('https://other.example/'));
  const run = () => fetchTrials('2026-01-01', undefined, () => {});
  await assert.rejects(run, /destination/);
  assert.equal(request.mock.callCount(), 1);
  request.mock.mockImplementation(async () => new Response(Buffer.alloc(8 * 1024 * 1024 + 1)));
  await assert.rejects(run, /exceeds/);
  assert.equal(request.mock.callCount(), 2);
});
