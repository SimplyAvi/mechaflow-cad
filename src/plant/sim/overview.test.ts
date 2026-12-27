/* The plant overview's figures on the lemonade plant with upkeep: which machines lost time and why, what the store
 * holds against its reorder levels, what a meter reads, and what a shift leaves open for the next one. */
import { describe, expect, it } from 'vitest';
import { lemonadeUpkeep, upkeepShift } from '../../test/lemonadeUpkeep';
import { advance, checkDefinition, createSimulation, perform, plantOverview, runUntil, type PlantDefinition } from './index';

const SHIFT = 8 * 3600;

describe('a plant\'s overview', () => {
  // Intent: requirement 8, downtime by cause and machine. A voltage dip 100 s into the shift trips the filler and the
  // labeller, and nobody restarts them: ten minutes later each has lost five of them to a minor stop, as the layer
  // names a drive trip, and five more waiting for an operator to restart it; the transfer pump, which only waits for
  // room behind them, is not on the list.
  it('lists the machines that stopped for a reason of their own, longest first, and leaves out the ones that only waited', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(perform(sim, 'eli', 'inject-fault', { station: 'filler', disturbance: 'dip' }).ok).toBe(true);
    advance(sim, 700);
    const machines = plantOverview(sim).machines;
    expect(machines.map(machine => [machine.name, machine.seconds, machine.causes.map(item => item.cause)])).toEqual([
      ['Drum filler', 600, ['minor-stop', 'waiting-operator']],
      ['Drum labeller', 600, ['minor-stop', 'waiting-operator']],
    ]);
  });

  // Intent: requirement 5, the supervisor keeps the shift log for handover, with least privilege. An hour in, the
  // handover carries the overview's own counts and says nothing is left open; a blank note adds nothing. Only the
  // supervisor may write it, and a refusal is logged like any other.
  it('writes the supervisor\'s handover into the shift log, and refuses it to any other role', () => {
    const sim = upkeepShift();
    advance(sim, 3600);
    expect(perform(sim, 'ana', 'hand-over', { station: '' })).toEqual({ ok: false, reason: 'an operator may not hand the shift over; ask a shift supervisor.' });
    expect(sim.log.at(-1)).toMatchObject({ kind: 'refused', person: 'ana' });
    const handed = perform(sim, 'dee', 'hand-over', { station: '', reason: '  ' });
    expect(handed.ok).toBe(true);
    expect(sim.log.at(-1)).toMatchObject({ kind: 'handover', person: 'dee', at: 3600 });
    const overview = plantOverview(sim);
    expect([overview.figures.finished, Math.round(overview.figures.oee * 100), overview.orders.open, overview.alarmCount, overview.handover.length]).toEqual([10, 17, 3, 5, 0]);
    expect(sim.log.at(-1)!.text).toBe('Dee Ward handed the shift over: 10 drums made of 60 planned, OEE 17%; 3 work orders open and 5 alarms on the list; nothing left open.');
  });

  // Intent: requirement 8, spare parts. The store opens with one valve seal kit against a reorder level of one, so
  // it is low from the start; the pump bearing kit, one against a level of none, is not.
  it('marks a spare part at its reorder level', () => {
    const spares = plantOverview(upkeepShift([])).spares;
    expect(spares.map(spare => [spare.name, spare.stock, spare.reorderAt, spare.low])).toEqual([
      ['Valve seal kit', 1, 1, true],
      ['Pump bearing kit', 1, 0, false],
    ]);
  });

  // Intent: requirement 5, the supervisor keeps the shift log for handover, and the design's shift handover: locks
  // and holds forgotten at a handover cause accidents. A lock a technician leaves on is listed until it comes off.
  it('lists a lock left on a machine for the next shift, and drops it once the lock is off', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    perform(sim, 'eli', 'inject-fault', { station: 'filler', equipment: 'valve', mode: 'stuck' });
    const order = sim.workOrders.find(candidate => candidate.station === 'filler')!;
    expect(perform(sim, 'dee', 'dispatch', { station: 'filler', workOrder: order.id, technician: 'cal' }).ok).toBe(true);
    expect(runUntil(sim, current => order.state === 'on-site' || current.now > SHIFT, SHIFT)).toBe(true);
    expect(plantOverview(sim).handover).toEqual([]);
    expect(perform(sim, 'cal', 'lock', { station: 'filler', workOrder: order.id }).ok).toBe(true);
    expect(plantOverview(sim).handover).toEqual([{ kind: 'lock', station: 'filler', text: 'Drum filler is locked out by Cal Reyes.' }]);
    expect(plantOverview(sim).orders).toMatchObject({ open: 1, unassigned: 0 });
    expect(perform(sim, 'cal', 'unlock', { station: 'filler', workOrder: order.id }).ok).toBe(true);
    expect(plantOverview(sim).handover).toEqual([]);
  });

  // Intent: requirement 8, energy and water. A meter on the water tank reads what the mixing vessel has drawn from it:
  // 1,600 kg of water for each 2,000 kg batch, and a batch charged every twenty minutes: four by
  // the end of the first hour. Ten 200 kg drums have left by then, 2 t, so the meter reads 3,200 kg for each tonne.
  it('reads on a meter what the stations took from its buffer', () => {
    const metered: PlantDefinition = { ...lemonadeUpkeep(), meters: [{ id: 'water', name: 'Water', buffer: 'water' }] };
    const sim = createSimulation(metered, { seed: 3, simulated: ['operator', 'maintenance', 'supervisor', 'quality'] });
    advance(sim, 3600);
    const water = plantOverview(sim).meters.find(meter => meter.id === 'water')!;
    expect(water).toMatchObject({ name: 'Water', measure: 'kilogram', quantity: 6400 });
    expect(sim.finished).toHaveLength(10);
    expect(sim.shipped).toBe(2000);
    expect(water.perTonne).toBeCloseTo(3200, 9);
  });

  // Intent: a definition that cannot work is refused when the plant is made, with a sentence that says what is wrong.
  it('refuses a meter on a buffer the plant does not have', () => {
    const wrong: PlantDefinition = { ...lemonadeUpkeep(), meters: [{ id: 'steam', name: 'Steam', buffer: 'boiler' }] };
    expect(checkDefinition(wrong)).toEqual(['Meter steam reads buffer "boiler", which the plant does not have.']);
  });
});
