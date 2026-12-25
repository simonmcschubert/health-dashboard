import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseFda } from './fda.ts';

const original = (date: string) => ({ submission_type: 'ORIG', submission_status: 'AP', submission_status_date: date });
const record = (application_number: string, ...submissions: ReturnType<typeof original>[]) => ({
  application_number, submissions, sponsor_name: 'Example',
});
const snapshot = (results: unknown[]) => ({ meta: { last_updated: '2026-11-07', results: { total: results.length } }, results });

test('US approvals count each application once, using its first approved original before filtering by date', () => {
  const recent = original('20261010');
  const data = snapshot([
    record('NDA200001', original('20251108')),
    { ...record('BLA700001', recent, original('20261107')), products: [{ brand_name: 'One' }, { brand_name: 'One' }, { brand_name: 'Two' }] },
    record('NDA200002', recent, original('20251107')),
    record('NDA200003', { ...recent, submission_type: 'SUPPL' }),
    record('NDA200004', { ...recent, submission_status: 'TA' }),
    record('NDA200005', original('20261108')),
    record('ANDA100001', recent),
    record('NDA200006', original('20261107')),
  ]);
  assert.deepEqual(parseFda(data, '2026-11-07'), {
    asOf: '2026-11-07',
    applications: [
      { application: 'NDA200006', date: '2026-11-07', sponsor: 'Example', names: [] },
      { application: 'BLA700001', date: '2026-10-10', sponsor: 'Example', names: ['One', 'Two'] },
      { application: 'NDA200001', date: '2025-11-08', sponsor: 'Example', names: [] },
    ],
  });
});

test('rejects partial Drugs@FDA downloads and invalid approval dates', () => {
  const data = snapshot([record('NDA200001', original('20260230'))]);
  assert.throws(() => parseFda(data, '2026-11-07'), /date/);
  assert.throws(() => parseFda({ ...data, results: [] }, '2026-11-07'), /incomplete/);
});
