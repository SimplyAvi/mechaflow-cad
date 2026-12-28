/* A run to the next step taken in parts, as the plant screen takes a long one so the page answers between them, against
 * the same run taken in one go (docs/plant-simulation.md, Your next step). */
import { describe, expect, it } from 'vitest';
import { dishSoapPlant } from '../plants/dish-soap';
import { createSimulation, pendingSteps, ROLES, runPart, runUntil, stepKey, waitsForPerson, type Simulation } from './index';

const SHIFT = dishSoapPlant.shiftSeconds;
const shift = (): Simulation => createSimulation(dishSoapPlant, { seed: 7, simulated: ROLES.filter(role => role !== 'operator') });
const waiting = (sim: Simulation): string[] => pendingSteps(sim).filter(step => waitsForPerson(sim, step)).map(stepKey);
/** The screen's condition: a step waits for the operator that was not waiting when the run started. */
const somethingNew = (sim: Simulation) => {
  const before = new Set(waiting(sim));
  return (current: Simulation) => waiting(current).some(key => !before.has(key));
};
/** Everything a run changes, and the next draws of its random numbers. */
const state = (sim: Simulation) => {
  const { def: _def, random, ...rest } = sim;
  return { ...rest, draws: [random.next(), random.next(), random.next()] };
};

describe('a run to the next step', () => {
  // Intent: a long Run until something needs you keeps the page responsive by running in parts, and the
  // shift must come out as it did when one press ran it in one go: every seeded journey and film depends on that.
  it('taken in parts, paused after every moment, stops where one run does and leaves the same shift', () => {
    const whole = shift();
    const parts = shift();
    let pauses = 0;
    for (let press = 0; press < 3; press += 1) {
      expect(runUntil(whole, somethingNew(whole), SHIFT)).toBe(true);
      const holds = somethingNew(parts);
      let end = runPart(parts, holds, SHIFT, () => false);
      for (; end === 'paused'; end = runPart(parts, holds, SHIFT, () => false)) pauses += 1;
      expect(end).toBe('held');
      expect(parts.now).toBe(whole.now);
    }
    expect(pauses).toBeGreaterThan(0);
    expect(state(parts)).toEqual(state(whole));
  });
});
