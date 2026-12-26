/** Lowercase, straight quotes, single spaces: the key used to match names across sources. */
export function normalize(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[‐-―]/g, '-')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** URL slug from a name: ASCII letters and digits joined by hyphens. */
export function slugify(value: string): string {
  return normalize(value)
    .replace(/['"]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
}

/** Mondo labels are lowercase ("hepatitis C virus infection"); capitalise the first letter only. */
export function displayName(value: string): string {
  return /^[a-z]/.test(value) ? value[0].toUpperCase() + value.slice(1) : value;
}

/** MeSH inverts many names ("Leukemia, Myeloid"). Returns the natural order ("myeloid leukemia"), or null. */
export function uninvertMeshName(value: string): string | null {
  const parts = value.split(', ');
  if (parts.length !== 2) return null;
  return `${parts[1]} ${parts[0]}`;
}

/** EMA dates are DD/MM/YYYY. Returns an ISO date, or null when missing or malformed. */
export function emaDate(value: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  return match ? `${match[3]}-${match[2]}-${match[1]}` : null;
}

/** Strips HTML entities and tags that appear in EMA free text. */
export function plainText(value: string): string {
  return value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** A product can name a substance and its hydrate separately. Count it once. */
export function substanceParts(value: string): string[] {
  const parts = normalize(value)
    .split(';')
    .map((part) =>
      part
        .replace(/\b(?:mono|di|tri|sesqui|hemi)?hydrate\b|\banhydrous\b|\bhydrochloride\b/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(Boolean);
  return [...new Set(parts)].sort();
}

/** Group products by the full combination, independent of the order in the report. */
export function substanceKey(value: string): string {
  return substanceParts(value).join(';');
}
