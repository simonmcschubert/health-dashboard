// Disease figures: what the site says about one disease, decided once for
// every page, card, list and the search dialog. Templates only render the
// result. Runs at build time and in the search script, so it imports no
// Node modules.
import { SEARCH_STATUS, type Disease, type TrialSummary } from '../../../contract/types.ts';
import { noun, num, plural } from './format.ts';

/** Matches for a disease and its narrower forms in the EMA and trial data. */
export type Status = (typeof SEARCH_STATUS)[number];

export const STATUS_LABEL: Record<Status, string> = {
  medicines: 'EMA medicine match',
  trials: 'Active drug trials',
  none: 'No trial or medicine matches',
};

/** The page of a disease. Matches the route in pages/diseases/[slug].astro. */
export const diseaseUrl = (slug: string) => `/diseases/${slug}/`;

export interface Figures {
  /** Null when the disease's figures are not known (sample data). */
  status: Status | null;
  /** Active drug trials in phases 1 to 3. Null when not known. */
  trials: number | null;
  /** Those trials by highest phase. Null when not known. */
  byPhase: TrialSummary['byPhase'] | null;
  /** Matches in EMA data, grouped by active substance. Null when not known. */
  medicines: number | null;
}

/**
 * A disease's figures. Trial counts include narrower forms of the disease
 * unless `direct` asks for the trials registered for exactly this disease.
 * The status always counts narrower forms, as search does.
 */
export function figures(d: Disease, { direct = false } = {}): Figures {
  const t = d.trials;
  const medicines = d.medicines?.length ?? null;
  const known = t !== null && medicines !== null;
  return {
    status: !known ? null : medicines > 0 ? 'medicines' : t.total > 0 ? 'trials' : 'none',
    trials: t && (direct ? t.direct : t.total),
    byPhase: t && (direct ? t.directByPhase : t.byPhase),
    medicines,
  };
}

/** "No active trials", "1 active trial", "1,234 active trials". */
export const trialsText = (count: number) => (count === 0 ? 'No active trials' : plural(count, 'active trial'));

/** A zero describes our matches, not the availability of treatment. */
export const medicinesText = (count: number) =>
  count === 0 ? 'We found no matching medicines in EMA data' : `${plural(count, 'medicine')} matched in EMA data`;

/** The unit after a bold trial count: "active trial" or "active trials". */
export const trialsUnit = (count: number) => noun(count, 'active trial');

/** Summary for the disease page and its metadata. */
export function statusLine(d: Disease): string {
  if (d.trials === null || d.medicines === null) return 'Trial and medicine figures are unknown in this sample.';
  const { total, byPhase } = d.trials;
  const parts = [
    medicinesText(d.medicines.length),
    total > 0 ? `${plural(total, 'active drug trial')}${byPhase[3] > 0 ? `, ${num(byPhase[3])} in phase 3` : ''}` : 'No active drug trials found',
  ];
  return `${parts.join('. ')}.`;
}

/** Whether the trial count includes narrower forms of the disease. */
export function includesSubtypes(d: Disease): boolean {
  return !!d.trials && d.trials.total > d.trials.direct;
}

/** The note under a disease page's trial count: what the count covers. */
export function trialsHint(d: Disease): string {
  if (!d.trials || !includesSubtypes(d)) return 'phases 1 to 3';
  return d.trials.direct === 0 ? 'all for more specific forms' : `${num(d.trials.direct)} for this exact disease`;
}

/** The label for a search row's status, or null when it is not known (sample data). */
export const searchStatusLabel = (status: 0 | 1 | 2 | null) => (status === null ? null : STATUS_LABEL[SEARCH_STATUS[status]]);
