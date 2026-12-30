/* The person an arm assist design is for, standing in its 3D view: the lifelike whole body (src/body/lifelike/) fitted to their
 * standing height and to the arm measured or simulated for the design, the designed arm posed along the arm's layout from
 * the shoulder through the elbow to the palm hook, and the lifelike forearm and hand that the hand assist is fitted to
 * joined on at its wrist. docs/lifelike-body.md says why the hand is joined rather than the body's own used. */
import { armSideOf } from '../../body/sides';
import { Matrix4, Vector3 } from 'three';
import { leadsToArmStandard } from '../../body/regions';
import {
  forearmFrame, forearmTurn, outwardOf, poseAtJoints, RELAXED_ARM, shoulderTurn, STANDING, turnVec, ZERO_ARM,
  type ArmPose, type BodySide, type PosedBody, type Turn, type Vec,
} from '../../body/lifelike/joints';
import { measuredSkeleton, proportionalArm, type ForearmSection, type PersonSize } from '../../body/lifelike/measured';
import { HEIGHT_OF, LENGTH_OF } from '../../body/proportions';
import type { WornMesh } from '../../body/wornShapes';
import type { AssemblyDocument, MeasuredReference, PersonBrief, Proposal } from '../../precision/documents';
import { armShape, AXIS_HEIGHT_MM, drawableReadings, ovalAround } from '../armShape';
import { CUFF_RECIPE, placedCuff } from '../cuff';
import { poseAt } from '../hand/device';
import { handModel, handSizesOf, poseHand } from '../hand/handShape';
import { fitBody, groupFrames, poseSkin, type HandAssets } from '../hand/lifelike';
import { forearmSections } from '../hand/view';
import { HAND_RECIPE, placedHandAssist } from '../hand/parts';
import { placedRings } from '../testRings';
import { UPPER_ARM_RATIO } from './cuffs';
import { sizesOf } from './machine';
import { savedOf } from './progress';

/** How far past the elbow the body's own forearm is kept, and how far short of the elbow the lifelike forearm ends. The
 * body's forearm is cut where its triangles end, between about 30 and 65 mm past the elbow, so the lifelike forearm runs
 * on to 20 mm from the elbow to overlap the cut all round, and no gap shows where they meet. */
export const BODY_FOREARM_KEPT_MM = 65;
export const HAND_FOREARM_SHORT_MM = 20;

const DEG = 180 / Math.PI;
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: Vec): Vec => { const n = Math.hypot(...a); return [a[0] / n, a[1] / n, a[2] / n]; };
const clamp = (x: number) => Math.max(-1, Math.min(1, x));
const transposed = (t: Turn): Turn => [[t[0][0], t[1][0], t[2][0]], [t[0][1], t[1][1], t[2][1]], [t[0][2], t[1][2], t[2][2]]];

/** Between the places the measured forearm's section is handed to the body, mm: the measured arm is drawn as a smooth curve
 * through its readings, and read straight between places this close it is within a fraction of a millimetre of it. */
const SECTION_STEP_MM = 5;

/** How big round and how wide the measured forearm the view draws is, at each reading and every SECTION_STEP_MM between,
 * from the wrist up; none with no reading drawn. */
export function measuredSections(reference: MeasuredReference): ForearmSection[] {
  const shape = armShape(reference.readings);
  if (!shape) return [];
  const at = new Set(shape.readings.map(item => item.distanceMm));
  for (let mm = Math.ceil(shape.fromMm / SECTION_STEP_MM) * SECTION_STEP_MM; mm < shape.toMm; mm += SECTION_STEP_MM) at.add(mm);
  return [...at].sort((a, b) => a - b).map(atMm => {
    const oval = shape.sectionAt(atMm)!;
    return { atMm, girthMm: ovalAround(oval), widthMm: 2 * oval.halfWidth };
  });
}

/** The body's size: the person's standing height, and the arm the layout is drawn to, its forearm as big round and as
 * wide as the measured forearm the view draws at each place along it from the first reading to the last and the upper arm
 * the upper-arm cuff's ratio bigger than the biggest reading; with no arm measured, the standard proportions'. */
export function wearerSize(reference: MeasuredReference | null, person: Pick<PersonBrief, 'heightMm'>): PersonSize {
  const H = person.heightMm;
  if (!reference) return { heightMm: H, arm: proportionalArm(H) };
  const sizes = sizesOf(reference, person), readings = drawableReadings(reference.readings), hand = handSizesOf(reference);
  const widest = readings.length ? Math.max(...readings.map(item => item.circumferenceMm)) : undefined, sections = measuredSections(reference);
  return {
    heightMm: H,
    arm: {
      upperArmMm: sizes.upperMm, forearmMm: sizes.foreMm, handMm: hand?.lengthMm ?? LENGTH_OF.hand * H,
      forearmGirthMm: widest, upperArmGirthMm: widest === undefined ? undefined : widest * UPPER_ARM_RATIO, handBreadthMm: hand?.breadthMm,
      ...(sections.length ? { forearmSections: sections } : {}),
    },
  };
}

/** The arm the design is not for hangs a little out from the body, clear of the belt the arm assist is worn with: hung
 * as close as a bare arm rests, a big forearm lies in the place the belt takes at the waist. */
const FREE_ARM: ArmPose = { ...RELAXED_ARM, abductionDeg: 12 };
/** The arm as the standard draws it before the layout is: level forward from the shoulder, palm down. */
const LEVEL: ArmPose = { ...ZERO_ARM, flexionDeg: 90, forearmDeg: 90 };
/** A segment of no length, an elbow put on the shoulder or a palm hook on the elbow, has no direction to aim along:
 * dividing by its length would make the pose, the body and the view's bounds not numbers, and the view blank. One
 * shorter than a millimetre is treated the same, since no arm is that short and its direction is only rounding. */
const SHORTEST_SEGMENT_MM = 1;

/**
 * The arm's pose that lays the upper arm from the shoulder toward the elbow and the forearm toward the palm hook, the palm
 * turned as near down as the forearm's direction lets it (the standard's arm is drawn level, palm down), the wrist straight.
 * With either segment of no length it stays level.
 */
export function aimArm(side: BodySide, shoulder: Vec, elbow: Vec, hook: Vec): ArmPose {
  const upper = sub(elbow, shoulder), fore = sub(hook, elbow);
  if (Math.hypot(...upper) < SHORTEST_SEGMENT_MM || Math.hypot(...fore) < SHORTEST_SEGMENT_MM) return LEVEL;
  const out = outwardOf(side), u = unit(upper), f = unit(fore);
  const abductionDeg = Math.asin(clamp(out * u[1])) * DEG, flexionDeg = Math.atan2(u[0], -u[2]) * DEG;
  const elbowDeg = Math.acos(clamp(dot(u, f))) * DEG;
  // The forearm's direction with the shoulder's flexion and abduction undone: hanging, the elbow bent forward, then turned
  // about the upper arm by the rotation.
  const g = turnVec(transposed(shoulderTurn({ ...ZERO_ARM, flexionDeg, abductionDeg }, side)), f);
  const rotationDeg = elbowDeg > 0.01 ? Math.atan2(-out * g[1], g[0]) * DEG : 0;
  const arm: ArmPose = { ...ZERO_ARM, flexionDeg, abductionDeg, rotationDeg, elbowDeg };
  // Turned by t about its length, the back of the hand faces sin t·x + out·cos t·y of the bent arm's frame, so its upward
  // part, sin t·xUp + out·cos t·yUp, is greatest at t = atan2(xUp, out·yUp).
  const bent = forearmTurn(arm, side, 0), xUp = bent[0][2], yUp = bent[1][2];
  return { ...arm, forearmDeg: Math.abs(xUp) + Math.abs(yUp) < 1e-9 ? 0 : Math.atan2(xUp, out * yUp) * DEG };
}

export interface Wearer {
  posed: PosedBody;
  side: BodySide;
  /** From the arm coordinates the lifelike hand and the measured forearm are drawn in to the world, or null with no arm
   * measured. */
  armFrame: Matrix4 | null;
  /** How far from the wrist crease the lifelike forearm is drawn, to meet the body's, which is cut there; or null when
   * the measured arm has no usable hand sizes, so no lifelike hand is drawn and the body keeps its own forearm and hand. */
  forearmToMm: number | null;
}

/** Whether test rings, or the hand assist standard's forearm cuff or pieces, are in the design, placed or waiting. They are
 * solids where the arm coordinates are, round the measured arm and the lifelike hand they are made to; worn on the body,
 * that arm and hand would leave them behind. */
function madeOnTheArm(assembly: AssemblyDocument, reference: MeasuredReference): boolean {
  return placedRings(assembly, reference.id, []).length > 0
    || placedCuff(assembly, reference.id, []).length > 0 || placedHandAssist(assembly, reference.id).length > 0
    || (assembly.proposals as Proposal[]).some(item => item.status === 'pending' && [CUFF_RECIPE, HAND_RECIPE].includes(item.source.recipeId));
}

/** The person a design is for, standing, when the design is for a whole arm (the arm assist standard's) and no test ring
 * or hand assist part is made on its measured arm; otherwise null. */
export function wearerOf(assembly: AssemblyDocument, reference: MeasuredReference | null): Wearer | null {
  const person = assembly.person;
  if (!person || !leadsToArmStandard(person.regions) || (reference && madeOnTheArm(assembly, reference))) return null;
  const side: BodySide = armSideOf(person) ?? 'right', size = wearerSize(reference, person);
  const shoulderAt: Vec = [0, 0, HEIGHT_OF.shoulder * person.heightMm];
  let arm = LEVEL, shoulder = shoulderAt;
  const ids = savedOf(assembly).made?.ids, points = assembly.layout?.points ?? [];
  const find = (id: string | undefined) => points.find(point => point.id === id)?.atMm;
  const [s, e, h] = [find(ids?.shoulder), find(ids?.elbow), find(ids?.hook)];
  if (s && e && h) { arm = aimArm(side, s, e, h); shoulder = s; }
  const posed = poseAtJoints(measuredSkeleton(size), { ...STANDING, arms: { left: FREE_ARM, right: FREE_ARM, [side]: arm } }, { shoulder: { side, at: shoulder } });
  if (!reference) return { posed, side, armFrame: null, forearmToMm: null };
  const frame = forearmFrame(posed, side), toThumb = reference.arm === 'left' ? 1 : -1;
  const x = new Vector3(...frame.towardElbow), y = new Vector3(...frame.towardThumb).multiplyScalar(toThumb), z = new Vector3(...frame.backOfHand);
  // The arm's middle line is AXIS_HEIGHT_MM above the arm coordinates' floor; it runs through the body's wrist joint.
  const origin = new Vector3(...frame.origin).addScaledVector(z, -AXIS_HEIGHT_MM);
  const armFrame = new Matrix4().makeBasis(x, y, z).setPosition(origin);
  return { posed, side, armFrame, forearmToMm: handSizesOf(reference) ? size.arm.forearmMm - HAND_FOREARM_SHORT_MM : null };
}

/** The skin's points of the lifelike hand the view draws on `wearer` in place of the body's own, from the wrist crease to
 * the fingertips, in the world: the hand as restView draws it beside the design, palm down, wrist level and fingers
 * straight, carried by the arm frame. Null where the body keeps its own hand. */
export function drawnHand(wearer: Wearer, reference: MeasuredReference, assets: HandAssets): Vec[] | null {
  const sizes = handSizesOf(reference);
  if (!sizes || !wearer.armFrame || wearer.forearmToMm === null) return null;
  const model = handModel(sizes, reference), fitted = fitBody(assets, model, forearmSections(model, reference, wearer.forearmToMm));
  const at = new Float32Array(fitted.vertexCount * 3), point = new Vector3(), out: Vec[] = [];
  poseSkin(fitted, groupFrames(poseHand(model, poseAt(model, 0, 0))), at);
  // The arm's coordinates run from the wrist crease toward the elbow: the hand is on the other side of it. The lifelike
  // forearm on this side is left out, as a reach stops where the hand meets the body, not the forearm.
  for (let i = 0; i < fitted.vertexCount; i++) {
    if (at[i * 3]! > 0) continue;
    point.set(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!).applyMatrix4(wearer.armFrame);
    out.push([point.x, point.y, point.z]);
  }
  return out;
}

/** The forearm the view draws on a wearer in place of the body's own. */
export interface DrawnForearm {
  /** The lifelike forearm's skin, from the wrist crease to the wearer's `forearmToMm`, in the world. */
  skin: WornMesh;
  /** How far past the elbow the body's own forearm is still drawn, mm, meeting it. */
  bodyKeptMm: number;
}

/** The lifelike forearm the view draws on `wearer` in place of the body's own: fitted to the measured forearm's sections as
 * the view's hand layer fits it, in the hand's rest pose, carried by the arm frame. Null where the body keeps its own forearm. */
export function drawnForearm(wearer: Wearer, reference: MeasuredReference, assets: HandAssets): DrawnForearm | null {
  const sizes = handSizesOf(reference);
  if (!sizes || !wearer.armFrame || wearer.forearmToMm === null) return null;
  const model = handModel(sizes, reference), fitted = fitBody(assets, model, forearmSections(model, reference, wearer.forearmToMm));
  const at = new Float32Array(fitted.vertexCount * 3), point = new Vector3(), positions: number[] = [], indices: number[] = [];
  poseSkin(fitted, groupFrames(poseHand(model, poseAt(model, 0, 0))), at);
  // A triangle reaching across the wrist crease is the hand's as much as the forearm's: only those wholly toward the elbow
  // are kept, so a cut near the crease meets no palm.
  const kept = new Map<number, number>();
  for (let t = 0; t < fitted.indices.length; t += 3) {
    const ids = [fitted.indices[t]!, fitted.indices[t + 1]!, fitted.indices[t + 2]!];
    if (!ids.every(i => at[i * 3]! > 0)) continue;
    for (const i of ids) {
      if (!kept.has(i)) {
        kept.set(i, kept.size);
        point.set(at[i * 3]!, at[i * 3 + 1]!, at[i * 3 + 2]!).applyMatrix4(wearer.armFrame);
        positions.push(point.x, point.y, point.z);
      }
      indices.push(kept.get(i)!);
    }
  }
  return { skin: { positions, indices }, bodyKeptMm: BODY_FOREARM_KEPT_MM };
}
