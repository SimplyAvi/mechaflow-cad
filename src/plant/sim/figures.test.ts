/* Each shop's availability, as the column beside the floor map shows it. */
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation, plantFigures, shopFigures, type PlantDefinition } from './index';

const shops = (sim: ReturnType<typeof createSimulation>) => Object.fromEntries(shopFigures(sim).map(shop => [shop.area, shop]));

describe('shop figures', () => {
  // Intent: a stop counts against the shop it is in. Inline measuring is the body shop's last station, so with nobody
  // to repair it the body shop is down from its fault at 10 minutes to the 40 minutes read; the press shop that
  // fills up behind it and the paint shop that runs dry after it are waiting, not down.
  it('counts a stop at a shop\'s last station against that shop alone', () => {
    const def: PlantDefinition = { ...carPlant, scenario: [{ at: 10 * 60, station: 'inspection', equipment: 'gauging', mode: 'calibration' }] };
    const sim = createSimulation(def, { seed: 7, simulated: [] });
    advance(sim, 40 * 60);
    const { press, body, paint } = shops(sim);
    expect(body).toMatchObject({ name: 'Body shop', downSeconds: 30 * 60, availability: 0.25, stopped: 1 });
    expect(press).toMatchObject({ downSeconds: 0, availability: 1, stopped: 0 });
    expect(paint).toMatchObject({ downSeconds: 0, availability: 1, stopped: 0 });
    expect(press.waiting + paint.waiting).toBeGreaterThan(0);
  });

  // Intent: a shop whose last station still sends work on is not down, though a station in it has stopped: the
  // framing station faults at 12 minutes, and a second later inline measuring is still working through the bodies
  // already past it.
  it('leaves a shop up while its last station still works', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
    advance(sim, 12 * 60 + 1);
    expect(sim.stations.framing.status).toBe('faulted');
    expect(sim.stations.inspection.status).toBe('working');
    expect(shops(sim).body).toMatchObject({ downSeconds: 0, availability: 1, stopped: 1 });
  });

  // Intent: the figures beside the map agree on the opening screen; the plant read 0% available while every shop read
  // 100% before any time had passed.
  it('reads the plant and every shop fully available before any time has passed', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
    expect(plantFigures(sim).availability).toBe(1);
    expect(shopFigures(sim).map(shop => shop.availability)).toEqual(carPlant.areas.map(() => 1));
  });
});
