/* The hand past a measured forearm, sized from two numbers taken with a ruler: its length, from the wrist crease to
 * the tip of the middle finger, and its breadth across the knuckles. Where its joints are, how thick each finger is
 * and how far a stuck hand is closed are assumed from those two, not measured: the shares are below and in
 * docs/hand-assist.md.
 *
 * Arm coordinates as in armShape.ts: x from the wrist crease toward the elbow, so the hand is toward -x; y across the
 * arm, the right hand's thumb toward -y and the left's toward +y; z up from the palm to the back of the hand, palm
 * down. The arm's middle line is AXIS_HEIGHT_MM above the floor. */

import { Matrix4, Vector3 } from 'three';
import type { HandMeasure, MeasuredReference } from '../../precision/documents';
import { AXIS_HEIGHT_MM, armShape, type Oval } from '../armShape';

export type Finger = 'index' | 'middle' | 'ring' | 'little';
export const FINGERS: readonly Finger[] = ['index', 'middle', 'ring', 'little'];
export const fingerNames: Readonly<Record<Finger, string>> = { index: 'Index finger', middle: 'Middle finger', ring: 'Ring finger', little: 'Little finger' };
/** A digit that wears pieces: the four fingers, and the thumb, which is held still. */
export type Digit = Finger | 'thumb';
export const digitNames: Readonly<Record<Digit, string>> = { ...fingerNames, thumb: 'Thumb' };

export interface HandSizes { lengthMm: number; breadthMm: number }
/** What an adult hand can be. ANSUR II's 1st to 99th percentiles are 160 to 218 mm long and 70 to 99 mm broad. */
export const HAND_LIMITS_MM = { length: [120, 260], breadth: [55, 130] } as const;

/** Why the hand cannot be drawn from these numbers, or null when it can. */
export function handProblem(hand: HandMeasure | undefined): string | null {
  if (!hand || hand.lengthMm === null || hand.breadthMm === null) return 'Type the hand’s length and breadth, or take them from a sample arm.';
  const [shortest, longest] = HAND_LIMITS_MM.length, [narrowest, broadest] = HAND_LIMITS_MM.breadth;
  if (hand.lengthMm < shortest || hand.lengthMm > longest) return `A hand is ${shortest} to ${longest} mm long. Check the length.`;
  if (hand.breadthMm < narrowest || hand.breadthMm > broadest) return `A hand is ${narrowest} to ${broadest} mm across the knuckles. Check the breadth.`;
  if (hand.breadthMm > hand.lengthMm * 0.75) return 'A hand is not that broad for its length. Check both numbers.';
  return null;
}
export const handSizesOf = (reference: MeasuredReference | undefined): HandSizes | null =>
  reference && !handProblem(reference.hand) ? { lengthMm: reference.hand!.lengthMm!, breadthMm: reference.hand!.breadthMm! } : null;

/* ---- What is assumed, as shares of the hand's length (L) and breadth (B) ---- */

/** From the wrist crease to the middle finger's knuckle joint. */
const PALM = 0.47;
/** The middle finger's three bones, knuckle to tip, the last with its pad: with the palm they make the hand's length. */
const MIDDLE_SEGMENTS = [0.245, 0.155, 0.13] as const;
interface FingerShares { length: number; setBack: number; across: number; width: number; spreadDeg: number; stagger: number }
/** Each finger against the middle one: its length, how far its knuckle sits back toward the wrist (of L), where it is
 * across the knuckles from the middle of the hand toward the thumb (of B), how wide it is (of B), how far it fans
 * out toward the little finger held straight, and which of two places along the first bone its piece takes. */
const SHARES: Readonly<Record<Finger, FingerShares>> = {
  index: { length: 0.93, setBack: 0.012, across: 0.375, width: 0.225, spreadDeg: -6, stagger: 0 },
  middle: { length: 1, setBack: 0, across: 0.125, width: 0.23, spreadDeg: 0, stagger: 1 },
  ring: { length: 0.96, setBack: 0.018, across: -0.125, width: 0.215, spreadDeg: 5, stagger: 0 },
  little: { length: 0.78, setBack: 0.06, across: -0.375, width: 0.19, spreadDeg: 12, stagger: 1 },
};
/** How deep a finger is for its width, and how much narrower the middle and end bones are than the first. */
const DEPTH_SHARE = 0.85, SEGMENT_WIDTH = [1, 0.9, 0.82] as const;
/** The palm's depth at the knuckles, of B, and how far above its middle the knuckle joints are, of that depth. */
const PALM_DEPTH = 0.32, KNUCKLE_LIFT = 0.12;
/** The wrist bends about an axis this far past the crease toward the fingers, of L, at the arm's middle height. */
const WRIST_AXIS = 0.05;
/** A hand stuck closed: how far each joint is bent, degrees. Closure 1 is this, 0 is straight. Each is within the
 * range MyoHand gives the joint, the middle one's widened to 100° (myoJoints.ts). The bones bend about the hand's y axis,
 * not MyoHand's axes, which tilt up to 28° from it: the cable formulas, the placed parts and their checks are worked out
 * for that bend, and the lifelike skin follows whichever. */
export const CLOSED_DEG = { mcp: 70, pip: 95, dip: 55 } as const;
/** The thumb, held still by its strap: its base (from the crease, of L; toward the thumb, of B; below the middle, of
 * the palm's depth), its three bones (of L), its width (of B) and the way it points. */
const THUMB = { base: [0.1, 0.4, 0.3], segments: [0.22, 0.16, 0.13], width: 0.26, pointing: [-0.3, 0.85, -0.42] } as const;

const DEG = Math.PI / 180;
export const toRadians = (degrees: number) => degrees * DEG;

export interface Segment {
  /** Which bone: 0 the first from the knuckle. */
  index: 0 | 1 | 2;
  lengthMm: number;
  /** Across and from palm to back, at its middle. */
  widthMm: number; depthMm: number;
}
export interface FingerModel {
  finger: Finger;
  /** The knuckle joint, in the hand's coordinates with the wrist straight. */
  knuckle: Vector3;
  /** Toward the little finger, with the finger straight, rad, already turned to the hand's side. */
  spreadRad: number;
  segments: [Segment, Segment, Segment];
  /** Neighbouring fingers alternate, 0 and 1, so pieces side by side on the first bones can be set apart. */
  stagger: 0 | 1;
}
export interface ThumbModel { base: Vector3; direction: Vector3; segments: [Segment, Segment, Segment] }

export interface HandModel {
  sizes: HandSizes;
  /** +1 when the thumb is toward +y (a left hand), -1 for a right hand. */
  toThumb: 1 | -1;
  /** The wrist's bending axis, along y, through this point. */
  wristAxis: Vector3;
  /** The wrist's section where the crease is and the palm's at the knuckles: width and depth, mm. */
  wrist: { widthMm: number; depthMm: number };
  palm: { widthMm: number; depthMm: number; knuckleX: number };
  fingers: Record<Finger, FingerModel>;
  thumb: ThumbModel;
}

/** The wrist's section, from the reading nearest the crease, or from the hand's breadth with none near. */
function wristSection(reference: MeasuredReference | undefined, breadth: number): { widthMm: number; depthMm: number } {
  const shape = reference && armShape(reference.readings);
  const oval: Oval | null = shape && shape.fromMm <= 40 ? shape.sectionAt(shape.fromMm) : null;
  return oval ? { widthMm: 2 * oval.halfWidth, depthMm: 2 * oval.halfDepth } : { widthMm: 0.72 * breadth, depthMm: 0.45 * breadth };
}

export function handModel(sizes: HandSizes, reference?: MeasuredReference): HandModel {
  const { lengthMm: L, breadthMm: B } = sizes;
  const toThumb: 1 | -1 = reference?.arm === 'left' ? 1 : -1;
  const knuckleX = -PALM * L, palmDepth = PALM_DEPTH * B;
  const fingers = Object.fromEntries(FINGERS.map(finger => {
    const share = SHARES[finger], width = share.width * B;
    const segments = MIDDLE_SEGMENTS.map((bone, index) => ({
      index, lengthMm: bone * share.length * L, widthMm: width * SEGMENT_WIDTH[index]!, depthMm: width * SEGMENT_WIDTH[index]! * DEPTH_SHARE,
    })) as FingerModel['segments'];
    return [finger, {
      finger, knuckle: new Vector3(knuckleX + share.setBack * L, toThumb * share.across * B, AXIS_HEIGHT_MM + KNUCKLE_LIFT * palmDepth),
      spreadRad: toThumb * share.spreadDeg * DEG, segments, stagger: share.stagger as 0 | 1,
    } satisfies FingerModel];
  })) as Record<Finger, FingerModel>;
  const thumbWidth = THUMB.width * B;
  return {
    sizes, toThumb,
    wristAxis: new Vector3(-WRIST_AXIS * L, 0, AXIS_HEIGHT_MM),
    wrist: wristSection(reference, B),
    palm: { widthMm: B, depthMm: palmDepth, knuckleX },
    fingers,
    thumb: {
      base: new Vector3(-THUMB.base[0] * L, toThumb * THUMB.base[1] * B, AXIS_HEIGHT_MM - THUMB.base[2] * palmDepth),
      direction: new Vector3(THUMB.pointing[0], toThumb * THUMB.pointing[1], THUMB.pointing[2]).normalize(),
      segments: THUMB.segments.map((bone, index) => ({
        index, lengthMm: bone * L, widthMm: thumbWidth * SEGMENT_WIDTH[index]!, depthMm: thumbWidth * SEGMENT_WIDTH[index]! * DEPTH_SHARE,
      })) as ThumbModel['segments'],
    },
  };
}

/** The measured size the hand's skin is drawn to at a place along it (`xMm` from the wrist crease, negative toward the
 * fingers): half its width and half its depth, from the wrist's section to the palm's at the knuckles. */
export function palmTarget(model: HandModel, xMm: number): { halfWidth: number; halfDepth: number } {
  const { wrist, palm, fingers } = model;
  const share = Math.min(1, Math.max(0, xMm / fingers.middle.knuckle.x));
  return {
    halfWidth: (wrist.widthMm + (palm.widthMm - wrist.widthMm) * Math.min(1, share * 1.6)) / 2,
    halfDepth: (wrist.depthMm + (palm.depthMm - wrist.depthMm) * share) / 2,
  };
}

/* ---- Posing it ---- */

export interface HandPose {
  /** Positive up, toward the back of the hand, rad. */
  wristRad: number;
  /** 0 straight, 1 as closed as a stuck hand, for each finger. */
  closure: Record<Finger, number>;
  /** Where the forearm is: arm coordinates to the world. The identity leaves it where it was measured. */
  arm: Matrix4;
}
export const closedPose = (wristRad = 0, closure = 1): HandPose => ({
  wristRad, arm: new Matrix4(), closure: Object.fromEntries(FINGERS.map(finger => [finger, closure])) as Record<Finger, number>,
});

/** Each bone's frame: its origin at the joint it turns about, the bone along -x, the back of it toward +z. */
export interface PosedHand {
  forearm: Matrix4;
  hand: Matrix4;
  fingers: Record<Finger, [Matrix4, Matrix4, Matrix4]>;
  thumb: [Matrix4, Matrix4, Matrix4];
}

const turnY = (rad: number) => new Matrix4().makeRotationY(rad);
const moveTo = (point: Vector3) => new Matrix4().makeTranslation(point.x, point.y, point.z);
const along = (lengthMm: number) => new Matrix4().makeTranslation(-lengthMm, 0, 0);

/** The thumb's frame: its first bone along the way it points, its back toward the back of the hand. */
function thumbFrame(thumb: ThumbModel): Matrix4 {
  const x = thumb.direction.clone().negate();
  const z = new Vector3(0, 0, 1).addScaledVector(x, -x.z).normalize();
  const y = new Vector3().crossVectors(z, x);
  return new Matrix4().makeBasis(x, y, z).setPosition(thumb.base);
}

export function poseHand(model: HandModel, pose: HandPose): PosedHand {
  const forearm = pose.arm.clone();
  // The wrist turns about its axis: up is toward the back of the hand.
  const hand = forearm.clone().multiply(moveTo(model.wristAxis)).multiply(turnY(pose.wristRad)).multiply(moveTo(model.wristAxis.clone().negate()));
  const fingers = Object.fromEntries(FINGERS.map(finger => {
    const { knuckle, spreadRad, segments } = model.fingers[finger], closure = Math.min(1, Math.max(0, pose.closure[finger]));
    // Bending toward the palm turns each bone down, about y.
    const mcp = hand.clone().multiply(moveTo(knuckle)).multiply(new Matrix4().makeRotationZ(spreadRad)).multiply(turnY(-toRadians(CLOSED_DEG.mcp) * closure));
    const pip = mcp.clone().multiply(along(segments[0].lengthMm)).multiply(turnY(-toRadians(CLOSED_DEG.pip) * closure));
    const dip = pip.clone().multiply(along(segments[1].lengthMm)).multiply(turnY(-toRadians(CLOSED_DEG.dip) * closure));
    return [finger, [mcp, pip, dip]];
  })) as PosedHand['fingers'];
  const t1 = hand.clone().multiply(thumbFrame(model.thumb));
  const t2 = t1.clone().multiply(along(model.thumb.segments[0].lengthMm)).multiply(turnY(-toRadians(15)));
  const t3 = t2.clone().multiply(along(model.thumb.segments[1].lengthMm)).multiply(turnY(-toRadians(20)));
  return { forearm, hand, fingers, thumb: [t1, t2, t3] };
}

/** A point given in a frame, in the world. */
export const at = (frame: Matrix4, x: number, y = 0, z = 0): Vector3 => new Vector3(x, y, z).applyMatrix4(frame);

/** The tip of a finger, in the world. */
export function fingertip(model: HandModel, posed: PosedHand, finger: Finger): Vector3 {
  return at(posed.fingers[finger][2], -model.fingers[finger].segments[2].lengthMm);
}
