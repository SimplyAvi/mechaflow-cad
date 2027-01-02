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
import { BODY, GROUP_NAMES, type BodySkeleton, type BodySkin, type FittedBody, type GroupName, shapeRadius, type RoundShape, type Side, type Vec3 } from './body';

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
  /** Where the fit leaves the chin and the back of the head. */
  chin: Vec3; occiput: Vec3;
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
    chin: add(carried('head', BODY.chin), move), occiput: add(carried('head', BODY.occiput), move),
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
 * given, and every middle held to the forearm's line within this share of its width off it, or a pass makes what is
 * missed (costOf) less than LEAST_GAIN of it smaller, or it has been worked out MOST_PASSES times. The middles settle some
 * 0.5 mm off the line, more than this share of a width (MIDDLE_BEND), so the forearm lying palm down stops on one of the
 * last two; the stretches for another turn take one pass (TURN_STEP). A pass whose step would miss by more takes half the
 * step instead, at most HALVINGS times, and is the last if that does not help either. A cut through the skin's triangles
 * reads the stretch of the rows either side of it, and near the elbow and the wrist the upper arm and the hand move part
 * of the forearm's skin, so one pass does not land on the sections. */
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

/** How many of the fit's places (FOREARM_STEP_MM apart) a forearm's shape takes to come to turn whole with the hand, from
 * where the skin its elbow shares with the upper arm ends. Up to there the shape is the elbow's, which the hand does not
 * turn: turned with it, the skin beside the hinge stands into the upper arm bar on the bigger sample arms. Three places
 * is as far as the mesh's close-set points by the elbow go on; the next ring of points is already past them. */
const EASE_PLACES = 3;
/** How much a bend along the forearm in the moves that bring its middle onto its line counts, as the change in a move from
 * one place to the next and on to the one after in shares of the biggest width given, against a middle off the line by
 * the same share of its width. A cut's middle lies between whichever points stand furthest out, which changes from place
 * to place: at 0.01 the moves swing by 5 mm and more from one place to the next by the elbow. At 1 they run smooth and
 * the middles are as near the line as at 0.3, within 0.5 mm. */
const MIDDLE_BEND = 1;
/** How many ways round a forearm its fitted shape is read at, evenly: every 5°, so that read straight between two of them
 * the shape is within 0.05 mm of a forearm 50 mm from its middle line to its skin. */
const SHAPE_WAYS = 72;
/** How far apart, in radians of the hand's turn, are the turns from palm down to palm up at which a fitted forearm's
 * stretches are worked out again (10°), and read straight between. The skin's points are some 18° apart round the forearm
 * and slide round its shape by less than the hand turns, so what a cut reads swings with the turn over 20° and more. At
 * 10° the sample arms' forearms, read every 4° of turn, are within 2.1% of each width given, and within 2.3% at the
 * section nearest the elbow; at 15° that one is 2.6% off, and at 20° over 3%. An arm turns no further than palm up and
 * palm down, but a pose may ask for more (aimArm, for a dragged elbow): the stretches then stay as at the nearer of the
 * two, and the sample arms' forearms are within 3% of each girth and width as far as 56° past either, and up to 3.7% under
 * round and 7.1% narrower a half turn from thumbs forward. */
const TURN_STEP = Math.PI / 18;
/** How much a stretch worked out for another turn counts, as its natural log, against a girth or width missed by the
 * same share: it is 1 where nothing asks otherwise, so the places by the elbow, whose cuts are not held to the sections
 * at other turns, are stretched as little as the first place that is held needs. A move toward the forearm's line counts
 * as much, as a share of the biggest width given, at the places by the elbow whose middles are not held to the line. */
const PLAIN_WEIGHT = 0.01;

const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unitOf = (a: Vec3): Vec3 => { const n = lengthOf(a); return [a[0] / n, a[1] / n, a[2] / n]; };
const scaled = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];

/** The perimeter of the convex hull round points in a plane: what a tape round them follows. */
function hullOf(points: [number, number][]): [number, number][] {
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
  return [...half(sorted), ...half(sorted.reverse())];
}
function aroundHull(points: [number, number][]): number {
  const hull = hullOf(points);
  return hull.reduce((sum, p, i) => { const q = hull[(i + 1) % hull.length]!; return sum + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);
}

/** How far from the origin the outline through `points` stands at each of `ways` ways round it, evenly, counted from the
 * first axis toward the second: the points taken in order round the origin, each way read straight between the two points
 * either side of it by how far round it is. So the outline is round between its points, as skin is, where a cut through a
 * skin's triangles runs straight: a point slid round it stays as far out as the skin, not inside it on a flat. The origin
 * is inside the outline and sees all of it. */
function radiiOf(points: [number, number][], ways: number): Float32Array {
  const round = hullOf(points).map(p => ({ out: Math.hypot(p[0], p[1]), at: Math.atan2(p[1], p[0]) })).sort((a, b) => a.at - b.at), out = new Float32Array(ways);
  let k = 0, before = -Infinity;
  for (let m = 0; m < ways; m++) {
    // Ways run from 0 to a whole turn and the points' from minus a half turn to a half: the same way, a whole turn on.
    const way = m * 2 * Math.PI / ways, at = way > Math.PI ? way - 2 * Math.PI : way;
    if (at < before) k = 0;
    before = at;
    while (k < round.length && round[k]!.at <= at) k++;
    const a = round[(k + round.length - 1) % round.length]!, b = round[k % round.length]!;
    const gap = (b.at - a.at + 4 * Math.PI) % (2 * Math.PI), past = (at - a.at + 4 * Math.PI) % (2 * Math.PI);
    out[m] = gap > 1e-9 ? a.out + (b.out - a.out) * past / gap : a.out;
  }
  return out;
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
 * wrist, is in the mesh `wide` turned about the line by the share of `turn` the skin there is not turned. `offAcross` and
 * `offDeep` are how far, mm, the forearm is moved at each place that way across and from palm to back, to bring its
 * middle onto the line, where the middle of a forearm drawn from its sections is: the mesh's own lies up to 12 mm off it.
 * `shape` is the forearm so placed, which the pose keeps the same to the hand however it is turned, with the stretches
 * that keep it to its sections at each other turn (RoundShape).
 */
interface AcrossAlong { atMm: number[]; width: number[]; depth: number[]; span: number; wide: Vec3; turn: number; offAcross: number[]; offDeep: number[]; shape?: RoundShape }
/** What a forearm's stretches are worked out on, seen along its middle line: each of its points with neither stretch, what
 * a stretch of 1 across and of 1 from palm to back each add to it, and the way across at each place. */
interface Lie { at0: readonly (readonly number[])[]; byWidth: readonly (readonly number[])[]; byDepth: readonly (readonly number[])[]; ways: readonly (readonly [number, number])[] }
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
 * The forearm is also moved square to its line, by moves worked out with the stretches, so that its middle, half way
 * between its two sides across and between palm and back, lies on the line from where its shape turns whole with the hand
 * to the wrist, and hardly where the skin is the elbow's (EASE_PLACES): a place there is not moved, and skin between the
 * last of them and the first place past it by under a twelfth of that place's move.
 * Last, the stretches that keep the forearm as big round and as wide to the hand are worked out for each other way the
 * hand turns (TURN_STEP), which the pose applies as it turns the skin.
 */
function forearmProfiles(skin: BodySkin, skeleton: MeasuredSkeleton, place: (i: number, out: Float32Array, profiles: ReadonlyMap<number, AcrossAlong>) => void): Map<number, AcrossAlong> {
  const profiles = new Map<number, AcrossAlong>(), given = skeleton.size.arm.forearmSections;
  if (!given?.length) return profiles;
  const sorted = [...given].sort((a, b) => a.atMm - b.atMm), first = sorted[0]!.atMm, last = sorted.at(-1)!.atMm;
  const biggest = { girthMm: Math.max(...sorted.map(item => item.girthMm)), widthMm: Math.max(...sorted.map(item => item.widthMm)) };
  const count = BODY.skin.vertexCount, bare = new Float32Array(count * 3), wider = new Float32Array(count * 3), deeper = new Float32Array(count * 3), aside = new Float32Array(count * 3), raised = new Float32Array(count * 3);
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
    const start = skeleton.across[g]!, profile: AcrossAlong = { atMm, width: atMm.map(() => start), depth: atMm.map(() => start), offAcross: atMm.map(() => 0), offDeep: atMm.map(() => 0), span, wide, turn };
    profiles.set(g, profile);
    const u = unitOf(cross(line, Math.abs(line[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), w = cross(line, u);
    // The forearm's skin: the points it moves most, and the triangles all of whose corners are those. Each point where it is
    // with the forearm not stretched across, and stretched by 1 across it or from palm to back alone, seen along the middle
    // line; and how far along the line it is.
    const slot = new Int32Array(count).fill(-1), own: number[] = [];
    for (let i = 0; i < count; i++) if (skin.groups[i * 4] === g) { slot[i] = own.length; own.push(i); }
    const flat = (width: number, depth: number, offAcross = 0, offDeep = 0) => new Map([[g, { ...profile, width: atMm.map(() => width), depth: atMm.map(() => depth), offAcross: atMm.map(() => offAcross), offDeep: atMm.map(() => offDeep) }]]);
    const [none, across, down, over, back] = [flat(0, 0), flat(1, 0), flat(0, 1), flat(0, 0, 1, 0), flat(0, 0, 0, 1)];
    for (const i of own) { place(i, bare, none); place(i, wider, across); place(i, deeper, down); place(i, aside, over); place(i, raised, back); }
    const read = (out: Float32Array, i: number) => [out[i * 3]!, out[i * 3 + 1]!, out[i * 3 + 2]!] as Vec3;
    const seen = (out: Float32Array) => own.map(i => [dot(read(out, i), u), dot(read(out, i), w)] as [number, number]);
    const at0 = seen(bare), byWidth = seen(wider).map((p, n) => [p[0] - at0[n]![0], p[1] - at0[n]![1]]), byDepth = seen(deeper).map((p, n) => [p[0] - at0[n]![0], p[1] - at0[n]![1]]);
    const byAcross = seen(aside).map((p, n) => [p[0] - at0[n]![0], p[1] - at0[n]![1]]), byDeep = seen(raised).map((p, n) => [p[0] - at0[n]![0], p[1] - at0[n]![1]]);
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
    type Field = 'width' | 'depth' | 'across' | 'deep';
    type Stretch = Record<Field, Float64Array>;
    // What the stretches are worked out on: the forearm lying palm down first, then, fitted, with the hand turned each
    // other way (TURN_STEP).
    let lie: Lie = { at0, byWidth, byDepth, ways };
    const seenAt = (s: Stretch, i: number, axis: 0 | 1) => lie.at0[i]![axis] + s.width[i]! * lie.byWidth[i]![axis]! + s.depth[i]! * lie.byDepth[i]![axis]! + s.across[i]! * byAcross[i]![axis]! + s.deep[i]! * byDeep[i]![axis]!;
    const cutOf = (k: number, s: Stretch, about: [number, number] = [0, 0]) => crossings[k]!.map(({ i, j, share }): [number, number] => {
      const ui = seenAt(s, i, 0), vi = seenAt(s, i, 1), uj = seenAt(s, j, 0), vj = seenAt(s, j, 1);
      return [ui + (uj - ui) * share - about[0], vi + (vj - vi) * share - about[1]];
    });
    const sectionOf = (k: number, s: Stretch) => {
      const cut = cutOf(k, s), [cu, cw] = lie.ways[k]!;
      let least = Infinity, most = -Infinity;
      for (const p of cut) { const out = p[0] * cu + p[1] * cw; least = Math.min(least, out); most = Math.max(most, out); }
      return { girthMm: aroundHull(cut), widthMm: most - least };
    };
    /** Each point's stretches and moves, from those at each place. */
    const pointsOf = (values: ArrayLike<number>) => Float64Array.from(meshAt, (_, n) => values[below[n]!]! + (values[below[n]! + 1]! - values[below[n]!]!) * past[n]!);
    const stretchOf = (at: Record<Field, ArrayLike<number>>): Stretch => ({ width: pointsOf(at.width), depth: pointsOf(at.depth), across: pointsOf(at.across), deep: pointsOf(at.deep) });
    const places: Record<Field, number[]> = { width: profile.width, depth: profile.depth, across: profile.offAcross, deep: profile.offDeep };
    const centre: [number, number] = [dot(elbow, u), dot(elbow, w)], uniform = stretchOf(places);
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
    const deepWay = cross(line, wide), wristWide = [dot(wide, u), dot(wide, w)] as const, wristDeep = [dot(deepWay, u), dot(deepWay, w)] as const;
    // The elbow's own skin: as far as any point both the upper arm and the forearm move.
    const upper = indexOf(`upperarm.${side}`);
    let sharedTo = 0;
    for (let i = 0; i < count; i++) {
      const moves = (group: number) => [0, 1, 2, 3].some(k => skin.groups[i * 4 + k] === group && skin.weights[i * 4 + k]! > 0);
      if (moves(g) && moves(upper)) sharedTo = Math.max(sharedTo, dot(sub([skin.positions[i * 3]!, skin.positions[i * 3 + 1]!, skin.positions[i * 3 + 2]!], from), line));
    }
    const inStepToMm = along * sharedTo, wholeFromMm = inStepToMm + along * EASE_PLACES * step;
    const easedAt = (k: number) => Math.min(1, Math.max(0, (along * atMm[k]! - inStepToMm) / (wholeFromMm - inStepToMm)));
    const whole = readable.map(k => along * atMm[k]! >= wholeFromMm);
    /** What the solver works out: some of a place's four figures at every place from its unknowns, one unknown for each
     * figure at each place read, every place taking the nearest place read's; a place read's misses, one for each figure;
     * how much each place's first miss counts, then each place's second and so on; how much a bend along each figure counts;
     * and how much each unknown counts against them. */
    interface Task { fields: readonly Field[]; at: (x: readonly number[]) => number[][]; missOf: (m: number, s: Stretch) => readonly number[]; counts: readonly number[]; bend: readonly number[]; pull: readonly number[] }
    const spread = (x: readonly number[], from: number, as: (value: number, k: number) => number) => atMm.map((_, k) => as(x[from + nearest[k]!]!, k));
    // The stretches: the unknowns are their natural logs, and the misses by how much of it a place's girth and its width
    // are off.
    const sizeMiss = (m: number, s: Stretch) => { const got = sectionOf(readable[m]!, s); return [got.girthMm / target[m]!.girthMm - 1, got.widthMm / target[m]!.widthMm - 1]; };
    // The moves that bring the forearm's middle onto its line: the unknowns are shares of the biggest width given, of which a
    // place is moved as much as its shape has come to turn whole with the hand; the misses how far off the line a place's
    // middle is across it and from palm to back, as a share of its width. Only where the shape turns whole is the middle
    // held to the line: nearer the elbow it is where the elbow's own skin leaves it, and moved no more than the first place
    // held needs (PLAIN_WEIGHT).
    const moved = (value: number, k: number) => value * biggest.widthMm * easedAt(k);
    const middleMiss = (m: number, s: Stretch) => {
      const k = readable[m]!, [cu, cw] = lie.ways[k]!;
      let left = Infinity, right = -Infinity, low = Infinity, high = -Infinity;
      for (const p of cutOf(k, s, centre)) {
        const out = p[0] * cu + p[1] * cw, up = p[1] * cu - p[0] * cw;
        left = Math.min(left, out); right = Math.max(right, out); low = Math.min(low, up); high = Math.max(high, up);
      }
      return [(left + right) / 2 / target[m]!.widthMm, (low + high) / 2 / target[m]!.widthMm];
    };
    const onLine = whole.map(is => is ? 1 : 0), free = whole.map(is => is ? 0 : PLAIN_WEIGHT);
    // Stretching a forearm that lies off its line moves its middle, and moving it by the wrist, whose skin the hand moves
    // too, changes how big round it is: the stretches and the moves are worked out together.
    const lying: Task = {
      fields: ['width', 'depth', 'across', 'deep'], at: x => [spread(x, 0, Math.exp), spread(x, n, Math.exp), spread(x, 2 * n, moved), spread(x, 3 * n, moved)],
      missOf: (m, s) => [...sizeMiss(m, s), ...middleMiss(m, s)], counts: [...weights, ...onLine, ...onLine],
      bend: [BEND_WEIGHT, BEND_WEIGHT, MIDDLE_BEND, MIDDLE_BEND], pull: [...weights.map(() => 0), ...free, ...free],
    };
    const bendsOf = (x: readonly number[], f: number) => x.slice(f * n + 1, f * n + n - 1).map((v, m) => x[f * n + m]! - 2 * v + x[f * n + m + 2]!);
    // A place read moves only the points either side of the places stretched as it, and a cut reads only the points its
    // edges join: for a nudge to one place, only those points are stretched again and only those cuts read again.
    const touched = readable.map((_, j) => own.flatMap((_, v) => nearest[below[v]!] === j || nearest[below[v]! + 1] === j ? [v] : []));
    const touching = touched.map(points => {
      const moved = new Set(points);
      return readable.flatMap((k, m) => crossings[k]!.some(({ i, j }) => moved.has(i) || moved.has(j)) ? [m] : []);
    });
    /** A task's unknowns from `from` on, worked out pass by pass on the forearm as `held` has it, and the points so placed;
     * `held` then has the task's figures at every place. */
    const settle = (task: Task, held: Record<Field, number[]>, from: number[], passes = MOST_PASSES) => {
      const stretchFor = (x: readonly number[]) => { const at = task.at(x), all = { ...held }; task.fields.forEach((field, f) => { all[field] = at[f]!; }); return stretchOf(all); };
      const misses = (s: Stretch) => { const each = readable.map((_, m) => task.missOf(m, s)); return task.fields.flatMap((_, f) => each.map(e => e[f]!)); };
      const costOf = (x: readonly number[], miss: readonly number[]) => miss.reduce((sum, r, m) => sum + task.counts[m]! * r * r, 0)
        + task.bend.reduce((sum, weight, f) => sum + weight * bendsOf(x, f).reduce((part, b) => part + b * b, 0), 0) + x.reduce((sum, v, j) => sum + task.pull[j]! * v * v, 0);
      let x = from, now = stretchFor(x), miss = misses(now), cost = costOf(x, miss);
      for (let pass = 0; pass < passes; pass++) {
        if (Math.max(...miss.map((r, m) => task.counts[m] === 1 ? Math.abs(r) : 0)) < CLOSE_SHARE) break;
        // How each miss changes with each unknown, read by nudging it: rows of the misses it moves, by its column.
        const change = x.map((_, j) => {
          const read = j % n, f = Math.floor(j / n), nudged = [...x];
          nudged[j]! += NUDGE;
          const values = task.at(nudged)[f]!, into = now[task.fields[f]!], kept = touched[read]!.map(v => into[v]!);
          for (const v of touched[read]!) into[v] = values[below[v]!]! + (values[below[v]! + 1]! - values[below[v]!]!) * past[v]!;
          const column = touching[read]!.flatMap(m => task.missOf(m, now).map((got, e) => [e * n + m, (got - miss[e * n + m]!) / NUDGE] as const));
          touched[read]!.forEach((v, c) => { into[v] = kept[c]!; });
          return column;
        });
        // Least squares for the step: the weighted misses after it, read straight from how each changes with each unknown,
        // and the bends along each figure after it.
        const A = x.map(() => new Array<number>(x.length).fill(0)), B = x.map(() => 0);
        const byRow = new Map<number, (readonly [number, number])[]>();
        change.forEach((column, j) => column.forEach(([m, d]) => { if (!byRow.has(m)) byRow.set(m, []); byRow.get(m)!.push([j, d]); }));
        byRow.forEach((entries, m) => entries.forEach(([a, da]) => {
          B[a]! -= task.counts[m]! * da * miss[m]!;
          for (const [b, db] of entries) A[a]![b]! += task.counts[m]! * da * db;
        }));
        x.forEach((v, j) => { A[j]![j]! += task.pull[j]!; B[j]! -= task.pull[j]! * v; });
        task.bend.forEach((weight, f) => bendsOf(x, f).forEach((bend, m) => {
          const at = [f * n + m, f * n + m + 1, f * n + m + 2], by = [1, -2, 1];
          at.forEach((a, p) => {
            B[a]! -= weight * by[p]! * bend;
            at.forEach((b, q) => { A[a]![b]! += weight * by[p]! * by[q]!; });
          });
        }));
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
      task.at(x).forEach((values, f) => { held[task.fields[f]!] = values; });
      return { x, now };
    };
    const size = settle(lying, places, [...weights.map(() => Math.log(start)), ...weights.map(() => 0)]);
    const now = size.now;
    Object.assign(profile, { width: places.width, depth: places.depth, offAcross: places.across, offDeep: places.deep });
    /** A place's cut seen from the way across the wrist. */
    const outlineOf = (k: number, s: Stretch) => cutOf(readable[nearest[k]!]!, s, centre).map((p): [number, number] => [p[0] * wristWide[0] + p[1] * wristWide[1], p[0] * wristDeep[0] + p[1] * wristDeep[1]]);
    // The fitted forearm's shape, row by row from the elbow: each place's cut, seen round from the way across the wrist. A
    // place whose cut does not go round the forearm takes the shape of the nearest that does.
    const radius = new Float32Array(atMm.length * SHAPE_WAYS);
    atMm.forEach((_, k) => radius.set(radiiOf(outlineOf(k, now), SHAPE_WAYS), k * SHAPE_WAYS));
    // Turned any other way, the skin's points come to other places round the shape, and its cuts read a little off the
    // sections again. So the stretches are worked out once more at each turn from palm down to palm up, away from the way
    // the forearm turns palm down: across the hand and from palm to back as the hand then lies, on the fitted forearm with
    // its skin slid round its shape as the pose slides it. A point takes as much of them as its shape has come to turn whole
    // with the hand, and only the cuts from where it turns whole are held to the sections: nearer the elbow the shape is
    // the elbow's. One pass lands as close as more do, the stretches being within a few hundredths of 1.
    const turns = Math.round(Math.PI / TURN_STEP) + 1, turnStep = -Math.sign(inward) * Math.PI / (turns - 1), gain = new Float32Array(turns * atMm.length * 2).fill(1);
    const shape: RoundShape = { from: wide, fittedAt: turn, inStepToMm, wholeFromMm, stepMm: along * step, rows: atMm.length, ways: SHAPE_WAYS, radius, turnStep, turns, gain };
    profile.shape = shape;
    const asFitted = own.map((_, i) => [seenAt(now, i, 0) - centre[0], seenAt(now, i, 1) - centre[1]] as const);
    const turnedBy = (t: number, twist: number) => { const a = (1 - Math.min(1, Math.max(0, t / span))) * twist, c = Math.cos(a), s = Math.sin(a); return { wide: [wristWide[0] * c + wristDeep[0] * s, wristWide[1] * c + wristDeep[1] * s] as const, deep: [wristDeep[0] * c - wristWide[0] * s, wristDeep[1] * c - wristWide[1] * s] as const }; };
    const turned: Task = {
      fields: ['width', 'depth'], at: x => [spread(x, 0, Math.exp), spread(x, n, Math.exp)], missOf: sizeMiss,
      counts: weights.map((weight, m) => whole[m % n] ? weight : 0), bend: [BEND_WEIGHT, BEND_WEIGHT], pull: weights.map(() => PLAIN_WEIGHT),
    };
    for (let j = 1; j < turns; j++) {
      const twist = turn + j * turnStep, at0: number[][] = [], byWidth: number[][] = [], byDepth: number[][] = [];
      asFitted.forEach((p, i) => {
        const round = Math.atan2(p[0] * wristDeep[0] + p[1] * wristDeep[1], p[0] * wristWide[0] + p[1] * wristWide[1]);
        const grown = shapeRadius(shape, lengthMm, height[i]!, round, twist) / shapeRadius(shape, lengthMm, height[i]!, round, turn);
        const q = [p[0] * grown, p[1] * grown] as const, hand = turnedBy(height[i]! / along, twist), eased = Math.min(1, Math.max(0, (height[i]! - inStepToMm) / (wholeFromMm - inStepToMm)));
        const out = q[0] * hand.wide[0] + q[1] * hand.wide[1], up = q[0] * hand.deep[0] + q[1] * hand.deep[1];
        at0.push([centre[0] + (1 - eased) * q[0], centre[1] + (1 - eased) * q[1]]);
        byWidth.push([eased * out * hand.wide[0], eased * out * hand.wide[1]]);
        byDepth.push([eased * up * hand.deep[0], eased * up * hand.deep[1]]);
      });
      lie = { at0, byWidth, byDepth, ways: atMm.map(t => turnedBy(t, twist).wide) };
      const stretch: Record<Field, number[]> = { width: [], depth: [], across: atMm.map(() => 0), deep: atMm.map(() => 0) };
      settle(turned, stretch, [...readable, ...readable].map(() => 0), 1);
      atMm.forEach((_, k) => { gain[(j * atMm.length + k) * 2] = stretch.width[k]!; gain[(j * atMm.length + k) * 2 + 1] = stretch.depth[k]!; });
    }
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
        const a = between(profile.atMm, profile.width, t) * dot(off, wide) + between(profile.atMm, profile.offAcross, t), b = between(profile.atMm, profile.depth, t) * dot(off, deep) + between(profile.atMm, profile.offDeep, t), l = along[g]! * t;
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
  const shapes: NonNullable<FittedBody['shapes']> = {};
  profiles.forEach((profile, g) => { if (profile.shape) shapes[GROUP_NAMES[g]!] = profile.shape; });
  const fitted: FittedBody = { ...skeleton, vertexCount: count, rest, group: skin.groups, weight, indices: skin.indices, shapes };
  fittedTo.set(skeleton, fitted);
  return fitted;
}
