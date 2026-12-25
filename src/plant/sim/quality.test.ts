/* Quality checks in the car plant's body shop: the inline measuring cell rejects what it finds, the rework booth puts
 * it right and the body is measured again; and worn electrode caps left alone turn into weak welds. */
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation, plantFigures } from './index';

describe('quality checks', () => {
  // Intent: a quality check takes a bad body off the line to be put right, so it leaves the plant good, reworked.
  it('sends a rejected body to rework and measures it again before it leaves for paint', () => {
    const sim = createSimulation(carPlant, { seed: 7 });
    advance(sim, 8 * 3600);
    const rejected = sim.log.filter(entry => entry.kind === 'reject');
    expect(rejected.length).toBeGreaterThan(0);
    const reworked = sim.finished.filter(item => item.unit.reworked > 0);
    expect(reworked.length).toBeGreaterThan(0);
    expect(reworked.every(item => item.good)).toBe(true);
    const figures = plantFigures(sim);
    expect(figures.good - figures.firstPass).toBe(reworked.length);
    const body = reworked[0].unit.name;
    const order = sim.log.filter(entry => entry.text.includes(body)).map(entry => entry.kind);
    expect(order).toEqual(['reject', 'rework', 'finished']);
  });

  // Intent: a maintenance warning left alone turns into bad parts, and the measuring cell catches most of them.
  it('makes weak welds when nobody changes the worn caps, and the measuring rejects them', () => {
    // Maintenance is at the screen and leaves the cap change it was asked for.
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: ['operator', 'team-leader', 'quality', 'supervisor', 'engineer', 'admin'] });
    advance(sim, 4 * 3600);
    expect(sim.workOrders.find(order => order.station === 'respot' && order.mode === 'cap-wear')?.state).toBe('requested');
    expect(sim.stations.respot.madeBad).toBeGreaterThan(0);
    const weak = sim.log.filter(entry => entry.kind === 'reject' && entry.text.includes('Weak spot weld'));
    expect(weak.length).toBeGreaterThan(0);
  });

  // Intent: a quality check and its rework loop never stop the line for good. Review finding: with caps near their
  // limit, rejects filled the rework queue and the measuring queue until each waited on the other all shift.
  it('keeps measuring and reworking when bad bodies come faster than the rework booth puts them right', () => {
    const plant = structuredClone({ ...carPlant, scenario: [] });
    plant.stations.find(station => station.id === 'respot')!.equipment[0].signals![0].initial = 7.9;
    const sim = createSimulation(plant, { seed: 7, simulated: ['operator', 'team-leader', 'quality', 'supervisor', 'engineer', 'admin'] });
    advance(sim, 3600);
    const madeInFirstHour = sim.finished.length;
    const reworkedInFirstHour = sim.stations.rework.reworked;
    advance(sim, 2 * 3600);
    expect(sim.finished.length).toBeGreaterThan(madeInFirstHour + 40);
    expect(sim.stations.rework.reworked).toBeGreaterThan(reworkedInFirstHour);
  });
});
