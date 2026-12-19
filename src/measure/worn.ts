/* Worn parts: what goes on a person. Making a file of one asks for a tick first, saved with the
 * design it was given in, and the file carries the note wherever its format has room.
 * See docs/measuring.md. */

import { editDocument } from '../precision/documentFile';
import { resolvePart, type CadDocument, type PartDocument } from '../precision/documents';
import { ringRecord, shapeOf } from './testRings';

export const WORN_NOTE = 'Design draft. A clinician must check fit, skin and joint movement before anyone wears this. Stop if it hurts, or if the skin is still red 20 minutes after taking it off.';
/** For a header with little room: an STL's is 80 bytes. */
export const WORN_HEADER = 'MechaFlow CAD, mm. DRAFT: clinician must check before wear';
export const WORN_TICK = 'A clinician will check this before anyone wears it';

export const isWorn = (part: PartDocument): boolean => ringRecord(part) !== null;
/** The parts a file of the whole design would hold. */
export const partsOf = (design: CadDocument): PartDocument[] =>
  design.kind === 'part' ? [design] : design.instances.map(instance => resolvePart(design, instance.reference));

const CHECK = 'clinicianCheck';
/** When the box was ticked, and the shapes it was ticked for: a changed shape is asked about again. */
interface ClinicianCheck { at: string; shapes: string[] }
function checkOf(design: CadDocument): ClinicianCheck | null {
  const check = design.metadata[CHECK] as Partial<ClinicianCheck> | undefined;
  return check && typeof check.at === 'string' && Array.isArray(check.shapes) ? check as ClinicianCheck : null;
}

/** Whether the tick saved in `design` covers every worn part of these as they are now. */
export function wornChecked(design: CadDocument, parts: readonly PartDocument[]): boolean {
  const shapes = checkOf(design)?.shapes ?? [];
  return parts.filter(isWorn).every(part => shapes.includes(shapeOf(part)));
}

export function withWornCheck<T extends CadDocument>(design: T, parts: readonly PartDocument[], ticked: boolean, at: string): T {
  const asked = new Set(parts.filter(isWorn).map(shapeOf));
  const others = (checkOf(design)?.shapes ?? []).filter(shape => !asked.has(shape));
  const shapes = ticked ? [...others, ...asked] : others;
  return editDocument(design, draft => {
    const { [CHECK]: _before, ...metadata } = draft.metadata;
    draft.metadata = shapes.length ? { ...metadata, [CHECK]: { at, shapes } } : metadata;
  });
}

/** The tick an export of these parts waits for. */
export interface WornGate { checked: boolean; onChange: (ticked: boolean) => void }
/** Null when none of the parts is worn. `save` keeps the design with the tick in it. */
export function wornGate<T extends CadDocument>(design: T, parts: readonly PartDocument[], save: (next: T) => void): WornGate | null {
  if (!parts.some(isWorn)) return null;
  return { checked: wornChecked(design, parts), onChange: ticked => save(withWornCheck(design, parts, ticked, new Date().toISOString())) };
}

/** A STEP file with the note as a comment after its first line. */
export const wornStep = (step: string): string => step.replace('\n', `\n/* ${WORN_NOTE} */\n`);

/** G-code with the note as its first line. A binary G-code file is left as it is. */
export function wornGcode(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  if (new TextDecoder().decode(bytes.subarray(0, 4)) === 'GCDE') return bytes;
  const note = new TextEncoder().encode(`; ${WORN_NOTE}\n`), out = new Uint8Array(note.length + bytes.length);
  out.set(note);
  out.set(bytes, note.length);
  return out;
}
