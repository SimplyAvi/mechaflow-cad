/* The safety cells around the car plant's robots and presses: what opening a guard does, and the order a station
 * takes to run again after one was opened, for a person checking it and for an operator clearing a jam. */
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation, perform, runUntil } from './index';

describe('a safety cell', () => {
  // Intent: safety cells stop the robots when a person opens the guard, and a reset never restarts a machine by
  // itself: close the guard, reset at the cell, then restart.
  it('stops its robots when the guard opens and runs again only after close, reset and restart, in that order', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
    advance(sim, 5 * 60);
    expect(sim.stations.underbody.status).toBe('working');
    expect(perform(sim, 'maya', 'open-guard', { station: 'underbody' }).ok).toBe(true);
    expect(sim.stations.underbody.status).toBe('safety-stop');
    const alarm = sim.alarms.find(candidate => candidate.kind === 'safety')!;
    expect(alarm).toMatchObject({ station: 'underbody', priority: 'high', active: true });
    expect(alarm.text).toBe('Guard opened at Underbody cell: its machines stopped (stop category 1).');

    expect(perform(sim, 'maya', 'restart', { station: 'underbody' })).toEqual({ ok: false, reason: 'the guard is open: close it, reset at the cell, then restart.' });
    expect(perform(sim, 'maya', 'reset', { station: 'underbody' })).toEqual({ ok: false, reason: 'close the guard first: a reset with the guard open would not hold.' });
    expect(perform(sim, 'maya', 'close-guard', { station: 'underbody' }).ok).toBe(true);
    expect(perform(sim, 'maya', 'restart', { station: 'underbody' })).toEqual({ ok: false, reason: 'reset the safety stop at the cell first.' });
    expect(perform(sim, 'maya', 'reset', { station: 'underbody' }).ok).toBe(true);

    const made = sim.stations.underbody.made;
    advance(sim, sim.now + 5 * 60);
    expect(sim.stations.underbody.status).toBe('safety-stop');
    expect(sim.stations.underbody.made).toBe(made);

    expect(perform(sim, 'maya', 'restart', { station: 'underbody' }).ok).toBe(true);
    expect(sim.stations.underbody.status).toBe('working');
    expect(alarm.active).toBe(false);
  });

  // Intent: an operator clears a jam with the guard open and the machines stopped, never reaching into a cell that
  // can move, and the press line runs again only after the same close, reset and restart.
  it('has an operator clear a press line jam behind an open guard', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(sim, current => current.workOrders.some(order => order.kind === 'jam'), 8 * 3600)).toBe(true);
    const jam = sim.workOrders.find(order => order.kind === 'jam')!;
    expect(jam).toMatchObject({ station: 'press-outer', equipment: 'transfer', mode: 'misfeed' });
    const station = jam.station;
    const operator = 'luis';
    expect(sim.stations[station].status).toBe('faulted');

    expect(perform(sim, operator, 'clear-jam', { station })).toEqual({ ok: false, reason: 'open the guard first: the guard stops the robots before a hand goes in.' });
    expect(perform(sim, operator, 'open-guard', { station }).ok).toBe(true);
    expect(perform(sim, operator, 'clear-jam', { station }).ok).toBe(true);
    expect(perform(sim, operator, 'close-guard', { station })).toEqual({ ok: false, reason: 'someone is still clearing the jam inside.' });
    const clearing = carPlant.stations.find(candidate => candidate.id === station)!.equipment
      .find(equipment => equipment.id === jam.equipment)!.failureModes.find(mode => mode.id === jam.mode)!.repair.minutes;
    advance(sim, sim.now + clearing * 60);
    expect(jam.state).toBe('repaired');
    expect(perform(sim, operator, 'close-guard', { station }).ok).toBe(true);
    expect(perform(sim, operator, 'reset', { station }).ok).toBe(true);
    expect(sim.stations[station].status).toBe('safety-stop');
    expect(perform(sim, operator, 'restart', { station }).ok).toBe(true);
    expect(jam.state).toBe('closed');
    expect(sim.stations[station].status).not.toBe('safety-stop');
  });
});
