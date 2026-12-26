// Builds data/site/dataset.json and data/site/search.json from open data.
// Usage:
//   npm run pipeline                     download fresh sources, then build
//   npm run pipeline -- --offline        reuse the files already in data/raw
//   npm run pipeline -- --max-pages 500  publish fewer disease pages
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchTrials, normalizeStudy, parseTrialCache, timelineStudy, type Trial } from './lib/ctgov.ts';
import { parseEma } from './lib/ema.ts';
import { parseFda, readFdaExport } from './lib/fda.ts';
import { readHistory, writeHistory } from './lib/history.ts';
import { minusDays, validDate } from '../contract/timeline.ts';
import { joinData, type CuratedEntry } from './lib/join.ts';
import { parseMeshAscii } from './lib/mesh.ts';
import { humanDiseases, parseObo } from './lib/mondo.ts';
import { stageFiles } from './lib/stage.ts';
import { validateDataset, validateSearch } from '../contract/validate.ts';

const RAW = 'data/raw';
const OUT = 'data/site';
const HISTORY = 'data/history.jsonl';
const MESH_YEAR = '2025';

const SOURCES = {
  mondo: { file: 'mondo.obo', url: 'https://purl.obolibrary.org/obo/mondo.obo' },
  mesh: { file: `mesh-d${MESH_YEAR}.bin`, url: `https://nlmpubs.nlm.nih.gov/projects/mesh/${MESH_YEAR}/asciimesh/d${MESH_YEAR}.bin` },
  fda: { file: 'drugsfda.json.zip', url: 'https://download.open.fda.gov/drug/drugsfda/drug-drugsfda-0001-of-0001.json.zip' },
  ema: { file: 'ema-medicines.json', url: 'https://www.ema.europa.eu/en/documents/report/medicines-output-medicines_json-report_en.json' },
};
const TRIALS_FILE = 'ctgov-studies.json';

function args(argv: string[]) {
  const value = (flag: string) => {
    const i = argv.indexOf(flag);
    return i === -1 ? undefined : argv[i + 1];
  };
  const maxPages = Number(value('--max-pages') ?? 18_000);
  const today = value('--today') ?? new Date().toISOString().slice(0, 10);
  if (!Number.isInteger(maxPages) || maxPages < 1) throw new Error('--max-pages must be a positive whole number');
  if (!validDate(today)) throw new Error('--today must be YYYY-MM-DD');
  return { offline: argv.includes('--offline'), maxPages, today };
}

const log = (message: string) => console.log(`[pipeline] ${message}`);

async function download(url: string, path: string) {
  const response = await fetch(url, {
    headers: { 'user-agent': 'health-dashboard (open data pipeline)' },
    redirect: 'follow',
    signal: AbortSignal.timeout(300_000),
  });
  if (!response.ok) throw new Error(`Download failed (HTTP ${response.status}): ${url}`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length < 1000) throw new Error(`Download looks empty (${bytes.length} bytes): ${url}`);
  writeFileSync(path, bytes);
  log(`downloaded ${url} (${(bytes.length / 1e6).toFixed(1)} MB)`);
}

async function build(stage: (path: string) => string) {
  const { offline, maxPages, today } = args(process.argv.slice(2));
  mkdirSync(RAW, { recursive: true });
  mkdirSync(OUT, { recursive: true });

  function rawPath(file: string): string {
    const path = join(RAW, file);
    if (!offline) return stage(path);
    if (!existsSync(path)) throw new Error(`--offline: ${path} is missing. Run without --offline once.`);
    return path;
  }

  const previous = existsSync(HISTORY) ? readHistory(readFileSync(HISTORY, 'utf8'), today) : undefined;
  log(previous ? `using timeline snapshot from ${previous.asOf}` : 'starting a timeline baseline');

  if (!offline) {
    for (const source of Object.values(SOURCES)) await download(source.url, rawPath(source.file));
    // Overlap by a week to cover registry refresh delays. Updates include
    // older completed studies even when their first posting is out of range.
    const updatedSince = previous && minusDays(previous.asOf, 7);
    const fetched = await fetchTrials(minusDays(today, 365), updatedSince, log);
    writeFileSync(rawPath(TRIALS_FILE), JSON.stringify(fetched));
  }

  const usApprovals = parseFda(readFdaExport(readFileSync(rawPath(SOURCES.fda.file))), today);
  log(`Drugs@FDA ${usApprovals.asOf}: ${usApprovals.applications.length} original US approvals in the last 365 days`);

  const mondo = parseObo(readFileSync(rawPath(SOURCES.mondo.file), 'utf8'));
  const diseases = humanDiseases(mondo);
  if (!diseases.length) throw new Error('Mondo export has no human diseases');
  log(`Mondo ${mondo.version}: ${diseases.length} human diseases`);

  const mesh = parseMeshAscii(readFileSync(rawPath(SOURCES.mesh.file), 'utf8'));
  if (!mesh.heading.size) throw new Error('MeSH export has no descriptors');
  log(`MeSH ${MESH_YEAR}: ${mesh.heading.size} descriptors`);

  const emaJson = JSON.parse(readFileSync(rawPath(SOURCES.ema.file), 'utf8'));
  const medicines = parseEma(emaJson);
  const current = medicines.filter((m) => m.authorised).length;
  log(`EMA: ${current} authorised human medicines (${medicines.length - current} earlier authorisations kept for history)`);

  const fetched = parseTrialCache(JSON.parse(readFileSync(rawPath(TRIALS_FILE), 'utf8')));
  const trials = fetched.studies.map(normalizeStudy).filter((t): t is Trial => t !== null);
  log(`ClinicalTrials.gov ${fetched.dataTimestamp}: ${trials.length} active drug trials`);

  if (!fetched.postings) log('Older offline cache: run online for registrations and posted results.');
  const studyIndex = new Map([...fetched.studies, ...(fetched.postings ?? [])].map((s) => {
    const study = timelineStudy(s);
    return [study.nct, study];
  }));

  const curated = JSON.parse(readFileSync('pipeline/curated.json', 'utf8')) as CuratedEntry[];

  const { dataset, search, report, history } = joinData({
    previous,
    timelineStudies: [...studyIndex.values()],
    diseases,
    mesh,
    medicines,
    usApprovals,
    trials,
    curated,
    today,
    maxPages,
    versions: {
      mondo: mondo.version,
      clinicalTrials: fetched.dataTimestamp,
      ema: emaJson?.meta?.timestamp ?? null,
      mesh: MESH_YEAR,
    },
  });

  const errors = validateDataset(dataset);
  if (errors.length > 0) throw new Error(`Dataset is invalid:\n- ${errors.slice(0, 20).join('\n- ')}`);
  const searchErrors = validateSearch(search, dataset);
  if (searchErrors.length > 0) throw new Error(`Search rows are invalid:\n- ${searchErrors.slice(0, 20).join('\n- ')}`);

  if (!history.observations.length) throw new Error('Empty timeline snapshot');
  writeFileSync(stage(join(OUT, 'dataset.json')), JSON.stringify(dataset));
  writeFileSync(stage(join(OUT, 'search.json')), JSON.stringify(search));
  // Not published: a record of what did not match, for improving the matching.
  writeFileSync(stage(join('data', 'report.json')), JSON.stringify(report, null, 2));

  // Replaying older downloads must not replace a newer snapshot.
  if (!offline || !previous) writeFileSync(stage(HISTORY), writeHistory(history));
  log(`retained ${history.observations.length} timeline events`);

  const t = dataset.totals;
  log(`trials matched to a disease: ${report.trialsMatched} of ${trials.length}`);
  log(`medicines matched to a disease: ${report.medicinesMatched} of ${current}`);
  log(`EMA therapeutic areas without a disease match: ${report.unmatchedAreas.length}`);
  log(
    `wrote ${t.diseasePages} disease pages (${t.withTrials} with trials, ${t.withMedicines} with EU medicines), ` +
      `${search.length} search rows, ${t.newMedicines12m} new medicines in the last 12 months`,
  );
}

stageFiles('data', build).catch((error) => {
  console.error(`[pipeline] failed: ${(error as Error).message}`);
  process.exit(1);
});
