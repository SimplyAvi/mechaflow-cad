/* Standing up from a chair and sitting back down, on the lifelike body: how each joint moves and the moment each joint has
 * to make for it. The body is cut into five segments in the side view (the feet on the floor, the shanks, the thighs, the
 * pelvis, and the trunk with the head and arms), each with the length, mass, centre of mass and radius of gyration the
 * lifelike body gives it at the person's size (src/body/lifelike/body.ts). Each leg is its own foot, shank and thigh, half
 * the pair's mass: the lifelike body's two sides differ by under half a percent. In standing up and sitting down the legs move together; on
 * the stairs (stairs.ts) each goes its own way.
 *
 * The movement follows the four phases of a sit-to-stand (Schenkman et al. 1990): the trunk and pelvis tip forward while
 * the hips stay on the seat; the hips leave the seat at the deepest lean; the hips and knees straighten; the person stands.
 * Each angle moves by minimum-jerk curves between those moments, the smoothest a hand or limb makes (Flash and Hogan 1985).
 * The joint moments are worked from the movement by Newton-Euler: top down through the trunk and the pelvis to the hips,
 * with the seat carrying the trunk, the pelvis and half the thighs while seated and giving that up smoothly until the hips
 * leave it; then each leg bottom up, from its own share of the floor's push through its own foot, shank and thigh.
 *
 * Nothing here is random and nothing reads the clock. See docs/hips-assist-standard.md. */
import { bodyFrames, massOf, type BodySkeleton, type BodyPose, type GroupName, type ToeBends, type Vec3 } from '../../body/lifelike/body';

export const G = 9.81;
const DEG = Math.PI / 180;

/** A point in the side view, metres: x the way the person faces, z up. */
export type P2 = [x: number, z: number];

type SegmentName = 'shank' | 'thigh' | 'pelvis' | 'trunk';
/** The groups of the lifelike body each segment of the side view is made of. */
const SEGMENT_GROUPS: Record<SegmentName | 'foot', GroupName[]> = {
  foot: ['foot.L', 'foot.R'],
  shank: ['shank.L', 'shank.R'],
  thigh: ['thigh.L', 'thigh.R'],
  pelvis: ['pelvis'],
  trunk: ['spine04', 'spine03', 'spine02', 'chest', 'neck', 'head', 'shoulder.L', 'upperarm.L', 'forearm.L', 'hand.L', 'shoulder.R', 'upperarm.R', 'forearm.R', 'hand.R'],
};

interface Segment {
  massKg: number;
  /** From its lower joint to its upper one, m. */
  length: number;
  /** Its tilt from upright standing, forward positive. */
  restAngle: number;
  /** Its centre of mass from its lower joint, along the segment and forward of it, m. */
  along: number; across: number;
  /** About its centre of mass, kg·m². */
  inertia: number;
}

/** The side view of a person at their size. */
export interface SideBody {
  skeleton: BodySkeleton;
  /** The ankle, where the feet are held to the floor, standing; and the feet's mass and centre of mass, and where along the
   * floor the heel, the ball of the foot and the toes are standing, m. */
  ankle: P2;
  foot: { massKg: number; centre: P2; heel: number; ball: number; toe: number };
  segments: Record<SegmentName, Segment>;
  /** The hip joint's height above the seat when seated, m: the flesh under the hips, pressed. */
  seatedHipAbove: number;
}

const side = (v: Vec3): P2 => [v[0] / 1000, v[2] / 1000];
const sub = (a: P2, b: P2): P2 => [a[0] - b[0], a[1] - b[1]];
const add = (a: P2, b: P2): P2 => [a[0] + b[0], a[1] + b[1]];
const mul = (a: P2, s: number): P2 => [a[0] * s, a[1] * s];
/** The moment of a force at an arm about the y axis (the person's left), which tips an upright segment forward. */
const cross = (r: P2, f: P2) => r[1] * f[0] - r[0] * f[1];
/** Along a segment tilted forward by `angle` from upright, and square to it pointing forward. */
const up = (angle: number): P2 => [Math.sin(angle), Math.cos(angle)];
const forward = (angle: number): P2 => [Math.cos(angle), -Math.sin(angle)];

/** How much the flesh under the hips is pressed when seated: a fifth. */
const SEATED_PRESS = 0.8;

export function sideBody(skeleton: BodySkeleton, belowHipMm: number): SideBody {
  const frames = bodyFrames(skeleton, { turns: {} });
  const mid = (a: GroupName, b: GroupName): P2 => mul(add(side(skeleton.pivots[a]), side(skeleton.pivots[b])), 0.5);
  const joints = { ankle: mid('foot.L', 'foot.R'), knee: mid('shank.L', 'shank.R'), hip: mid('thigh.L', 'thigh.R'), lumbar: side(skeleton.pivots.spine04), shoulder: mid('upperarm.L', 'upperarm.R') };
  const lumped = (groups: GroupName[]) => {
    const parts = groups.map(name => massOf(skeleton, frames, name));
    const massKg = parts.reduce((s, p) => s + p.massKg, 0);
    const centre = mul(parts.reduce((s, p) => add(s, mul(side(p.centre), p.massKg)), [0, 0] as P2), 1 / massKg);
    const inertia = parts.reduce((s, p) => { const d = sub(side(p.centre), centre); return s + p.massKg * ((p.gyrationMm / 1000) ** 2 + d[0] ** 2 + d[1] ** 2); }, 0);
    return { massKg, centre, inertia };
  };
  const segment = (name: SegmentName, lower: P2, upper: P2): Segment => {
    const { massKg, centre, inertia } = lumped(SEGMENT_GROUPS[name]);
    const d = sub(upper, lower), restAngle = Math.atan2(d[0], d[1]), r = sub(centre, lower);
    return { massKg, length: Math.hypot(...d), restAngle, along: r[0] * up(restAngle)[0] + r[1] * up(restAngle)[1], across: r[0] * forward(restAngle)[0] + r[1] * forward(restAngle)[1], inertia };
  };
  const feet = lumped(SEGMENT_GROUPS.foot);
  // The sole runs from the heel, a little behind the ankle, to the toes: the lifelike foot's own length, scaled. The ball,
  // under the joints at the base of the toes, is about seven tenths of the way from the heel.
  const footMm = 0.152 * skeleton.heightMm;
  return {
    skeleton, ankle: joints.ankle,
    foot: { massKg: feet.massKg, centre: feet.centre, heel: joints.ankle[0] - 0.25 * footMm / 1000, ball: joints.ankle[0] + 0.45 * footMm / 1000, toe: joints.ankle[0] + 0.75 * footMm / 1000 },
    segments: {
      shank: segment('shank', joints.ankle, joints.knee), thigh: segment('thigh', joints.knee, joints.hip),
      pelvis: segment('pelvis', joints.hip, joints.lumbar), trunk: segment('trunk', joints.lumbar, joints.shoulder),
    },
    seatedHipAbove: SEATED_PRESS * belowHipMm / 1000,
  };
}

/* ---- The movement ---- */

/** How a rise is made: the chair, how long it takes, and how deep the lean is. */
export interface RisePlan {
  /** The seat's height above the floor, m. */
  seat: number;
  /** From the first lean to standing, s. */
  duration: number;
  /** The shanks' forward tilt seated, past standing. */
  shankTilt: number;
  /** The trunk's and the pelvis's deepest forward tilt, past standing, at the moment the hips leave the seat. */
  lean: number; pelvisLean: number;
  /** The pelvis's tilt seated, past standing (backward is negative). */
  pelvisSeated: number;
  /** The share of the rise at which the hips leave the seat. */
  seatOff: number;
}

/** A rise from a chair as high as the person's knee joint, in 2.4 s, the feet drawn back so the shanks tilt 18° forward,
 * the pelvis tipping 30° and the trunk 45° forward by seat-off, 40% of the way through. Older adults take 2 to 3 s and
 * leave the seat at 35 to 45% of the rise, leaning 40° to 50° (Schenkman et al. 1996). */
export function standardPlan(body: SideBody): RisePlan {
  return { seat: body.segments.shank.length * Math.cos(body.segments.shank.restAngle) + body.ankle[1], duration: 2.4, shankTilt: 18 * DEG, lean: 45 * DEG, pelvisLean: 30 * DEG, pelvisSeated: -5 * DEG, seatOff: 0.4 };
}

/** Minimum-jerk from 0 to 1 as s goes from 0 to 1. */
export const jerk = (s: number) => { const x = Math.min(1, Math.max(0, s)); return x * x * x * (10 - 15 * x + 6 * x * x); };
/** A value through keys [time, value], minimum-jerk between each pair, still at each key. */
export const through = (keys: [number, number][], t: number) => {
  if (t <= keys[0]![0]) return keys[0]![1];
  for (let k = 1; k < keys.length; k++) {
    const [t0, v0] = keys[k - 1]!, [t1, v1] = keys[k]!;
    if (t <= t1) return v0 + (v1 - v0) * jerk((t - t0) / (t1 - t0));
  }
  return keys.at(-1)![1];
};

/** A leg's shank and thigh tilts past standing, forward positive, and its foot's pitch, toes down: the heel lifted off the
 * step with the ball of the foot still on it, or the foot coming down toes first. Without a pitch the foot is level. */
export interface LegTilts { shank: number; thigh: number; foot?: number }
/** Each segment's tilt past standing at a moment of a movement, forward positive: each leg's, the left first, then the
 * pelvis's and the trunk's. */
export interface Tilts { legs: readonly [LegTilts, LegTilts]; pelvis: number; trunk: number }
/** Both legs the same. */
export const even = (leg: LegTilts): [LegTilts, LegTilts] => [leg, leg];
export const LEGS = [0, 1] as const;
export type Leg = typeof LEGS[number];

/** Where the hips are seated: on the seat, with the shanks at the plan's tilt. */
function seatedHip(body: SideBody, plan: RisePlan): P2 {
  const { shank, thigh } = body.segments;
  const knee = add(body.ankle, mul(up(shank.restAngle + plan.shankTilt), shank.length));
  const z = plan.seat + body.seatedHipAbove;
  return [knee[0] - Math.sqrt(Math.max(0, thigh.length ** 2 - (z - knee[1]) ** 2)), z];
}

/** The shank's and the thigh's tilts that put the hip at a point with the ankle where it is, the knee forward. A hip out of
 * the leg's reach leaves it straight, pointing at the hip. */
export function legsTo(body: SideBody, hip: P2, ankle: P2 = body.ankle): LegTilts {
  const { shank, thigh } = body.segments, d = sub(hip, ankle), reach = Math.hypot(...d);
  const opening = Math.acos(Math.max(-1, Math.min(1, (shank.length ** 2 + reach ** 2 - thigh.length ** 2) / (2 * shank.length * reach))));
  const shankAngle = Math.atan2(d[0], d[1]) + opening;
  const knee = add(ankle, mul(up(shankAngle), shank.length)), k = sub(hip, knee);
  return { shank: shankAngle - shank.restAngle, thigh: Math.atan2(k[0], k[1]) - thigh.restAngle };
}

/* The hips stay on the seat until seat-off while the pelvis and trunk tip forward, deepest at seat-off. Then the hips
 * travel forward and up to where they stand, the legs following from where the hips are. The trunk then leans just as far as keeps the whole body's centre of mass on a smooth
 * path from over the heels at seat-off to where it stands: people rise keeping their balance over their feet. */
function tiltsAt(body: SideBody, plan: RisePlan, t: number): Tilts {
  const T = plan.duration, off = plan.seatOff * T;
  const from = seatedHip(body, plan), to = standingHip(body);
  const hip: P2 = [through([[off, from[0]], [T, to[0]]], t), through([[off, from[1]], [T, to[1]]], t)];
  const legs = even(legsTo(body, hip)), pelvis = through([[0, plan.pelvisSeated], [off, plan.pelvisLean], [T, 0]], t);
  if (t <= off) return { legs, pelvis, trunk: through([[0, 0], [off, plan.lean], [T, 0]], t) };
  const centreX = (tilts: Tilts) => centreOf(body, pointsOf(body, tilts))[0];
  const target = through([[off, centreX(tiltsAt(body, plan, off))], [T, centreX(STANDING)]], t);
  // The centre of mass moves forward as the trunk tips forward: halve the range until the lean puts it on the path.
  let low = -0.5, high = 1.5;
  for (let k = 0; k < 50; k++) { const mid = (low + high) / 2; if (centreX({ legs, pelvis, trunk: mid }) < target) low = mid; else high = mid; }
  return { legs, pelvis, trunk: (low + high) / 2 };
}

/** Standing upright, every segment at rest. */
export const STANDING: Tilts = { legs: even({ shank: 0, thigh: 0 }), pelvis: 0, trunk: 0 };

/** Where the hips are standing. */
const standingHip = (body: SideBody): P2 => {
  const { shank, thigh } = body.segments;
  return add(add(body.ankle, mul(up(shank.restAngle), shank.length)), mul(up(thigh.restAngle), thigh.length));
};

/** Each leg's ankle and knee, its sole's heel, ball and toes, and the centres of its foot, shank and thigh. */
export interface LegPoints { ankle: P2; knee: P2; sole: { heel: P2; ball: P2; toe: P2 }; centres: { foot: P2; shank: P2; thigh: P2 } }

/** Where a point of the foot is, standing at `at` (the floor's own coordinates), with the ankle at a point and the foot
 * pitched toes down by an angle. */
export function footPoint(body: SideBody, ankle: P2, pitch: number, at: P2): P2 {
  const r = sub(at, body.ankle), c = Math.cos(pitch), s = Math.sin(pitch);
  return [ankle[0] + r[0] * c + r[1] * s, ankle[1] - r[0] * s + r[1] * c];
}
export interface Points { legs: [LegPoints, LegPoints]; hip: P2; lumbar: P2; shoulder: P2; centres: { pelvis: P2; trunk: P2 } }

/** Where every joint and centre is, the left ankle where it is: up the left leg to the hips, the trunk above them, and down
 * the right leg from them. */
export function pointsOf(body: SideBody, tilts: Tilts, ankle: P2 = body.ankle): Points {
  const s = body.segments;
  const at = (name: SegmentName, tilt: number) => s[name].restAngle + tilt;
  const centre = (name: SegmentName, tilt: number, lower: P2) => add(lower, add(mul(up(at(name, tilt)), s[name].along), mul(forward(at(name, tilt)), s[name].across)));
  const [left, right] = tilts.legs;
  const leftKnee = add(ankle, mul(up(at('shank', left.shank)), s.shank.length));
  const hip = add(leftKnee, mul(up(at('thigh', left.thigh)), s.thigh.length));
  const rightKnee = sub(hip, mul(up(at('thigh', right.thigh)), s.thigh.length));
  const rightAnkle = sub(rightKnee, mul(up(at('shank', right.shank)), s.shank.length));
  const leg = (a: P2, knee: P2, l: LegTilts): LegPoints => {
    const on = (at: P2) => footPoint(body, a, l.foot ?? 0, at), { heel, ball, toe } = body.foot;
    return { ankle: a, knee, sole: { heel: on([heel, 0]), ball: on([ball, 0]), toe: on([toe, 0]) }, centres: { foot: on(body.foot.centre), shank: centre('shank', l.shank, a), thigh: centre('thigh', l.thigh, knee) } };
  };
  const lumbar = add(hip, mul(up(at('pelvis', tilts.pelvis)), s.pelvis.length)), shoulder = add(lumbar, mul(up(at('trunk', tilts.trunk)), s.trunk.length));
  return { legs: [leg(ankle, leftKnee, left), leg(rightAnkle, rightKnee, right)], hip, lumbar, shoulder, centres: { pelvis: centre('pelvis', tilts.pelvis, hip), trunk: centre('trunk', tilts.trunk, lumbar) } };
}

/** The whole body's centre of mass, feet included. */
export function centreOf(body: SideBody, points: Points): P2 {
  const s = body.segments, half = (name: 'shank' | 'thigh') => s[name].massKg / 2, foot = body.foot.massKg / 2;
  const total = body.foot.massKg + s.shank.massKg + s.thigh.massKg + s.pelvis.massKg + s.trunk.massKg;
  const legs = points.legs.reduce((sum, l) => add(sum, add(add(mul(l.centres.foot, foot), mul(l.centres.shank, half('shank'))), mul(l.centres.thigh, half('thigh')))), [0, 0] as P2);
  return mul(add(legs, add(mul(points.centres.pelvis, s.pelvis.massKg), mul(points.centres.trunk, s.trunk.massKg))), 1 / total);
}

/** One leg at a moment of a movement: its bends, their rates and the moments it makes, extension positive (plantar flexion
 * at the ankle), and what the floor carries under its foot. */
export interface LegSample {
  /** Knee and hip flexion and the ankle's dorsiflexion past standing (the shank's tilt over the foot), rad; the knee's and
   * the hip's rates, rad/s. */
  knee: number; hip: number; ankle: number; kneeRate: number; hipRate: number;
  /** The knee and hip extension moments and the ankle's plantar flexion moment, N·m. */
  kneeMoment: number; hipMoment: number; ankleMoment: number;
  /** What the floor carries under the foot, N, and where its push is, m along the floor; whether the foot is on the floor. */
  floor: number; pressure: number; grounded: boolean;
}

/** A moment of a movement: each leg's bends and moments, the low back's and the trunk's, what the seat and the floor carry,
 * and where everything is. */
export interface MoveSample {
  t: number;
  /** The left leg's and the right's. */
  legs: [LegSample, LegSample];
  /** The low back's flexion past standing, and the trunk's tilt from upright, which the chest unit reads, rad; their rates,
   * rad/s, the trunk's being the chest unit's turn rate; and the low back's extension moment, N·m. */
  lumbar: number; trunk: number; lumbarRate: number; trunkRate: number; lumbarMoment: number;
  /** What the seat carries and what the floor carries under both feet, N. */
  seat: number; floor: number;
  /** Whether the hips are on the seat. */
  seated: boolean;
  points: Points;
  com: P2;
  tilts: Tilts;
}

/** A movement worked through: its samples at 100 a second. */
export interface Move { kind: string; duration: number; samples: MoveSample[] }

/** A movement of the body: each segment's tilt and what the seat carries at each moment. */
export interface Path {
  duration: number;
  tilts: (t: number) => Tilts;
  /** What the seat carries, N; zero once the hips are off it. */
  seat: (t: number) => number;
  /** Where the left ankle is, m; where it is missing, it stays where it stands. The right ankle is where the legs put it. */
  ankle?: (t: number) => P2;
  /** The left foot's share of the floor's push, the right's being the rest, and none for a foot in the air; where it is
   * missing, half each. */
  share?: (t: number) => number;
  /** The stretch along the floor, m, that each foot's push can sit in: from where it is held up behind to its toes. Where it
   * is missing, the pushes go wherever the body needs them. */
  held?: (t: number, leg: Leg) => readonly [number, number];
}

/** As a heel lifts through its first this much, the foot's push moves from under the ankle onto the ball of the foot. */
export const ON_BALL = 5 * DEG;

/** How far along the floor each foot's push moves from where it was first taken, kept within each foot's stretch where
 * that can be, so that together they move the pushes as far as one move of both by `along` would: what one foot cannot
 * take the other does. Where neither can, the more loaded foot takes the rest past its stretch. Shares are each foot's
 * part of the push, together one. */
export function spread(along: number, shares: readonly [number, number], stretches: readonly [readonly [number, number], readonly [number, number]]): [number, number] {
  const fits = LEGS.every(i => shares[i] === 0 || (along >= stretches[i][0] && along <= stretches[i][1]));
  if (fits) return [along, along];
  const at = (x: number) => LEGS.map(i => Math.min(stretches[i][1], Math.max(stretches[i][0], x))) as [number, number];
  const moved = (x: number) => { const m = at(x); return shares[0] * m[0] + shares[1] * m[1]; };
  const ends = LEGS.filter(i => shares[i] > 0).flatMap(i => stretches[i]);
  let low = Math.min(...ends), high = Math.max(...ends);
  if (along <= moved(low) || along >= moved(high)) {
    const end = along <= moved(low) ? low : high, m = at(end), more = shares[0] >= shares[1] ? 0 : 1;
    m[more] += (along - moved(end)) / shares[more];
    return m;
  }
  // `moved` only grows with x, so halving the range finds where it reaches `along`.
  for (let k = 0; k < 60; k++) { const mid = (low + high) / 2; if (moved(mid) < along) low = mid; else high = mid; }
  return at((low + high) / 2);
}

/** What the seat carries while seated: the trunk, the pelvis and half the thighs. */
const seatedLoad = (body: SideBody) => (body.segments.trunk.massKg + body.segments.pelvis.massKg + body.segments.thigh.massKg / 2) * G;

/** Standing up by the plan. The seat gives up its load smoothly from the first lean until seat-off. */
export function risePath(body: SideBody, plan: RisePlan): Path {
  const off = plan.seatOff * plan.duration;
  return { duration: plan.duration, tilts: t => tiltsAt(body, plan, t), seat: t => t < off ? seatedLoad(body) * (1 - jerk(t / off)) : 0 };
}

/** How the wearer is taught to sit down: lean the chest this far forward, knees straight, over this long, then bend the
 * knees. Leaning first keeps the weight over the feet as the hips go back, and lets the monitor tell sitting down from a
 * knee giving way, which bends the knee with the trunk upright. */
export const SIT_LEAN = 12 * DEG, SIT_LEAN_S = 0.6;
/** The lean fades into the descent's own lean over this long, s. */
const SIT_FADE_S = 1.5;
/** Sitting down takes this much longer than standing up: 1.97 s against 1.91 s (Kerr et al. 1997). */
export const SIT_SLOW = 1.97 / 1.91;

/** Sitting down: the lean, then the rise run backwards, a little slower. */
export function sitPath(body: SideBody, plan: RisePlan): Path {
  const standing = risePath(body, plan), back = (t: number) => plan.duration - (t - SIT_LEAN_S) / SIT_SLOW;
  const tilts = (t: number): Tilts => {
    if (t < SIT_LEAN_S) { const lean = SIT_LEAN * jerk(t / SIT_LEAN_S); return { ...STANDING, pelvis: lean / 3, trunk: lean }; }
    const fade = 1 - jerk((t - SIT_LEAN_S) / SIT_FADE_S), down = standing.tilts(back(t));
    return { ...down, pelvis: down.pelvis + fade * SIT_LEAN / 3, trunk: down.trunk + fade * SIT_LEAN };
  };
  return { duration: SIT_LEAN_S + plan.duration * SIT_SLOW, tilts, seat: t => t < SIT_LEAN_S ? 0 : standing.seat(back(t)) };
}

/** From one set of tilts to another in a time, every segment by minimum jerk; seated at the end when `seats` says so, the
 * seat taking the load back over the last fifth. */
export function blendPath(body: SideBody, from: Tilts, to: Tilts, duration: number, seats: boolean): Path {
  const mix = (t: number, a: number, b: number) => a + (b - a) * jerk(t / duration);
  const leg = (t: number, i: Leg): LegTilts => ({ shank: mix(t, from.legs[i].shank, to.legs[i].shank), thigh: mix(t, from.legs[i].thigh, to.legs[i].thigh) });
  return {
    duration,
    tilts: t => ({ legs: [leg(t, 0), leg(t, 1)], pelvis: mix(t, from.pelvis, to.pelvis), trunk: mix(t, from.trunk, to.trunk) }),
    seat: t => seats ? seatedLoad(body) * jerk((t - 0.8 * duration) / (0.2 * duration)) : 0,
  };
}

/** Standing up by the plan until `at`, then stopping and going back down to the seat the way the rise came up, a fifth
 * slower, so the trunk leans as it did and the weight stays over the feet. The movement slows, turns and speeds up again
 * smoothly over `turn` seconds, so nothing jumps. */
export function stopPath(body: SideBody, plan: RisePlan, at: number, turn = 0.4): Path {
  const up = risePath(body, plan), slow = 1.2, k = 1 + 1 / slow;
  // Where along the rise the body is, u seconds after the stop: its speed along it goes from 1 to -1/slow by minimum jerk.
  const integral = (x: number) => x <= 1 ? 2.5 * x ** 4 - 3 * x ** 5 + x ** 6 : 0.5 + (x - 1);
  const along = (t: number) => t <= at ? t : Math.max(0, at + (t - at) - k * turn * integral((t - at) / turn));
  const turned = at + turn - k * turn * 0.5;
  return { duration: at + turn + turned * slow, tilts: t => up.tilts(along(t)), seat: t => up.seat(along(t)) };
}

/** Standing still for a time, then the whole body tipping about the ankles as one, backward or forward, gathering speed:
 * a fall, for what the monitor sees when one starts. Only the readings matter here, not the joints' moments. */
export function fallPath(still: number, direction: 1 | -1, duration = 1): Path {
  const tip = (t: number) => t <= still ? 0 : direction * 3 * (t - still) ** 2;
  return { duration: still + duration, tilts: t => { const a = tip(t); return { legs: even({ shank: a, thigh: a }), pelvis: a, trunk: a }; }, seat: () => 0 };
}

/** Standing still for a time. */
export const standPath = (duration: number): Path => ({ duration, tilts: () => STANDING, seat: () => 0 });

/** Seated, leaning forward as to stand, and sitting back without the hips leaving the seat: a stretch, not a rise. */
export function stretchPath(body: SideBody, plan: RisePlan, lean = 35 * DEG): Path {
  const seated = tiltsAt(body, plan, 0), T = 2.4;
  const tilt = (t: number) => through([[0, 0], [T / 2, 1], [T, 0]], t);
  return { duration: T, tilts: t => ({ ...seated, pelvis: seated.pelvis + tilt(t) * (plan.pelvisLean - plan.pelvisSeated) * 0.6, trunk: seated.trunk + tilt(t) * lean }), seat: () => seatedLoad(body) };
}

/** Sitting back with the legs stretched out, and coming back: the hips stay where they sit while the feet slide forward
 * along the floor and the knees straighten to the given bend, the thighs sloping down as far as keeps the ankles on the
 * floor, and the pelvis and the trunk turn back to the given hip bend, the low back straight. It holds there, then comes
 * back the same way. */
export function loungePath(body: SideBody, plan: RisePlan, lounge: { hip: number; knee: number }, move = 1.5, hold = 1.5): Path {
  const seated = tiltsAt(body, plan, 0), hip = seatedHip(body, plan), { shank, thigh } = body.segments;
  const sat = seated.legs[0];
  const pose = (k: number) => {
    const mix = (a: number, b: number) => a + (b - a) * k;
    const knee = mix(sat.shank - sat.thigh, lounge.knee), hipBend = mix(seated.pelvis - sat.thigh, lounge.hip), lumbar = (1 - k) * (seated.trunk - seated.pelvis);
    // The hip's height rises as the thigh turns up from lying back, over every bend here: halve the range to find it.
    const heightAt = (t: number) => body.ankle[1] + shank.length * Math.cos(shank.restAngle + t + knee) + thigh.length * Math.cos(thigh.restAngle + t);
    let low = -110 * DEG, high = -20 * DEG;
    for (let i = 0; i < 50; i++) { const mid = (low + high) / 2; if (heightAt(mid) < hip[1]) low = mid; else high = mid; }
    const t = (low + high) / 2, tilts: Tilts = { legs: even({ shank: t + knee, thigh: t }), pelvis: t + hipBend, trunk: t + hipBend + lumbar };
    const reach = shank.length * Math.sin(shank.restAngle + t + knee) + thigh.length * Math.sin(thigh.restAngle + t);
    return { tilts, ankle: [hip[0] - reach, body.ankle[1]] as P2 };
  };
  const out = (t: number) => t < move ? jerk(t / move) : t < move + hold ? 1 : 1 - jerk((t - move - hold) / move);
  return { duration: 2 * move + hold, tilts: t => pose(out(t)).tilts, seat: () => seatedLoad(body), ankle: t => pose(out(t)).ankle };
}

/** The segments' tilts at a moment of the plan's rise: seated at 0, standing at its end. */
export const riseTilts = (body: SideBody, plan: RisePlan, t: number): Tilts => tiltsAt(body, plan, t);

/** A movement's samples, 100 a second, and the moments its joints make. */
export function work(body: SideBody, path: Path, seatHeight: number, kind: string): Move {
  const count = Math.round(path.duration * 100);
  return { kind, duration: path.duration, samples: Array.from({ length: count + 1 }, (_, i) => sampleAt(body, path, seatHeight, i / 100)) };
}

/** A movement at a moment, its rates and its moments. Before its start and after its end it holds still. */
function sampleAt(body: SideBody, path: Path, seatHeight: number, t: number): MoveSample {
  const h = 1e-3, clamp = (time: number) => Math.min(path.duration, Math.max(0, time));
  const tilt = (time: number) => path.tilts(clamp(time));
  const at = (time: number) => pointsOf(body, tilt(time), path.ankle?.(clamp(time)) ?? body.ankle);
  const now = at(t), before = at(t - h), after = at(t + h);
  const tNow = tilt(t), tBefore = tilt(t - h), tAfter = tilt(t + h);
  const accel = (pick: (p: Points) => P2): P2 => mul(add(sub(pick(after), mul(pick(now), 2)), pick(before)), 1 / (h * h));
  const second = (pick: (x: Tilts) => number) => (pick(tAfter) - 2 * pick(tNow) + pick(tBefore)) / (h * h);
  const rate = (pick: (x: Tilts) => number) => (pick(tAfter) - pick(tBefore)) / (2 * h);
  const s = body.segments, g: P2 = [0, -G];
  const seat = path.seat(t), seated = seat > 0;

  // Top down to the hips: each segment's lower joint carries what its own motion and weight need, and what the segment
  // above puts on it. hipForce and hipOnPelvis are what both legs together put on the pelvis.
  const trunkForce = mul(sub(accel(p => p.centres.trunk), g), s.trunk.massKg);
  const lumbarOnTrunk = s.trunk.inertia * second(x => x.trunk) - cross(sub(now.lumbar, now.centres.trunk), trunkForce);
  const seatForce: P2 = [0, seat];
  const seatPoint: P2 = [now.hip[0], seatHeight];
  const hipForce = sub(add(mul(sub(accel(p => p.centres.pelvis), g), s.pelvis.massKg), trunkForce), seatForce);
  const hipOnPelvis = s.pelvis.inertia * second(x => x.pelvis) + lumbarOnTrunk
    - cross(sub(now.lumbar, now.centres.pelvis), mul(trunkForce, -1)) - cross(sub(seatPoint, now.centres.pelvis), seatForce) - cross(sub(now.hip, now.centres.pelvis), hipForce);

  // Each leg is half the pair. What its own foot, shank and thigh need to move as they do, with their weight, and what the
  // pelvis takes from both, is what the floor pushes under the feet; each foot carries its share of that push.
  const mass = { foot: body.foot.massKg / 2, shank: s.shank.massKg / 2, thigh: s.thigh.massKg / 2 };
  const needs = (i: Leg, part: 'foot' | 'shank' | 'thigh') => mul(sub(accel(p => p.legs[i].centres[part]), g), mass[part]);
  const legNeeds = (i: Leg) => add(add(needs(i, 'foot'), needs(i, 'shank')), needs(i, 'thigh'));
  const floorPush = add(hipForce, add(legNeeds(0), legNeeds(1)));
  const left = path.share?.(clamp(t)) ?? 0.5, shares = [left, 1 - left] as const;
  // Bottom up each leg, its push first taken on the floor under its ankle, or as its heel lifts under the ball of its foot.
  // The foot's own turning is left out: it is light and short.
  const legOf = (i: Leg) => {
    const p = now.legs[i], c = p.centres, push = mul(floorPush, shares[i]), onBall = jerk((tNow.legs[i].foot ?? 0) / ON_BALL);
    const flat: P2 = [p.ankle[0], p.ankle[1] - body.ankle[1]], under = add(flat, mul(sub(p.sole.ball, flat), onBall));
    const ankleForce = sub(push, needs(i, 'foot'));
    const ankleOnShank = cross(sub(under, c.foot), push) - cross(sub(p.ankle, c.foot), ankleForce);
    const kneeForce = sub(ankleForce, needs(i, 'shank'));
    const kneeOnThigh = ankleOnShank + cross(sub(p.ankle, c.shank), ankleForce) - cross(sub(p.knee, c.shank), kneeForce) - s.shank.inertia / 2 * second(x => x.legs[i].shank);
    const onPelvis = sub(kneeForce, needs(i, 'thigh'));
    const hipOn = kneeOnThigh + cross(sub(p.knee, c.thigh), kneeForce) - cross(sub(now.hip, c.thigh), onPelvis) - s.thigh.inertia / 2 * second(x => x.legs[i].thigh);
    return { push, ankleOnShank, kneeOnThigh, hipOn, under };
  };
  const legs = LEGS.map(legOf);
  // Where the pushes sit: each the same way along the floor from where it was first taken, as far as makes both legs
  // together give the pelvis what it takes from them. Moving a push forward along the floor by x turns every joint above it
  // by -x times its upward part.
  // Where the path says what each foot stands on, no push leaves its own foot while the other can take it.
  const along = (legs[0]!.hipOn + legs[1]!.hipOn - hipOnPelvis) / floorPush[1];
  const moves = path.held ? spread(along, shares, LEGS.map(i => path.held!(clamp(t), i).map(x => x - legs[i]!.under[0]) as [number, number]) as [[number, number], [number, number]]) : [along, along];

  const com = centreOf(body, now);
  const legSample = (i: Leg): LegSample => {
    const l = legs[i]!, shift = -moves[i]! * l.push[1];
    return {
      knee: tNow.legs[i].shank - tNow.legs[i].thigh, hip: tNow.pelvis - tNow.legs[i].thigh, ankle: tNow.legs[i].shank - (tNow.legs[i].foot ?? 0),
      kneeRate: rate(x => x.legs[i].shank - x.legs[i].thigh), hipRate: rate(x => x.pelvis - x.legs[i].thigh),
      // The signs turn each into extension positive.
      kneeMoment: l.kneeOnThigh + shift, hipMoment: -(l.hipOn + shift), ankleMoment: -(l.ankleOnShank + shift),
      floor: l.push[1], pressure: l.under[0] + moves[i]!, grounded: shares[i] > 0,
    };
  };
  return {
    t, legs: [legSample(0), legSample(1)],
    lumbar: tNow.trunk - tNow.pelvis, trunk: s.trunk.restAngle + tNow.trunk, lumbarRate: rate(x => x.trunk - x.pelvis), trunkRate: rate(x => x.trunk),
    lumbarMoment: -lumbarOnTrunk, seat, floor: floorPush[1], seated, points: now, com, tilts: tNow,
  };
}

/** Standing up by the plan, sampled 100 times a second. */
export const rise = (body: SideBody, plan: RisePlan = standardPlan(body)): Move => work(body, risePath(body, plan), plan.seat, 'rise');
/** Sitting down by the plan. */
export const sit = (body: SideBody, plan: RisePlan = standardPlan(body)): Move => work(body, sitPath(body, plan), plan.seat, 'sit');

/** The lifelike body's pose at a moment of a movement: the pelvis on the hips, the legs and the trunk turned in the side view,
 * the low back's bend shared over its three spine groups, the arms hanging forward of the body. */
export function poseAt(body: SideBody, sample: MoveSample): BodyPose {
  const { tilts } = sample, rest = body.skeleton.pivots['thigh.L'];
  const hip = sample.points.hip, bend = tilts.trunk - tilts.pelvis;
  const legs = (s: 'L' | 'R', i: Leg) => { const l = tilts.legs[i]; return { [`thigh.${s}`]: [0, l.thigh - tilts.pelvis, 0], [`shank.${s}`]: [0, l.shank - l.thigh, 0], [`foot.${s}`]: [0, (l.foot ?? 0) - l.shank, 0] }; };
  // The mesh stands with its arms 40° out from its sides; turned in to 12° and a little forward, they hang as arms do.
  const arms = (s: 'L' | 'R', sign: number) => ({ [`upperarm.${s}`]: [-sign * 0.48, -0.25 - 0.4 * Math.max(0, tilts.trunk) , 0], [`forearm.${s}`]: [0, -0.5, 0] });
  return {
    move: [hip[0] * 1000 - rest[0], 0, hip[1] * 1000 - rest[2]],
    turns: {
      pelvis: [0, tilts.pelvis, 0],
      spine04: [0, 0.4 * bend, 0], spine03: [0, 0.35 * bend, 0], spine02: [0, 0.25 * bend, 0],
      ...legs('L', 0), ...legs('R', 1), ...arms('L', 1), ...arms('R', -1),
    } as BodyPose['turns'],
  };
}

/** How each foot of the lifelike body is bent at the ball at a moment of a movement: its toes turned up from the rest of
 * the foot by its pitch, about the ball of the worked sole, so the drawn forefoot lies level where the worked one does
 * (stairs.ts, soleOf) while the heel is lifted or the foot comes down toes first. */
export function toeBendsAt(body: SideBody, sample: MoveSample): ToeBends {
  const ball: [number, number] = [body.foot.ball * 1000, 0], [left, right] = sample.tilts.legs;
  return { L: { ball, angle: left.foot ?? 0 }, R: { ball, angle: right.foot ?? 0 } };
}
