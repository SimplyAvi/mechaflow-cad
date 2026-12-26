/* The hip assist's scenarios as the overseer's tablet plays them. The captain asked that the wearer, with some training,
 * gets up by themselves with no motor: the cords are hooked on by hand, which only works while they are loose. */
import { describe, expect, it } from 'vitest';
import { WEARERS, hipsDesign } from './design';
import { LEAD_S, play, shownAt, type ScenarioId } from './scenarios';

const design = hipsDesign(WEARERS[1]);

describe('hooking the cords on', () => {
  it('hooks on sitting back with the legs stretched out, and drawing the feet back readies them to stand', () => {
    const hook = play(design, 'hook-on'), start = hook.frames[0]!, end = hook.frames.at(-1)!;
    expect(start.state).toEqual(['released', 'released']);
    const hooked = hook.frames.find(f => f.state[0] !== 'released')!;
    expect(hooked.state).toEqual(['loose', 'loose']);
    expect(end.state).toEqual(['pulling', 'pulling']);
    // Seated upright again, the cords pull what they pull at the start of standing up.
    expect(end.tension[0]).toBeCloseTo(play(design, 'stand-up').frames[0]!.tension[0], 6);
    // The hips stay on the seat throughout.
    expect(hook.frames.every(f => f.sample.seated)).toBe(true);
  });

  it('will not hook on sitting upright, where the cords would already pull', () => {
    const tried = play(design, 'stand-up', [{ at: LEAD_S / 4, kind: 'release' }, { at: LEAD_S / 2, kind: 'rehook' }]);
    expect(shownAt(tried, LEAD_S / 2 + 0.05).state).toEqual(['released', 'released']);
    expect(tried.frames.at(-1)!.tension).toEqual([0, 0]);
  });
});

describe('a fall', () => {
  // A bug seen on the tablet: during a fall it gave the wearer's knee as using 264% of their strength.
  it('reports no share of the wearer’s strength while they fall', () => {
    for (const id of ['drill-fall-back', 'drill-fall-forward'] as const) {
      const fall = play(design, id);
      expect(fall.frames.length).toBeGreaterThan(1);
      expect(fall.frames.every(f => f.effort === null)).toBe(true);
    }
    expect(play(design, 'stand-up').frames.every(f => f.effort !== null)).toBe(true);
  });

  // A bug seen in the video: tipping backward in front of the chair, the wearer passed through it.
  it('is played away from the chair', () => {
    const shown = (id: ScenarioId) => play(design, id).scenario.chair;
    expect([shown('drill-fall-back'), shown('drill-fall-forward')]).toEqual([false, false]);
    expect([shown('stand-up'), shown('knee-gives')]).toEqual([true, true]);
  });
});
