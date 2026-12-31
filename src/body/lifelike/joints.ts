/* The lifelike body posed by the angles at its joints: how far each shoulder, elbow, forearm, wrist, hip and knee is turned
 * from a zero pose, which is what an arm's layout and the checks on a worn device speak in. body.ts poses the body by each
 * group's turn from the mesh's own pose, in which the arms are held out and down and the legs a little apart; this works
 * those turns out from the joints' angles, so the body is moved and drawn by body.ts's own frames and skinning.
 *
 * The zero pose: arms hanging straight down, elbows straight, thumbs forward so the palms face the thighs, wrists
 * straight, legs straight down from the hips, the trunk, head and feet as the mesh stands.
 *
 * Frame, millimetres: x forward (the way the person faces), y to the person's left, z up, the floor at z = 0. */
import { Euler, Matrix4, Vector3 } from 'three';
import { BODY, bodyFrames, carried, GROUP_NAMES, jointOf, poseBody, type BodyPose, type BodySkin, type GroupName, type Side, type Twists, type Vec3 } from './body';
import { fitMeasured, type MeasuredSkeleton } from './measured';

export type Vec = readonly [number, number, number];
/** A turn, as the images of x, y and z. */
export type Turn = readonly [Vec, Vec, Vec];
/** A side of the body as a person names it; body.ts's groups end in L and R. */
export type BodySide = 'left' | 'right';
const SUFFIX = { left: 'L', right: 'R' } as const;
const SIDES: readonly BodySide[] = ['left', 'right'];
/** +1 for the left side of the body, which is toward +y, and -1 for the right. */
export const outwardOf = (side: BodySide): 1 | -1 => (side === 'left' ? 1 : -1);

/** The side of the standing person to look at. */
export type PersonSide = 'front' | 'side' | 'back';
/** Where to look at the person from to see a side of them, as a direction from them to the eye, for a person who
 * wears something on `wornOn`'s arm. Their side is seen square on from that arm's side. Their front is seen from the
 * other arm's side of straight ahead and a little above: from the worn arm's side that arm, held out ahead, would
 * cross the chest. Their back is seen from the worn arm's side of straight behind, where nothing crosses it. */
export function personFrom(wornOn: BodySide, to: PersonSide): Vec {
  const out = outwardOf(wornOn);
  return to === 'side' ? [0, out, 0] : to === 'front' ? [0.75, -0.6 * out, 0.3] : [-0.75, 0.6 * out, 0.3];
}

/* ---- vectors and turns ---- */
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec, s: number): Vec => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vec): Vec => scale(a, 1 / Math.hypot(a[0], a[1], a[2]));
/** `turn` applied to the vector `v`. */
export const turnVec = (turn: Turn, v: Vec): Vec => add(add(scale(turn[0], v[0]), scale(turn[1], v[1])), scale(turn[2], v[2]));
/** `a` after `b`: the turn that applies `b` first. */
const compose = (a: Turn, b: Turn): Turn => [turnVec(a, b[0]), turnVec(a, b[1]), turnVec(a, b[2])];
/** The turn that undoes `turn`. */
const undo = (turn: Turn): Turn => [[turn[0][0], turn[1][0], turn[2][0]], [turn[0][1], turn[1][1], turn[2][1]], [turn[0][2], turn[1][2], turn[2][2]]];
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
/** The least turn that takes the unit `from` onto the unit `to`. */
function swing(from: Vec, to: Vec): Turn {
  const axis = cross(from, to), sine = Math.hypot(axis[0], axis[1], axis[2]), cosine = dot(from, to);
  if (sine < 1e-9) return cosine > 0 ? IDENTITY : about(unit(cross(from, Math.abs(from[0]) < 0.9 ? X : Y)), 180);
  return about(scale(axis, 1 / sine), Math.atan2(sine, cosine) * 180 / Math.PI);
}
const X: Vec = [1, 0, 0], Y: Vec = [0, 1, 0], Z: Vec = [0, 0, 1], DOWN: Vec = [0, 0, -1];

/* ---- The zero pose ---- */

/** How one side's limbs are turned, in the world, from the mesh's own pose to the zero pose, and how far the forearm's
 * skin is turned about its length at the wrist to bring the thumb forward, in radians. */
interface ZeroSide { thigh: Turn; shank: Turn; upperarm: Turn; forearm: Turn; hand: Turn; thumbRad: number }

/** Each bone of a limb is swung down from the way the bone above left it, so a joint unbends about its own hinge. The
 * arm is then turned about its length until the elbow's hinge, read from how the mesh's elbow is bent, lies across the
 * body, so that bending the elbow brings the forearm forward; and the hand until its thumb side, read from the knuckles
 * of the little and index fingers, faces forward. The forearm's frame is not turned for the thumb: its skin is, along its
 * length, by `thumbRad` at the wrist. These are the same at every size, as a fit stretches each group along its own line. */
function zeroOf(s: Side): ZeroSide {
  const at = (name: GroupName): Vec => BODY.groups[GROUP_NAMES.indexOf(name)]!.pivot;
  const [hip, knee, ankle] = [at(`thigh.${s}`), at(`shank.${s}`), at(`foot.${s}`)];
  const thigh = swing(unit(sub(knee, hip)), DOWN), shank = compose(swing(turnVec(thigh, unit(sub(ankle, knee))), DOWN), thigh);
  const [shoulder, elbow, wrist] = [at(`upperarm.${s}`), at(`forearm.${s}`), at(`hand.${s}`)], arm = BODY.arms[s];
  const upper = unit(sub(elbow, shoulder)), fore = unit(sub(wrist, elbow));
  const hung = swing(upper, DOWN), straight = compose(swing(turnVec(hung, fore), DOWN), hung);
  const level = compose(swing(turnVec(straight, unit(sub(arm.fingertip, wrist))), DOWN), straight);
  // Bending forward turns the forearm about -y when the arm hangs.
  const hinge = turnVec(hung, unit(cross(upper, fore)));
  const across = about(Z, -(Math.atan2(hinge[1], hinge[0]) - Math.atan2(-1, 0)) * 180 / Math.PI);
  const radial = turnVec(compose(across, level), sub(arm.indexKnuckle, arm.littleKnuckle)), thumbRad = Math.atan2(radial[1], radial[0]);
  return {
    thigh, shank, upperarm: compose(across, hung), forearm: compose(across, straight),
    hand: compose(about(Z, -thumbRad * 180 / Math.PI), compose(across, level)), thumbRad,
  };
}
const ZERO: Record<Side, ZeroSide> = { L: zeroOf('L'), R: zeroOf('R') };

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
export interface JointPose { arms: Record<BodySide, ArmPose>; legs: Record<BodySide, LegPose> }

export const ZERO_ARM: ArmPose = { flexionDeg: 0, abductionDeg: 0, rotationDeg: 0, elbowDeg: 0, forearmDeg: 0, wristDeg: 0, deviationDeg: 0 };
/** An arm at rest by the side: a little out so the hand clears the hip, the elbow a little bent. */
export const RELAXED_ARM: ArmPose = { ...ZERO_ARM, abductionDeg: 6, elbowDeg: 12 };
export const STRAIGHT_LEG: LegPose = { hipDeg: 0, kneeDeg: 0 };
export const STANDING: JointPose = { arms: { left: RELAXED_ARM, right: RELAXED_ARM }, legs: { left: STRAIGHT_LEG, right: STRAIGHT_LEG } };

/** The upper arm's turn at the shoulder, in the world, from the zero pose. */
export function shoulderTurn(pose: ArmPose, side: BodySide): Turn {
  const out = outwardOf(side);
  return compose(about(scale(Y, -1), pose.flexionDeg), compose(about(scale(X, out), pose.abductionDeg), about(scale(Z, -out), pose.rotationDeg)));
}
/** The forearm's turn in the world, from the zero pose, with `share` of its turn about its length. */
export function forearmTurn(pose: ArmPose, side: BodySide, share: number): Turn {
  return compose(shoulderTurn(pose, side), compose(about(scale(Y, -1), pose.elbowDeg), about(scale(Z, -outwardOf(side)), pose.forearmDeg * share)));
}
function handTurn(pose: ArmPose, side: BodySide): Turn {
  return compose(forearmTurn(pose, side, 1), compose(about(scale(X, -outwardOf(side)), pose.wristDeg), about(Y, pose.deviationDeg)));
}
const legTurn = (pose: LegPose, knee: boolean): Turn => compose(about(scale(Y, -1), pose.hipDeg), knee ? about(Y, pose.kneeDeg) : IDENTITY);

/** How each moved group is turned in the world from the mesh's own pose. The forearm's frame bends with the elbow and does
 * not turn about its length; its skin does (forearmTwist), and the hand's frame carries the whole of that turn. */
function worldTurns(pose: JointPose): Partial<Record<GroupName, Turn>> {
  const turns: Partial<Record<GroupName, Turn>> = {};
  for (const side of SIDES) {
    const s = SUFFIX[side], zero = ZERO[s], arm = pose.arms[side], leg = pose.legs[side];
    turns[`upperarm.${s}`] = compose(shoulderTurn(arm, side), zero.upperarm);
    turns[`forearm.${s}`] = compose(forearmTurn(arm, side, 0), zero.forearm);
    turns[`hand.${s}`] = compose(handTurn(arm, side), zero.hand);
    turns[`thigh.${s}`] = compose(legTurn(leg, false), zero.thigh);
    turns[`shank.${s}`] = compose(legTurn(leg, true), zero.shank);
    turns[`foot.${s}`] = legTurn(leg, true);
  }
  return turns;
}
/** How far each forearm's skin is turned about its length at the wrist: the pose's pronation, on top of the turn that brings
 * the thumb forward in the zero pose. Both are turns about the hanging forearm's own line, so they add. */
function forearmTwists(pose: JointPose): Twists {
  const twists: Twists = {};
  for (const side of SIDES) twists[`forearm.${SUFFIX[side]}`] = outwardOf(side) * pose.arms[side].forearmDeg * Math.PI / 180 + ZERO[SUFFIX[side]].thumbRad;
  return twists;
}

/** The joints' angles as body.ts's pose: each moved group's turn on top of its parent's. three reads a turn's three angles
 * back from its matrix exactly, but for a middle angle within 0.03° of a right angle, where it is out by up to 0.0005 rad. */
function turnsOf(pose: JointPose): BodyPose['turns'] {
  const world = worldTurns(pose), turns: BodyPose['turns'] = {};
  const basis = (turn: Turn) => new Matrix4().makeBasis(new Vector3(...turn[0]), new Vector3(...turn[1]), new Vector3(...turn[2]));
  for (const group of BODY.groups) {
    const mine = world[group.name];
    if (!mine) continue;
    const local = compose(undo((group.parent && world[group.parent]) || IDENTITY), mine), angles = new Euler().setFromRotationMatrix(basis(local), 'ZYX');
    turns[group.name] = [angles.x, angles.y, angles.z];
  }
  return turns;
}

/** A fitted body in a pose: its joints' angles, the same pose as body.ts takes it, each group's frame, and how far the
 * forearms' skin is turned along their length. */
export interface PosedBody {
  body: MeasuredSkeleton;
  joints: JointPose;
  pose: BodyPose;
  frames: Matrix4[];
  twists: Twists;
}

/** Where the posed body stands: with the given side's shoulder joint over a point, or where the fit stands it. */
export interface BodyPlace { shoulder?: { side: BodySide; at: Vec } }

/**
 * The body in a pose, its lower sole on the floor (z = 0). Placed by a shoulder, it is moved across the floor so that
 * shoulder's joint is over the point; standing straight, the joint is then at the point's height too when the point is at
 * the proportions' shoulder height for this standing height.
 */
export function poseAtJoints(body: MeasuredSkeleton, joints: JointPose = STANDING, place: BodyPlace = {}): PosedBody {
  const turns = turnsOf(joints), unmoved = bodyFrames(body, { turns });
  const lowest = Math.min(...(['L', 'R'] as const).map(s => carried(unmoved, `foot.${s}`, body.soles[s])[2]));
  const joint = place.shoulder ? jointOf(body, unmoved, `upperarm.${SUFFIX[place.shoulder.side]}`) : null;
  const move: Vec3 = place.shoulder && joint ? [place.shoulder.at[0] - joint[0], place.shoulder.at[1] - joint[1], -lowest] : [0, 0, -lowest];
  const pose: BodyPose = { turns, move };
  return { body, joints, pose, frames: bodyFrames(body, pose), twists: forearmTwists(joints) };
}

/**
 * `posed` with one arm in another pose and the rest as it is, standing where it stood: as poseAtJoints would give it, but
 * only that arm's three frames are worked out again, which trying thousands of poses of one arm needs. An arm moves
 * neither the soles nor a shoulder joint, so the body does not move across the floor.
 */
export function withArmPose(posed: PosedBody, side: BodySide, arm: ArmPose): PosedBody {
  const s = SUFFIX[side], zero = ZERO[s], names = [`upperarm.${s}`, `forearm.${s}`, `hand.${s}`] as const;
  const world = [compose(shoulderTurn(arm, side), zero.upperarm), compose(forearmTurn(arm, side, 0), zero.forearm), compose(handTurn(arm, side), zero.hand)];
  const frames = posed.frames.slice(), turns = { ...posed.pose.turns };
  names.forEach((name, i) => {
    const local = compose(undo(i ? world[i - 1]! : IDENTITY), world[i]!), p = posed.body.pivots[name], group = BODY.groups[GROUP_NAMES.indexOf(name)]!;
    const angles = new Euler().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3(...local[0]), new Vector3(...local[1]), new Vector3(...local[2])), 'ZYX');
    turns[name] = [angles.x, angles.y, angles.z];
    frames[GROUP_NAMES.indexOf(name)] = frames[GROUP_NAMES.indexOf(group.parent!)]!.clone()
      .multiply(new Matrix4().makeTranslation(p[0], p[1], p[2])).multiply(new Matrix4().makeRotationFromEuler(angles)).multiply(new Matrix4().makeTranslation(-p[0], -p[1], -p[2]));
  });
  const joints = { ...posed.joints, arms: { ...posed.joints.arms, [side]: arm } };
  return { ...posed, joints, pose: { ...posed.pose, turns }, frames, twists: { ...posed.twists, [`forearm.${s}`]: forearmTwists(joints)[`forearm.${s}`] } };
}

export interface ArmJoints { shoulder: Vec; elbow: Vec; wrist: Vec; fingertip: Vec }
/** The joints of one arm in the pose: the shoulder joint, the elbow, the wrist and the tip of the middle finger. */
export function armJoints(posed: PosedBody, side: BodySide): ArmJoints {
  const s = SUFFIX[side], { body, frames } = posed;
  return {
    shoulder: jointOf(body, frames, `upperarm.${s}`), elbow: jointOf(body, frames, `forearm.${s}`),
    wrist: jointOf(body, frames, `hand.${s}`), fingertip: carried(frames, `hand.${s}`, body.fingertips[s]),
  };
}
export interface LegJoints { hip: Vec; knee: Vec; ankle: Vec; sole: Vec }
export function legJoints(posed: PosedBody, side: BodySide): LegJoints {
  const s = SUFFIX[side], { body, frames } = posed;
  return {
    hip: jointOf(body, frames, `thigh.${s}`), knee: jointOf(body, frames, `shank.${s}`),
    ankle: jointOf(body, frames, `foot.${s}`), sole: carried(frames, `foot.${s}`, body.soles[s]),
  };
}
/** The top of the head. */
export const crownOf = (posed: PosedBody): Vec => carried(posed.frames, 'head', posed.body.crown);

/**
 * The forearm's own frame at the wrist, turned with the forearm (its whole turn) but not with the hand: the wrist joint, and
 * the ways toward the elbow, toward the thumb and toward the back of the hand. Something worn on the forearm and hand, such as
 * a hand drawn in arm coordinates, is placed by it.
 */
export function forearmFrame(posed: PosedBody, side: BodySide): { origin: Vec; towardElbow: Vec; towardThumb: Vec; backOfHand: Vec } {
  const turn = forearmTurn(posed.joints.arms[side], side, 1);
  return {
    origin: jointOf(posed.body, posed.frames, `hand.${SUFFIX[side]}`),
    towardElbow: turnVec(turn, Z), towardThumb: turnVec(turn, X), backOfHand: turnVec(turn, scale(Y, outwardOf(side))),
  };
}

/* ---- Skin ---- */

/** The skin in the pose, three numbers a vertex, written into `out`. */
export function skinOf(skin: BodySkin, posed: PosedBody, out: Float32Array<ArrayBuffer> = new Float32Array(skin.positions.length)): Float32Array<ArrayBuffer> {
  poseBody(fitMeasured(skin, posed.body), posed.frames, out, posed.twists);
  return out;
}

/**
 * The skin's triangles without one side's forearm and hand from `keepMm` past the elbow, for where another forearm and hand
 * are drawn in their place. A vertex is in the forearm or hand by the group that moves it most; how far it is from the elbow
 * is along the forearm at the fitted size. A triangle with any vertex past the cut goes.
 */
export function trimmedIndices(skin: BodySkin, body: MeasuredSkeleton, side: BodySide, keepMm: number): Uint16Array {
  const s = SUFFIX[side], forearm = GROUP_NAMES.indexOf(`forearm.${s}`), hand = GROUP_NAMES.indexOf(`hand.${s}`);
  const { pivot, tip } = BODY.groups[forearm]!, line = unit(sub(tip, pivot)), count = skin.positions.length / 3, gone = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const g = skin.groups[i * 4]!;
    if (g === hand) { gone[i] = 1; continue; }
    if (g !== forearm) continue;
    const along = dot(sub([skin.positions[i * 3]!, skin.positions[i * 3 + 1]!, skin.positions[i * 3 + 2]!], pivot), line);
    gone[i] = along * body.along[forearm]! > keepMm ? 1 : 0;
  }
  const kept: number[] = [];
  for (let t = 0; t < skin.indices.length; t += 3) {
    const [a, b, c] = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
    if (!gone[a] && !gone[b] && !gone[c]) kept.push(a, b, c);
  }
  return Uint16Array.from(kept);
}
