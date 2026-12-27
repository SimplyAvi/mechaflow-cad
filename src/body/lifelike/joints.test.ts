// @vitest-environment node
/// <reference types="node" />
/* The lifelike body posed by the angles at its joints. Intent: an arm assist is designed on a lifelike body standing at the
 * person's height, its designed arm as long as the arm measured or simulated for it, and posed where the arm's layout puts
 * the arm; so standing straight the joints must be at the person's heights, and a pose must put the wrist where forward
 * kinematics does at typed shoulder and elbow angles, with the skin going with it. Where the lifelike forearm and hand are
 * drawn at the designed arm's wrist, the body's own forearm and hand make way. The arms are the simulated sample arms 01,
 * 12 and 24 (left) and 06 (right) at the default standing height of 1750 mm, the upper arm the standard proportions'
 * 18.6% of it, 325.5 mm. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SAMPLE_ARMS } from '../../measure/sample/arms';
import { BODY, GROUP_NAMES, parseBodySkin } from './body';
import {
  armJoints, crownOf, forearmFrame, legJoints, poseAtJoints, skinOf, STANDING, trimmedIndices, ZERO_ARM,
  type ArmPose, type BodySide, type JointPose, type Vec,
} from './joints';
import { measuredSkeleton } from './measured';

const bytes = readFileSync(new URL('../../../public/body/skin.bin', import.meta.url));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

/** Each arm's forearm and hand, as data/sample-arms.json holds them, typed. */
const ARMS = [
  { id: 'arm-01', side: 'left', forearmMm: 209.8, handMm: 160 },
  { id: 'arm-12', side: 'left', forearmMm: 267, handMm: 193 },
  { id: 'arm-24', side: 'left', forearmMm: 308, handMm: 218 },
  { id: 'arm-06', side: 'right', forearmMm: 267, handMm: 193 },
] as const;
const HEIGHT_MM = 1750, UPPER_ARM_MM = 325.5;
/** How close a posed joint must be to where it is asked for: a millimetre, less than the layout rounds its own lengths to. */
const TOLERANCE_MM = 1;

const bodyFor = (id: string) => {
  const arm = SAMPLE_ARMS.find(item => item.id === id)!;
  return measuredSkeleton({ heightMm: HEIGHT_MM, arm: {
    upperArmMm: UPPER_ARM_MM, forearmMm: arm.forearmLengthMm, handMm: arm.handLengthMm,
    forearmGirthMm: arm.forearmCircumferenceMm, upperArmGirthMm: 1.1 * arm.forearmCircumferenceMm, handBreadthMm: arm.handBreadthMm,
  } });
};
const distance = (a: Vec, b: Vec) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const expectNear = (actual: Vec, expected: Vec, toleranceMm = TOLERANCE_MM) => {
  for (const axis of [0, 1, 2]) expect(Math.abs(actual[axis]! - expected[axis]!), `axis ${axis}: ${actual.map(v => v.toFixed(1))} against ${expected.join(', ')}`).toBeLessThan(toleranceMm);
};
const withArm = (side: BodySide, arm: Partial<ArmPose>): JointPose => ({ ...STANDING, arms: { ...STANDING.arms, [side]: { ...ZERO_ARM, ...arm } } });
const groupOf = (part: 'forearm' | 'hand', side: BodySide) => GROUP_NAMES.indexOf(`${part}.${side === 'left' ? 'L' : 'R'}`);
const vertex = (flat: Float32Array, i: number): Vec => [flat[i * 3]!, flat[i * 3 + 1]!, flat[i * 3 + 2]!];

describe('the body standing straight', () => {
  for (const { id, side, forearmMm, handMm } of ARMS) {
    it(`stands ${HEIGHT_MM} mm tall with the joints at the proportions' heights and arm ${id}'s lengths`, () => {
      const posed = poseAtJoints(bodyFor(id), withArm(side, {}));
      expect(Math.abs(crownOf(posed)[2] - HEIGHT_MM)).toBeLessThan(TOLERANCE_MM);
      for (const s of ['left', 'right'] as const) {
        const arm = armJoints(posed, s), leg = legJoints(posed, s);
        // Drillis and Contini's heights: the shoulder at 81.8% of the height, the hip at 53% and the knee at 28.5%.
        expect(Math.abs(arm.shoulder[2] - 1431.5)).toBeLessThan(TOLERANCE_MM);
        expect(Math.abs(leg.hip[2] - 927.5)).toBeLessThan(TOLERANCE_MM);
        expect(Math.abs(leg.knee[2] - 498.75)).toBeLessThan(TOLERANCE_MM);
        expect(Math.abs(leg.sole[2])).toBeLessThan(TOLERANCE_MM);
        expect(Math.abs(distance(arm.elbow, arm.shoulder) - UPPER_ARM_MM)).toBeLessThan(TOLERANCE_MM);
        expect(Math.abs(distance(arm.wrist, arm.elbow) - forearmMm)).toBeLessThan(TOLERANCE_MM);
        expect(Math.abs(distance(arm.fingertip, arm.wrist) - handMm)).toBeLessThan(TOLERANCE_MM);
      }
    });

    it(`has its skin ${HEIGHT_MM} mm tall on the floor, fitted to arm ${id}`, () => {
      const positions = skinOf(skin, poseAtJoints(bodyFor(id), withArm(side, {})));
      let lowest = Infinity, highest = -Infinity;
      for (let i = 2; i < positions.length; i += 3) { lowest = Math.min(lowest, positions[i]!); highest = Math.max(highest, positions[i]!); }
      expect(Math.abs(highest - HEIGHT_MM)).toBeLessThan(TOLERANCE_MM);
      expect(Math.abs(lowest)).toBeLessThan(TOLERANCE_MM);
    });
  }
});

describe('the body posed', () => {
  for (const { id, side, forearmMm, handMm } of ARMS) {
    const out = side === 'left' ? 1 : -1, body = bodyFor(id);
    const joints = (arm: Partial<ArmPose>) => armJoints(poseAtJoints(body, withArm(side, arm)), side);
    const from = (arm: Partial<ArmPose>, end: 'elbow' | 'wrist' | 'fingertip', start: 'shoulder' | 'wrist' = 'shoulder'): Vec => {
      const at = joints(arm);
      return [at[end][0] - at[start][0], at[end][1] - at[start][1], at[end][2] - at[start][2]];
    };

    it(`hangs arm ${id} straight down at the zero pose`, () => {
      expectNear(from({}, 'wrist'), [0, 0, -(UPPER_ARM_MM + forearmMm)]);
      expectNear(from({}, 'fingertip'), [0, 0, -(UPPER_ARM_MM + forearmMm + handMm)]);
    });

    it(`puts arm ${id}'s wrist where forward kinematics does at typed shoulder and elbow angles`, () => {
      // Raised forward level, the forearm bent up: the elbow straight ahead of the shoulder, the wrist straight above the elbow.
      expectNear(from({ flexionDeg: 90, elbowDeg: 90 }, 'elbow'), [UPPER_ARM_MM, 0, 0]);
      expectNear(from({ flexionDeg: 90, elbowDeg: 90 }, 'wrist'), [UPPER_ARM_MM, 0, forearmMm]);
      // Out to the side, level and straight: to the person's left for a left arm.
      expectNear(from({ abductionDeg: 90 }, 'wrist'), [0, out * (UPPER_ARM_MM + forearmMm), 0]);
      // Hanging with the elbow bent to a right angle, the forearm ahead; turned inward, it lies across the belly.
      expectNear(from({ elbowDeg: 90 }, 'wrist'), [forearmMm, 0, -UPPER_ARM_MM]);
      expectNear(from({ elbowDeg: 90, rotationDeg: 90 }, 'wrist'), [0, -out * forearmMm, -UPPER_ARM_MM]);
      // Raised forward 60° with the elbow bent 30°: the forearm is 90° from hanging, level ahead.
      const r = Math.PI / 180;
      expectNear(from({ flexionDeg: 60, elbowDeg: 30 }, 'wrist'), [UPPER_ARM_MM * Math.sin(60 * r) + forearmMm, 0, -UPPER_ARM_MM * Math.cos(60 * r)]);
    });

    it(`bends arm ${id}'s hand toward the palm and toward the little finger at the wrist`, () => {
      // Hanging, the palm faces the thigh, so the hand bends toward the body's middle; the little finger is at the back.
      expectNear(from({ wristDeg: 90 }, 'fingertip', 'wrist'), [0, -out * handMm, 0]);
      expectNear(from({ deviationDeg: 90 }, 'fingertip', 'wrist'), [-handMm, 0, 0]);
    });

    it(`turns arm ${id}'s palm down when the forearm is turned a quarter with the arm raised forward`, () => {
      const frame = forearmFrame(poseAtJoints(body, withArm(side, { flexionDeg: 90, forearmDeg: 90 })), side);
      expectNear(frame.towardElbow, [-1, 0, 0], 1e-6);
      expectNear(frame.backOfHand, [0, 0, 1], 1e-6);
      expectNear(frame.towardThumb, [0, -out, 0], 1e-6);
    });

    it(`hangs arm ${id}'s hand thumb forward, and turns its skin with the forearm: all the way at the hand, in step along the forearm`, () => {
      const hanging = skinOf(skin, poseAtJoints(body, withArm(side, {}))), turned = skinOf(skin, poseAtJoints(body, withArm(side, { forearmDeg: 90 })));
      const { elbow } = joints({});
      // The skin nearest the mesh's knuckle of the index finger, and of the little finger.
      const nearest = (to: Vec) => {
        let best = 0, least = Infinity;
        for (let i = 0; i < skin.positions.length / 3; i++) { const d = distance(vertex(skin.positions, i), to); if (d < least) { least = d; best = i; } }
        return best;
      };
      const mesh = BODY.arms[side === 'left' ? 'L' : 'R'], index = nearest(mesh.indexKnuckle), little = nearest(mesh.littleKnuckle);
      const across = (flat: Float32Array): Vec => { const a = vertex(flat, index), b = vertex(flat, little); return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; };
      // Hanging, the index finger is ahead of the little finger and neither is nearer the body: the palm faces the thigh.
      // A quarter of pronation turns the thumb's side toward the body's middle: the palm faces back.
      const breadth = Math.hypot(...across(hanging));
      expect(across(hanging)[0] / breadth).toBeGreaterThan(0.95);
      expect(-out * across(turned)[1] / breadth).toBeGreaterThan(0.95);
      // A point of the forearm's own skin goes round the hanging forearm by its share of the quarter, the same way.
      const forearm = groupOf('forearm', side);
      let checked = 0;
      for (let i = 0; i < skin.positions.length / 3; i++) {
        if (skin.groups[i * 4] !== forearm || skin.weights[i * 4] !== 255) continue;
        const before = vertex(hanging, i), after = vertex(turned, i), radius = Math.hypot(before[0] - elbow[0], before[1] - elbow[1]);
        if (radius < 5) continue;
        const share = Math.min(1, Math.max(0, (elbow[2] - before[2]) / forearmMm));
        const swept = Math.atan2(after[1] - elbow[1], after[0] - elbow[0]) - Math.atan2(before[1] - elbow[1], before[0] - elbow[0]);
        // Seen from above, a left forearm pronates clockwise, which is a negative angle about z.
        const expected = -out * (Math.PI / 2) * share, off = Math.atan2(Math.sin(swept - expected), Math.cos(swept - expected));
        expect(Math.abs(off)).toBeLessThan(0.01);
        checked++;
      }
      expect(checked).toBeGreaterThan(50);
    });
  }

  it('sits with the thighs level and the shanks hanging at the hips and knees bent to right angles, the soles on the floor', () => {
    const sitting = poseAtJoints(bodyFor('arm-12'), { ...STANDING, legs: { left: { hipDeg: 90, kneeDeg: 90 }, right: { hipDeg: 90, kneeDeg: 90 } } });
    for (const side of ['left', 'right'] as const) {
      const leg = legJoints(sitting, side);
      // The thigh is 53% less 28.5% of the height long, 428.75 mm.
      expectNear([leg.knee[0] - leg.hip[0], leg.knee[1] - leg.hip[1], leg.knee[2] - leg.hip[2]], [428.75, 0, 0]);
      expectNear([leg.ankle[0] - leg.knee[0], leg.ankle[1] - leg.knee[1], 0], [0, 0, 0]);
      expect(Math.abs(leg.sole[2])).toBeLessThan(TOLERANCE_MM);
    }
  });

  it('stands with the chosen shoulder joint at the point it is placed by, the other shoulder across the body', () => {
    const body = bodyFor('arm-12');
    for (const side of ['left', 'right'] as const) {
      const posed = poseAtJoints(body, STANDING, { shoulder: { side, at: [0, 0, 1432] } });
      const other = armJoints(posed, side === 'left' ? 'right' : 'left').shoulder;
      expectNear(armJoints(posed, side).shoulder, [0, 0, 1431.5]);
      expect(Math.abs(other[2] - 1431.5)).toBeLessThan(TOLERANCE_MM);
      expect(other[1] * (side === 'left' ? 1 : -1)).toBeLessThan(-250);
    }
  });
});

describe('the body making way for the lifelike forearm and hand', () => {
  for (const { id, side } of ARMS) {
    it(`keeps arm ${id}'s forearm only to 65 mm past the elbow, and the other arm whole`, () => {
      const body = bodyFor(id), posed = poseAtJoints(body, withArm(side, {})), positions = skinOf(skin, posed);
      const kept = trimmedIndices(skin, body, side, 65), elbowZ = armJoints(posed, side).elbow[2];
      const other: BodySide = side === 'left' ? 'right' : 'left';
      const designed = new Set([groupOf('forearm', side), groupOf('hand', side)]), otherHand = groupOf('hand', other);
      let otherHandKept = 0, otherHandAll = 0;
      for (const i of kept) {
        if (designed.has(skin.groups[i * 4]!)) expect(elbowZ - positions[i * 3 + 2]!).toBeLessThan(65 + 0.5);
        if (skin.groups[i * 4] === otherHand) otherHandKept++;
      }
      for (const i of skin.indices) if (skin.groups[i * 4] === otherHand) otherHandAll++;
      expect(otherHandKept).toBe(otherHandAll);
      expect(kept.length).toBeLessThan(skin.indices.length);
    });
  }
});
