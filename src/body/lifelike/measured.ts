/* The lifelike body fitted to a person whose standing height and arm are known and whose weight is not: the fit a device
 * worn on the arm is drawn and checked on. body.ts fits the same mesh to a height and a weight; here each group is
 * stretched along its own middle line and across it instead, so the joints stand where the standard proportions put them
 * (src/body/proportions.ts), which is where an arm's layout is drawn from, and each arm is as long and as big round as the
 * arm measured or simulated for the design. It is a simulated person sized from published averages and one arm's sizes,
 * not anybody's measured body. docs/lifelike-body.md says how the two fits differ.
 *
 * The result is body.ts's fitted body, standing in the mesh's own pose in its frame, so it is posed and drawn by the same
 * functions; joints.ts poses it by the angles at its joints. body.ts's sections, reaches and segment masses (sectionOf,
 * reachOf, massOf) are worked out for its own fit, one scale and one girth for the whole body, and do not hold for this
 * one. */
import { HEIGHT_OF, LENGTH_OF } from '../proportions';
import { BODY, GROUP_NAMES, type BodySkeleton, type BodySkin, type FittedBody, type GroupName, type Side, type Vec3 } from './body';

/** The forearm at a place along it, from the wrist crease toward the elbow: how big round it is there, and how wide across
 * it from the thumb's side to the little finger's, palm down. */
export interface ForearmSection { atMm: number; girthMm: number; widthMm: number }

/** One arm's sizes: the lengths shoulder joint to elbow, elbow to wrist and wrist crease to the middle fingertip, and how
 * big round the upper arm and forearm are at their thickest and how broad the hand is across the knuckles. A girth or
 * breadth left out keeps the mesh's own, scaled with the height. With `forearmSections`, the forearm's girths and widths at
 * places along it from the wrist up, the forearm is stretched across place by place to meet each of them; where none can
 * be read on it, its thickest girth alone stretches it. */
export interface ArmSize {
  upperArmMm: number; forearmMm: number; handMm: number;
  upperArmGirthMm?: number; forearmGirthMm?: number; handBreadthMm?: number;
  forearmSections?: readonly ForearmSection[];
}
/** A person to fit the body to: their standing height and their arm. Both arms are taken to be the same. */
export interface PersonSize { heightMm: number; arm: ArmSize }

/** The arm the standard proportions give a standing height. */
export const proportionalArm = (heightMm: number): ArmSize => ({
  upperArmMm: LENGTH_OF.upperArm * heightMm, forearmMm: LENGTH_OF.forearm * heightMm, handMm: LENGTH_OF.hand * heightMm,
});

/** The body's joints at a person's height and arm, without its skin: what skeletonOf is for a height and a weight. */
export interface MeasuredSkeleton extends BodySkeleton {
  size: PersonSize;
  /** For each group, in GROUP_NAMES' order, what a millimetre of the mesh along the group's middle line becomes, and a
   * millimetre across it. A forearm fitted to its sections along it (`ArmSize.forearmSections`) is stretched across by
   * different amounts along it and around it, which only the skin's fit works out (fitMeasured); its `across` is where that
   * starts. */
  along: number[]; across: number[];
  /** Where the fit leaves the top of the head, the lowest point of each sole and the far end of each middle finger. */
  crown: Vec3; soles: Record<Side, Vec3>; fingertips: Record<Side, Vec3>;
}

const SIDES: readonly Side[] = ['L', 'R'];
const index = new Map(GROUP_NAMES.map((name, i) => [name, i]));
const indexOf = (name: GroupName) => index.get(name)!;
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lengthOf = (a: Vec3) => Math.hypot(a[0], a[1], a[2]);

/** Each group's middle line in the mesh, as a direction: from its joint to its far end, and for a hand to the far end of
 * the middle finger, which is the line a hand's length is measured along. */
const LINES: Vec3[] = BODY.groups.map(group => {
  const side = group.name.startsWith('hand') ? group.name.slice(-1) as Side : null;
  const line = sub(side ? BODY.arms[side].fingertip : group.tip, group.pivot), length = lengthOf(line);
  return [line[0] / length, line[1] / length, line[2] / length];
});
const spanOf = (name: GroupName) => { const group = BODY.groups[indexOf(name)]!; return lengthOf(sub(group.tip, group.pivot)); };

/** An offset from group g's joint in the mesh, as the fit stretches it. */
function stretched(g: number, offset: Vec3, along: readonly number[], across: readonly number[]): Vec3 {
  const line = LINES[g]!, extra = (along[g]! - across[g]!) * dot(offset, line);
  return [across[g]! * offset[0] + extra * line[0], across[g]! * offset[1] + extra * line[1], across[g]! * offset[2] + extra * line[2]];
}
/** Where each group's joint stands at the given stretches, in the mesh's own pose, the pelvis's joint left where the mesh
 * has it: each joint is carried by the group it hangs from. */
function standingJoints(along: readonly number[], across: readonly number[]): Vec3[] {
  const at: Vec3[] = [];
  BODY.groups.forEach(group => {
    const p = group.parent === null ? -1 : indexOf(group.parent);
    at.push(p < 0 ? group.pivot : add(at[p]!, stretched(p, sub(group.pivot, BODY.groups[p]!.pivot), along, across)));
  });
  return at;
}
/** The factor that makes `measure(factor)` equal `target`, for a measure that grows in step with the factor. */
function solveLinear(measure: (factor: number) => number, target: number): number {
  const at0 = measure(0), at1 = measure(1);
  return (target - at0) / (at1 - at0);
}

/** The groups between the hips and the shoulders, which share the trunk's stretch. */
const TRUNK: readonly GroupName[] = ['pelvis', 'spine04', 'spine03', 'spine02', 'chest'];

/**
 * The body's joints for a person. The whole mesh is first scaled to the standing height. Then, so that the joints are
 * where the standard proportions put them once the person stands straight: the thighs and shanks are stretched so the
 * hips and knees are at their heights over the feet; the trunk so the shoulder joints are at the shoulder's height; the
 * neck so the top of the head is at the standing height. The head, the feet and the trunk's breadth keep the mesh's own
 * shape. Each arm's three segments are stretched along to the arm's lengths and across to its girths.
 *
 * The weight is the mesh's own build at this height: nothing here is fitted to a weight, and the arm's girth is not
 * weighed.
 */
export function measuredSkeleton(size: PersonSize): MeasuredSkeleton {
  const { heightMm: H, arm } = size, s = H / BODY.heightMm;
  const along = GROUP_NAMES.map(() => s), across = GROUP_NAMES.map(() => s);
  for (const side of SIDES) {
    const mesh = BODY.arms[side], [upper, fore, hand] = [indexOf(`upperarm.${side}`), indexOf(`forearm.${side}`), indexOf(`hand.${side}`)];
    along[upper] = arm.upperArmMm / spanOf(`upperarm.${side}`);
    across[upper] = arm.upperArmGirthMm === undefined ? s : arm.upperArmGirthMm / mesh.upperArmGirthMm;
    along[fore] = arm.forearmMm / spanOf(`forearm.${side}`);
    across[fore] = arm.forearmGirthMm === undefined ? s : arm.forearmGirthMm / mesh.forearmGirthMm;
    along[hand] = arm.handMm / mesh.handLengthMm;
    across[hand] = arm.handBreadthMm === undefined ? s : arm.handBreadthMm / mesh.handBreadthMm;
    // The legs, from the foot up. The foot keeps its shape, so the ankle stands at the foot's own height.
    const ankleAboveSole = s * (BODY.groups[indexOf(`foot.${side}`)]!.pivot[2] - BODY.soles[side][2]);
    along[indexOf(`thigh.${side}`)] = (HEIGHT_OF.hip - HEIGHT_OF.knee) * H / spanOf(`thigh.${side}`);
    along[indexOf(`shank.${side}`)] = (HEIGHT_OF.knee * H - ankleAboveSole) / spanOf(`shank.${side}`);
  }
  const trunk = TRUNK.map(indexOf), [shoulder, hip, neck, head] = [indexOf('upperarm.L'), indexOf('thigh.L'), indexOf('neck'), indexOf('head')];
  const withFactor = (ids: readonly number[], factor: number) => { const next = [...along]; for (const id of ids) next[id] = factor; return next; };
  const torso = solveLinear(factor => { const at = standingJoints(withFactor(trunk, factor), across); return at[shoulder]![2] - at[hip]![2]; }, (HEIGHT_OF.shoulder - HEIGHT_OF.hip) * H);
  for (const id of trunk) along[id] = torso;
  const crownFrom = sub(BODY.crown, BODY.groups[head]!.pivot);
  along[neck] = solveLinear(factor => {
    const next = withFactor([neck], factor), at = standingJoints(next, across);
    return at[head]![2] + stretched(head, crownFrom, next, across)[2] - at[shoulder]![2];
  }, (1 - HEIGHT_OF.shoulder) * H);

  const joints = standingJoints(along, across);
  const carried = (name: GroupName, point: Vec3) => { const g = indexOf(name); return add(joints[g]!, stretched(g, sub(point, BODY.groups[g]!.pivot), along, across)); };
  const soles = { L: carried('foot.L', BODY.soles.L), R: carried('foot.R', BODY.soles.R) };
  // Into the body's frame, as body.ts keeps it: the floor under the lower sole, the ankles' middle at x = 0.
  const move: Vec3 = [-(joints[indexOf('foot.L')]![0] + joints[indexOf('foot.R')]![0]) / 2, 0, -Math.min(soles.L[2], soles.R[2])];
  const pivots = {} as Record<GroupName, Vec3>, tips = {} as Record<GroupName, Vec3>;
  GROUP_NAMES.forEach((name, g) => {
    pivots[name] = add(joints[g]!, move);
    tips[name] = add(carried(name, BODY.groups[g]!.tip), move);
  });
  return {
    heightMm: H, massKg: BODY.massKg * s ** 3, scale: s, girth: 1, pivots, tips, size, along, across,
    crown: add(carried('head', BODY.crown), move), soles: { L: add(soles.L, move), R: add(soles.R, move) },
    fingertips: { L: add(carried('hand.L', BODY.arms.L.fingertip), move), R: add(carried('hand.R', BODY.arms.R.fingertip), move) },
  };
}

const fittedTo = new WeakMap<MeasuredSkeleton, FittedBody>();
/** The forearms' stretch across, place by place along them, by the skin and the size it was worked out for, the last
 * STRETCHES_KEPT sizes given forearm sections: a person is posed on a skeleton made afresh from their size each time the
 * design changes, and working the stretch out takes far longer than placing the skin. */
const stretchesFor = new WeakMap<BodySkin, Map<string, Map<number, AcrossAlong>>>();
const STRETCHES_KEPT = 8;

/** At most this far apart, in mm of the mesh's forearm, are the places a forearm fitted to its sections is read and
 * stretched across at, evenly from the elbow to the wrist. The rows of points round the forearm's skin are 2 to 18 mm apart
 * along it, so most rows are stretched by places of their own, and a place no row lies near takes the stretch either side
 * of it (BEND_WEIGHT). */
const FOREARM_STEP_MM = 5;
/** The stretch is worked out again from what the skin then reads until it is within this share of every girth and width
 * given, or a pass makes what is missed (costOf) less than LEAST_GAIN of it smaller, or it has been worked out MOST_PASSES
 * times. A pass whose step would miss by more takes half the step instead, at most HALVINGS times, and is the last if
 * that does not help either. A cut through the skin's triangles reads the stretch of the rows either side of it, and near
 * the elbow and the wrist the upper arm and the hand move part of the forearm's skin, so one pass does not land on the
 * sections. */
const CLOSE_SHARE = 0.001;
const LEAST_GAIN = 0.01;
const MOST_PASSES = 6;
const HALVINGS = 3;
/** How much the sections past the first and the last given count, against those given, where both cannot be met: a cut
 * between two rows of points reads both rows, so a section given there can need the row past it bigger than the mesh's
 * shape would make it. At 0.3 the sample arms' forearms are within 0.9% of each girth given, and arm 24's, given only from
 * 60 to 150 mm from the wrist, within 1.1% of the biggest past them; held firmer, the girths given are missed by more. */
const HELD_WEIGHT = 0.3;
/** How much a bend in either stretch along the forearm counts, as its change in natural log from one place to the next and
 * on to the one after, against a girth or width missed by the same share: enough that a place with no row of points near
 * it, whose stretch moves nothing, takes the stretch either side of it rather than any at all, and little enough that the
 * sections are still met. */
const BEND_WEIGHT = 0.01;
/** A cut of the forearm's skin goes all the way round it when it has points in every one of this many equal turns about
 * the forearm's middle line. Close to the elbow a cut square to the forearm leaves the forearm's skin for the upper arm's,
 * whose girth it does not read. */
const ROUND_PARTS = 12;
/** The nudge, in natural log of a stretch at one place, by which how the sections change with it is read. */
const NUDGE = 1e-3;

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unitOf = (a: Vec3): Vec3 => { const n = lengthOf(a); return [a[0] / n, a[1] / n, a[2] / n]; };
const scaled = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];

/** The perimeter of the convex hull round points in a plane: what a tape round them follows. */
function aroundHull(points: [number, number][]): number {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => {
    const chain: [number, number][] = [];
    for (const p of list) {
      while (chain.length >= 2 && turn(chain[chain.length - 2]!, chain[chain.length - 1]!, p) <= 0) chain.pop();
      chain.push(p);
    }
    return chain.slice(0, -1);
  };
  const hull = [...half(sorted), ...half(sorted.reverse())];
  return hull.reduce((sum, p, i) => { const q = hull[(i + 1) % hull.length]!; return sum + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);
}

/** `x` for `A x = b`, by elimination with the largest pivot in each column. */
function solve(A: number[][], b: number[]): number[] {
  const n = b.length, m = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[p]![c]!)) p = r;
    [m[c], m[p]] = [m[p]!, m[c]!];
    for (let r = c + 1; r < n; r++) {
      const f = m[r]![c]! / m[c]![c]!;
      for (let k = c; k <= n; k++) m[r]![k]! -= f * m[c]![k]!;
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = m[r]![n]!;
    for (let k = r + 1; k < n; k++) sum -= m[r]![k]! * x[k]!;
    x[r] = sum / m[r]![r]!;
  }
  return x;
}

/** The section asked for at `atMm` from the wrist crease, read straight between the two places given either side of it, or
 * on straight from the two nearest past the first or the last. */
function sectionAt(sections: readonly ForearmSection[], atMm: number): { girthMm: number; widthMm: number } {
  let k = 0;
  while (k + 2 < sections.length && sections[k + 1]!.atMm < atMm) k++;
  const a = sections[k]!, b = sections[k + 1] ?? a, span = b.atMm - a.atMm, share = span > 0 ? (atMm - a.atMm) / span : 0;
  return { girthMm: a.girthMm + (b.girthMm - a.girthMm) * share, widthMm: a.widthMm + (b.widthMm - a.widthMm) * share };
}

/**
 * How a forearm fitted to its sections is stretched across, by how far along it a point of the mesh is. At each place, a
 * millimetre of the mesh from the elbow along its middle line, its stretch across the forearm (`width`) and from the palm
 * to the back of the hand (`depth`), as the forearm lies palm down. Palm down, the pose turns the forearm's skin about its
 * middle line by `turn`, none of it at the elbow and all of it at the wrist; so the way across it at a place, `wide` at the
 * wrist, is in the mesh `wide` turned about the line by the share of `turn` the skin there is not turned. The widths are
 * met palm down only, as the sections are given: turned otherwise, the skin near the elbow turns less than at the wrist, as
 * a forearm's does, so there its widest way across is no longer from the thumb's side to the little finger's.
 */
interface AcrossAlong { atMm: number[]; width: number[]; depth: number[]; span: number; wide: Vec3; turn: number }
const between = (atMm: readonly number[], values: readonly number[], t: number): number => {
  const last = atMm.length - 1;
  if (t <= atMm[0]!) return values[0]!;
  if (t >= atMm[last]!) return values[last]!;
  let k = 0;
  while (atMm[k + 1]! < t) k++;
  return values[k]! + (values[k + 1]! - values[k]!) * (t - atMm[k]!) / (atMm[k + 1]! - atMm[k]!);
};
/** The way across a forearm `t` from its elbow in the mesh, square to its middle line `line`, as the profile turns it. */
const acrossAt = (profile: AcrossAlong, line: Vec3, t: number): Vec3 => {
  const turn = (1 - Math.min(1, Math.max(0, t / profile.span))) * profile.turn, c = Math.cos(turn), s = Math.sin(turn);
  return add(scaled(profile.wide, c), scaled(cross(line, profile.wide), s));
};

/**
 * The stretch across each forearm whose sections along it are given, so that the fitted skin, cut square to the forearm
 * at any place from the first section to the last, is as big round as the sections say there and, lying palm down, as
 * wide, read straight between them. The forearm is read and stretched every FOREARM_STEP_MM of the mesh, across it and
 * from the palm to the back of the hand. Its points move only square to its middle line as it is stretched, in step with
 * each stretch, so where each cut crosses the skin is known before the stretch is, and each pass works out both stretches
 * at every place at once, by least squares, from how each girth and width changes with each.
 * Toward the wrist from the first section and toward the elbow from the last nothing was measured: there the forearm is
 * held, less firmly (HELD_WEIGHT), to the mesh's own shape, as much bigger round and wider than the mesh as at the nearest
 * place fitted, but no bigger round or wider than the biggest section given. Where a cut does not go round the forearm,
 * it is stretched as at the nearest place that does.
 */
function forearmProfiles(skin: BodySkin, skeleton: MeasuredSkeleton, place: (i: number, out: Float32Array, profiles: ReadonlyMap<number, AcrossAlong>) => void): Map<number, AcrossAlong> {
  const profiles = new Map<number, AcrossAlong>(), given = skeleton.size.arm.forearmSections;
  if (!given?.length) return profiles;
  const sorted = [...given].sort((a, b) => a.atMm - b.atMm), first = sorted[0]!.atMm, last = sorted.at(-1)!.atMm;
  const biggest = { girthMm: Math.max(...sorted.map(item => item.girthMm)), widthMm: Math.max(...sorted.map(item => item.widthMm)) };
  const count = BODY.skin.vertexCount, bare = new Float32Array(count * 3), wider = new Float32Array(count * 3), deeper = new Float32Array(count * 3);
  for (const side of SIDES) {
    const g = indexOf(`forearm.${side}`), line = LINES[g]!, span = spanOf(`forearm.${side}`), along = skeleton.along[g]!;
    const lengthMm = along * span, elbow = skeleton.pivots[`forearm.${side}`], from = BODY.groups[g]!.pivot, arm = BODY.arms[side];
    // Palm down, the way across the wrist is from the little finger's knuckle to the index finger's, and across the elbow
    // the line of its hinge, read from how the mesh's elbow is bent. The skin turns from one to the other the way the forearm
    // turns palm down: inward, a turn of about a quarter, which is positive about the line from the elbow on the left.
    const radial = sub(arm.indexKnuckle, arm.littleKnuckle), wide = unitOf(sub(radial, scaled(line, dot(radial, line))));
    const hinge = unitOf(cross(unitOf(sub(from, BODY.groups[indexOf(`upperarm.${side}`)]!.pivot)), line));
    const apart = Math.atan2(dot(line, cross(wide, hinge)), dot(wide, hinge)), inward = side === 'L' ? Math.PI / 2 : -Math.PI / 2;
    const turn = apart + Math.round((inward - apart) / Math.PI) * Math.PI;
    const parts = Math.ceil(span / FOREARM_STEP_MM), atMm = Array.from({ length: parts + 1 }, (_, k) => k * span / parts);
    const start = skeleton.across[g]!, profile: AcrossAlong = { atMm, width: atMm.map(() => start), depth: atMm.map(() => start), span, wide, turn };
    profiles.set(g, profile);
    const u = unitOf(cross(line, Math.abs(line[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), w = cross(line, u);
    // The forearm's skin: the points it moves most, and the triangles all of whose corners are those. Each point where it is
    // with the forearm not stretched across, and stretched by 1 across it or from palm to back alone, seen along the middle
    // line; and how far along the line it is.
    const slot = new Int32Array(count).fill(-1), own: number[] = [];
    for (let i = 0; i < count; i++) if (skin.groups[i * 4] === g) { slot[i] = own.length; own.push(i); }
    const flat = (width: number, depth: number) => new Map([[g, { ...profile, width: atMm.map(() => width), depth: atMm.map(() => depth) }]]);
    const [none, across, down] = [flat(0, 0), flat(1, 0), flat(0, 1)];
    for (const i of own) { place(i, bare, none); place(i, wider, across); place(i, deeper, down); }
    const read = (out: Float32Array, i: number) => [out[i * 3]!, out[i * 3 + 1]!, out[i * 3 + 2]!] as Vec3;
    const seen = (out: Float32Array) => own.map(i => [dot(read(out, i), u), dot(read(out, i), w)] as [number, number]);
    const at0 = seen(bare), byWidth = seen(wider).map((p, n) => [p[0] - at0[n]![0], p[1] - at0[n]![1]]), byDepth = seen(deeper).map((p, n) => [p[0] - at0[n]![0], p[1] - at0[n]![1]]);
    const height = own.map(i => dot(sub(read(bare, i), elbow), line));
    const meshAt = own.map(i => dot(sub([skin.positions[i * 3]!, skin.positions[i * 3 + 1]!, skin.positions[i * 3 + 2]!], from), line));
    // Each edge once, though the two triangles either side of it both have it.
    const edges: [number, number][] = [], joined = new Set<number>();
    for (let t = 0; t < skin.indices.length; t += 3) {
      const corners = [slot[skin.indices[t]!]!, slot[skin.indices[t + 1]!]!, slot[skin.indices[t + 2]!]!];
      if (!corners.every(n => n >= 0)) continue;
      for (let e = 0; e < 3; e++) {
        const a = corners[e]!, b = corners[(e + 1) % 3]!, key = Math.min(a, b) * own.length + Math.max(a, b);
        if (!joined.has(key)) { joined.add(key); edges.push([a, b]); }
      }
    }
    // Where each place's cut crosses the skin: an edge, and how far along it from its first end; and the way across the
    // forearm there, seen along the middle line.
    const crossings = atMm.map(t => edges.flatMap(([i, j]) => {
      const hi = height[i]! - along * t, hj = height[j]! - along * t;
      return (hi < 0) === (hj < 0) ? [] : [{ i, j, share: hi / (hi - hj) }];
    }));
    const ways = atMm.map(t => { const way = acrossAt(profile, line, t); return [dot(way, u), dot(way, w)] as const; });
    // Each point is stretched as the two places either side of it along the forearm are, read straight between them.
    const step = span / parts, below = Int32Array.from(meshAt, t => Math.min(parts - 1, Math.max(0, Math.floor(t / step))));
    const past = Float64Array.from(meshAt, (t, n) => Math.min(1, Math.max(0, t / step - below[n]!)));
    type Stretch = { width: Float64Array; depth: Float64Array };
    const cutOf = (k: number, s: Stretch, about: [number, number] = [0, 0]) => crossings[k]!.map(({ i, j, share }): [number, number] => {
      const [ai, wi, di, aj, wj, dj] = [at0[i]!, byWidth[i]!, byDepth[i]!, at0[j]!, byWidth[j]!, byDepth[j]!];
      const ui = ai[0] + s.width[i]! * wi[0]! + s.depth[i]! * di[0]!, vi = ai[1] + s.width[i]! * wi[1]! + s.depth[i]! * di[1]!;
      const uj = aj[0] + s.width[j]! * wj[0]! + s.depth[j]! * dj[0]!, vj = aj[1] + s.width[j]! * wj[1]! + s.depth[j]! * dj[1]!;
      return [ui + (uj - ui) * share - about[0], vi + (vj - vi) * share - about[1]];
    });
    const sectionOf = (k: number, s: Stretch) => {
      const cut = cutOf(k, s), [cu, cw] = ways[k]!;
      let least = Infinity, most = -Infinity;
      for (const p of cut) { const out = p[0] * cu + p[1] * cw; least = Math.min(least, out); most = Math.max(most, out); }
      return { girthMm: aroundHull(cut), widthMm: most - least };
    };
    /** The stretch of each point, from the stretch across and from palm to back at each place. */
    const stretchOf = (width: ArrayLike<number>, depth: ArrayLike<number>): Stretch => ({
      width: Float64Array.from(meshAt, (_, n) => width[below[n]!]! + (width[below[n]! + 1]! - width[below[n]!]!) * past[n]!),
      depth: Float64Array.from(meshAt, (_, n) => depth[below[n]!]! + (depth[below[n]! + 1]! - depth[below[n]!]!) * past[n]!),
    });
    const centre: [number, number] = [dot(elbow, u), dot(elbow, w)], uniform = stretchOf(profile.width, profile.depth);
    const readable = atMm.flatMap((_, k) => {
      const turns = new Set(cutOf(k, uniform, centre).map(p => Math.floor((Math.atan2(p[1], p[0]) + Math.PI) / (2 * Math.PI) * ROUND_PARTS) % ROUND_PARTS));
      return turns.size < ROUND_PARTS ? [] : [k];
    });
    const fromWrist = (k: number) => lengthMm - along * atMm[k]!, reach = along * step / 2;
    const fitted = readable.filter(k => fromWrist(k) > first - reach && fromWrist(k) < last + reach);
    if (!fitted.length) continue;
    // Places are numbered from the elbow.
    const mesh = readable.map(k => sectionOf(k, uniform)), byElbow = fitted[0]!, byWrist = fitted.at(-1)!;
    const isFitted = readable.map(k => fitted.includes(k)), meshOf = (k: number) => mesh[readable.indexOf(k)]!;
    const asked = (k: number) => { const s = sectionAt(sorted, fromWrist(k)); return { girthMm: Math.min(biggest.girthMm, s.girthMm), widthMm: Math.min(biggest.widthMm, s.widthMm) }; };
    const target = readable.map((k, m) => {
      if (isFitted[m]) return asked(k);
      const end = k < byElbow ? byElbow : byWrist, at = asked(end), here = mesh[m]!, there = meshOf(end);
      return { girthMm: Math.min(biggest.girthMm, at.girthMm * here.girthMm / there.girthMm), widthMm: Math.min(biggest.widthMm, at.widthMm * here.widthMm / there.widthMm) };
    });
    const n = readable.length, weights = [...isFitted, ...isFitted].map(fit => fit ? 1 : HELD_WEIGHT);
    const nearest = atMm.map(t => readable.reduce((best, k, m) => Math.abs(atMm[k]! - t) < Math.abs(atMm[readable[best]!]! - t) ? m : best, 0));
    // The unknowns: the natural log of the stretch across at each place read, then of the stretch from palm to back. Every
    // place is stretched as the nearest place read.
    const stretchAt = (x: readonly number[]) => ({ width: atMm.map((_, k) => Math.exp(x[nearest[k]!]!)), depth: atMm.map((_, k) => Math.exp(x[n + nearest[k]!]!)) });
    const stretchFor = (x: readonly number[]) => { const at = stretchAt(x); return stretchOf(at.width, at.depth); };
    // The misses: by how much of it each place's girth and then each place's width is off.
    const missOf = (m: number, s: Stretch) => { const got = sectionOf(readable[m]!, s); return [got.girthMm / target[m]!.girthMm - 1, got.widthMm / target[m]!.widthMm - 1] as const; };
    const misses = (s: Stretch) => { const each = readable.map((_, m) => missOf(m, s)); return [...each.map(e => e[0]), ...each.map(e => e[1])]; };
    const bends = (x: readonly number[]) => [...x.slice(1, n - 1).map((v, m) => x[m]! - 2 * v + x[m + 2]!), ...x.slice(n + 1, 2 * n - 1).map((v, m) => x[n + m]! - 2 * v + x[n + m + 2]!)];
    const costOf = (x: readonly number[], miss: readonly number[]) => miss.reduce((sum, r, m) => sum + weights[m]! * r * r, 0) + BEND_WEIGHT * bends(x).reduce((sum, b) => sum + b * b, 0);
    // A place read moves only the points either side of the places stretched as it, and a cut reads only the points its
    // edges join: for a nudge to one place, only those points are stretched again and only those cuts read again.
    const touched = readable.map((_, j) => own.flatMap((_, v) => nearest[below[v]!] === j || nearest[below[v]! + 1] === j ? [v] : []));
    const touching = touched.map(points => {
      const moved = new Set(points);
      return readable.flatMap((k, m) => crossings[k]!.some(({ i, j }) => moved.has(i) || moved.has(j)) ? [m] : []);
    });
    let x = [...readable, ...readable].map(() => Math.log(start)), now = stretchFor(x);
    let miss = misses(now), cost = costOf(x, miss);
    for (let pass = 0; pass < MOST_PASSES; pass++) {
      if (Math.max(...miss.map((r, m) => isFitted[m % n] ? Math.abs(r) : 0)) < CLOSE_SHARE) break;
      // How each girth and width changes with each unknown, read by nudging it: rows of the misses it moves, by its column.
      const change = x.map((_, j) => {
        const read = j % n, alongWidth = j < n, nudged = [...x];
        nudged[j]! += NUDGE;
        const values = stretchAt(nudged)[alongWidth ? 'width' : 'depth'], into = now[alongWidth ? 'width' : 'depth'], kept = touched[read]!.map(v => into[v]!);
        for (const v of touched[read]!) into[v] = values[below[v]!]! + (values[below[v]! + 1]! - values[below[v]!]!) * past[v]!;
        const column = touching[read]!.flatMap(m => { const [girth, width] = missOf(m, now); return [[m, (girth - miss[m]!) / NUDGE], [n + m, (width - miss[n + m]!) / NUDGE]] as const; });
        touched[read]!.forEach((v, c) => { into[v] = kept[c]!; });
        return column;
      });
      // Least squares for the step: the weighted misses after it, read straight from how each girth and width changes with
      // each unknown, and the bends along each stretch after it.
      const A = x.map(() => new Array<number>(2 * n).fill(0)), B = x.map(() => 0);
      const byRow = new Map<number, [number, number][]>();
      change.forEach((column, j) => column.forEach(([m, d]) => { if (!byRow.has(m)) byRow.set(m, []); byRow.get(m)!.push([j, d]); }));
      byRow.forEach((entries, m) => entries.forEach(([a, da]) => {
        B[a]! -= weights[m]! * da * miss[m]!;
        for (const [b, db] of entries) A[a]![b]! += weights[m]! * da * db;
      }));
      bends(x).forEach((bend, m) => {
        const lead = m < n - 2 ? m : m - (n - 2) + n, at = [lead, lead + 1, lead + 2], by = [1, -2, 1];
        at.forEach((a, p) => {
          B[a]! -= BEND_WEIGHT * by[p]! * bend;
          at.forEach((b, q) => { A[a]![b]! += BEND_WEIGHT * by[p]! * by[q]!; });
        });
      });
      const move = solve(A, B);
      let taken: { next: number[]; then: Stretch; nextMiss: number[]; nextCost: number } | null = null;
      for (let share = 1, tries = 0; tries <= HALVINGS && !taken; share /= 2, tries++) {
        const next = x.map((v, j) => v + share * move[j]!), then = stretchFor(next), nextMiss = misses(then), nextCost = costOf(next, nextMiss);
        if (nextCost < cost) taken = { next, then, nextMiss, nextCost };
      }
      if (!taken) break;
      const settled = taken.nextCost > cost * (1 - LEAST_GAIN);
      x = taken.next; now = taken.then; miss = taken.nextMiss; cost = taken.nextCost;
      if (settled) break;
    }
    const done = stretchAt(x);
    profile.width = done.width;
    profile.depth = done.depth;
  }
  return profiles;
}

/** forearmProfiles for `skeleton`, worked out once for a size and kept for the STRETCHES_KEPT sizes used last. */
function keptProfiles(skin: BodySkin, skeleton: MeasuredSkeleton, place: (i: number, out: Float32Array, profiles: ReadonlyMap<number, AcrossAlong>) => void): Map<number, AcrossAlong> {
  const kept = stretchesFor.get(skin) ?? new Map<string, Map<number, AcrossAlong>>(), key = JSON.stringify(skeleton.size);
  stretchesFor.set(skin, kept);
  const profiles = kept.get(key) ?? forearmProfiles(skin, skeleton, place);
  kept.delete(key);
  kept.set(key, profiles);
  if (kept.size > STRETCHES_KEPT) kept.delete(kept.keys().next().value!);
  return profiles;
}

/** The skin on a measured skeleton, standing in the mesh's own pose: each vertex is stretched with each of its groups, about
 * that group's joint, and the results are blended by its weights. A forearm given its sections along it is stretched across
 * place by place (forearmProfiles). The same skeleton is fitted once, and a forearm's stretch kept for the last few sizes. */
export function fitMeasured(skin: BodySkin, skeleton: MeasuredSkeleton): FittedBody {
  const known = fittedTo.get(skeleton);
  if (known && known.indices === skin.indices) return known;
  const count = BODY.skin.vertexCount, { along, across } = skeleton;
  const weight = new Float32Array(count * 4);
  for (let i = 0; i < count * 4; i++) weight[i] = skin.weights[i]! / 255;
  // For each group, the stretch as a matrix by rows, then where it leaves the mesh's origin: stretched = M v + c.
  const moves = new Float64Array(GROUP_NAMES.length * 12);
  GROUP_NAMES.forEach((name, g) => {
    const line = LINES[g]!, extra = along[g]! - across[g]!, from = BODY.groups[g]!.pivot, to = skeleton.pivots[name];
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) moves[g * 12 + row * 3 + col] = (row === col ? across[g]! : 0) + extra * line[row]! * line[col]!;
      const m = g * 12 + row * 3;
      moves[g * 12 + 9 + row] = to[row]! - (moves[m]! * from[0] + moves[m + 1]! * from[1] + moves[m + 2]! * from[2]);
    }
  });
  const place = (i: number, out: Float32Array, profiles: ReadonlyMap<number, AcrossAlong>) => {
    const x = skin.positions[i * 3]!, y = skin.positions[i * 3 + 1]!, z = skin.positions[i * 3 + 2]!;
    let px = 0, py = 0, pz = 0;
    for (let k = 0; k < 4; k++) {
      const w = weight[i * 4 + k]!;
      if (!w) continue;
      const g = skin.groups[i * 4 + k]!, profile = profiles.get(g);
      if (profile) {
        // Stretched about the forearm's joint: along its middle line by `along`, and across it and from palm to back by the
        // stretches at this place.
        const line = LINES[g]!, from = BODY.groups[g]!.pivot, to = skeleton.pivots[GROUP_NAMES[g]!];
        const off: Vec3 = [x - from[0], y - from[1], z - from[2]], t = dot(off, line), wide = acrossAt(profile, line, t), deep = cross(line, wide);
        const a = between(profile.atMm, profile.width, t) * dot(off, wide), b = between(profile.atMm, profile.depth, t) * dot(off, deep), l = along[g]! * t;
        px += w * (to[0] + l * line[0] + a * wide[0] + b * deep[0]);
        py += w * (to[1] + l * line[1] + a * wide[1] + b * deep[1]);
        pz += w * (to[2] + l * line[2] + a * wide[2] + b * deep[2]);
        continue;
      }
      const m = g * 12;
      px += w * (moves[m]! * x + moves[m + 1]! * y + moves[m + 2]! * z + moves[m + 9]!);
      py += w * (moves[m + 3]! * x + moves[m + 4]! * y + moves[m + 5]! * z + moves[m + 10]!);
      pz += w * (moves[m + 6]! * x + moves[m + 7]! * y + moves[m + 8]! * z + moves[m + 11]!);
    }
    out[i * 3] = px; out[i * 3 + 1] = py; out[i * 3 + 2] = pz;
  };
  const profiles = skeleton.size.arm.forearmSections?.length ? keptProfiles(skin, skeleton, place) : new Map<number, AcrossAlong>();
  const rest = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) place(i, rest, profiles);
  const fitted: FittedBody = { ...skeleton, vertexCount: count, rest, group: skin.groups, weight, indices: skin.indices };
  fittedTo.set(skeleton, fitted);
  return fitted;
}
