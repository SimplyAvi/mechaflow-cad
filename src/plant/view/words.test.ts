/* The overview's sentence about the plant, read from a car plant shift. */
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation } from '../sim';
import { situation } from './words';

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
});
