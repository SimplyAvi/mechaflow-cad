/* Standing up from a chair and sitting back down, on the lifelike body: how each joint moves and the moment each joint has
 * to make for it. The body is cut into five segments in the side view (the feet on the floor, the shanks, the thighs, the
 * pelvis, and the trunk with the head and arms), each with the length, mass, centre of mass and radius of gyration the
 * lifelike body gives it at the person's size (src/body/lifelike/body.ts). Both legs move together.
 *
 * The movement follows the four phases of a sit-to-stand (Schenkman et al. 1990): the trunk and pelvis tip forward while
 * the hips stay on the seat; the hips leave the seat at the deepest lean; the hips and knees straighten; the person stands.
 * Each angle moves by minimum-jerk curves between those moments, the smoothest a hand or limb makes (Flash and Hogan 1985).
 * The joint moments are worked from the movement by Newton-Euler, top down, with the seat carrying the trunk, the pelvis
 * and half the thighs while seated and giving that up smoothly until the hips leave it.
 *
 * Nothing here is random and nothing reads the clock. See docs/hips-assist-standard.md. */
import { bodyFrames, massOf, type BodySkeleton, type BodyPose, type GroupName, type Vec3 } from '../../body/lifelike/body';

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
  /** The ankle, where the feet are held to the floor, standing; and the feet's mass and centre of mass. */
  ankle: P2;
  foot: { massKg: number; centre: P2; heel: number; toe: number };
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
  // The sole runs from the heel, a little behind the ankle, to the toes: the lifelike foot's own length, scaled.
  const footMm = 0.152 * skeleton.heightMm;
  return {
    skeleton, ankle: joints.ankle,
    foot: { massKg: feet.massKg, centre: feet.centre, heel: joints.ankle[0] - 0.25 * footMm / 1000, toe: joints.ankle[0] + 0.75 * footMm / 1000 },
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
const jerk = (s: number) => { const x = Math.min(1, Math.max(0, s)); return x * x * x * (10 - 15 * x + 6 * x * x); };
/** A value through keys [time, value], minimum-jerk between each pair, still at each key. */
const through = (keys: [number, number][], t: number) => {
  if (t <= keys[0]![0]) return keys[0]![1];
  for (let k = 1; k < keys.length; k++) {
    const [t0, v0] = keys[k - 1]!, [t1, v1] = keys[k]!;
    if (t <= t1) return v0 + (v1 - v0) * jerk((t - t0) / (t1 - t0));
  }
  return keys.at(-1)![1];
};

/** Each segment's tilt past standing at a moment of the rise, forward positive. */
export interface Tilts { shank: number; thigh: number; pelvis: number; trunk: number }

/** Where the hips are seated: on the seat, with the shanks at the plan's tilt. */
function seatedHip(body: SideBody, plan: RisePlan): P2 {
  const { shank, thigh } = body.segments;
  const knee = add(body.ankle, mul(up(shank.restAngle + plan.shankTilt), shank.length));
  const z = plan.seat + body.seatedHipAbove;
  return [knee[0] - Math.sqrt(Math.max(0, thigh.length ** 2 - (z - knee[1]) ** 2)), z];
}

/** The shank's and the thigh's tilts that put the hip at a point with the feet on the floor, the knee forward. */
function legsTo(body: SideBody, hip: P2): { shank: number; thigh: number } {
  const { shank, thigh } = body.segments, d = sub(hip, body.ankle), reach = Math.hypot(...d);
  const opening = Math.acos(Math.max(-1, Math.min(1, (shank.length ** 2 + reach ** 2 - thigh.length ** 2) / (2 * shank.length * reach))));
  const shankAngle = Math.atan2(d[0], d[1]) + opening;
  const knee = add(body.ankle, mul(up(shankAngle), shank.length)), k = sub(hip, knee);
  return { shank: shankAngle - shank.restAngle, thigh: Math.atan2(k[0], k[1]) - thigh.restAngle };
}

/* The hips stay on the seat until seat-off while the pelvis and trunk tip forward, deepest at seat-off. Then the hips
 * travel forward and up to where they stand, the legs following from where the hips are. The trunk then leans just as far as keeps the whole body's centre of mass on a smooth
 * path from over the heels at seat-off to where it stands: people rise keeping their balance over their feet. */
function tiltsAt(body: SideBody, plan: RisePlan, t: number): Tilts {
  const T = plan.duration, off = plan.seatOff * T;
  const from = seatedHip(body, plan), to = standingHip(body);
  const hip: P2 = [through([[off, from[0]], [T, to[0]]], t), through([[off, from[1]], [T, to[1]]], t)];
  const legs = legsTo(body, hip), pelvis = through([[0, plan.pelvisSeated], [off, plan.pelvisLean], [T, 0]], t);
  if (t <= off) return { ...legs, pelvis, trunk: through([[0, 0], [off, plan.lean], [T, 0]], t) };
  const centreX = (tilts: Tilts) => centreOf(body, pointsOf(body, tilts))[0];
  const seatOff = tiltsAt(body, plan, off), standing: Tilts = { shank: 0, thigh: 0, pelvis: 0, trunk: 0 };
  const target = through([[off, centreX(seatOff)], [T, centreX(standing)]], t);
  // The centre of mass moves forward as the trunk tips forward: halve the range until the lean puts it on the path.
  let low = -0.5, high = 1.5;
  for (let k = 0; k < 50; k++) { const mid = (low + high) / 2; if (centreX({ ...legs, pelvis, trunk: mid }) < target) low = mid; else high = mid; }
  return { ...legs, pelvis, trunk: (low + high) / 2 };
}

/** Where the hips are standing. */
const standingHip = (body: SideBody): P2 => {
  const { shank, thigh } = body.segments;
  return add(add(body.ankle, mul(up(shank.restAngle), shank.length)), mul(up(thigh.restAngle), thigh.length));
};

interface Points { ankle: P2; knee: P2; hip: P2; lumbar: P2; shoulder: P2; centres: Record<SegmentName, P2> }
function pointsOf(body: SideBody, tilts: Tilts, feet = 0): Points {
  const s = body.segments, angle = (name: SegmentName) => s[name].restAngle + tilts[name];
  const centre = (name: SegmentName, lower: P2) => add(lower, add(mul(up(angle(name)), s[name].along), mul(forward(angle(name)), s[name].across)));
  const ankle: P2 = [body.ankle[0] + feet, body.ankle[1]], knee = add(ankle, mul(up(angle('shank')), s.shank.length));
  const hip = add(knee, mul(up(angle('thigh')), s.thigh.length)), lumbar = add(hip, mul(up(angle('pelvis')), s.pelvis.length));
  const shoulder = add(lumbar, mul(up(angle('trunk')), s.trunk.length));
  return { ankle, knee, hip, lumbar, shoulder, centres: { shank: centre('shank', ankle), thigh: centre('thigh', knee), pelvis: centre('pelvis', hip), trunk: centre('trunk', lumbar) } };
}

/** The feet's centre of mass, with them where the ankles are. */
const footCentre = (body: SideBody, points: Points): P2 => [body.foot.centre[0] + points.ankle[0] - body.ankle[0], body.foot.centre[1]];

/** The whole body's centre of mass, feet included. */
function centreOf(body: SideBody, points: Points): P2 {
  const s = body.segments, names: SegmentName[] = ['shank', 'thigh', 'pelvis', 'trunk'];
  const total = names.reduce((sum, name) => sum + s[name].massKg, body.foot.massKg);
  return mul(names.reduce((sum, name) => add(sum, mul(points.centres[name], s[name].massKg)), mul(footCentre(body, points), body.foot.massKg)), 1 / total);
}

/** A moment of a rise or a sit, with the joints' bends and the moments the joints make for it. Moments are for one leg,
 * extension positive (plantar flexion at the ankle); the low back's is the whole trunk's. */
export interface MoveSample {
  t: number;
  /** Bends past standing: knee and hip flexion, the low back's flexion, the ankle's dorsiflexion; and the trunk's tilt from
   * upright, which the chest unit reads. Radians. */
  knee: number; hip: number; lumbar: number; ankle: number; trunk: number;
  /** Their rates, rad/s; the trunk's is the chest unit's turn rate. */
  kneeRate: number; hipRate: number; lumbarRate: number; trunkRate: number;
  /** One leg's knee and hip extension moments and ankle plantar flexion moment, and the low back's extension moment, N·m. */
  kneeMoment: number; hipMoment: number; ankleMoment: number; lumbarMoment: number;
  /** What the seat carries and what the floor carries, N; where the floor's push is, m along the floor. */
  seat: number; floor: number; pressure: number;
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
  /** How far the feet have slid forward along the floor, m; where it is missing, they stay where they stand. */
  feet?: (t: number) => number;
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
    if (t < SIT_LEAN_S) { const lean = SIT_LEAN * jerk(t / SIT_LEAN_S); return { shank: 0, thigh: 0, pelvis: lean / 3, trunk: lean }; }
    const fade = 1 - jerk((t - SIT_LEAN_S) / SIT_FADE_S), down = standing.tilts(back(t));
    return { ...down, pelvis: down.pelvis + fade * SIT_LEAN / 3, trunk: down.trunk + fade * SIT_LEAN };
  };
  return { duration: SIT_LEAN_S + plan.duration * SIT_SLOW, tilts, seat: t => t < SIT_LEAN_S ? 0 : standing.seat(back(t)) };
}

/** From one set of tilts to another in a time, every segment by minimum jerk; seated at the end when `seats` says so, the
 * seat taking the load back over the last fifth. */
export function blendPath(body: SideBody, from: Tilts, to: Tilts, duration: number, seats: boolean): Path {
  const mix = (t: number, a: number, b: number) => a + (b - a) * jerk(t / duration);
  return {
    duration,
    tilts: t => ({ shank: mix(t, from.shank, to.shank), thigh: mix(t, from.thigh, to.thigh), pelvis: mix(t, from.pelvis, to.pelvis), trunk: mix(t, from.trunk, to.trunk) }),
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
  return { duration: still + duration, tilts: t => { const a = tip(t); return { shank: a, thigh: a, pelvis: a, trunk: a }; }, seat: () => 0 };
}

/** Standing still for a time. */
export const standPath = (duration: number): Path => ({ duration, tilts: () => ({ shank: 0, thigh: 0, pelvis: 0, trunk: 0 }), seat: () => 0 });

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
  const pose = (k: number) => {
    const mix = (a: number, b: number) => a + (b - a) * k;
    const knee = mix(seated.shank - seated.thigh, lounge.knee), hipBend = mix(seated.pelvis - seated.thigh, lounge.hip), lumbar = (1 - k) * (seated.trunk - seated.pelvis);
    // The hip's height rises as the thigh turns up from lying back, over every bend here: halve the range to find it.
    const heightAt = (t: number) => body.ankle[1] + shank.length * Math.cos(shank.restAngle + t + knee) + thigh.length * Math.cos(thigh.restAngle + t);
    let low = -110 * DEG, high = -20 * DEG;
    for (let i = 0; i < 50; i++) { const mid = (low + high) / 2; if (heightAt(mid) < hip[1]) low = mid; else high = mid; }
    const t = (low + high) / 2, tilts = { shank: t + knee, thigh: t, pelvis: t + hipBend, trunk: t + hipBend + lumbar };
    const reach = shank.length * Math.sin(shank.restAngle + tilts.shank) + thigh.length * Math.sin(thigh.restAngle + t);
    return { tilts, feet: hip[0] - body.ankle[0] - reach };
  };
  const share = (t: number) => t < move ? jerk(t / move) : t < move + hold ? 1 : 1 - jerk((t - move - hold) / move);
  return { duration: 2 * move + hold, tilts: t => pose(share(t)).tilts, seat: () => seatedLoad(body), feet: t => pose(share(t)).feet };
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
  const h = 1e-3;
  const tilt = (time: number) => path.tilts(Math.min(path.duration, Math.max(0, time)));
  const at = (time: number) => pointsOf(body, tilt(time), path.feet?.(Math.min(path.duration, Math.max(0, time))) ?? 0);
  const now = at(t), before = at(t - h), after = at(t + h);
  const tNow = tilt(t), tBefore = tilt(t - h), tAfter = tilt(t + h);
  const accel = (pick: (p: Points) => P2): P2 => mul(add(sub(pick(after), mul(pick(now), 2)), pick(before)), 1 / (h * h));
  const angular = (name: SegmentName) => (tAfter[name] - 2 * tNow[name] + tBefore[name]) / (h * h);
  const rate = (f: (x: Tilts) => number) => (f(tAfter) - f(tBefore)) / (2 * h);
  const s = body.segments, g: P2 = [0, -G];
  const seat = path.seat(t), seated = seat > 0;

  // Top down: each segment's lower joint carries what its own motion and weight need, and what the segment above puts on it.
  const trunkForce = mul(sub(accel(p => p.centres.trunk), g), s.trunk.massKg);
  const lumbarOnTrunk = s.trunk.inertia * angular('trunk') - cross(sub(now.lumbar, now.centres.trunk), trunkForce);
  const seatForce: P2 = [0, seat];
  const seatPoint: P2 = [now.hip[0], seatHeight];
  const hipForce = sub(add(mul(sub(accel(p => p.centres.pelvis), g), s.pelvis.massKg), trunkForce), seatForce);
  const hipOnPelvis = s.pelvis.inertia * angular('pelvis') + lumbarOnTrunk
    - cross(sub(now.lumbar, now.centres.pelvis), mul(trunkForce, -1)) - cross(sub(seatPoint, now.centres.pelvis), seatForce) - cross(sub(now.hip, now.centres.pelvis), hipForce);
  const kneeForce = add(mul(sub(accel(p => p.centres.thigh), g), s.thigh.massKg), hipForce);
  const kneeOnThigh = s.thigh.inertia * angular('thigh') + hipOnPelvis - cross(sub(now.hip, now.centres.thigh), mul(hipForce, -1)) - cross(sub(now.knee, now.centres.thigh), kneeForce);
  const ankleForce = add(mul(sub(accel(p => p.centres.shank), g), s.shank.massKg), kneeForce);
  const ankleOnShank = s.shank.inertia * angular('shank') + kneeOnThigh - cross(sub(now.knee, now.centres.shank), mul(kneeForce, -1)) - cross(sub(now.ankle, now.centres.shank), ankleForce);
  // The feet stand still: the floor carries what the ankles push down, and its push sits where it balances the ankles' moment.
  const floor = sub(ankleForce, mul(g, body.foot.massKg));
  const footWeight = cross(sub(footCentre(body, now), now.ankle), mul(g, body.foot.massKg));
  const pressure = now.ankle[0] + (-now.ankle[1] * floor[0] - ankleOnShank + footWeight) / floor[1];

  const com = centreOf(body, now);
  return {
    t, knee: tNow.shank - tNow.thigh, hip: tNow.pelvis - tNow.thigh, lumbar: tNow.trunk - tNow.pelvis, ankle: tNow.shank,
    trunk: s.trunk.restAngle + tNow.trunk,
    kneeRate: rate(x => x.shank - x.thigh), hipRate: rate(x => x.pelvis - x.thigh), lumbarRate: rate(x => x.trunk - x.pelvis), trunkRate: rate(x => x.trunk),
    // Both legs share the moment equally; the signs turn each into extension positive.
    kneeMoment: kneeOnThigh / 2, hipMoment: -hipOnPelvis / 2, ankleMoment: -ankleOnShank / 2, lumbarMoment: -lumbarOnTrunk,
    seat, floor: floor[1], pressure, seated, points: now, com, tilts: tNow,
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
  const legs = (s: 'L' | 'R') => ({ [`thigh.${s}`]: [0, tilts.thigh - tilts.pelvis, 0], [`shank.${s}`]: [0, tilts.shank - tilts.thigh, 0], [`foot.${s}`]: [0, -tilts.shank, 0] });
  // The mesh stands with its arms 40° out from its sides; turned in to 12° and a little forward, they hang as arms do.
  const arms = (s: 'L' | 'R', sign: number) => ({ [`upperarm.${s}`]: [-sign * 0.48, -0.25 - 0.4 * Math.max(0, tilts.trunk) , 0], [`forearm.${s}`]: [0, -0.5, 0] });
  return {
    move: [hip[0] * 1000 - rest[0], 0, hip[1] * 1000 - rest[2]],
    turns: {
      pelvis: [0, tilts.pelvis, 0],
      spine04: [0, 0.4 * bend, 0], spine03: [0, 0.35 * bend, 0], spine02: [0, 0.25 * bend, 0],
      ...legs('L'), ...legs('R'), ...arms('L', 1), ...arms('R', -1),
    } as BodyPose['turns'],
  };
}
