/* Body measurements are health information: a copy made to be shared or exported leaves the
 * measured reference out unless the user chooses to include it. What the project keeps for
 * itself, its saved documents and recovery copies, is not a shared copy. */

import type { CadDocument, DocumentFile, MeasuredReference, PartDocument } from '../precision/documents';

/** Every part inside a document, the pinned ones and those in proposals included. */
function partsIn(document: CadDocument): PartDocument[] {
  if (document.kind === 'part') return [];
  return [...document.parts, ...document.proposals.flatMap(proposal => proposal.changes)
    .flatMap(change => change.collection === 'parts' ? [change.before, change.after].flatMap(part => part ?? []) : [])];
}

/** The document with each of those parts changed alike, so every copy of one version stays the same. */
export function withParts<T extends CadDocument>(document: T, update: (part: PartDocument) => PartDocument): T {
  if (document.kind === 'part') return document;
  return {
    ...document, parts: document.parts.map(update),
    proposals: document.proposals.map(proposal => ({
      ...proposal, changes: proposal.changes.map(change => change.collection === 'parts'
        ? { ...change, before: change.before && update(change.before), after: change.after && update(change.after) } : change),
    })),
  };
}

/** The references a document keeps: a design for both arms keeps the second arm's beside the first's. */
export const referencesOf = (document: CadDocument): MeasuredReference[] =>
  [document.measuredReference, document.kind === 'assembly' ? document.otherReference : undefined].flatMap(reference => reference ?? []);

/** Whether anything was measured or noted: a table with nothing typed in it is not a measured arm. */
export const isMeasured = (reference: MeasuredReference | undefined): boolean => reference !== undefined
  && (reference.readings.some(reading => reading.distanceMm !== null || reading.circumferenceMm !== null || reading.widthMm !== null)
    || reference.points.length > 0 || (reference.hand !== undefined && (reference.hand.lengthMm !== null || reference.hand.breadthMm !== null)) || Boolean(reference.posture.trim()) || Boolean(reference.notes.trim()));

export const holdsMeasurements = (document: CadDocument): boolean =>
  [document, ...partsIn(document)].some(item => referencesOf(item).some(reference => isMeasured(reference)));

/** In the metadata of a copy that went without what makes it worn, so the clinician note goes on showing where it is opened. */
const WORN_MARK = 'worn';
export const markWorn = <T extends CadDocument>(document: T): T => ({ ...document, metadata: { ...document.metadata, [WORN_MARK]: true } });

export const isMarked = (document: CadDocument): boolean => document.metadata[WORN_MARK] === true;

/** The document with no mark on it or on any part in it. The mark says where a copy has been, so it
 * does not tell one version's content from another's. */
export function withoutMark<T extends CadDocument>(document: T): T {
  const unmarked = <D extends CadDocument>(item: D): D => {
    const { [WORN_MARK]: _mark, ...metadata } = item.metadata;
    return { ...item, metadata };
  };
  return withParts(unmarked(document), unmarked);
}

/** The document with every mark in it or in `from` on all it holds of the same part or design, so a
 * copy that stays in place of a marked one is still worn. */
export function carryMarks<T extends CadDocument>(document: T, from: CadDocument): T {
  const ids = new Set([document, ...partsIn(document), from, ...partsIn(from)].filter(isMarked).map(item => item.id));
  if (!ids.size) return document;
  const mark = <D extends CadDocument>(item: D): D => ids.has(item.id) && !isMarked(item) ? markWorn(item) : item;
  return withParts(mark(document), mark);
}

/** The document itself without the measured reference, marked as worn when anything was measured. */
export function unmeasured<T extends CadDocument>(document: T): T {
  const references = referencesOf(document);
  if (!references.length) return document;
  const { measuredReference: _first, otherReference: _second, ...rest } = document as T & { otherReference?: MeasuredReference };
  return references.some(reference => isMeasured(reference)) ? markWorn(rest as T) : rest as T;
}

/** The file without any measured reference; the file itself when it has none. */
export function withoutMeasurements(file: DocumentFile): DocumentFile {
  if (![file.document, ...partsIn(file.document)].some(item => referencesOf(item).length)) return file;
  return { ...file, document: withParts(unmeasured(file.document), unmeasured) };
}
