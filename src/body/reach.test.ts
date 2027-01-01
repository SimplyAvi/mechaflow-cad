/* Reaching a place on the body. Intent (the goal: "a stop button ... that the other hand can reach (check the reach on the
 * body)"): the search brings the fingertip onto a place the arm can reach, with every angle inside the range daily
 * activities take, and says it misses a place further away than the arm is long, by at least the difference. */
import { describe, expect, it } from 'vitest';
import { armJoints, poseAtJoints, STANDING, type Vec } from './lifelike/joints';
import { measuredSkeleton, proportionalArm } from './lifelike/measured';
import { ACROSS_DEG, leastAbductionDeg, ON_IT_MM, REACH_RANGE, reachFor } from './reach';

const body = measuredSkeleton({ heightMm: 1750, arm: proportionalArm(1750) });
const standing = poseAtJoints(body, STANDING);
const joints = armJoints(standing, 'right');
const length = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const armMm = length(joints.shoulder, joints.elbow) + length(joints.elbow, joints.wrist) + length(joints.wrist, joints.fingertip);

describe('reaching a place', () => {
  it('brings the fingertip onto a place in front of the belly, every angle within range', () => {
    // 150 mm in front of the right shoulder's line and 450 mm below it, facing forward: in reach of a bent arm.
    const place: Vec = [joints.shoulder[0] + 150, joints.shoulder[1] + 60, joints.shoulder[2] - 450];
    const reach = reachFor(standing, 'right', { at: place, facing: [1, 0, 0], base: place }, {});
    expect(reach.reaches).toBe(true);
    expect(reach.missMm).toBeLessThanOrEqual(ON_IT_MM);
    for (const [key, [low, high]] of Object.entries(REACH_RANGE)) {
      const angle = reach.arm[key as keyof typeof REACH_RANGE];
      expect(angle, key).toBeGreaterThanOrEqual(low);
      expect(angle, key).toBeLessThanOrEqual(high);
    }
    expect(reach.arm.abductionDeg).toBeGreaterThanOrEqual(leastAbductionDeg(reach.arm.flexionDeg));
    expect(length(armJoints(reach.posed, 'right').fingertip, place)).toBeCloseTo(reach.missMm, 6);
  });

  it.each(['right', 'left'] as const)('brings the %s hand across the body to a place past the other shoulder, the arm raised and no further across than daily activities take', side => {
    // 120 mm past the other shoulder: further across than the forearm and hand are long from an elbow that stays on its
    // own side, so the upper arm has to come across.
    const own = armJoints(standing, side), other = armJoints(standing, side === 'right' ? 'left' : 'right').shoulder;
    const toOther = Math.sign(other[1] - own.shoulder[1]), forearmAndHandMm = length(own.elbow, own.wrist) + length(own.wrist, own.fingertip);
    const place: Vec = [own.shoulder[0] + 150, other[1] + 120 * toOther, own.shoulder[2] - 50];
    expect(Math.abs(place[1] - own.shoulder[1])).toBeGreaterThan(forearmAndHandMm + ON_IT_MM);
    const reach = reachFor(standing, side, { at: place, facing: [1, 0, 0], base: place }, {});
    expect(reach.reaches).toBe(true);
    expect(reach.arm.abductionDeg).toBeLessThan(0);
    expect(reach.arm.abductionDeg).toBeGreaterThanOrEqual(leastAbductionDeg(reach.arm.flexionDeg) - 1e-9);
    expect(reach.arm.abductionDeg).toBeGreaterThanOrEqual(-ACROSS_DEG);
    expect((armJoints(reach.posed, side).elbow[1] - own.shoulder[1]) * toOther).toBeGreaterThan(0);
  });

  it('lets the upper arm across the body only as it is raised: 26° with the arm level forward, none with it hanging or back', () => {
    expect(leastAbductionDeg(90)).toBeCloseTo(-26, 6);
    expect(leastAbductionDeg(30)).toBeCloseTo(-13.7, 1);
    expect(leastAbductionDeg(0)).toBe(0);
    expect(leastAbductionDeg(-30)).toBe(0);
    // Seen from above, the upper arm at that limit points 26° from straight ahead toward the other shoulder at any raise.
    for (const side of ['right', 'left'] as const) for (const flexionDeg of [20, 45, 70]) {
      const arm = armJoints(poseAtJoints(body, { ...STANDING, arms: { ...STANDING.arms, [side]: { ...STANDING.arms[side], flexionDeg, abductionDeg: leastAbductionDeg(flexionDeg), elbowDeg: 0 } } }), side);
      const toOther = Math.sign(armJoints(standing, side === 'right' ? 'left' : 'right').shoulder[1] - arm.shoulder[1]);
      const forward = arm.elbow[0] - arm.shoulder[0], across = (arm.elbow[1] - arm.shoulder[1]) * toOther;
      expect(Math.atan2(across, forward) * 180 / Math.PI, `${side} arm raised ${flexionDeg}°`).toBeCloseTo(26, 4);
    }
  });

  it('brings back an arm that starts further across the body than its raise allows', () => {
    // The fingertip already on the place, which faces back along the hand, so nothing but the limit moves the arm: 20°
    // across at a raise that allows 4.8°.
    const from = { ...STANDING.arms.right, flexionDeg: 10, abductionDeg: -20, elbowDeg: 30 };
    const hand = armJoints(poseAtJoints(body, { ...STANDING, arms: { ...STANDING.arms, right: from } }), 'right'), place = hand.fingertip;
    const handMm = length(hand.wrist, place), facing: Vec = [(hand.wrist[0] - place[0]) / handMm, (hand.wrist[1] - place[1]) / handMm, (hand.wrist[2] - place[2]) / handMm];
    const reach = reachFor(standing, 'right', { at: place, facing, base: place }, {}, from);
    expect(leastAbductionDeg(10)).toBeCloseTo(-4.8, 1);
    expect(reach.arm.abductionDeg).toBeGreaterThanOrEqual(leastAbductionDeg(reach.arm.flexionDeg) - 1e-9);
  });

  it('misses a place further than the arm is long, by at least the difference', () => {
    const place: Vec = [joints.shoulder[0] + armMm + 200, joints.shoulder[1], joints.shoulder[2]];
    const reach = reachFor(standing, 'right', { at: place, facing: [-1, 0, 0], base: place }, {});
    expect(reach.reaches).toBe(false);
    expect(reach.missMm).toBeGreaterThanOrEqual(200 - 1);
  });
});
