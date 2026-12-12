import type { DiseaseLink, TrialSummary } from './data.ts';
import { diseaseUrl } from './disease.ts';
import { num } from './format.ts';
import { SITE } from './site.ts';

export const phaseRows = (counts: TrialSummary['byPhase']) => [
  { label: 'Phase 1', note: 'Is it safe?', value: counts[1], fill: 'fill-phase-1' },
  { label: 'Phase 2', note: 'Does it work?', value: counts[2], fill: 'fill-phase-2' },
  { label: 'Phase 3', note: 'Large confirmation trials', value: counts[3], fill: 'fill-phase-3' },
];

interface Row {
  label: string;
  value: number | null;
  note?: string;
}

export type Chart = { rows: Row[] } & (
  | { kind: 'medicine-path' }
  | { kind: 'trials-by-phase' | 'direct-trials-by-phase' | 'trials-by-sponsor'; disease: DiseaseLink }
);

const trials = 'ClinicalTrials.gov';
const ema = 'European Medicines Agency';
const phaseColors = ['#a4dcca', '#52bc98', '#00835f', '#00835f'];

function csvField(value: string | number) {
  if (typeof value === 'number') return value;
  // A quoted formula can still execute in a spreadsheet.
  const safe = /^\s*[=+@-]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

function xml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** Use the very rows rendered on the page. Embed small files so the number of static assets stays constant. */
export function chartFiles(chart: Chart, date: string, site?: URL) {
  const { kind } = chart;
  const rows = chart.rows.filter((row): row is Row & { value: number } => row.value !== null);
  if (!rows.length || rows.length !== chart.rows.length) return null;

  const home = kind === 'medicine-path';
  const sponsor = kind === 'trials-by-sponsor';
  const direct = kind === 'direct-trials-by-phase';
  const title = home ? 'The path to a new medicine' : `Active drug trials by ${sponsor ? 'sponsor type' : 'phase'}`;
  const disease = home ? '' : chart.disease.name;
  const scope = home
    ? 'Active drug trials worldwide and new medicines with EU-wide approval in the last 12 months'
    : direct ? 'This disease only' : 'Including more specific forms';
  const sources = home ? `${trials} and the ${ema}` : `${trials} and the Mondo Disease Ontology`;
  // A ranked card can leave the home page. Its direct counts live on the disease page, too.
  const path = `${home ? '/' : diseaseUrl(chart.disease.slug)}#${kind}`;
  const url = site ? new URL(path, site).href : path;
  const name = disease ? `${title} for ${disease}${direct ? ' only' : ''}` : title;
  const citation = `${SITE.name}. ${name}.${direct ? '' : ` ${scope}.`} Data as of ${date} from ${sources}. ${url}`;
  const filename = `${home ? '' : chart.disease.slug + '-'}${kind}-${date}`;

  const csv = [
    'chart,disease,scope,category,count,sources,data_as_of,url',
    ...rows.map(({ label, value }, i) => {
      const source = home ? (i === 3 ? ema : trials) : sources;
      return [title, disease, scope, label, value, source, date, url].map(csvField).join(',');
    }),
  ].join('\r\n') + '\r\n';

  // Keep the graphic self-contained and let long disease names take more than one line.
  const lines = disease.match(/.{1,46}(?:\s|$)|.{1,46}/gu) ?? [];
  const top = 120 + lines.length * 26;
  const bottom = top + rows.length * 52;
  const max = Math.max(1, ...rows.map((row) => row.value));
  const colors = sponsor ? ['#00835f', '#428bd1', '#dc9a39'] : phaseColors;
  const marks = rows.map(({ label, value, note }, i) => {
    const y = top + i * 52;
    // The path mixes trials and approvals. Keep the steps without putting unlike counts on one scale.
    const mark = home
      ? `<circle cx="40" cy="${y}" r="7" fill="${colors[i]}"/>`
      : `<rect x="304" y="${y - 10}" width="${(420 * value) / max}" height="20" fill="${colors[i]}"/>`;
    return `${mark}
<text x="${home ? 64 : 32}" y="${y + 6}" font-size="18">${xml(label)}</text>
${home && note ? `<text x="260" y="${y + 6}" fill="#435653" font-size="16">${xml(note)}</text>` : ''}
<text x="808" y="${y + 6}" text-anchor="end" font-size="20" font-weight="bold">${num(value)}</text>`;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="${bottom + 84}" viewBox="0 0 840 ${bottom + 84}" role="img" aria-labelledby="title description" font-family="Arial, sans-serif" fill="#172523">
<title id="title">${xml(title)}${disease ? ' — ' + xml(disease) : ''}</title>
<desc id="description">${xml(rows.map((r) => r.label + ': ' + r.value).join(', ') + '. ' + citation)}</desc>
<rect width="100%" height="100%" fill="white"/>
<text x="32" y="46" font-weight="bold" font-size="28">${xml(title)}</text>
${lines.map((line, i) => `<text x="32" y="${78 + i * 26}" font-size="20">${xml(line)}</text>`).join('')}
<text x="32" y="${top - 39}" font-size="17" fill="#435653">${xml(scope)}</text>
${home ? `<path d="M40 ${top}v156" stroke="#d7dfdc" stroke-width="2"/>` : ''}
${marks.join('')}
<path d="M32 ${bottom - 9}H808" stroke="#d7dfdc"/>
<text x="32" y="${bottom + 21}" font-size="16" font-weight="bold">${xml(SITE.name)} · ${xml(date)}</text>
<text x="32" y="${bottom + 47}" font-size="16" fill="#435653">Data from ${xml(sources)}</text>
</svg>`;
  return { name, path, citation, filename, svg, csv };
}
