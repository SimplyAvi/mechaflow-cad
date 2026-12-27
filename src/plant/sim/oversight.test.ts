/* People in the loop when something fails: the repair of the car plant's training drill walked step by step, each
 * step taken by the person whose role it is, and the steps refused to anyone else or out of order. */
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { advance, createSimulation, jobOf, pendingSteps, perform, plantFigures, ROLES, runUntil, sees, setSimulated, stepKey, type RoleId, type Simulation } from './index';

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

  // Intent: a step a person has already taken is dropped when the crew comes to it, with nothing written to the log;
  // without the drop the log would read "Refused. Priya Nair: WO-0001 already has a technician." a minute after a
  // technician at the screen took the order.
  it('drops a step the crew planned once a person has taken it, with no entry in the log', () => {
    const crewBeside = (role: RoleId) => ROLES.filter(candidate => candidate !== role);
    const sim = createSimulation(carPlant, { seed: 7, simulated: crewBeside('operator') });
    advance(sim, DRILL_AT + 1);
    const dispatch = pendingSteps(sim).find(step => step.action === 'dispatch')!;
    expect(sim.planned.has(stepKey(dispatch))).toBe(true);

    setSimulated(sim, crewBeside('maintenance'));
    expect(perform(sim, 'sam', 'dispatch', dispatch.target)).toEqual({ ok: true, text: 'Sam Ortiz took WO-0001 at Framing station.' });
    advance(sim, DRILL_AT + 2 * 60);

    const atFraming = sim.log.filter(entry => entry.station === 'framing' && (entry.kind === 'action' || entry.kind === 'refused'));
    expect(atFraming.map(entry => [entry.kind, entry.person])).toEqual([['action', 'sam'], ['action', 'maya']]);
    expect(framingOrder(sim)).toMatchObject({ state: 'assigned', assignee: 'sam' });
  });

  // Intent: a person who switches to a role that may take a step the crew had planned is left that step, as when they
  // act as that role from the start; without it "Priya Nair sent Sam Ortiz to WO-0001 at Framing station." a minute
  // after Sam came to the screen. Handed back, the crew takes the step up again.
  it('leaves a planned step to a person who switches to a role that may take it, and takes it up once handed back', () => {
    const crewBeside = (role: RoleId) => ROLES.filter(candidate => candidate !== role);
    const switched = createSimulation(carPlant, { seed: 7, simulated: crewBeside('operator') });
    advance(switched, DRILL_AT + 1);
    const dispatch = pendingSteps(switched).find(step => step.action === 'dispatch')!;
    expect(switched.planned.has(stepKey(dispatch))).toBe(true);
    setSimulated(switched, crewBeside('maintenance'));
    const fromStart = createSimulation(carPlant, { seed: 7, simulated: crewBeside('maintenance') });

    const actedAtFraming = (sim: Simulation) => sim.log.filter(entry => entry.station === 'framing' && (entry.kind === 'action' || entry.kind === 'refused'));
    for (const sim of [switched, fromStart]) {
      advance(sim, DRILL_AT + 10 * 60);
      expect(framingOrder(sim)).toMatchObject({ state: 'requested', assignee: null });
      expect(actedAtFraming(sim).map(entry => [entry.kind, entry.person])).toEqual([['action', 'maya']]);
    }

    setSimulated(switched, crewBeside('operator'));
    advance(switched, switched.now + 2 * 60);
    expect(actedAtFraming(switched).map(entry => entry.text)).toContain('Priya Nair sent Sam Ortiz to WO-0001 at Framing station.');
    expect(framingOrder(switched)).toMatchObject({ assignee: 'sam' });
  });

  // Intent: the step is left to the person even when it is blocked at the moment they switch and offered again before
  // the crew comes to it: here the restart approval, blocked by an open guard while the supervisor comes to the screen.
  it('leaves a planned step to a person who switched in while it was blocked, once it is offered again', () => {
    const crewBeside = (role: RoleId) => ROLES.filter(candidate => candidate !== role);
    const sim = createSimulation(carPlant, { seed: 7, simulated: crewBeside('operator') });
    expect(runUntil(sim, current => current.workOrders.some(order => order.station === 'framing' && order.state === 'verified'), 2 * 3600)).toBe(true);
    const approval = pendingSteps(sim).find(step => step.action === 'approve-restart')!;
    expect(sim.planned.has(stepKey(approval))).toBe(true);

    expect(perform(sim, 'luis', 'open-guard', { station: 'framing' }).ok).toBe(true);
    setSimulated(sim, crewBeside('supervisor'));
    expect(perform(sim, 'dana', 'close-guard', { station: 'framing' }).ok).toBe(true);
    advance(sim, sim.now + 10 * 60);

    expect(framingOrder(sim).state).toBe('verified');
    expect(pendingSteps(sim).map(step => stepKey(step))).toContain(stepKey(approval));
    expect(sim.log.filter(entry => entry.station === 'framing' && entry.person === 'priya').map(entry => entry.text))
      .toEqual(['Priya Nair sent Sam Ortiz to WO-0001 at Framing station.']);
  });

  // Intent: two technicians at one station each finish their own repair, one after the other, and the station restarts
  // only once both repairs are tested, with one approval closing both work orders and their alarms. A test or an
  // approval is offered only once it can be taken.
  it('lets a second technician repair a station once the first repair is done, and restarts it once both are tested', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(sim, current => current.workOrders.some(order => order.mode === 'cap-wear'), 4 * 3600)).toBe(true);
    expect(perform(sim, 'ken', 'inject-fault', { station: 'respot', equipment: 'welders', mode: 'gun-servo' }).ok).toBe(true);
    const caps = sim.workOrders.find(order => order.mode === 'cap-wear')!;
    const servo = sim.workOrders.find(order => order.mode === 'gun-servo')!;
    expect(perform(sim, 'priya', 'dispatch', { station: 'respot', workOrder: caps.id, technician: 'sam' }).ok).toBe(true);
    expect(perform(sim, 'priya', 'dispatch', { station: 'respot', workOrder: servo.id, technician: 'grace' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    expect(perform(sim, 'sam', 'lock', { station: 'respot', workOrder: caps.id }).ok).toBe(true);
    expect(perform(sim, 'grace', 'lock', { station: 'respot', workOrder: servo.id }).ok).toBe(true);
    expect(perform(sim, 'sam', 'repair', { station: 'respot', workOrder: caps.id }).ok).toBe(true);

    expect(perform(sim, 'grace', 'repair', { station: 'respot', workOrder: servo.id })).toEqual({
      ok: false, reason: 'Sam Ortiz is repairing Respot line now; start once that repair is done.',
    });
    expect(pendingSteps(sim).filter(step => step.action === 'repair')).toEqual([]);
    advance(sim, sim.now + 10 * 60);
    expect(caps.state).toBe('repaired');
    expect(perform(sim, 'sam', 'unlock', { station: 'respot', workOrder: caps.id }).ok).toBe(true);
    expect(perform(sim, 'grace', 'repair', { station: 'respot', workOrder: servo.id }).ok).toBe(true);
    const offered = () => pendingSteps(sim)
      .filter(step => step.action === 'verify' || step.action === 'approve-restart')
      .map(step => [step.action, step.target.workOrder]);
    expect(offered()).toEqual([]);
    advance(sim, sim.now + 35 * 60);
    expect(servo.state).toBe('repaired');

    expect(perform(sim, 'grace', 'unlock', { station: 'respot', workOrder: servo.id }).ok).toBe(true);
    expect(perform(sim, 'sam', 'verify', { station: 'respot', workOrder: caps.id }).ok).toBe(true);
    expect(offered()).toEqual([['verify', servo.id]]);
    expect(perform(sim, 'priya', 'approve-restart', { station: 'respot', workOrder: caps.id })).toEqual({
      ok: false, reason: `${servo.id} is repaired here but not tested yet.`,
    });
    expect(perform(sim, 'grace', 'verify', { station: 'respot', workOrder: servo.id }).ok).toBe(true);
    expect(perform(sim, 'priya', 'approve-restart', { station: 'respot', workOrder: caps.id }).ok).toBe(true);
    expect([caps.state, servo.state]).toEqual(['closed', 'closed']);
    expect(sim.alarms.filter(alarm => alarm.workOrder === caps.id || alarm.workOrder === servo.id).map(alarm => [alarm.workOrder, alarm.active]))
      .toEqual([[caps.id, false], [servo.id, false]]);
    expect([jobOf(sim, 'sam'), jobOf(sim, 'grace')]).toEqual([undefined, undefined]);
    const cycles = sim.stations.respot.cycles;
    advance(sim, sim.now + 600);
    expect(sim.stations.respot.cycles).toBeGreaterThan(cycles);
  });

  // Intent: a technician who has come for a planned repair keeps the station stopped while another repair there is
  // approved, so the planned repair can still be locked out.
  it('keeps a station stopped for a planned repair when another repair there gets its restart approved', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(sim, current => current.workOrders.some(order => order.mode === 'cap-wear'), 4 * 3600)).toBe(true);
    expect(perform(sim, 'ken', 'inject-fault', { station: 'respot', equipment: 'welders', mode: 'gun-servo' }).ok).toBe(true);
    const caps = sim.workOrders.find(order => order.mode === 'cap-wear')!;
    const servo = sim.workOrders.find(order => order.mode === 'gun-servo')!;
    expect(perform(sim, 'priya', 'dispatch', { station: 'respot', workOrder: caps.id, technician: 'sam' }).ok).toBe(true);
    expect(perform(sim, 'priya', 'dispatch', { station: 'respot', workOrder: servo.id, technician: 'grace' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    expect(perform(sim, 'grace', 'lock', { station: 'respot', workOrder: servo.id }).ok).toBe(true);
    expect(perform(sim, 'grace', 'repair', { station: 'respot', workOrder: servo.id }).ok).toBe(true);
    advance(sim, sim.now + 35 * 60);
    expect(perform(sim, 'grace', 'unlock', { station: 'respot', workOrder: servo.id }).ok).toBe(true);
    expect(perform(sim, 'grace', 'verify', { station: 'respot', workOrder: servo.id }).ok).toBe(true);
    expect(perform(sim, 'priya', 'approve-restart', { station: 'respot', workOrder: servo.id }).ok).toBe(true);

    expect([caps.state, servo.state]).toEqual(['on-site', 'closed']);
    const cycles = sim.stations.respot.cycles;
    advance(sim, sim.now + 10 * 60);
    expect(sim.stations.respot).toMatchObject({ status: 'planned-stop', cycles });
    expect(perform(sim, 'sam', 'lock', { station: 'respot', workOrder: caps.id }).ok).toBe(true);
  });

  // Intent: the simulated crew is offered only the steps it can take: a guard opened while a station waits for its
  // restart approval is closed and reset, and the restart follows the approval.
  it('closes, resets and restarts a station whose guard was opened while it waited for its restart approval', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(sim, current => current.workOrders.some(order => order.mode === 'cap-wear'), 4 * 3600)).toBe(true);
    const caps = sim.workOrders.find(order => order.mode === 'cap-wear')!;
    const target = { station: 'respot', workOrder: caps.id };
    expect(perform(sim, 'priya', 'dispatch', { ...target, technician: 'sam' }).ok).toBe(true);
    expect(runUntil(sim, () => caps.state === 'on-site' && sim.stations.respot.cycleEndsAt === null, sim.now + 600)).toBe(true);
    expect(perform(sim, 'sam', 'lock', target).ok).toBe(true);
    expect(perform(sim, 'sam', 'repair', target).ok).toBe(true);
    advance(sim, sim.now + 10 * 60);
    expect(perform(sim, 'sam', 'unlock', target).ok).toBe(true);
    expect(perform(sim, 'sam', 'verify', target).ok).toBe(true);
    expect(perform(sim, 'maya', 'open-guard', { station: 'respot' }).ok).toBe(true);
    expect(pendingSteps(sim).filter(step => step.target.station === 'respot' && step.action !== 'acknowledge').map(step => step.action))
      .toEqual(['close-guard']);

    const from = sim.log.length;
    const cycles = sim.stations.respot.cycles;
    setSimulated(sim, ['operator', 'team-leader', 'maintenance', 'quality', 'supervisor', 'engineer', 'admin']);
    expect(runUntil(sim, () => caps.state === 'closed' && sim.stations.respot.cycles > cycles, sim.now + 3600)).toBe(true);
    expect(sim.log.slice(from).filter(entry => entry.kind === 'refused').map(entry => entry.text)).toEqual([]);
  });

  // Intent: a drill is practice on a running station, never a second failure laid over a repair under way.
  it('refuses a drill at a station that is locked out, in repair or waiting for its restart approval', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(sim, current => current.workOrders.some(order => order.mode === 'cap-wear'), 4 * 3600)).toBe(true);
    const caps = sim.workOrders.find(order => order.mode === 'cap-wear')!;
    const target = { station: 'respot', workOrder: caps.id };
    const drill = () => perform(sim, 'ken', 'inject-fault', { station: 'respot', equipment: 'welders', mode: 'gun-servo' });
    const refused = { ok: false, reason: 'Respot line is stopped for a repair; drill once its restart is approved.' };
    expect(perform(sim, 'priya', 'dispatch', { ...target, technician: 'sam' }).ok).toBe(true);
    expect(runUntil(sim, () => caps.state === 'on-site' && sim.stations.respot.cycleEndsAt === null, sim.now + 600)).toBe(true);
    expect(perform(sim, 'sam', 'lock', target).ok).toBe(true);
    expect(drill()).toEqual(refused);
    expect(perform(sim, 'sam', 'repair', target).ok).toBe(true);
    expect(drill()).toEqual(refused);
    advance(sim, sim.now + 10 * 60);
    expect(perform(sim, 'sam', 'unlock', target).ok).toBe(true);
    expect(perform(sim, 'sam', 'verify', target).ok).toBe(true);
    expect(drill()).toEqual(refused);
    expect(perform(sim, 'priya', 'approve-restart', target).ok).toBe(true);
    expect(drill().ok).toBe(true);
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

  // Intent: the plant screen's repair level shows each step of a work order with who took it and when; the history
  // marks the entry that finishes each step.
  it('records who finished each step of a repair and of a jam, in the order they were taken', () => {
    const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
    advance(sim, DRILL_AT + 1);
    const target = { station: 'framing' };
    expect(perform(sim, 'priya', 'dispatch', { ...target, technician: 'sam' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    expect(perform(sim, 'sam', 'lock', target).ok).toBe(true);
    expect(perform(sim, 'sam', 'repair', target).ok).toBe(true);
    advance(sim, sim.now + 25 * 60);
    expect(perform(sim, 'sam', 'unlock', target).ok).toBe(true);
    expect(perform(sim, 'sam', 'verify', target).ok).toBe(true);
    expect(perform(sim, 'dana', 'approve-restart', target).ok).toBe(true);
    expect(framingOrder(sim).history.filter(entry => entry.stage).map(entry => [entry.stage, entry.person])).toEqual([
      ['reported', undefined], ['sent', 'priya'], ['on-site', 'sam'], ['locked-out', 'sam'], ['repaired', 'sam'],
      ['lock-off', 'sam'], ['tested', 'sam'], ['approved', 'dana'],
    ]);

    const jams = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(jams, current => current.workOrders.some(order => order.kind === 'jam'), 8 * 3600)).toBe(true);
    const jam = jams.workOrders.find(order => order.kind === 'jam')!;
    const at = { station: jam.station };
    expect(perform(jams, 'luis', 'open-guard', at).ok).toBe(true);
    expect(perform(jams, 'luis', 'clear-jam', at).ok).toBe(true);
    expect(runUntil(jams, () => jam.state === 'repaired', jams.now + 3600)).toBe(true);
    expect(perform(jams, 'priya', 'close-guard', at).ok).toBe(true);
    expect(perform(jams, 'luis', 'reset', at).ok).toBe(true);
    expect(perform(jams, 'luis', 'restart', at).ok).toBe(true);
    expect(jam.history.filter(entry => entry.stage).map(entry => [entry.stage, entry.person])).toEqual([
      ['stopped', undefined], ['guard-open', 'luis'], ['cleared', 'luis'], ['guard-shut', 'priya'], ['reset', 'luis'], ['restarted', 'luis'],
    ]);
  });
});
