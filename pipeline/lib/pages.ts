// Decides which diseases get a page, what their URLs are, and where search
// sends diseases without one. The page budget exists because Cloudflare's free
// plan allows 20,000 files per deploy; every disease stays in search either way.
import type { DiseaseLink } from '../../contract/types.ts';
import type { MondoTerm } from './mondo.ts';
import { displayName, slugify } from './text.ts';

/** What a disease has, counting its narrower forms (rolled up). */
export interface Activity {
  trials: number;
  medicines: number;
  curated: boolean;
}

export interface PagePlan {
  /** Diseases that get a page, in Mondo ID order. */
  pages: MondoTerm[];
  /** Link to a disease's page, or null when it has none. */
  link(id: string): DiseaseLink | null;
  /** The closest broader disease that has a page, for a disease without one. Null when none does. */
  nearestPage(id: string): string | null;
}

/**
 * A disease gets a page when it has trials, medicines or a curated summary
 * (rolled up, so a parent of an active disease counts). Over the budget, the
 * most active win: curated first, then medicines ×5 plus trials, then Mondo ID.
 *
 * A page's slug is its name. When several human diseases share a name, each
 * gets its Mondo number appended, whether or not the others have pages, so a
 * URL stays put when another disease gains or loses a page.
 */
export function planPages(diseases: MondoTerm[], activity: (id: string) => Activity, budget: number): PagePlan {
  const score = (id: string) => {
    const a = activity(id);
    return (a.curated ? 1e6 : 0) + a.medicines * 5 + a.trials;
  };
  const pages = diseases
    .filter((d) => {
      const a = activity(d.id);
      return a.trials > 0 || a.medicines > 0 || a.curated;
    })
    .sort((a, b) => score(b.id) - score(a.id) || a.id.localeCompare(b.id))
    .slice(0, budget)
    .sort((a, b) => a.id.localeCompare(b.id));

  const nameCount = new Map<string, number>();
  for (const d of diseases) nameCount.set(slugify(d.name), (nameCount.get(slugify(d.name)) ?? 0) + 1);
  const slugs = new Map<string, string>();
  for (const d of pages) {
    const base = slugify(d.name) || d.id.toLowerCase().replace(':', '-');
    slugs.set(d.id, (nameCount.get(base) ?? 0) > 1 ? `${base}-${d.id.split(':')[1]}` : base);
  }

  const byId = new Map(diseases.map((d) => [d.id, d]));

  return {
    pages,

    link(id) {
      const slug = slugs.get(id);
      const d = byId.get(id);
      return slug && d ? { slug, name: displayName(d.name) } : null;
    },

    // Breadth-first up the hierarchy: the first parent with a page wins, then the next level up.
    nearestPage(id) {
      const seen = new Set<string>([id]);
      let level = [id];
      while (level.length > 0) {
        const next: string[] = [];
        for (const current of level) {
          for (const parent of byId.get(current)?.parents ?? []) {
            if (seen.has(parent) || !byId.has(parent)) continue;
            if (slugs.has(parent)) return parent;
            seen.add(parent);
            next.push(parent);
          }
        }
        level = next.sort();
      }
      return null;
    },
  };
}
