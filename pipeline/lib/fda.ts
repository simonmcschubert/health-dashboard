import { crc32, inflateRawSync } from 'node:zlib';
import { minusDays, validDate } from '../../contract/timeline.ts';
import type { UsApprovals } from '../../contract/types.ts';

// The openFDA Drugs@FDA bulk download is one deflated JSON file. Read only
// that format, in memory, without extracting any paths from the archive.
export function readFdaExport(zip: Buffer): unknown {
  if (zip.readUInt32LE(0) !== 0x04034b50 || zip.readUInt16LE(6) !== 0 || zip.readUInt16LE(8) !== 8) {
    throw new Error('Unexpected Drugs@FDA ZIP format');
  }
  const start = 30 + zip.readUInt16LE(26) + zip.readUInt16LE(28);
  const bytes = inflateRawSync(zip.subarray(start, start + zip.readUInt32LE(18)), { maxOutputLength: 256 * 1024 * 1024 });
  if (bytes.length !== zip.readUInt32LE(22) || crc32(bytes) !== zip.readUInt32LE(14)) {
    throw new Error('Corrupt Drugs@FDA download');
  }
  return JSON.parse(bytes.toString('utf8'));
}

interface Application {
  application_number: string;
  sponsor_name: string;
  products?: { brand_name?: string }[];
  submissions?: { submission_type: string; submission_status: string; submission_status_date: string }[];
}

export function parseFda(json: unknown, today: string): UsApprovals {
  const snapshot = json as { meta: { last_updated: string; results: { total: number } }; results: Application[] };
  if (!Array.isArray(snapshot?.results) || !snapshot.results.length || snapshot.meta?.results?.total !== snapshot.results.length) {
    throw new Error('Missing or incomplete Drugs@FDA export');
  }
  const since = minusDays(today, 364);
  const applications: UsApprovals['applications'] = [];
  for (const row of snapshot.results) {
    const application = row.application_number;
    if (!/^(NDA|BLA)\d{6}$/.test(application)) continue;
    // An application can have multiple approved originals. Find the first
    // across its entire history before applying the reporting window.
    let date = '';
    for (const s of row.submissions ?? []) {
      if (s.submission_type !== 'ORIG' || s.submission_status !== 'AP') continue;
      const iso = s.submission_status_date.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
      if (!validDate(iso)) throw new Error(`Invalid approval date for ${application}`);
      if (!date || iso < date) date = iso;
    }
    if (!date || date < since || date > today) continue;
    const names = new Set((row.products ?? []).map((p) => p.brand_name?.trim() ?? '').filter(Boolean));
    applications.push({ application, date, names: [...names], sponsor: row.sponsor_name.trim() });
  }
  applications.sort((a, b) => b.date.localeCompare(a.date) || a.application.localeCompare(b.application));
  return { asOf: snapshot.meta.last_updated, applications };
}
