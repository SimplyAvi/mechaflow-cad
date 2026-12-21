/* "This arm can lift X": the motor check solved backwards for the load in the hand. Each joint's motor is judged as it is for the
 * lifting case (the person's own arm, the machine's weight beyond the joint, the pull of the cables, at the design's safety factor),
 * and the load is found at which the verdict only just holds. The arm lifts what its weakest motor does, with the arm stretched out
 * and with the elbow bent. See docs/layout.md. */
import { liftKgOf } from '../library/lifting';
import type { AssemblyDocument } from '../precision/documents';
import { elbowOf, jointLoads, type JointLoad, type LoadContext } from './loads';
import { beyondOf, layoutOf } from './geometry';

/** The elbow is bent a right angle: the forearm level in front of an upper arm hanging down, the pose the study rates. */
export const BEND_RAD = Math.PI / 2;
/** No search goes past this load, kg (1,000 lb): an arm that holds it is reported as holding at least that. */
export const CEILING_KG = 453.59237;
/** How near the load a search stops, kg: a hundredth of a pound. */
const STEP_KG = 0.0045;
/** A margin this small, N·m, is none: rounding must not turn a torque of exactly the rating into a failure. */
const NEGLIGIBLE_NM = 1e-9;

/** The most load for which `margin` is not negative, where `margin(0)` says whether it holds nothing. The search stays below
 * `ceilingKg`, where it gives that. `margin` is the torque to spare, N·m, or minus infinity where nothing holds it.
 * The torque a joint needs is close to a straight line in the load, so a few tries find it; a bend in that line only costs more. */
export function mostThatHolds(margin: (kg: number) => number, { startKg, ceilingKg = CEILING_KG }: { startKg: number; ceilingKg?: number }): { kg: number; capped: boolean } {
  const holds = (value: number) => value >= -NEGLIGIBLE_NM;
  let pass = { kg: 0, spare: margin(0) };
  if (!holds(pass.spare)) return { kg: 0, capped: false };
  let fail: { kg: number; spare: number } | null = null;
  let tried = Math.min(startKg, ceilingKg);
  for (let round = 0; round < 80; round++) {
    const spare = margin(tried);
    if (holds(spare)) {
      // Nothing to spare is the answer itself.
      if (spare <= 1e-7) return { kg: tried, capped: false };
      if (tried >= ceilingKg) return { kg: ceilingKg, capped: true };
      const before = pass;
      pass = { kg: tried, spare };
      if (!fail) {
        // No failure yet: follow the line the two passes make down to nothing, never more than four times as far.
        const slope = (spare - before.spare) / (tried - before.kg);
        tried = Math.min(ceilingKg, slope < -1e-12 ? tried - spare / slope : tried * 2, tried * 4);
        continue;
      }
    } else {
      fail = { kg: tried, spare };
    }
    if (!fail) continue;
    if (fail.kg - pass.kg <= STEP_KG) return { kg: pass.kg, capped: false };
    // Between a load that holds and one that does not: where the line through them crosses, and the middle every third round.
    const line = Number.isFinite(fail.spare) && round % 3 !== 2 ? pass.kg + pass.spare / (pass.spare - fail.spare) * (fail.kg - pass.kg) : (pass.kg + fail.kg) / 2;
    tried = Math.min(Math.max(line, pass.kg + (fail.kg - pass.kg) * 1e-3), fail.kg - (fail.kg - pass.kg) * 1e-3);
  }
  return { kg: pass.kg, capped: false };
}

export interface JointLift {
  pointId: string;
  name: string;
  /** The motor mounted on it, as the library names it. */
  motor: string;
  /** The most load in the hand its motor holds, kg. */
  maxKg: number;
  /** The search reached its ceiling without the motor giving out. */
  capped: boolean;
  /** Its cable pulls the way gravity does, so no load can be held. */
  wrongWay: boolean;
}

export interface PoseLift {
  pose: 'reach' | 'bent';
  /** The most the hand can lift in this pose, kg: the least any motor holds. Null where it is not worked out. */
  maxKg: number | null;
  capped: boolean;
  /** Why it is not worked out. */
  why: string | null;
  joints: JointLift[];
  /** The joint whose motor gives out first. */
  limit: JointLift | null;
  /** How far the hand is from the axis the load turns about in the pose, m. */
  handM: number | null;
  /** The motors too slow for the move, whatever the load. */
  slow: string[];
  /** What the figure leaves open, in words. */
  cautions: string[];
}

export interface LiftReadout {
  /** The load the motors' verdicts are worked at, kg. */
  loadKg: number;
  reach: PoseLift;
  /** Null where the layout has no elbow to bend, with `bentWhy`. */
  bent: PoseLift | null;
  bentWhy: string | null;
}

type Evaluate = (kg: number, bendRad: number) => JointLoad[];

/** The joints a person lifts at, and so the motors to judge. */
const lifting = (loads: JointLoad[]): JointLoad[] => loads.filter(load => load.kind === 'turns' && load.need?.lift);

/** How one pose is worked: which way the elbow is bent (none for the arm as drawn), the joints that bend moves, the joint the hand's
 * distance is read at. */
interface Pose { kind: PoseLift['pose']; bendsRad: number[]; moved: ReadonlySet<string>; handAt: JointLoad | undefined }

function pose(assembly: AssemblyDocument, base: JointLoad[], evaluate: Evaluate, { kind, bendsRad, moved, handAt }: Pose): PoseLift {
  const joints = lifting(base);
  const shown = (why: string | null, more: Partial<PoseLift> = {}): PoseLift => ({
    pose: kind, maxKg: null, capped: false, why, joints: [], limit: null, handM: handAt?.need?.lift?.leverM ?? null, slow: [], cautions: [], ...more,
  });
  if (!joints.length) return shown('No joint carries the load in the hand: set the grasp point on a part beyond a joint.');
  const bare = joints.filter(load => !load.motor);
  if (bare.length) return shown(`Mount a motor on ${list(bare.map(load => load.name))} to see what the arm can lift.`);
  const unrated = joints.filter(load => !load.verdict);
  if (unrated.length) return shown(`${list(unrated.map(load => load.item?.name ?? load.motor!.name))} ${unrated.length === 1 ? 'has' : 'have'} no torque rating in the library, so what ${unrated.length === 1 ? 'it' : 'they'} can lift is not known.`);
  const missing = [...new Set(joints.flatMap(load => load.missing))];
  const slow = joints.filter(load => load.verdict!.speed === false).map(load => load.name);

  // The torque a joint's motor has to spare at a load, the worst of the ways the elbow may be bent. A cable that pulls the wrong way at
  // the joint is no motor at all, except where the bend alone made it so: the elbow cable pulling the shoulder up more than the arm weighs
  // is not the shoulder motor's torque to give, and is said below.
  const at = (kg: number, bend: number, pointId: string) => evaluate(kg, bend).find(item => item.pointId === pointId);
  const bendOnly = (pointId: string, kg: number, bend: number): boolean =>
    moved.has(pointId) && !!at(kg, bend, pointId)?.need?.stage?.wrongWay && !at(kg, 0, pointId)?.need?.stage?.wrongWay;
  const spareAt = (pointId: string, kg: number): number => Math.min(...bendsRad.map(bend => {
    const verdict = at(kg, bend, pointId)?.verdict;
    return !verdict || (verdict.wrongWay && !bendOnly(pointId, kg, bend)) ? -Infinity : verdict.capacity.outputNm - verdict.requiredNm;
  }));
  const found: JointLift[] = joints.map(load => {
    const { kg, capped } = mostThatHolds(at => spareAt(load.pointId, at), { startKg: liftKgOf(assembly) });
    return { pointId: load.pointId, name: load.name, motor: load.item?.name ?? load.motor!.name, maxKg: kg, capped, wrongWay: kg === 0 && !Number.isFinite(spareAt(load.pointId, 0)) };
  });
  const limit = found.reduce((least, item) => item.maxKg < least.maxKg ? item : least, found[0]!);
  // What the bend alone makes of a joint it moves, at the load the arm can lift.
  const cautions = missing.length ? [] : found.flatMap(item => {
    const bend = bendsRad.find(rad => bendOnly(item.pointId, limit.maxKg, rad));
    const stage = bend === undefined ? undefined : at(limit.maxKg, bend, item.pointId)?.need?.stage;
    return stage ? [`With the elbow bent, the elbow cable pulls ${item.name} up harder than the arm weighs in some poses, and ${stage.cable} can only pull up too: the upper arm needs a stop, or a cable the other way, to be held down.`] : [];
  });
  return shown(missing.length ? `${list(missing)} ${missing.length === 1 ? 'has' : 'have'} no mass yet, so what the arm can lift would only be a ceiling.` : null, {
    maxKg: missing.length ? null : limit.maxKg, capped: !missing.length && limit.capped, joints: found, limit, slow, cautions,
  });
}

const list = (names: string[]): string => names.length > 2 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names.join(' and ');

/** What the arm can lift, or null where the design is not an arm a person lifts with. */
export function liftReadout(assembly: AssemblyDocument, context: LoadContext): LiftReadout | null {
  const cache = new Map<string, JointLoad[]>();
  const evaluate: Evaluate = (kg, bendRad) => {
    const key = `${kg}/${bendRad}`;
    let found = cache.get(key);
    if (!found) cache.set(key, found = jointLoads({ ...assembly, liftLoadKg: kg }, { ...context, bendRad }));
    return found;
  };
  const loadKg = liftKgOf(assembly), base = evaluate(loadKg, 0);
  const lifts = lifting(base);
  if (!lifts.length) return null;
  const layout = layoutOf(assembly), elbowId = elbowOf(layout);
  // The hand is farthest from the shoulder stretched out, and from the elbow when it is bent.
  const shoulder = lifts.reduce((far, load) => load.need!.lift!.leverM > far.need!.lift!.leverM ? load : far, lifts[0]!);
  const reach = pose(assembly, base, evaluate, { kind: 'reach', bendsRad: [0], moved: new Set(), handAt: shoulder });
  if (!elbowId) return { loadKg, reach, bent: null, bentWhy: 'The layout has no elbow to bend: it needs two turning joints, one beyond the other.' };
  const elbow = base.find(load => load.pointId === elbowId);
  if (!elbow?.need?.lift) return { loadKg, reach, bent: null, bentWhy: 'The load in the hand is not carried by the elbow, so there is no elbow to bend.' };
  // The joints the bend moves are those that carry the elbow. Folded one way or the other: the weaker of the two is kept.
  const moved = new Set(lifts.filter(load => { const beyond = beyondOf(layout, load.pointId); return load.pointId !== elbowId && beyond.ok && beyond.points.has(elbowId); }).map(load => load.pointId));
  return { loadKg, reach, bent: pose(assembly, base, evaluate, { kind: 'bent', bendsRad: [BEND_RAD, -BEND_RAD], moved, handAt: elbow }), bentWhy: null };
}
