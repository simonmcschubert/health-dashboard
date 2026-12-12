import type { TimelineEvent } from './types.ts';

/** Preserve the registry's precision. Only a start may omit the day or month. */
export function validDate(value: unknown, partial = false): value is string {
  if (typeof value !== 'string') return false;
  const iso = partial && /^\d{4}(-\d{2})?$/.test(value) ? value + '-01-01'.slice(value.length - 4) : value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(iso);
}

export function eventKey(event: TimelineEvent): string {
  return event.kind === 'approval' ? event.product : event.kind + ':' + event.nct;
}

export function validEvent(event: any, today: string): event is TimelineEvent {
  if (!validDate(event?.date, event?.kind === 'start') || event.date > today ||
      !validDate(event.firstSeen) || event.firstSeen > today ||
      typeof event.title !== 'string' || !event.title.trim()) return false;
  if (event.kind === 'approval') {
    return /^EMEA\/H\/C\/\d+$/.test(event.product) && /^https:\/\/www\.ema\.europa\.eu\//.test(event.url);
  }
  return ['registration', 'start', 'results'].includes(event.kind) && /^NCT\d{8}$/.test(event.nct);
}
