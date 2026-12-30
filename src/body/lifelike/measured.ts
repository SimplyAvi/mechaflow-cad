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

/** One arm's sizes: the lengths shoulder joint to elbow, elbow to wrist and wrist crease to the middle fingertip, and how
 * big round the upper arm and forearm are at their thickest and how broad the hand is across the knuckles. A girth or
 * breadth left out keeps the mesh's own, scaled with the height. */
export interface ArmSize {
  upperArmMm: number; forearmMm: number; handMm: number;
  upperArmGirthMm?: number; forearmGirthMm?: number; handBreadthMm?: number;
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
   * millimetre across it. */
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

/** The skin on a measured skeleton, standing in the mesh's own pose: each vertex is stretched with each of its groups, about
 * that group's joint, and the results are blended by its weights. The same skeleton is fitted once. */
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
  const rest = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const x = skin.positions[i * 3]!, y = skin.positions[i * 3 + 1]!, z = skin.positions[i * 3 + 2]!;
    let px = 0, py = 0, pz = 0;
    for (let k = 0; k < 4; k++) {
      const w = weight[i * 4 + k]!;
      if (!w) continue;
      const m = skin.groups[i * 4 + k]! * 12;
      px += w * (moves[m]! * x + moves[m + 1]! * y + moves[m + 2]! * z + moves[m + 9]!);
      py += w * (moves[m + 3]! * x + moves[m + 4]! * y + moves[m + 5]! * z + moves[m + 10]!);
      pz += w * (moves[m + 6]! * x + moves[m + 7]! * y + moves[m + 8]! * z + moves[m + 11]!);
    }
    rest[i * 3] = px; rest[i * 3 + 1] = py; rest[i * 3 + 2] = pz;
  }
  const fitted: FittedBody = { ...skeleton, vertexCount: count, rest, group: skin.groups, weight, indices: skin.indices };
  fittedTo.set(skeleton, fitted);
  return fitted;
}
