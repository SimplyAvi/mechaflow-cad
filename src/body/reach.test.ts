/* Reaching a place on the body. Intent (the goal: "a stop button ... that the other hand can reach (check the reach on the
 * body)"): the search brings the fingertip onto a place the arm can reach, with every angle inside the range daily
 * activities take, and says it misses a place further away than the arm is long, by at least the difference. */
import { describe, expect, it } from 'vitest';
import { armJoints, poseAtJoints, STANDING, type Vec } from './lifelike/joints';
import { measuredSkeleton, proportionalArm } from './lifelike/measured';
import { ON_IT_MM, REACH_RANGE, reachFor } from './reach';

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
    expect(length(armJoints(reach.posed, 'right').fingertip, place)).toBeCloseTo(reach.missMm, 6);
  });

  it('misses a place further than the arm is long, by at least the difference', () => {
    const place: Vec = [joints.shoulder[0] + armMm + 200, joints.shoulder[1], joints.shoulder[2]];
    const reach = reachFor(standing, 'right', { at: place, facing: [-1, 0, 0], base: place }, {});
    expect(reach.reaches).toBe(false);
    expect(reach.missMm).toBeGreaterThanOrEqual(200 - 1);
  });
});
