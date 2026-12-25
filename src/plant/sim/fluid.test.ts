/* The same plant layer running a plant measured in litres: a batch mixing vessel blends water and syrup, holds each
 * batch until a quality inspector tests and releases it, and a filler packs it in cases of bottles. The layer serves
 * any plant this way, not only one that counts cars. */
import { describe, expect, it } from 'vitest';
import { advance, createSimulation, level, perform, pendingSteps, runUntil, type PlantDefinition } from './index';

const BATCH_LITRES = 2000;
const CASE_LITRES = 24 * 0.5;

const drinksPlant: PlantDefinition = {
  id: 'drinks-sample',
  name: 'Lemonade blending and filling',
  summary: 'Blends lemonade in batches and fills it into half-litre bottles, 24 to a case.',
  product: { name: 'Case of lemonade', unit: 'case', units: 'cases', measure: 'count' },
  taktSeconds: 8,
  idealCycleSeconds: 6,
  shiftSeconds: 8 * 3600,
  shiftStart: { hour: 6, minute: 0 },
  areas: [{ id: 'process', name: 'Process hall', does: 'Blends and fills.' }],
  buffers: [
    { id: 'water', name: 'Treated water tank', capacity: 10000, measure: 'litre', kind: 'tank', area: 'process' },
    { id: 'syrup', name: 'Syrup tank', capacity: 3000, measure: 'litre', kind: 'tank', area: 'process' },
    { id: 'blend', name: 'Blend holding tank', capacity: 4000, measure: 'litre', kind: 'tank', area: 'process' },
    { id: 'cases', name: 'Finished cases', capacity: 100000, measure: 'count', kind: 'conveyor', area: 'process' },
  ],
  sources: [
    { id: 'water-supply', name: 'Water treatment', into: 'water', quantity: 1000, unitName: 'Water' },
    { id: 'syrup-delivery', name: 'Syrup delivery', into: 'syrup', quantity: 1000, unitName: 'Syrup lot' },
  ],
  stations: [
    {
      id: 'mixer', name: 'Mixing vessel', area: 'process', kind: 'batch-vessel', cycleSeconds: 20 * 60,
      does: 'Doses water and syrup by weight and stirs them into one batch.',
      inputs: [{ buffer: 'water', take: 1600 }, { buffer: 'syrup', take: 400 }],
      output: { buffer: 'blend', make: BATCH_LITRES, unitName: 'Batch' },
      quality: { hold: { reason: 'the lab checks its sugar content and acidity' } },
      equipment: [{ id: 'agitator', name: 'Agitator', kind: 'machine', does: 'Stirs the batch.', failureModes: [] }],
    },
    {
      id: 'filler', name: 'Bottle filler', area: 'process', kind: 'filler', cycleSeconds: 6,
      does: 'Fills, caps and packs 24 half-litre bottles at a time.',
      inputs: [{ buffer: 'blend', take: CASE_LITRES }],
      output: { buffer: 'cases', make: 1, unitName: 'Case' },
      equipment: [{
        id: 'valves', name: '24 filling valves', kind: 'machine', does: 'Fill by flow meter.',
        signals: [{
          id: 'seal-wear', name: 'Valve seal wear', unit: '%', start: 0, warn: 60, limit: 100, risePerCycle: 0.5,
          basis: { text: 'This sample plant\'s own figure, sized so a seal wears out in two batches.', estimate: true },
        }],
        failureModes: [{
          id: 'seal-leak', name: 'Valve seal leak', cause: 'wear', signal: 'seal-wear', effect: 'stop', priority: 'high',
          repair: { minutes: 20, by: 'maintenance', steps: ['Change the valve seals'], resets: ['seal-wear'], lockout: true },
        }],
      }],
    },
  ],
  sinks: ['cases'],
  people: [
    { id: 'ana', name: 'Ana Ruiz', role: 'operator' },
    { id: 'ben', name: 'Ben Okafor', role: 'quality' },
  ],
};

describe('a plant measured in litres', () => {
  // Intent: the plant layer is shared with plants that make liquids, measured in litres, with batches held for a
  // quality release; a liquid plant runs on it without a layer of its own.
  it('holds each batch until a quality inspector releases it, then fills it into cases that name their batch', () => {
    const sim = createSimulation(drinksPlant, { seed: 3, simulated: ['operator'] });
    advance(sim, 20 * 60 + 1);
    expect(sim.stations.mixer.status).toBe('held');
    expect(level(sim, 'blend')).toBe(0);
    expect(sim.stations.filler.status).toBe('starved');
    const release = pendingSteps(sim).find(step => step.action === 'release-hold')!;
    expect(release.roles).toEqual(['quality']);
    expect(perform(sim, 'ana', 'release-hold', { station: 'mixer' }).ok).toBe(false);

    expect(perform(sim, 'ben', 'release-hold', { station: 'mixer' }).ok).toBe(true);
    expect(level(sim, 'blend')).toBeCloseTo(BATCH_LITRES - CASE_LITRES, 6);
    advance(sim, sim.now + 10 * 60);
    const filler = sim.stations.filler;
    const filling = (filler.current ?? []).reduce((sum, unit) => sum + unit.quantity, 0);
    const packed = (sim.finished.length + filler.out.length) * CASE_LITRES;
    expect(level(sim, 'blend') + filling + packed).toBeCloseTo(BATCH_LITRES, 6);
    expect(sim.finished[0].unit.lot).toBe('Batch 0001');
    expect(level(sim, 'water')).toBeLessThanOrEqual(10000);
  });

  // Intent: the same crew rule holds in any plant: when nobody at the screen is a quality inspector, the simulated
  // inspector releases the batch after the time its test takes.
  it('has the simulated inspector release batches when nobody at the screen may', () => {
    const sim = createSimulation(drinksPlant, { seed: 3 });
    expect(runUntil(sim, current => current.finished.length > 0, 2 * 3600)).toBe(true);
    const released = sim.log.find(entry => entry.kind === 'action' && entry.text.includes('released'))!;
    expect(released).toMatchObject({ person: 'ben', at: 20 * 60 + 600 });
  });

  // Intent: wear, its warning and the stop it leads to work the same in a plant measured in litres, and every litre
  // stays accounted for while the filler stands. Review finding: the litres plant had no signal or failure to show it.
  it('warns of valve seal wear, stops the filler at the limit, and keeps the litres balanced while it stands', () => {
    const sim = createSimulation(drinksPlant, { seed: 3, simulated: ['operator', 'quality'] });
    expect(runUntil(sim, current => current.workOrders.length > 0, 4 * 3600)).toBe(true);
    const order = sim.workOrders[0];
    expect(order).toMatchObject({ station: 'filler', mode: 'seal-leak', kind: 'predictive' });
    expect(sim.stations.filler.status).toBe('working');

    expect(runUntil(sim, current => current.stations.filler.fault !== null, 4 * 3600)).toBe(true);
    expect(order.kind).toBe('corrective');
    expect(sim.alarms.filter(alarm => alarm.workOrder === order.id).map(alarm => [alarm.kind, alarm.priority])).toEqual([['warning', 'low'], ['fault', 'high']]);
    advance(sim, sim.now + 3600);
    expect(sim.stations.filler.status).toBe('faulted');
    expect(sim.stations.mixer.out.length).toBeGreaterThan(0);

    const mixer = sim.stations.mixer;
    const filler = sim.stations.filler;
    const released = (mixer.made - mixer.out.length) * BATCH_LITRES;
    const filling = (filler.current ?? []).reduce((sum, unit) => sum + unit.quantity, 0);
    const packed = (sim.finished.length + filler.out.length) * CASE_LITRES;
    expect(level(sim, 'blend') + filling + packed).toBeCloseTo(released, 6);
  });
});
