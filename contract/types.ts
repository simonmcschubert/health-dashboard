// The data contract between the pipeline (pipeline/) and the site (site/).
// The pipeline writes these shapes to data/site/*.json; the site only reads them.
// contract/validate.ts holds the rules both sides enforce.
//
// Only sample data has unknown trial and medicine figures. Pipeline output
// uses a trial total of 0 or an empty medicine list for no matches.

export interface Source {
  label: string;
  url: string;
}

/** Independent assessments. Null means the reviewed sources give too little information. */
export interface Curated {
  /** Keep a cure percentage in the same sentence as the patients and treatment it applies to. */
  treatment: string | null;
  prevention: string | null;
  sources: Source[];
}

export type Phase = 1 | 2 | 3;

/** The historical "academic" key includes all other and unknown registry classes. */
export type SponsorKind = 'industry' | 'academic' | 'government';

export interface TrialRef {
  nct: string;
  title: string;
  /** Highest phase, used for counting. */
  phase: Phase;
  /** As registered, for example "Phase 1/2". */
  phaseLabel: string;
  status: 'Recruiting' | 'Active, not recruiting' | 'Not yet recruiting' | 'Enrolling by invitation';
  sponsor: string;
  sponsorKind: SponsorKind;
  /** ISO date, possibly year-month only. */
  start: string | null;
  startType: 'actual' | 'estimated' | 'unknown';
  interventions: string[];
}

export interface TrialSummary {
  /** Active interventional drug trials in phases 1–3, including trials for narrower forms of the disease. */
  total: number;
  /** Trials registered for exactly this disease. */
  direct: number;
  byPhase: { 1: number; 2: number; 3: number };
  /** Phase counts for the trials registered for exactly this disease. */
  directByPhase: { 1: number; 2: number; 3: number };
  recruiting: number;
  byKind: { industry: number; academic: number; government: number };
  sponsors: { name: string; kind: SponsorKind; count: number }[];
  /** Most advanced first, capped. */
  list: TrialRef[];
}

/** Current EU-wide approvals matched by therapeutic area, grouped by active substance. */
export interface MedicineGroup {
  substance: string;
  /** Brand names, originator first. */
  names: string[];
  /** ISO date of the earliest EU authorisation in the group. */
  firstAuthorised: string;
  orphan: boolean;
  /** Source when a different product in the group holds the orphan designation. */
  orphanSource?: Source;
  advancedTherapy: boolean;
  /** EMA page of the earliest medicine in the group. */
  url: string;
}

export interface DiseaseLink {
  slug: string;
  name: string;
}

/** Direct matches to the broader term, excluding this page's roll-up and earlier parents. */
export interface BroaderDisease extends DiseaseLink {
  relatedMedicines?: { count: number; examples: Source[] };
  relatedTrials?: { count: number; examples: Source[] };
}

/** Source dates and the first day the pipeline observed each event are distinct. */
export type TimelineEvent = {
  date: string;
  firstSeen: string;
  title: string;
} & (
  | { kind: 'registration' | 'start' | 'results'; nct: string }
  | { kind: 'approval'; product: string; url: string }
);

export interface Disease {
  /** Mondo ID, for example MONDO:0005231. */
  id: string;
  slug: string;
  name: string;
  definition: string | null;
  synonyms: string[];
  rare: boolean;
  /** Total 0 when no active trial matched. Null when not known (sample data). */
  trials: TrialSummary | null;
  /** Matches in EMA data, including narrower forms. Empty for no matches, null for unknown (sample data). */
  medicines: MedicineGroup[] | null;
  /** Recent events of each kind, newest first. Null for the sample. */
  timeline: TimelineEvent[] | null;
  /** Null when this disease has not been reviewed, regardless of trials or medicines. */
  curated: Curated | null;
  broader: BroaderDisease[];
  narrower: DiseaseLink[];
  /** Every disease needs at least one source for what its page shows. */
  sources: Source[];
}

export interface Approval {
  name: string;
  substance: string;
  date: string;
  /** No earlier approval in EMA data has this active substance. */
  newSubstance: boolean;
  orphan: boolean;
  advancedTherapy: boolean;
  conditional: boolean;
  url: string;
  areas: string[];
  diseases: DiseaseLink[];
}

/** Earliest approved original submission for each US NDA or BLA in Drugs@FDA. */
export interface UsApprovals {
  asOf: string;
  applications: { application: string; date: string; names: string[]; sponsor: string }[];
}

export interface Totals {
  humanDiseases: number;
  diseasePages: number;
  /** The figures below are null when not known (sample data). */
  withMedicines: number | null;
  withTrials: number | null;
  activeTrials: number | null;
  /** All active trials by highest phase. */
  trialsByPhase: { 1: number; 2: number; 3: number } | null;
  newMedicines12m: number | null;
}

/** RKI BURDEN 2020, cause level 3. Absolute DALYs and their 95% uncertainty interval. */
export interface BurdenCause {
  rkiId: number;
  cause: string;
  dalys: number;
  lower: number;
  upper: number;
  diseaseSlug?: string;
}

/** WHO Global Health Estimates, 2023. All causes first, then ranks 1–20. Share is a percentage. */
export interface BurdenRanking {
  region: string;
  rows: { cause: string; dalysThousands: number; share: number; per100k: number }[];
}

export interface Dataset {
  /** True while the site runs on hand-written fixtures instead of pipeline output. */
  sample: boolean;
  generatedAt: string;
  sourceVersions: { mondo: string | null; clinicalTrials: string | null; ema: string | null; mesh: string | null };
  totals: Totals;
  diseases: Disease[];
  /** Null when not known (sample data). */
  recentApprovals: Approval[] | null;
  /** Separate from EU medicine matches and counts. Null in the sample. */
  usApprovals: UsApprovals | null;
  /** German national estimates in descending order. Null in the sample. */
  germanBurden2017: BurdenCause[] | null;
  /** Global and six WHO regional tables. Null in the sample. */
  globalBurden2023: BurdenRanking[] | null;
}

/** What a search row's status number means: its index in this list. */
export const SEARCH_STATUS = ['none', 'trials', 'medicines'] as const;

/**
 * One row per human disease, for search: [name, slug or null, status, synonyms, via].
 * Status, counting narrower forms: 2 has EMA medicine matches, 1 has active trials, 0 neither
 * (see SEARCH_STATUS), null not known (sample data).
 * `via` is the row index of the nearest broader disease with a page, for diseases without one.
 */
export type SearchRow = [name: string, slug: string | null, status: 0 | 1 | 2 | null, synonyms: string[], via: number | null];
