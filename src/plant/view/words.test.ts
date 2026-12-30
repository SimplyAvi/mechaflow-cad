/* The overview's sentence about the plant and a work order's sentence and steps, read from a car plant shift and, for
 * the checks a repair may ask for, a dish soap plant shift. */
import { describe, expect, it } from 'vitest';
import { upkeepShift } from '../../test/lemonadeUpkeep';
import { carPlant } from '../plants/car';
import { dishSoapPlant } from '../plants/dish-soap';
import { advance, createSimulation, pendingSteps, perform, runUntil, type Simulation, type WorkOrder } from '../sim';
import { orderProgress, situation, stagesOf, stepsFor } from './words';

/** A shift with no crew, run to the Respot line's cap wear warning and then stopped by a drilled weld gun servo
 * fault: two work orders open at one station, the planned cap change the older. */
function twoOrdersAtRespot(): { sim: Simulation; caps: WorkOrder; servo: WorkOrder } {
  const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
  expect(runUntil(sim, current => current.workOrders.some(order => order.mode === 'cap-wear'), 4 * 3600)).toBe(true);
  expect(perform(sim, 'ken', 'inject-fault', { station: 'respot', equipment: 'welders', mode: 'gun-servo' }).ok).toBe(true);
  const caps = sim.workOrders.find(order => order.mode === 'cap-wear')!;
  const servo = sim.workOrders.find(order => order.mode === 'gun-servo')!;
  expect([caps.id, servo.id]).toEqual(['WO-0001', 'WO-0002']);
  return { sim, caps, servo };
}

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

  // Intent: words a newcomer reads right: the first drum made is one drum, not one drums.
  it('names one unit made in the singular while the plant runs', () => {
    const sim = upkeepShift();
    expect(runUntil(sim, current => current.finished.length === 1, 3600)).toBe(true);
    expect(situation(sim).headline).toMatch(/^The plant is running: 1 drum made, \d+ planned by now\.$/);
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

  // Intent: at a station with two open work orders, the sentence under the headline is the progress of the work order
  // for the fault the headline names; once that fault is repaired and the headline names none, the sentence says which
  // work order it is about.
  it('gives the progress of the work order for the fault its headline names, and names the work order once no fault is named', () => {
    const { sim, caps, servo } = twoOrdersAtRespot();
    const respot = { station: 'respot' };
    expect(situation(sim)).toEqual({
      tone: 'stopped', headline: 'Respot line is stopped by a fault: weld gun servo fault.', lines: ['Just now. Waiting for a technician to be sent.'],
    });

    expect(perform(sim, 'priya', 'dispatch', { ...respot, workOrder: caps.id, technician: 'sam' }).ok).toBe(true);
    expect(perform(sim, 'priya', 'dispatch', { ...respot, workOrder: servo.id, technician: 'grace' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    expect(perform(sim, 'sam', 'lock', { ...respot, workOrder: caps.id }).ok).toBe(true);
    expect(perform(sim, 'grace', 'lock', { ...respot, workOrder: servo.id }).ok).toBe(true);
    expect(perform(sim, 'sam', 'repair', { ...respot, workOrder: caps.id }).ok).toBe(true);
    advance(sim, sim.now + 10 * 60);

    // The caps are changed and the servo fault is not started: the servo order's sentence, with Sam's lock on or off.
    const servoWaits = {
      tone: 'stopped', headline: 'Respot line is locked out: weld gun servo fault.', lines: ['Just now. Grace Kim has locked it out and starts the repair.'],
    };
    expect(situation(sim)).toEqual(servoWaits);
    expect(perform(sim, 'sam', 'unlock', { ...respot, workOrder: caps.id }).ok).toBe(true);
    expect(situation(sim)).toEqual(servoWaits);

    // The servo fault is repaired, so the headline names none; both work orders are open, and the sentence names the older.
    expect(perform(sim, 'grace', 'repair', { ...respot, workOrder: servo.id }).ok).toBe(true);
    advance(sim, sim.now + 35 * 60);
    expect(situation(sim)).toEqual({
      tone: 'stopped',
      headline: 'Respot line is locked out.',
      lines: ['Just now. WO-0001: Repaired; waiting for Grace Kim\'s lock (WO-0002) to come off before Sam Ortiz tests it.'],
    });
    expect(perform(sim, 'grace', 'unlock', { ...respot, workOrder: servo.id }).ok).toBe(true);
    expect(situation(sim)).toEqual({
      tone: 'stopped',
      headline: 'Respot line is waiting for restart approval.',
      lines: ['Just now. WO-0001: Repaired and unlocked; Sam Ortiz tests it next.'],
    });
  });

  // Intent: with two stations stopped, the later station's sentence says how long its stop has lasted in the words the
  // headline's sentence uses: just now under a minute, never a count of seconds, then for 1 min. Each turns once its
  // own stop is 60 s old.
  it('says a second stopped station\'s stop under a minute old as just now, as the headline\'s sentence does', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    advance(sim, 10 * 60);
    const waiting = 'Waiting for a technician to be sent.';
    const lines = () => {
      const now = situation(sim);
      expect(now.headline).toBe('Respot line is stopped by a fault: weld gun servo fault.');
      return now.lines;
    };

    expect(perform(sim, 'ken', 'inject-fault', { station: 'respot', equipment: 'welders', mode: 'gun-servo' }).ok).toBe(true);
    advance(sim, sim.now + 59);
    expect(perform(sim, 'ken', 'inject-fault', { station: 'closures', equipment: 'hemmers', mode: 'roller' }).ok).toBe(true);
    const closures = 'Closures cell is stopped by a fault: hemming roller bearing seized';
    // The Respot line's stop is 59 s old and the Closures cell's 0 s.
    expect(lines()).toEqual([`Just now. ${waiting}`, `${closures}, just now. ${waiting}`]);

    // 60 s and 1 s.
    advance(sim, sim.now + 1);
    expect(lines()).toEqual([`For 1 min. ${waiting}`, `${closures}, just now. ${waiting}`]);

    // 118 s and 59 s.
    advance(sim, sim.now + 58);
    expect(lines()).toEqual([`For 2 min. ${waiting}`, `${closures}, just now. ${waiting}`]);

    // 119 s and 60 s.
    advance(sim, sim.now + 1);
    expect(lines()).toEqual([`For 2 min. ${waiting}`, `${closures}, for 1 min. ${waiting}`]);
  });

  // Intent: a station with one open work order has no other its sentence could be about, so the sentence names none,
  // under a headline that names its fault and under one that names none.
  it('names no work order at a station with one open', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
    advance(sim, 12 * 60 + 1);
    const target = { station: 'framing' };
    expect(situation(sim)).toEqual({
      tone: 'stopped', headline: 'Framing station is stopped by a fault: clamp cylinder failure.', lines: ['Just now. Waiting for a technician to be sent.'],
    });
    expect(perform(sim, 'priya', 'dispatch', { ...target, technician: 'sam' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    expect(perform(sim, 'sam', 'lock', target).ok).toBe(true);
    expect(perform(sim, 'sam', 'repair', target).ok).toBe(true);
    advance(sim, sim.now + 25 * 60);
    expect(situation(sim)).toEqual({
      tone: 'stopped', headline: 'Framing station is locked out.', lines: ['Just now. Repaired; Sam Ortiz takes their lock off next.'],
    });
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

  /** The Respot line with two repairs open, each locked out with its own technician's lock: the cap change its wear
   * warning asks for, sent to Sam Ortiz, and a drilled servo fault, sent to Grace Kim. */
  const twoRepairs = () => {
    const { sim, caps, servo } = twoOrdersAtRespot();
    expect(perform(sim, 'priya', 'dispatch', { station: 'respot', workOrder: caps.id, technician: 'sam' }).ok).toBe(true);
    expect(perform(sim, 'priya', 'dispatch', { station: 'respot', workOrder: servo.id, technician: 'grace' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    expect(perform(sim, 'sam', 'lock', { station: 'respot', workOrder: caps.id }).ok).toBe(true);
    expect(perform(sim, 'grace', 'lock', { station: 'respot', workOrder: servo.id }).ok).toBe(true);
    return { sim, caps, servo };
  };
  const stepsAt = (sim: Simulation, orders: readonly WorkOrder[]): string[] =>
    pendingSteps(sim).filter(step => orders.some(order => step.target.workOrder === order.id) && step.action !== 'acknowledge')
      .map(step => `${step.action} ${step.target.workOrder}${step.person ? ` by ${step.person}` : ''}`);

  // Intent: with two repairs at one station, a repaired work order whose own technician's lock is off names the other
  // technician's lock and the work order it waits for, and its Lock off step is done.
  it('says a repaired work order waits for the other technician\'s lock once its own technician\'s lock is off', () => {
    const { sim, caps, servo } = twoRepairs();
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

  // Intent: with two repairs at one station, a locked-out work order whose technician is offered no repair, because the
  // other technician is repairing there, names that repair and when it is done. The cap change's wear warning asks for
  // it at 06:19; sent then and 240 s on the way, Sam Ortiz starts the 10 min cap change at 06:23, done at 06:33.
  it('says a locked-out work order waits for the other technician\'s repair under way', () => {
    const { sim, caps, servo } = twoRepairs();
    expect(perform(sim, 'sam', 'repair', { station: 'respot', workOrder: caps.id }).ok).toBe(true);
    expect(orderProgress(sim, servo)).toBe('Locked out; waiting for Sam Ortiz\'s repair (WO-0001), done at 06:33, before Grace Kim starts the repair.');
    expect(stepsAt(sim, [servo])).toEqual([]);

    advance(sim, sim.now + 10 * 60);
    expect(orderProgress(sim, servo)).toBe('Grace Kim has locked it out and starts the repair.');
    expect(stepsAt(sim, [servo])).toEqual(['repair WO-0002 by grace']);
  });

  // Intent: with two repairs at one station, a tested work order whose restart approval nobody is offered yet names the
  // other repair's test it waits for; once both are tested, a team leader or supervisor is offered the approval.
  it('says a tested work order waits for the other repair\'s test', () => {
    const { sim, caps, servo } = twoRepairs();
    const at = (order: WorkOrder) => ({ station: 'respot', workOrder: order.id });
    expect(perform(sim, 'sam', 'repair', at(caps)).ok).toBe(true);
    advance(sim, sim.now + 10 * 60);
    expect(perform(sim, 'sam', 'unlock', at(caps)).ok).toBe(true);
    expect(perform(sim, 'grace', 'repair', at(servo)).ok).toBe(true);
    advance(sim, sim.now + 35 * 60);
    expect(perform(sim, 'grace', 'unlock', at(servo)).ok).toBe(true);
    expect(perform(sim, 'sam', 'verify', at(caps)).ok).toBe(true);

    expect(orderProgress(sim, caps)).toBe('Tested; waiting for Grace Kim to test WO-0002 before the restart is approved.');
    expect(steps(sim, caps).underWay).toEqual(['Restart approved']);
    expect(stepsAt(sim, [caps, servo])).toEqual(['verify WO-0002 by grace']);

    expect(perform(sim, 'grace', 'verify', at(servo)).ok).toBe(true);
    expect(orderProgress(sim, caps)).toBe('Tested; waiting for a team leader or supervisor to approve the restart.');
    expect(stepsAt(sim, [caps, servo])).toEqual(['approve-restart WO-0001', 'approve-restart WO-0002']);
  });

  // Intent: with two repairs at one station, a tested work order whose restart waits for a repair locked out after its
  // test names that repair's test too, since nobody is offered the approval while a lock is on.
  it('says a tested work order waits for the test of a repair locked out after it', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(sim, current => current.workOrders.some(order => order.mode === 'cap-wear'), 4 * 3600)).toBe(true);
    expect(perform(sim, 'ken', 'inject-fault', { station: 'respot', equipment: 'welders', mode: 'gun-servo' }).ok).toBe(true);
    const caps = sim.workOrders.find(order => order.mode === 'cap-wear')!;
    const servo = sim.workOrders.find(order => order.mode === 'gun-servo')!;
    const at = (order: WorkOrder) => ({ station: 'respot', workOrder: order.id });
    expect(perform(sim, 'priya', 'dispatch', { ...at(caps), technician: 'sam' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    for (const action of ['lock', 'repair'] as const) expect(perform(sim, 'sam', action, at(caps)).ok).toBe(true);
    advance(sim, sim.now + 10 * 60);
    for (const action of ['unlock', 'verify'] as const) expect(perform(sim, 'sam', action, at(caps)).ok).toBe(true);
    expect(perform(sim, 'priya', 'dispatch', { ...at(servo), technician: 'grace' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    expect(perform(sim, 'grace', 'lock', at(servo)).ok).toBe(true);

    expect(orderProgress(sim, caps)).toBe('Tested; waiting for Grace Kim to test WO-0002 before the restart is approved.');
    expect(stepsAt(sim, [caps, servo])).toEqual(['repair WO-0002 by grace']);
  });

  // Intent: a tested work order names only the open repair a technician's lock is on, not an earlier work order of
  // theirs at the station that is already closed.
  it('says a tested work order waits for the open repair of a technician who closed one there before', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(sim, current => current.workOrders.some(order => order.mode === 'cap-wear'), 4 * 3600)).toBe(true);
    const drill = { station: 'respot', equipment: 'welders', mode: 'gun-servo' };
    expect(perform(sim, 'ken', 'inject-fault', drill).ok).toBe(true);
    const at = (order: WorkOrder) => ({ station: 'respot', workOrder: order.id });
    const caps = sim.workOrders.find(order => order.mode === 'cap-wear')!;
    const first = sim.workOrders.find(order => order.mode === 'gun-servo')!;
    expect(perform(sim, 'priya', 'dispatch', { ...at(first), technician: 'grace' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    for (const action of ['lock', 'repair'] as const) expect(perform(sim, 'grace', action, at(first)).ok).toBe(true);
    advance(sim, sim.now + 35 * 60);
    for (const action of ['unlock', 'verify'] as const) expect(perform(sim, 'grace', action, at(first)).ok).toBe(true);
    expect(perform(sim, 'priya', 'approve-restart', at(first)).ok).toBe(true);

    // The servo fails again, and Grace Kim, who closed the first servo repair, takes the second.
    expect(perform(sim, 'ken', 'inject-fault', drill).ok).toBe(true);
    const second = sim.workOrders.find(order => order.mode === 'gun-servo' && order.state !== 'closed')!;
    expect([caps.id, first.id, first.state, second.id]).toEqual(['WO-0001', 'WO-0002', 'closed', 'WO-0003']);
    expect(perform(sim, 'priya', 'dispatch', { ...at(caps), technician: 'sam' }).ok).toBe(true);
    expect(perform(sim, 'priya', 'dispatch', { ...at(second), technician: 'grace' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    for (const action of ['lock', 'repair'] as const) expect(perform(sim, 'sam', action, at(caps)).ok).toBe(true);
    advance(sim, sim.now + 10 * 60);
    for (const action of ['unlock', 'verify'] as const) expect(perform(sim, 'sam', action, at(caps)).ok).toBe(true);
    expect(perform(sim, 'grace', 'lock', at(second)).ok).toBe(true);

    expect(orderProgress(sim, caps)).toBe('Tested; waiting for Grace Kim to test WO-0003 before the restart is approved.');
  });

  // Intent: a tested work order whose cell's guard is open names the guard it waits for, not a team leader or supervisor
  // who is offered no approval while it is open.
  it('says a tested work order waits for an open guard to be shut', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
    advance(sim, 12 * 60 + 1);
    const order = sim.workOrders.find(candidate => candidate.station === 'framing')!;
    const target = { station: 'framing' };
    expect(perform(sim, 'priya', 'dispatch', { ...target, technician: 'sam' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    for (const action of ['lock', 'repair'] as const) expect(perform(sim, 'sam', action, target).ok).toBe(true);
    advance(sim, sim.now + 25 * 60);
    for (const action of ['unlock', 'verify'] as const) expect(perform(sim, 'sam', action, target).ok).toBe(true);
    expect(perform(sim, 'priya', 'open-guard', target).ok).toBe(true);

    expect(orderProgress(sim, order)).toBe('Tested; waiting for the guard to be shut before the restart is approved.');
    expect(pendingSteps(sim).filter(step => step.target.station === 'framing' && step.action !== 'acknowledge').map(step => step.action)).toEqual(['close-guard']);

    expect(perform(sim, 'priya', 'close-guard', target).ok).toBe(true);
    expect(orderProgress(sim, order)).toBe('Tested; waiting for a team leader or supervisor to approve the restart.');
    expect(stepsAt(sim, [order])).toEqual([`approve-restart ${order.id}`]);
  });

  // Intent: a repair by one technician waits at Lock off until their lock is off, then at Tested. The framing clamp
  // fails 720 s into the shift, at 06:12; sent a second later, 240 s on the way and 25 min repairing, the restart is
  // approved 2461 s in, at 06:41.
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

  // Intent: the restart approval's words: at a plant that asks for the operator's sign-off and for
  // work permits, a signed-off work order names what its restart approval still waits for, as the approval checks it: a
  // permit open at the station, then another repair there tested but not signed off; nobody is offered the approval
  // until both are done. The reactor's valve is drilled to fail, and the operator calls maintenance to its agitator,
  // whose repair inside the vessel needs a confined space permit.
  it('says a signed-off work order waits for a permit still open and for the other repair\'s sign-off', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: [] });
    advance(sim, 1000);
    expect(perform(sim, 'lucia', 'inject-fault', { station: 'reactor', equipment: 'wd-301', mode: 'control-valve-stiction' }).ok).toBe(true);
    expect(perform(sim, 'ines', 'call-maintenance', {
      station: 'reactor', equipment: 'a-311', mode: 'agitator-motor-overload', reason: 'The agitator motor runs hot and draws more current than it did.',
    }).ok).toBe(true);
    const [valve, agitator] = sim.workOrders.filter(order => order.station === 'reactor');
    const at = (order: WorkOrder) => ({ station: 'reactor', workOrder: order.id });
    const take = (person: string, order: WorkOrder, actions: readonly string[]) => {
      for (const action of actions) {
        expect(perform(sim, person, action as Parameters<typeof perform>[2], at(order)).ok).toBe(true);
        if (action === 'repair') expect(runUntil(sim, current => current.stations.reactor.repair === null, sim.now + 3600)).toBe(true);
      }
    };
    expect(perform(sim, 'owen', 'dispatch', { ...at(valve), technician: 'ravi' }).ok).toBe(true);
    expect(perform(sim, 'owen', 'dispatch', { ...at(agitator), technician: 'marta' }).ok).toBe(true);
    advance(sim, sim.now + 1800);
    for (const person of ['ravi', 'marta']) expect(perform(sim, person, 'wear-ppe', { station: 'reactor' }).ok).toBe(true);
    take('marta', agitator, ['request-permit']);
    expect(perform(sim, 'owen', 'issue-permit', { station: 'reactor', permit: 'P-001' }).ok).toBe(true);
    take('ravi', valve, ['lock', 'try-start', 'find-cause', 'repair', 'unlock', 'verify']);
    take('ines', valve, ['sign-off']);

    expect(orderProgress(sim, valve)).toBe('Signed off by the operator; waiting for permit P-001 to be closed before the restart is approved.');
    expect(stepsAt(sim, [valve, agitator])).toEqual(['lock WO-0002 by marta']);

    take('marta', agitator, ['lock', 'try-start', 'find-cause', 'repair']);
    expect(perform(sim, 'marta', 'close-permit', { station: 'reactor', permit: 'P-001' }).ok).toBe(true);
    take('marta', agitator, ['unlock', 'verify']);
    expect(orderProgress(sim, valve)).toBe('Signed off by the operator; waiting for the operator to sign off WO-0002 before the restart is approved.');
    expect(stepsAt(sim, [valve, agitator])).toEqual(['sign-off WO-0002']);

    take('ines', agitator, ['sign-off']);
    expect(orderProgress(sim, valve)).toBe('Signed off by the operator; waiting for a team leader or supervisor to approve the restart.');
    expect(stepsAt(sim, [valve, agitator])).toEqual(['approve-restart WO-0001', 'approve-restart WO-0002']);
  });
  // Intent: goal item 4: pendingSteps puts a permit first from the technician's arrival, so the sentence says the permit
  // step, not the lockout or repair that comes after it. The reactor's agitator A-311 is repaired inside the vessel.
  it('says a repair at the agitator A-311 waits for its confined space permit to be asked for, then signed', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: [] });
    advance(sim, 1000);
    expect(perform(sim, 'ines', 'call-maintenance', { station: 'reactor', equipment: 'a-311', mode: 'agitator-motor-overload', reason: 'The agitator motor runs hot.' }).ok).toBe(true);
    const [order] = sim.workOrders.filter(item => item.station === 'reactor');
    const at = { station: 'reactor', workOrder: order.id };
    expect(perform(sim, 'owen', 'dispatch', { ...at, technician: 'marta' }).ok).toBe(true);
    advance(sim, sim.now + 1800);
    expect(order.state).toBe('on-site');
    expect(orderProgress(sim, order)).toBe('Marta Lindqvist must ask for a confined space entry permit before the work on the A-311 agitator goes on.');
    expect(perform(sim, 'marta', 'wear-ppe', { station: 'reactor' }).ok).toBe(true);
    expect(perform(sim, 'marta', 'request-permit', at).ok).toBe(true);
    expect(orderProgress(sim, order)).toBe('Permit P-001 (confined space entry) is asked for; it waits to be signed before the work on the A-311 agitator goes on.');
    expect(perform(sim, 'owen', 'issue-permit', { station: 'reactor', permit: 'P-001' }).ok).toBe(true);
    expect(orderProgress(sim, order)).toBe('Marta Lindqvist is at the station and locks it out next.');
  });
});
