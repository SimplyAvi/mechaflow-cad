/* Standing up from a chair on the lifelike body, which the hip assist is sized on. The captain asked for an assist that
 * helps a person stand up, shown on a lifelike simulated body moving as people do. */
import { describe, expect, it } from 'vitest';
import { reachOf, skeletonOf } from '../../body/lifelike/body';
import { rise, sideBody, sit, standardPlan, stopPath, work } from './rise';

const DEG = Math.PI / 180;
const person = { heightMm: 1700, massKg: 72 };
const skeleton = skeletonOf(person), body = sideBody(skeleton, reachOf(skeleton, 'belowHipMm')), plan = standardPlan(body);
const up = rise(body, plan);

describe('standing up from a knee-high chair', () => {
  it('keeps the weight over the feet once the hips leave the seat, and ends standing', () => {
    const off = up.samples.filter(s => !s.seated);
    expect(off[0]!.t).toBeCloseTo(plan.seatOff * plan.duration, 1);
    for (const leg of off.flatMap(s => s.legs)) {
      expect(leg.pressure).toBeGreaterThan(body.foot.heel);
      expect(leg.pressure).toBeLessThan(body.foot.toe);
    }
    for (const leg of up.samples.at(-1)!.legs) {
      expect(Math.abs(leg.knee)).toBeLessThan(DEG);
      expect(Math.abs(leg.hip)).toBeLessThan(DEG);
    }
  });

  it('asks the hips and knees together about what people need to stand up', () => {
    // Yoshioka et al. 2007 worked the least the hip and knee need between them to stand up as 1.53 N·m/kg, whatever the
    // speed; this movement is held to a quarter of it.
    const peak = (key: 'kneeMoment' | 'hipMoment') => Math.max(...up.samples.map(s => s.legs[0][key])) / person.massKg;
    expect(Math.abs((peak('kneeMoment') + peak('hipMoment')) / 1.53 - 1)).toBeLessThan(0.25);
  });
});

describe('sitting down and stopping part way up', () => {
  it('sits down by leaning the chest forward before the knees bend', () => {
    // The taught way to sit (SIT_LEAN): the monitor tells it from a knee giving way by the lean, so the trunk must be more
    // than 10° forward of standing before the knees bend at all.
    const down = sit(body, plan), straight = down.samples.filter(s => s.legs[0].knee < DEG);
    expect(Math.max(...straight.map(s => s.trunk - body.segments.trunk.restAngle))).toBeGreaterThan(10 * DEG);
    expect(down.samples.at(-1)!.seated).toBe(true);
  });

  it('goes back to the seat from part way up, slowing before it turns', () => {
    const at = plan.seatOff * plan.duration + 0.6, back = work(body, stopPath(body, plan, at), plan.seat, 'stop');
    const end = back.samples.at(-1)!, seated = up.samples[0]!;
    expect(end.seated).toBe(true);
    expect(end.legs[0].knee).toBeCloseTo(seated.legs[0].knee, 2);
    // The knees are straightening when the stop comes; they carry on a little, then are all but still a fifth of a second
    // on, rather than bending back at once.
    const near = (t: number) => back.samples.find(s => s.t >= t - 1e-9)!;
    const rate = (t: number) => near(t).legs[0].kneeRate;
    expect(rate(at)).toBeLessThan(0);
    expect(rate(at + 0.05)).toBeLessThan(0);
    expect(Math.abs(rate(at + 0.2))).toBeLessThan(Math.abs(rate(at)) / 2);
  });
});
