/* The overview's sentence about the plant, read from a car plant shift. */
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation } from '../sim';
import { situation, stepsFor } from './words';

describe('what is going on', () => {
  // Intent: the overview never calls a plant running when nothing in it works. Review finding: a line where every
  // station waited on another read as running.
  it('says no station is working when the closure panels stop coming and every station waits', () => {
    const plant = { ...carPlant, scenario: [], sources: carPlant.sources.filter(source => source.id !== 'closure-skins') };
    const sim = createSimulation(plant, { seed: 7 });
    advance(sim, 3600);
    expect(situation(sim)).toEqual({
      tone: 'stopped',
      headline: 'No station is working: each one is blocked or waiting for parts.',
      lines: ['1 body made, 60 planned by now.'],
    });
  });

  // Intent: each role sees only what it may (standing direction on roles); an administrator sees no alarms, so is not
  // shown the step that answers one. Review finding: the administrator was offered the alarm's acknowledge step.
  it('offers the administrator no step that answers an alarm', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
    advance(sim, 12 * 60 + 1);
    expect(stepsFor(sim, 'luis').mine.map(step => step.text)).toEqual(['Acknowledge A-0001 at Framing station']);
    const admin = stepsFor(sim, 'alex');
    expect([...admin.mine, ...admin.others.map(({ step }) => step)].map(step => step.action)).not.toContain('acknowledge');
  });
});
