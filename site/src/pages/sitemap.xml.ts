import type { APIContext } from 'astro';
import { LETTERS, letterOf, loadDataset } from '../lib/data';
import { diseaseUrl } from '../lib/disease';

// A sitemap needs absolute URLs, so it is only meaningful once SITE_URL is set.
export function GET({ site }: APIContext) {
  const base = site ?? new URL('http://localhost:4321/');
  const { diseases } = loadDataset();
  const letters = new Set(diseases.map((d) => letterOf(d.name)));
  const paths = [
    '/',
    '/diseases/',
    '/burden/',
    '/global-burden/',
    '/new-medicines/',
    '/us-approvals/',
    '/about/',
    ...LETTERS.filter((l) => letters.has(l)).map((l) => `/browse/${l.toLowerCase()}/`),
    ...diseases.map((d) => diseaseUrl(d.slug)),
  ];
  const body =
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    paths.map((p) => `  <url><loc>${new URL(p, base).href}</loc></url>`).join('\n') +
    '\n</urlset>\n';
  return new Response(body, { headers: { 'content-type': 'application/xml; charset=utf-8' } });
}
