import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { settleLayout } from '../layout/mounts';
import { nodeInstanceId } from '../library/breakdown';
import { editDocument } from './documentFile';
import { identity, resolvePart, type AssemblyDocument, type AssemblyInstance, type Frame, type Mate, type MateEnd } from './documents';
import type { Vec3 } from './model';
import { solidExtent, solidFeature, type Rebuilt } from './partSolid';
import { portFrame } from './portFrames';
import { pruneWiring } from './wiring';

/*
 * Mates and their motion solve for open chains. A mate is two connector frames, one on
 * each instance. Its degrees of freedom are the motion of the second frame seen from the
 * first: rotation about and translation along Z, or for a planar mate in X and Y. No joint
 * value is stored: instance transforms are the state, and values are read back from them.
 * A static joint is held where it is. Lengths are millimetres and angles radians. Closed
 * loops are reported, not solved.
 */

export type Dof = 'tx' | 'ty' | 'tz' | 'rz';
export type JointValues = Record<Dof, number>;
export type MateKind = Mate['kind'];
export interface Pose { positionMm: Vec3; rotationRad: Vec3 }
export type Axis = 'X' | 'Y' | 'Z';

export const mateKinds: { kind: Exclude<MateKind, 'unspecified'>; label: string; dofs: Dof[]; hint: string }[] = [
  { kind: 'fastened', label: 'Fastened', dofs: [], hint: 'Rigidly joined. No motion.' },
  { kind: 'revolute', label: 'Revolute', dofs: ['rz'], hint: 'Turns about the axis.' },
  { kind: 'slider', label: 'Slider', dofs: ['tz'], hint: 'Slides along the axis.' },
  { kind: 'cylindrical', label: 'Cylindrical', dofs: ['tz', 'rz'], hint: 'Slides along and turns about the axis.' },
  { kind: 'planar', label: 'Planar', dofs: ['tx', 'ty', 'rz'], hint: 'Slides on the plane and turns about its normal (the axis).' },
];
/** An unspecified mate records a connection but constrains nothing. */
export const mateDofs = (kind: MateKind): Dof[] => mateKinds.find(item => item.kind === kind)?.dofs ?? [];
const solves = (mate: Mate) => mate.kind !== 'unspecified';
/** The freedom that can actually move: none while the joint is held static, and none for a slider that
 * follows a pinion, which goes where the pinion's turn takes it. */
export const movableDofs = (mate: Mate): Dof[] => mate.motion === 'static' || mate.coupling ? [] : mateDofs(mate.kind);

/** How far a slider is carried by a pinion that has turned `turnRad`, in millimetres: the arc the
 * pinion's pitch circle rolls. A slider mated the other way round carries the opposite sign. */
export const coupledTravelMm = (coupling: NonNullable<Mate['coupling']>, turnRad: number): number =>
  (coupling.opposite ? -1 : 1) * coupling.pinionRadiusMm * turnRad;

export const isRotation = (dof: Dof): boolean => dof === 'rz';
export const limitsOf = (mate: Mate, dof: Dof): [number, number] | null =>
  (isRotation(dof) ? mate.limits?.rotationRad : mate.limits?.translationMm) ?? null;

const axisVectors: Record<Axis, Vec3> = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
const zero = (): JointValues => ({ tx: 0, ty: 0, tz: 0, rz: 0 });
/** Drop floating-point dust so saved transforms stay readable. */
const tidy = (value: number) => Math.round(value * 1e9) / 1e9 || 0;
const tidyVec = (value: Vector3 | number[]): Vec3 => (Array.isArray(value) ? value : value.toArray()).map(tidy) as unknown as Vec3;

export function poseMatrix(pose: Pose): Matrix4 {
  const rotation = new Quaternion().setFromEuler(new Euler(...pose.rotationRad));
  return new Matrix4().compose(new Vector3(...pose.positionMm), rotation, new Vector3(1, 1, 1));
}
/** A transform as a component records it: a position and XYZ Euler angles. */
export function matrixPose(matrix: Matrix4): Pose {
  const euler = new Euler().setFromRotationMatrix(matrix);
  return { positionMm: tidyVec(new Vector3().setFromMatrixPosition(matrix)), rotationRad: tidyVec([euler.x, euler.y, euler.z]) };
}
export function frameMatrix(frame: Frame): Matrix4 {
  const z = new Vector3(...frame.zAxis).normalize(), x = new Vector3(...frame.xAxis);
  x.addScaledVector(z, -x.dot(z)).normalize();
  return new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z).setPosition(new Vector3(...frame.originMm));
}
/** A frame at a world point with a world axis, written in one instance's coordinates. */
function localFrame(pose: Pose, origin: Vector3, axis: Axis): Frame {
  const toLocal = poseMatrix(pose).invert();
  // Right-handed X for each axis, so a planar mate's in-plane directions are predictable.
  const x = axis === 'X' ? axisVectors.Y : axis === 'Y' ? axisVectors.Z : axisVectors.X;
  const direction = (value: Vec3) => tidyVec(new Vector3(...value).transformDirection(toLocal));
  return { originMm: tidyVec(origin.clone().applyMatrix4(toLocal)), zAxis: direction(axisVectors[axis]), xAxis: direction(x) };
}

const instanceOf = (assembly: AssemblyDocument, id: string): AssemblyInstance => {
  const found = assembly.instances.find(instance => instance.id === id);
  if (!found) throw Error('That component is no longer in the assembly.');
  return found;
};
export const partOf = (assembly: AssemblyDocument, instanceId: string) => resolvePart(assembly, instanceOf(assembly, instanceId).reference);

/** Where a mate can attach to a component: its solid's middle and face centers, and any placed ports. */
export interface Anchor { id: string; label: string; originMm: Vec3; portId: string | null }
export function anchorsOf(assembly: AssemblyDocument, instanceId: string, rebuilt?: Rebuilt): Anchor[] {
  const part = partOf(assembly, instanceId), feature = solidFeature(part, rebuilt);
  if (!feature) return [];
  const { min, max } = solidExtent(feature);
  const middle = min.map((value, i) => (value + max[i]) / 2);
  const face = (axis: number, value: number) => tidyVec(middle.map((other, i) => i === axis ? value : other));
  return [
    { id: 'center', label: 'Center', originMm: tidyVec(middle), portId: null },
    ...(['X', 'Y', 'Z'] as const).flatMap((name, i) => [
      { id: `-${name}`, label: `−${name} face`, originMm: face(i, min[i]), portId: null },
      { id: `+${name}`, label: `+${name} face`, originMm: face(i, max[i]), portId: null },
    ]),
    ...part.ports.flatMap(port => {
      const frame = portFrame(part, port);
      return frame ? [{ id: `port:${port.id}`, label: port.name, originMm: frame.originMm, portId: port.id }] : [];
    }),
  ];
}

/** A world placement written as a connector frame in one instance's coordinates. */
export function frameIn(pose: Pose, world: Matrix4): Frame {
  const local = poseMatrix(pose).invert().multiply(world);
  const column = (index: number) => tidyVec(new Vector3().setFromMatrixColumn(local, index));
  return { originMm: column(3), zAxis: column(2), xAxis: column(0) };
}

/** The connector frames of a mate. An end that records none shares the other's, or a named
 * port's, or else sits at the second component's origin about Z, so the mate reads zero
 * where the components are and keeps the placement it was saved with. */
export function mateFrames(assembly: AssemblyDocument, mate: Mate): [Frame, Frame] {
  const [a, b] = mate.ends;
  if (a.frame && b.frame) return [a.frame, b.frame];
  const port = (end: MateEnd) => {
    if (end.portId === null) return null;
    const part = partOf(assembly, end.instanceId), found = part.ports.find(item => item.id === end.portId);
    return found ? portFrame(part, found) : null;
  };
  const [end, frame] = [[a, a.frame], [b, b.frame], [a, port(a)], [b, port(b)]].find(([, found]) => found) as [MateEnd, Frame] | undefined ?? [];
  const world = end ? worldFrame(assembly, end, frame!)
    : new Matrix4().setPosition(new Vector3(...instanceOf(assembly, b.instanceId).positionMm));
  return mate.ends.map(item => item.frame ?? frameIn(instanceOf(assembly, item.instanceId), world)) as [Frame, Frame];
}

const worldFrame = (assembly: AssemblyDocument, end: MateEnd, frame: Frame) =>
  poseMatrix(instanceOf(assembly, end.instanceId)).multiply(frameMatrix(frame));

/** A rotation inside (center - 180°, center + 180°], so limits on either side of ±180° read right. */
function wrap(angle: number, center: number): number {
  const turn = Math.PI * 2;
  return angle - turn * Math.ceil((angle - center - Math.PI) / turn - 1e-9);
}
/** Keep free values inside their limits and zero everything the mate does not allow. */
export function clampValues(mate: Mate, values: JointValues): JointValues {
  const result = zero();
  for (const dof of mateDofs(mate.kind)) {
    const range = limitsOf(mate, dof);
    result[dof] = range ? Math.min(range[1], Math.max(range[0], values[dof])) : values[dof];
  }
  return result;
}
/** The joint's current motion, read from where the two instances are. */
export function mateValues(assembly: AssemblyDocument, mate: Mate): JointValues {
  const [first, second] = mateFrames(assembly, mate);
  const relative = worldFrame(assembly, mate.ends[0], first).invert().multiply(worldFrame(assembly, mate.ends[1], second));
  const e = relative.elements, range = limitsOf(mate, 'rz');
  return {
    tx: tidy(e[12]), ty: tidy(e[13]), tz: tidy(e[14]),
    rz: tidy(wrap(Math.atan2(e[1], e[0]), range ? (range[0] + range[1]) / 2 : 0)),
  };
}

export interface Joint { mate: Mate; parentId: string; childId: string; reversed: boolean }
export interface MateTree {
  /** Each solved component's joints, parents before children. */
  joints: Joint[];
  /** Components with a closed loop, which keep their saved placement. */
  loops: string[][];
  /** The connected component of every instance. */
  groups: Map<string, string[]>;
}

/** Orient the mate graph away from ground or, floating, from `hold` or a component no mate hangs. */
export function mateTree(assembly: AssemblyDocument, hold?: string): MateTree {
  const mates = assembly.mates.filter(solves);
  const touching = new Map<string, Mate[]>(assembly.instances.map(instance => [instance.id, []]));
  for (const mate of mates) for (const end of mate.ends) touching.get(end.instanceId)!.push(mate);
  const hung = new Set(mates.map(mate => mate.ends[1].instanceId));
  const tree: MateTree = { joints: [], loops: [], groups: new Map() };
  for (const start of assembly.instances) {
    if (tree.groups.has(start.id)) continue;
    const members = [start.id], seen = new Set(members), used = new Set<Mate>();
    for (let i = 0; i < members.length; i++) {
      for (const mate of touching.get(members[i])!) {
        used.add(mate);
        for (const end of mate.ends) if (!seen.has(end.instanceId)) { seen.add(end.instanceId); members.push(end.instanceId); }
      }
    }
    members.forEach(id => tree.groups.set(id, members));
    const inOrder = assembly.instances.filter(instance => seen.has(instance.id));
    const grounded = inOrder.filter(instance => instance.grounded);
    // Two grounded members close a loop through the world, like any other loop.
    if (used.size >= members.length || grounded.length > 1) { tree.loops.push(members); continue; }
    const root = grounded[0] ?? inOrder.find(instance => instance.id === hold) ?? inOrder.find(instance => !hung.has(instance.id)) ?? inOrder[0];
    const queue = [root.id], placed = new Set(queue);
    for (let i = 0; i < queue.length; i++) {
      for (const mate of touching.get(queue[i])!) {
        const reversed = mate.ends[1].instanceId === queue[i];
        const childId = mate.ends[reversed ? 0 : 1].instanceId;
        if (placed.has(childId)) continue;
        placed.add(childId);
        queue.push(childId);
        tree.joints.push({ mate, parentId: queue[i], childId, reversed });
      }
    }
  }
  return tree;
}

/** What a joint moves: the component it holds and everything that hangs from that one through mates. */
export function movedBy(tree: MateTree, joint: Joint): string[] {
  const moved = [joint.childId];
  for (const id of moved) moved.push(...tree.joints.filter(item => item.parentId === id).map(item => item.childId));
  return moved;
}

/** A slider that follows a pinion, with its travel taken from the turn of the revolute mate it names:
 * that mate's value in `turns` if it is being solved, else where it stands now. */
function followedValues(assembly: AssemblyDocument, mate: Mate, values: JointValues, turns: ReadonlyMap<string, number>): JointValues {
  const { coupling } = mate;
  if (!coupling) return values;
  const leader = assembly.mates.find(item => item.id === coupling.mateId);
  const turn = turns.get(coupling.mateId) ?? (leader ? clampValues(leader, mateValues(assembly, leader)).rz : 0);
  return clampValues(mate, { ...values, tz: coupledTravelMm(coupling, turn) });
}

/** Place every mated component from the current joint values, or the given ones. */
export function solvePoses(assembly: AssemblyDocument, drive: Record<string, Partial<JointValues>> = {}, hold?: string): Map<string, Pose> {
  const poses = new Map<string, Pose>(assembly.instances.map(instance => [instance.id, instance]));
  // Values and frames come from where things are now; only then does anything move.
  const moves = mateTree(assembly, hold).joints.map(joint => ({
    ...joint,
    frames: mateFrames(assembly, joint.mate),
    // A held joint ignores what it is asked to do.
    values: clampValues(joint.mate, { ...mateValues(assembly, joint.mate), ...(movableDofs(joint.mate).length ? drive[joint.mate.id] : {}) }),
  }));
  const turns = new Map(moves.map(move => [move.mate.id, move.values.rz]));
  for (const move of moves) if (move.mate.coupling) move.values = followedValues(assembly, move.mate, move.values, turns);
  for (const { parentId, childId, reversed, frames, values } of moves) {
    const motion = new Matrix4().makeRotationZ(values.rz).setPosition(values.tx, values.ty, values.tz);
    const [first, second] = frames.map(frameMatrix);
    const [near, far] = reversed ? [second, first] : [first, second];
    const child = poseMatrix(poses.get(parentId)!).multiply(near).multiply(reversed ? motion.invert() : motion).multiply(far.clone().invert());
    poses.set(childId, matrixPose(child));
  }
  return poses;
}

/** World matrices of every component with joints set to other values, without editing the
 * assembly: for sweeping their travel. A joint left out keeps its current value. */
export function jointSweep(assembly: AssemblyDocument) {
  const tree = mateTree(assembly);
  const base = new Map(assembly.instances.map(instance => [instance.id, poseMatrix(instance)]));
  const links = tree.joints.map(joint => {
    const [first, second] = mateFrames(assembly, joint.mate).map(frameMatrix);
    const [near, far] = joint.reversed ? [second, first] : [first, second];
    return { ...joint, near, far: far.clone().invert(), values: clampValues(joint.mate, mateValues(assembly, joint.mate)) };
  });
  return {
    tree,
    /** Each joint's frame on its parent's side, and its current values. */
    links,
    at(values: ReadonlyMap<string, JointValues>): Map<string, Matrix4> {
      const world = new Map(base);
      const turns = new Map(links.map(link => [link.mate.id, (values.get(link.mate.id) ?? link.values).rz]));
      for (const { mate, parentId, childId, reversed, near, far, values: current } of links) {
        const { rz, tx, ty, tz } = mate.coupling ? followedValues(assembly, mate, values.get(mate.id) ?? current, turns) : values.get(mate.id) ?? current;
        const motion = new Matrix4().makeRotationZ(rz).setPosition(tx, ty, tz);
        if (reversed) motion.invert();
        world.set(childId, world.get(parentId)!.clone().multiply(near).multiply(motion).multiply(far));
      }
      return world;
    },
  };
}

function placed(assembly: AssemblyDocument, poses: Map<string, Pose>): AssemblyDocument['instances'] {
  return assembly.instances.map(instance => {
    const pose = poses.get(instance.id)!;
    return { ...instance, positionMm: pose.positionMm, rotationRad: pose.rotationRad };
  });
}
/** Move the given joints and everything that hangs from them. Returns an unvalidated copy. */
export function driveMates(assembly: AssemblyDocument, drive: Record<string, Partial<JointValues>> = {}, hold?: string): AssemblyDocument {
  const unframed = (mate: Mate) => solves(mate) && !(mate.ends[0].frame && mate.ends[1].frame);
  const before = assembly.mates.map(mate => unframed(mate) ? mateFrames(assembly, mate) : null);
  const withFrames = (mate: Mate, frames: [Frame, Frame]): Mate =>
    ({ ...mate, ends: mate.ends.map((end, i) => ({ ...end, frame: frames[i] })) as Mate['ends'] });
  const framed = { ...assembly, mates: assembly.mates.map((mate, i) => before[i] ? withFrames(mate, before[i]) : mate) };
  const instances = placed(framed, solvePoses(framed, drive, hold));
  // Frames are recorded only where leaving them out would now put the joint's zero somewhere else.
  const moved = { ...assembly, instances };
  const mates = assembly.mates.map((mate, i) => before[i] && JSON.stringify(mateFrames(moved, mate)) !== JSON.stringify(before[i])
    ? framed.mates[i] : mate);
  return { ...moved, mates };
}

export interface MateInput {
  kind: Exclude<MateKind, 'unspecified'>;
  /** The side that stays, unless it is the other side that reaches ground. */
  base: { instanceId: string; anchorId: string };
  moving: { instanceId: string; anchorId: string };
  axis: Axis;
  limits: Mate['limits'];
  /** Left out, the joint's motion is not declared. */
  motion?: Mate['motion'];
  /** Where the moving point lands, as a distance from the base point along the world axes. Left out, they meet. */
  offsetMm?: Vec3;
}

/** Why two components cannot be mated, or null when they can. */
export function mateRefusal(assembly: AssemblyDocument, baseId: string, movingId: string): string | null {
  if (baseId === movingId) return 'A mate joins two different components.';
  const { groups } = mateTree(assembly);
  const base = groups.get(baseId), moving = groups.get(movingId);
  if (!base || !moving) return 'Choose two components.';
  if (base === moving) return 'These components are already connected by mates. Closed loops are not solved yet.';
  const grounded = (group: string[]) => group.map(id => instanceOf(assembly, id)).find(instance => instance.grounded);
  const a = grounded(base), b = grounded(moving);
  if (a && b) return `Both sides are anchored (${a.name} and ${b.name}). Unanchor one of them first.`;
  return null;
}

/** Add a mate and bring the two anchor points together without turning either component. */
export function addMate(assembly: AssemblyDocument, input: MateInput, rebuilt?: Rebuilt): { assembly: AssemblyDocument; mateId: string } {
  const refused = mateRefusal(assembly, input.base.instanceId, input.moving.instanceId);
  if (refused) throw Error(refused);
  const pick = (side: MateInput['base']) => {
    const points = anchorsOf(assembly, side.instanceId, rebuilt);
    if (!points.length) throw Error(`${instanceOf(assembly, side.instanceId).name} is still being built.`);
    const anchor = points.find(item => item.id === side.anchorId);
    if (!anchor) throw Error('Choose where the mate attaches.');
    return { anchor, instance: instanceOf(assembly, side.instanceId) };
  };
  const base = pick(input.base), moving = pick(input.moving);
  const world = (side: typeof base) => new Vector3(...side.anchor.originMm).applyMatrix4(poseMatrix(side.instance));
  const offset = new Vector3(...input.offsetMm ?? [0, 0, 0]);
  const label = mateKinds.find(item => item.kind === input.kind)!.label;
  let number = 1;
  while (assembly.mates.some(mate => mate.name === `${label} ${number}`)) number++;
  const mateId = identity();
  const end = (side: typeof base): MateEnd => ({
    instanceId: side.instance.id, portId: side.anchor.portId,
    // Both frames share the world axes, so solving only translates. The base end sits the offset away from its anchor.
    frame: localFrame(side.instance, side === base ? world(side).add(offset) : world(side), input.axis),
  });
  const next = editDocument(assembly, draft => {
    draft.mates.push({ id: mateId, name: `${label} ${number}`, kind: input.kind, ends: [end(base), end(moving)], motion: input.motion ?? null, limits: input.limits, metadata: {} });
  });
  // Zero is where the anchors meet; limits that exclude it then move to the nearest end.
  return { assembly: editDocument(next, draft => { draft.instances = driveMates(draft, { [mateId]: zero() }, base.instance.id).instances; }), mateId };
}

/** The components held together with this one by mates: they move as one when it is carried. */
export function groupOf(assembly: AssemblyDocument, instanceId: string): string[] {
  return mateTree(assembly).groups.get(instanceId) ?? [instanceId];
}

/** Why a component cannot be picked up and carried, or null when it can: nothing in its group is anchored. */
export function carryRefusal(assembly: AssemblyDocument, instanceId: string): string | null {
  const anchored = groupOf(assembly, instanceId).map(id => instanceOf(assembly, id)).find(instance => instance.grounded);
  return anchored ? `${anchored.name} is anchored, so ${anchored.id === instanceId ? 'it' : 'what is mated to it'} stays put. Unanchor it to move it.` : null;
}

/** A world matrix applied to a component and everything mated to it. Returns an unvalidated copy,
 * for showing a drag; the mates keep their place relative to the parts they join. */
export function carryGroup(assembly: AssemblyDocument, instanceId: string, by: Matrix4): AssemblyDocument {
  const group = new Set(groupOf(assembly, instanceId));
  // A mate that records no frame reads one from where its parts are, so the frame is fixed before they move.
  const mates = assembly.mates.map(mate => solves(mate) && !(mate.ends[0].frame && mate.ends[1].frame) && mate.ends.some(end => group.has(end.instanceId))
    ? { ...mate, ends: mateFrames(assembly, mate).map((frame, i) => ({ ...mate.ends[i], frame })) as Mate['ends'] } : mate);
  const instances = assembly.instances.map(instance => {
    if (!group.has(instance.id)) return instance;
    const pose = matrixPose(by.clone().multiply(poseMatrix(instance)));
    return { ...instance, positionMm: pose.positionMm, rotationRad: pose.rotationRad };
  });
  return { ...assembly, instances, mates };
}

export interface SnapMateInput {
  baseId: string;
  movingId: string;
  /** What the joint leaves free: see `pickedJoint.ts` for which the picked geometry offers. */
  kind: Exclude<MateKind, 'unspecified'>;
  /** Left out, a new one. */
  mateId?: string;
  /** The world matrix that brings the moving component to the fit. */
  transform: Matrix4;
  /** Where the two meet in the world after that, with z along the mate's axis. */
  frame: Matrix4;
}

/** Carry a component to its fit and mate it there, in one edit. The joint moves as its kind says:
 * dragging the part shows what it leaves free. */
export function addSnapMate(assembly: AssemblyDocument, input: SnapMateInput): { assembly: AssemblyDocument; mateId: string } {
  const refused = mateRefusal(assembly, input.baseId, input.movingId);
  if (refused) throw Error(refused);
  const carried = carryGroup(assembly, input.movingId, input.transform);
  const label = mateKinds.find(item => item.kind === input.kind)!.label;
  let number = 1;
  while (assembly.mates.some(mate => mate.name === `${label} ${number}`)) number++;
  const mateId = input.mateId ?? identity();
  const end = (instanceId: string): MateEnd => ({ instanceId, portId: null, frame: frameIn(instanceOf(carried, instanceId), input.frame) });
  const next = editDocument(carried, draft => {
    draft.mates.push({ id: mateId, name: `${label} ${number}`, kind: input.kind, ends: [end(input.baseId), end(input.movingId)], motion: null, limits: null, metadata: {} });
  });
  return { assembly: next, mateId };
}

export function setMateLimits(assembly: AssemblyDocument, mateId: string, limits: Mate['limits']): AssemblyDocument {
  return editDocument(assembly, draft => {
    const mate = draft.mates.find(item => item.id === mateId);
    if (!mate) throw Error('That mate is no longer in the assembly.');
    mate.limits = limits;
    const next = driveMates(draft);
    draft.mates = next.mates;
    draft.instances = next.instances;
  });
}

/** A slider whose pinion mate has gone, or no longer turns, moves on its own again. */
export function releaseFollowers(draft: AssemblyDocument): void {
  const ids = new Set(draft.mates.filter(mate => mate.kind === 'revolute').map(mate => mate.id));
  for (const mate of draft.mates) if (mate.coupling && !ids.has(mate.coupling.mateId)) delete mate.coupling;
}

export function removeMate(assembly: AssemblyDocument, mateId: string): AssemblyDocument {
  return editDocument(assembly, draft => {
    draft.mates = draft.mates.filter(mate => mate.id !== mateId);
    releaseFollowers(draft);
    forgetSnapMates(draft, assembly.mates.filter(mate => mate.id === mateId));
  });
}

/** A tree node's proposal owns the mate its part was snapped with; once that mate is gone, so is the record. */
function forgetSnapMates(draft: AssemblyDocument, removed: Mate[]): void {
  for (const mate of removed) {
    const ends = new Set(mate.ends.map(end => end.instanceId));
    draft.proposals = draft.proposals.map(proposal => !proposal.changes.some(change => change.collection === 'nodes' && change.after && ends.has(nodeInstanceId(change.after.id))) ? proposal : {
      ...proposal,
      changes: proposal.changes.filter(change => !(change.collection === 'mates' && !change.before && change.after?.id === mate.id)),
    });
  }
}

/** Drop the part versions that neither a component nor a system tree node refers to. Edits `draft`. */
export function dropUnusedParts(draft: AssemblyDocument): void {
  const used = [...draft.instances.map(instance => instance.reference), ...draft.nodes.flatMap(node => node.part ?? [])];
  draft.parts = draft.parts.filter(part => used.some(reference => reference.documentId === part.id && reference.versionId === part.versionId));
}

/** Take a component out with everything that refers to it. Edits `draft`; a layout it stood on still has to be settled. */
export function dropInstance(draft: AssemblyDocument, instanceId: string): void {
  const removedMates = draft.mates.filter(mate => mate.ends.some(end => end.instanceId === instanceId));
  draft.instances = draft.instances.filter(instance => instance.id !== instanceId);
  draft.mates = draft.mates.filter(mate => !removedMates.includes(mate));
  releaseFollowers(draft);
  forgetSnapMates(draft, removedMates);
  if (draft.graspPoint?.instanceId === instanceId) delete draft.graspPoint;
  // A wrist control reads the angle between its two sensors, so it goes with either one.
  if (draft.wristControl && [draft.wristControl.handSensorId, draft.wristControl.forearmSensorId].includes(instanceId)) delete draft.wristControl;
  pruneWiring(draft);
  draft.relationships = draft.relationships
    .map(item => ({ ...item, instanceIds: item.instanceIds.filter(id => id !== instanceId) }))
    .filter(item => item.instanceIds.length);
  // A study of a component goes with it. Another study bound to a removed mate keeps the
  // binding, and says it broke.
  if (draft.studies) {
    const removed = new Set(draft.studies.filter(study => study.instanceId === instanceId).map(study => study.id));
    draft.studies = draft.studies.filter(study => !removed.has(study.id));
    draft.proposals = draft.proposals.filter(proposal => !proposal.changes.some(change => 'studyId' in change && removed.has(change.studyId)));
  }
  // A system tree node keeps its part, with or without a component.
  dropUnusedParts(draft);
}

export function removeInstance(assembly: AssemblyDocument, instanceId: string): AssemblyDocument {
  return editDocument(assembly, draft => {
    dropInstance(draft, instanceId);
    settleLayout(draft, assembly);
  });
}

/** Why a component cannot be anchored, or null: something mated to it already is. */
export function anchorRefusal(assembly: AssemblyDocument, instanceId: string): string | null {
  const group = mateTree(assembly).groups.get(instanceId) ?? [];
  const other = group.map(id => instanceOf(assembly, id)).find(item => item.grounded && item.id !== instanceId);
  return other ? `This component is already held by anchored ${other.name}. Unanchor that first.` : null;
}

export function setGrounded(assembly: AssemblyDocument, instanceId: string, grounded: boolean): AssemblyDocument {
  const refused = grounded ? anchorRefusal(assembly, instanceId) : null;
  if (refused) throw Error(refused);
  return editDocument(assembly, draft => { instanceOf(draft, instanceId).grounded = grounded; });
}

export interface Mobility {
  /** Degrees of freedom of the whole assembly, or null while a loop is unsolved. */
  dof: number | null;
  grounded: boolean;
  loops: number;
}
/** A floating group has the six of a rigid body, and every mate that can move adds its own. */
export function mobility(assembly: AssemblyDocument): Mobility {
  const { joints, loops, groups } = mateTree(assembly);
  const floating = [...new Set(groups.values())].filter(group => !group.some(id => instanceOf(assembly, id).grounded));
  return {
    dof: loops.length ? null : floating.length * 6 + joints.reduce((sum, joint) => sum + movableDofs(joint.mate).length, 0),
    grounded: assembly.instances.some(instance => instance.grounded),
    loops: loops.length,
  };
}

/** The nearest joint with freedom between a component and its root: what dragging it moves. */
export function drivenJoint(assembly: AssemblyDocument, instanceId: string): Joint | null {
  const { joints } = mateTree(assembly);
  let current = instanceId;
  for (;;) {
    const joint = joints.find(item => item.childId === current);
    if (!joint) return null;
    if (movableDofs(joint.mate).length) return joint;
    current = joint.parentId;
  }
}

/** The world frame a joint moves against: the connector on its parent's side. */
export function jointFrame(assembly: AssemblyDocument, { mate, reversed }: Joint): { origin: Vec3; axis: Vec3; xAxis: Vec3 } {
  const side = reversed ? 1 : 0;
  const matrix = worldFrame(assembly, mate.ends[side], mateFrames(assembly, mate)[side]);
  const column = (index: number) => tidyVec(new Vector3().setFromMatrixColumn(matrix, index));
  return { origin: column(3), axis: column(2), xAxis: column(0) };
}

/** Joint values after the child moves by `moved`, measured in its parent's connector frame.
 * When the child holds the first connector the joint runs backwards. */
export function movedValues(values: JointValues, moved: JointValues, reversed: boolean): JointValues {
  const matrix = (v: JointValues) => new Matrix4().makeRotationZ(v.rz).setPosition(v.tx, v.ty, v.tz);
  const child = matrix(values);
  if (reversed) child.invert();
  const at = new Vector3().setFromMatrixPosition(child);
  const next: JointValues = {
    tx: at.x + moved.tx, ty: at.y + moved.ty, tz: at.z + moved.tz,
    rz: Math.atan2(child.elements[1], child.elements[0]) + moved.rz,
  };
  if (!reversed) return next;
  const back = matrix(next).invert(), position = new Vector3().setFromMatrixPosition(back);
  // Negating keeps the accumulated angle, so a limit is not skipped past by wrapping.
  return { tx: position.x, ty: position.y, tz: position.z, rz: -next.rz };
}

/** Exploded-view displacement: each mated component leaves its joint, carried by its parent. */
export function mateExplosion(assembly: AssemblyDocument, centers: Map<string, Vector3>, gapMm: number): Map<string, Vec3> {
  const offsets = new Map<string, Vector3>();
  for (const { mate, parentId, childId, reversed } of mateTree(assembly).joints) {
    const frame = worldFrame(assembly, mate.ends[reversed ? 0 : 1], mateFrames(assembly, mate)[reversed ? 0 : 1]);
    const direction = centers.get(childId)!.clone().sub(new Vector3().setFromMatrixPosition(frame));
    // A component centered on its joint leaves along the mate axis.
    if (direction.lengthSq() < 1e-6) direction.setFromMatrixColumn(frame, 2);
    offsets.set(childId, direction.normalize().multiplyScalar(gapMm).add(offsets.get(parentId) ?? new Vector3()));
  }
  return new Map([...offsets].map(([id, offset]) => [id, tidyVec(offset)]));
}
