// Joins diseases (Mondo), trials (ClinicalTrials.gov) and medicines (EMA) into the site dataset.
import type {
  Approval,
  BroaderDisease,
  Curated,
  Dataset,
  Disease,
  DiseaseLink,
  MedicineGroup,
  SearchRow,
  Source,
  TimelineEvent,
  TrialRef,
  TrialSummary,
  UsApprovals,
} from '../../contract/types.ts';
import { minusDays } from '../../contract/timeline.ts';
import { germanBurden } from './burden.ts';
import globalBurden2023 from '../global-burden-2023.json' with { type: 'json' };
import { observe, timeline, type History } from './history.ts';
import type { TimelineStudy, Trial } from './ctgov.ts';
import type { Medicine } from './ema.ts';
import { createMatcher } from './match.ts';
import { planPages } from './pages.ts';
import type { MeshIndex } from './mesh.ts';
import type { MondoTerm } from './mondo.ts';
import { displayName, normalize, substanceKey, substanceParts } from './text.ts';

export interface CuratedEntry extends Curated {
  id: string;
}

export interface JoinInput {
  diseases: MondoTerm[];
  mesh: MeshIndex;
  medicines: Medicine[];
  usApprovals: UsApprovals;
  trials: Trial[];
  timelineStudies?: TimelineStudy[];
  previous?: History;
  curated: CuratedEntry[];
  /** ISO date treated as "today", so output is reproducible. */
  today: string;
  versions: Dataset['sourceVersions'];
  /** Most disease pages to publish (Cloudflare Workers Free allows 20,000 files). */
  maxPages: number;
  /** Trials listed per disease page. */
  trialListSize?: number;
}

export interface JoinOutput {
  dataset: Dataset;
  history: History;
  search: SearchRow[];
  report: { unmatchedAreas: string[]; trialsMatched: number; medicinesMatched: number };
}

const STATUS_ORDER: Record<TrialRef['status'], number> = {
  Recruiting: 0,
  'Enrolling by invitation': 1,
  'Active, not recruiting': 2,
  'Not yet recruiting': 3,
};

// Reviewed search terms and spelling variants keyed by Mondo ID. Even exact
// abbreviations can mislead (e.g. COLD for COPD). Keep these out of matching.
const SEARCH_ALIASES: Record<string, string[]> = {
  'MONDO:0004976': ['ALS', "Lou Gehrig's disease"],
  'MONDO:0005002': ['COPD'],
  'MONDO:0005146': ['PTSD', 'posttraumatic stress disorder', 'post traumatic stress disorder'],
  'MONDO:0005301': ['MS'], // MeSH lists MS for multiple sclerosis. Mondo uses it for myeloid sarcoma.
  'MONDO:0005404': [
    'ME/CFS', 'ME-CFS', 'MECFS', 'CFS',
    'myalgic encephalomyelitis', 'myalgic encephalomyelitis/chronic fatigue syndrome',
  ],
  'MONDO:0007743': ['ADHD', 'attention-deficit/hyperactivity disorder', 'attention-deficit hyperactivity disorder'],
  'MONDO:0008487': ['PCOS', 'polycystic ovarian syndrome'],
  'MONDO:0018076': ['TB'],
};

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function countPhases(trials: Trial[]): TrialSummary['byPhase'] {
  const counts = { 1: 0, 2: 0, 3: 0 };
  for (const t of trials) counts[t.phase] += 1;
  return counts;
}

function trialOrder(a: Trial, b: Trial): number {
  return b.phase - a.phase ||
    STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
    (b.start ?? '').localeCompare(a.start ?? '') ||
    a.nct.localeCompare(b.nct);
}

function summariseTrials(trials: Trial[], direct: Trial[], listSize: number): TrialSummary {
  const byPhase = { 1: 0, 2: 0, 3: 0 };
  const byKind = { industry: 0, academic: 0, government: 0 };
  const sponsors = new Map<string, { name: string; kind: Trial['sponsorKind']; count: number }>();
  let recruiting = 0;
  for (const t of trials) {
    byPhase[t.phase] += 1;
    byKind[t.sponsorKind] += 1;
    if (t.status === 'Recruiting') recruiting += 1;
    const key = normalize(t.sponsor);
    const entry = sponsors.get(key) ?? { name: t.sponsor, kind: t.sponsorKind, count: 0 };
    entry.count += 1;
    sponsors.set(key, entry);
  }
  const list = [...trials]
    .sort(trialOrder)
    .slice(0, listSize)
    .map(({ conditions: _c, meshIds: _m, ...ref }) => ref);
  return {
    total: trials.length,
    direct: direct.length,
    byPhase,
    directByPhase: countPhases(direct),
    recruiting,
    byKind,
    sponsors: [...sponsors.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 8),
    list,
  };
}

const medicineKey = (m: Medicine) => substanceKey(m.substance) || normalize(m.name);

function groupMedicines(medicines: Medicine[]): MedicineGroup[] {
  const groups = new Map<string, Medicine[]>();
  for (const m of medicines) push(groups, medicineKey(m), m);
  return [...groups.values()]
    .map((items) => {
      const sorted = [...items].sort((a, b) => a.authorisedOn.localeCompare(b.authorisedOn) || a.name.localeCompare(b.name));
      const orphan = sorted.find((m) => m.orphan);
      return {
        substance: sorted[0].substance || sorted[0].name,
        names: [...new Set(sorted.map((m) => m.name))],
        firstAuthorised: sorted[0].authorisedOn,
        orphan: !!orphan,
        orphanSource: orphan && orphan !== sorted[0] ? { label: orphan.name, url: orphan.url } : undefined,
        advancedTherapy: sorted.some((m) => m.advancedTherapy),
        url: sorted[0].url,
      };
    })
    .sort((a, b) => b.firstAuthorised.localeCompare(a.firstAuthorised) || a.substance.localeCompare(b.substance));
}

export function joinData(input: JoinInput): JoinOutput {
  const { diseases, mesh, trials, curated, today, versions, maxPages } = input;
  // Current counts and the approvals feed exclude withdrawn products. The
  // timeline retains earlier observations independently of these counts.
  const medicines = input.medicines.filter((m) => m.authorised);
  const listSize = input.trialListSize ?? 25;
  const byId = new Map(diseases.map((d) => [d.id, d]));
  const match = createMatcher(diseases, mesh);

  const trialsByDisease = new Map<string, Trial[]>();
  let trialsMatched = 0;
  for (const trial of trials) {
    const ids = match.trial(trial);
    if (ids.length > 0) trialsMatched += 1;
    for (const id of ids) push(trialsByDisease, id, trial);
  }

  const medicinesByDisease = new Map<string, Medicine[]>();
  let medicinesMatched = 0;
  for (const medicine of medicines) {
    const ids = new Set(medicine.areas.flatMap(match.area));
    if (ids.size > 0) medicinesMatched += 1;
    for (const id of ids) push(medicinesByDisease, id, medicine);
  }

  const curatedById = new Map(curated.map((c) => [c.id, c]));
  for (const c of curated) {
    if (!byId.has(c.id)) throw new Error(`Curated entry ${c.id} is not a human disease in Mondo`);
  }

  // Roll data up to every broader disease, so "hepatitis C" includes "chronic hepatitis C".
  const ancestors = (id: string): Set<string> => {
    const seen = new Set<string>([id]);
    const queue = [id];
    while (queue.length > 0) {
      for (const parent of byId.get(queue.pop()!)?.parents ?? []) {
        if (byId.has(parent) && !seen.has(parent)) {
          seen.add(parent);
          queue.push(parent);
        }
      }
    }
    return seen;
  };
  const rollTrials = new Map<string, Set<Trial>>();
  const rollMedicines = new Map<string, Set<Medicine>>();
  const addAll = <T,>(target: Map<string, Set<T>>, id: string, items: T[]) => {
    for (const up of ancestors(id)) {
      const set = target.get(up) ?? new Set<T>();
      for (const item of items) set.add(item);
      target.set(up, set);
    }
  };
  for (const [id, list] of trialsByDisease) addAll(rollTrials, id, list);
  for (const [id, list] of medicinesByDisease) addAll(rollMedicines, id, list);

  const history = observe(input.previous, input.timelineStudies ?? [], medicines, match, today, versions);
  const directEvents = new Map<string, TimelineEvent[]>();
  for (const { event, diseases, retracted } of history.observations) {
    if (retracted) continue;
    for (const id of diseases) push(directEvents, id, event);
  }
  const rollEvents = new Map<string, Set<TimelineEvent>>();
  for (const [id, list] of directEvents) addAll(rollEvents, id, list);

  const plan = planPages(
    diseases,
    (id) => ({ trials: rollTrials.get(id)?.size ?? 0, medicines: rollMedicines.get(id)?.size ?? 0, curated: curatedById.has(id) }),
    maxPages,
  );
  const { link } = plan;

  const children = new Map<string, string[]>();
  for (const d of diseases) for (const parent of d.parents) push(children, parent, d.id);

  const pageLinks = (ids: string[]) => ids
    .map((id) => ({ id, page: link(id) }))
    .filter((entry): entry is { id: string; page: DiseaseLink } => entry.page !== null)
    .sort((a, b) => a.page.name.localeCompare(b.page.name))
    .slice(0, 12);

  // Use the full roll-up, including trials beyond the list limit. Only direct
  // parent matches qualify: a parent's roll-up also contains sibling diseases.
  function broaderLinks(d: MondoTerm, trials: Trial[], medicines: Medicine[]): BroaderDisease[] {
    const seenTrials = new Set(trials.map((t) => t.nct));
    const seenMedicines = new Set(medicines.map(medicineKey));
    return pageLinks(d.parents).map(({ id, page }) => {
      const parent: BroaderDisease = page;
      const extra = (medicinesByDisease.get(id) ?? []).filter((m) => !seenMedicines.has(medicineKey(m)));
      for (const m of extra) seenMedicines.add(medicineKey(m));
      if (extra.length) {
        const groups = groupMedicines(extra);
        parent.relatedMedicines = {
          count: groups.length,
          examples: groups.slice(0, 3).map((m) => ({ label: m.names[0], url: m.url })),
        };
      }
      const studies = (trialsByDisease.get(id) ?? []).filter((t) => {
        if (seenTrials.has(t.nct)) return false;
        seenTrials.add(t.nct);
        return true;
      });
      if (studies.length) {
        parent.relatedTrials = {
          count: studies.length,
          examples: studies.sort(trialOrder).slice(0, 3).map(({ nct }) => ({
            label: nct, url: `https://clinicaltrials.gov/study/${nct}`,
          })),
        };
      }
      return parent;
    });
  }

  const pages: Disease[] = plan.pages.map((d) => {
    const rolledTrials = rollTrials.get(d.id);
    const diseaseTrials = rolledTrials ? [...rolledTrials] : undefined;
    const rolledMedicines = rollMedicines.get(d.id);
    const diseaseMedicines = rolledMedicines ? [...rolledMedicines] : undefined;
    const c = curatedById.get(d.id) ?? null;
    const name = displayName(d.name);
    const sources: Source[] = [{ label: `Mondo Disease Ontology: ${d.id}`, url: `https://monarchinitiative.org/${d.id}` }];
    // Both registries also source counts of zero matches.
    sources.push({
      label: 'ClinicalTrials.gov, active interventional drug trials',
      url: 'https://clinicaltrials.gov/',
    });
    sources.push({
      label: 'European Medicines Agency (EMA), EU-wide medicine approvals',
      url: 'https://www.ema.europa.eu/en/medicines/download-medicine-data',
    });
    if (c) sources.push(...c.sources);
    return {
      id: d.id,
      slug: link(d.id)!.slug,
      name,
      definition: d.definition,
      synonyms: d.exactSynonyms.filter((s) => normalize(s) !== normalize(d.name)).slice(0, 5),
      rare: d.rare,
      // Every figure is known here: no matches means a total of 0 or an empty list, never null.
      trials: summariseTrials(diseaseTrials ?? [], trialsByDisease.get(d.id) ?? [], listSize),
      medicines: groupMedicines(diseaseMedicines ?? []),
      timeline: timeline(rollEvents.get(d.id)),
      curated: c ? { treatment: c.treatment, prevention: c.prevention, sources: c.sources } : null,
      broader: broaderLinks(d, diseaseTrials ?? [], diseaseMedicines ?? []),
      narrower: pageLinks(children.get(d.id) ?? []).map(({ page }) => page),
      sources,
    };
  });

  // New medicines authorised in the EU in the last 12 months, excluding generics and biosimilars.
  const since = minusDays(today, 365);
  // A new combination can contain only previously approved substances.
  const firstBySubstance = new Map<string, string>();
  for (const m of input.medicines) {
    for (const key of substanceParts(m.substance)) {
      const first = firstBySubstance.get(key);
      if (!first || m.authorisedOn < first) firstBySubstance.set(key, m.authorisedOn);
    }
  }
  const recentApprovals: Approval[] = medicines
    .filter((m) => !m.generic && !m.biosimilar && m.authorisedOn >= since && m.authorisedOn <= today)
    .sort((a, b) => b.authorisedOn.localeCompare(a.authorisedOn) || a.name.localeCompare(b.name))
    .map((m) => ({
      name: m.name,
      substance: m.substance,
      date: m.authorisedOn,
      newSubstance: substanceParts(m.substance).some((key) => firstBySubstance.get(key) === m.authorisedOn),
      orphan: m.orphan,
      advancedTherapy: m.advancedTherapy,
      conditional: m.conditional,
      url: m.url,
      areas: m.areas,
      diseases: [...new Set(m.areas.flatMap(match.area))]
        .map(link)
        .filter((l): l is DiseaseLink => l !== null),
    }));

  // Search covers every human disease. Diseases without a page point to the nearest broader one that has a page.
  const ordered = [...diseases].sort((a, b) => displayName(a.name).localeCompare(displayName(b.name)) || a.id.localeCompare(b.id));
  const rowIndex = new Map(ordered.map((d, i) => [d.id, i]));
  const shown = new Map(pages.map((page) => [page.id, page.synonyms]));
  const search: SearchRow[] = ordered.map((d): SearchRow => {
    const status = rollMedicines.has(d.id) ? 2 : rollTrials.has(d.id) ? 1 : 0;
    const synonyms = d.exactSynonyms.filter((s) => s.length <= 50 && normalize(s) !== normalize(d.name)).slice(0, 2);
    const terms = new Set([...synonyms, ...(shown.get(d.id) ?? []), ...(SEARCH_ALIASES[d.id] ?? [])]);
    const slug = link(d.id)?.slug ?? null;
    const via = slug ? null : plan.nearestPage(d.id);
    return [displayName(d.name), slug, status, [...terms], via ? rowIndex.get(via)! : null];
  });

  const dataset: Dataset = {
    sample: false,
    generatedAt: today,
    sourceVersions: versions,
    totals: {
      humanDiseases: diseases.length,
      diseasePages: pages.length,
      withMedicines: medicinesByDisease.size,
      withTrials: trialsByDisease.size,
      activeTrials: trials.length,
      trialsByPhase: countPhases(trials),
      newMedicines12m: recentApprovals.length,
    },
    diseases: pages,
    germanBurden2017: germanBurden(link),
    globalBurden2023,
    recentApprovals,
    usApprovals: input.usApprovals,
  };
  return {
    dataset,
    history,
    search,
    report: { unmatchedAreas: match.unmatchedAreas(), trialsMatched, medicinesMatched },
  };
}
