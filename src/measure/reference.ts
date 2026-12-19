/* A new measured reference, and the words for what its fields choose between. */

import { editDocument } from '../precision/documentFile';
import {
  identity, type AroundArm, type BodyPoint, type BodyPointKind, type BodyReading, type CadDocument, type MeasuredReference, type ReadingMethod,
} from '../precision/documents';

/** Five readings, the number that rebuilds a forearm about as well as more would. */
export const STARTING_READINGS = 5;
/** Where the five are usually taken, from the wrist crease: shown in empty fields as a suggestion. */
export const SUGGESTED_DISTANCES_MM = [15, 60, 105, 150, 195] as const;

export const methodNames: Readonly<Record<ReadingMethod, string>> = { calipers: 'Calipers', books: 'Two books', ruler: 'Ruler', estimate: 'Estimate' };
export const pointKindNames: Readonly<Record<BodyPointKind, string>> = { bony: 'Bony point', sore: 'Sore spot', scar: 'Scar', other: 'Other' };
export const aroundNames: Readonly<Record<AroundArm, string>> = {
  top: 'Top', 'top-thumb': 'Top, thumb side', thumb: 'Thumb side', 'under-thumb': 'Underneath, thumb side',
  underneath: 'Underneath', 'under-little': 'Underneath, little-finger side', little: 'Little-finger side', 'top-little': 'Top, little-finger side',
};

export const newReading = (): BodyReading => ({ id: identity(), distanceMm: null, circumferenceMm: null, widthMm: null, method: null });
export const newPoint = (): BodyPoint => ({ id: identity(), kind: 'bony', name: '', distanceMm: null, around: 'top' });
export const newReference = (takenOn: string): MeasuredReference => ({
  id: identity(), kind: 'forearm', arm: null, readings: Array.from({ length: STARTING_READINGS }, newReading), points: [], posture: '', takenOn, notes: '',
});

/** The document holding this measurement, or none. */
export function withReference<T extends CadDocument>(document: T, reference: MeasuredReference | null): T {
  return editDocument(document, draft => {
    if (reference) draft.measuredReference = reference;
    else delete draft.measuredReference;
  });
}
