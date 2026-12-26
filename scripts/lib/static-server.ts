// A small static file server that mimics Cloudflare Workers static assets:
// directory-style URLs, trailing-slash redirects, 404.html, and _headers rules.
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, relative, sep } from 'node:path';

/** Both preview redirects and the smoke crawl must stay on the site, even after URL normalization. */
export function siteUrl(path: string, base: URL): URL | null {
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return null;
  const url = URL.parse(path, base);
  return url && url.origin === base.origin && !url.pathname.startsWith('//') ? url : null;
}

export interface HeaderRule {
  pattern: string;
  headers: [string, string][];
}

/** Parses a Cloudflare `_headers` file. Supports `*` splats; ignores comments. */
export function parseHeaders(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  for (const raw of text.split('\n')) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      rules.push({ pattern: raw.trim(), headers: [] });
      continue;
    }
    const current = rules.at(-1);
    const colon = raw.indexOf(':');
    if (!current || colon === -1) continue;
    current.headers.push([raw.slice(0, colon).trim(), raw.slice(colon + 1).trim()]);
  }
  return rules;
}

function patternToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

/** Headers for a path. A header set by several rules is joined with ", ", as Cloudflare does. */
export function headersFor(rules: HeaderRule[], pathname: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rule of rules) {
    if (!patternToRegExp(rule.pattern).test(pathname)) continue;
    for (const [name, value] of rule.headers) {
      const key = name.toLowerCase();
      result[key] = result[key] ? `${result[key]}, ${value}` : value;
    }
  }
  return result;
}

export type Resolved =
  | { kind: 'file'; file: string }
  | { kind: 'redirect'; location: string }
  | { kind: 'notfound' };

const HIDDEN = new Set(['_headers', '_redirects']);

export function resolvePath(root: string, pathname: string): Resolved {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return { kind: 'notfound' };
  }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.startsWith('//')) return { kind: 'notfound' };
  const target = normalize(join(root, decoded));
  if (target !== root && !target.startsWith(root + sep)) return { kind: 'notfound' };
  // Encoded separators and dot segments can alias a hidden configuration file.
  if (HIDDEN.has(relative(root, target))) return { kind: 'notfound' };

  const isFile = (p: string) => existsSync(p) && statSync(p).isFile();
  if (decoded.endsWith('/')) {
    const index = join(target, 'index.html');
    return isFile(index) ? { kind: 'file', file: index } : { kind: 'notfound' };
  }
  if (isFile(target)) return { kind: 'file', file: target };
  if (isFile(join(target, 'index.html'))) return { kind: 'redirect', location: `${pathname}/` };
  if (isFile(`${target}.html`)) return { kind: 'file', file: `${target}.html` };
  return { kind: 'notfound' };
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.woff2': 'font/woff2',
};

export interface RunningServer {
  url: string;
  close: () => Promise<void>;
}

export function startServer(options: { root: string; port?: number; host?: string }): Promise<RunningServer> {
  const root = normalize(options.root);
  const headersFile = join(root, '_headers');
  const rules = existsSync(headersFile) ? parseHeaders(readFileSync(headersFile, 'utf8')) : [];
  const host = options.host ?? '127.0.0.1';
  const base = new URL('http://localhost');

  const server = createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' }).end();
      return;
    }
    const url = siteUrl(req.url ?? '/', base);
    if (!url) {
      res.writeHead(400).end();
      return;
    }
    const { pathname } = url;
    const resolved = resolvePath(root, pathname);
    const headers = headersFor(rules, pathname);

    if (resolved.kind === 'redirect') {
      res.writeHead(307, { ...headers, location: resolved.location }).end();
      return;
    }
    const notFoundPage = join(root, '404.html');
    const file = resolved.kind === 'file' ? resolved.file : existsSync(notFoundPage) ? notFoundPage : null;
    const status = resolved.kind === 'file' ? 200 : 404;
    if (!file) {
      res.writeHead(404, headers).end('Not found');
      return;
    }
    const body = readFileSync(file);
    res.writeHead(status, {
      ...headers,
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'content-length': body.length,
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, host, () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : options.port;
      resolve({
        url: `http://${host}:${port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}
