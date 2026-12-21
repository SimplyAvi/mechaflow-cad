/* The elbow-bent pose the lift figure is worked in: the upper arm hanging, the forearm level in front.
 * The arm is drawn however it was drawn. This turns it, about the joints it can turn about, into that one pose.
 * The wearer's segments are then laid back from the hand along those two links, not along a straight line. */
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { PersonArm, SegmentName } from '../library/lifting';
import { matrixPose, poseMatrix } from '../precision/mates';
import type { AssemblyDocument, Layout, LayoutPoint } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import { axisName, beyondOf, elbowOf, layoutOf, pointOf, positionOf } from './geometry';
import { mountOf } from './mounts';
import { fittingAt, wheelSenses } from './cables';

const DOWN = new Vector3(0, 0, -1);

const tidy = (value: number) => Math.round(value * 1e6) / 1e6 || 0;
const tidyAt = (at: Vector3): Vec3 => [tidy(at.x), tidy(at.y), tidy(at.z)];

/** The lifting joint with the most beyond it: the shoulder the elbow hangs from. */
export function shoulderOf(layout: Layout): string | null {
  const elbowId = elbowOf(layout);
  if (!elbowId) return null;
  const joints = layout.points.flatMap(point => {
    const beyond = point.joint?.kind === 'turns' && axisName(point.joint.axis) !== 'Z' ? beyondOf(layout, point.id) : null;
    return beyond?.ok && beyond.points.has(elbowId) && point.id !== elbowId ? [{ id: point.id, n: beyond.points.size }] : [];
  }).sort((a, b) => b.n - a.n);
  return joints[0]?.id ?? null;
}

const flat = (vector: Vector3, axis: Vector3) => vector.clone().addScaledVector(axis, -vector.dot(axis));

const signedAngle = (from: Vector3, to: Vector3, axis: Vector3) =>
  Math.atan2(axis.dot(new Vector3().crossVectors(from, to)), from.dot(to));

/** The point beyond the elbow farthest from it: where the hand, and the load, are taken to be. */
function handAt(layout: Layout, elbowId: string): Vector3 {
  const past = beyondOf(layout, elbowId), elbow = positionOf(layout, elbowId);
  if (!past.ok) return elbow;
  return [...past.points].reduce((far, id) => {
    const at = positionOf(layout, id);
    return at.distanceToSquared(elbow) > far.distanceToSquared(elbow) ? at : far;
  }, elbow);
}

function turn(vector: Vector3, axis: Vector3, angle: number): Vector3 {
  return vector.clone().applyQuaternion(new Quaternion().setFromAxisAngle(axis, angle));
}

/** The turn about `axis` that makes `vector` level, pointing the way `forward` does. Null where the joint cannot. */
function levelAngle(vector: Vector3, axis: Vector3, forward: Vector3): number | null {
  const parallel = axis.clone().multiplyScalar(axis.dot(vector));
  const around = vector.clone().sub(parallel);
  const swing = new Vector3().crossVectors(axis, vector);
  const scale = Math.hypot(around.z, swing.z);
  if (scale < 1e-9) return Math.abs(vector.z) < 1e-6 ? 0 : null;
  const phi = Math.atan2(swing.z, around.z);
  const open = Math.acos(Math.max(-1, Math.min(1, -parallel.z / scale)));
  const candidates = [phi + open, phi - open];
  const aimed = (angle: number) => {
    const laid = turn(vector, axis, angle);
    laid.z = 0;
    return laid.dot(forward);
  };
  return candidates.reduce((best, angle) => aimed(angle) > aimed(best) ? angle : best);
}

interface Turn { origin: Vector3; axis: Vector3; angle: number; ids: ReadonlySet<string> }

function applyTurns(layout: Layout, turns: readonly Turn[]): Layout {
  return {
    ...layout,
    points: layout.points.map(point => {
      let at = new Vector3(...point.atMm);
      let axis = point.joint?.kind === 'turns' ? new Vector3(...point.joint.axis) : null;
      for (const turn of turns) {
        if (!turn.ids.has(point.id)) continue;
        const q = new Quaternion().setFromAxisAngle(turn.axis, turn.angle);
        at.sub(turn.origin).applyQuaternion(q).add(turn.origin);
        axis?.applyQuaternion(q);
      }
      const joint = point.joint && axis ? { ...point.joint, axis: tidyAt(axis) } : point.joint;
      return { ...point, atMm: tidyAt(at), joint } as LayoutPoint;
    }),
  };
}

/** Where a mounted part goes when its point is turned with the arm. */
function turnedPose(positionMm: Vec3, rotationRad: Vec3, turns: readonly Turn[], pointId: string) {
  let matrix = poseMatrix({ positionMm, rotationRad });
  for (const turn of turns) {
    if (!turn.ids.has(pointId)) continue;
    const about = new Matrix4().makeTranslation(turn.origin.x, turn.origin.y, turn.origin.z)
      .multiply(new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromAxisAngle(turn.axis, turn.angle)))
      .multiply(new Matrix4().makeTranslation(-turn.origin.x, -turn.origin.y, -turn.origin.z));
    matrix = about.multiply(matrix);
  }
  return matrixPose(matrix);
}

/** A cable stays on the same face of each pulley that moves with the arm. Which side of a pulley a cable takes is read from the bend it
 * makes, and turning the arm can reverse that bend, which would put the cable on the face that pushes the elbow the wrong way. */
function keepSides(drawn: Layout, posed: Layout, turns: readonly Turn[]): Layout {
  return {
    ...posed,
    cables: posed.cables.map((cable, index) => {
      const before = wheelSenses(drawn, drawn.cables[index]!), after = wheelSenses(posed, cable);
      let fittings = cable.fittings;
      for (const [pointId, sense] of before) {
        const now = after.get(pointId);
        if (!now) continue;
        const moved = sense.clone();
        for (const turn of turns) if (turn.ids.has(pointId)) moved.applyQuaternion(new Quaternion().setFromAxisAngle(turn.axis, turn.angle));
        if (moved.dot(now) >= 0) continue;
        const fitting = fittingAt(cable, pointId) ?? { pointId };
        fittings = [...(fittings ?? []).filter(item => item.pointId !== pointId), { ...fitting, otherSide: !fitting.otherSide }];
      }
      return fittings === cable.fittings ? cable : { ...cable, fittings };
    }),
  };
}

export interface HungPose {
  assembly: AssemblyDocument;
  shoulderId: string;
  elbowId: string;
  shoulderAt: Vector3;
  elbowAt: Vector3;
  handAt: Vector3;
}

/** The assembly turned to the bent pose, or null where it has no elbow that can hang. */
export function poseHung(assembly: AssemblyDocument): HungPose | null {
  const layout = layoutOf(assembly), elbowId = elbowOf(layout), shoulderId = shoulderOf(layout);
  if (!elbowId || !shoulderId) return null;
  const shoulder = pointOf(layout, shoulderId), elbow = pointOf(layout, elbowId);
  if (!shoulder?.joint || !elbow?.joint) return null;
  const shoulderAxis = new Vector3(...shoulder.joint.axis).normalize();
  const shoulderAt = new Vector3(...shoulder.atMm);
  const dropped = flat(positionOf(layout, elbowId).sub(shoulderAt), shoulderAxis);
  const down = flat(DOWN, shoulderAxis);
  if (dropped.lengthSq() < 1 || down.lengthSq() < 1e-8) return null;
  const pastShoulder = beyondOf(layout, shoulderId);
  if (!pastShoulder.ok) return null;
  const hang: Turn = { origin: shoulderAt, axis: shoulderAxis, angle: signedAngle(dropped, down, shoulderAxis), ids: pastShoulder.points };
  const hung = applyTurns(layout, [hang]);
  const elbowAt = positionOf(hung, elbowId);
  const elbowAxis = new Vector3(...pointOf(hung, elbowId)!.joint!.axis).normalize();
  const pastElbow = beyondOf(layout, elbowId);
  if (!pastElbow.ok) return null;
  const forearm = handAt(hung, elbowId).sub(elbowAt);
  const reached = handAt(layout, elbowId).sub(positionOf(layout, elbowId));
  reached.z = 0;
  if (reached.lengthSq() < 1) reached.copy(flat(positionOf(layout, elbowId).sub(shoulderAt), new Vector3(0, 0, 1)));
  const level = levelAngle(forearm, elbowAxis, reached);
  if (level === null) return null;
  const fold: Turn = { origin: elbowAt, axis: elbowAxis, angle: level, ids: pastElbow.points };
  const posed = applyTurns(hung, [fold]);
  const turns = [hang, fold];
  const kept = keepSides(layout, posed, turns);
  const instances = assembly.instances.map(instance => {
    const mount = mountOf(instance);
    if (!mount?.pointId || !turns.some(turn => turn.ids.has(mount.pointId!))) return instance;
    const pose = turnedPose(instance.positionMm, instance.rotationRad, turns, mount.pointId);
    const drawn = turnedPose(mount.drawn.positionMm, mount.drawn.rotationRad, turns, mount.pointId);
    return { ...instance, ...pose, metadata: { ...instance.metadata, layoutMount: { pointId: mount.pointId, drawn } } };
  });
  return {
    assembly: { ...assembly, layout: kept, instances },
    shoulderId, elbowId, shoulderAt, elbowAt: positionOf(posed, elbowId), handAt: handAt(posed, elbowId),
  };
}

/** The wearer's segments laid along the hanging upper arm and the level forearm, back from the hand. */
export function foldedSegments(arm: PersonArm, hand: Vector3, elbow: Vector3, shoulder: Vector3): { name: SegmentName; kg: number; at: Vector3 }[] {
  const legs = [{ to: elbow.clone().sub(hand), length: elbow.distanceTo(hand) }, { to: shoulder.clone().sub(elbow), length: shoulder.distanceTo(elbow) }];
  const at = (behindMm: number) => {
    let left = behindMm, place = hand.clone();
    for (const leg of legs) {
      if (left <= 0 || leg.length < 1e-6) break;
      const step = Math.min(left, leg.length);
      place.addScaledVector(leg.to, step / leg.length);
      left -= step;
    }
    return place;
  };
  return arm.segments.map(segment => ({ name: segment.name, kg: segment.kg, at: at(segment.behindLoadM * 1000) }));
}
