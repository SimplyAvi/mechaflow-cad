/* Whether a hand reaches a place on the person's own body, such as a stop button on what they wear: the arm's angles are
 * searched, within the range daily activities take, until the tip of the middle finger is as near the place as it comes,
 * the hand coming to it from the side it faces. The rest of the body stays as it is posed, so the place moves with it.
 * docs/lifelike-body.md, "Reaching a place on the body". */
import { FULL_BEND_DEG, SOURCES } from './activities';
import { armJoints, poseAtJoints, type ArmPose, type BodyPlace, type BodySide, type PosedBody, type Vec } from './lifelike/joints';

type Searched = 'flexionDeg' | 'abductionDeg' | 'rotationDeg' | 'elbowDeg';
/** How far across the body the upper arm comes, past straight ahead, degrees: daily activities take 116° of cross-body
 * adduction (Namdari 2012), which is measured round from out to the side, where straight ahead is 90°. */
export const ACROSS_DEG = 26;
/** The angles searched, each between the least and most it may take, degrees. Flexion from 30° back to level forward and
 * abduction from level out to the side to `ACROSS_DEG` across the body, inside the range of a healthy shoulder, and no
 * further across than `leastAbductionDeg` gives for its flexion; the upper arm turned up to 102° inward, the most daily
 * activities take (Namdari 2012), or 90° outward; the elbow from straight to as far as it bends (Soucie 2011). */
export const REACH_RANGE: Readonly<Record<Searched, readonly [number, number]>> = {
  flexionDeg: [-30, 90], abductionDeg: [-ACROSS_DEG, 90], rotationDeg: [-90, 102], elbowDeg: [0, FULL_BEND_DEG],
};
/** The least abduction at a flexion, degrees, below zero across the body. Seen from above, the upper arm points no more
 * than `ACROSS_DEG` across from straight ahead: all of it with the arm level forward, less the lower the arm, and none
 * with the arm hanging or back, where coming across would put it in the trunk. */
export const leastAbductionDeg = (flexionDeg: number): number => (
  flexionDeg <= 0 ? 0 : -Math.atan(Math.tan(ACROSS_DEG * Math.PI / 180) * Math.sin(flexionDeg * Math.PI / 180)) * 180 / Math.PI
);
/** The pose brought back from further across the body than its raise allows. */
const inReach = (arm: ArmPose): ArmPose => ({ ...arm, abductionDeg: Math.max(arm.abductionDeg, leastAbductionDeg(arm.flexionDeg)) });
export const REACH_SOURCE = `The upper arm's turn up to 102° inward, and its reach up to ${ACROSS_DEG}° across the body from straight ahead, the ${90 + ACROSS_DEG}° of cross-body adduction daily activities take: ${SOURCES.namdari}; the elbow's bend up to ${FULL_BEND_DEG}°: ${SOURCES.soucie}`;
/** The fingertip within this of the place counts as on it, mm: half the radius of a 40 mm button's head. */
export const ON_IT_MM = 10;

export interface Reach {
  /** The arm's pose that comes nearest. */
  arm: ArmPose;
  /** How far the fingertip is from the place in that pose, mm. */
  missMm: number;
  reaches: boolean;
  /** The body with the arm in that pose. */
  posed: PosedBody;
}

const SEARCHED: readonly Searched[] = ['flexionDeg', 'abductionDeg', 'rotationDeg', 'elbowDeg'];
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a: Vec) => Math.hypot(a[0], a[1], a[2]);

/** A place to reach: where the fingertip goes, the way it faces (a unit vector away from the body), and a point on the
 * face of what it stands on, such as the panel a button's head stands out from, which the wrist stays in front of. */
export interface ReachPlace { at: Vec; facing: Vec; base: Vec }

/**
 * How near `side`'s fingertip comes to the place, with the rest of `posed` as it is and the body placed by `at` as it was.
 * A wrist behind the base would mean the hand came through what the place is on, so it counts against a pose by how far
 * behind it is.
 */
export function reachFor(posed: PosedBody, side: BodySide, { at: place, facing, base }: ReachPlace, at: BodyPlace, from: ArmPose = posed.joints.arms[side]): Reach {
  const poseWith = (arm: ArmPose) => poseAtJoints(posed.body, { ...posed.joints, arms: { ...posed.joints.arms, [side]: arm } }, at);
  // Four angles for three places' worth of reach leave many poses that come onto it; a hundredth of a millimetre for each
  // degree moved from `from` picks the one that moves the arm least. From the arm as it hangs, the furthest pose in range
  // is 414° away, so the choice costs at most 4.1 mm of the miss, inside the 10 mm that counts as on the place.
  const cost = (arm: ArmPose) => {
    const joints = armJoints(poseWith(arm), side), moved = SEARCHED.reduce((sum, key) => sum + Math.abs(arm[key] - from[key]), 0);
    return length(minus(joints.fingertip, place)) + Math.max(0, -dot(minus(joints.wrist, base), facing)) + moved / 100;
  };
  // Coordinate descent from the arm as it hangs, from bent arms turned inward and from arms raised across the body, each
  // angle tried a step either way, the step halved when nothing helps; a single start can settle with the elbow out to
  // the side, and an arm that hangs cannot come across until it is raised.
  const descend = (start: ArmPose): { arm: ArmPose; best: number } => {
    let arm: ArmPose = { ...start }, best = cost(arm);
    for (let step = 16; step >= 0.25; step /= 2) {
      for (let moved = true, rounds = 0; moved && rounds < 40; rounds++) {
        moved = false;
        for (const key of SEARCHED) {
          for (const way of [1, -1]) {
            const [low, high] = REACH_RANGE[key], value = Math.min(high, Math.max(low, arm[key] + way * step));
            if (value === arm[key]) continue;
            // Lowering the arm brings it back from across the body with it.
            const tried = inReach({ ...arm, [key]: value }), found = cost(tried);
            if (found < best - 1e-6) { arm = tried; best = found; moved = true; }
          }
        }
      }
    }
    return { arm, best };
  };
  const starts = [
    from, ...[30, 60, 90].flatMap(rotationDeg => [60, 100, 140].map(elbowDeg => ({ ...from, flexionDeg: 15, rotationDeg, elbowDeg }))),
    ...[45, 80].flatMap(flexionDeg => [60, 110].map(elbowDeg => ({ ...from, flexionDeg, abductionDeg: leastAbductionDeg(flexionDeg), rotationDeg: 90, elbowDeg }))),
  ].map(inReach);
  const { arm } = starts.map(descend).reduce((a, b) => (b.best < a.best ? b : a));
  const reached = poseWith(arm), missMm = length(minus(armJoints(reached, side).fingertip, place));
  return { arm, missMm, reaches: missMm <= ON_IT_MM, posed: reached };
}
