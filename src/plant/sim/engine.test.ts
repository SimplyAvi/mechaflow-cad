/* The plant's mechanics as a shift on the car plant's press and body shop shows them: wear signals, the warning and
 * work order they raise, stations stopping each other through their buffers, and the figures the shift is run by. */
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation, plantFigures, runUntil, type PlantDefinition, type SignalDef } from './index';

const withoutDrill: PlantDefinition = { ...carPlant, scenario: [] };
const capFace = (station: string): SignalDef =>
  carPlant.stations.find(candidate => candidate.id === station)!.equipment.find(equipment => equipment.id === 'welders')!.signals![0];

describe('the plant simulation', () => {
  // Intent: a run replays exactly, so a drill, a test and a film show the same shift every time.
  it('replays the same shift from the same seed', () => {
    const first = createSimulation(carPlant, { seed: 7 });
    const second = createSimulation(carPlant, { seed: 7 });
    advance(first, 2 * 3600);
    advance(second, 2 * 3600);
    expect(second.log).toEqual(first.log);
    expect(plantFigures(second)).toEqual(plantFigures(first));
  });

  // Intent: maintenance signals warn while the machine still runs, so maintenance can act before it fails.
  it('warns and asks for maintenance when a wear signal passes its warning level, and the station keeps running', () => {
    const sim = createSimulation(withoutDrill, { seed: 7, simulated: [] });
    expect(runUntil(sim, current => current.workOrders.some(order => order.kind === 'predictive'), 4 * 3600)).toBe(true);
    const order = sim.workOrders.find(candidate => candidate.kind === 'predictive')!;
    expect(order).toMatchObject({ station: 'respot', equipment: 'welders', mode: 'cap-wear', state: 'requested' });
    const alarm = sim.alarms.find(candidate => candidate.workOrder === order.id)!;
    expect(alarm).toMatchObject({ priority: 'low', kind: 'warning', active: true });
    // Review finding: the next step read "past its limit it makes bad bodys", though defects start at the warning level.
    expect(alarm.next).toBe('Plan "Change the electrode caps on every gun" soon: weak spot weld defects start past its warning level and grow as it nears its limit of 8 mm.');
    const signal = capFace('respot');
    const value = sim.stations.respot.signals['welders/cap-face'];
    expect(value).toBeGreaterThanOrEqual(signal.warn);
    expect(value).toBeLessThan(signal.limit);
    expect(['working', 'routine', 'blocked', 'starved']).toContain(sim.stations.respot.status);
  });

  // Intent: a station that stops holds up the line through its buffers: the cells before it fill up and wait, the
  // ones after it run out of work.
  it('blocks the stations before a stopped one and starves the ones after it', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
    advance(sim, 40 * 60);
    expect(sim.stations.framing.status).toBe('faulted');
    expect(sim.stations.underbody.status).toBe('blocked');
    expect(sim.stations.sides.status).toBe('blocked');
    expect(sim.stations.respot.status).toBe('starved');
    expect(sim.stations.closures.status).toBe('starved');
  });

  // Intent: the overview reads the shift the way a plant does: OEE is bodies made right the first time at the line's
  // ideal cycle over the time that passed, so a reworked body does not count as good (review finding), and the
  // shift's downtime is set against the station that caused it.
  it('works out OEE as bodies right the first time at the ideal cycle over the shift', () => {
    const sim = createSimulation(carPlant, { seed: 7 });
    advance(sim, 8 * 3600);
    const figures = plantFigures(sim);
    expect(figures.good).toBeGreaterThan(figures.firstPass);
    expect(figures.oee).toBeCloseTo((figures.firstPass * 57) / (8 * 3600), 10);
    expect(figures.target).toBe(480);
    expect(figures.availability).toBeLessThan(1);
    expect(figures.downtime[0]).toMatchObject({ station: 'framing', status: 'in-repair', seconds: 25 * 60 });
  });
});
