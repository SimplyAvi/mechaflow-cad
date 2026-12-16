/* Full-text search over the index, in memory: it holds hundreds of entries, not millions. */
import type { ReferenceKind } from '../precision/documents';
import type { ReferenceEntry } from './entry';

const words = (text: string): string[] =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/** A match in a tag or an identifier says more than one in running text. */
const weighted = (entry: ReferenceEntry): [string[], number][] => [
  [words(entry.identifier), 5],
  [words(entry.tags.join(' ')), 4],
  [words(entry.title), 3],
  [words(entry.issuingBody), 2],
  [words(entry.summary), 1],
];

/** Every query word must start some word of the entry. Best matches come first. */
export function searchEntries(entries: ReferenceEntry[], query: string, kind: ReferenceKind | '' = ''): ReferenceEntry[] {
  const terms = words(query);
  const scored = entries.filter(entry => !kind || entry.kind === kind).map(entry => {
    const fields = weighted(entry);
    const scores = terms.map(term => Math.max(0, ...fields.map(([found, weight]) =>
      found.includes(term) ? weight * 2 : found.some(word => word.startsWith(term)) ? weight : 0)));
    return { entry, score: scores.every(Boolean) ? scores.reduce((sum, score) => sum + score, 0) : -1 };
  });
  return scored.filter(({ score }) => score >= 0)
    .sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title, 'en', { numeric: true }))
    .map(({ entry }) => entry);
}
