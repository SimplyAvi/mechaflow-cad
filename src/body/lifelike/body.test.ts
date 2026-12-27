// @vitest-environment node
/// <reference types="node" />
/* The lifelike whole body that devices worn on a person are drawn and sized on (the standing rule that a person is a
 * lifelike body with real anatomy and motion). Guards that it is fitted to a person's height and weight, keeps its
 * joints where the classical figure has them, and moves its skin with its joints. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HEIGHT_OF } from '../proportions';
import { BODY, bodyFrames, fitBody, fits, GROUP_NAMES, jointOf, massOf, parseBodySkin, poseBody, volumeOf, type GroupName, type Vec3 } from './body';

const bytes = readFileSync(new URL('../../../public/body/skin.bin', import.meta.url));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

/** The three simulated people the hip assist is sized on: a small, a middling and a large adult. */
const PEOPLE = [{ heightMm: 1550, massKg: 55 }, { heightMm: 1700, massKg: 72 }, { heightMm: 1880, massKg: 100 }];
const distance = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const vertex = (flat: Float32Array, i: number): Vec3 => [flat[i * 3]!, flat[i * 3 + 1]!, flat[i * 3 + 2]!];

describe('the lifelike body’s assets', () => {
  it('are MakeHuman’s CC0 base mesh in 21 groups, every vertex weighted in full', () => {
    expect(BODY.source.license).toBe('CC0-1.0');
    expect(BODY.groups.map(g => g.name)).toEqual([...GROUP_NAMES]);
    expect(skin.positions.every(Number.isFinite)).toBe(true);
    expect(Math.max(...skin.indices)).toBe(BODY.skin.vertexCount - 1);
    for (let i = 0; i < BODY.skin.vertexCount; i++) {
      const sum = skin.weights[i * 4]! + skin.weights[i * 4 + 1]! + skin.weights[i * 4 + 2]! + skin.weights[i * 4 + 3]!;
      if (sum !== 255) throw new Error(`vertex ${i} weights add to ${sum}`);
    }
  });
});

describe('a body fitted to a person', () => {
  for (const person of PEOPLE) {
    it(`${person.heightMm} mm and ${person.massKg} kg: that tall, that heavy, its joints where the classical figure has them`, () => {
      const body = fitBody(skin, person);
      let top = -Infinity, bottom = Infinity;
      for (let i = 0; i < body.vertexCount; i++) { top = Math.max(top, body.rest[i * 3 + 2]!); bottom = Math.min(bottom, body.rest[i * 3 + 2]!); }
      expect(top).toBeCloseTo(person.heightMm, -0.5);
      expect(bottom).toBeCloseTo(0, -0.5);
      expect(volumeOf(body.rest, body.indices) * 1e-9 * BODY.densityKgM3 / person.massKg).toBeCloseTo(1, 3);
      // Drillis and Contini's shares of standing height, within 3% of the height: hip, knee, shoulder.
      for (const [joint, share] of [['thigh.L', HEIGHT_OF.hip], ['shank.L', HEIGHT_OF.knee], ['upperarm.L', HEIGHT_OF.shoulder]] as const) {
        expect(Math.abs(body.pivots[joint][2] / person.heightMm - share)).toBeLessThan(0.03);
      }
    });
  }

  it('shares its mass among the segments as Winter’s table does, its centre of mass at 55 to 58% of its height', () => {
    // D. A. Winter, Biomechanics and Motor Control of Human Movement, table 4.1: thigh 0.100, leg 0.0465, foot 0.0145 of
    // the whole mass, head, arms and trunk 0.678. The whole body's centre of mass stands at 55 to 58% of the height.
    const body = fitBody(skin, PEOPLE[1]!), frames = bodyFrames(body, { turns: {} });
    const share = (names: GroupName[]) => names.reduce((sum, name) => sum + massOf(body, frames, name).massKg, 0) / body.massKg;
    expect(share(['thigh.L'])).toBeCloseTo(0.1, 1);
    expect(share(['shank.L'])).toBeCloseTo(0.0465, 2);
    expect(share(['foot.L'])).toBeCloseTo(0.0145, 2);
    expect(share(GROUP_NAMES.filter(name => !/^(thigh|shank|foot)/.test(name)))).toBeCloseTo(0.678, 1);
    const height = GROUP_NAMES.reduce((sum, name) => { const m = massOf(body, frames, name); return sum + m.massKg * m.centre[2]; }, 0) / body.massKg;
    expect(height / body.heightMm).toBeGreaterThan(0.55);
    expect(height / body.heightMm).toBeLessThan(0.58);
  });

  it('turns about each segment’s centre of mass as Winter’s segments do', () => {
    // Winter, table 4.1: the radius of gyration about the centre of mass is 0.302 of the leg's length and 0.323 of the
    // thigh's. This body's thigh stops at the buttock's fold, which leaves its far mass out: it is held to a quarter.
    const body = fitBody(skin, PEOPLE[1]!), frames = bodyFrames(body, { turns: {} });
    const length = (from: GroupName, to: GroupName) => body.pivots[from][2] - body.pivots[to][2];
    expect(Math.abs(massOf(body, frames, 'shank.L').gyrationMm / (0.302 * length('shank.L', 'foot.L')) - 1)).toBeLessThan(0.1);
    expect(Math.abs(massOf(body, frames, 'thigh.L').gyrationMm / (0.323 * length('thigh.L', 'shank.L')) - 1)).toBeLessThan(0.25);
  });

  it('is refused for a weight far outside the height’s range', () => {
    expect(fits({ heightMm: 1700, massKg: 130 })).toBe(false);
    expect(() => fitBody(skin, { heightMm: 1700, massKg: 130 })).toThrow();
  });
});

describe('a posed body', () => {
  const body = fitBody(skin, PEOPLE[1]!);
  const hip = body.pivots['thigh.L'], knee = body.pivots['shank.L'], ankle = body.pivots['foot.L'];

  it('seated, has the knee out in front of the hip and the ankle under the knee', () => {
    // The thigh turned forward a quarter turn about the left-pointing axis, the shank back down.
    const frames = bodyFrames(body, { turns: { 'thigh.L': [0, -Math.PI / 2, 0], 'shank.L': [0, Math.PI / 2, 0] } });
    const thigh = distance(hip, knee), shank = distance(knee, ankle);
    const k = jointOf(body, frames, 'shank.L'), a = jointOf(body, frames, 'foot.L');
    expect(distance(jointOf(body, frames, 'thigh.L'), hip)).toBeLessThan(1e-6);
    expect(k[0] - hip[0]).toBeGreaterThan(0.95 * thigh);
    expect(Math.abs(k[2] - hip[2])).toBeLessThan(0.3 * thigh);
    expect(k[2] - a[2]).toBeGreaterThan(0.95 * shank);
  });

  it('moves the shank’s skin with the shank and leaves the other leg’s where it stood', () => {
    const frames = bodyFrames(body, { turns: { 'shank.L': [0, Math.PI / 2, 0] } });
    const posed = new Float32Array(body.vertexCount * 3);
    poseBody(body, frames, posed);
    const a = jointOf(body, frames, 'foot.L');
    let checked = 0;
    for (let i = 0; i < body.vertexCount; i++) {
      const g = body.group[i * 4]!, w = body.weight[i * 4]!;
      if (w < 0.999) continue;
      if (GROUP_NAMES[g] === 'shank.L') {
        // A point carried by the shank alone keeps its distance from the ankle, which the shank carries too.
        expect(distance(vertex(posed, i), a)).toBeCloseTo(distance(vertex(body.rest, i), ankle), 3);
        checked++;
      } else if (GROUP_NAMES[g] === 'shank.R') expect(distance(vertex(posed, i), vertex(body.rest, i))).toBeLessThan(1e-3);
    }
    expect(checked).toBeGreaterThan(30);
  });
});
