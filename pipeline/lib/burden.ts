import type { BurdenCause } from '../../contract/types.ts';
import estimates from '../burden-2017.json' with { type: 'json' };
import type { PagePlan } from './pages.ts';

// RKI Ursache_id to English label and, only for a matching disease, a reviewed Mondo ID.
// Keep the full RKI category even when only a narrower disease has a page.
const causes: Record<number, [name: string, mondo?: string]> = {
  2020: ['Lower respiratory infections'],
  3007: ['Colorectal cancer', 'MONDO:0005575'],
  3018: ['Tracheal, bronchial and lung cancer'],
  3025: ['Breast cancer', 'MONDO:0007254'],
  3029: ['Prostate cancer', 'MONDO:0008315'],
  3060: ['Coronary heart disease', 'MONDO:0005010'],
  3064: ['Stroke', 'MONDO:0005098'],
  3068: ['Hypertensive heart disease', 'MONDO:0001302'],
  3086: ['Chronic obstructive pulmonary disease (COPD)', 'MONDO:0005002'],
  3123: ['Alzheimer’s disease and other dementias', 'MONDO:0001627'],
  3128: ['Headache disorders', 'MONDO:0021146'],
  3145: ['Depressive disorders', 'MONDO:0002050'],
  3149: ['Anxiety disorders', 'MONDO:0005618'],
  3163: ['Alcohol-related disorders', 'MONDO:0021698'],
  3171: ['Diabetes mellitus', 'MONDO:0005015'],
  3221: ['Low back pain'],
  3224: ['Neck pain'],
  4002: ['Road traffic injuries'],
  4008: ['Other transport injuries'],
};

export function germanBurden(link: PagePlan['link']): BurdenCause[] {
  return estimates
    .map(({ id, dalys, lower, upper }) => {
      if (!causes[id]) throw new Error(`Unknown RKI cause ${id}`);
      const [cause, mondo] = causes[id];
      const page = mondo && link(mondo);
      return { rkiId: id, cause, dalys, lower, upper, ...(page && { diseaseSlug: page.slug }) };
    })
    .sort((a, b) => b.dalys - a.dalys);
}
