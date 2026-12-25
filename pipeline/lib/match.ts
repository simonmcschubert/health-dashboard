// Matches trials and EU medicines to diseases through MeSH, and trials without a MeSH
// match by their registered conditions, so every match is deterministic and explainable.
// No AI and no fuzzy matching: every match follows one of the rules below, in order.
//
// A MeSH descriptor means a disease when
//   1. Mondo cross-references it as equivalent (all such diseases match), or else
//   2. Mondo cross-references it in another way, from exactly one disease, or else
//   3. one of its MeSH names (heading or entry term, also un-inverted, so
//      "Leukemia, Myeloid" tries "Myeloid Leukemia") equals a disease's name.
// A name equals a disease's name when it matches its Mondo label or an exact
// synonym, ignoring case and accents. A disease's own label beats another
// disease's synonym, and a synonym shared by two diseases matches neither.
import type { Trial } from './ctgov.ts';
import type { MeshIndex } from './mesh.ts';
import type { MondoTerm } from './mondo.ts';
import { normalize, uninvertMeshName } from './text.ts';

export interface DiseaseMatcher {
  /** Mondo IDs a trial is registered for, preferring the MeSH terms NLM assigned. */
  trial(trial: Pick<Trial, 'meshIds' | 'conditions' | 'title'>): string[];
  /** Mondo IDs an EMA therapeutic area means. EMA names areas after MeSH headings. */
  area(area: string): string[];
  /** EMA therapeutic areas asked about so far that matched no disease, sorted. */
  unmatchedAreas(): string[];
}

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function addUnique<T>(map: Map<string, T | null>, key: string, value: T) {
  if (!map.has(key)) map.set(key, value);
  else if (map.get(key) !== value) map.set(key, null);
}

// Only hyphens joining two words. Keep trailing minus signs and other markers.
const spaced = (key: string) => key.replace(/(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, ' ');

export function createMatcher(diseases: MondoTerm[], mesh: MeshIndex): DiseaseMatcher {
  const equivalent = new Map<string, string[]>();
  const other = new Map<string, string[]>();
  for (const d of diseases) {
    for (const meshId of d.meshEquivalent) push(equivalent, meshId, d.id);
    for (const meshId of d.meshOther) push(other, meshId, d.id);
  }

  // Normalised name → Mondo ID, or null when ambiguous. Labels go in first, so they win over synonyms.
  const names = new Map<string, string | null>();
  for (const d of diseases) names.set(normalize(d.name), d.id);
  const labels = new Set(names.keys());
  for (const d of diseases) {
    for (const synonym of d.exactSynonyms) {
      const key = normalize(synonym);
      if (labels.has(key)) continue;
      addUnique(names, key, d.id);
    }
  }
  const byName = (name: string): string | null => names.get(normalize(name)) ?? null;

  // These fallbacks apply to trial conditions only, never to EMA areas or MeSH.
  const variants = new Map<string, string | null>();
  const abbreviations = new Map<string, MondoTerm | null>();
  for (const d of diseases) {
    for (const name of [d.name, ...d.exactSynonyms]) addUnique(variants, spaced(normalize(name)), d.id);
    for (const code of d.exactAbbreviations) addUnique(abbreviations, spaced(normalize(code)), d);
  }
  function byCondition(condition: string, title: string) {
    const key = normalize(condition);
    if (names.has(key)) return names.get(key);
    const variant = spaced(key);
    // ETP-ALL is an abbreviation even though Mondo also lists “ETP ALL” as a synonym.
    if (!abbreviations.has(variant)) return variants.get(variant);
    const d = abbreviations.get(variant);
    if (!d || variants.has(variant)) return null;
    if (!/^[A-Z][A-Z0-9]{2,}$/.test(condition) || !d.exactAbbreviations.includes(condition)) return null;
    // Require a separate, unambiguous expansion written out in the brief title.
    const words = ' ' + spaced(normalize(title)).replace(/[(),.:;/]+/g, ' ').replace(/\s+/g, ' ') + ' ';
    return [d.name, ...d.exactSynonyms].some((name) => {
      const full = spaced(normalize(name));
      return full.includes(' ') && !abbreviations.has(full) && variants.get(full) === d.id && words.includes(` ${full} `);
    }) ? d.id : null;
  }

  /** MeSH writes many names inverted, so try the name as written, then in natural order. */
  const byMeshName = (name: string): string | null => {
    const inverted = uninvertMeshName(name);
    return byName(name) ?? (inverted ? byName(inverted) : null);
  };

  const meshCache = new Map<string, string[]>();
  const forMesh = (meshId: string): string[] => {
    const cached = meshCache.get(meshId);
    if (cached) return cached;
    let ids = equivalent.get(meshId) ?? [];
    if (ids.length === 0) {
      const candidates = other.get(meshId);
      if (candidates && candidates.length === 1) ids = candidates;
    }
    if (ids.length === 0) {
      for (const name of mesh.names.get(meshId) ?? []) {
        const id = byMeshName(name);
        if (id) {
          ids = [id];
          break;
        }
      }
    }
    meshCache.set(meshId, ids);
    return ids;
  };

  const areaCache = new Map<string, string[]>();
  const unmatched = new Set<string>();

  return {
    trial({ meshIds, conditions, title }) {
      const ids = new Set(meshIds.flatMap(forMesh));
      if (ids.size === 0) {
        for (const condition of conditions) {
          const id = byCondition(condition, title);
          if (id) ids.add(id);
        }
      }
      return [...ids];
    },

    area(area) {
      const cached = areaCache.get(area);
      if (cached) return cached;
      const meshId = mesh.byName.get(normalize(area));
      let ids = meshId ? forMesh(meshId) : [];
      if (ids.length === 0) {
        const id = byMeshName(area);
        ids = id ? [id] : [];
      }
      if (ids.length === 0) unmatched.add(area);
      areaCache.set(area, ids);
      return ids;
    },

    unmatchedAreas: () => [...unmatched].sort(),
  };
}
