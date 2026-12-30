/* Worn parts: what goes on a person. Making a file of one asks for a tick first, saved with the
 * design it was given in, and the file carries the note wherever its format has room.
 * See docs/measuring.md. */

import { editDocument } from '../precision/documentFile';
import { canonicalJson, isBought, resolvePart, type AssemblyDocument, type CadDocument, type PartDocument } from '../precision/documents';
import { digest } from '../precision/exports';
import { cuffRecord } from './cuff';
import { handAssistRecord } from './hand/parts';
import { isMarked, isMeasured, markWorn, referencesOf, withParts } from './share';
import { ringRecord } from './testRings';

export const WORN_NOTE = 'Design draft, not a medical device. A clinician must check fit, skin and joint movement before anyone wears this. Stop if it hurts, or if the skin is still red 20 minutes after taking it off.';
/** For a header with little room: an STL's is 80 bytes. */
export const WORN_HEADER = 'MechaFlow, mm. DRAFT, not a medical device: clinician must check before wear';
export const WORN_TICK = 'A clinician will check this before anyone wears it';

/** Whether the document says by itself that it is to be worn. */
const saysWorn = (design: CadDocument): boolean => referencesOf(design).some(reference => isMeasured(reference)) || isMarked(design)
  || (design.kind === 'part' && (ringRecord(design) !== null || cuffRecord(design) !== null || handAssistRecord(design) !== null));
/** Every part a design uses: those pinned in it, and those modeled for its plan. */
const usedIn = (design: AssemblyDocument): string[] => [...design.parts.map(part => part.id), ...design.nodes.flatMap(node => node.part ? [node.part.documentId] : [])];

/** What is worn among a project's documents: a design that holds a measured arm, the parts of your own
 * such a design uses, those marked as worn in any copy, test rings, forearm cuffs and hand assist pieces. Bought
 * parts never are. */
export function wornIn(documents: readonly CadDocument[]): (design: CadDocument) => boolean {
  const ids = new Set(documents.flatMap(design => {
    if (design.kind === 'part') return saysWorn(design) ? [design.id] : [];
    return saysWorn(design) ? usedIn(design) : design.parts.filter(isMarked).map(part => part.id);
  }));
  const worn = (design: CadDocument): boolean => design.kind === 'part'
    ? !isBought(design) && (saysWorn(design) || ids.has(design.id))
    : saysWorn(design) || partsOf(design).some(worn);
  return worn;
}

/** A document about to leave these others: a part worn only because of a design that uses it is marked,
 * on its own and inside an assembly alike. */
export function keepWorn<T extends CadDocument>(design: T, documents: readonly CadDocument[]): T {
  const worn = wornIn(documents);
  const kept = (part: PartDocument) => !saysWorn(part) && worn(part) ? markWorn(part) : part;
  return (design.kind === 'part' ? kept(design) : withParts(design, kept)) as T;
}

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

const shapeOf = (part: PartDocument): string => digest(canonicalJson([part.datumPlanes, part.features]));

/** Whether the tick saved in `design` covers all of these worn parts as they are now. */
export function wornChecked(design: CadDocument, parts: readonly PartDocument[]): boolean {
  const shapes = checkOf(design)?.shapes ?? [];
  return parts.every(part => shapes.includes(shapeOf(part)));
}

export function withWornCheck<T extends CadDocument>(design: T, parts: readonly PartDocument[], ticked: boolean, at: string): T {
  const asked = new Set(parts.map(shapeOf));
  const others = (checkOf(design)?.shapes ?? []).filter(shape => !asked.has(shape));
  const shapes = ticked ? [...others, ...asked] : others;
  return editDocument(design, draft => {
    const { [CHECK]: _before, ...metadata } = draft.metadata;
    draft.metadata = shapes.length ? { ...metadata, [CHECK]: { at, shapes } } : metadata;
  });
}

/** The tick an export of these parts waits for. */
export interface WornGate { checked: boolean; onChange: (ticked: boolean) => void }
/** For the worn parts of an export; null when there are none. `save` keeps the design with the tick in it. */
export function wornGate<T extends CadDocument>(design: T, parts: readonly PartDocument[], save: (next: T) => void): WornGate | null {
  if (!parts.length) return null;
  return { checked: wornChecked(design, parts), onChange: ticked => save(withWornCheck(design, parts, ticked, new Date().toISOString())) };
}

/** A STEP file with the note as a comment after its first line. */
export const wornStep = (step: string): string => step.replace('\n', `\n/* ${WORN_NOTE} */\n`);

/** G-code with the note as its first line, or null for a binary G-code file, which has no room for it. */
export function wornGcode(bytes: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> | null {
  if (new TextDecoder().decode(bytes.subarray(0, 4)) === 'GCDE') return null;
  const note = new TextEncoder().encode(`; ${WORN_NOTE}\n`), out = new Uint8Array(note.length + bytes.length);
  out.set(note);
  out.set(bytes, note.length);
  return out;
}
