// Formatting helpers. Run at build time only.

const numberFormat = new Intl.NumberFormat('en-GB');

export const num = (value: number) => numberFormat.format(value);

/** A formatted figure, or null when it is not known (sample data), so the page shows a dash instead. */
export const figure = (value: number | null) => (value === null ? null : num(value));

/** "7 Nov 2026" for full dates, "Mar 2025" for year-month, "2025" for year only. */
export function date(iso: string | null): string {
  if (!iso) return 'Unknown';
  const [year, month, day] = iso.split('-').map(Number);
  const value = new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1));
  if (!month) return String(year);
  const options: Intl.DateTimeFormatOptions = day
    ? { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }
    : { month: 'short', year: 'numeric', timeZone: 'UTC' };
  return value.toLocaleDateString('en-GB', options);
}

/** The word for a count: "trial" for 1, "trials" otherwise. */
export const noun = (count: number, one: string, many = `${one}s`) => (count === 1 ? one : many);

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${num(count)} ${noun(count, one, many)}`;
}

/** "Month YYYY" heading for grouping. */
export function monthHeading(iso: string): string {
  const [year, month] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

/** Active substances are stored as "a;b"; show "a + b". */
export const substance = (value: string) => value.split(';').map((s) => s.trim()).filter(Boolean).join(' + ');
