import type { AssemblyDocument, Mate } from './documents';
import { driveMates, mateTree, mateValues, movableDofs, setMateLimits, type Dof, type Joint } from './mates';
import type { Vec3 } from './model';

/*
 * A joint's range set by hand: the part is dragged to one end stop and then to the other, and
 * the two places become its limits. Values are millimetres or radians, as a mate stores them, and
 * are kept as the drag accumulated them, so a turn past half a circle stays on the side it went.
 */

/** The one freedom a range can be dragged for, or null: a joint that only turns or only slides. */
export const rangeDof = (mate: Mate): Dof | null =>
  mate.kind === 'revolute' || mate.kind === 'slider' ? movableDofs(mate)[0] ?? null : null;

/** The joint a range can be dragged for, or null: one in the assembly's tree, so not one closing a loop. */
export function rangeJoint(assembly: AssemblyDocument, mateId: string): { joint: Joint; dof: Dof } | null {
  const joint = mateTree(assembly).joints.find(item => item.mate.id === mateId);
  const dof = joint && rangeDof(joint.mate);
  return joint && dof ? { joint, dof } : null;
}

/** Two stops a full turn or more apart, which is no limit at all. */
export const fullTurn = (dof: Dof, a: number, b: number): boolean => dof === 'rz' && Math.abs(a - b) >= Math.PI * 2;

/** The assembly with one joint at a value, whatever its limits say now. A view, never to be saved. */
export function atStop(assembly: AssemblyDocument, mateId: string, value: number): AssemblyDocument {
  const free = { ...assembly, mates: assembly.mates.map(mate => mate.id === mateId ? { ...mate, limits: null } : mate) };
  return driveMates(free, { [mateId]: { [rangeDof(free.mates.find(mate => mate.id === mateId)!)!]: value } });
}

/** The component a joint moves and everything that hangs from it. */
export function movedBy(assembly: AssemblyDocument, mateId: string): Set<string> {
  const moved = new Set<string>();
  for (const joint of mateTree(assembly).joints) {
    if (joint.mate.id === mateId || moved.has(joint.parentId)) moved.add(joint.childId);
  }
  // A slider that follows this joint's turn goes with it.
  for (const joint of mateTree(assembly).joints) {
    if (joint.mate.coupling?.mateId === mateId || moved.has(joint.parentId)) moved.add(joint.childId);
  }
  return moved;
}

export interface GhostPose { id: string; position: Vec3; rotation: Vec3 }

/** Where what a joint moves would be at a value. */
export function ghostsAt(assembly: AssemblyDocument, mateId: string, value: number): GhostPose[] {
  const moved = movedBy(assembly, mateId);
  return atStop(assembly, mateId, value).instances.filter(instance => moved.has(instance.id))
    .map(instance => ({ id: instance.id, position: instance.positionMm, rotation: instance.rotationRad }));
}

/** Limits from two stops, in either order. A full turn or more is no limit at all. */
export function withRange(assembly: AssemblyDocument, mateId: string, [a, b]: [number, number]): AssemblyDocument {
  const dof = rangeDof(assembly.mates.find(mate => mate.id === mateId)!)!;
  const range: [number, number] = [Math.min(a, b), Math.max(a, b)];
  const limits = fullTurn(dof, a, b) ? null
    : dof === 'rz' ? { translationMm: null, rotationRad: range } : { translationMm: range, rotationRad: null };
  return setMateLimits(assembly, mateId, limits);
}

/** Where setting limits moved a joint, read in the new limits' frame as the solver reads it, or null when it stayed put. */
export function nearerStop(before: AssemblyDocument, after: AssemblyDocument, mateId: string): number | null {
  const mate = after.mates.find(item => item.id === mateId)!, dof = rangeDof(mate)!;
  const from = mateValues(before, mate)[dof], to = mateValues(after, mate)[dof];
  return Math.abs(from - to) < 1e-6 ? null : to;
}

/** Two stops too close to be a range: under half a degree or half a millimetre. */
export const sameStop = (dof: Dof, a: number, b: number): boolean => Math.abs(a - b) < (dof === 'rz' ? Math.PI / 360 : 0.5);

