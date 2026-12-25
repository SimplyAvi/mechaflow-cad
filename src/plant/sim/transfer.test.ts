/* Moving material on without making anything new of it: a tanker's load goes into a tank only when the tank can take
 * all of it, and what is drawn from the tank afterwards still names the delivery it came from. */
import { describe, expect, it } from 'vitest';
import { advance, createSimulation, level, type PlantDefinition } from './index';

const syrupRoom: PlantDefinition = {
  id: 'syrup-room-sample',
  name: 'Syrup room',
  summary: 'Unloads syrup tankers into a storage tank and doses the syrup out to the blending room.',
  product: { name: 'Syrup dose', unit: 'dose', units: 'doses', measure: 'kilogram' },
  taktSeconds: 600,
  idealCycleSeconds: 600,
  shiftSeconds: 8 * 3600,
  shiftStart: { hour: 6, minute: 0 },
  areas: [{ id: 'syrup', name: 'Syrup room', does: 'Receives and doses syrup.' }],
  buffers: [
    { id: 'bay', name: 'Tanker at the unloading bay', capacity: 24000, measure: 'kilogram', kind: 'vehicle-loop', area: 'syrup' },
    { id: 'tank', name: 'Syrup storage tank', capacity: 30000, measure: 'kilogram', kind: 'tank', area: 'syrup', initial: 10000 },
    { id: 'blending', name: 'Blending room', capacity: 1000000, measure: 'kilogram', kind: 'storage', area: 'syrup' },
  ],
  sources: [{ id: 'tanker', name: 'Syrup tanker', into: 'bay', quantity: 24000, unitName: 'Syrup delivery' }],
  stations: [
    {
      id: 'unload', name: 'Tanker unloading', area: 'syrup', kind: 'unloading', cycleSeconds: 3600, roomFirst: true,
      does: 'Pumps a whole tanker load into the storage tank.',
      inputs: [{ buffer: 'bay', take: 24000 }],
      output: { buffer: 'tank', make: 24000, unitName: 'Syrup delivery', moves: true },
      equipment: [{ id: 'pump', name: 'Unloading pump', kind: 'pump', does: 'Pumps the load in.', failureModes: [] }],
    },
    {
      id: 'doser', name: 'Syrup dosing', area: 'syrup', kind: 'dosing', cycleSeconds: 600,
      does: 'Meters 400 kg of syrup to the blending room.',
      inputs: [{ buffer: 'tank', take: 400 }],
      output: { buffer: 'blending', make: 400, unitName: 'Syrup dose' },
      equipment: [{ id: 'meter', name: 'Mass flow meter', kind: 'machine', does: 'Meters by mass.', failureModes: [] }],
    },
  ],
  sinks: ['blending'],
  people: [{ id: 'ana', name: 'Ana Ruiz', role: 'operator' }],
};

describe('unloading into a tank', () => {
  // Intent: the plant brief asks for continuous liquid transfer between tanks, and the plant's unloading interlock
  // lets a transfer start only when the tank's free volume exceeds the delivery. The 30,000 kg tank opens with
  // 10,000 kg; it has room for 24,000 kg once ten 400 kg doses have left it, the tenth at 5,400 s. Until then the
  // tanker stands at the bay with its load, so the station is blocked by the tank, not starved of a delivery.
  it('starts only once the tank has room for the whole load', () => {
    const sim = createSimulation(syrupRoom, { seed: 1 });
    advance(sim, 5399);
    expect(sim.stations.unload.status).toBe('blocked');
    expect(level(sim, 'bay')).toBe(24000);
    advance(sim, 5401);
    expect(sim.stations.unload.status).toBe('working');
    advance(sim, 9001);
    // Sixteen doses have gone by now, at 0 s and every 600 s to 9,000 s, and the load arrived at 9,000 s.
    expect(level(sim, 'tank')).toBe(10000 - 16 * 400 + 24000);
  });

  // Intent: traceability from product back to raw material lots; a load that is only pumped on keeps its own name.
  it('keeps the delivery\'s name on what it pumped into the tank', () => {
    const sim = createSimulation(syrupRoom, { seed: 1 });
    advance(sim, 9001);
    expect(sim.buffers.tank.units.map(unit => [unit.name, unit.quantity])).toEqual([
      ['Syrup delivery 0001', 3600],
      ['Syrup delivery 0002', 24000],
    ]);
  });
});
