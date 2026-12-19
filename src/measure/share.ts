/* Body measurements are health information: a copy made to be shared or exported leaves the
 * measured reference out unless the user chooses to include it. What the project keeps for
 * itself, its saved documents and recovery copies, is not a shared copy. */

import type { CadDocument, DocumentFile, PartDocument } from '../precision/documents';

/** Every part inside a document, the pinned ones and those in proposals included. */
function partsIn(document: CadDocument): PartDocument[] {
  if (document.kind === 'part') return [];
  return [...document.parts, ...document.proposals.flatMap(proposal => proposal.changes)
    .flatMap(change => change.collection === 'parts' ? [change.before, change.after].flatMap(part => part ?? []) : [])];
}

export const holdsMeasurements = (document: CadDocument): boolean =>
  Boolean(document.measuredReference) || partsIn(document).some(part => part.measuredReference);

/** In the metadata of a copy that went without what makes it worn, so the clinician note goes on showing where it is opened. */
export const WORN_MARK = 'worn';
export const markWorn = <T extends CadDocument>(document: T): T => ({ ...document, metadata: { ...document.metadata, [WORN_MARK]: true } });

/** The document itself without the measured reference, marked as worn when it held one. */
export function unmeasured<T extends CadDocument>(document: T): T {
  if (!document.measuredReference) return document;
  const { measuredReference: _left, ...rest } = document;
  return markWorn(rest as T);
}

/** The file without any measured reference; the file itself when it holds none. */
export function withoutMeasurements(file: DocumentFile): DocumentFile {
  if (!holdsMeasurements(file.document)) return file;
  const document = unmeasured(file.document);
  if (document.kind === 'part') return { ...file, document };
  return { ...file, document: {
    ...document, parts: document.parts.map(unmeasured),
    proposals: document.proposals.map(proposal => ({
      ...proposal, changes: proposal.changes.map(change => change.collection === 'parts'
        ? { ...change, before: change.before && unmeasured(change.before), after: change.after && unmeasured(change.after) } : change),
    })),
  } };
}
