import type { TimelineEvent } from './types.ts';
import { isEmaUrl } from './urls.ts';

export function minusDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
}

/** Preserve the registry's precision. Only a start may omit the day or month. */
export function validDate(value: unknown, partial = false): value is string {
  if (typeof value !== 'string') return false;
  if (partial && /^\d{4}(-\d{2})?$/.test(value)) return validDate(value + (value.length === 4 ? '-01-01' : '-01'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value);
}

export function eventKey(event: TimelineEvent): string {
  return event.kind === 'approval' ? event.product : event.kind + ':' + event.nct;
}

export function validEvent(event: any, today: string): event is TimelineEvent {
  if (!validDate(event?.date, event?.kind === 'start') || event.date > today) return false;
  if (!validDate(event.firstSeen) || event.firstSeen > today) return false;
  if (typeof event.title !== 'string' || !event.title.trim()) return false;
  if (event.kind === 'approval') {
    return /^EMEA\/H\/C\/\d+$/.test(event.product) && isEmaUrl(event.url);
  }
  return ['registration', 'start', 'results'].includes(event.kind) && /^NCT\d{8}$/.test(event.nct);
}
