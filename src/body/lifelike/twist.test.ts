// @vitest-environment node
/// <reference types="node" />
/* A limb's skin turned about its own length. Intent: what is worn on the arm moves with the body's pose, and a forearm
 * turns palm up or palm down along its length, the wrist end going round with the hand and the elbow end staying with the
 * upper arm (the standing rule that a person is a lifelike body with real anatomy and motion). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bodyFrames, fitBody, GROUP_NAMES, parseBodySkin, poseBody, type Vec3 } from './body';

const bytes = readFileSync(new URL('../../../public/body/skin.bin', import.meta.url));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vertex = (flat: Float32Array, i: number): Vec3 => [flat[i * 3]!, flat[i * 3 + 1]!, flat[i * 3 + 2]!];

describe('a forearm turned a quarter about its length', () => {
  // A middling adult, standing as the mesh stands; only the left forearm is twisted.
  const body = fitBody(skin, { heightMm: 1700, massKg: 72 }), frames = bodyFrames(body, { turns: {} });
  const still = new Float32Array(body.vertexCount * 3), turned = new Float32Array(body.vertexCount * 3);
  poseBody(body, frames, still);
  poseBody(body, frames, turned, { 'forearm.L': Math.PI / 2 });
  const elbow = body.pivots['forearm.L'], wrist = body.tips['forearm.L'], length = Math.hypot(...sub(wrist, elbow));
  const axis = sub(wrist, elbow).map(v => v / length) as Vec3;
  /** A point's place along the forearm from the elbow, and its offset square to the forearm's middle line. */
  const about = (point: Vec3) => {
    const from = sub(point, elbow), along = dot(from, axis);
    return { along, off: sub(from, axis.map(v => v * along) as Vec3) };
  };
  const forearm = GROUP_NAMES.indexOf('forearm.L');
  const alone = [...Array(body.vertexCount).keys()].filter(i => body.group[i * 4] === forearm && body.weight[i * 4]! > 0.999);

  it('turns each point of its skin by its share of the way from the elbow to the wrist, no nearer or further from its middle line', () => {
    let checked = 0;
    for (const i of alone) {
      const before = about(vertex(still, i)), after = about(vertex(turned, i)), radius = Math.hypot(...before.off);
      if (radius < 5) continue;
      const share = Math.min(1, Math.max(0, before.along / length));
      expect(after.along).toBeCloseTo(before.along, 3);
      expect(Math.hypot(...after.off)).toBeCloseTo(radius, 3);
      // The angle between where the point was and where it is, round the middle line: the quarter turn times the share.
      const angle = Math.acos(Math.min(1, dot(before.off, after.off) / (radius * radius)));
      expect(angle).toBeCloseTo(share * Math.PI / 2, 3);
      checked++;
    }
    expect(checked).toBeGreaterThan(30);
  });

  it('turns the skin by the wrist with the right hand rule about the line from elbow to wrist', () => {
    const i = alone.reduce((best, j) => about(vertex(still, j)).along > about(vertex(still, best)).along ? j : best);
    const before = about(vertex(still, i)).off, after = about(vertex(turned, i)).off;
    const cross: Vec3 = [before[1] * after[2] - before[2] * after[1], before[2] * after[0] - before[0] * after[2], before[0] * after[1] - before[1] * after[0]];
    expect(dot(cross, axis)).toBeGreaterThan(0);
  });

  it('leaves every point no forearm moves where it stood', () => {
    for (let i = 0; i < body.vertexCount; i++) {
      const carriedByIt = [0, 1, 2, 3].some(k => body.group[i * 4 + k] === forearm && body.weight[i * 4 + k]! > 0);
      if (!carriedByIt) expect(vertex(turned, i)).toEqual(vertex(still, i));
    }
  });
});
