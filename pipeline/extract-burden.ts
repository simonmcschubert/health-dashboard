// One-off import of Robert Koch Institute (2025), BURDEN 2020, CC BY 4.0.
// https://doi.org/10.5281/zenodo.14750006. See docs/burden.md for reproduction.
import { createHash } from 'node:crypto';
import { createReadStream, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const input = createReadStream('data/raw/BURDEN2020_Ergebnisdaten.csv');
const hash = createHash('sha256');
input.on('data', (chunk) => hash.update(chunk));

// In this release only the cause name can contain a comma in the selected rows.
// Keep the national absolute DALYs for both sexes and all ages, at level 3 only.
const row = /^2017,DALY,(\d+),("[^"]+"|[^,]+),3,0,Deutschland,Land,Gesamt,Gesamt,Absolut,([\d.]+),([\d.]+),([\d.]+)$/;
const rows = [];
for await (const line of createInterface({ input, crlfDelay: Infinity })) {
  const match = row.exec(line);
  if (!match) continue;
  const [, id, name, dalys, lower, upper] = match;
  rows.push({ id: Number(id), name: name.replaceAll('"', ''), dalys: Number(dalys), lower: Number(lower), upper: Number(upper) });
}
if (hash.digest('hex') !== 'f4ed61c280baeebb27e42e14fabcff25df991ba94447d44d35341f0d84cc446f' || rows.length !== 19) {
  throw new Error('Expected the 11 March 2025 RKI release with 19 national level 3 causes');
}
writeFileSync('pipeline/burden-2017.json', '[\n' + rows.map((r) => '  ' + JSON.stringify(r)).join(',\n') + '\n]\n');
