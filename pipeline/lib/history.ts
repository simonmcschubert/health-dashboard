// One entry per source milestone, before roll-up or page limits. The scheduled
// workflow keeps previous versions in Git when a registry corrects a record.
import type { Dataset, TimelineEvent } from '../../contract/types.ts';
import { eventKey, validDate, validEvent } from '../../contract/timeline.ts';
import { validSourceVersions } from '../../contract/validate.ts';
import type { TimelineStudy } from './ctgov.ts';
import type { Medicine } from './ema.ts';
import type { DiseaseMatcher } from './match.ts';

interface Observation {
  event: TimelineEvent;
  diseases: string[];
  retracted?: true;
}

export interface History {
  asOf: string;
  versions: Dataset['sourceVersions'];
  observations: Observation[];
}

// One row per event keeps Git deltas small. Fail closed on truncated files,
// invalid observations and snapshots from a later run.
export function readHistory(text: string, today: string): History {
  const [header, ...lines] = text.trimEnd().split('\n');
  const { version, asOf, versions, count } = JSON.parse(header);
  if (version !== 1 || !validDate(asOf) || asOf > today || !validSourceVersions(versions) || count !== lines.length || !count) {
    throw new Error('Invalid timeline snapshot or snapshot newer than --today');
  }
  const seen = new Set<string>();
  const observations = lines.map((line): Observation => {
    const { event, diseases, retracted } = JSON.parse(line);
    if (!validEvent(event, asOf) || seen.has(eventKey(event)) || (retracted !== undefined && retracted !== true) ||
        !Array.isArray(diseases) || !diseases.length || !diseases.every((id) => /^MONDO:\d{7}$/.test(id))) {
      throw new Error('Invalid or duplicate timeline observation');
    }
    seen.add(eventKey(event));
    return retracted ? { event, diseases, retracted } : { event, diseases };
  });
  return { asOf, versions, observations };
}

export function writeHistory({ asOf, versions, observations }: History): string {
  const header = JSON.stringify({ version: 1, asOf, versions, count: observations.length });
  return [header, ...observations.map((row) => JSON.stringify(row))].join('\n') + '\n';
}

export function observe(
  previous: History | undefined,
  studies: TimelineStudy[],
  medicines: Medicine[],
  match: DiseaseMatcher,
  today: string,
  versions: Dataset['sourceVersions'],
): History {
  const rows = new Map(previous?.observations.map((row) => [eventKey(row.event), row]));
  function retract(key: string) {
    const old = rows.get(key);
    if (old) rows.set(key, { ...old, retracted: true });
  }
  function record(event: TimelineEvent, diseases: string[]) {
    const key = eventKey(event);
    if (!diseases.length || event.date > today) return retract(key);
    if (!validEvent(event, today)) throw new Error(`Invalid timeline event for ${key}`);
    event.firstSeen = rows.get(key)?.event.firstSeen ?? today;
    rows.set(key, { event, diseases });
  }

  for (const study of studies) {
    const diseases = match.trial(study);
    for (const kind of ['registration', 'start', 'results'] as const) {
      const date = study[kind];
      if (date) {
        record({ kind, date, title: study.title, nct: study.nct, firstSeen: today }, diseases);
      } else {
        // Even when a date is missing, a fetched record supplies current conditions.
        const key = kind + ':' + study.nct;
        const old = rows.get(key);
        if (date === null || !diseases.length) retract(key);
        else if (old) rows.set(key, { ...old, diseases });
      }
    }
  }
  for (const m of medicines) {
    const diseases = [...new Set(m.areas.flatMap(match.area))];
    record({ kind: 'approval', date: m.authorisedOn, title: m.name, product: m.product, url: m.url, firstSeen: today }, diseases);
  }
  return { asOf: today, versions, observations: [...rows.values()] };
}

/** Keep each kind visible even on a disease with thousands of new trials. */
export function timeline(events: Set<TimelineEvent> | undefined): TimelineEvent[] {
  const counts = { registration: 0, start: 0, results: 0, approval: 0 };
  return [...(events ?? [])]
    .sort((a, b) => b.date.localeCompare(a.date) || eventKey(a).localeCompare(eventKey(b)))
    .filter(({ kind }) => ++counts[kind] <= 3);
}
