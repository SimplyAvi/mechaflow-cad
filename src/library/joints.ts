/* Fastened joints: a screw with its washer, nut and the hole in every part it joins. A joint is read from
 * what the screw remembers (set when Add fasteners places it), or from where its hardware sits for a design
 * made before it did. Whether the hole and the screw agree is a fact of the design, so it is judged here and
 * reported in the Checks panel; changing the screw or a hole is proposed as one review that moves the holes,
 * the hardware and the drawing callouts together. See docs/standard-parts.md. */

import { Euler, Vector3 } from 'three';
import { holeCalloutText, threadMade, type NamedThread } from '../drawing/dimensions';
import { faceKey, unsplit } from '../kernel/references';
import { editDocument } from '../precision/documentFile';
import {
  canonicalJson, identity, isInsertHole, isScrewHole, referenceTo, resolvePart,
  type AssemblyChange, type AssemblyDocument, type AssemblyInstance, type CadDocument, type HoleStandard, type PartDocument, type PlaneBase, type Proposal, type Study,
} from '../precision/documents';
import type { Rebuilt } from '../precision/partSolid';
import { exportKinds, exportsOf } from '../precision/exports';
import { poseMatrix } from '../precision/mates';
import { bodiesAt, bodyCount } from '../precision/patterns';
import { facePlane, normalFrame, offsetFrame, planeFramesOf } from '../precision/planes';
import type { PlaneFrame, Vec3 } from '../precision/model';
import { threadSize } from '../precision/threads';
import { studiesOf, subjectOf } from '../precision/studies';
import type { AuthoringUnit } from '../types';
import type { LibraryItem } from './catalog';
import {
  acrossMm, canHold, clampOf, countersunkProud, flatNutEnd, holeGroup, holeKey, holeSeat, holesOf, JOINT, JOINT_OF, LINE_TOLERANCE_MM, lineSpan, nutFor, overCountersink, screwOfLength, seatFaces, shankReaches, sharesCountersink, stacks, threadDepth, threadsOn, upward, washerFor, withHoleDiameter,
  type Hole, type HoleRef, type JointMemory, type LineHole,
} from './fasteners';
import { seatDims, seatProblem, type SeatDims } from './standards';
import { holeFor, holeSize, holeSizes } from './holeSizes';
import { designationOfKey, fitsOfType, followsHole, holeDiameterMm, isThreadedFit, nutItemId, otherThread, referenceFor, screwOfItemId, seriesOf, sizeKey, threadKey, typeName } from './standards';
import { LOADS_FROM, LOADS_FROM_SIZING } from './loadMark';
import { libraryPartDocument } from './part';
import { itemFor, sharedView, type LibraryView } from './view';

export const SCREW_RECIPE = 'screw-change';
/** The screw sizes the library has hardware for. */
export const threads: readonly string[] = Object.keys(holeSizes);

/** The hole of one part that a joint passes through or threads into. */
export interface JointHole {
  /** The component the hole is in. */
  instanceId: string;
  /** That component's name, and the version of the part it is a copy of. */
  partName: string;
  partVersionId: string;
  ref: HoleRef;
  diameterMm: number;
  /** Where it lies along the screw, measured from under the head: the shank runs from -length to 0. */
  low: number;
  high: number;
  /** What the hole is for the screw: one it passes through, or one it threads into. */
  role: 'clearance' | 'tapped';
  /** Whether it is held between the head and the thread or nut that holds the screw. */
  clamped: boolean;
  /** The screw the hole is made for, when it names one. */
  standard?: HoleStandard;
  /** Where it is threaded, measured as the hole is. */
  threads?: LineHole['threads'];
  /** The counterbore or countersink it has, and where each one opens, measured as the hole is. */
  seat?: LineHole['seat'];
  /** Each piece of its wall in the finished solid, measured as the hole is, when that is known. */
  built?: LineHole['built'];
}

export interface Joint {
  /** The screw's component id, which names the joint. */
  id: string;
  screw: AssemblyInstance;
  item: LibraryItem;
  thread: string;
  washers: { instance: AssemblyInstance; item: LibraryItem }[];
  nuts: { instance: AssemblyInstance; item: LibraryItem }[];
  holes: JointHole[];
  /** The hole whose thread holds the screw, when one does. */
  tap?: JointHole;
  /** The lowest face of what the screw clamps, measured as its holes are. */
  low?: number;
  /** The components whose hole the screw remembers but that is not there, or not built yet. */
  missing: string[];
  /** The screw remembers it, as opposed to being read from where its hardware sits. */
  remembered: boolean;
}

const zAxis = (instance: AssemblyInstance) => new Vector3(0, 0, 1).applyEuler(new Euler(...instance.rotationRad, 'XYZ'));
const at = (instance: AssemblyInstance) => new Vector3(...instance.positionMm);
const fromLine = (point: Vector3, origin: Vector3, direction: Vector3) => {
  const offset = point.clone().sub(origin);
  return offset.addScaledVector(direction, -offset.dot(direction)).length();
};
const tidy = (value: number) => Math.round(value * 1000) / 1000 || 0;
const mm = (value: number) => `${Number(value.toFixed(2))}`;
/** Whether a washer sits under the head, not under the nut about a screw's length further on. */
export const isHeadSide = (joint: Pick<Joint, 'screw' | 'item'>, instance: AssemblyInstance): boolean =>
  at(instance).sub(at(joint.screw)).dot(zAxis(joint.screw)) > -joint.item.lengthMm! / 2;

function memoryOf(instance: AssemblyInstance): JointMemory | undefined {
  const memory = instance.metadata[JOINT] as Partial<JointMemory> | undefined;
  return memory && Array.isArray(memory.hardware) && Array.isArray(memory.holes) ? memory as JointMemory : undefined;
}

/** Every screw of the library placed in the assembly, with what it fastens. */
export function jointsOf(assembly: AssemblyDocument, view: LibraryView = sharedView, rebuilt?: Rebuilt): Joint[] {
  const placed = assembly.instances.flatMap(instance => {
    const item = itemFor(resolvePart(assembly, instance.reference), view);
    return item && ['screw', 'washer', 'nut'].includes(item.category) ? [{ instance, item }] : [];
  });
  const byId = new Map(placed.map(entry => [entry.instance.id, entry]));
  const lines = stacks(assembly, rebuilt);
  return placed.filter(entry => entry.item.category === 'screw' && entry.item.thread && holeSize(entry.item.thread)).map(({ instance, item }): Joint => {
    const thread = item.thread!, memory = memoryOf(instance);
    const axis = upward(zAxis(instance)), head = at(instance);
    const line = lines.find(found => found.direction.dot(axis) > 1 - 1e-6 && found.foot.distanceTo(head.clone().addScaledVector(axis, -head.dot(axis))) <= LINE_TOLERANCE_MM);
    const here = (candidate: AssemblyInstance) => zAxis(candidate).dot(axis) ** 2 > 1 - 1e-6 && fromLine(at(candidate), head, axis) <= LINE_TOLERANCE_MM
      && Math.abs(at(candidate).sub(head).dot(axis)) <= item.lengthMm! + 30;
    const remembered = memory ? memory.hardware.flatMap(id => byId.get(id) ?? []) : placed.filter(entry => entry.instance.id !== instance.id && here(entry.instance));
    const screw = screwOfItemId(item.itemId), above = head.dot(axis), up = zAxis(instance).dot(axis) > 0;
    const spans: { instanceId: string; ref: HoleRef }[] = memory ? memory.holes : (line?.spans ?? [])
      .filter(span => (!screw || canHold(screw, span)) && (up ? shankReaches(item.lengthMm!, span.low - above, span.high - above) : shankReaches(item.lengthMm!, above - span.high, above - span.low)))
      .map(({ instanceId, ref }) => ({ instanceId, ref }));
    const missing = new Set<string>();
    const found = spans.flatMap(({ instanceId, ref }) => {
      const owner = assembly.instances.find(candidate => candidate.id === instanceId);
      const hole = owner && holesOf(resolvePart(assembly, owner.reference), rebuilt).find(candidate => holeKey(candidate.ref) === holeKey(ref));
      if (owner && !hole) missing.add(owner.name);
      if (!owner || !hole) return [];
      const matrix = poseMatrix(owner), along = zAxis(instance);
      return [{ instanceId, partName: owner.name, partVersionId: owner.reference.versionId, ref, diameterMm: hole.diameterMm, ...lineSpan(hole, point => point.applyMatrix4(matrix).sub(head).dot(along)), ...hole.standard && { standard: hole.standard } }];
    });
    const nuts = remembered.filter(entry => entry.item.category === 'nut');
    const clamp = clampOf(screw ?? { type: 'socket-head', thread }, found, nuts.length > 0);
    const holes = found.map((hole): JointHole => ({ ...hole, role: clamp.threaded.includes(hole) ? 'tapped' : 'clearance', clamped: clamp.clamped.includes(hole) }));
    const tap = clamp.tap && holes[found.indexOf(clamp.tap)];
    return {
      id: instance.id, screw: instance, item, thread, holes, ...tap && { tap }, ...Number.isFinite(clamp.low) && { low: clamp.low }, missing: [...missing], remembered: Boolean(memory),
      washers: remembered.filter(entry => entry.item.category === 'washer'), nuts,
    };
  });
}

/* Whether the joint holds together */

export interface Misfit { kind: 'hole' | 'hardware' | 'screw' | 'seat'; text: string; instanceId: string; /** What to do about a seat. */ fix?: string }

/** How to have a joint placed afresh. Removing a screw leaves its washer and nut, so each is named. */
export const placeAgain = (joint: Joint): string =>
  `remove ${[joint.screw, ...[...joint.washers, ...joint.nuts].map(entry => entry.instance)].map(instance => instance.name).join(', ')}, then add fasteners again.`;

/** How far a head or nut may be from its seat and still sit in it. */
const SEATED_MM = 0.01;
/** The outermost hole on the head's side of what the screw clamps: the one the head bears on. */
const headHole = (holes: JointHole[]): JointHole | undefined =>
  holes.filter(hole => hole.clamped && hole.role === 'clearance').sort((a, b) => b.high - a.high)[0];
const thick = (washers: Joint['washers']) => washers.reduce((sum, entry) => sum + entry.item.lengthMm!, 0);
/** Where the nut, with its washer, presses, measured as the holes are. */
function nutFace(joint: Joint): number | undefined {
  if (!joint.nuts.length) return undefined;
  const axis = zAxis(joint.screw), faces = joint.nuts.map(({ instance, item }) =>
    at(instance).sub(at(joint.screw)).dot(axis) + Math.max(0, zAxis(instance).dot(axis)) * item.lengthMm!);
  return Math.min(...faces) + thick(joint.washers.filter(entry => !isHeadSide(joint, entry.instance)));
}
/** Whether a hole lies wholly past the nut, as the far wall of a slot that holds the nut does, so that the nut does not bear on it.
 * One with a seat for the nut never does: the nut belongs in it. */
export const pastNut = (joint: Joint, hole: Pick<LineHole, 'low' | 'high' | 'seat'>): boolean =>
  !seatFaces(hole, -1) && hole.high < (nutFace(joint) ?? -Infinity) - SEATED_MM;
/** The outermost hole at the other end: the one a nut bears on. */
const nutHole = (joint: Joint): JointHole | undefined => joint.holes.filter(hole => hole.clamped && !pastNut(joint, hole)).sort((a, b) => a.low - b.low)[0];
/** How far what presses at `face` is inside the walls of the clamped holes, out to where they end toward `sign`. Walls that
 * touch are one; a face in a gap between walls, or at the end of one, is not inside. */
function buriedMm(joint: Joint, face: number, sign: 1 | -1): number {
  const walls: { low: number; high: number }[] = [];
  for (const piece of joint.holes.flatMap(hole => hole.clamped && hole.built || []).sort((a, b) => a.low - b.low)) {
    const last = walls.at(-1);
    if (last && piece.low <= last.high + SEATED_MM) last.high = Math.max(last.high, piece.high);
    else walls.push({ ...piece });
  }
  const wall = walls.find(({ low, high }) => low + SEATED_MM < face && face < high - SEATED_MM);
  return !wall ? 0 : sign > 0 ? wall.high - face : face - wall.low;
}

/** How to give a nut that covers the mouth of a countersink a flat face to bear on. */
export function flatFace(joint: Joint, under: JointHole): string {
  const head = screwOfItemId(joint.item.itemId)?.type === 'countersunk' ? headHole(joint.holes) : undefined;
  const fix = flatNutEnd(under.partName, under, head, 1);
  return sharesCountersink(under, head, 1) ? `${fix} Then ${placeAgain(joint)}` : fix;
}

/** How far the head and the nut, each with its washer, are from where they bear, outward, or inward where less than 0.
 * In a seat made for it each has to be there; on a plain face only one inside a wall of the finished solid is counted. */
export function offFace(joint: Joint): { head: number; nut: number } {
  const type = screwOfItemId(joint.item.itemId)?.type;
  if (!type || type === 'set') return { head: 0, nut: 0 };
  const countersunk = type === 'countersunk', top = headHole(joint.holes), under = nutHole(joint);
  const settled = (off: number) => Math.abs(off) <= SEATED_MM ? 0 : off;
  const lifted = countersunk ? 0 : thick(joint.washers.filter(entry => isHeadSide(joint, entry.instance)));
  const sunk = top !== undefined && seatFaces(top, 1) && countersunk === (top.seat!.kind === 'countersink');
  const face = nutFace(joint);
  return {
    head: !top || countersunk && !sunk ? 0 : sunk ? settled(-top.high - lifted) : -buriedMm(joint, -lifted, 1),
    nut: !under || face === undefined ? 0
      : under.seat?.kind === 'counterbore' && seatFaces(under, -1) ? settled(under.low - face) : -buriedMm(joint, face, -1),
  };
}

/** Heads and the seats they are in, or lack: a countersunk head needs a countersink, any other head must
 * not sit on one, nor a nut or its washer, what is sunk into a counterbore has to fit inside it, and the head and nut have to be down in their seats and not inside the part. */
function seatMisfits(joint: Joint): Misfit[] {
  const screw = screwOfItemId(joint.item.itemId);
  // A set screw has no head to seat.
  if (!screw || screw.type === 'set') return [];
  const countersunk = screw.type === 'countersunk', top = headHole(joint.holes);
  const list: Misfit[] = [];
  const add = (hole: JointHole, text: string, fix: string) => list.push({ kind: 'seat', instanceId: hole.instanceId, text, fix });
  if (countersunk && top && !(top.seat?.kind === 'countersink' && seatFaces(top, 1))) {
    add(top, `${joint.screw.name} is countersunk and ${top.partName} has no countersink for it, so its head bears on the rim of the hole.`,
      `Open ${top.partName} and set the hole's type to Countersink, then ${placeAgain(joint)}`);
  }
  const underneath = joint.washers.filter(entry => isHeadSide(joint, entry.instance));
  const off = offFace(joint);
  if (top && off.head) {
    add(top, top.seat && seatFaces(top, 1) && countersunk === (top.seat.kind === 'countersink')
      ? `The head of ${joint.screw.name} does not sit in the ${top.seat.kind} in ${top.partName}: it is ${mm(Math.abs(off.head))} mm too ${off.head > 0 ? 'high' : 'low'}.`
      : `The head of ${joint.screw.name} is ${mm(-off.head)} mm inside ${top.partName}, which has no counterbore for it.`, `To seat it, ${placeAgain(joint)}`);
  }
  const behind = joint.washers.filter(entry => !isHeadSide(joint, entry.instance));
  const under = nutHole(joint), pressing = behind[0] ?? joint.nuts[0];
  if (under && off.nut) {
    add(under, under.seat?.kind === 'counterbore' && seatFaces(under, -1)
      ? `${pressing.instance.name} does not sit in the counterbore in ${under.partName}: it is ${mm(Math.abs(off.nut))} mm ${off.nut > 0 ? 'off' : 'below'} the floor.`
      : `${pressing.instance.name} is ${mm(-off.nut)} mm inside ${under.partName}, which has no counterbore for it.`, `To seat it, ${placeAgain(joint)}`);
  }
  if (under && pressing && overCountersink(under, -1, pressing.item)) {
    add(under, `${pressing.instance.name} covers only the mouth of the countersink in ${under.partName}, so it has no flat face to bear on.`, flatFace(joint, under));
  }
  for (const hole of joint.holes) {
    if (!hole.seat || !hole.clamped) continue;
    const underHead = hole === top && seatFaces(hole, 1), atNut = hole === under && seatFaces(hole, -1);
    if (hole.seat.kind === 'countersink') {
      if (!countersunk && underHead) {
        add(hole, `${hole.partName} is countersunk for a ${isScrewHole(hole.standard) ? typeName(hole.standard.type) : 'countersunk screw'}, and the ${typeName(screw.type)} of ${joint.screw.name} bears only on its rim.`,
          `Open ${hole.partName} and change the hole's type, or use the countersunk screw it is made for.`);
      }
      continue;
    }
    // What sits in the counterbore: the head or a washer under it, or the nut and its washer at the far end.
    const inside = [...underHead ? [joint, ...underneath] : [], ...atNut ? [...behind, ...joint.nuts] : []];
    for (const entry of inside) {
      const item = entry === joint ? joint.item : (entry as Joint['washers'][number]).item;
      const across = acrossMm(item);
      if (across <= hole.seat.diameterMm + 1e-6) continue;
      const name = entry === joint ? `The head of ${joint.screw.name}` : (entry as Joint['washers'][number]).instance.name;
      add(hole, `${name} is ${mm(across)} mm across, too wide for the Ø${mm(hole.seat.diameterMm)} mm counterbore in ${hole.partName}.`,
        entry === joint ? `Use the screw the hole is made for, or open ${hole.partName} and change the hole's type.` : `Remove ${(entry as Joint['washers'][number]).instance.name}, or open ${hole.partName} and change the hole's type.`);
    }
    if (countersunk && underHead) {
      add(hole, `${joint.screw.name} is countersunk, and ${hole.partName} has a counterbore, whose flat floor its head does not sit on.`,
        `Open ${hole.partName} and set the hole's type to Countersink, then ${placeAgain(joint)}`);
    }
  }
  return list;
}

/** The size a hole should be for `thread`: where the screw passes through or threads in. */
export const wantedHole = (thread: string, role: JointHole['role']): number => role === 'tapped' ? holeSize(thread)!.tapMm : holeSize(thread)!.holeMm;

/** Whether a hole of a joint is the size a screw of `thread` needs for what it does there. */
export const holeTakes = (thread: string, { diameterMm, threads: carried, role, standard }: JointHole): boolean =>
  // A hole for a threaded insert takes the screws of the insert's thread, at the maker's hole size.
  standard && isInsertHole(standard) ? role === 'tapped' && threadKey(standard.thread) === thread && Math.abs(diameterMm - holeDiameterMm(standard)!) < 0.01
    : holeFor(thread, diameterMm) === role && otherThread(thread, carried) === undefined;

/** Why a joint whose remembered holes are not all found is not judged. */
export const missingHoles = (joint: Joint): string =>
  `The hole ${joint.screw.name} goes through in ${listed(joint.missing)} is not there, or is still being built.`;

/** Whether the library has a nut of the joint's own size, where it has nuts. */
export const hasNuts = (joint: Joint): boolean => !joint.nuts.length || nutItemId(designationOfKey(joint.thread)!) !== undefined;

/** What disagrees in a joint: a hole that is not a standard size for its screw, a washer or nut of another size. */
export function misfits(joint: Joint): Misfit[] {
  const { thread } = joint, size = holeSize(thread)!;
  const list: Misfit[] = [];
  const screw = screwOfItemId(joint.item.itemId);
  const top = headHole(joint.holes);
  for (const hole of joint.holes) {
    const wanted = isScrewHole(hole.standard) ? hole.standard : undefined;
    // Where the head has a seat, that says which kind of screw: a hole further along only lets it through, or takes its nut.
    const passed = top?.seat && hole !== top && (!hole.seat || hole.seat.kind === 'counterbore' && !seatFaces(hole, 1)) && wanted?.type !== screw?.type;
    // A hole made for a screw of this size still asks for its own kind and grade.
    if (screw && wanted && !passed && threadKey(wanted.thread) === thread && (wanted.type !== screw.type || wanted.grade !== screw.grade)) {
      list.push({ kind: 'screw', instanceId: hole.instanceId, text: `${hole.partName} has a hole made for a ${thread} ${typeName(wanted.type)} of grade ${wanted.grade}, and ${joint.screw.name} is a ${typeName(screw.type)} of grade ${screw.grade}.` });
    }
    if (holeTakes(thread, hole)) continue;
    if (hole.standard && isInsertHole(hole.standard)) {
      const its = `${hole.partName} has a hole for ${/^M[48]/.test(hole.standard.thread) ? 'an' : 'a'} ${hole.standard.thread} threaded insert`;
      list.push({
        kind: 'hole', instanceId: hole.instanceId,
        text: threadKey(hole.standard.thread) !== thread ? `${its}, which ${joint.screw.name} does not thread into: it is ${thread}.`
          : hole.role !== 'tapped' ? `${its} where ${joint.screw.name} has to pass through.`
            : `${its} that is Ø${mm(hole.diameterMm)} mm, not the Ø${mm(holeDiameterMm(hole.standard)!)} mm its maker asks for.`,
      });
      continue;
    }
    const other = otherThread(thread, hole.threads);
    if (other) {
      list.push({ kind: 'hole', instanceId: hole.instanceId, text: `${hole.partName} has a hole threaded for ${other}, which ${joint.screw.name} does not thread into: it is ${thread}.` });
      continue;
    }
    const designation = designationOfKey(thread)!;
    const near = hole.role === 'tapped'
      ? `a Ø${mm(size.tapMm)} mm hole to thread into`
      : `a Ø${mm(size.fineMm)} to ${mm(size.coarseMm)} mm clearance hole, ${seriesOf(designation) === 'inch' ? 'normal fit' : 'ISO 273 medium'} Ø${mm(size.holeMm)} mm`;
    list.push({ kind: 'hole', instanceId: hole.instanceId, text: `${hole.partName} has a ${hole.threads ? 'threaded ' : ''}Ø${mm(hole.diameterMm)} mm hole where ${thread} needs ${near}.` });
  }
  for (const { instance, item } of [...joint.washers, ...joint.nuts]) {
    // A washer goes on every thread of its nominal size, fine or coarse.
    if (item.category === 'washer' ? sizeKey(item.thread ?? '') === sizeKey(thread) : item.thread === thread) continue;
    list.push({ kind: 'hardware', instanceId: instance.id, text: `${instance.name} is ${item.thread ?? 'another size'}, not ${thread}.` });
  }
  return [...list, ...seatMisfits(joint)];
}

/** The screw sizes that every misfit hole of the joint would take, when there is one. */
export function threadsFitting(joint: Joint): string[] {
  const holes = joint.holes.filter(hole => !holeTakes(joint.thread, hole));
  // An insert's thread stays as it is, so another screw size has to agree with every insert in the joint.
  const inserts = joint.holes.filter(hole => hole.standard && isInsertHole(hole.standard));
  return threads.filter(thread => thread !== joint.thread && holes.length > 0 && [...holes, ...inserts].every(hole => holeTakes(thread, hole)));
}

/* Callouts the drawing makes of a part's holes */

/** How many holes are made of two copies of `hole` that meet from opposite ends, each with its seat. Worked out before
 * the part is built, so copies that only the solid can place are counted as separate holes. */
function seatedBothEnds(part: PartDocument, { from, axis, lengthMm, ref, seat }: Hole): number {
  if (!seat || ref.kind !== 'hole') return 0;
  const frames = planeFramesOf(part);
  const mirrorPlane = (about: PlaneBase): PlaneFrame | null => {
    if (about.kind === 'face') {
      const on = facePlane(part, about.face, frames);
      return on && normalFrame(on.normal, on.point);
    }
    const plane = part.features.find(item => item.id === about.planeId), known = frames.get(about.planeId);
    if (known || plane?.kind !== 'plane' || plane.definition.kind !== 'offset') return known ?? null;
    const base = mirrorPlane(plane.definition.from);
    return base && offsetFrame(base, plane.definition.offsetMm);
  };
  const along = (distance: number) => from.map((value, i) => value + axis[i] * distance) as unknown as Vec3;
  let bodies: Vector3[][];
  try {
    bodies = bodiesAt(part.features, ref.featureId, [along(seat.atMm[0]), along(seat.atMm[0] > lengthMm / 2 ? 0 : lengthMm)], { mirrorPlane, cylinderAxis: () => null, edgeDirection: () => null })
      .map(points => points.map(point => new Vector3(...point)));
  } catch {
    return 0;
  }
  const meet = ([mouth, end]: Vector3[], [otherMouth, otherEnd]: Vector3[]) => {
    const reach = end.distanceTo(mouth), inward = end.clone().sub(mouth).normalize(), apart = otherMouth.clone().sub(mouth).dot(inward);
    return fromLine(otherMouth, mouth, inward) <= LINE_TOLERANCE_MM && otherEnd.clone().sub(otherMouth).normalize().dot(inward) < -1 + 1e-6
      && apart > 0 && apart < reach + otherEnd.distanceTo(otherMouth);
  };
  return bodies.filter((body, i) => bodies.slice(i + 1).some(other => meet(body, other))).length;
}

/** The hole callouts a part's drawing carries, as the sheet writes them. The count is left out where it is not known. */
export function holeCallouts(part: PartDocument, units: AuthoringUnit): string[] {
  const extrude = part.features.find(item => item.kind === 'extrude' && item.id === part.body?.featureId);
  const depth = extrude?.kind === 'extrude' ? extrude.depthMm : 0;
  const read = holesOf(part), known = new Set(read.map(hole => holeKey(hole.ref)));
  // A thread feature threads one hole of a pattern, and leaves the others as they were drilled. The sheet names the first on each hole.
  const called = (hole: { diameterMm: number; standard?: HoleStandard }, ref: HoleRef, blindMm: number | null, counted: boolean, seat: SeatDims | undefined, paired = 0) => {
    const threads = threadsOn(part, [ref]).filter((thread, i, all) => all.findIndex(item => unsplit(faceKey(item.face)) === unsplit(faceKey(thread.face))) === i), bodies = ref.kind === 'circle' ? 1 : bodyCount(part.features, ref.featureId), rest = bodies - threads.length - paired * 2;
    return [
      ...paired ? [{ diameterMm: hole.diameterMm, blindMm: null, seat, both: true, count: paired, thread: undefined }] : [],
      ...threads.map(thread => ({ diameterMm: hole.diameterMm, blindMm, seat, both: false, count: counted ? 1 : null, thread: thread as NamedThread | undefined })),
      ...rest > 0 ? [{ diameterMm: hole.diameterMm, blindMm, seat, both: false, count: counted ? rest : null, thread: threadMade(hole) }] : [],
    ];
  };
  const holes = [
    // A counterbore is not part of the hole's length, and both are measured from the face.
    ...read.flatMap(hole => {
      const deep = hole.lengthMm + (hole.seat?.kind === 'counterbore' ? hole.seat.depthMm : 0);
      return called(hole, hole.ref, deep >= depth - 1e-6 ? null : deep, true, hole.seat, seatedBothEnds(part, hole));
    }),
    // A hole in a side face or a later boss is not along the extrusion, so its own feature says what it is,
    // and how many walls it goes through is not known.
    ...part.features.flatMap(feature => feature.kind === 'hole' && !known.has(holeKey({ kind: 'hole', featureId: feature.id }))
      ? called(feature, { kind: 'hole', featureId: feature.id }, feature.depthMm, false, holeSeat(feature)) : []),
  ];
  const groups = new Map<string, { hole: (typeof holes)[number]; count: number | null }>();
  for (const hole of holes) {
    const key = `${hole.diameterMm.toFixed(5)}/${hole.blindMm === null ? 'thru' : hole.blindMm.toFixed(5)}/${hole.thread ? `${hole.thread.designation}/${hole.thread.lengthMm ?? 'full'}` : ''}/${hole.seat ? `${hole.seat.kind} ${hole.seat.diameterMm}x${hole.seat.depthMm} ${hole.both}` : ''}`, group = groups.get(key);
    groups.set(key, { hole, count: hole.count === null || group?.count === null ? null : (group?.count ?? 0) + hole.count });
  }
  return [...groups.values()].map(({ hole, count }) => holeCalloutText(count ?? 1, hole.diameterMm, units, hole.blindMm, hole.thread, hole.seat, hole.both));
}

/* Changing the screw */

const pluralOf = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const listed = (names: string[]) => names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');

/** A joint as far as its holes go: a screw's or a pin's. */
type Holed = { id: string; holes: { instanceId: string; ref: HoleRef }[] };
/** The hole, and those resized with it, as its part's version names them. */
function keysOf(assembly: AssemblyDocument, hole: Holed['holes'][number]): string[] {
  const part = resolvePart(assembly, assembly.instances.find(item => item.id === hole.instanceId)!.reference);
  return holeGroup(part, hole.ref).map(ref => `${part.versionId}/${holeKey(ref)}`);
}

/** Why no one size suits the holes of these joints: one hole would have to be threaded in one place and open in another. */
export function twoWays(assembly: AssemblyDocument, joints: Joint[]): string | undefined {
  const roles = new Map<string, JointHole['role']>();
  const torn = joints.flatMap(joint => joint.holes).find(hole => keysOf(assembly, hole).some(key => {
    const role = roles.get(key) ?? hole.role;
    roles.set(key, role);
    return role !== hole.role;
  }));
  return torn && `One hole of ${torn.partName} would have to be threaded in one place and let the screw pass in another, and it has one size. Open its part and drill them as separate holes, or thread it all the way through.`;
}

/** The joints that have to change together: any whose hole is the one resized, or tied equal to it. */
export function closure<T extends Holed>(assembly: AssemblyDocument, all: T[], chosen: T[]): T[] {
  const selected = new Map(chosen.map(joint => [joint.id, joint]));
  const reach = (joint: T) => joint.holes.flatMap(hole => keysOf(assembly, hole));
  const touched = new Set([...selected.values()].flatMap(reach));
  for (let grown = true; grown;) {
    grown = false;
    for (const joint of all) {
      if (selected.has(joint.id)) continue;
      const keys = reach(joint);
      if (keys.some(key => touched.has(key))) {
        selected.set(joint.id, joint);
        keys.forEach(key => touched.add(key));
        grown = true;
      }
    }
  }
  return [...selected.values()];
}

const renamed = (instance: AssemblyInstance, from: string, to: string): string =>
  instance.name.startsWith(from) ? `${to}${instance.name.slice(from.length)}` : instance.name;

/** One review that changes `jointIds` to screws of `thread`: the hole in every part the joints hold
 * takes the standard size for it, the screw, washer and nut are replaced by library parts of that size
 * and moved to keep the parts clamped, and the drawings, which are made from the parts, follow. Nothing
 * changes until the review is accepted. */
export function proposeThreadChange<T extends CadDocument>(document: T, jointIds: string[], thread: string, view: LibraryView = sharedView, rebuilt?: Rebuilt): T {
  if (document.kind !== 'assembly') throw Error('Screws are changed in an assembly.');
  const assembly = document as AssemblyDocument;
  const designation = designationOfKey(thread);
  if (!designation || !holeSize(thread)) throw Error(`The library has no ${thread} screws.`);
  if (assembly.proposals.some(item => item.status === 'pending' && item.source.recipeId === SCREW_RECIPE)) {
    throw Error('A screw change is already waiting in the review queue. Accept or reject it first.');
  }
  const all = jointsOf(assembly, view, rebuilt);
  const chosen = jointIds.map(id => all.find(joint => joint.id === id));
  if (!chosen.length || chosen.some(joint => !joint)) throw Error('That screw is no longer in the assembly.');
  const joints = closure(assembly, all, chosen as Joint[]);
  const absent = joints.find(joint => joint.missing.length);
  if (absent) throw Error(missingHoles(absent));
  const unclamped = joints.find(joint => followsHole(screwOfItemId(joint.item.itemId)?.type));
  if (unclamped) throw Error(`${unclamped.screw.name} takes its size from the hole it goes into. Change that hole in its part, then add fasteners again.`);
  const torn = twoWays(assembly, joints);
  if (torn) throw Error(torn);
  const inserted = joints.flatMap(joint => joint.holes).find(hole => hole.standard && isInsertHole(hole.standard) && !holeTakes(thread, hole));
  if (inserted) throw Error(`${inserted.partName} has a hole for a threaded insert that a ${thread} screw cannot use. Change that hole in its part, then add fasteners again.`);

  /* Holes: each part is revised once, however many of its holes change. */
  const revised = new Map<string, { before: PartDocument; after: PartDocument }>();
  for (const joint of joints) {
    for (const found of joint.holes) {
      // A hole made for a screw moves to the new size with it, keeping its fit. The length was the old screw's.
      // One threaded where the screw has to pass becomes a clearance hole, where its screw has that fit.
      const held = isScrewHole(found.standard) ? found.standard : undefined;
      const fit = held && (found.role === 'clearance' && isThreadedFit(held.fit) ? 'normal' : held.fit);
      const moved = held && fit && fitsOfType(held.type).includes(fit) && (held.thread !== designation || fit !== held.fit)
        ? { ...held, ...referenceFor(held.type, designation, held), lengthMm: null, fit } : undefined;
      // A head is never left without the seat its hole had.
      const unseated = moved && seatProblem(moved);
      if (unseated) throw Error(`${unseated} Change the hole's type in ${found.partName} first, or choose another size.`);
      const owner = assembly.instances.find(item => item.id === found.instanceId)!;
      const before = resolvePart(assembly, owner.reference);
      const carried = found.role === 'tapped' ? designation : null;
      const recut = threadsOn(before, holeGroup(before, found.ref)).some(item => item.designation !== carried);
      if (!moved && !recut && holeTakes(thread, found)) continue;
      const entry = revised.get(before.versionId) ?? { before, after: before };
      const wanted = (moved && holeDiameterMm(moved)) ?? wantedHole(thread, found.role);
      if (moved) entry.after = withReference(entry.after, found.ref, moved);
      entry.after = withHoleDiameter(recut ? withThread(entry.after, found.ref, carried) : entry.after, found.ref, wanted);
      revised.set(before.versionId, entry);
    }
  }
  for (const entry of revised.values()) entry.after = { ...entry.after, revision: entry.before.revision + 1, versionId: identity() };

  /* Hardware: library parts of the new size, kept where the clamped stack is. */
  const parts = new Map<string, PartDocument>(), gone = new Map<string, PartDocument>();
  const partOfItem = (item: LibraryItem): PartDocument => {
    const found = parts.get(item.itemId) ?? libraryPartDocument(item.itemId);
    parts.set(item.itemId, found);
    return found;
  };
  const hardware: AssemblyChange[] = [];
  const notModeled: string[] = [];
  const lengths: string[] = [];
  for (const joint of joints) {
    const axis = zAxis(joint.screw), along = (instance: AssemblyInstance) => at(instance).dot(axis);
    const washer = joint.washers[0], nut = joint.nuts[0];
    const washerNew = washerFor(thread), like = screwOfItemId(joint.item.itemId);
    const nutNew = joint.nuts.length ? nutFor(thread, like?.type) : undefined;
    const oldNut = nut?.item.lengthMm ?? 0;
    // A counterbore is deeper for a larger screw, so what sits on its floor moves with the floor.
    const deeper = (hole: JointHole | undefined): number => {
      if (hole?.seat?.kind !== 'counterbore' || !isScrewHole(hole.standard)) return 0;
      const next = seatDims({ ...hole.standard, thread: designation });
      return next ? next.depthMm - hole.seat.depthMm : 0;
    };
    const head = headHole(joint.holes), seated = head && seatFaces(head, 1) ? head : undefined;
    // A countersunk head with no countersink stands proud, further for a larger one.
    const proud = (name: string) => seated || like?.type !== 'countersunk' || !head ? 0 : countersunkProud(name, head.diameterMm);
    // What a seat holds goes to the seat, wherever it was left, and a head left inside a part comes out to its face.
    const rest = washer ? along(washer.instance) : along(joint.screw) - proud(designationOfKey(joint.thread)!);
    const top = seated ? along(joint.screw) + seated.high - deeper(seated) : rest + buriedMm(joint, rest - along(joint.screw), 1);
    const screwAt = top + (washer ? washerNew.lengthMm!
      : head && like?.type === 'countersunk' && !seated ? countersunkProud(designation, wantedHole(thread, 'clearance')) : 0);
    // Where the nut bears, or the end of the wall it was left inside. Where a wall is not known, the parts' lower face.
    const face = nut && along(nut.instance) + oldNut, clamped = joint.low === undefined ? undefined : along(joint.screw) + joint.low;
    const last = nutHole(joint), under = last && seatFaces(last, -1) ? last : undefined;
    const known = joint.holes.every(hole => !hole.clamped || hole.built);
    const bearing = face === undefined ? clamped : under ? along(joint.screw) + under.low
      : known ? face - buriedMm(joint, face - along(joint.screw), -1) : clamped !== undefined && clamped < face - 0.01 ? clamped : face;
    const bottom = bearing === undefined ? undefined : bearing + deeper(under);
    const tapped = nut ? undefined : joint.tap;
    const grip = bottom === undefined ? undefined : screwAt - bottom;
    const screwSize = holeSize(thread)!.screwMm;
    const screw = grip === undefined ? screwOfLength(thread, joint.item.lengthMm!, Infinity, joint.item.lengthMm!, like)
      : tapped ? screwOfLength(thread, grip + threadDepth(tapped, screwSize), grip + (tapped.high - tapped.low), grip + threadDepth(tapped, screwSize / 2), like)
        : screwOfLength(thread, grip + screwSize, Infinity, grip + screwSize, like);
    if (!screw) throw Error(`No ${thread} screw in the library is long enough for the joint at ${joint.screw.name}.`);
    if (!nut && !tapped) notModeled.push(joint.screw.name);
    lengths.push(`${thread} × ${screw.lengthMm}`);

    const move = (instance: AssemblyInstance, scalar: number): Vec3 => at(instance).addScaledVector(axis, scalar - along(instance)).toArray().map(tidy) as unknown as Vec3;
    const swap = (entry: { instance: AssemblyInstance; item: LibraryItem }, item: LibraryItem, scalar: number, metadata = entry.instance.metadata) => {
      // Hardware that is the size and length wanted, where it should be, stays as it is.
      if (item.itemId === entry.item.itemId && Math.abs(scalar - along(entry.instance)) < 1e-6) return;
      const next = partOfItem(item);
      gone.set(entry.instance.reference.versionId, resolvePart(assembly, entry.instance.reference));
      const name = renamed(entry.instance, entry.item.name, item.name);
      hardware.push({
        collection: 'instances', before: entry.instance,
        after: { ...entry.instance, name, reference: referenceTo(next), positionMm: move(entry.instance, scalar), metadata },
      });
      // The joint that fastens it is named for it.
      for (const mate of assembly.mates) {
        if (mate.name === entry.instance.name && mate.ends.some(end => end.instanceId === entry.instance.id)) hardware.push({ collection: 'mates', before: mate, after: { ...mate, name } });
      }
    };
    const memory: JointMemory = {
      hardware: [...joint.washers, ...joint.nuts].map(entry => entry.instance.id),
      holes: joint.holes.map(({ instanceId, ref }) => ({ instanceId, ref })),
    };
    swap({ instance: joint.screw, item: joint.item }, screw, screwAt, { ...joint.screw.metadata, [JOINT]: memory });
    for (const entry of joint.washers) swap(entry, washerNew, top, { ...entry.instance.metadata, [JOINT_OF]: joint.id });
    for (const entry of joint.nuts) swap(entry, nutNew!, bottom === undefined ? along(entry.instance) : bottom - nutNew!.lengthMm!, { ...entry.instance.metadata, [JOINT_OF]: joint.id });
  }

  const partChanges: AssemblyChange[] = [...revised.values()].map(({ before, after }) => ({ collection: 'parts', before, after }));
  const placedChanges: AssemblyChange[] = [...revised.values()].flatMap(({ before, after }) => repinned(assembly, before, after));
  const added: AssemblyChange[] = [...parts.values()].filter(part => !assembly.parts.some(item => item.versionId === part.versionId)).map(part => ({ collection: 'parts', before: null, after: part }));
  const removed: AssemblyChange[] = [...gone.values()].filter(part => !parts.has(itemOf(part))).map(part => ({ collection: 'parts', before: part, after: null }));
  const changes = [...added, ...partChanges, ...placedChanges, ...hardware, ...removed];
  if (!partChanges.length && !hardware.length) throw Error(`Every selected joint already has ${thread} hardware and holes the size of it.`);

  /* What this makes out of date, in words. */
  const made = new Set([...revised.values()].map(({ before }) => before.id));
  const studied = studiesOf(assembly).filter((study: Study) => {
    const subject = subjectOf(assembly, study.instanceId);
    return subject && made.has(subject.part.id) && study.solvedResult;
  });
  const sized = joints.filter(joint => joint.screw.metadata[LOADS_FROM] === LOADS_FROM_SIZING);
  const files = [...revised.values()].flatMap(({ before }) => exportsOf(before).map(record => `${before.name} ${exportKinds[record.kind].label}`));
  const old = [...new Set(joints.map(joint => joint.thread))];
  const groupId = identity();
  const count = joints.length;
  const fromText = old.length === 1 && old[0] !== thread ? ` from ${old[0]}` : '';
  const rationale = [
    `${thread} screws pass through ${seriesOf(designation) === 'inch' ? 'normal' : 'ISO 273 medium'} clearance holes of Ø${mm(holeSize(thread)!.holeMm)} mm and thread into Ø${mm(holeSize(thread)!.tapMm)} mm holes. Accepting this changes ${revised.size ? `holes in ${pluralOf(revised.size, 'part')}, the hardware of ${pluralOf(count, 'joint')} and the drawings of the parts` : `the hardware of ${pluralOf(count, 'joint')}`}, in one step.`,
    'The drawings are made from the parts, so each hole callout follows its hole. Undo takes the whole change back.',
    ...closureNote(chosen as Joint[], joints),
    ...notModeled.length ? [`${pluralOf(notModeled.length, 'screw')} thread${notModeled.length === 1 ? 's' : ''} into something that is not modeled, such as the thread of a motor. Check that it is ${thread}: that part is not changed.`] : [],
    ...studied.length || sized.length || files.length ? [`Out of date after this, until done again: ${[
      ...studied.length ? [`the study of ${listed([...new Set(studied.map(study => subjectOf(assembly, study.instanceId)!.name))])}, to solve again`] : [],
      ...sized.length ? [`the screw loads Size fasteners recorded for ${listed(sized.map(joint => joint.screw.name))}, to size again`] : [],
      ...files.length ? [`downloaded files: ${listed(files)}, to download again`] : [],
    ].join('; ')}.`] : [],
  ];
  const proposal: Proposal<AssemblyChange> = {
    id: `${groupId}:screws`, title: `Change ${pluralOf(count, 'screw')}${fromText} to ${[...new Set(lengths)].join(', ')}, with their holes and drawings`,
    status: 'pending', requires: [], rationale, changes,
    source: { recipeId: SCREW_RECIPE, recipeVersion: 1, groupId, prompt: null, parameters: [] },
  };
  return editDocument(assembly, draft => { draft.proposals = [...draft.proposals, proposal]; }) as T;
}

/** The saved copies of parts that a screw change revised, edited the same way (or, for undo, put back),
 * where the copy still has the shape the assembly pinned. The assembly holds its own pinned versions, so
 * a copy that has moved on since is left alone. */
export function savedPartEdits(proposal: Proposal, copies: CadDocument[], direction: 'apply' | 'revert'): PartDocument[] {
  return (proposal.changes as AssemblyChange[]).flatMap(change => {
    if (change.collection !== 'parts' || !change.before || !change.after || change.after.source.kind !== 'custom') return [];
    const [from, to] = direction === 'apply' ? [change.before, change.after] : [change.after, change.before];
    const copy = copies.find(item => item.kind === 'part' && item.id === from.id);
    if (copy?.kind !== 'part' || canonicalJson(copy.features) !== canonicalJson(from.features)) return [];
    return [{ ...copy, features: structuredClone(to.features) }];
  });
}

/** The changes that move every placed copy of a part, and its place in the part tree, to its new version. */
export const repinned = (assembly: AssemblyDocument, before: PartDocument, after: PartDocument): AssemblyChange[] => [
  ...assembly.instances.filter(item => item.reference.versionId === before.versionId).map((item): AssemblyChange => ({ collection: 'instances', before: item, after: { ...item, reference: referenceTo(after) } })),
  ...assembly.nodes.filter(node => node.part?.versionId === before.versionId).map((node): AssemblyChange => ({ collection: 'nodes', before: node, after: { ...node, part: referenceTo(after) } })),
];

/** The part with its hole made for another screw. */
export function withReference(part: PartDocument, ref: HoleRef, standard: HoleStandard): PartDocument {
  if (ref.kind !== 'hole') return part;
  return { ...part, features: part.features.map(feature => feature.id === ref.featureId && feature.kind === 'hole' ? { ...feature, standard } : feature) };
}

/** The part with the thread features on a hole, and on those resized with it, cut to `designation`, or taken off. */
function withThread(part: PartDocument, ref: HoleRef, designation: string | null): PartDocument {
  const cut = new Set(threadsOn(part, holeGroup(part, ref)).map(item => item.id)), size = designation === null ? undefined : threadSize(designation);
  return { ...part, features: part.features.flatMap(item => item.kind !== 'thread' || !cut.has(item.id) ? [item]
    : size ? [{ ...item, designation: size.designation, diameterMm: size.diameterMm, pitchMm: size.pitchMm }] : []) };
}

const itemOf = (part: PartDocument): string => part.source.kind === 'library' ? part.source.itemId : part.versionId;

function closureNote(chosen: Joint[], joints: Joint[]): string[] {
  const extra = joints.filter(joint => !chosen.some(item => item.id === joint.id));
  return extra.length ? [`${pluralOf(extra.length, 'more screw')} (${listed(extra.map(joint => joint.screw.name))}) share a hole size with these, so they change too.`] : [];
}
