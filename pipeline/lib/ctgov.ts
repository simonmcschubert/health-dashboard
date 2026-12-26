// Fetches interventional drug trials from the ClinicalTrials.gov API (v2).
// https://clinicaltrials.gov/data-api/api
import type { Phase, SponsorKind, TrialRef } from '../../contract/types.ts';
import { DownloadPolicyError, fetchBytes } from './download.ts';

const API = 'https://clinicaltrials.gov/api/v2/studies';

export const ACTIVE_STATUSES = ['RECRUITING', 'ACTIVE_NOT_RECRUITING', 'NOT_YET_RECRUITING', 'ENROLLING_BY_INVITATION'];

const EVENT_FIELDS = [
  'NCTId', 'BriefTitle', 'Condition', 'ConditionMeshId', 'HasResults',
  'protocolSection.statusModule.startDateStruct',
  'protocolSection.statusModule.studyFirstPostDateStruct',
  'protocolSection.statusModule.resultsFirstPostDateStruct',
];

const FIELDS = [
  ...EVENT_FIELDS,
  'protocolSection.statusModule.overallStatus',
  'protocolSection.designModule.phases',
  'protocolSection.sponsorCollaboratorsModule.leadSponsor',
  'protocolSection.armsInterventionsModule.interventions',
];

// A second, smaller query covers recent postings at every status, including
// completed and terminated studies. It never feeds the active trial counts.
export function studiesUrl(pageToken?: string, postedSince?: string, updatedSince?: string): string {
  const params = new URLSearchParams({
    format: 'json',
    pageSize: '1000',
    fields: (postedSince ? EVENT_FIELDS : FIELDS).join(','),
    'query.term': 'AREA[StudyType]INTERVENTIONAL',
    'filter.advanced':
      'AREA[Phase](EARLY_PHASE1 OR PHASE1 OR PHASE2 OR PHASE3) AND AREA[InterventionType](DRUG OR BIOLOGICAL OR GENETIC)',
  });
  if (postedSince) {
    const range = `RANGE[${postedSince}, MAX]`;
    const filters = [`AREA[StudyFirstPostDate]${range}`, `AREA[ResultsFirstPostDate]${range}`];
    if (updatedSince) filters.push(`AREA[LastUpdatePostDate]RANGE[${updatedSince}, MAX]`);
    params.set('filter.advanced', params.get('filter.advanced') + ` AND (${filters.join(' OR ')})`);
  } else {
    params.set('filter.overallStatus', ACTIVE_STATUSES.join(','));
  }
  if (pageToken) params.set('pageToken', pageToken);
  return `${API}?${params}`;
}

export interface Trial extends TrialRef {
  conditions: string[];
  meshIds: string[];
}

const STATUS: Record<string, TrialRef['status']> = {
  RECRUITING: 'Recruiting',
  ACTIVE_NOT_RECRUITING: 'Active, not recruiting',
  NOT_YET_RECRUITING: 'Not yet recruiting',
  ENROLLING_BY_INVITATION: 'Enrolling by invitation',
};

const PHASE: Record<string, Phase> = { EARLY_PHASE1: 1, PHASE1: 1, PHASE2: 2, PHASE3: 3 };
const PHASE_NAME: Record<string, string> = { EARLY_PHASE1: 'Early phase 1', PHASE1: '1', PHASE2: '2', PHASE3: '3' };

export function sponsorKind(sponsorClass: string | undefined): SponsorKind {
  if (sponsorClass === 'INDUSTRY') return 'industry';
  if (sponsorClass === 'NIH' || sponsorClass === 'FED' || sponsorClass === 'OTHER_GOV') return 'government';
  return 'academic';
}

export function phaseLabel(phases: string[]): string {
  if (phases.length === 1 && phases[0] === 'EARLY_PHASE1') return 'Early phase 1';
  const names = phases.map((p) => PHASE_NAME[p]).filter(Boolean);
  return `Phase ${names.join('/')}`;
}

type Json = Record<string, any>;

function conditions(study: Json) {
  return {
    conditions: (study.protocolSection?.conditionsModule?.conditions ?? []).map((c: string) => String(c).trim()).filter(Boolean),
    meshIds: (study.derivedSection?.conditionBrowseModule?.meshes ?? [])
      .map((m: Json) => m?.id)
      .filter((id: unknown) => typeof id === 'string'),
  };
}

export interface TimelineStudy extends Pick<Trial, 'nct' | 'title' | 'conditions' | 'meshIds'> {
  // Null retracts a previously reported event. Absent fields (older caches)
  // supply no new evidence.
  registration?: string | null;
  start?: string | null;
  results?: string | null;
}

/** Never use a submission date, completion date or estimated start as a milestone. */
export function timelineStudy(study: Json): TimelineStudy {
  const { identificationModule: id, statusModule: status } = study.protocolSection;
  const actual = (field?: Json) => field?.type === 'ACTUAL' ? field.date : field ? null : undefined;
  return {
    nct: id.nctId,
    title: id.briefTitle?.trim() || id.nctId,
    registration: actual(status?.studyFirstPostDateStruct),
    start: actual(status?.startDateStruct),
    results: study.hasResults === false ? null : study.hasResults === true ? actual(status?.resultsFirstPostDateStruct) : undefined,
    ...conditions(study),
  };
}

/** Returns null for studies that fall outside the filter (no phase or status we count). */
export function normalizeStudy(study: Json): Trial | null {
  const p = study.protocolSection ?? {};
  const nct: string | undefined = p.identificationModule?.nctId;
  const status = STATUS[p.statusModule?.overallStatus];
  const phases: string[] = (p.designModule?.phases ?? []).filter((x: string) => x in PHASE);
  if (!nct || !status || phases.length === 0) return null;

  const startType = p.statusModule?.startDateStruct?.type;
  const interventions: string[] = [];
  for (const item of p.armsInterventionsModule?.interventions ?? []) {
    if (!['DRUG', 'BIOLOGICAL', 'GENETIC'].includes(item?.type)) continue;
    const name = String(item.name ?? '').trim();
    if (name && !/placebo/i.test(name) && !interventions.includes(name)) interventions.push(name);
  }

  return {
    nct,
    title: String(p.identificationModule?.briefTitle ?? '').trim(),
    phase: Math.max(...phases.map((x) => PHASE[x])) as Phase,
    phaseLabel: phaseLabel(phases),
    status,
    sponsor: String(p.sponsorCollaboratorsModule?.leadSponsor?.name ?? 'Unknown sponsor').trim(),
    sponsorKind: sponsorKind(p.sponsorCollaboratorsModule?.leadSponsor?.class),
    start: p.statusModule?.startDateStruct?.date ?? null,
    startType: startType === 'ACTUAL' ? 'actual' : startType === 'ESTIMATED' ? 'estimated' : 'unknown',
    interventions: interventions.slice(0, 6),
    ...conditions(study),
  };
}

interface CachedTrials {
  dataTimestamp: string | null;
  studies: Json[];
  postings?: Json[]; // Absent in caches from before timelines.
}

export interface FetchedTrials extends CachedTrials {
  postings: Json[];
}

// A study can appear in both queries, but only once within each query.
function checkStudies(studies: unknown, seen = new Set<string>()): asserts studies is Json[] {
  if (!Array.isArray(studies) || !studies.length) throw new Error('Empty ClinicalTrials.gov study list');
  for (const study of studies) {
    const id = study?.protocolSection?.identificationModule?.nctId;
    if (typeof id !== 'string' || !/^NCT\d{8}$/.test(id)) throw new Error('Invalid ClinicalTrials.gov study ID');
    if (seen.has(id)) throw new Error(`Duplicate ClinicalTrials.gov study ${id}`);
    seen.add(id);
  }
}

export function parseTrialCache(json: unknown): CachedTrials {
  const cache = json as CachedTrials;
  checkStudies(cache?.studies);
  if (cache.postings !== undefined) checkStudies(cache.postings);
  return cache;
}

async function getJson(url: string, attempts = 4) {
  for (let attempt = 1; ; attempt++) {
    try {
      const bytes = await fetchBytes(url, { accept: 'application/json', maxBytes: 8 * 1024 * 1024, timeoutMs: 60_000 });
      return { data: JSON.parse(bytes.toString('utf8')) as Json, size: bytes.length };
    } catch (error) {
      if (error instanceof DownloadPolicyError) throw error;
      if (attempt >= attempts) throw new Error(`ClinicalTrials.gov request failed: ${(error as Error).message}`);
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    }
  }
}

async function fetchPages(log: (message: string) => void, postedSince?: string, updatedSince?: string): Promise<Json[]> {
  const studies: Json[] = [];
  const ids = new Set<string>();
  const tokens = new Set<string>();
  let totalBytes = 0;
  let token: string | undefined;
  do {
    if (tokens.size >= 200) throw new Error('Too many ClinicalTrials.gov pages');
    const { data: page, size } = await getJson(studiesUrl(token, postedSince, updatedSince));
    totalBytes += size;
    // Bound the complete query too, even if a broken feed keeps returning new tokens.
    if (totalBytes > 128 * 1024 * 1024) throw new Error('ClinicalTrials.gov query exceeded its limit');
    if (page.studies?.length > 1000) throw new Error('Invalid ClinicalTrials.gov page size');
    checkStudies(page.studies, ids);
    studies.push(...page.studies);
    token = page.nextPageToken;
    if (token !== undefined) {
      if (typeof token !== 'string' || !token) throw new Error('Invalid ClinicalTrials.gov page token');
      if (tokens.has(token)) throw new Error('Repeated ClinicalTrials.gov page token');
      tokens.add(token);
    }
    log(`ClinicalTrials.gov: ${studies.length} ${postedSince ? 'recent postings or updates' : 'active studies'}`);
  } while (token);
  return studies;
}

export async function fetchTrials(since: string, updatedSince: string | undefined, log: (message: string) => void): Promise<FetchedTrials> {
  const { data: version } = await getJson('https://clinicaltrials.gov/api/v2/version');
  const studies = await fetchPages(log);
  const postings = await fetchPages(log, since, updatedSince);
  return { dataTimestamp: version.dataTimestamp ?? null, studies, postings };
}
