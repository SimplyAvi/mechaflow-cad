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

  // The heel is lifted HEEL_UP about the ball as a foot leaves its step. A point of the sole behind the ankle is further
  // from the ball than the ankle is, so it is lifted more than the ankle's distance from the ball times the sine of that.
  it('at the end of each push-off going up, lifts the heel by the worked pitch with the toes still on the step', () => {
    const { move } = design.stairs.up, { ankle, foot } = design.worn;
    for (const swing of move.path.swings) {
      const sample = move.samples[Math.round(swing.start * 100)]!, steps = draw('up', sample);
      const behindAnkle = feet[swing.leg].filter(i => body.rest[i * 3]! < ankle[0] * 1000);
      const aheadOfBall = feet[swing.leg].filter(i => body.rest[i * 3]! > foot.ball * 1000);
      expect(soleAbove(drawn, behindAnkle, steps)).toBeGreaterThan((foot.ball - ankle[0]) * 1000 * Math.sin(HEEL_UP));
      expect(Math.abs(soleAbove(drawn, aheadOfBall, steps))).toBeLessThan(0.5);
    }
  });
});
