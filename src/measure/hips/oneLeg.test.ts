/* The hip assist for one leg. The captain asked that the suit be malleable to one arm, two arms, one foot or two, so that it is
 * useful: one cord, hip frame, knee frame, thigh cuff and shank cuff on the chosen leg, the wearer's strength given per leg
 * so the other leg carries its own share, the harness and belt checked for the uneven pull of one cord, and a check that
 * fails, saying what would pass, when one cord cannot give enough help. The expected figures are worked by hand from the
 * inputs: the parts' grams each, the comfort figures of Yandell et al. (2020) the breakaway pull is made from, and the
 * moments the simulated body asks of each leg. */
import { describe, expect, it } from 'vitest';
import { METRIC } from '../../units/units';
import { hipsDesign, PULL_CAP_N, WEARERS, type Wearer } from './design';
import { play } from './scenarios';
import { giveWay } from './sim';
import { hipsStandard, phasesOf } from './standard';
import { wornAt } from './worn';

const middling = WEARERS[1];
const large = WEARERS[2];
/** A suit on the left leg, whose strength is the wearer's 70%, and a healthy right leg: the suit's own purpose. */
const leftOnly: Wearer = { ...middling, legs: 'left', legStrength: [0.7, 1] };
const rightOnly: Wearer = { ...middling, legs: 'right', legStrength: [1, 0.7] };
/** Both legs at 70%, with a cord on the left only: one cord cannot give both legs the help they need. */
const weakBoth: Wearer = { ...middling, legs: 'left', legStrength: [0.7, 0.7] };

const left = hipsStandard(leftOnly), right = hipsStandard(rightOnly), two = hipsStandard(middling);
const grams = (design: typeof left.design, id: string) => design.parts.find(part => part.id === id)!.grams;

describe('a suit with one cord', () => {
  it('passes every check for a left leg and for a right leg with a healthy leg beside it', () => {
    expect(left.failures.map(check => check.id)).toEqual([]);
    expect(right.failures.map(check => check.id)).toEqual([]);
    expect(left.design.fitted).toEqual([true, false]);
    expect(right.design.fitted).toEqual([false, true]);
  });

  it('has one hip frame, one knee frame, one thigh cuff and one shank cuff, 120, 150, 80 and 80 g', () => {
    // The frame parts' estimates are per leg: two legs 240, 300, 160 and 160 g.
    expect(['hip-frames', 'knee-frames', 'thigh-cuffs', 'shank-cuffs'].map(id => grams(left.design, id))).toEqual([120, 150, 80, 80]);
    expect(['hip-frames', 'knee-frames', 'thigh-cuffs', 'shank-cuffs'].map(id => grams(two.design, id))).toEqual([240, 300, 160, 160]);
    expect(left.design.parts.find(part => part.id === 'hip-frames')!.name).toBe('One hip frame');
    expect(left.design.parts.find(part => part.id === 'ropes')!.name).toMatch(/^One rope, /);
    expect(left.design.parts.find(part => part.id === 'bands')!.name).toBe(left.design.cords.second ? 'Three latex bands' : 'Two latex bands');
  });

  it('weighs one rope and the bands of one cord: half the two-cord suit’s, to a gram of rounding', () => {
    expect(Math.abs(2 * grams(left.design, 'ropes') - grams(two.design, 'ropes'))).toBeLessThanOrEqual(1);
    // One cord is fitted on its own, so its bands are not exactly half: between a third and two thirds.
    expect(grams(left.design, 'bands')).toBeGreaterThan(grams(two.design, 'bands') / 3);
    expect(grams(left.design, 'bands')).toBeLessThan(grams(two.design, 'bands') * 2 / 3);
    expect(left.design.massKg).toBeLessThan(two.design.massKg - 0.4);
  });

  it('pulls on the chosen leg alone, up to the same cap as each of two cords, and never on the other', () => {
    for (const run of [left.design.runs.rise, left.design.runs.sit]) {
      expect(run.frames.every(f => f.tension[1] === 0 && f.state[1] === 'loose')).toBe(true);
    }
    expect(left.design.pulls.peak).toBeCloseTo(PULL_CAP_N, 6);
    expect(Math.max(...right.design.runs.rise.frames.map(f => f.tension[1]))).toBeCloseTo(PULL_CAP_N, 6);
    expect(right.design.runs.rise.frames.every(f => f.tension[0] === 0)).toBe(true);
  });

  it('gives the leg with no cord no help: its effort is its own muscles’ moment over its strength', () => {
    const { runs, strength } = left.design;
    for (const f of runs.rise.frames) {
      expect(f.assist.knee[1]).toBe(0);
      expect(f.effort.knee[1]).toBeCloseTo(f.sample.legs[1].kneeMoment / strength.knee[1], 9);
      expect(f.effort.hip[1]).toBeCloseTo(f.sample.legs[1].hipMoment / strength.hip[1], 9);
    }
  });

  it('keeps each leg’s own strength: 70% at the left, a healthy 100% at the right', () => {
    const { strength } = left.design;
    expect(strength.knee[0] / strength.knee[1]).toBeCloseTo(0.7, 9);
    expect(strength.hip[0] / strength.hip[1]).toBeCloseTo(0.7, 9);
    expect(left.design.shares).toEqual([0.7, 1]);
  });

  it('sizes the harness for one cord’s pull and puts all of it on one shoulder', () => {
    // The breakaway pull is half the shoulders' comfort limit of 621 − 245 = 376 N, in 10 N steps: 180 N, so a shoulder's
    // strap may carry 188 N and one cord hangs its 180 N from one shoulder alone.
    const harness = (design: typeof left.design) => design.fitting.find(piece => piece.id === 'chest-harness')!;
    expect(harness(left.design).forceN).toBe(180);
    expect(harness(two.design).forceN).toBe(360);
    expect(harness(left.design).seatedN).toBeCloseTo(left.design.pulls.seated, 9);
    expect(harness(two.design).seatedN).toBeCloseTo(2 * two.design.pulls.seated, 9);
    expect(left.design.uneven).toMatchObject({ loadedN: 180, unloadedN: 0, shoulderLimitN: 188 });
    expect(two.design.uneven).toMatchObject({ loadedN: 180, unloadedN: 180, shoulderLimitN: 188 });
    for (const standard of [left, two]) {
      expect(standard.checks.filter(check => check.id.startsWith('uneven-')).map(check => [check.id, check.pass])).toEqual([['uneven-shoulder', true], ['uneven-belt', true]]);
      expect(standard.design.uneven.beltKPa).toBeLessThanOrEqual(16);
    }
  });

  it('works every drill on the cord it has: a right-leg suit’s drills name the right cord and all pass', () => {
    expect(right.design.drills.every(drill => drill.pass)).toBe(true);
    expect(right.design.drills.find(drill => drill.id === 'cord-off')!.injected).toBe('The right cord breaks before the wearer stands up.');
    expect(left.design.drills.find(drill => drill.id === 'cord-off')!.injected).toBe('The left cord breaks before the wearer stands up.');
  });

  it('draws one cord, one hip frame and one slide, on the leg that has them', () => {
    const sample = left.design.moves.rise.samples[0]!;
    const suit = wornAt(left.design, sample, [0, 0], ['loose', 'loose'], { chair: false, suit: true }, METRIC);
    expect(suit.lines.filter(item => item.kind === 'cord').map(item => item.id)).toEqual(['cord-L']);
    expect(suit.lines.filter(item => item.id.startsWith('hip-frame-')).map(item => item.id)).toEqual(['hip-frame-L']);
    expect(suit.boxes.filter(box => box.id.startsWith('slide-')).map(box => box.id)).toEqual(['slide-L']);
    expect(suit.lines.filter(item => item.id.startsWith('shoulder-strap-'))).toHaveLength(2);
  });

  it('plays the tablet’s scenarios with one cord reading', () => {
    const played = play(left.design, 'stand-up');
    expect(played.frames.every(frame => frame.tension[1] === 0)).toBe(true);
    expect(Math.max(...played.frames.map(frame => frame.tension[0]))).toBeGreaterThan(100);
  });

  it('catches a giving knee with half the pull: the same cords on one leg let it bend deeper than on two', () => {
    // Each cord pulls its leg's knee by its lever and half its hip lever, so one cord gives the bend half of two cords'.
    const { worn, plan, cords, strength } = two.design;
    const oneCord = giveWay(worn, plan, { ...cords, fitted: [true, false] }, true, strength);
    expect(oneCord.deepest).toBeGreaterThan(two.design.buckle.steady.deepest);
  });
});

describe('a suit with one cord that cannot give enough help', () => {
  const weak = hipsStandard(weakBoth);

  it('fails the standing checks, and the leg with no cord’s own check', () => {
    const ids = weak.failures.map(check => check.id);
    expect(ids).toEqual(expect.arrayContaining(['other-leg', 'stands', 'sits', 'trained']));
    // The left leg has the cord and stands with it; it is the right leg, with its own muscles alone, that falls short.
    expect(weak.design.efforts.legs[0]!.today.knee).toBeLessThan(1);
    expect(weak.design.efforts.legs[1]!.today.hip).toBeGreaterThan(1);
  });

  it('says what would pass: the strength the other leg needs, and a cord on it too', () => {
    const stands = weak.checks.find(check => check.id === 'stands')!;
    expect(stands.fix).toMatch(/^One cord gives too little help\. What would pass: the right leg needs about \d+% of a healthy older adult’s strength, not 70%; or a cord on the right leg too would pass\./);
  });

  it('is true: with the strength it names the right leg passes, and a few points short it does not', () => {
    const named = Number(/needs about (\d+)%/.exec(weak.checks.find(check => check.id === 'stands')!.fix!)![1]) / 100;
    const ok = hipsStandard({ ...weakBoth, legStrength: [0.7, named] });
    expect(ok.failures.map(check => check.id)).toEqual([]);
    const short = hipsStandard({ ...weakBoth, legStrength: [0.7, named - 0.03] });
    expect(short.failures.map(check => check.id)).toContain('other-leg');
  });

  it('is true of the cord on the other leg too: the same wearer with two cords passes', () => {
    expect(hipsStandard({ ...weakBoth, legs: 'both' }).failures.map(check => check.id)).toEqual([]);
  });
});

describe('one cord on a large wearer', () => {
  // The Steady band's catch of a knee giving way takes both cords' pull for the largest simulated wearer.
  const standard = hipsStandard({ ...large, legs: 'left', legStrength: [0.7, 1] });

  it('fails the catch and says a cord on the right leg too would hold the knee', () => {
    const catching = standard.checks.find(check => check.id === 'catch')!;
    expect(catching.pass).toBe(false);
    expect(catching.fix).toMatch(/^One cord cannot hold the knee\. What would pass: a cord on the right leg too would hold it\./);
  });
});

describe('the suit core on one cord', () => {
  it('carries 180 N on the shoulders for one leg cord and 360 N for two, both under the 376 N they bear', () => {
    const shoulders = (d: typeof left.design) => d.core.checks.find(c => c.label === 'Weight on the shoulders')!;
    expect(shoulders(left.design).text).toMatch(/^180 N on the shoulders, under the 376 N they bear/);
    expect(shoulders(two.design).text).toMatch(/^360 N on the shoulders, under the 376 N they bear/);
  });
});

describe('standing up on one cord', () => {
  it('reads the fitted cord pull, not the empty leg being nothing', () => {
    const ph = phasesOf(left.design);
    expect(ph.mostN).toBeGreaterThan(left.design.cords.tidyN);
    expect(ph.mostN).toBe(Math.max(...left.design.runs.rise.frames.map(f => f.tension[0])));
  });

  it('weakens the suited knee, not the healthy one, for the weaker-knee stairs', () => {
    const ratio = (d: typeof left.design) => d.weak.strength.knee[0] / d.weak.strength.knee[1];
    // The weak left knee is 49% of its own leg's strength; the legs' strengths stand 70% to 100% on a left cord.
    expect(ratio(left.design)).toBeCloseTo(0.7 * 0.49, 9);
    expect(ratio(right.design)).toBeCloseTo(0.49 / 0.7, 9);
  });
});

describe('a design with no leg named', () => {
  it('names its slides and shank cuffs as it did before one leg was possible', () => {
    expect(two.design.parts.find(part => part.id === 'slides')!.name).toBe('Two slides and pull-tabs');
    expect(left.design.parts.find(part => part.id === 'slides')!.name).toBe('One slide and pull-tab');
    expect(two.design.parts.find(part => part.id === 'shank-cuffs')!.name).toBe('Two shank cuffs with breakaway links');
    expect(left.design.parts.find(part => part.id === 'shank-cuffs')!.name).toBe('One shank cuff with breakaway link');
  });

  it('has a cord on each leg, as before', () => {
    expect(two.design.fitted).toEqual([true, true]);
    expect(two.design.shares).toEqual([0.7, 0.7]);
    expect(two.checks.find(check => check.id === 'other-leg')).toBeUndefined();
  });

  it('will not work a leg whose strength is nothing', () => {
    expect(() => hipsDesign({ ...middling, legStrength: [0.7, 0] })).toThrow('Each leg needs a strength above nothing.');
  });
});
