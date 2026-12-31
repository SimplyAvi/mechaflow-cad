/* Where a design stands on the arm assist standard, and the steps that move it on. The design itself is worked out by
 * standard.ts from what the document holds; this reads those inputs back from the document and keeps what the standard drew
 * into it: the machine in the layout, and a record of how it was drawn so that a later change to the person's sizes, or to the
 * layout by hand, can be told apart. See docs/arm-assist-standard.md. */
import { armSideOf } from '../../body/sides';
import { layoutOf } from '../../layout/geometry';
import { mountOf } from '../../layout/mounts';
import { canonicalJson, type AssemblyDocument, type MeasuredReference, type PersonBrief } from '../../precision/documents';
import { digest } from '../../precision/exports';
import { editDocument } from '../../precision/documentFile';
import { drawableReadings } from '../armShape';
import { startingSettings, type CuffSettings } from '../cuff';
import { clearOfElbow, forearmShelled } from './cuffs';
import { handAssistSettingsOf } from '../hand/parts';
import { trueSize, type SampleArm } from '../sample/arms';
import { sampleReference } from '../sample/reference';
import { withReference } from '../reference';
import { drawnAsNow, MACHINE_DRAWING, type MachineIds } from './machine';
import { hasPoint } from './machineChoice';
import { STEPS, armDesign, type ArmDesign, type ArmInputs, type HandEnd, type StepId } from './standard';

const KEY = 'armStandard';
/** The day a simulated arm's table is dated, so that the same arm is the same measurement every time. */
const SIMULATED_DAY = '2026-01-01';

/** What the document keeps of the standard: the hand end chosen, and how the machine in the layout was drawn. */
interface Saved {
  handEnd?: HandEnd;
  /** The design code a clinician was told to check. */
  cleared?: string;
  /** The machine drawn: its points, the sizes it was drawn for, its layout as drawn, and which of the standard's drawings drew
   * it, which a design saved before the drawings were numbered does not have. */
  made?: { ids: MachineIds; key: string; layout: string; drawing?: number };
}
export const savedOf = (assembly: AssemblyDocument): Saved => (assembly.metadata[KEY] as Saved | undefined) ?? {};
/** The hand end of a design: the hand assist standard's, which has no motor, until another is chosen. */
export const handEndOf = (assembly: AssemblyDocument): HandEnd => savedOf(assembly).handEnd ?? 'hand-standard';
const keep = (assembly: AssemblyDocument, saved: Saved): AssemblyDocument => editDocument(assembly, draft => { draft.metadata = { ...draft.metadata, [KEY]: saved }; });

export const withHandEnd = (assembly: AssemblyDocument, handEnd: HandEnd): AssemblyDocument => keep(assembly, { ...savedOf(assembly), handEnd });

/** A simulated arm's forearm at its true sizes, as a tape would read it at the five suggested distances, with its hand's two sizes.
 * It is a simulated person, not a real one. */
export function simulatedReference(arm: SampleArm): MeasuredReference {
  const reference = sampleReference(arm, SIMULATED_DAY);
  reference.id = `simulated-${arm.id}`;
  reference.points = reference.points.map((point, i) => ({ ...point, id: `${arm.id}-point-${i}` }));
  reference.readings = reference.readings.map((reading, i) => {
    const distanceMm = [15, 60, 105, 150, 195][i]!;
    const size = trueSize(arm, distanceMm);
    return { ...reading, id: `${arm.id}-${i}`, distanceMm, circumferenceMm: Math.round(size.circumferenceMm), widthMm: Math.round(size.widthMm), method: 'calipers' };
  });
  reference.hand = { lengthMm: arm.handLengthMm, breadthMm: arm.handBreadthMm };
  reference.forearmLengthMm = arm.forearmLengthMm;
  return reference;
}

/** The design measured from a simulated arm: its readings and hand sizes, in one step. */
export const withSimulatedArm = (assembly: AssemblyDocument, arm: SampleArm): AssemblyDocument => withReference(assembly, simulatedReference(arm));

/** What the layout and its motors are, as the document holds them: another digest than the drawn one says it was moved by hand. */
export const layoutDigest = (assembly: AssemblyDocument): string => digest(canonicalJson({
  layout: assembly.layout ?? null,
  motors: assembly.instances.filter(instance => mountOf(instance)).map(instance => [instance.id, instance.reference, instance.metadata]),
}));

/** The cuff the standard makes: the forearm's own settings, open along the palm side where the hand assist's springs ride on
 * its back, its hard shell on the outer side and soft straps round the rest, ending clear of the elbow. */
const cuffOf = (reference: MeasuredReference, person: PersonBrief): CuffSettings =>
  clearOfElbow(forearmShelled(startingSettings(reference), armSideOf(person) ?? 'left'), reference, person.heightMm);

/** What the machine is drawn from: the readings, the forearm's and the hand's lengths, the person's height and the safety factor.
 * The cuffs follow from the readings, and the hand end and the hand's breadth change nothing the drawing reads, so changing
 * either does not make the drawing out of date. */
const machineKey = (inputs: Pick<ArmInputs, 'reference' | 'person' | 'safetyFactor'>): string => digest(canonicalJson({
  readings: drawableReadings(inputs.reference.readings).map(item => [item.distanceMm, item.circumferenceMm, item.widthMm]),
  handLengthMm: inputs.reference.hand?.lengthMm ?? null, forearmLengthMm: inputs.reference.forearmLengthMm ?? null, side: armSideOf(inputs.person), heightMm: inputs.person.heightMm, safetyFactor: inputs.safetyFactor,
}));

/** The points of a drawn machine that the standard reads back; a drawing missing any is no longer the machine it drew. */
export const pointIds = (ids: MachineIds): string[] => [ids.shoulder, ids.elbow, ids.anchor, ids.hook, ids.shoulderDrum, ids.elbowDrum, ids.guide, ids.hinge,
  ...[ids.sheathStop, ids.sectorEnd, ids.elbowEnd].filter((id): id is string => Boolean(id))];
/** Whether the machine the standard drew has lost a point of its layout since. */
const lostPoint = (assembly: AssemblyDocument): boolean => { const made = savedOf(assembly).made; return Boolean(made) && !pointIds(made!.ids).every(id => hasPoint(assembly, id)); };

/** Whether the layout in the document has been moved by hand since the standard drew it. */
export const editedByHand = (assembly: AssemblyDocument): boolean => {
  const made = savedOf(assembly).made;
  return Boolean(made) && made!.layout !== layoutDigest(assembly);
};

/** What the standard starts from in a design, or null where it is not a design for a person with a measured arm. A machine drawn
 * and still as drawn, for sizes since changed, is not read back: the checks run on the machine the standard would draw now. */
export function inputsOf(assembly: AssemblyDocument, safetyFactor: number): ArmInputs | null {
  const { measuredReference: reference, person } = assembly;
  if (!reference || !person) return null;
  const handEnd = handEndOf(assembly);
  const base = { reference, person, handEnd, cuff: cuffOf(reference, person), hand: handAssistSettingsOf(assembly), safetyFactor };
  const made = savedOf(assembly).made;
  const drawn = made && !lostPoint(assembly);
  const kept = drawn && (made.layout !== layoutDigest(assembly) || (made.key === machineKey(base) && drawnAsNow(made.drawing, person.heightMm)));
  return { ...base, machine: kept ? assembly : null, ids: kept ? made.ids : null };
}

const workedOut = new WeakMap<AssemblyDocument, Map<number, { design: ArmDesign | null } | { failure: unknown }>>();
/** The standard's design for a document, or null where the standard has nothing to start from. It takes about half a
 * second, and both the panel that walks the steps and the 3D view that draws the arm assist worn ask for it, so it is
 * worked out once for a document and a safety factor. A design that cannot be worked out throws the same error each time. */
export function armDesignOf(assembly: AssemblyDocument, safetyFactor: number): ArmDesign | null {
  const held = workedOut.get(assembly) ?? new Map<number, { design: ArmDesign | null } | { failure: unknown }>();
  workedOut.set(assembly, held);
  let found = held.get(safetyFactor);
  if (!found) {
    try {
      const inputs = inputsOf(assembly, safetyFactor);
      found = { design: inputs ? armDesign(inputs) : null };
    } catch (failure) {
      found = { failure };
    }
    held.set(safetyFactor, found);
  }
  if ('failure' in found) throw found.failure;
  return found.design;
}

export type StepState = 'done' | 'next' | 'later' | 'update' | 'pass' | 'fail';

export interface ArmProgress {
  states: Record<StepId, StepState>;
  /** The first step not done, or the last. */
  current: StepId;
  /** The machine is in the layout, whether it was drawn for other sizes than the person's now or by an earlier drawing of the
   * standard's whose machine differs from the one drawn now, and whether it was moved by hand. */
  drawn: boolean;
  stale: boolean;
  /** It was drawn by an earlier drawing of the standard's whose machine differs from the one drawn now for a person this tall,
   * which is why it is out of date even where the sizes are the same. */
  earlierDrawing: boolean;
  edited: boolean;
  /** The drawing has lost a point the standard drew, which is why it is no longer read back. */
  missing: boolean;
}

/** Which steps a design has taken. A step with checks reads Pass or Fail as soon as the arm is measured, worked on the machine the
 * standard draws, which is the one in the layout once it is drawn. */
export function armProgress(assembly: AssemblyDocument, design: ArmDesign | null): ArmProgress {
  const inputs = design?.inputs;
  const made = savedOf(assembly).made;
  const drawn = Boolean(made) && Boolean(design) && design!.source === 'drawn';
  const edited = editedByHand(assembly);
  const earlierDrawing = Boolean(made) && !drawnAsNow(made!.drawing, assembly.person?.heightMm ?? 0);
  // A drawing moved by hand is kept as it is, and still out of date when the sizes it was drawn for, or the drawing, have changed.
  const stale = Boolean(made) && (!drawn || earlierDrawing || (inputs !== undefined && made!.key !== machineKey(inputs)));
  const states = {} as Record<StepId, StepState>;
  const measured = design !== null && inputs !== undefined;
  states.body = measured ? 'done' : 'next';
  states.cuffs = measured ? 'done' : 'later';
  states.hand = measured ? 'done' : 'later';
  states.motors = !measured ? 'later' : stale ? 'update' : drawn ? 'done' : 'next';
  const verdict = (id: StepId): StepState => !measured ? 'later' : design!.checks.some(check => check.step === id && !check.pass) ? 'fail' : 'pass';
  states.lift = verdict('lift');
  states.motor = verdict('motor');
  states.mass = verdict('mass');
  // The everyday checks are worked in the app once the body is loaded, so the panel gives this step their verdict; until then
  // it has nothing to do, and is never where the standard sends the person next.
  states.everyday = measured ? 'done' : 'later';
  states.summary = !measured ? 'later' : design!.passes ? 'pass' : 'fail';
  // The hand end's own checks are the hand assist standard's; they fail the design, so the hand step says so.
  if (measured && design!.checks.some(check => check.step === 'hand' && !check.pass)) states.hand = 'fail';
  // What is still to do comes before what fails, since a failure is read once the arm is drawn.
  const order = STEPS.map(step => step.id);
  const current = order.find(id => states[id] === 'next' || states[id] === 'update') ?? order.find(id => states[id] === 'fail') ?? 'summary';
  return { states, current, drawn, stale, earlierDrawing, edited, missing: lostPoint(assembly) };
}

/** The design with the arm drawn again from the person's sizes: the layout and its motors replaced by the machine the standard
 * works out, and a record kept of how it was drawn. What was moved by hand is lost, and Undo brings it back. */
export function drawArm(assembly: AssemblyDocument, safetyFactor: number): AssemblyDocument {
  const base = inputsOf({ ...assembly, metadata: { ...assembly.metadata, [KEY]: { ...savedOf(assembly), made: undefined } } }, safetyFactor);
  if (!base) throw Error('Pick a simulated arm or measure the forearm first.');
  const design = armDesign({ ...base, machine: null, ids: null });
  const machine = design.machine;
  const motors = new Set(assembly.instances.filter(instance => mountOf(instance)).map(instance => instance.id));
  const next = editDocument(assembly, draft => {
    draft.layout = machine.layout;
    const known = new Set(assembly.parts.map(part => part.versionId));
    draft.parts = [...assembly.parts, ...machine.parts.filter(part => !known.has(part.versionId))];
    draft.instances = [...assembly.instances.filter(instance => !motors.has(instance.id)), ...machine.instances];
    draft.mates = [...assembly.mates.filter(mate => !mate.ends.some(end => motors.has(end.instanceId))), ...machine.mates];
    if (machine.liftLoadKg !== undefined) draft.liftLoadKg = machine.liftLoadKg;
  });
  return keep(next, { ...savedOf(assembly), made: { ids: design.ids, key: machineKey(base), layout: layoutDigest(next), drawing: MACHINE_DRAWING } });
}

export const hasLayout = (assembly: AssemblyDocument): boolean => layoutOf(assembly).points.length > 0;

/** The clinician's tick for a design, kept with the design's code: another design, by another code, is asked about again. */
export const clinicianChecked = (assembly: AssemblyDocument, code: string): boolean => savedOf(assembly).cleared === code;
export const withClinicianCheck = (assembly: AssemblyDocument, code: string, ticked: boolean): AssemblyDocument => {
  const { cleared: _before, ...rest } = savedOf(assembly);
  return keep(assembly, ticked ? { ...rest, cleared: code } : rest);
};
