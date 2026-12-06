// Parses NLM's MeSH descriptor file (ASCII format, d2025.bin) into a name lookup.
// MeSH is produced by the U.S. National Library of Medicine and is free to use.
import { normalize } from './text.ts';

export interface MeshIndex {
  /** Normalised heading or entry term → descriptor ID (D-number). */
  byName: Map<string, string>;
  /** Descriptor ID → preferred heading. */
  heading: Map<string, string>;
  /** Descriptor ID → heading followed by its entry terms. */
  names: Map<string, string[]>;
}

export function parseMeshAscii(text: string): MeshIndex {
  const byName = new Map<string, string>();
  const heading = new Map<string, string>();
  const allNames = new Map<string, string[]>();
  let names: string[] = [];
  let id: string | null = null;
  let main: string | null = null;

  const finish = () => {
    if (id && main) {
      heading.set(id, main);
      allNames.set(id, [main, ...names]);
      // The preferred heading always wins over an entry term shared with another record.
      byName.set(normalize(main), id);
      for (const name of names) {
        const key = normalize(name);
        if (!byName.has(key)) byName.set(key, id);
      }
    }
    names = [];
    id = null;
    main = null;
  };

  for (const line of text.split('\n')) {
    if (line.startsWith('*NEWRECORD')) {
      finish();
      continue;
    }
    const sep = line.indexOf(' = ');
    if (sep === -1) continue;
    const key = line.slice(0, sep);
    const value = line.slice(sep + 3).split('|')[0].trim();
    if (key === 'MH') main = value;
    else if (key === 'UI') id = value;
    else if (key === 'ENTRY' || key === 'PRINT ENTRY') names.push(value);
  }
  finish();
  return { byName, heading, names: allNames };
}
