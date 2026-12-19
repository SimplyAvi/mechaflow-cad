/* Pin joints: a dowel or clevis pin with the holes it goes through. Like a screwed joint (`joints.ts`), it is
 * read from what the pin remembers, set when Add fasteners places it, or else from the holes on its line. */
import { Euler, Vector3 } from 'three';
import { isPinHole, resolvePart, type AssemblyDocument, type AssemblyInstance, type PinHoleStandard, type PinReference, type PinShearCheck } from '../precision/documents';
import type { Rebuilt } from '../precision/partSolid';
import { poseMatrix } from '../precision/mates';
import type { LibraryItem } from './catalog';
import { holeKey, holesOf, JOINT, LINE_TOLERANCE_MM, lineSpan, pinCanHold, pinStacks, shankReaches, stacks, upward, type Hole, type HoleRef, type JointMemory, type LineHole, type Stack } from './fasteners';
import { pinOfItemId } from './standards';
import { itemFor, sharedView, type LibraryView } from './view';

export interface PinJointHole {
  /** The component the hole is in, and its name. */
  instanceId: string;
  partName: string;
  ref: HoleRef;
  /** Shared by the walls that one hole, or one copy of it, goes through. */
  bore?: string;
  diameterMm: number;
  /** Where it lies along the pin, measured from under the head or a dowel's top end: the pin runs from -length to 0. */
  low: number;
  high: number;
  /** Whether the pin's own line goes through it: not once the hole or its part has moved aside or turned. */
  aligned: boolean;
  /** The pin the hole is made for, when it names one. */
  standard?: PinHoleStandard;
  /** Whether it is another feature on the line, such as a knock-out hole, that a change of the pin leaves alone. */
  beside?: boolean;
}

export interface PinJoint {
  /** The pin's component id, which names the joint. */
  id: string;
  pin: AssemblyInstance;
  item: LibraryItem;
  reference: PinReference;
  holes: PinJointHole[];
  /** The components whose hole the pin remembers but that is not there, or not built yet. */
  missing: string[];
}

const keyOf = ({ instanceId, ref }: { instanceId: string; ref: HoleRef }) => `${instanceId}/${holeKey(ref)}`;
const zAxis = (instance: AssemblyInstance) => new Vector3(0, 0, 1).applyEuler(new Euler(...instance.rotationRad, 'XYZ'));

/** Where a hole lies along a placed pin, rivet, insert or spring, measured from its origin along its own Z, and whether the part's line goes through it. */
export function holeAlong(instance: AssemblyInstance, owner: AssemblyInstance, hole: Hole): Pick<LineHole, 'low' | 'high' | 'open'> & { aligned: boolean } {
  const matrix = poseMatrix(owner), origin = new Vector3(...instance.positionMm), along = zAxis(instance);
  const { low, high, open } = lineSpan(hole, point => point.applyMatrix4(matrix).sub(origin).dot(along));
  const ends = [0, hole.lengthMm].map(mm => new Vector3(...hole.from).addScaledVector(new Vector3(...hole.axis), mm).applyMatrix4(matrix).sub(origin));
  const aligned = Math.abs(ends[1].clone().sub(ends[0]).normalize().dot(along)) > 1 - 1e-6
    && ends.every(end => end.addScaledVector(along, -end.dot(along)).length() <= LINE_TOLERANCE_MM);
  return { low, high, aligned, ...open && { open } };
}

/** The holes on the line of a placed part, each with where it lies along the part, measured from its origin along its own Z. */
export function lineThrough(lines: Stack[], instance: AssemblyInstance): { span: Stack['spans'][number]; low: number; high: number }[] {
  const origin = new Vector3(...instance.positionMm), axis = upward(zAxis(instance)), above = origin.dot(axis), up = zAxis(instance).dot(axis) > 0;
  const line = lines.find(found => found.direction.dot(axis) > 1 - 1e-6 && found.foot.distanceTo(origin.clone().addScaledVector(axis, -above)) <= LINE_TOLERANCE_MM);
  return (line?.spans ?? []).map(span => up ? { span, low: span.low - above, high: span.high - above } : { span, low: above - span.high, high: above - span.low });
}

/** Every pin placed in the assembly, with the holes it goes through: those it remembers, or else those on its line, and
 * any other its shank runs into that is too narrow for it. */
export function pinJointsOf(assembly: AssemblyDocument, view: LibraryView = sharedView, rebuilt?: Rebuilt): PinJoint[] {
  const placed = assembly.instances.flatMap(instance => {
    const item = itemFor(resolvePart(assembly, instance.reference), view);
    const reference = item?.category === 'pin' ? pinOfItemId(item.itemId) : undefined;
    return item && reference ? [{ instance, item, reference }] : [];
  });
  if (!placed.length) return [];
  const lines = stacks(assembly, rebuilt);
  return placed.map(({ instance, item, reference }): PinJoint => {
    const memory = instance.metadata[JOINT] as Partial<JointMemory> | undefined;
    const { lengthMm, diameterMm } = reference;
    const along = lineThrough(lines, instance), onLine = along.map(({ span }) => span);
    const own = pinStacks(reference, onLine).flat(), beside = new Set(onLine.filter(span => pinCanHold(diameterMm, span) && !own.includes(span)).map(keyOf));
    const reached = along.filter(({ low, high }) => shankReaches(lengthMm, low, high)).map(({ span }) => span);
    const held: { instanceId: string; ref: HoleRef }[] = Array.isArray(memory?.holes) ? memory.holes : reached.filter(span => pinCanHold(diameterMm, span));
    const known = new Set(held.map(keyOf)), narrow = reached.filter(span => span.diameterMm < diameterMm - 1e-3 && !known.has(keyOf(span)));
    for (const span of narrow) beside.add(keyOf(span));
    const missing = new Set<string>();
    const holes = [...held, ...narrow].flatMap(({ instanceId, ref }): PinJointHole[] => {
      const owner = assembly.instances.find(candidate => candidate.id === instanceId);
      const hole = owner && holesOf(resolvePart(assembly, owner.reference), rebuilt).find(candidate => holeKey(candidate.ref) === holeKey(ref));
      if (owner && !hole) missing.add(owner.name);
      if (!owner || !hole) return [];
      const { low, high, aligned } = holeAlong(instance, owner, hole);
      return [{ instanceId, partName: owner.name, ref, bore: hole.bore, diameterMm: hole.diameterMm, low, high, aligned, ...isPinHole(hole.standard) && { standard: hole.standard }, ...beside.has(keyOf({ instanceId, ref })) && { beside: true } }];
    });
    return { id: instance.id, pin: instance, item, reference, holes, missing: [...missing] };
  });
}

/** The holes of a joint the pin goes into. */
export const pinSpans = (joint: PinJoint): PinJointHole[] => joint.holes.filter(hole => hole.aligned && shankReaches(joint.reference.lengthMm, hole.low, hole.high));

/** What a pin's own holes say of the load across its pin: the largest load stated on any of them, and
 * the fewest planes and the lowest strength stated on any. */
export function pinHoleCheck(joint: PinJoint): (PinShearCheck & { partName: string }) | undefined {
  const checks = joint.holes.flatMap(hole => !hole.beside && hole.standard?.check ? [{ ...hole.standard.check, partName: hole.partName }] : []);
  const planes = checks.flatMap(check => check.planes ?? []), strengths = checks.flatMap(check => check.strengthMpa ?? []);
  const [largest] = checks.sort((a, b) => b.shearN - a.shearN);
  return largest && { ...largest, planes: planes.length ? Math.min(...planes) : null, ...strengths.length && { strengthMpa: Math.min(...strengths) } };
}
