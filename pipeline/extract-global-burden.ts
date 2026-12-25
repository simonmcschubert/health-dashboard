// One-off import of the 2023 tables from WHO Global Health Estimates, 2026.
// See docs/global-burden.md for the source, attribution and workbook preparation.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

function xml(name: string, hash: string): string {
  const bytes = readFileSync(`data/raw/who-${name}.xml`);
  if (createHash('sha256').update(bytes).digest('hex') !== hash) {
    throw new Error(`Expected the September 2026 WHO regional DALYs workbook (${name})`);
  }
  return bytes.toString('utf8');
}

// These two pinned XML files use shared strings and numeric cells. Only
// columns A–E belong to 2023. The second set of columns is for 2000.
const labels = xml('strings', '540ed203391d2de9d218c2c11ee232e62b79c3da95630f89cda2461b3ee3bd30');
const sheet = xml('top20', '569c45fb2b232a7bf6600605b5a1580f9e785f2b97629a10e197996eecd05b85');
const strings = [...labels.matchAll(/<si>(.*?)<\/si>/gs)].map((m) => m[1].replace(/<[^>]+>/g, ''));
const cells: Record<string, string> = {};
for (const [, ref, type, value] of sheet.matchAll(/<c r="([A-E]\d+)" s="\d+" t="([sn])"><v>([^<]+)<\/v>/g)) {
  cells[ref] = type === 's' ? strings[Number(value)] : value;
}

const tables = [5, 30, 55, 80, 105, 130, 155].map((start) => {
  const region = cells[`A${start}`];
  if (cells[`A${start + 1}`] !== '2023' || cells[`C${start + 2}`] !== 'DALYs (000s)') {
    throw new Error(`Unexpected year or units for ${region}`);
  }
  const rows = Array.from({ length: 21 }, (_, rank) => {
    const n = start + 3 + rank;
    if (cells[`A${n}`] !== String(rank)) throw new Error(`Unexpected rank at row ${n}`);
    return {
      cause: cells[`B${n}`],
      dalysThousands: Number(cells[`C${n}`]),
      share: Number(cells[`D${n}`]),
      per100k: Number(cells[`E${n}`]),
    };
  });
  return `  {"region":${JSON.stringify(region)},"rows":[\n${rows.map((r) => '    ' + JSON.stringify(r)).join(',\n')}\n  ]}`;
});
writeFileSync('pipeline/global-burden-2023.json', '[\n' + tables.join(',\n') + '\n]\n');
