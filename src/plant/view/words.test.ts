/* The overview's sentence about the plant and a work order's sentence and steps, read from a car plant shift. */
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation, pendingSteps, perform, runUntil, type Simulation, type WorkOrder } from '../sim';
import { orderProgress, situation, stagesOf, stepsFor } from './words';

describe('what is going on', () => {
  // Intent: the overview never calls a plant running when nothing in it works, as when every station waits on another.
  it('says no station is working when no deliveries come and every station waits', () => {
    // Without deliveries, only the 4 cars already past the key-fob station at the start of the shift can finish. The
    // bought parts' routes go with the deliveries that brought them.
    const plant = { ...carPlant, scenario: [], sources: [], parts: [] };
    const sim = createSimulation(plant, { seed: 7 });
    advance(sim, 3600);
    expect(situation(sim)).toEqual({
      tone: 'stopped',
      headline: 'No station is working: each one is blocked or waiting for parts.',
      lines: ['4 cars made, 60 planned by now.'],
    });
  });

  // Intent: each role sees only what it may (standing direction on roles); an administrator sees no alarms, so is not
  // shown the step that answers one.
  it('offers the administrator no step that answers an alarm', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
    advance(sim, 12 * 60 + 1);
    expect(stepsFor(sim, 'luis').mine.map(step => step.text)).toEqual(['Acknowledge A-0001 at Framing station']);
    const admin = stepsFor(sim, 'alex');
    expect([...admin.mine, ...admin.others.map(({ step }) => step)].map(step => step.action)).not.toContain('acknowledge');
  });
});

describe('where a repair has got to', () => {
  const steps = (sim: Simulation, order: WorkOrder) => {
    const stages = stagesOf(sim, order);
    return {
      done: stages.filter(stage => stage.state === 'done').map(stage => stage.label),
      underWay: stages.filter(stage => stage.state === 'current').map(stage => stage.label),
    };
  };

  // Intent (bug fix): with two repairs at one station, a repaired work order whose technician has taken their own lock
  // off said that technician takes their lock off next, though it waits for the other technician's lock before its
  // test. It names the lock it waits for, and its Lock off step is done.
  it('says a repaired work order waits for the other technician\'s lock once its own technician\'s lock is off', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(sim, current => current.workOrders.some(order => order.mode === 'cap-wear'), 4 * 3600)).toBe(true);
    expect(perform(sim, 'ken', 'inject-fault', { station: 'respot', equipment: 'welders', mode: 'gun-servo' }).ok).toBe(true);
    const caps = sim.workOrders.find(order => order.mode === 'cap-wear')!;
    const servo = sim.workOrders.find(order => order.mode === 'gun-servo')!;
    expect([caps.id, servo.id]).toEqual(['WO-0001', 'WO-0002']);
    expect(perform(sim, 'priya', 'dispatch', { station: 'respot', workOrder: caps.id, technician: 'sam' }).ok).toBe(true);
    expect(perform(sim, 'priya', 'dispatch', { station: 'respot', workOrder: servo.id, technician: 'grace' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    expect(perform(sim, 'sam', 'lock', { station: 'respot', workOrder: caps.id }).ok).toBe(true);
    expect(perform(sim, 'grace', 'lock', { station: 'respot', workOrder: servo.id }).ok).toBe(true);
    expect(perform(sim, 'sam', 'repair', { station: 'respot', workOrder: caps.id }).ok).toBe(true);
    advance(sim, sim.now + 10 * 60);

    // Both locks are on: the cap order waits for its own technician.
    expect(orderProgress(sim, caps)).toBe('Repaired; Sam Ortiz takes their lock off next.');
    expect(steps(sim, caps).underWay).toEqual(['Lock off']);

    expect(perform(sim, 'sam', 'unlock', { station: 'respot', workOrder: caps.id }).ok).toBe(true);
    const waiting = 'Repaired; waiting for Grace Kim\'s lock (WO-0002) to come off before Sam Ortiz tests it.';
    expect(sim.stations.respot.locks.map(lock => lock.person)).toEqual(['grace']);
    expect(orderProgress(sim, caps)).toBe(waiting);
    expect(steps(sim, caps)).toEqual({ done: ['Reported', 'Technician sent', 'On site', 'Locked out', 'Repaired', 'Lock off'], underWay: ['Tested'] });
    expect(pendingSteps(sim).filter(step => step.target.workOrder === caps.id && step.action !== 'acknowledge')).toEqual([]);

    // It still waits while the other repair goes on and once that repair is done with its lock on.
    expect(perform(sim, 'grace', 'repair', { station: 'respot', workOrder: servo.id }).ok).toBe(true);
    expect(orderProgress(sim, caps)).toBe(waiting);
    advance(sim, sim.now + 35 * 60);
    expect(orderProgress(sim, caps)).toBe(waiting);
    expect(orderProgress(sim, servo)).toBe('Repaired; Grace Kim takes their lock off next.');
    expect(steps(sim, servo).underWay).toEqual(['Lock off']);

    expect(perform(sim, 'grace', 'unlock', { station: 'respot', workOrder: servo.id }).ok).toBe(true);
    expect(orderProgress(sim, caps)).toBe('Repaired and unlocked; Sam Ortiz tests it next.');
    expect(orderProgress(sim, servo)).toBe('Repaired and unlocked; Grace Kim tests it next.');
    expect(steps(sim, caps).underWay).toEqual(['Tested']);
  });

  // Intent (same fix): a repair by one technician reads as it did. The framing clamp fails 720 s into the shift, at
  // 06:12; sent a second later, 240 s on the way and 25 min repairing, the restart is approved 2461 s in, at 06:41.
  it('keeps one technician\'s repair at Lock off until their lock is off, then at Tested', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
    advance(sim, 12 * 60 + 1);
    const order = sim.workOrders.find(candidate => candidate.station === 'framing')!;
    const target = { station: 'framing' };
    expect(perform(sim, 'priya', 'dispatch', { ...target, technician: 'sam' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    expect(perform(sim, 'sam', 'lock', target).ok).toBe(true);
    expect(perform(sim, 'sam', 'repair', target).ok).toBe(true);
    advance(sim, sim.now + 25 * 60);
    expect(orderProgress(sim, order)).toBe('Repaired; Sam Ortiz takes their lock off next.');
    expect(steps(sim, order)).toEqual({ done: ['Reported', 'Technician sent', 'On site', 'Locked out', 'Repaired'], underWay: ['Lock off'] });

    expect(perform(sim, 'sam', 'unlock', target).ok).toBe(true);
    expect(orderProgress(sim, order)).toBe('Repaired and unlocked; Sam Ortiz tests it next.');
    expect(steps(sim, order)).toEqual({ done: ['Reported', 'Technician sent', 'On site', 'Locked out', 'Repaired', 'Lock off'], underWay: ['Tested'] });

    expect(perform(sim, 'sam', 'verify', target).ok).toBe(true);
    expect(perform(sim, 'priya', 'approve-restart', target).ok).toBe(true);
    expect(orderProgress(sim, order)).toBe('Closed at 06:41.');
    expect(steps(sim, order)).toEqual({
      done: ['Reported', 'Technician sent', 'On site', 'Locked out', 'Repaired', 'Lock off', 'Tested', 'Restart approved'], underWay: [],
    });
  });
});
