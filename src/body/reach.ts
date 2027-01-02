/* Whether a hand reaches a place on the person's own body, such as a stop button on what they wear: the arm's angles are
 * searched, within the range daily activities take, until the tip of the middle finger is as near the place as it comes,
 * the hand coming to it from the side it faces and the arm staying out of the rest of the body. The rest of the body
 * stays as it is posed, so the place moves with it. docs/lifelike-body.md, "Reaching a place on the body". */
import { FULL_BEND_DEG, SOURCES } from './activities';
import { closeHoles, inClearBox, insideBody, skinNearest, surfaceAt, type BodySurface } from './bodySurface';
import { GROUP_NAMES, poseBody, type BodySkin, type FittedBody } from './lifelike/body';
import { armJoints, poseAtJoints, skinOf, withArmPose, type ArmPose, type BodyPlace, type BodySide, type PosedBody, type Vec } from './lifelike/joints';
import { fitMeasured } from './lifelike/measured';

/** The upper arm comes this far across the body past straight ahead, degrees: daily activities take it 116° across from
 * out to the side (Namdari 2012). */
export const ACROSS_DEG = 26;
/** The angles searched, each between the least and most it may take, degrees. Flexion from 30° back to level forward and
 * abduction from hanging to level, inside the range of a healthy shoulder, and as far across the body as ACROSS_DEG with
 * the arm level forward, less the lower it hangs (`leastAbductionDeg`); the upper arm turned up to 102° inward, the most
 * daily activities take (Namdari 2012), or 90° outward; the elbow from straight to as far as it bends (Soucie 2011); the
 * forearm turned 50° either way (Morrey 1981); the wrist bent 54° toward the palm or 60° back, and 17° toward the thumb
 * or 40° toward the little finger, the most daily activities take (Ryu 1991). */
export const REACH_RANGE: Readonly<Record<keyof ArmPose, readonly [number, number]>> = {
  flexionDeg: [-30, 90], abductionDeg: [-ACROSS_DEG, 90], rotationDeg: [-90, 102], elbowDeg: [0, FULL_BEND_DEG],
  forearmDeg: [-50, 50], wristDeg: [-60, 54], deviationDeg: [-17, 40],
};
const RAD = Math.PI / 180;
/** The least abduction at a flexion, degrees: negative is across the body, as far as keeps the upper arm within the plane
 * ACROSS_DEG past straight ahead, so an arm hanging by the side is not brought across through the chest. */
export const leastAbductionDeg = (flexionDeg: number) => (flexionDeg > 0 ? -Math.atan(Math.tan(ACROSS_DEG * RAD) * Math.sin(flexionDeg * RAD)) / RAD : 0);
export const REACH_SOURCE = `The upper arm's turn up to 102° inward, and its reach up to ${ACROSS_DEG}° across the body from straight ahead, the ${90 + ACROSS_DEG}° of cross-body adduction daily activities take: ${SOURCES.namdari}; the elbow's bend up to ${FULL_BEND_DEG}°: ${SOURCES.soucie}; the forearm's turn 50° either way: ${SOURCES.morrey}; the wrist's bend and tilt: ${SOURCES.ryu}`;
/** The fingertip within this of the place counts as on it, mm: half the radius of a 40 mm button's head. */
export const ON_IT_MM = 10;
/** Rounding in the skin's distance, mm: a point of the arm this far inside the rest of the body is touching it, not in
 * it. The same as a worn part's against the skin (measure/arm/everyday.ts). */
export const TOUCHING_MM = 0.5;

export interface Reach {
  /** The arm's pose that comes nearest. */
  arm: ArmPose;
  /** How far the fingertip is from the place in that pose, mm. */
  missMm: number;
  /** How far the reaching arm, from the middle of the upper arm to the fingertips, is inside the rest of the body in that
   * pose, at the deepest of its skin's points, mm: 0 where it is clear of it, and where no skin was given to read. */
  inBodyMm: number;
  /** The fingertip on the place, the arm out of the rest of the body where its skin was given. */
  reaches: boolean;
  /** The body with the arm in that pose. */
  posed: PosedBody;
}

const SEARCHED: readonly (keyof ArmPose)[] = ['flexionDeg', 'abductionDeg', 'rotationDeg', 'elbowDeg', 'forearmDeg', 'wristDeg', 'deviationDeg'];
const SUFFIX = { left: 'L', right: 'R' } as const;
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a: Vec) => Math.hypot(a[0], a[1], a[2]);

/** A place to reach: where the fingertip goes, the way it faces (a unit vector away from the body), and a point on the
 * face of what it stands on, such as the panel a button's head stands out from, which the wrist stays in front of. */
export interface ReachPlace { at: Vec; facing: Vec; base: Vec }

/* ---- The rest of the body ---- */

/** Between the points the rest of the body is read at in the search, mm. Its skin's triangles are 10 to 30 mm across, so
 * its distance read at points this far apart and mixed between them follows the skin to a millimetre or two. */
const NODE_MM = 10;
/** Skin is looked for this far from such a point first, mm, and twice as far each time none is found inside the body:
 * further than a point mixed with one in the body can be from the skin. */
const NEAR_MM = 30;
/** The search holds the arm this far off the rest of the body, mm: the first, about what the mixed distance is commonly
 * out by, and then the second as well, where the first leaves the way the search likes best with no pose clear on the
 * skin itself. An arm held further off than it need be reaches less far: 1.5 mm more off the trunk takes 4 mm from a
 * short arm's reach across the body. */
const OFF_MM: readonly number[] = [0.5, 2];
/** This many of the arm's skin points, spread over it, are followed through the whole search. */
const FOLLOWED = 160;

/** `fitted`'s skin with only the points `ids` name, to pose them alone. */
function only(fitted: FittedBody, ids: Iterable<number>): FittedBody {
  const list = [...ids], rest = new Float32Array(list.length * 3), group = new Uint8Array(list.length * 4), weight = new Float32Array(list.length * 4);
  list.forEach((id, i) => {
    for (let axis = 0; axis < 3; axis++) rest[i * 3 + axis] = fitted.rest[id * 3 + axis]!;
    for (let k = 0; k < 4; k++) { group[i * 4 + k] = fitted.group[id * 4 + k]!; weight[i * 4 + k] = fitted.weight[id * 4 + k]!; }
  });
  return { ...fitted, vertexCount: list.length, rest, group, weight };
}

/** What one arm is kept out of as it reaches. `others` is the body's skin without that arm, closed at the shoulder, and
 * `rest` that skin in the pose. `ids` names the arm's points on the whole skin, from the middle of the upper arm to the
 * fingertips; `whole` is those points to pose alone and `spread` which of them are spread over the arm. `away` is how
 * far a point is from the rest's skin, negative inside it. */
interface Around {
  skin: BodySkin;
  others: BodySkin;
  rest: BodySurface;
  ids: readonly number[];
  whole: FittedBody;
  spread: readonly number[];
  away: (x: number, y: number, z: number) => number;
}

/** How far a point is from the skin, negative inside it, read at the nodes of a grid over the body the first time each is
 * asked about and mixed between the eight round the point. Far from the skin it reads NEAR_MM. */
function awayFrom(surface: BodySurface): Around['away'] {
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity], { positions } = surface;
  for (let i = 0; i < positions.length; i++) { low[i % 3] = Math.min(low[i % 3]!, positions[i]!); high[i % 3] = Math.max(high[i % 3]!, positions[i]!); }
  const [x0, y0, z0] = low.map(value => value - NODE_MM) as [number, number, number];
  const [nx, ny, nz] = [x0, y0, z0].map((value, axis) => Math.ceil((high[axis]! + NODE_MM - value) / NODE_MM) + 1) as [number, number, number];
  // Kept as exactly as it is first given: a node read again as a rounded figure would turn the same search another way.
  const values = new Float64Array(nx * ny * nz).fill(NaN);
  const node = (i: number, j: number, k: number): number => {
    const id = (i * ny + j) * nz + k, known = values[id]!;
    if (!Number.isNaN(known)) return known;
    const point: Vec = [x0 + i * NODE_MM, y0 + j * NODE_MM, z0 + k * NODE_MM];
    let near = skinNearest(surface, point, NEAR_MM);
    for (let within = NEAR_MM * 2; near.triangle < 0 && near.distanceMm < 0 && within <= NEAR_MM * 64; within *= 2) near = skinNearest(surface, point, within);
    return values[id] = near.distanceMm;
  };
  return (x, y, z) => {
    const u = (x - x0) / NODE_MM, v = (y - y0) / NODE_MM, w = (z - z0) / NODE_MM, i = Math.floor(u), j = Math.floor(v), k = Math.floor(w);
    if (i < 0 || j < 0 || k < 0 || i >= nx - 1 || j >= ny - 1 || k >= nz - 1) return NEAR_MM;
    const a = u - i, b = v - j, c = w - k;
    const near = (node(i, j, k) * (1 - a) + node(i + 1, j, k) * a) * (1 - b) + (node(i, j + 1, k) * (1 - a) + node(i + 1, j + 1, k) * a) * b;
    const far = (node(i, j, k + 1) * (1 - a) + node(i + 1, j, k + 1) * a) * (1 - b) + (node(i, j + 1, k + 1) * (1 - a) + node(i + 1, j + 1, k + 1) * a) * b;
    return near * (1 - c) + far * c;
  };
}

const around = new WeakMap<PosedBody, Partial<Record<BodySide, Around>>>();
/** The rest of `posed` round `side`'s arm, worked out once for a posed body: the reaches to several places on it share it. */
function aroundArm(skin: BodySkin, posed: PosedBody, side: BodySide): Around {
  const known = around.get(posed)?.[side];
  if (known?.skin === skin) return known;
  const s = SUFFIX[side], [upper, fore, hand] = [`upperarm.${s}`, `forearm.${s}`, `hand.${s}`].map(name => GROUP_NAMES.indexOf(name as typeof GROUP_NAMES[number]));
  const mostly = (vertex: number) => skin.groups[vertex * 4]!, ofArm = (vertex: number) => { const g = mostly(vertex); return g === upper || g === fore || g === hand; };
  const kept: number[] = [];
  for (let t = 0; t < skin.indices.length; t += 3) {
    const [a, b, c] = [skin.indices[t]!, skin.indices[t + 1]!, skin.indices[t + 2]!];
    if (!ofArm(a) && !ofArm(b) && !ofArm(c)) kept.push(a, b, c);
  }
  // The rest takes its points from the whole skin posed: fitMeasured keeps one fit a skeleton, by its triangles, so
  // posing the rest by its own triangles would fit the skin again, and again for the next to ask for the whole skin.
  const others = { ...skin, indices: closeHoles(Uint16Array.from(kept)) }, rest = surfaceAt(others, posed, skinOf(skin, posed)), fitted = fitMeasured(skin, posed.body);
  // The upper arm's skin joins the trunk's at the shoulder, so only its half by the elbow is told from the trunk.
  const { shoulder, elbow } = armJoints(posed, side), along = minus(elbow, shoulder), half = dot(along, along) / 2;
  const byElbow = (vertex: number) => dot(minus([rest.positions[vertex * 3]!, rest.positions[vertex * 3 + 1]!, rest.positions[vertex * 3 + 2]!], shoulder), along) >= half;
  const ids = Array.from({ length: skin.positions.length / 3 }, (_, vertex) => vertex).filter(vertex => mostly(vertex) === fore || mostly(vertex) === hand || (mostly(vertex) === upper && byElbow(vertex)));
  const step = Math.max(1, ids.length / FOLLOWED), spread = Array.from({ length: Math.min(FOLLOWED, ids.length) }, (_, i) => Math.floor(i * step));
  const made: Around = { skin, others, rest, ids, whole: only(fitted, ids), spread, away: awayFrom(rest) };
  around.set(posed, { ...around.get(posed), [side]: made });
  return made;
}

/** How far inside `rest` a point is, on the skin itself, mm: 0 outside it. */
function depthIn(rest: BodySurface, point: Vec): number {
  if (inClearBox(rest, point[0], point[1], point[2]) || !insideBody(rest, point)) return 0;
  let near = skinNearest(rest, point, NEAR_MM);
  for (let within = NEAR_MM * 2; near.triangle < 0 && within <= NEAR_MM * 64; within *= 2) near = skinNearest(rest, point, within);
  return -near.distanceMm;
}

/** How far into the rest of the body the deepest of the arm's points is in `posed`, on the skin itself and not mixed
 * between the grid's nodes: read on each point the grid leaves in doubt. 0 where all are clear. */
function deepestOnSkin(body: Around, posed: PosedBody): number {
  const out = new Float32Array(body.whole.vertexCount * 3);
  poseBody(body.whole, posed.frames, out, posed.twists);
  let deep = 0;
  for (let i = 0; i < out.length; i += 3) {
    // Mixed between nodes NODE_MM apart, a distance is out by less than that: further out, the point is clear.
    if (!inClearBox(body.rest, out[i]!, out[i + 1]!, out[i + 2]!) && body.away(out[i]!, out[i + 1]!, out[i + 2]!) <= NODE_MM) deep = Math.max(deep, depthIn(body.rest, [out[i]!, out[i + 1]!, out[i + 2]!]));
  }
  return deep;
}

/** The same depth with the rest of the body as `reached` poses it, where `body` has it as the search's starting pose
 * does. Every triangle of the rest is listed again for it, so it is read of a pose a reach may give and not of each the
 * search tries. */
function deepestAsReached(body: Around, reached: PosedBody): number {
  const positions = skinOf(body.skin, reached), rest = surfaceAt(body.others, reached, positions);
  return body.ids.reduce((deep, vertex) => Math.max(deep, depthIn(rest, [positions[vertex * 3]!, positions[vertex * 3 + 1]!, positions[vertex * 3 + 2]!])), 0);
}

/* ---- The search ---- */

/** Ways for the hand to come to the place that are tried: where the wrist is, spread over the half ball the place faces. */
const WAYS = 32;
/** How the ways are held out of the body, in turn: a millimetre into it counts as `intoBody` off the place, and the arm
 * is turned at most `turns` times. A way first passes a little through the body to come round it, then is held out of
 * it: an arm point by the elbow moves a tenth as far as the fingertip as the elbow bends, so the last weight is past ten. */
const HELD_OUT: readonly { intoBody: number; turns: number }[] = [{ intoBody: 1, turns: 8 }, { intoBody: 4, turns: 8 }, { intoBody: 16, turns: 16 }];
/** At the last weight the nearest this many ways go on, each joined by the whole arm's points nearest the body, at most
 * JOINING at a time and ROUNDS times over, and settled again each time. */
const KEPT = 8;
const JOINING = 16;
const ROUNDS = 5;
/** The arm is turned at most this many times to bring the wrist to a way's place, before the body counts. */
const TURNS = 16;
/** Each degree an angle moves from where the arm was counts as this many mm off the place: enough to take the pose that
 * moves the arm least of those as near, and little beside the place itself, an angle moved 50° counting as 1 mm off it. */
const HELD = 0.02;
/** Each angle is tried this far on to read how the pose changes with it, degrees: far enough to feel the body ahead of
 * the arm while a way round it is found. */
const SLOPE_DEG = 0.5;
/** Each way that is kept is then finished: settled FINISHES times with each angle tried only FINE_DEG on, degrees. Half a
 * degree moves the hand 5 mm, so a slope read over it takes the arm to be touching the body from that far off, and the
 * search stops short of where the arm comes: by up to 6 mm of reach on the simulated arms, enough to read a strap as
 * missed that the hand reaches. */
const FINE_DEG = 0.02;
const FINISHES = 2;
/** A way is finished this much nearer the body than the search held it, mm, and where that puts it in the skin itself,
 * as far off as it was held: the hold is what the mixed distance is commonly out by, so the arm it leaves is commonly
 * that far off skin it could touch, and reaches less far for it. */
const NEARER_MM = 0.5;
/** A finished way still short of the place is loosened and finished again, LOOSENINGS times: held out of the body LOOSE
 * times over, a quarter as firmly as the last weight, with each angle tried LOOSE_DEG on, it sinks a little into the body
 * and slides on toward the place, past where the skin's points stopped it. An arm lying against the body has many poses
 * that no small move betters: reaching across to the far upper arm, the search from 72 starting poses ended 9.2 to
 * 12.1 mm from a strap without this, either side of ON_IT_MM, and 8.7 to 9.8 mm from it with it. */
const LOOSENINGS = 2;
const LOOSE = 4;
const LOOSE_DEG = 0.1;
/** A fingertip within this of the place has come to it, mm: such a way is not loosened. */
const THERE_MM = 0.5;
/** The trunk's skin by the shoulder moves with the upper arm, so a pose clear of the rest of the body as the search began
 * can be in it as the pose leaves it, by 1.7 mm on the simulated arms. The search is then made again against the rest as
 * that pose leaves it, at most this many times: the two cuff strap reaches that need it there, started from 72 poses of
 * the arm each, were searched once more from 141 starts and twice more from the other 3, and each ended clear. */
const SEARCHED_AGAIN = 2;
/** After the last search the nearest this many poses are read with the rest of the body as each leaves it. */
const READ_AGAIN = 8;
/** The parts a pose is short by before its angles' moves: the fingertip's three, the wrist behind the base, and the three
 * of the wrist off where a way puts it. */
const FIRST = 7;

/** Two unit vectors square to `facing` and to each other. */
function sidesOf(facing: Vec): [Vec, Vec] {
  const other: Vec = Math.abs(facing[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], side = cross(other, facing), size = length(side), across: Vec = [side[0] / size, side[1] / size, side[2] / size];
  return [across, cross(facing, across)];
}

/** Solves `a` x = `b` in place by elimination, `b` becoming x: `a` is symmetric and positive, its diagonal damped. */
function solve(a: number[][], b: number[]): void {
  const n = b.length;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const share = a[j]![i]! / a[i]![i]!;
      for (let k = i; k < n; k++) a[j]![k]! -= share * a[i]![k]!;
      b[j]! -= share * b[i]!;
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    for (let k = i + 1; k < n; k++) b[i]! -= a[i]![k]! * b[k]!;
    b[i]! /= a[i]![i]!;
  }
}

/**
 * How near `side`'s fingertip comes to the place, with the rest of `posed` as it is and the body placed by `at` as it was.
 * A wrist behind the base would mean the hand came through what the place is on, so it counts against a pose by how far
 * behind it is; and the arm inside the rest of the body, the trunk or the other arm, is a pose a person cannot take, so
 * it counts against a pose by how far in it is. A caller with no skin to give passes null: nothing then keeps the arm out
 * of the body, and the reach says only how near the fingertip comes.
 */
export function reachFor(skin: BodySkin | null, posed: PosedBody, side: BodySide, where: ReachPlace, at: BodyPlace, from: ArmPose = posed.joints.arms[side]): Reach {
  return search(skin, posed, side, where, at, from, SEARCHED_AGAIN);
}

/** The reach, searching `again` times more where the pose taken is in the rest of the body as that pose leaves it. */
function search(skin: BodySkin | null, posed: PosedBody, side: BodySide, where: ReachPlace, at: BodyPlace, from: ArmPose, again: number): Reach {
  const { at: place, facing, base } = where, body = skin ? aroundArm(skin, posed, side) : null, count = SEARCHED.length;
  const least = (arm: ArmPose, key: keyof ArmPose) => (key === 'abductionDeg' ? Math.max(REACH_RANGE[key][0], leastAbductionDeg(arm.flexionDeg)) : REACH_RANGE[key][0]);
  const inRange = (arm: ArmPose): ArmPose => {
    const held = { ...arm };
    for (const key of SEARCHED) held[key] = Math.min(REACH_RANGE[key][1], Math.max(REACH_RANGE[key][0], held[key]));
    held.abductionDeg = Math.max(held.abductionDeg, leastAbductionDeg(held.flexionDeg));
    return held;
  };
  // What a pose is short by, each part in mm, for the search to bring the sum of their squares down: the fingertip off
  // the place, the wrist behind the base, the wrist off `wristAt` where a way puts it, each angle's move from `from`, and
  // each of `points` short of `offMm` off the rest of the body, `intoBody` times over. Returns that sum without the
  // moves, which only choose between poses as near.
  const shortBy = (arm: ArmPose, wristAt: Vec | null, intoBody: number, offMm: number, points: FittedBody | null, skinAt: Float32Array, into: Float64Array): number => {
    const tried = withArmPose(posed, side, arm), joints = armJoints(tried, side), off = minus(joints.fingertip, place), wristOff: Vec = wristAt ? minus(joints.wrist, wristAt) : [0, 0, 0];
    into[0] = off[0]; into[1] = off[1]; into[2] = off[2]; into[3] = Math.max(0, -dot(minus(joints.wrist, base), facing));
    into[4] = wristOff[0]; into[5] = wristOff[1]; into[6] = wristOff[2];
    let sum = dot(off, off) + into[3]! * into[3]! + dot(wristOff, wristOff);
    SEARCHED.forEach((key, k) => { into[FIRST + k] = HELD * (arm[key] - from[key]); });
    if (!intoBody || !body || !points) return sum;
    poseBody(points, tried.frames, skinAt, tried.twists);
    for (let i = 0, p = 0; p < skinAt.length; i++, p += 3) {
      const x = skinAt[p]!, y = skinAt[p + 1]!, z = skinAt[p + 2]!, short = inClearBox(body.rest, x, y, z) ? 0 : Math.max(0, offMm - body.away(x, y, z)) * intoBody;
      into[FIRST + count + i] = short; sum += short * short;
    }
    return sum;
  };
  // Damped least squares (Levenberg-Marquardt), the slopes read by trying each angle `slopeDeg` on: unlike one angle
  // tried at a time, it turns several together, which is what sliding a hand along the skin takes.
  const settle = (start: ArmPose, wristAt: Vec | null, intoBody: number, offMm: number, turns: number, points: FittedBody | null, slopeDeg = SLOPE_DEG): { arm: ArmPose; left: number } => {
    const followed = intoBody && points ? points.vertexCount : 0, size = FIRST + count + followed, skinAt = new Float32Array(followed * 3);
    const now = new Float64Array(size), tried = new Float64Array(size), slopes = SEARCHED.map(() => new Float64Array(size));
    const total = (parts: Float64Array) => parts.reduce((sum, part) => sum + part * part, 0);
    let arm = inRange(start), left = shortBy(arm, wristAt, intoBody, offMm, points, skinAt, now), all = total(now), damping = 0.01;
    for (let turn = 0; turn < turns; turn++) {
      SEARCHED.forEach((key, k) => {
        const by = arm[key] + slopeDeg <= REACH_RANGE[key][1] ? slopeDeg : -slopeDeg, slope = slopes[k]!;
        shortBy(inRange({ ...arm, [key]: arm[key] + by }), wristAt, intoBody, offMm, points, skinAt, tried);
        for (let i = 0; i < size; i++) slope[i] = (tried[i]! - now[i]!) / by;
      });
      const down = slopes.map(slope => { let sum = 0; for (let i = 0; i < size; i++) sum += slope[i]! * now[i]!; return sum; });
      // An angle at the end of its range that the slope would push further stays where it is.
      const free = SEARCHED.map((key, k) => !(arm[key] <= least(arm, key) && down[k]! > 0) && !(arm[key] >= REACH_RANGE[key][1] && down[k]! < 0));
      const square = slopes.map(a => slopes.map(b => { let sum = 0; for (let i = 0; i < size; i++) sum += a[i]! * b[i]!; return sum; }));
      let gained = 0;
      for (let attempt = 0; attempt < 8 && !gained; attempt++) {
        const a = square.map((row, j) => row.map((value, k) => (!free[j] || !free[k] ? (j === k ? 1 : 0) : j === k ? value * (1 + damping) + 1e-9 : value)));
        const step = down.map((value, k) => (free[k] ? -value : 0));
        solve(a, step);
        const next = inRange(SEARCHED.reduce((to, key, k) => ({ ...to, [key]: arm[key] + step[k]! }), arm));
        const nextLeft = shortBy(next, wristAt, intoBody, offMm, points, skinAt, tried), nextAll = total(tried);
        if (nextAll < all - 1e-9) { gained = all - nextAll; arm = next; left = nextLeft; all = nextAll; now.set(tried); damping = Math.max(damping / 3, 1e-6); } else damping *= 4;
      }
      if (gained < 1e-4) break;
    }
    return { arm, left };
  };
  // The hand does not bend, so with the fingertip on the place the wrist is on a ball round it. The wrist is tried at
  // points spread over the half of that ball the place faces, each a way for the hand to come to the place: the arm is
  // first brought to each without the body, from the arm as it is and from an arm bent across the body, then each is
  // held out of the body. A search from a few arm poses alone settles against the body short of the place.
  const first = armJoints(posed, side), handMm = length(minus(first.fingertip, first.wrist)), [across, up] = sidesOf(facing), golden = Math.PI * (3 - Math.sqrt(5));
  const ways = Array.from({ length: WAYS }, (_, i): Vec => {
    const rise = 1 - (i + 0.5) / WAYS, flat = Math.sqrt(1 - rise * rise), a = flat * Math.cos(i * golden), b = flat * Math.sin(i * golden);
    return [0, 1, 2].map(axis => place[axis]! + handMm * (facing[axis]! * rise + across[axis]! * a + up[axis]! * b)) as [number, number, number];
  });
  const bent: ArmPose[] = [from, { ...from, flexionDeg: 45, abductionDeg: 0, rotationDeg: 90, elbowDeg: 100, forearmDeg: -50, wristDeg: 30 }];
  const nearer = (a: { left: number }, b: { left: number }) => a.left - b.left;
  const towards = ways.map(wristAt => bent.map(start => settle(start, wristAt, 0, 0, TURNS, null)).sort(nearer)[0]!);
  /** `arm` read as a reach: `shortMm` is how far the fingertip is off the place and the wrist behind the base, together. */
  const read = (arm: ArmPose, deep: (reached: PosedBody) => number): { reach: Reach; shortMm: number } => {
    const reached = poseAtJoints(posed.body, { ...posed.joints, arms: { ...posed.joints.arms, [side]: arm } }, at), joints = armJoints(reached, side);
    const missMm = length(minus(joints.fingertip, place)), inBodyMm = deep(reached);
    const reach: Reach = { arm, missMm, inBodyMm, reaches: missMm <= ON_IT_MM && inBodyMm <= TOUCHING_MM, posed: reached };
    return { reach, shortMm: Math.hypot(missMm, Math.max(0, -dot(minus(joints.wrist, base), facing))) };
  };
  if (!body) return towards.map(one => read(settle(one.arm, null, 0, 0, TURNS, null).arm, () => 0)).sort((a, b) => a.shortMm - b.shortMm)[0]!.reach;
  const spread = only(body.whole, body.spread);
  // A spread of the arm's skin points is followed; the deepest of the whole arm's other points that a pose brings to the
  // body join it for that pose, so it is held out of the body on every point without every point being followed.
  const every = new Float32Array(body.whole.vertexCount * 3), last = HELD_OUT[HELD_OUT.length - 1]!;
  const touching = (arm: ArmPose, has: ReadonlySet<number>, offMm: number): number[] => {
    const tried = withArmPose(posed, side, arm), touch: { point: number; away: number }[] = [];
    poseBody(body.whole, tried.frames, every, tried.twists);
    for (let i = 0, p = 0; p < every.length; i++, p += 3) {
      if (has.has(i) || inClearBox(body.rest, every[p]!, every[p + 1]!, every[p + 2]!)) continue;
      const away = body.away(every[p]!, every[p + 1]!, every[p + 2]!);
      if (away < offMm - TOUCHING_MM) touch.push({ point: i, away });
    }
    return touch.sort((a, b) => a.away - b.away).slice(0, JOINING).map(one => one.point);
  };
  const clear = (pose: { reach: Reach }) => pose.reach.inBodyMm <= TOUCHING_MM;
  /** The ways held `offMm` off the rest of the body, each read on the skin itself as the search left it, finished, and
   * loosened and finished again: the way the search likes best first, and of each way's poses those clear on the skin
   * itself first, the nearest of them leading. */
  const heldOff = (offMm: number): { reach: Reach; shortMm: number }[] => {
    let found = towards;
    for (const { intoBody, turns } of HELD_OUT.slice(0, -1)) found = found.map(one => settle(one.arm, null, intoBody, offMm, turns, spread));
    let held = found.map(one => ({ ...one, followed: new Set(body.spread), joined: true }));
    for (let round = 0; round < ROUNDS && held.some(one => one.joined); round++) {
      held = held.map(one => {
        const more = touching(one.arm, one.followed, offMm);
        if (round && !more.length) return { ...one, joined: false };
        const followed = new Set([...one.followed, ...more]);
        return { ...settle(one.arm, null, last.intoBody, offMm, last.turns, only(body.whole, followed)), followed, joined: true };
      }).sort(nearer).slice(0, KEPT);
    }
    const onSkin = (arm: ArmPose) => read(arm, reached => deepestOnSkin(body, reached));
    const finished = (start: ArmPose, followed: ReadonlySet<number>, off: number) => {
      let arm = start, all = followed;
      for (let finish = 0; finish < FINISHES; finish++) {
        all = new Set([...all, ...touching(arm, all, offMm)]);
        arm = settle(arm, null, last.intoBody, off, last.turns, only(body.whole, all), FINE_DEG).arm;
      }
      return onSkin(arm);
    };
    const nearest = (start: ArmPose, followed: ReadonlySet<number>) => {
      const near = finished(start, followed, offMm - NEARER_MM);
      return clear(near) ? near : finished(start, followed, offMm);
    };
    return held.flatMap(one => {
      const points = only(body.whole, one.followed);
      let now = nearest(one.arm, one.followed);
      const poses = [now, onSkin(one.arm)];
      for (let loosening = 0; loosening < LOOSENINGS && now.shortMm > THERE_MM; loosening++) {
        now = nearest(settle(now.reach.arm, null, LOOSE, offMm - NEARER_MM, last.turns, points, LOOSE_DEG).arm, one.followed);
        poses.push(now);
      }
      return poses.sort((a, b) => Number(clear(b)) - Number(clear(a)) || a.shortMm - b.shortMm);
    });
  };
  // The search reads the rest of the body mixed between a grid's nodes, so a pose it settles on can be a little in the
  // skin itself. Held the least off, the nearest pose that is clear on the skin itself is taken; where the way the search
  // likes best has no pose that is clear, the ways are held further off as well, and the nearest clear pose of both is taken.
  let poses = heldOff(OFF_MM[0]!);
  if (!clear(poses[0]!)) for (const offMm of OFF_MM.slice(1)) poses = [...heldOff(offMm), ...poses];
  const nearest = poses.filter(clear).sort((a, b) => a.shortMm - b.shortMm);
  if (!nearest.length) return poses[0]!.reach;
  // The pose taken is read against the rest as that pose leaves it, and where it is in the rest that way the search is
  // made again from it (SEARCHED_AGAIN). After the last such search the nearest few poses are read that way, and with
  // none clear the nearest is the reach, in the body by what it reads.
  const asReached = ({ reach }: { reach: Reach }): Reach => {
    const inBodyMm = Math.max(reach.inBodyMm, deepestAsReached(body, reach.posed));
    return { ...reach, inBodyMm, reaches: reach.missMm <= ON_IT_MM && inBodyMm <= TOUCHING_MM };
  };
  const taken = asReached(nearest[0]!);
  if (taken.inBodyMm <= TOUCHING_MM) return taken;
  if (again > 0) return search(skin, taken.posed, side, where, at, from, again - 1);
  for (const pose of nearest.slice(1, READ_AGAIN)) {
    const read = asReached(pose);
    if (read.inBodyMm <= TOUCHING_MM) return read;
  }
  return taken;
}
