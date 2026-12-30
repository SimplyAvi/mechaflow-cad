/* Standing up from a chair on the lifelike body, which the hip assist is sized on. The captain asked for an assist that
 * helps a person stand up, shown on a lifelike simulated body moving as people do. */
import { describe, expect, it } from 'vitest';
import { reachOf, skeletonOf } from '../../body/lifelike/body';
import { G, pointsOf, rise, riseTilts, sideBody, sit, spread, standardPlan, stopPath, work, type Path } from './rise';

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

// The captain asked that the hip assist work each leg's moments on its own, not shared equally between the legs.
describe('each leg worked on its own', () => {
  // Held still part way up, nothing accelerates, so what the legs carry is only the body's weight.
  const pose = riseTilts(body, plan, plan.seatOff * plan.duration + 0.3), still = (share: number): Path => ({ duration: 0.2, tilts: () => pose, seat: () => 0, share: () => share });
  const at = (share: number) => work(body, still(share), plan.seat, 'still').samples[10]!;
  const s = body.segments, weighs = G * (body.foot.massKg + s.shank.massKg + s.thigh.massKg + s.pelvis.massKg + s.trunk.massKg);
  // The pelvis and the trunk sit on the hips: their weights about the hip joint, forward of it extending.
  const points = pointsOf(body, pose), hip = points.hip[0];
  const upper = G * (s.pelvis.massKg * (points.centres.pelvis[0] - hip) + s.trunk.massKg * (points.centres.trunk[0] - hip));

  it('puts on each foot its own share of the body\'s weight', () => {
    // 0.408 is the weaker-knee wearer's left share standing up (Christiansen et al. 2013).
    const shifted = at(0.408);
    expect(shifted.legs[0].floor).toBeCloseTo(0.408 * weighs, 6);
    expect(shifted.legs[1].floor).toBeCloseTo(0.592 * weighs, 6);
  });

  it('has both hips together hold up the trunk and pelvis, however the weight is shared', () => {
    expect(upper).toBeGreaterThan(10);
    for (const share of [0.5, 0.408]) {
      const legs = at(share).legs;
      expect(legs[0].hipMoment + legs[1].hipMoment).toBeCloseTo(upper, 6);
    }
    const even = at(0.5).legs;
    expect(even[0].hipMoment).toBeCloseTo(upper / 2, 6);
    expect(even[1].hipMoment).toBeCloseTo(upper / 2, 6);
  });

  it('gives both legs the same moments standing up with the weight shared evenly', () => {
    for (const { legs } of up.samples) {
      expect(legs[1].kneeMoment).toBeCloseTo(legs[0].kneeMoment, 6);
      expect(legs[1].hipMoment).toBeCloseTo(legs[0].hipMoment, 6);
      expect(legs[1].ankleMoment).toBeCloseTo(legs[0].ankleMoment, 6);
    }
  });

  it('moves each foot\'s push within its own foot, and past it only on the foot that carries more', () => {
    const feet = [[-0.05, 0.03], [-0.05, 0.2]] as const;
    expect(spread(0.02, [0.5, 0.5], feet)).toEqual([0.02, 0.02]);
    // The left foot stops at its toes, 0.03; the right moves twice the rest so the two still move 0.06 on average.
    const [left, right] = spread(0.06, [0.5, 0.5], feet);
    expect(left).toBeCloseTo(0.03, 9);
    expect(right).toBeCloseTo(0.09, 9);
    // Both at their toes move 0.7 × 0.03 + 0.3 × 0.1 = 0.051 of 0.2 asked: the left, carrying 0.7, takes the 0.149 left
    // over, 0.149 / 0.7 = 0.2128571 past its toes.
    const [over, held] = spread(0.2, [0.7, 0.3], [[-0.05, 0.03], [-0.05, 0.1]]);
    expect(over).toBeCloseTo(0.2428571, 6);
    expect(held).toBeCloseTo(0.1, 9);
  });
});
