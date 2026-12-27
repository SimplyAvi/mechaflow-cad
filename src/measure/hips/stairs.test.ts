/* Stairs up and down on the lifelike body. The hip assist standard is asked to simulate stairs up and down and to work each
 * leg's moments on its own, not shared equally between the legs. The stair is the one Hood (2012) measured older adults
 * on: 185 mm rises, 280 mm goings, four rises to the landing. */
import { describe, expect, it } from 'vitest';
import { reachOf, skeletonOf } from '../../body/lifelike/body';
import { STAIR_MOMENTS, WEARERS } from './design';
import { sideBody, type P2 } from './rise';
import { soleOf, stairs, type Way } from './stairs';

const DEG = Math.PI / 180;
const RISE = 0.185, GOING = 0.28, RISES = 4;
const bodyOf = (person: { heightMm: number; massKg: number }) => { const skeleton = skeletonOf(person); return sideBody(skeleton, reachOf(skeleton, 'belowHipMm')); };

/** How far a sole is above Hood's stair at its lowest, m, below it if negative: each point of the sole over the step under
 * it, and each step's nosing under the sole where the sole passes over it. */
function aboveStair(way: Way, sole: readonly P2[]): number {
  const top = (step: number) => (way === 'up' ? step : RISES - step) * RISE;
  const under = (x: number) => x < 0 ? 0 : Math.min(RISES, Math.floor(x / GOING) + 1);
  let least = Math.min(...sole.map(([x, z]) => z - top(under(x))));
  for (let k = 0; k < RISES; k++) {
    const x = k * GOING;
    for (let i = 1; i < sole.length; i++) {
      const [a, b] = [sole[i - 1]!, sole[i]!];
      if (a[0] < x && b[0] >= x) least = Math.min(least, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]) - Math.max(top(k), top(k + 1)));
    }
  }
  return least;
}

describe.each(WEARERS.map(wearer => [wearer.name, wearer, bodyOf(wearer)] as const))('the %s wearer on the stair', (_, person, body) => {
  describe.each(['up', 'down'] as const)('going %s', way => {
    const ways = (['over', 'to'] as const).map(pattern => [pattern, stairs(body, { way, pattern, lead: 0, stair: { rise: RISE, going: GOING, rises: RISES } })] as const);

    it('climbs or drops the four rises, from standing still to standing still', () => {
      for (const [, move] of ways) {
        const first = move.samples[0]!, last = move.samples.at(-1)!;
        for (const leg of [0, 1] as const) expect(last.points.legs[leg].ankle[1] - first.points.legs[leg].ankle[1]).toBeCloseTo(way === 'up' ? 0.74 : -0.74, 9);
        for (const sample of [first, last]) for (const leg of sample.legs) expect(Math.abs(leg.knee)).toBeLessThan(DEG);
      }
    });

    // The 3D view draws each foot on this stair: a sole dipping into a step is a foot drawn through it.
    it('keeps every sole out of the stair, a millisecond at a time', () => {
      for (const [pattern, move] of ways) {
        let least = Infinity, at = '';
        for (let k = 0; k <= Math.round(move.duration * 1000); k++) {
          move.path.feet(k / 1000).forEach((foot, leg) => {
            const above = aboveStair(way, soleOf(body, foot.ankle, foot.pitch));
            if (above < least) { least = above; at = `${pattern}, leg ${leg} at ${k / 1000} s`; }
          });
        }
        expect(least, at).toBeGreaterThan(-1e-9);
      }
    });

    // Shared equally, each ankle would push off half the body's weight while one foot is in the air.
    it('puts the whole floor push on the foot that stands while the other swings, and its ankle pushes it', () => {
      const [, move] = ways[0];
      for (const swing of move.path.swings) {
        const sample = move.samples[Math.round((swing.start + swing.end) / 2 * 100)]!, stands = (1 - swing.leg) as 0 | 1;
        expect(sample.legs[swing.leg].floor).toBe(0);
        expect(sample.legs[stands].floor).toBeCloseTo(sample.floor, 6);
        expect(sample.legs[stands].ankleMoment).toBeGreaterThan(10 * Math.abs(sample.legs[swing.leg].ankleMoment));
      }
    });

    // Hood measured older adults going a foot to each step without the handrail. With a rigid foot and its push planned
    // under the ball of the foot the model asks up to 2.9 times as much of a joint (docs/hips-assist-standard.md); past
    // three and a half times is a spike of the path itself, such as a leg reaching straight as a step starts.
    it('asks of each joint no more than three and a half times what older adults need on the same stair', () => {
      const [, move] = ways[0];
      for (const joint of ['knee', 'hip', 'ankle'] as const) {
        const most = Math.max(...move.samples.flatMap(s => s.legs.map(leg => leg[`${joint}Moment`]))) / person.massKg;
        expect(most / STAIR_MOMENTS[way][joint], joint).toBeLessThan(3.5);
      }
    });
  });
});
