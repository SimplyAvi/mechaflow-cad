/* The hip assist's scenarios as the overseer's tablet plays them. The captain asked that the wearer, with some training,
 * gets up by themselves with no motor: the cords are hooked on by hand, which only works while they are loose. */
import { describe, expect, it } from 'vitest';
import { WEARERS, hipsDesign } from './design';
import { LEAD_S, play, refusedHook, scenariosOf, shownAt, type ScenarioId } from './scenarios';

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
    // The tablet says it was not hooked on from the press on, and not before.
    expect([refusedHook(tried, LEAD_S / 2 - 0.1), refusedHook(tried, LEAD_S / 2), refusedHook(tried, LEAD_S / 2 + 0.5)]).toEqual([false, true, true]);
  });

  // Letting go after hooking on is not a refused hook; reading it as one would tell the overseer the cords never hooked on.
  it('says nothing of a refused hook when the cords hooked on and were let go after', () => {
    const hooked = play(design, 'hook-on').frames.find(f => f.state[0] !== 'released')!.t;
    const at = (t: number) => Math.round(t * 100) / 100;
    const again = play(design, 'hook-on', [{ at: at(hooked + 0.1), kind: 'release' }, { at: at(hooked + 0.3), kind: 'rehook' }, { at: at(hooked + 0.5), kind: 'release' }]);
    const end = again.frames.at(-1)!;
    expect(end.state).toEqual(['released', 'released']);
    expect(refusedHook(again, end.t)).toBe(false);
  });
});

describe('a fall', () => {
  // A fall's movement is scripted, not worked from the forces, so a share of strength read from it would be meaningless.
  it('reports no share of the wearer’s strength while they fall', () => {
    for (const id of ['drill-fall-back', 'drill-fall-forward'] as const) {
      const fall = play(design, id);
      expect(fall.frames.length).toBeGreaterThan(1);
      expect(fall.frames.every(f => f.effort === null)).toBe(true);
    }
    expect(play(design, 'stand-up').frames.every(f => f.effort !== null)).toBe(true);
  });

  // A fall is scripted with no contact, so a chair behind the wearer would be passed through.
  it('is played away from the chair', () => {
    const shown = (id: ScenarioId) => play(design, id).scenario.chair;
    expect([shown('drill-fall-back'), shown('drill-fall-forward')]).toEqual([false, false]);
    expect([shown('stand-up'), shown('knee-gives')]).toEqual([true, true]);
  });
});

describe('the tablet’s alerts', () => {
  const ofId = (frame: { alerts: { id: string; t: number; closed: number | null }[] }, id: string) => frame.alerts.filter(a => a.id === id).map(a => ({ t: a.t, closed: a.closed }));

  // Each let-go is its own event for the overseer, so a later one must not hide under an alert left open from the last.
  it('closes the let-go alert when the cords are hooked back on, and raises a new one when the tabs are pulled again', () => {
    const hooked = play(design, 'hook-on').frames.find(f => f.state[0] !== 'released')!.t;
    const at = (t: number) => Math.round(t * 100) / 100;
    const again = play(design, 'hook-on', [{ at: at(hooked + 0.1), kind: 'release' }, { at: at(hooked + 0.3), kind: 'rehook' }]);
    expect(ofId(again.frames.at(-1)!, 'let-go')).toEqual([{ t: 0, closed: hooked }, { t: at(hooked + 0.1), closed: at(hooked + 0.3) }]);
    expect(again.frames.at(-1)!.state).toEqual(['pulling', 'pulling']);
  });

  // A technician's sign-off repairs the fault only; whether a cord is let go stays the wearer's choice.
  it('closes a repaired fault on the sign-off and leaves a cord let go as it was', () => {
    const signed = play(design, 'drill-strap-slip', [{ at: 1, kind: 'release' }, { at: 1.5, kind: 'repaired' }]);
    const end = signed.frames.at(-1)!;
    expect(ofId(end, 'strap-slip')).toEqual([{ t: LEAD_S, closed: 1.5 }]);
    expect(ofId(end, 'let-go')).toEqual([{ t: 1, closed: null }]);
    expect(end.state).toEqual(['released', 'released']);
  });

  it('leaves a broken cord broken when the tabs are pulled, until its repair is signed off', () => {
    const pulled = play(design, 'drill-cord-off', [{ at: 1, kind: 'release' }, { at: 1.5, kind: 'repaired' }]);
    expect(shownAt(pulled, 1.2).state).toEqual(['snapped', 'released']);
    // Seated upright, the new cord pulls; the one let go stays let go.
    expect(shownAt(pulled, 1.6).state).toEqual(['pulling', 'released']);
  });
});

describe('a knee giving way', () => {
  // Steady and Rise share one knee monitor, so a give-way calls the overseer in both.
  it('calls the overseer in Steady and in Rise, and raises nothing without the suit', () => {
    const raised = (id: ScenarioId) => play(design, id).frames.at(-1)!.alerts.map(a => a.id);
    expect([raised('knee-gives'), raised('knee-gives-rise'), raised('knee-gives-bare')]).toEqual([['gave-way'], ['gave-way'], []]);
  });

  it('is shown without the suit only in the scenario without it', () => {
    expect(scenariosOf(design).filter(item => !item.suit).map(item => item.id)).toEqual(['knee-gives-bare']);
  });
});

describe('the stairs', () => {
  // The stairs are not judged by the share of strength they use (standard.ts), so the tablet shows each leg's own muscles'
  // moments there; each leg is worked on its own, so the standing leg's differ from the swinging leg's.
  it('plays up and down with each leg’s own muscle moments, apart, and no alert', () => {
    for (const id of ['stairs-up', 'stairs-down'] as const) {
      const played = play(design, id);
      expect(played.scenario.chair).toBe(false);
      expect(played.frames.every(f => f.effort === null && f.muscles !== undefined)).toBe(true);
      expect(Math.max(...played.frames.map(f => Math.abs(f.muscles!.knee[0] - f.muscles!.knee[1])))).toBeGreaterThan(0.5);
      expect(played.frames.at(-1)!.alerts).toEqual([]);
    }
  });
});
