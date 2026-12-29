/* The car plant's overview at the end of a shift from seed 7 with the whole crew simulated: the cars that left with a
 * defect no check caught, and what the supervisor's handover says of them. */
import { beforeAll, describe, expect, it } from 'vitest';
import { advance, createSimulation, perform, plantOverview, type Overview, type Simulation } from '../../sim';
import { carPlant } from './index';

const SHIFT = 8 * 3600;

describe('the car plant\'s overview at 14:00', () => {
  let sim: Simulation;
  let overview: Overview;
  beforeAll(() => {
    sim = createSimulation(carPlant, { seed: 7 });
    advance(sim, SHIFT);
    overview = plantOverview(sim);
  }, 30_000);

  // Intent: quality checks and overviewing (brief: add the aspects the captain missed, such as quality checks). A
  // car with a defect its checks cannot see leaves the plant with it, and the shift log has one line for each among
  // hundreds; the overview lists them together, newest first, each with the defects the log names.
  it('lists each car that left with a defect no check caught, newest first, as the shift log records it', () => {
    const gone = sim.log.filter(entry => entry.kind === 'escaped');
    expect(gone.length).toBeGreaterThan(1);
    expect(overview.escapes.map(escape => [escape.at, `${escape.unit} left the plant with ${escape.defects.join(', ')}.`]))
      .toEqual(gone.map(entry => [entry.at, entry.text]).reverse());
    expect(overview.figures.escaped).toBe(gone.length);
  });

  // Intent: the shift handover (captain: a human in the loop when something is failing). The next shift hears how
  // many cars left with a defect, in the supervisor's handover, between the output and what is still open.
  it('counts them in the supervisor\'s handover', () => {
    const gone = sim.log.filter(entry => entry.kind === 'escaped').length;
    expect(perform(sim, 'dana', 'hand-over', { station: '', reason: '' }).ok).toBe(true);
    expect(sim.log.at(-1)!.text).toMatch(new RegExp(`^Dana Brooks handed the shift over: \\d+ cars made of \\d+ planned, OEE \\d+%; ${gone} cars left the plant with a defect no check caught; \\d+ work orders? open`));
  });
});
