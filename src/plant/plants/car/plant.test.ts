/* The car plant against the car it builds: every line of the MF-1 parts list has its way into the car, and a shift
 * through all nine shops makes cars near the plan. */
import { describe, expect, it } from 'vitest';
import { mf1 } from '../../../car/design';
import { advance, checkDefinition, createSimulation, plantFigures } from '../../sim';
import { carPlant } from './index';

const route = (part: string) => carPlant.parts!.find(candidate => candidate.part === part);

describe('the car plant', () => {
  // Intent: the captain asked for every part the car needs and how each is made and assembled, so no line of the
  // parts list is left without a way into the car.
  it('has one route for each line of the MF-1 parts list', () => {
    const routed = carPlant.parts!.map(candidate => candidate.part).sort();
    expect(routed).toEqual(mf1.parts.map(part => part.id).sort());
  });

  // Intent: a made part runs through the processes the parts list names for it, in order, at stations that do them
  // and that lead to one another and on to the car.
  it('runs each made part through its processes at the stations that do them', () => {
    expect(checkDefinition(carPlant)).toEqual([]);
    for (const part of mf1.parts.filter(candidate => candidate.source === 'make')) {
      expect(route(part.id)!.steps.map(step => step.process), part.id).toEqual(part.process);
    }
    expect(route('engine.crankshaft')).toMatchObject({
      steps: [
        { station: 'crank-forge', process: 'hot-forging' },
        { station: 'crank-line', process: 'machining' },
        { station: 'crank-line', process: 'induction-hardening' },
        { station: 'crank-line', process: 'grinding' },
        { station: 'crank-line', process: 'balancing' },
      ],
      fittedAt: 'engine-assembly',
      join: 'bolted',
    });
    expect(route('body.side-inner')).toMatchObject({ steps: [{ station: 'press-hot', process: 'hot-stamping' }], fittedAt: 'sides', join: 'spot-welded', quantity: 2 });
  });

  // Intent: a bought part arrives from its suppliers at the station that fits it.
  it('delivers each bought part to the station that fits it', () => {
    expect(route('body.windshield')).toMatchObject({ steps: [], delivery: 'kit-ga-glazing', fittedAt: 'ga-glazing', join: 'bonded' });
    expect(route('fluids.engine-oil')).toMatchObject({ steps: [], delivery: 'engine-oil-supply', fittedAt: 'ga-fill', join: 'filled' });
    expect(route('controls.key-fob')).toMatchObject({ delivery: 'kit-eol-flash', fittedAt: 'eol-flash', join: 'loose', quantity: 2 });
  });

  // Intent: the whole plant runs as one: every shop works through the shift, the painted body meets its powertrain
  // module at the marriage, and the shift ends near its plan.
  it('makes cars near the plan with every shop working, the powertrain meeting the body at the marriage', () => {
    const sim = createSimulation(carPlant, { seed: 7 });
    advance(sim, 8 * 3600);
    const figures = plantFigures(sim);
    const idle = carPlant.stations.filter(station => !station.quality?.rework && sim.stations[station.id].made === 0).map(station => station.id);
    expect(idle).toEqual([]);
    expect(sim.stations['ga-marriage'].made).toBeGreaterThanOrEqual(sim.finished.length);
    expect(sim.finished.length).toBeGreaterThanOrEqual(0.9 * figures.target);
  });
});
