/* The hip assist's controller: how a person stops it, cuts its power, starts it again and repairs it, and what it does
 * itself when a knee gives way or the wearer falls. The captain asked for the control side: a person intervening, in the
 * loop when something fails, and repairs. */
import { describe, expect, it } from 'vitest';
import { startState, step, type ControlState, type Reading, type Settings } from './control';

const DEG = Math.PI / 180;
/** The middling simulated wearer's settings (design.ts): 330 N standing up, 430 N to catch, cut at 482 N. */
const settings: Settings = { maxN: 330, holdN: 20, transparentN: 5, catchN: 430, slewNps: 2000, catchSlewNps: 8000, cutN: 482 };
/** What the suit reads seated in a knee-high chair: knees at 88°, trunk near upright. */
const seated: Reading = { t: 0, trunk: 3 * DEG, trunkRate: 0, knee: [88 * DEG, 88 * DEG], kneeRate: [0, 0], kneeByCable: [88 * DEG, 88 * DEG], hipsOnSeat: true, tension: [5, 5], motorC: 35, battery: 0.8, link: true, driftMm: 0, stop: false, powerOff: false };
/** Part way up: hips off the seat, knees at 70° straightening, trunk coming back from its lean. */
const rising: Reading = { ...seated, trunk: 24 * DEG, trunkRate: -66 * DEG, knee: [70 * DEG, 70 * DEG], kneeRate: [-100 * DEG, -100 * DEG], kneeByCable: [70 * DEG, 70 * DEG], hipsOnSeat: false, tension: [330, 330] };
const standingReading: Reading = { ...seated, knee: [0, 0], kneeByCable: [0, 0], hipsOnSeat: false, tension: [20, 20] };

const DT = 0.01;
/** The controller run over readings, one step each, each cord's load cell reading what was asked a step before, as a
 * drive that keeps up would; or the readings' own pull, where a test puts it wrong. */
function run(state: ControlState, readings: Reading[], follow = true): ControlState {
  return readings.reduce((s, r) => step(s, follow ? { ...r, tension: [...s.command] } : r, settings, DT), state);
}
const steps = (count: number, at: (i: number, t: number) => Reading, from = 0): Reading[] => Array.from({ length: count }, (_, i) => at(i, from + i * DT));
const risingState: ControlState = { ...startState(0), mode: 'rising', command: [330, 330], recent: [330, 330] };
const standingState: ControlState = { ...startState(0), mode: 'standing', command: [20, 20], recent: [20, 20] };

describe('a person stopping the suit', () => {
  it('lowers the wearer to the seat when Stop is pressed part way up, then turns the drives off', () => {
    let s = step(risingState, { ...rising, t: 1, stop: true }, settings, DT);
    expect(s.mode).toBe('lowering');
    expect(s.powered).toBe(true);
    s = run(s, steps(40, (_, t) => ({ ...seated, t: 1.01 + t })));
    expect(s.mode).toBe('stopped');
    s = run(s, steps(40, (_, t) => ({ ...seated, t: 1.5 + t })));
    expect(s.powered).toBe(false);
    expect(s.command).toEqual([0, 0]);
  });

  it('cuts the drives’ power at once when the overseer presses Power off, even part way up', () => {
    const s = step(risingState, { ...rising, t: 1, powerOff: true }, settings, DT);
    expect(s.powered).toBe(false);
    expect(s.command).toEqual([0, 0]);
  });

  it('starts again after a Stop only when Resume is held, and after a fault only once a technician signs off the repair', () => {
    const stopped = run({ ...startState(0) }, [{ ...seated, stop: true }, ...steps(40, (_, t) => ({ ...seated, t: 0.01 + t }))]);
    expect(stopped.powered).toBe(false);
    expect(step(stopped, { ...seated, t: 1 }, settings, DT).powered).toBe(false);
    const resumed = step(stopped, { ...seated, t: 1, resume: true }, settings, DT);
    expect([resumed.mode, resumed.powered]).toEqual(['seated', true]);

    const faulted = run(startState(0), steps(3, (_, t) => ({ ...seated, t, motorC: 85 })));
    expect(faulted.fault).toBe('motor-hot');
    expect(step(faulted, { ...seated, t: 1, resume: true }, settings, DT).mode).toBe('fault');
    const repaired = step(faulted, { ...seated, t: 1, repaired: true }, settings, DT);
    expect([repaired.mode, repaired.fault, repaired.powered]).toEqual(['seated', null, true]);
  });
});

describe('what it does by itself', () => {
  it('cuts the power within two steps when a cord pulls past its cut-off', () => {
    const s = run(risingState, steps(2, (_, t) => ({ ...rising, t: 1 + t, tension: [530, 330] })), false);
    expect([s.mode, s.fault, s.powered]).toEqual(['fault', 'over-tension', false]);
  });

  it('lowers the wearer when a cord goes slack part way up', () => {
    const s = run(risingState, steps(8, (_, t) => ({ ...rising, t: 1 + t, tension: [0, 330] })), false);
    expect([s.mode, s.fault]).toEqual(['lowering', 'cable-slack']);
  });

  it('keeps the fault it lowered the wearer for once seated, until a technician signs off the repair', () => {
    let s = run(risingState, steps(8, (_, t) => ({ ...rising, t: 1 + t, tension: [0, 330] })), false);
    s = run(s, steps(60, (_, t) => ({ ...seated, t: 1.1 + t, tension: [0, 0] })), false);
    expect([s.mode, s.fault]).toEqual(['fault', 'cable-slack']);
    s = run(s, steps(60, (_, t) => ({ ...seated, t: 1.8 + t })));
    expect(s.powered).toBe(false);
    expect(step(s, { ...seated, t: 2.5, resume: true }, settings, DT).mode).toBe('fault');
    expect(step(s, { ...seated, t: 2.5, repaired: true }, settings, DT).mode).toBe('seated');
  });

  it('catches a knee bending fast with the chest upright, but helps a sit that the chest’s lean announced', () => {
    const buckling = (i: number, t: number): Reading => ({ ...standingReading, t, knee: [i * 1.2 * DEG, i * 1.2 * DEG], kneeRate: [120 * DEG, 120 * DEG] });
    expect(run(standingState, steps(8, buckling)).mode).toBe('catching');
    const cue = steps(40, (_, t) => ({ ...standingReading, t, trunk: 16 * DEG }));
    const leaned = run(standingState, cue);
    expect(leaned.mode).toBe('sitting');
    expect(run(leaned, steps(8, (i, t) => ({ ...buckling(i, t), trunk: 16 * DEG }), 0.4)).mode).toBe('sitting');
  });

  it('lets the cords go when the wearer falls, rather than holding them to the frame', () => {
    const falling = steps(10, (i, t) => ({ ...standingReading, t, trunk: (3 - 3 * i) * DEG, trunkRate: -120 * DEG }));
    const s = run(standingState, falling);
    expect(s.mode).toBe('fall');
    expect(s.command).toEqual([0, 0]);
  });

  it('stands down when the hips stay on the seat after a chest lift: a stretch, not a rise', () => {
    let s = run(startState(0), steps(30, (i, t) => ({ ...seated, t, trunk: (3 + i * 1.2) * DEG, trunkRate: 70 * DEG })));
    expect(s.mode).toBe('armed');
    s = run(s, steps(100, (i, t) => ({ ...seated, t, trunk: Math.max(3, 39 - i * 0.5) * DEG, trunkRate: -50 * DEG }), 0.3));
    expect(s.mode).toBe('seated');
    expect(s.command[0]).toBeLessThan(settings.maxN * 0.1);
  });
});
