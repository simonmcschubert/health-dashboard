// The rules of the data contract in contract/types.ts. The pipeline runs them
// before it writes data/site/*.json, and the site runs them on whatever it
// loads (pipeline output or the sample fixture), so neither side trusts a cast.
// Every figure shown on the site must trace back to a named source, and a
// figure that is not known stays null instead of being invented.
import { eventKey, minusDays, validDate, validEvent } from './timeline.ts';
import type { Dataset, SponsorKind, TrialRef } from './types.ts';
import { isEmaUrl, sourceUrl } from './urls.ts';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
/** ClinicalTrials.gov start dates may be year-month or year only. */
const PARTIAL_DATE = /^\d{4}(?:-\d{2}(?:-\d{2})?)?$/;
const TRIAL_STATUSES: TrialRef['status'][] = ['Recruiting', 'Active, not recruiting', 'Not yet recruiting', 'Enrolling by invitation'];
const SPONSOR_KINDS: SponsorKind[] = ['industry', 'academic', 'government'];
/** Totals that come from trial and medicine data, so they are null exactly when the dataset is sample data. */
const DATA_TOTALS = ['withMedicines', 'withTrials', 'activeTrials', 'newMedicines12m'] as const;

type Json = Record<string, any>;
type Fail = (message: string) => void;

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
const isCount = (value: unknown) => Number.isInteger(value) && (value as number) >= 0;
const isBool = (value: unknown) => typeof value === 'boolean';
const isTextList = (value: unknown) => Array.isArray(value) && value.every(isText);
const isPhaseCounts = (value: unknown) => isObject(value) && [1, 2, 3].every((p) => isCount(value[p]));

function checkSources(sources: unknown, fail: Fail, what: string) {
  if (!Array.isArray(sources) || sources.length === 0) return fail(`${what} needs at least one source`);
  for (const s of sources) {
    if (!isText(s?.label)) fail(`every ${what} source needs a label`);
    const url = sourceUrl(s?.url);
    if (!url) fail(`every ${what} source needs an https URL`);
    else if (what === 'relatedMedicines' && !isEmaUrl(s.url)) fail('relatedMedicines needs EMA links');
    else if (what === 'relatedTrials' && url.origin !== 'https://clinicaltrials.gov') fail('relatedTrials needs ClinicalTrials.gov links');
  }
}

/** Links must point to a disease that has a page, so the site never links to a missing page. */
function checkLinks(links: unknown, pages: Set<string>, fail: Fail, what: string) {
  if (!Array.isArray(links)) return fail(`${what} must be a list of links`);
  for (const link of links) {
    if (!isText(link?.name) || typeof link?.slug !== 'string') fail(`every ${what} link needs a slug and a name`);
    else if (!pages.has(link.slug)) fail(`${what} links to "${link.slug}", which has no page`);
  }
}

function checkTrials(t: unknown, fail: Fail) {
  if (!isObject(t)) return fail('trials must be a trial summary or null');
  if (!isCount(t.total) || !isCount(t.recruiting) || t.recruiting > t.total) {
    fail('trials.total and trials.recruiting must be whole numbers, recruiting no larger than the total');
  }
  if (!isCount(t.direct) || t.direct > t.total) fail('trials.direct must be a whole number no larger than the total');
  if (!isPhaseCounts(t.byPhase) || !isPhaseCounts(t.directByPhase)) fail('trials.byPhase and trials.directByPhase need counts for phases 1–3');
  if (!isObject(t.byKind) || !SPONSOR_KINDS.every((k) => isCount(t.byKind[k]))) fail('trials.byKind needs a count per sponsor kind');
  if (!Array.isArray(t.sponsors) || !t.sponsors.every((s) => isText(s?.name) && SPONSOR_KINDS.includes(s?.kind) && isCount(s?.count))) {
    fail('every trial sponsor needs a name, a kind and a count');
  }
  if (!Array.isArray(t.list)) return fail('trials.list must be an array');
  if (t.list.length > t.total) fail('trials.list cannot hold more trials than the total');
  for (const ref of t.list) {
    if (!/^NCT\d{8}$/.test(ref?.nct ?? '')) fail('every listed trial needs an NCT number');
    else if (
      typeof ref.title !== 'string' ||
      ![1, 2, 3].includes(ref.phase) ||
      !isText(ref.phaseLabel) ||
      !TRIAL_STATUSES.includes(ref.status) ||
      !isText(ref.sponsor) ||
      !SPONSOR_KINDS.includes(ref.sponsorKind) ||
      (ref.start !== null && !PARTIAL_DATE.test(ref.start ?? '')) ||
      !['actual', 'estimated', 'unknown'].includes(ref.startType) ||
      !isTextList(ref.interventions)
    ) {
      fail(`listed trial ${ref.nct} needs a title, phase, status, sponsor, start date or null, and interventions`);
    }
  }
}

function checkMedicines(medicines: unknown, fail: Fail) {
  if (!Array.isArray(medicines)) return fail('medicines must be a list or null');
  for (const m of medicines) {
    if (
      !isText(m?.substance) ||
      !isTextList(m?.names) ||
      m.names.length === 0 ||
      !ISO_DATE.test(m?.firstAuthorised ?? '') ||
      !isBool(m?.orphan) ||
      (m.orphanSource !== undefined && (!m.orphan || !isText(m.orphanSource?.label) || !isEmaUrl(m.orphanSource?.url))) ||
      !isBool(m?.advancedTherapy) ||
      !isEmaUrl(m?.url)
    ) {
      fail('every medicine needs a substance, brand names, an ISO authorisation date, its flags and an EMA URL');
    }
  }
}

function checkUsApprovals(feed: unknown, today: string, fail: Fail) {
  if (!isObject(feed) || !validDate(feed.asOf) || !Array.isArray(feed.applications)) {
    return fail('usApprovals needs a source date and application list');
  }
  if (!validDate(today)) return fail('US approvals need a valid build date');
  const since = minusDays(today, 364);
  const seen = new Set<string>();
  let previous = today;
  for (const row of feed.applications) {
    if (!isObject(row) || typeof row.application !== 'string' || !/^(NDA|BLA)\d{6}$/.test(row.application) ||
        seen.has(row.application) || !isText(row.sponsor) || !isTextList(row.names)) {
      return fail('each US approval needs a unique NDA or BLA number, sponsor and list of brand names');
    }
    if (!validDate(row.date) || row.date < since || row.date > previous || row.date > feed.asOf) {
      return fail('US approvals must be newest first, in the last 365 days and no later than the source date');
    }
    seen.add(row.application);
    previous = row.date;
  }
}

function checkBurden(rows: unknown, pages: Set<string>, fail: Fail) {
  if (!Array.isArray(rows) || !rows.length) return fail('germanBurden2017 needs a non-empty ranking');
  const seen = new Set<number>();
  let previous = Infinity;
  for (const row of rows) {
    if (!isObject(row) || !isCount(row.rkiId) || seen.has(row.rkiId) || !isText(row.cause)) {
      return fail('each burden cause needs a unique RKI ID and name');
    }
    seen.add(row.rkiId);
    const { lower, dalys, upper, diseaseSlug } = row;
    if (![lower, dalys, upper].every(Number.isFinite) || lower < 0 || lower > dalys || dalys > upper) {
      fail(`RKI ${row.rkiId} needs DALYs within a non-negative uncertainty interval`);
    }
    if (dalys > previous) fail('burden causes must be ranked by descending DALYs');
    previous = dalys;
    if (diseaseSlug !== undefined && !pages.has(diseaseSlug)) fail(`RKI ${row.rkiId} links to a missing page`);
  }
}

function checkGlobalBurden(tables: unknown, fail: Fail) {
  const regions = [
    'Global', 'WHO African Region', 'WHO Region of the Americas', 'WHO South-East Asia Region',
    'WHO European Region', 'WHO Eastern Mediterranean Region', 'WHO Western Pacific Region',
  ];
  if (!Array.isArray(tables) || tables.length !== regions.length) return fail('expected global and six regional WHO rankings');
  for (const [index, region] of regions.entries()) {
    const table = tables[index];
    if (table?.region !== region || !Array.isArray(table.rows) || table.rows.length !== 21 || table.rows[0]?.cause !== 'All Causes') {
      return fail(`WHO ranking for ${region} needs the total and 20 causes`);
    }
    const seen = new Set<string>();
    let previous = Infinity;
    for (const row of table.rows) {
      if (!isText(row?.cause) || seen.has(row.cause) || row.dalysThousands > previous) {
        return fail(`WHO causes for ${region} must be unique and ranked by descending DALYs`);
      }
      if (![row.dalysThousands, row.share, row.per100k].every((v) => Number.isFinite(v) && v > 0) ||
          Math.abs(row.share - 100 * row.dalysThousands / table.rows[0].dalysThousands) > 0.000001) {
        return fail(`WHO estimates for ${region} need positive DALYs, rate and share consistent with the total`);
      }
      seen.add(row.cause);
      previous = row.dalysThousands;
    }
  }
}

function checkTimeline(events: unknown, today: string, fail: Fail) {
  if (!Array.isArray(events)) return fail('timeline must be a list or null');
  const seen = new Set<string>();
  let previous = today;
  for (const event of events) {
    if (!validEvent(event, today)) return fail('timeline needs valid source and observation dates, titles and source IDs');
    const key = eventKey(event);
    if (seen.has(key) || event.date > previous) return fail('timeline must be newest first without duplicate events');
    previous = event.date;
    seen.add(key);
  }
}

export function validSourceVersions(versions: unknown): versions is Dataset['sourceVersions'] {
  return isObject(versions) && ['mondo', 'clinicalTrials', 'ema', 'mesh'].every((k) => versions[k] === null || isText(versions[k]));
}

export function validateDataset(data: unknown): string[] {
  const errors: string[] = [];
  if (!isObject(data)) return ['dataset is not an object'];
  const { sample, diseases, generatedAt, sourceVersions, totals, recentApprovals } = data;
  if (!isBool(sample)) errors.push('"sample" must be true or false');
  if (typeof generatedAt !== 'string' || !ISO_DATE.test(generatedAt)) errors.push('"generatedAt" must be YYYY-MM-DD');
  if (!validSourceVersions(sourceVersions)) {
    errors.push('"sourceVersions" needs mondo, clinicalTrials, ema and mesh, each text or null');
  }
  if (!Array.isArray(diseases) || diseases.length === 0) return [...errors, '"diseases" must be a non-empty array'];

  // Sample data has no trial or medicine data behind it, so all of those figures stay null.
  // Pipeline output knows all of them.
  const known = (value: unknown, what: string, fail: Fail = (message) => errors.push(message)) => {
    if (sample === true && value !== null) fail(`${what} must be null in sample data`);
    if (sample === false && value === null) fail(`${what} must be known in pipeline output`);
    return value !== null;
  };

  if (!isObject(totals)) errors.push('"totals" must be an object');
  else {
    for (const key of ['humanDiseases', 'diseasePages'] as const) {
      if (!isCount(totals[key])) errors.push(`totals.${key} must be a whole number`);
    }
    if (totals.diseasePages !== diseases.length) errors.push('totals.diseasePages must equal the number of diseases');
    for (const key of DATA_TOTALS) {
      if (known(totals[key], `totals.${key}`) && !isCount(totals[key])) errors.push(`totals.${key} must be a whole number`);
    }
    if (known(totals.trialsByPhase, 'totals.trialsByPhase') && !isPhaseCounts(totals.trialsByPhase)) {
      errors.push('totals.trialsByPhase needs counts for phases 1–3');
    }
  }

  const pages = new Set<string>();
  diseases.forEach((d: Json, i: number) => {
    const fail: Fail = (message) => errors.push(`diseases[${i}] (${String(d?.slug ?? '?')}): ${message}`);
    if (!isObject(d)) return fail('is not an object');
    if (typeof d.slug !== 'string' || !SLUG.test(d.slug)) fail('slug must be lowercase words joined by hyphens');
    else if (pages.has(d.slug)) fail('duplicate slug');
    else pages.add(d.slug);
  });

  diseases.forEach((d: Json, i: number) => {
    if (!isObject(d)) return;
    const fail: Fail = (message) => errors.push(`diseases[${i}] (${String(d.slug ?? '?')}): ${message}`);
    if (!/^MONDO:\d{7}$/.test(d.id ?? '')) fail('id must be a Mondo ID such as MONDO:0005231');
    if (!isText(d.name)) fail('"name" must be a non-empty string');
    if (d.definition !== null && !isText(d.definition)) fail('"definition" must be text or null');
    if (!isTextList(d.synonyms)) fail('"synonyms" must be a list of text');
    if (!isBool(d.rare)) fail('"rare" must be true or false');
    checkSources(d.sources, fail, 'disease');
    checkLinks(d.broader, pages, fail, 'broader');
    if (Array.isArray(d.broader)) {
      for (const parent of d.broader) {
        for (const key of ['relatedMedicines', 'relatedTrials']) {
          const matches = parent?.[key];
          if (matches === undefined) continue;
          if (sample) fail(`${key} must be absent in sample data`);
          if (!isCount(matches?.count) || matches.count < 1 || matches.count < matches.examples?.length) {
            fail(`${key} needs a positive count covering its examples`);
          }
          checkSources(matches?.examples, fail, key);
        }
      }
    }
    checkLinks(d.narrower, pages, fail, 'narrower');
    if (known(d.trials, 'trials', fail)) checkTrials(d.trials, fail);
    if (known(d.medicines, 'medicines', fail)) checkMedicines(d.medicines, fail);
    if (known(d.timeline, 'timeline', fail)) checkTimeline(d.timeline, generatedAt, fail);
    if (d.curated !== null) {
      const c = isObject(d.curated) ? d.curated : {};
      for (const field of ['treatment', 'prevention']) {
        if (c[field] !== null && !isText(c[field])) fail(`curated.${field} must be text or null`);
      }
      checkSources(c.sources, fail, 'curated');
    }
  });

  if (known(data.germanBurden2017, 'germanBurden2017')) checkBurden(data.germanBurden2017, pages, (message) => errors.push(message));
  if (known(data.globalBurden2023, 'globalBurden2023')) checkGlobalBurden(data.globalBurden2023, (message) => errors.push(message));
  if (known(data.usApprovals, 'usApprovals')) checkUsApprovals(data.usApprovals, generatedAt, (message) => errors.push(message));
  if (known(recentApprovals, 'recentApprovals')) {
    if (!Array.isArray(recentApprovals)) errors.push('"recentApprovals" must be an array or null');
    else {
      recentApprovals.forEach((a: Json, i: number) => {
        const fail: Fail = (message) => errors.push(`recentApprovals[${i}]: ${message}`);
        if (!isText(a?.name) || !ISO_DATE.test(a?.date ?? '') || !isEmaUrl(a?.url)) fail('needs a name, an ISO date and an EMA URL');
        if (typeof a?.substance !== 'string' || !isTextList(a?.areas)) fail('needs a substance and a list of areas');
        if (!['newSubstance', 'orphan', 'advancedTherapy', 'conditional'].every((k) => isBool(a?.[k]))) fail('needs all four flags');
        checkLinks(a?.diseases, pages, fail, 'approval');
      });
    }
  }
  return errors;
}

/**
 * Checks search rows against the dataset they were built with. Run validateDataset first.
 * Every human disease needs a row. Page names and statuses must match even
 * when an old index would still point to valid URLs.
 */
export function validateSearch(rows: unknown, dataset: Dataset): string[] {
  if (!Array.isArray(rows) || rows.length === 0) return ['search must be a non-empty array'];
  const errors: string[] = [];
  if (rows.length !== dataset.totals.humanDiseases) errors.push('search length must equal totals.humanDiseases');
  const pages = new Map(dataset.diseases.map((d) => [d.slug, d]));
  const listed = new Set<string>();
  rows.forEach((row: unknown, i: number) => {
    const fail: Fail = (message) => errors.push(`search[${i}]: ${message}`);
    if (!Array.isArray(row) || row.length !== 5) return fail('must be [name, slug, status, synonyms, via]');
    const [name, slug, status, synonyms, via] = row;
    if (!isText(name)) fail('name must be text');
    if (slug !== null) {
      const page = pages.get(slug);
      if (!page) fail(`slug "${slug}" has no page`);
      else {
        if (listed.has(slug)) fail(`duplicate slug "${slug}"`);
        listed.add(slug);
        if (page.name !== name) fail('name does not match the page');
        const expected = dataset.sample ? null : page.medicines?.length ? 2 : page.trials?.total ? 1 : 0;
        if (status !== expected) fail('status does not match the page');
      }
    }
    if (dataset.sample ? status !== null : ![0, 1, 2].includes(status)) {
      fail(dataset.sample ? 'status must be null in sample data' : 'status must be 0, 1 or 2');
    }
    if (!isTextList(synonyms)) fail('synonyms must be a list of text');
    if (via !== null) {
      if (slug !== null) fail('a row with a page has no via');
      else if (!Number.isInteger(via) || !Array.isArray(rows[via]) || rows[via][1] === null) fail('via must point to a row with a page');
    }
  });
  for (const slug of pages.keys()) if (!listed.has(slug)) errors.push(`disease page "${slug}" has no search row`);
  return errors;
}
