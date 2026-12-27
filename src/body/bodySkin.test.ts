// @vitest-environment node
/// <reference types="node" />
/* The lifelike whole body's skin, fitted and posed. Intent: the body drawn for an arm assist design is the person's size,
 * standing on the floor at their height with the designed arm as big round as the arm measured or simulated for it, and
 * where the lifelike forearm and hand are drawn at the designed arm's wrist the body's own forearm and hand make way. The
 * arms are the simulated sample arms 01, 12 and 24 (left) and 06 (right) at the default standing height of 1750 mm. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SAMPLE_ARMS } from '../measure/sample/arms';
import { parseBodySkin, poseSkin, trimmedIndices } from './bodySkin';
import { armJoints, fitBody, groupOf, poseBody, STANDING, ZERO_ARM, type Side } from './lifelikeBody';

const bytes = readFileSync(new URL('../../public/body/skin-32-groups.bin', import.meta.url));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

/** Each arm's forearm at its biggest round, as data/sample-arms.json holds it, typed; the upper arm is taken to be 1.1 times
 * it, the ratio the arm assist's upper-arm cuff is sized by. */
const ARMS = [
  { id: 'arm-01', side: 'left', forearmGirthMm: 225 },
  { id: 'arm-12', side: 'left', forearmGirthMm: 310 },
  { id: 'arm-24', side: 'left', forearmGirthMm: 365 },
  { id: 'arm-06', side: 'right', forearmGirthMm: 275 },
] as const;
const HEIGHT_MM = 1750;
/** How close the skin's girth must be to the one asked for: 3%, about what a tape reads differently pulled snug or loose. */
const GIRTH_SHARE = 0.03;

const fittedFor = (id: string) => {
  const arm = SAMPLE_ARMS.find(item => item.id === id)!;
  return fitBody({ heightMm: HEIGHT_MM, arm: {
    upperArmMm: 325.5, forearmMm: arm.forearmLengthMm, handMm: arm.handLengthMm,
    forearmGirthMm: arm.forearmCircumferenceMm, upperArmGirthMm: 1.1 * arm.forearmCircumferenceMm, handBreadthMm: arm.handBreadthMm,
  } });
};

/** How far round the outside of points in a plane is: the perimeter of their convex hull. */
function around(points: [number, number][]): number {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const turn = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => list.reduce<[number, number][]>((hull, p) => {
    while (hull.length >= 2 && turn(hull.at(-2)!, hull.at(-1)!, p) <= 0) hull.pop();
    return [...hull, p];
  }, []);
  const hull = [...half(sorted).slice(0, -1), ...half([...sorted].reverse()).slice(0, -1)];
  return hull.reduce((sum, p, i) => { const q = hull[(i + 1) % hull.length]!; return sum + Math.hypot(q[0] - p[0], q[1] - p[1]); }, 0);
}

/** The girth of an arm hanging straight down, round the skin moved most by the given groups, where a level plane
 * `belowMm` under a joint cuts it: where the plane crosses each edge of the skin's triangles. */
function girthAt(positions: Float32Array, groups: number[], jointZ: number, belowMm: number): number {
  const z = jointZ - belowMm, points: [number, number][] = [], mine = (i: number) => groups.includes(skin.groups[i * 4]!);
  for (let t = 0; t < skin.indices.length; t += 3) {
    for (const [a, b] of [[0, 1], [1, 2], [2, 0]] as const) {
      const p = skin.indices[t + a]!, q = skin.indices[t + b]!;
      if (!mine(p) || !mine(q)) continue;
      const dp = positions[p * 3 + 2]! - z, dq = positions[q * 3 + 2]! - z;
      if (dp * dq >= 0) continue;
      const k = dp / (dp - dq);
      points.push([positions[p * 3]! + (positions[q * 3]! - positions[p * 3]!) * k, positions[p * 3 + 1]! + (positions[q * 3 + 1]! - positions[p * 3 + 1]!) * k]);
    }
  }
  return around(points);
}

const hanging = (side: Side) => ({ ...STANDING, arms: { ...STANDING.arms, [side]: ZERO_ARM } });

describe('the skin fitted to the person', () => {
  for (const { id, side, forearmGirthMm } of ARMS) {
    const fitted = fittedFor(id), posed = poseBody(fitted, hanging(side)), positions = poseSkin(skin, posed);

    it(`stands ${HEIGHT_MM} mm tall on the floor, fitted to arm ${id}`, () => {
      let lowest = Infinity, highest = -Infinity;
      for (let i = 2; i < positions.length; i += 3) { lowest = Math.min(lowest, positions[i]!); highest = Math.max(highest, positions[i]!); }
      expect(Math.abs(highest - HEIGHT_MM)).toBeLessThan(1);
      expect(Math.abs(lowest)).toBeLessThan(1);
    });

    it(`is as big round as arm ${id} at the forearm and the upper arm`, () => {
      const joints = armJoints(posed, side), forearm = [groupOf('lowerarm01', side), groupOf('lowerarm02', side)];
      const lengthMm = joints.elbow[2] - joints.wrist[2], upperMm = joints.shoulder[2] - joints.elbow[2];
      // The forearm is biggest round in its third nearest the elbow; the upper arm is measured halfway along.
      const widest = Math.max(...[0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4].map(share => girthAt(positions, forearm, joints.elbow[2], share * lengthMm)));
      expect(Math.abs(widest / forearmGirthMm - 1)).toBeLessThan(GIRTH_SHARE);
      const upper = girthAt(positions, [groupOf('upperarm01', side), groupOf('upperarm02', side)], joints.shoulder[2], upperMm / 2);
      expect(Math.abs(upper / (1.1 * forearmGirthMm) - 1)).toBeLessThan(GIRTH_SHARE);
    });
  }
});

describe('the body making way for the lifelike forearm and hand', () => {
  for (const { id, side } of ARMS) {
    it(`keeps arm ${id}'s forearm only to 65 mm past the elbow, and the other arm whole`, () => {
      const fitted = fittedFor(id), posed = poseBody(fitted, hanging(side)), positions = poseSkin(skin, posed);
      const kept = trimmedIndices(skin, fitted, side, 65), elbowZ = armJoints(posed, side).elbow[2];
      const other: Side = side === 'left' ? 'right' : 'left';
      const designed = new Set(['lowerarm01', 'lowerarm02', 'hand'].map(part => groupOf(part, side)));
      const otherHand = groupOf('hand', other);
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
