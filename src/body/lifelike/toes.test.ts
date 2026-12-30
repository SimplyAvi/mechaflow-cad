// @vitest-environment node
/// <reference types="node" />
/* A foot bent at the ball. Asked: the lifelike body's drawn foot bends at the ball by the worked pitch, so on the stairs
 * its toes rest on the tread at push-off and at each toes-first landing instead of sinking into it (and the standing rule
 * that a person is a lifelike body with real anatomy and motion). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bodyFrames, carried, fitBody, GROUP_NAMES, parseBodySkin, poseBody, type ToeBend } from './body';

const bytes = readFileSync(new URL('../../../public/body/skin.bin', import.meta.url));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));

describe('a left foot bent 30° at the ball', () => {
  // A middling adult, standing as the mesh stands. The ball is where this body's sole bends: on the floor, 116 mm ahead
  // of the ankle, seven tenths of the way from its heel to its toes.
  const body = fitBody(skin, { heightMm: 1700, massKg: 72 }), bend: ToeBend = { ball: [116, 0], angle: Math.PI / 6 };
  const standing = bodyFrames(body, { turns: {} }), cos = Math.sqrt(3) / 2, sin = 0.5;
  const still = new Float32Array(body.vertexCount * 3), bent = new Float32Array(body.vertexCount * 3);
  poseBody(body, standing, still);
  poseBody(body, standing, bent, {}, { L: bend });
  const foot = GROUP_NAMES.indexOf('foot.L'), ankle = body.pivots['foot.L'];
  const alone = [...Array(body.vertexCount).keys()].filter(i => body.group[i * 4] === foot && body.weight[i * 4]! > 0.999);
  /** A point's offset from the line across the sole at the ball, mm forward and up, and its place along that line. */
  const from = (flat: Float32Array, i: number) => ({ ahead: flat[i * 3]! - bend.ball[0], up: flat[i * 3 + 2]! - bend.ball[1], along: flat[i * 3 + 1]! });
  /** The toes and the pad under them: the foot's skin ahead of the ball and lower than 45° from the line. */
  const forefoot = alone.filter(i => { const { ahead, up } = from(still, i); return ahead > 0 && up < ahead; });

  it('turns the toes and the pad under them up by the whole angle about the line across the sole at the ball', () => {
    for (const i of forefoot) {
      const before = from(still, i), after = from(bent, i);
      expect(after.ahead).toBeCloseTo(before.ahead * cos - before.up * sin, 3);
      expect(after.up).toBeCloseTo(before.ahead * sin + before.up * cos, 3);
    }
    expect(forefoot.length).toBeGreaterThan(100);
  });

  it('keeps every point of the foot as far from that line as it stood, and no further to either side', () => {
    for (const i of alone) {
      const before = from(still, i), after = from(bent, i);
      expect(Math.hypot(after.ahead, after.up)).toBeCloseTo(Math.hypot(before.ahead, before.up), 3);
      expect(after.along).toBe(before.along);
    }
  });

  it('leaves the heel and the ankle where they stood', () => {
    const behind = alone.filter(i => still[i * 3]! < ankle[0]);
    for (const i of behind) expect([bent[i * 3], bent[i * 3 + 1], bent[i * 3 + 2]]).toEqual([still[i * 3], still[i * 3 + 1], still[i * 3 + 2]]);
    expect(behind.length).toBeGreaterThan(50);
  });

  // The shin's lowest skin is moved a little by the foot, and the lines the bend is shared out between stand upright above
  // the forefoot so that none of it is turned: left leaning back, they would move the shin's skin by up to 0.7 mm.
  it('leaves all the skin above the ankle joint where it stood', () => {
    const above = [...Array(body.vertexCount).keys()].filter(i => still[i * 3 + 2]! > ankle[2]);
    for (const i of above) expect([bent[i * 3], bent[i * 3 + 1], bent[i * 3 + 2]]).toEqual([still[i * 3], still[i * 3 + 1], still[i * 3 + 2]]);
    const sharedWithTheFoot = above.filter(i => [0, 1, 2, 3].some(k => body.group[i * 4 + k] === foot && body.weight[i * 4 + k]! > 0));
    expect(sharedWithTheFoot.length).toBeGreaterThan(50);
  });

  it('leaves every point the left foot does not move where it stood', () => {
    const others = [...Array(body.vertexCount).keys()].filter(i => ![0, 1, 2, 3].some(k => body.group[i * 4 + k] === foot && body.weight[i * 4 + k]! > 0));
    for (const i of others) expect([bent[i * 3], bent[i * 3 + 1], bent[i * 3 + 2]]).toEqual([still[i * 3], still[i * 3 + 1], still[i * 3 + 2]]);
  });

  describe('and pitched 30° toes down at the ankle', () => {
    const frames = bodyFrames(body, { turns: { 'foot.L': [0, bend.angle, 0] } }), pitched = new Float32Array(body.vertexCount * 3);
    poseBody(body, frames, pitched, {}, { L: bend });
    const ball = carried(frames, 'foot.L', [bend.ball[0], ankle[1], bend.ball[1]]);

    it('leaves the toes and the pad under them level: moved with the ball and not turned', () => {
      for (const i of forefoot) {
        expect(pitched[i * 3]! - still[i * 3]!).toBeCloseTo(ball[0] - bend.ball[0], 3);
        expect(pitched[i * 3 + 2]! - still[i * 3 + 2]!).toBeCloseTo(ball[2] - bend.ball[1], 3);
      }
    });

    // The ankle is 116 mm behind the ball, so the sole under it and behind it is lifted more than 116 mm × sin 30°.
    it('lifts the heel above the ball', () => {
      const heel = alone.filter(i => still[i * 3]! < ankle[0]);
      expect(Math.min(...heel.map(i => pitched[i * 3 + 2]!)) - ball[2]).toBeGreaterThan(58);
    });
  });
});
