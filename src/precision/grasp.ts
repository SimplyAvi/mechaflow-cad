import { Matrix4, Vector3 } from 'three';
import { editDocument } from './documentFile';
import type { AssemblyDocument, GraspPoint } from './documents';
import { mateTree, poseMatrix } from './mates';
import type { Vec3 } from './model';

/*
 * The gripper of a pick and place arm, read from the mates: one pinion (a revolute mate), and the
 * sliders that ride its racks (`Mate.coupling`). Nothing about the gripper is stored but that and
 * the grasp point, so a gripper is whatever is mated like one.
 */

const tidy = (at: Vector3): Vec3 => [at.x, at.y, at.z].map(value => Math.round(value * 1e6) / 1e6 || 0) as unknown as Vec3;

export interface Gripper {
  /** The component the jaws slide on. */
  bodyId: string;
  /** The components that slide, one per coupled slider. */
  jawIds: string[];
  /** The mate whose turn opens and closes them: the one control. */
  pinionMateId: string;
  /** The coupled sliders, in the order of `jawIds`. */
  jawMateIds: string[];
  /** The pinion radius the sliders were given, when they share one. */
  pinionRadiusMm: number | null;
}

/** The first pinion that carries sliders, or null where nothing is coupled. */
export function gripperOf(assembly: AssemblyDocument): Gripper | null {
  const followers = assembly.mates.filter(mate => mate.coupling);
  const lead = followers[0]?.coupling?.mateId;
  if (!lead) return null;
  const mine = followers.filter(mate => mate.coupling!.mateId === lead);
  const { joints } = mateTree(assembly);
  const placed = mine.map(mate => {
    const joint = joints.find(item => item.mate.id === mate.id);
    return joint ? { mate, parentId: joint.parentId, childId: joint.childId } : { mate, parentId: mate.ends[0].instanceId, childId: mate.ends[1].instanceId };
  });
  const radii = new Set(mine.map(mate => mate.coupling!.pinionRadiusMm));
  return {
    bodyId: placed[0]!.parentId, jawIds: placed.map(item => item.childId), pinionMateId: lead,
    jawMateIds: placed.map(item => item.mate.id), pinionRadiusMm: radii.size === 1 ? [...radii][0]! : null,
  };
}

/** Where the grasp point is in the world, or null if none is set. */
export function graspWorld(assembly: AssemblyDocument): Vec3 | null {
  const point = assembly.graspPoint;
  const holder = point && assembly.instances.find(instance => instance.id === point.instanceId);
  if (!point || !holder) return null;
  const at = new Vector3(...point.atMm).applyMatrix4(poseMatrix(holder));
  return tidy(at);
}

/** The grasp point the middle of `worldPoint` makes on the component that holds it, in that component's own coordinates. */
export function localPoint(assembly: AssemblyDocument, instanceId: string, worldPoint: Vec3): Vec3 {
  const holder = assembly.instances.find(instance => instance.id === instanceId);
  if (!holder) throw Error('Choose a component of this assembly to hold the grasp point.');
  const at = new Vector3(...worldPoint).applyMatrix4(new Matrix4().copy(poseMatrix(holder)).invert());
  return tidy(at);
}

/** The middle of the given points: for two jaws, the place between them. */
export const midpoint = (points: Vec3[]): Vec3 => {
  const sum = points.reduce<Vec3>((total, point) => [total[0] + point[0], total[1] + point[1], total[2] + point[2]], [0, 0, 0]);
  return [sum[0] / points.length, sum[1] / points.length, sum[2] / points.length];
};

export function setGraspPoint(assembly: AssemblyDocument, point: GraspPoint | null): AssemblyDocument {
  return editDocument(assembly, draft => {
    if (!point) { delete draft.graspPoint; return; }
    if (!draft.instances.some(instance => instance.id === point.instanceId)) throw Error('Choose a component of this assembly to hold the grasp point.');
    if (!point.atMm.every(Number.isFinite)) throw Error('The grasp point needs a number for each of X, Y and Z.');
    draft.graspPoint = { instanceId: point.instanceId, atMm: point.atMm, basis: point.basis };
  });
}
