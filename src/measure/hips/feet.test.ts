// @vitest-environment node
/// <reference types="node" />
/* The wearer's feet as the 3D view draws them on the stair. Asked: the lifelike body's drawn foot bends at the ball by the
 * worked pitch, so on the stairs its toes rest on the tread at push-off and at each toes-first landing instead of sinking
 * into it. Before, the whole drawn foot turned with the pitch and its toes went as far as 39 mm into the step. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bodyFrames, fitBody, parseBodySkin, poseBody } from '../../body/lifelike/body';
import { METRIC } from '../../units/units';
import { hipsDesign, WEARERS } from './design';
import type { MoveSample } from './rise';
import { HEEL_UP, type Way } from './stairs';
import { feetOf, soleAbove, wornAt } from './worn';

const bytes = readFileSync(new URL('../../../public/body/skin.bin', import.meta.url));
const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const DEG = Math.PI / 180;

describe.each(WEARERS.map(wearer => [wearer.name, hipsDesign(wearer)] as const))('the %s wearer’s drawn feet on the stair', (_, design) => {
  const body = fitBody(skin, design.wearer), feet = feetOf(body), drawn = new Float32Array(body.vertexCount * 3);
  /** The skin as the view draws it at a moment on the stair, and the stair's steps. */
  const draw = (way: Way, sample: MoveSample) => {
    const suit = wornAt(design, sample, [0, 0], ['loose', 'loose'], { chair: false, suit: false, stairs: way }, METRIC);
    poseBody(body, bodyFrames(body, suit.pose), drawn, {}, suit.toes);
    return suit.boxes;
  };

  it.each(['up', 'down'] as const)('going %s, no foot is drawn in a step and each foot that stands rests on its step', way => {
    let lowest = Infinity, highestStanding = -Infinity, pitched = 0;
    for (const sample of design.stairs[way].move.samples) {
      const steps = draw(way, sample);
      sample.legs.forEach((leg, i) => {
        const above = soleAbove(drawn, feet[i as 0 | 1], steps);
        lowest = Math.min(lowest, above);
        if (!leg.grounded) return;
        highestStanding = Math.max(highestStanding, above);
        if ((sample.tilts.legs[i as 0 | 1].foot ?? 0) > 15 * DEG) pitched++;
      });
    }
    // On the step is within half a millimetre: the drawn positions are 32-bit floats, good to a few ten-thousandths here.
    expect(lowest).toBeGreaterThan(-0.5);
    expect(highestStanding).toBeLessThan(0.5);
    // Standing feet were seen with the heel well up or the toes well down, not only level.
    expect(pitched).toBeGreaterThan(20);
  });

  /** The last moment worked before each foot leaves its step going up: its push-off's end, the heel as good as HEEL_UP
   * and the foot's load already passed to the other. */
  const pushOffs = () => {
    const { move } = design.stairs.up;
    return move.path.swings.map(swing => ({ leg: swing.leg, sample: move.samples[Math.floor(swing.start * 100 + 1e-6)]! }));
  };

  // A point of the sole behind the ankle is further from the ball than the ankle is, so the foot's pitch about the ball
  // lifts it more than the ankle's distance from the ball times the sine of the pitch.
  it('at the end of each push-off going up, lifts the heel by the worked pitch with the toes still on the step', () => {
    const { ankle, foot } = design.worn;
    for (const { leg, sample } of pushOffs()) {
      const steps = draw('up', sample), pitch = sample.tilts.legs[leg].foot!;
      expect(pitch).toBeGreaterThan(0.99 * HEEL_UP);
      const behindAnkle = feet[leg].filter(i => body.rest[i * 3]! < ankle[0] * 1000);
      const aheadOfBall = feet[leg].filter(i => body.rest[i * 3]! > foot.ball * 1000);
      expect(soleAbove(drawn, behindAnkle, steps)).toBeGreaterThan((foot.ball - ankle[0]) * 1000 * Math.sin(pitch));
      expect(Math.abs(soleAbove(drawn, aheadOfBall, steps))).toBeLessThan(0.5);
    }
  });

  // What the bend is for, and that the measure sees it: the worked toes, three tenths of the foot's length ahead of the
  // ball, would be 35 to 43 mm into the step on these wearers, and the skin's rounded toes at least 25 mm.
  it('turned as one piece by the same pitch, would be drawn 25 mm or more into the step at the end of each push-off', () => {
    for (const { leg, sample } of pushOffs()) {
      const suit = wornAt(design, sample, [0, 0], ['loose', 'loose'], { chair: false, suit: false, stairs: 'up' }, METRIC);
      poseBody(body, bodyFrames(body, suit.pose), drawn);
      expect(soleAbove(drawn, feet[leg], suit.boxes)).toBeLessThan(-25);
    }
  });
});
