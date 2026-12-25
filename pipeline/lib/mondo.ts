// Parses the Mondo Disease Ontology (OBO format) into human disease records.
// Mondo is CC BY 4.0: https://mondo.monarchinitiative.org/

export const HUMAN_DISEASE_ROOT = 'MONDO:0700096';

export interface MondoTerm {
  id: string;
  name: string;
  definition: string | null;
  exactSynonyms: string[];
  /** Kept separate so an abbreviation alone never counts as a full name. */
  exactAbbreviations: string[];
  /** MeSH IDs Mondo marks as equivalent (source MONDO:equivalentTo). */
  meshEquivalent: string[];
  /** All other MeSH cross-references (broader, narrower or unspecified). */
  meshOther: string[];
  parents: string[];
  rare: boolean;
  obsolete: boolean;
}

export interface MondoRelease {
  version: string | null;
  terms: Map<string, MondoTerm>;
}

const QUOTED = /^"((?:[^"\\]|\\.)*)"/;

function unescape(value: string): string {
  return value.replace(/\\(.)/g, '$1');
}

export function parseObo(text: string): MondoRelease {
  const terms = new Map<string, MondoTerm>();
  let version: string | null = null;
  let current: MondoTerm | null = null;
  let inTerm = false;

  const finish = () => {
    if (current?.id.startsWith('MONDO:')) terms.set(current.id, current);
    current = null;
  };

  for (const line of text.split('\n')) {
    if (line.startsWith('[')) {
      finish();
      inTerm = line.trim() === '[Term]';
      if (inTerm) {
        current = {
          id: '',
          name: '',
          definition: null,
          exactSynonyms: [],
          exactAbbreviations: [],
          meshEquivalent: [],
          meshOther: [],
          parents: [],
          rare: false,
          obsolete: false,
        };
      }
      continue;
    }
    if (!inTerm || !current) {
      if (line.startsWith('data-version: ')) {
        const match = /releases\/(\d{4}-\d{2}-\d{2})/.exec(line);
        version = match ? match[1] : line.slice('data-version: '.length).trim();
      }
      continue;
    }
    const colon = line.indexOf(': ');
    if (colon === -1) continue;
    const key = line.slice(0, colon);
    const value = line.slice(colon + 2);
    const term: MondoTerm = current;
    switch (key) {
      case 'id':
        term.id = value.trim();
        break;
      case 'name':
        term.name = value.trim();
        break;
      case 'def': {
        const match = QUOTED.exec(value);
        if (match) term.definition = unescape(match[1]);
        break;
      }
      case 'synonym': {
        const match = QUOTED.exec(value);
        if (match && /^"(?:[^"\\]|\\.)*" EXACT\b/.test(value)) {
          const names = /\bABBREVIATION\b/.test(value) ? term.exactAbbreviations : term.exactSynonyms;
          names.push(unescape(match[1]));
        }
        break;
      }
      case 'xref': {
        const match = /^MESH:([CD]\d+)/.exec(value);
        if (match) (value.includes('MONDO:equivalentTo') ? term.meshEquivalent : term.meshOther).push(match[1]);
        break;
      }
      case 'is_a': {
        const match = /^(MONDO:\d+)/.exec(value);
        if (match) term.parents.push(match[1]);
        break;
      }
      case 'subset':
        if (value.startsWith('rare')) term.rare = true;
        break;
      case 'is_obsolete':
        if (value.trim() === 'true') term.obsolete = true;
        break;
    }
  }
  finish();
  return { version, terms };
}

/** Every non-obsolete descendant of "human disease" (the root itself excluded). */
export function humanDiseases(release: MondoRelease): MondoTerm[] {
  const children = new Map<string, string[]>();
  for (const term of release.terms.values()) {
    if (term.obsolete) continue;
    for (const parent of term.parents) {
      const list = children.get(parent);
      if (list) list.push(term.id);
      else children.set(parent, [term.id]);
    }
  }
  const seen = new Set<string>();
  const queue = [HUMAN_DISEASE_ROOT];
  while (queue.length > 0) {
    const id = queue.pop()!;
    for (const child of children.get(id) ?? []) {
      if (!seen.has(child)) {
        seen.add(child);
        queue.push(child);
      }
    }
  }
  return [...seen].map((id) => release.terms.get(id)!).filter((term) => term && !term.obsolete && term.name);
}
