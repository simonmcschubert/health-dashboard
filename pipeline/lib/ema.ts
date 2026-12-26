// Parses the European Medicines Agency's medicines data (JSON report).
// https://www.ema.europa.eu/en/about-us/about-website/download-website-data-json-data-format
import { emaDate } from './text.ts';
import { isEmaUrl } from '../../contract/urls.ts';

export interface Medicine {
  name: string;
  product: string;
  substance: string;
  /** MeSH headings from EMA's "therapeutic area" field. */
  areas: string[];
  authorisedOn: string;
  generic: boolean;
  biosimilar: boolean;
  orphan: boolean;
  advancedTherapy: boolean;
  conditional: boolean;
  url: string;
  /** False for medicines that were authorised once and later withdrawn, expired, lapsed or revoked. */
  authorised: boolean;
}

type Row = Record<string, string | undefined>;

const yes = (value: string | undefined) => value?.trim().toLowerCase() === 'yes';

/**
 * Human medicines that have ever held an EU marketing authorisation. Rows without
 * an authorisation date or page are skipped. `authorised` marks the current ones;
 * earlier ones are kept only to tell whether an active substance is new.
 */
export function parseEma(json: unknown): Medicine[] {
  const report = json as { data?: Row[]; meta?: { total_records?: number } };
  const rows = report?.data;
  if (!Array.isArray(rows)) throw new Error('EMA medicines report has no "data" array');
  if (!rows.length || rows.length !== report.meta?.total_records) throw new Error('Incomplete EMA medicines report');
  const medicines: Medicine[] = [];
  for (const row of rows) {
    if (row.category !== 'Human') continue;
    const authorisedOn = emaDate(row.marketing_authorisation_date ?? '');
    const url = row.medicine_url?.trim() ?? '';
    if (!authorisedOn || !url) continue;
    // Dropping a record with an unexpected destination would also change the counts.
    if (!isEmaUrl(url)) throw new Error('Unexpected EMA medicine URL');
    medicines.push({
      name: (row.name_of_medicine ?? '').trim(),
      product: (row.ema_product_number ?? '').trim(),
      substance: (row.active_substance || row.international_non_proprietary_name_common_name || '').trim(),
      areas: (row.therapeutic_area_mesh ?? '')
        .split(';')
        .map((area) => area.trim())
        .filter(Boolean),
      authorisedOn,
      generic: yes(row.generic),
      biosimilar: yes(row.biosimilar),
      orphan: yes(row.orphan_medicine),
      advancedTherapy: yes(row.advanced_therapy),
      conditional: yes(row.conditional_approval),
      url,
      authorised: row.medicine_status === 'Authorised',
    });
  }
  if (!medicines.some((m) => m.authorised)) throw new Error('EMA report has no authorised human medicines');
  return medicines;
}
