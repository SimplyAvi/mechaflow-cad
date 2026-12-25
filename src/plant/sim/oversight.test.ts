/* People in the loop when something fails: the repair of the car plant's training drill walked step by step, each
 * step taken by the person whose role it is, and the steps refused to anyone else or out of order. */
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation, pendingSteps, perform, plantFigures, runUntil, sees, setSimulated, type Simulation } from './index';

const DRILL_AT = 12 * 60;
const framingOrder = (sim: Simulation) => sim.workOrders.find(order => order.station === 'framing')!;

describe('people repairing a stopped station', () => {
  // Intent: a person intervenes when something fails; the repair goes alarm, dispatch, lockout, repair, lock off,
  // test and an approved restart, and each step is refused to a role that may not take it or before its turn.
  it('walks the framing clamp repair from the alarm to the approved restart', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
    advance(sim, DRILL_AT + 1);
    expect(sim.stations.framing.status).toBe('faulted');
    const alarm = sim.alarms.find(candidate => candidate.station === 'framing')!;
    expect(alarm).toMatchObject({ priority: 'high', kind: 'fault', active: true, acknowledged: null });
    expect(pendingSteps(sim).map(step => step.action)).toEqual(['acknowledge', 'dispatch']);

    expect(perform(sim, 'maya', 'acknowledge', { station: 'framing', alarm: alarm.id }).ok).toBe(true);
    expect(perform(sim, 'maya', 'dispatch', { station: 'framing', technician: 'sam' })).toEqual({
      ok: false, reason: 'an operator may not send a technician; ask a team leader, shift supervisor or maintenance technician.',
    });
    expect(perform(sim, 'priya', 'dispatch', { station: 'framing', technician: 'sam' }).ok).toBe(true);
    expect(framingOrder(sim)).toMatchObject({ state: 'assigned', assignee: 'sam' });
    expect(perform(sim, 'sam', 'lock', { station: 'framing' })).toEqual({ ok: false, reason: 'you have not reached the station yet.' });

    advance(sim, sim.now + 240);
    expect(framingOrder(sim).state).toBe('on-site');
    expect(perform(sim, 'grace', 'lock', { station: 'framing' }).ok).toBe(false);
    expect(perform(sim, 'sam', 'repair', { station: 'framing' })).toEqual({
      ok: false, reason: 'put your own lock on first: nobody works inside a cell that can move.',
    });
    expect(perform(sim, 'sam', 'lock', { station: 'framing' }).ok).toBe(true);
    expect(sim.stations.framing.status).toBe('locked-out');
    expect(perform(sim, 'priya', 'restart', { station: 'framing' }).ok).toBe(false);

    expect(perform(sim, 'sam', 'repair', { station: 'framing' }).ok).toBe(true);
    expect(sim.stations.framing.status).toBe('in-repair');
    advance(sim, sim.now + 25 * 60);
    expect(framingOrder(sim).state).toBe('repaired');
    expect(perform(sim, 'grace', 'unlock', { station: 'framing' })).toEqual({
      ok: false, reason: 'only Sam Ortiz, who put the lock on, may take it off.',
    });
    expect(perform(sim, 'sam', 'verify', { station: 'framing' })).toEqual({
      ok: false, reason: 'take every lock off first: the test cycle runs under power.',
    });
    expect(perform(sim, 'sam', 'unlock', { station: 'framing' }).ok).toBe(true);
    expect(perform(sim, 'sam', 'verify', { station: 'framing' }).ok).toBe(true);
    expect(sim.stations.framing.status).toBe('awaiting-restart');

    expect(perform(sim, 'maya', 'approve-restart', { station: 'framing' })).toEqual({
      ok: false, reason: 'an operator may not approve a restart after a repair; ask a team leader or shift supervisor.',
    });
    expect(perform(sim, 'priya', 'approve-restart', { station: 'framing' }).ok).toBe(true);
    expect(framingOrder(sim).state).toBe('closed');
    expect(alarm.active).toBe(false);
    expect(['working', 'starved', 'blocked']).toContain(sim.stations.framing.status);
    expect(sim.log.filter(entry => entry.kind === 'refused')).toHaveLength(8);
    expect(plantFigures(sim).repairs).toBe(1);
  });

  // Intent: the simulated crew does every step nobody at the screen may take, through the same checked actions,
  // so an operator sees the repair go on around them and only acknowledges.
  it('lets the simulated crew take the steps the person at the screen may not', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: ['team-leader', 'maintenance', 'quality', 'supervisor', 'engineer', 'admin'] });
    advance(sim, DRILL_AT + 1);
    const alarm = sim.alarms.find(candidate => candidate.station === 'framing')!;
    expect(perform(sim, 'maya', 'acknowledge', { station: 'framing', alarm: alarm.id }).ok).toBe(true);
    expect(runUntil(sim, current => framingOrder(current).state === 'closed', 2 * 3600)).toBe(true);
    const done = sim.log.filter(entry => entry.kind === 'action' && entry.station === 'framing').map(entry => entry.person);
    expect(done).toEqual(['maya', 'priya', 'sam', 'sam', 'sam', 'sam', 'priya']);
  });

  // Intent: a person can take over from the simulated crew at any moment and hand back to it: turned off, the crew
  // drops the steps it had planned and the repair waits for a person; turned on again, it takes the repair up.
  it('leaves the repair to people when the crew is turned off, and takes it up when turned on', () => {
    const crew = ['team-leader', 'maintenance', 'quality', 'supervisor', 'engineer', 'admin'] as const;
    const sim = createSimulation(carPlant, { seed: 7, simulated: crew });
    advance(sim, DRILL_AT + 1);
    const alarm = sim.alarms.find(candidate => candidate.station === 'framing')!;
    expect(perform(sim, 'maya', 'acknowledge', { station: 'framing', alarm: alarm.id }).ok).toBe(true);

    const actedAtFraming = () => sim.log.filter(entry => entry.kind === 'action' && entry.station === 'framing');
    setSimulated(sim, []);
    advance(sim, sim.now + 3600);
    expect(framingOrder(sim).state).toBe('requested');
    expect(sim.stations.framing.status).toBe('faulted');
    expect(actedAtFraming().map(entry => entry.person)).toEqual(['maya']);

    setSimulated(sim, crew);
    expect(runUntil(sim, current => framingOrder(current).state === 'closed', sim.now + 2 * 3600)).toBe(true);
    expect(actedAtFraming().map(entry => entry.person)).toEqual(['maya', 'priya', 'sam', 'sam', 'sam', 'sam', 'priya']);
  });

  // Intent: administrators and users have separate roles; the administrator manages people and sees the floor, and
  // runs no machine.
  it('gives the administrator no machine to run and no alarms to see', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
    advance(sim, DRILL_AT + 1);
    const alarm = sim.alarms.find(candidate => candidate.station === 'framing')!;
    expect(perform(sim, 'alex', 'acknowledge', { station: 'framing', alarm: alarm.id }).ok).toBe(false);
    expect(perform(sim, 'alex', 'open-guard', { station: 'framing' }).ok).toBe(false);
    expect(sees('admin', 'floor')).toBe(true);
    expect(sees('admin', 'people')).toBe(true);
    expect(sees('admin', 'alarms')).toBe(false);
    expect(sees('admin', 'work-orders')).toBe(false);
  });
});
