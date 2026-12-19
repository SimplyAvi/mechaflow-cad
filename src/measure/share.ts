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

/** The file without any measured reference; the file itself when it holds none. */
export function withoutMeasurements(file: DocumentFile): DocumentFile {
  if (!holdsMeasurements(file.document)) return file;
  const copy = structuredClone(file);
  delete copy.document.measuredReference;
  for (const part of partsIn(copy.document)) delete part.measuredReference;
  return copy;
}
