import type { SearchRow as Row } from '../../../contract/types.ts';

export const norm = (s: string) =>
  s
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[’']/g, '')
    .toLowerCase();

export interface SearchIndex {
  rows: Row[];
  names: string[];
  synonyms: string[][];
}

async function download(request: typeof fetch): Promise<SearchIndex> {
  const response = await request('/search-index.json');
  if (!response.ok) throw new Error(String(response.status));
  const rows = await response.json() as Row[];
  if (!Array.isArray(rows) || !rows.length) throw new Error('Empty search index');
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 5) throw new Error('Invalid search row');
    const [name, slug, status, synonyms, via] = row;
    if (!name.trim() || !Array.isArray(synonyms) ||
        (slug !== null && (typeof slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug))) ||
        (status !== null && ![0, 1, 2].includes(status)) ||
        (via !== null && (slug !== null || !Number.isInteger(via) || !rows[via]?.[1]))) {
      throw new Error('Invalid search row');
    }
  }
  return { rows, names: rows.map((r) => norm(r[0])), synonyms: rows.map((r) => r[3].map(norm)) };
}

// Only opening the dialog starts a request. Typing reads the last result,
// including a failure, until a fresh attempt succeeds.
export function createSearchIndex(request = fetch) {
  let index: SearchIndex | null = null;
  let loading: Promise<void> | null = null;

  function load() {
    loading ??= download(request).then(
      (data) => { index = data; },
      () => { loading = null; },
    );
    return loading;
  }

  return { load, current: () => index ?? (loading ? 'loading' : 'failed') };
}
