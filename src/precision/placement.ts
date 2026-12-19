import { Box3, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { Vec3 } from './model';
import { fitTargets, placeTarget, type Candidate, type FaceTarget, type LocalTarget, type RoundTarget, type Target } from './snap';

/*
 * Where a part that is carried on the cursor stands: resting on the floor under the pointer, or met
 * against the face or hole under it. Turns are whole quarters about the world's axes, and the part
 * turns about its own middle, so it stays under the pointer. Lengths are millimetres.
 */

/** How the carried part has been turned, as a quaternion x, y, z, w. */
export type Turn = [number, number, number, number];
export const unturned: Turn = [0, 0, 0, 1];
export type Axis = 'x' | 'y' | 'z';

/** Where the part's origin goes, and what it would mate to there. A snap still has to be applied to that position. */
export interface Aim {
  positionMm: Vec3;
  snap: Candidate | null;
  /** The layout joint it would stand on, turned as that joint has it. */
  mount?: { pointId: string; turn: Turn };
}

const tidy = (value: number) => Math.round(value * 1000) / 1000 || 0;
const tidyVec = (value: Vector3): Vec3 => [tidy(value.x), tidy(value.y), tidy(value.z)];
const tidyAngle = (value: number) => Math.round(value * 1e9) / 1e9 || 0;
const v3 = (value: Vec3) => new Vector3(...value);
const rotation = (turn: Turn) => new Matrix4().makeRotationFromQuaternion(new Quaternion(...turn));

/** One more quarter turn about a world axis; `quarters` of -1 goes back. */
export function turned(turn: Turn, axis: Axis, quarters: 1 | -1): Turn {
  const about = new Vector3(axis === 'x' ? 1 : 0, axis === 'y' ? 1 : 0, axis === 'z' ? 1 : 0);
  const next = new Quaternion().setFromAxisAngle(about, quarters * Math.PI / 2).multiply(new Quaternion(...turn)).normalize();
  return [next.x, next.y, next.z, next.w];
}

/** The turn as the XYZ Euler angles an instance records. */
export function turnRotation(turn: Turn): Vec3 {
  const euler = new Euler().setFromQuaternion(new Quaternion(...turn));
  return [tidyAngle(euler.x), tidyAngle(euler.y), tidyAngle(euler.z)];
}

/** The box of the part as turned, about its own origin. */
export const turnedBox = (box: Box3, turn: Turn): Box3 => box.clone().applyMatrix4(rotation(turn));

/** The origin's position that stands the turned part on `point`: centred over it, with its underside at its height. */
export function restAt(box: Box3, turn: Turn, point: Vector3): Vec3 {
  const stood = turnedBox(box, turn), middle = stood.getCenter(new Vector3());
  return tidyVec(new Vector3(point.x - middle.x, point.y - middle.y, point.z - stood.min.z));
}

/** The point a part standing at `positionMm` rests on, the inverse of `restAt`. */
export function footOf(box: Box3, turn: Turn, positionMm: Vec3): Vector3 {
  const stood = turnedBox(box, turn), middle = stood.getCenter(new Vector3());
  return v3(positionMm).add(new Vector3(middle.x, middle.y, stood.min.z));
}

/** How far along its own outward direction a face reaches, so the one that would touch first is chosen. */
const reach = (face: FaceTarget) => v3(face.center).dot(v3(face.normal));

/** The face of the carried part that meets `onto`: the one most nearly opposed to it, and of those the outermost. */
function supportFace(faces: (FaceTarget & Target)[], onto: FaceTarget): (FaceTarget & Target) | null {
  const facing = (face: FaceTarget) => -v3(face.normal).dot(v3(onto.normal));
  return faces.reduce<(FaceTarget & Target) | null>((best, face) => {
    if (!best) return face;
    const gain = facing(face) - facing(best);
    if (gain > 1e-3) return face;
    if (gain < -1e-3) return best;
    return reach(face) - reach(best) > 1e-3 || (Math.abs(reach(face) - reach(best)) <= 1e-3 && face.areaMm2 > best.areaMm2) ? face : best;
  }, null);
}

/** How much larger than a hole a shaft may be drawn and still be meant for it, as a screw is for a tapping hole. */
const SHAFT_ALLOWANCE = 1.25;

/** Whether two round faces go together: at least one is a hole, and a shaft is not too big to enter it. */
function goes(a: RoundTarget, b: RoundTarget): boolean {
  if (a.hole && b.hole) return true;
  const [hole, shaft] = a.hole ? [a, b] : [b, a];
  return hole.hole && shaft.radiusMm <= hole.radiusMm * SHAFT_ALLOWANCE;
}

/** The round face of the carried part that goes with `onto`: a shaft for a hole or a hole for a shaft first, then the nearest size. */
function matingRound(rounds: (RoundTarget & Target)[], onto: RoundTarget): (RoundTarget & Target) | null {
  const rank = (round: RoundTarget) => (round.hole === onto.hole ? 1e6 : 0) + Math.abs(round.radiusMm - onto.radiusMm);
  return rounds.filter(round => goes(round, onto)).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

export interface AimInput {
  instanceId: string;
  /** The carried part's box and faces, in its own coordinates. */
  box: Box3;
  targets: LocalTarget[];
  turn: Turn;
  /** Where the pointer meets the floor. */
  floor: Vector3;
  /** The face or hole under the pointer and the point of it, unless snapping is off. */
  over: { target: Target; at: Vector3 } | null;
  /** The direction from the model toward the viewer, which says which end of a hole is its mouth. */
  toViewer: Vector3;
}

/** Where the carried part goes for a pointer position: met against what is under it, or standing on the floor. */
export function aimAt({ instanceId, box, targets, turn, floor, over, toViewer }: AimInput): Aim {
  const met = over && meet({ instanceId, targets, turn, toViewer }, over);
  if (met) return met;
  // Whole millimetres read well and are fine enough; the exact value can be typed.
  return { positionMm: restAt(box, turn, new Vector3(Math.round(floor.x), Math.round(floor.y), floor.z)), snap: null };
}

function meet({ instanceId, targets, turn, toViewer }: Pick<AimInput, 'instanceId' | 'targets' | 'turn' | 'toViewer'>, { target, at }: NonNullable<AimInput['over']>): Aim | null {
  if (target.kind === 'edge') return null;
  const turnedOnly = rotation(turn);
  const mine = targets.map(item => placeTarget(item, turnedOnly, instanceId));
  let chosen: LocalTarget & Target, move: Vector3;
  if (target.kind === 'face') {
    const face = supportFace(mine.filter((item): item is FaceTarget & Target => item.kind === 'face'), target);
    if (!face) return null;
    chosen = face;
    // Whole millimetres across the face, as on the floor, while staying exactly in its plane.
    const normal = v3(target.normal), spot = at.clone().round();
    spot.addScaledVector(normal, at.clone().sub(spot).dot(normal));
    move = spot.sub(v3(face.center));
  } else {
    const round = matingRound(mine.filter((item): item is RoundTarget & Target => item.kind === 'round'), target);
    if (!round) return null;
    chosen = round;
    const out = v3(target.axis).normalize();
    if (out.dot(toViewer) < 0) out.negate();
    const mouth = v3(target.center).addScaledVector(out, target.lengthMm / 2);
    // A hole laid over a hole sits on the face it opens in; a shaft goes in, and a part with a hole slips over one.
    const along = (target.hole && round.hole ? 1 : -1) * round.lengthMm / 2;
    move = mouth.addScaledVector(out, along).sub(v3(round.center));
  }
  const positionMm = tidyVec(move);
  const moved = placeTarget(chosen, new Matrix4().makeTranslation(...positionMm), instanceId);
  const fit = fitTargets(moved, target);
  return fit && { positionMm, snap: { moving: moved, base: target, fit, cost: 0 } };
}
