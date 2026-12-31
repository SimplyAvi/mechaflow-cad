// @vitest-environment node
/* Reaching a place on the body. Intent (the goal: "a stop button ... that the other hand can reach (check the reach on the
 * body)"): the search brings the fingertip onto a place the arm can reach, with every angle inside the range daily
 * activities take, and says it misses a place further away than the arm is long, by at least the difference. And (the
 * goal: a reach "counts a pose against how far the reaching forearm and hand go into the trunk or the worn arm, so the
 * ... readings come from poses a person can take"): the pose a reading comes from has the forearm and the hand out of the
 * rest of the body, a place the hand comes to only through the trunk is missed, and a pose in the body does not count as
 * reaching. The upper arm comes across the body only as far as it is raised forward, so an arm low by the side is not
 * brought across through the chest. A caller with no skin still learns how near the fingertip comes. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { armInBodyMm } from '../test/armInBody';
import { bodySurface, insideBody, skinDistance } from './bodySurface';
import { parseBodySkin } from './lifelike/body';
import { armJoints, poseAtJoints, STANDING, type ArmPose, type Vec } from './lifelike/joints';
import { measuredSkeleton, proportionalArm } from './lifelike/measured';
import { ACROSS_DEG, leastAbductionDeg, ON_IT_MM, REACH_RANGE, reachFor, TOUCHING_MM } from './reach';

const bytes = readFileSync(new URL('../../public/body/skin.bin', import.meta.url));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const body = measuredSkeleton({ heightMm: 1750, arm: proportionalArm(1750) });
const standing = poseAtJoints(body, STANDING);
const joints = armJoints(standing, 'right');
const length = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const armMm = length(joints.shoulder, joints.elbow) + length(joints.elbow, joints.wrist) + length(joints.wrist, joints.fingertip);

const whole = bodySurface(skin, standing);
/** The skin of the front of the standing trunk on the line forward at `y` and `z`, to half a millimetre. */
function frontSkin(y: number, z: number): Vec {
  let x = 400;
  while (!insideBody(whole, [x, y, z])) {
    x -= 0.5;
    if (x < -400) throw new Error(`The line forward at y ${y}, z ${z} misses the body`);
  }
  return [x, y, z];
}

const inRange = (arm: ArmPose) => {
  for (const [key, [low, high]] of Object.entries(REACH_RANGE)) {
    const angle = arm[key as keyof typeof REACH_RANGE];
    expect(angle, key).toBeGreaterThanOrEqual(low);
    expect(angle, key).toBeLessThanOrEqual(high);
  }
  expect(arm.abductionDeg).toBeGreaterThanOrEqual(leastAbductionDeg(arm.flexionDeg));
};

describe('reaching a place', () => {
  it('brings the fingertip onto a place in front of the belly, every angle within range', () => {
    // 150 mm in front of the right shoulder's line and 450 mm below it, facing forward: in reach of a bent arm.
    const place: Vec = [joints.shoulder[0] + 150, joints.shoulder[1] + 60, joints.shoulder[2] - 450];
    const reach = reachFor(skin, standing, 'right', { at: place, facing: [1, 0, 0], base: place }, {});
    expect(reach.reaches).toBe(true);
    expect(reach.missMm).toBeLessThanOrEqual(ON_IT_MM);
    inRange(reach.arm);
    expect(length(armJoints(reach.posed, 'right').fingertip, place)).toBeCloseTo(reach.missMm, 6);
  });

  it.each(['right', 'left'] as const)('brings the %s hand across the body to a place past the other shoulder, the arm raised and no further across than daily activities take', side => {
    // 120 mm past the other shoulder: further across than the forearm and hand are long from an elbow that stays on its
    // own side, so the upper arm has to come across.
    const own = armJoints(standing, side), other = armJoints(standing, side === 'right' ? 'left' : 'right').shoulder;
    const toOther = Math.sign(other[1] - own.shoulder[1]), forearmAndHandMm = length(own.elbow, own.wrist) + length(own.wrist, own.fingertip);
    const place: Vec = [own.shoulder[0] + 150, other[1] + 120 * toOther, own.shoulder[2] - 50];
    expect(Math.abs(place[1] - own.shoulder[1])).toBeGreaterThan(forearmAndHandMm + ON_IT_MM);
    const reach = reachFor(skin, standing, side, { at: place, facing: [1, 0, 0], base: place }, {});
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
    const reach = reachFor(skin, standing, 'right', { at: place, facing, base: place }, {}, from);
    expect(leastAbductionDeg(10)).toBeCloseTo(-4.8, 1);
    expect(reach.arm.abductionDeg).toBeGreaterThanOrEqual(leastAbductionDeg(reach.arm.flexionDeg) - 1e-9);
  });

  it('misses a place further than the arm is long, by at least the difference', () => {
    const place: Vec = [joints.shoulder[0] + armMm + 200, joints.shoulder[1], joints.shoulder[2]];
    const reach = reachFor(skin, standing, 'right', { at: place, facing: [-1, 0, 0], base: place }, {});
    expect(reach.reaches).toBe(false);
    expect(reach.missMm).toBeGreaterThanOrEqual(200 - 1);
  });
});

describe('with no skin to read', () => {
  // The suit core's checks have only the skeleton (src/suit/core.ts).
  it('says how near the fingertip comes, every angle within range, and reads nothing of the body', () => {
    const place: Vec = [joints.shoulder[0] + 150, joints.shoulder[1] + 60, joints.shoulder[2] - 450];
    const reach = reachFor(null, standing, 'right', { at: place, facing: [1, 0, 0], base: place }, {});
    expect(reach.reaches).toBe(true);
    expect(length(armJoints(reach.posed, 'right').fingertip, place)).toBeCloseTo(reach.missMm, 6);
    expect(reach.missMm).toBeLessThan(1);
    expect(reach.inBodyMm).toBe(0);
    inRange(reach.arm);
    const far: Vec = [joints.shoulder[0] + armMm + 200, joints.shoulder[1], joints.shoulder[2]];
    const missed = reachFor(null, standing, 'right', { at: far, facing: [-1, 0, 0], base: far }, {});
    expect(missed.reaches).toBe(false);
    expect(missed.missMm).toBeGreaterThanOrEqual(200 - 1);
  });
});

describe('coming across the body', () => {
  it('lets the upper arm across only as far as it is raised forward', () => {
    expect(leastAbductionDeg(-30)).toBe(0);
    expect(leastAbductionDeg(0)).toBe(0);
    expect(leastAbductionDeg(90)).toBeCloseTo(-ACROSS_DEG, 9);
    // Raised 30° forward, the upper arm is in the plane 26° past straight ahead when it is 13.7° across.
    expect(leastAbductionDeg(30)).toBeCloseTo(-13.7, 1);
    for (let flexionDeg = 0; flexionDeg < 90; flexionDeg += 10) expect(leastAbductionDeg(flexionDeg + 10)).toBeLessThan(leastAbductionDeg(flexionDeg));
  });
});

describe('keeping the reaching arm out of the body', () => {
  // The right hand comes to the far side of the belly: 100 mm left of the body's middle, 350 mm below the shoulders. The
  // pose that moves the arm least to put the fingertip there has the hand 24 mm inside the belly.
  const belly = frontSkin(100, joints.shoulder[2] - 350), place: Vec = [belly[0] + 5, belly[1], belly[2]];

  it('comes to a place 5 mm off the far side of the belly with the forearm and hand outside the trunk', () => {
    const reach = reachFor(skin, standing, 'right', { at: place, facing: [1, 0, 0], base: belly }, {});
    expect(reach.missMm).toBeLessThanOrEqual(ON_IT_MM);
    expect(reach.inBodyMm).toBeLessThanOrEqual(TOUCHING_MM);
    expect(armInBodyMm(skin, reach.posed, 'right')).toBeLessThanOrEqual(TOUCHING_MM);
    expect(reach.reaches).toBe(true);
    inRange(reach.arm);
    // The rest of the body is as it was posed: only the reaching arm moved.
    expect(reach.posed.joints).toEqual({ ...standing.joints, arms: { ...standing.joints.arms, right: reach.arm } });
  });

  it('comes to the front of its own thigh from outside it', () => {
    // 300 mm below the hip's height on the reaching side, where an arm bent a little forward passes through the thigh.
    const thigh = frontSkin(-100, joints.shoulder[2] - 650);
    const reach = reachFor(skin, standing, 'right', { at: [thigh[0] + 5, thigh[1], thigh[2]], facing: [1, 0, 0], base: thigh }, {});
    expect(reach.reaches).toBe(true);
    expect(armInBodyMm(skin, reach.posed, 'right')).toBeLessThanOrEqual(TOUCHING_MM);
  });

  it('misses a place 60 mm under the belly’s skin by its depth, the fingertip stopping at the skin', () => {
    const under: Vec = [belly[0] - 60, belly[1], belly[2]], depthMm = -skinDistance(whole, under);
    expect(depthMm).toBeGreaterThan(40);
    const reach = reachFor(skin, standing, 'right', { at: under, facing: [1, 0, 0], base: under }, {});
    expect(reach.reaches).toBe(false);
    // The fingertip is in the hand's skin, which stays outside the belly's, so it comes no nearer than the skin does; and
    // it stops within a finger's thickness of the skin, under 20 mm.
    expect(reach.missMm).toBeGreaterThanOrEqual(depthMm - TOUCHING_MM);
    expect(reach.missMm).toBeLessThan(depthMm + 20);
    expect(armInBodyMm(skin, reach.posed, 'right')).toBeLessThanOrEqual(TOUCHING_MM);
    expect(reach.inBodyMm).toBeLessThanOrEqual(TOUCHING_MM);
  });

  it('brings out an arm that starts inside the body', () => {
    // The elbow at a right angle and the upper arm turned a quarter turn inward: the forearm points across the body,
    // through the belly.
    const through: ArmPose = { ...STANDING.arms.right, flexionDeg: 0, abductionDeg: 0, rotationDeg: 90, elbowDeg: 90 };
    const started = poseAtJoints(body, { ...STANDING, arms: { ...STANDING.arms, right: through } });
    expect(armInBodyMm(skin, started, 'right')).toBeGreaterThan(20);
    const reach = reachFor(skin, started, 'right', { at: place, facing: [1, 0, 0], base: belly }, {});
    expect(armInBodyMm(skin, reach.posed, 'right')).toBeLessThanOrEqual(TOUCHING_MM);
    expect(reach.reaches).toBe(true);
  });
});
