/* The lifelike whole body: the MakeHuman base mesh's skin on its default skeleton, gathered into 32 moving groups (the hips,
 * five pieces of spine, the neck and head, and each side's collarbone, shoulder, upper arm, forearm, hand, thigh, shank and
 * foot), fitted to a person's standing height and arm and posed at the shoulders, elbows, forearms, wrists, hips and knees.
 * It is a simulated person sized from published averages, not anybody's measured body. The assets are built once by
 * scripts/body-assets/build.mjs; docs/lifelike-body.md says how the body is fitted and posed.
 *
 * World frame, millimetres: x forward (the way the person faces), y to the person's left, z up, the floor at z = 0.
 *
 * Each group has a frame at rest (the mesh's own A pose, x along the bone) and one in the zero pose: arms hanging straight
 * down, elbows straight, thumbs forward so the palms face the thighs, wrists straight, legs straight down from the hips, the
 * trunk, head and feet as the mesh stands.
 * A point of the skin is kept in each moving group's rest frame, scaled by the fit; a pose turns each group's zero frame and
 * carries the points with it. A joint is where its group's parent carries the joint's rest place, so the skeleton and the skin
 * scale together. This file is the arithmetic only; bodySkin.ts moves the skin and BodyLayer.ts draws it. */
import manifestJson from './lifelikeBody.json';
import { HEIGHT_OF, LENGTH_OF } from './proportions';

export type Vec = readonly [number, number, number];
/** A turn, as the images of x, y and z. */
export type Turn = readonly [Vec, Vec, Vec];
export type Side = 'left' | 'right';

interface GroupSpec { name: string; parent: number; origin: Vec; lengthMm: number; rest: Turn; zero: Turn }
interface ArmMeasures { upperArmGirthMm: number; forearmGirthMm: number; wristGirthMm: number; handLengthMm: number; handBreadthMm: number }
interface Layout { offset: number; length: number; type: 'Float32Array' | 'Uint16Array' | 'Uint8Array' }
export interface BodyManifest {
  sources: Record<string, { project: string; url: string; commit: string; license: string; files: string }>;
  restHeightMm: number;
  groups: GroupSpec[];
  /** The mesh's own arm, the same on both sides, at the size the source has. */
  measures: Record<'L' | 'R', ArmMeasures>;
  /** The lowest point of each sole, in its foot's rest frame; the top of the head, in the head's. */
  soles: Record<'L' | 'R', Vec>;
  crown: Vec;
  skin: { vertexCount: number; indexCount: number; layout: Record<string, Layout> };
}
export const bodyManifest = manifestJson as unknown as BodyManifest;
const GROUPS = bodyManifest.groups;
const SUFFIX = { left: 'L', right: 'R' } as const;
const indexOf = new Map(GROUPS.map((group, i) => [group.name, i]));
/** The index of a group by its name, such as `lowerarm01.R`. */
export const groupIndex = (name: string): number => {
  const i = indexOf.get(name);
  if (i === undefined) throw new Error(`The body has no group ${name}.`);
  return i;
};
const sideGroup = (part: string, side: Side) => groupIndex(`${part}.${SUFFIX[side]}`);
/** +1 for the left side of the body, which is toward +y, and -1 for the right. */
export const outwardOf = (side: Side): 1 | -1 => (side === 'left' ? 1 : -1);

/** The side of the standing person to look at. */
export type PersonSide = 'front' | 'side' | 'back';
/** Where to look at the person from to see a side of them, as a direction from them to the eye, for a person who
 * wears something on `wornOn`'s arm. Their side is seen square on from that arm's side. Their front is seen from the
 * other arm's side of straight ahead and a little above: from the worn arm's side that arm, held out ahead, would
 * cross the chest. Their back is seen from the worn arm's side of straight behind, where nothing crosses it. */
export function personFrom(wornOn: Side, to: PersonSide): Vec {
  const out = outwardOf(wornOn);
  return to === 'side' ? [0, out, 0] : to === 'front' ? [0.75, -0.6 * out, 0.3] : [-0.75, 0.6 * out, 0.3];
}

/* ---- vectors and turns ---- */
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec, s: number): Vec => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** `turn` applied to the vector `v`. */
export const turnVec = (turn: Turn, v: Vec): Vec => add(add(scale(turn[0], v[0]), scale(turn[1], v[1])), scale(turn[2], v[2]));
/** `a` after `b`: the turn that applies `b` first. */
const compose = (a: Turn, b: Turn): Turn => [turnVec(a, b[0]), turnVec(a, b[1]), turnVec(a, b[2])];
const IDENTITY: Turn = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** The turn by `deg` degrees about the unit `axis`, counter-clockwise looking down the axis. */
function about(axis: Vec, deg: number): Turn {
  const [x, y, z] = axis, r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), t = 1 - c;
  return [
    [t * x * x + c, t * x * y + s * z, t * x * z - s * y],
    [t * x * y - s * z, t * y * y + c, t * y * z + s * x],
    [t * x * z + s * y, t * y * z - s * x, t * z * z + c],
  ];
}
const X: Vec = [1, 0, 0], Y: Vec = [0, 1, 0], Z: Vec = [0, 0, 1];

/* ---- Fit ---- */

/** One arm's sizes: the lengths shoulder joint to elbow, elbow to wrist and wrist crease to the middle fingertip, and how
 * big round the upper arm and forearm are at their thickest and how broad the hand is across the knuckles. A girth or
 * breadth left out keeps the mesh's own, scaled with the height. */
export interface ArmSize {
  upperArmMm: number; forearmMm: number; handMm: number;
  upperArmGirthMm?: number; forearmGirthMm?: number; handBreadthMm?: number;
}
/** A person to fit the body to: their standing height and their arm. Both arms are taken to be the same. */
export interface BodySize { heightMm: number; arm: ArmSize }

/** The arm the standard proportions give a standing height (src/body/proportions.ts). */
export const proportionalArm = (heightMm: number): ArmSize => ({
  upperArmMm: LENGTH_OF.upperArm * heightMm, forearmMm: LENGTH_OF.forearm * heightMm, handMm: LENGTH_OF.hand * heightMm,
});

export interface FittedBody {
  size: BodySize;
  /** For each group, how much a millimetre of the mesh along the bone, and across it, becomes. */
  along: number[]; across: number[];
}

/** An offset from group g's joint, given in the world at rest, in g's own rest frame. */
const localOf = (g: number, offset: Vec): Vec => {
  const rest = GROUPS[g]!.rest;
  return [dot(offset, rest[0]), dot(offset, rest[1]), dot(offset, rest[2])];
};
/** A point in group g's rest frame at the source's size, at the fitted size. */
const scaled = (g: number, local: Vec, along: readonly number[], across: readonly number[]): Vec =>
  [local[0] * along[g]!, local[1] * across[g]!, local[2] * across[g]!];
/** Where each group's joint is at rest, at the given scales: the root at its own rest place and nothing turned. */
function restJoints(along: readonly number[], across: readonly number[]): Vec[] {
  const at: Vec[] = [];
  GROUPS.forEach(group => {
    const p = group.parent;
    at.push(p < 0 ? group.origin : add(at[p]!, turnVec(GROUPS[p]!.rest, scaled(p, localOf(p, sub(group.origin, GROUPS[p]!.origin)), along, across))));
  });
  return at;
}
/** The factor that makes `measure(factor)` equal `target`, for a measure that grows in step with the factor. */
function solveLinear(measure: (factor: number) => number, target: number): number {
  const at0 = measure(0), at1 = measure(1);
  return (target - at0) / (at1 - at0);
}

/**
 * The body fitted to a person. The whole mesh is first scaled to the standing height. Then, so that the body's joints are
 * where the standard proportions put them (src/body/proportions.ts) and the arm layout drawn from those proportions meets
 * them: the thighs and shanks are stretched so the hips and knees are at their heights over the feet; the spine so the
 * shoulder joints are at the shoulder's height; the neck so the top of the head is at the standing height. The head, feet,
 * collarbones and the trunk's breadth keep the mesh's own shape. Each arm's three segments are stretched along to the
 * arm's lengths and across to its girths.
 */
export function fitBody(size: BodySize): FittedBody {
  const { heightMm: H, arm } = size, s = H / bodyManifest.restHeightMm;
  const along = GROUPS.map(() => s), across = GROUPS.map(() => s);
  const length = (index: number) => GROUPS[index]!.lengthMm;
  for (const side of ['left', 'right'] as const) {
    const m = bodyManifest.measures[SUFFIX[side]];
    const parts = [
      [['upperarm01', 'upperarm02'], arm.upperArmMm, arm.upperArmGirthMm === undefined ? s : arm.upperArmGirthMm / m.upperArmGirthMm],
      [['lowerarm01', 'lowerarm02'], arm.forearmMm, arm.forearmGirthMm === undefined ? s : arm.forearmGirthMm / m.forearmGirthMm],
    ] as const;
    for (const [names, lengthMm, girth] of parts) {
      const ids = names.map(name => sideGroup(name, side)), restMm = ids.reduce((sum, id) => sum + length(id), 0);
      for (const id of ids) { along[id] = lengthMm / restMm; across[id] = girth; }
    }
    const hand = sideGroup('hand', side);
    along[hand] = arm.handMm / m.handLengthMm;
    across[hand] = arm.handBreadthMm === undefined ? s : arm.handBreadthMm / m.handBreadthMm;

    // The legs, from the foot up. The foot keeps its shape, so the ankle stands at the foot's own height.
    const [hip, knee, foot] = [sideGroup('upperleg01', side), sideGroup('lowerleg01', side), sideGroup('foot', side)];
    const soleZ = turnVec(GROUPS[foot]!.rest, bodyManifest.soles[SUFFIX[side]])[2] + GROUPS[foot]!.origin[2];
    const ankleAboveSole = s * (GROUPS[foot]!.origin[2] - soleZ);
    const thighIds = [hip, sideGroup('upperleg02', side)], shankIds = [knee, sideGroup('lowerleg02', side)];
    const thigh = (HEIGHT_OF.hip - HEIGHT_OF.knee) * H / thighIds.reduce((sum, id) => sum + length(id), 0);
    const shank = (HEIGHT_OF.knee * H - ankleAboveSole) / shankIds.reduce((sum, id) => sum + length(id), 0);
    for (const id of thighIds) along[id] = thigh;
    for (const id of shankIds) along[id] = shank;
  }
  const spine = ['spine05', 'spine04', 'spine03', 'spine02', 'spine01'].map(groupIndex);
  const [shoulder, hip, neck, head] = [sideGroup('upperarm01', 'left'), sideGroup('upperleg01', 'left'), groupIndex('neck'), groupIndex('head')];
  const withFactor = (ids: number[], factor: number) => { const next = [...along]; for (const id of ids) next[id] = factor; return next; };
  const torso = solveLinear(factor => { const at = restJoints(withFactor(spine, factor), across); return at[shoulder]![2] - at[hip]![2]; }, (HEIGHT_OF.shoulder - HEIGHT_OF.hip) * H);
  for (const id of spine) along[id] = torso;
  along[neck] = solveLinear(factor => {
    const next = withFactor([neck], factor), at = restJoints(next, across);
    return at[head]![2] + turnVec(GROUPS[head]!.rest, scaled(head, bodyManifest.crown, next, across))[2] - at[shoulder]![2];
  }, (1 - HEIGHT_OF.shoulder) * H);
  return { size, along, across };
}

/* ---- Pose ---- */

/**
 * One arm's pose, in degrees, from the zero pose (hanging straight down, elbow straight, thumb forward, wrist straight):
 * - flexion raises the arm forward and abduction out to the side; flexion is applied last, so at 90° of flexion abduction
 *   swings the raised arm out across the horizontal;
 * - rotation turns the upper arm about its own length, inward (the forearm toward the body) for positive;
 * - elbow bends the forearm forward;
 * - forearm turns it about its length: positive is pronation, which turns the palm from facing the thigh to facing back, and
 *   with the arm raised forward, to facing down; negative is supination;
 * - wrist bends the hand toward the palm, and deviation toward the little finger.
 * No angle is limited here: whether a pose is one a person can take is for the checks that use it.
 */
export interface ArmPose {
  flexionDeg: number; abductionDeg: number; rotationDeg: number; elbowDeg: number; forearmDeg: number; wristDeg: number; deviationDeg: number;
}
/** One leg's pose, in degrees: the hip raises the thigh forward, the knee bends the shank back. 90 and 90 is sitting. */
export interface LegPose { hipDeg: number; kneeDeg: number }
export interface BodyPose { arms: Record<Side, ArmPose>; legs: Record<Side, LegPose> }

export const ZERO_ARM: ArmPose = { flexionDeg: 0, abductionDeg: 0, rotationDeg: 0, elbowDeg: 0, forearmDeg: 0, wristDeg: 0, deviationDeg: 0 };
/** An arm at rest by the side: a little out so the hand clears the hip, the elbow a little bent. */
export const RELAXED_ARM: ArmPose = { ...ZERO_ARM, abductionDeg: 6, elbowDeg: 12 };
export const STRAIGHT_LEG: LegPose = { hipDeg: 0, kneeDeg: 0 };
export const STANDING: BodyPose = { arms: { left: RELAXED_ARM, right: RELAXED_ARM }, legs: { left: STRAIGHT_LEG, right: STRAIGHT_LEG } };

/** How much of the forearm's turn each group takes: the radius turns about the ulna, so the skin turns more toward the wrist. */
const FOREARM_SHARE = { lowerarm01: 1 / 3, lowerarm02: 2 / 3, hand: 1 } as const;

/** The upper arm's turn at the shoulder, in the world. */
export function shoulderTurn(pose: ArmPose, side: Side): Turn {
  const out = outwardOf(side);
  return compose(about(scale(Y, -1), pose.flexionDeg), compose(about(scale(X, out), pose.abductionDeg), about(scale(Z, -out), pose.rotationDeg)));
}
/** The forearm's turn in the world, with `share` of its turn about its length. */
export function forearmTurn(pose: ArmPose, side: Side, share: number): Turn {
  return compose(shoulderTurn(pose, side), compose(about(scale(Y, -1), pose.elbowDeg), about(scale(Z, -outwardOf(side)), pose.forearmDeg * share)));
}
function handTurn(pose: ArmPose, side: Side): Turn {
  return compose(forearmTurn(pose, side, 1), compose(about(scale(X, -outwardOf(side)), pose.wristDeg), about(Y, pose.deviationDeg)));
}
const legTurn = (pose: LegPose, knee: boolean): Turn => compose(about(scale(Y, -1), pose.hipDeg), knee ? about(Y, pose.kneeDeg) : IDENTITY);

/** How each group is turned from its zero frame, by the pose. */
function poseTurns(pose: BodyPose): Turn[] {
  return GROUPS.map(group => {
    const [part, suffix] = group.name.split('.') as [string, 'L' | 'R' | undefined];
    if (!suffix) return IDENTITY;
    const side: Side = suffix === 'L' ? 'left' : 'right', arm = pose.arms[side], leg = pose.legs[side];
    switch (part) {
      case 'upperarm01': case 'upperarm02': return shoulderTurn(arm, side);
      case 'lowerarm01': case 'lowerarm02': return forearmTurn(arm, side, FOREARM_SHARE[part]);
      case 'hand': return handTurn(arm, side);
      case 'upperleg01': case 'upperleg02': return legTurn(leg, false);
      case 'lowerleg01': case 'lowerleg02': case 'foot': return legTurn(leg, true);
      default: return IDENTITY;
    }
  });
}

export interface PosedBody {
  fitted: FittedBody;
  pose: BodyPose;
  /** Each group's joint in the world, and its frame: the turn that takes a point in the group's rest frame, at the fitted size, into the world. */
  origins: Vec[];
  frames: Turn[];
}

/** Where the posed body stands: with the given side's shoulder joint over (and at the height of) a point, or with the soles on the floor at y = 0 in the middle. */
export interface BodyPlace { shoulder?: { side: Side; at: Vec } }

/**
 * The body in a pose, its soles on the floor (z = 0). Placed by a shoulder, it is moved across the floor so that shoulder's
 * joint is over the point; standing straight, the joint is then at the point's height too when the point is at the
 * proportions' shoulder height for this standing height.
 */
export function poseBody(fitted: FittedBody, pose: BodyPose = STANDING, place: BodyPlace = {}): PosedBody {
  const turns = poseTurns(pose), frames = GROUPS.map((group, i) => compose(turns[i]!, group.zero));
  const origins: Vec[] = [];
  GROUPS.forEach(group => {
    const p = group.parent;
    origins.push(p < 0 ? [0, 0, 0] : add(origins[p]!, turnVec(frames[p]!, scaled(p, localOf(p, sub(group.origin, GROUPS[p]!.origin)), fitted.along, fitted.across))));
  });
  const lowest = Math.min(...(['left', 'right'] as const).map(side => soleOf({ fitted, pose, origins, frames }, side)[2]));
  const joint = place.shoulder ? origins[sideGroup('upperarm01', place.shoulder.side)]! : null;
  const shift: Vec = place.shoulder && joint ? [place.shoulder.at[0] - joint[0], place.shoulder.at[1] - joint[1], -lowest] : [0, 0, -lowest];
  return { fitted, pose, origins: origins.map(o => add(o, shift)), frames };
}

/** A point given in group g's rest frame, at the size the source has, in the world. */
export function pointOf(posed: PosedBody, g: number, restLocal: Vec): Vec {
  return add(posed.origins[g]!, turnVec(posed.frames[g]!, scaled(g, restLocal, posed.fitted.along, posed.fitted.across)));
}
function soleOf(posed: PosedBody, side: Side): Vec {
  return pointOf(posed, sideGroup('foot', side), bodyManifest.soles[SUFFIX[side]]);
}

export interface ArmJoints { shoulder: Vec; elbow: Vec; wrist: Vec; fingertip: Vec }
/** The joints of one arm in the world: the shoulder joint, the elbow, the wrist and the tip of the middle finger. */
export function armJoints(posed: PosedBody, side: Side): ArmJoints {
  const hand = sideGroup('hand', side);
  return {
    shoulder: posed.origins[sideGroup('upperarm01', side)]!,
    elbow: posed.origins[sideGroup('lowerarm01', side)]!,
    wrist: posed.origins[hand]!,
    fingertip: pointOf(posed, hand, [bodyManifest.measures[SUFFIX[side]].handLengthMm, 0, 0]),
  };
}
export interface LegJoints { hip: Vec; knee: Vec; ankle: Vec; sole: Vec }
export function legJoints(posed: PosedBody, side: Side): LegJoints {
  return {
    hip: posed.origins[sideGroup('upperleg01', side)]!, knee: posed.origins[sideGroup('lowerleg01', side)]!,
    ankle: posed.origins[sideGroup('foot', side)]!, sole: soleOf(posed, side),
  };
}
/** The top of the head. */
export const crownOf = (posed: PosedBody): Vec => pointOf(posed, groupIndex('head'), bodyManifest.crown);

/**
 * The forearm's own frame at the wrist, turned with the forearm (its whole turn) but not with the hand: the wrist joint, and
 * the ways toward the elbow, toward the thumb and toward the back of the hand. Something worn on the forearm and hand, such as
 * a hand drawn in arm coordinates, is placed by it.
 */
export function forearmFrame(posed: PosedBody, side: Side): { origin: Vec; towardElbow: Vec; towardThumb: Vec; backOfHand: Vec } {
  const turn = forearmTurn(posed.pose.arms[side], side, 1);
  return {
    origin: posed.origins[sideGroup('hand', side)]!,
    towardElbow: turnVec(turn, Z), towardThumb: turnVec(turn, X), backOfHand: turnVec(turn, scale(Y, outwardOf(side))),
  };
}

/** The group of a side by its part's name, such as ('lowerarm01', 'right'). */
export const groupOf = sideGroup;
