/* The repair level's relay: the framing clamp repair and a press line jam, each step in the lane of the role that takes
 * it, who took it and when, the sign-offs before the restart, what the stop cost, and which work order a station's
 * repair level shows. */
import { describe, expect, it } from 'vitest';
import { carPlant } from '../plants/car';
import { dishSoapPlant } from '../plants/dish-soap';
import { advance, createSimulation, perform, ROLES, runUntil, type Simulation } from '../sim';
import { upkeepShift } from '../../test/lemonadeUpkeep';
import { relayOf, repairOrderAt, signOffsOf, stopOf } from './relay';

const FRAMING = { station: 'framing' };

/** The car plant with nobody acting, just after the framing station's clamp cylinder fails 12 minutes in. */
const atFramingFault = () => {
  const sim = createSimulation(carPlant, { seed: 7, simulated: [] });
  advance(sim, 12 * 60 + 1);
  return sim;
};
const framingOrder = (sim: Simulation) => sim.workOrders.find(order => order.station === 'framing')!;
const steps = (sim: Simulation) => relayOf(sim, framingOrder(sim)).steps.map(step => [step.id, step.state, step.lane, step.owner]);

describe('a repair as a relay between roles', () => {
  // Intent: each step sits in the lane of the person who took it, and a step to come in the lane of the role that
  // usually takes it, with the one step under way lit and the technician named once sent.
  it('puts each step of the framing repair in the lane of whoever took it', () => {
    const sim = atFramingFault();
    const atFault = relayOf(sim, framingOrder(sim));
    expect(atFault.lanes).toEqual(['plant', 'team-leader', 'maintenance']);
    expect(atFault.steps.filter(step => step.state === 'current').map(step => [step.id, step.owner, step.pending?.action]))
      .toEqual([['sent', 'a team leader, shift supervisor or maintenance technician', 'dispatch']]);

    expect(perform(sim, 'priya', 'dispatch', { ...FRAMING, technician: 'sam' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    expect(steps(sim)).toEqual([
      ['reported', 'done', 'plant', 'The station'],
      ['sent', 'done', 'team-leader', 'Priya Nair'],
      ['on-site', 'done', 'maintenance', 'Sam Ortiz'],
      ['locked-out', 'current', 'maintenance', 'Sam Ortiz'],
      ['repaired', 'next', 'maintenance', 'Sam Ortiz'],
      ['lock-off', 'next', 'maintenance', 'Sam Ortiz'],
      ['tested', 'next', 'maintenance', 'Sam Ortiz'],
      ['approved', 'next', 'team-leader', 'a team leader or shift supervisor'],
    ]);

    expect(perform(sim, 'sam', 'lock', FRAMING).ok).toBe(true);
    expect(perform(sim, 'sam', 'repair', FRAMING).ok).toBe(true);
    advance(sim, sim.now + 25 * 60);
    expect(perform(sim, 'sam', 'unlock', FRAMING).ok).toBe(true);
    expect(perform(sim, 'sam', 'verify', FRAMING).ok).toBe(true);
    expect(perform(sim, 'dana', 'approve-restart', FRAMING).ok).toBe(true);
    const closed = relayOf(sim, framingOrder(sim));
    expect(closed.lanes).toEqual(['plant', 'team-leader', 'maintenance', 'supervisor']);
    expect(closed.steps.at(-1)).toMatchObject({ id: 'approved', state: 'done', lane: 'supervisor', owner: 'Dana Brooks' });
    expect(closed.steps.every(step => step.state === 'done')).toBe(true);
    // Sent the moment Priya sent Sam, 12 min 1 s in; approved 4 min of walking and the 25 min repair later.
    expect(closed.steps.filter(step => step.id === 'sent' || step.id === 'approved').map(step => [step.id, step.at])).toEqual([['sent', 721], ['approved', 2461]]);
  });

  // Intent: the repair level says what must be true before the restart, as the restart approval checks it.
  it('signs off the restart only once the repair is done, every lock is off and the test has run', () => {
    const sim = atFramingFault();
    expect(perform(sim, 'priya', 'dispatch', { ...FRAMING, technician: 'sam' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    expect(perform(sim, 'sam', 'lock', FRAMING).ok).toBe(true);
    expect(perform(sim, 'sam', 'repair', FRAMING).ok).toBe(true);
    advance(sim, sim.now + 25 * 60);
    const met = () => signOffsOf(sim, framingOrder(sim)).map(signOff => [signOff.label, signOff.met]);
    expect(met()).toEqual([
      ['Repair done', true], ['Every lock off the cell', false], ['Test cycle run at slow speed', false], ['Guard closed', true],
      ['No other repair here waiting for its test', true],
    ]);
    expect(perform(sim, 'sam', 'unlock', FRAMING).ok).toBe(true);
    expect(perform(sim, 'sam', 'verify', FRAMING).ok).toBe(true);
    expect(met().every(([, value]) => value)).toBe(true);
    expect(perform(sim, 'priya', 'open-guard', FRAMING).ok).toBe(true);
    expect(met()).toContainEqual(['Guard closed', false]);
  });

  // Intent: a plant whose repairs ask for zero energy to be proved, the cause found and the operator's sign-off (the
  // dish soap plant's requirement 5) shows those steps at its repair level too, the sign-off in the operator's lane,
  // and holds the restart until the operator has signed off. The lemonade plant with upkeep asks for all three.
  it('adds the checked steps of a plant that asks for them, with the sign-off in the operator\'s lane', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(perform(sim, 'eli', 'inject-fault', { station: 'filler', equipment: 'valve', mode: 'stuck' }).ok).toBe(true);
    const order = sim.workOrders.find(candidate => candidate.mode === 'stuck')!;
    const filler = { station: 'filler', workOrder: order.id };
    expect(perform(sim, 'cal', 'dispatch', filler).ok).toBe(true);
    advance(sim, sim.now + 240);
    for (const action of ['lock', 'try-start', 'find-cause', 'repair'] as const) expect(perform(sim, 'cal', action, filler).ok).toBe(true);
    advance(sim, sim.now + 20 * 60);
    expect(perform(sim, 'cal', 'unlock', filler).ok).toBe(true);
    expect(perform(sim, 'cal', 'verify', filler).ok).toBe(true);
    const tested = relayOf(sim, order);
    expect(tested.steps.filter(step => step.state === 'current').map(step => [step.id, step.lane, step.owner])).toEqual([['signed-off', 'operator', 'an operator or team leader']]);
    expect(signOffsOf(sim, order).filter(signOff => !signOff.met).map(signOff => signOff.label)).toEqual(['Operator signed off']);

    expect(perform(sim, 'ana', 'sign-off', filler).ok).toBe(true);
    expect(perform(sim, 'dee', 'approve-restart', filler).ok).toBe(true);
    const closed = relayOf(sim, order);
    expect(closed.lanes).toEqual(['plant', 'operator', 'maintenance', 'supervisor']);
    expect(closed.steps.map(step => [step.id, step.state, step.lane, step.owner])).toEqual([
      ['reported', 'done', 'plant', 'The station'],
      ['sent', 'done', 'maintenance', 'Cal Reyes'],
      ['on-site', 'done', 'maintenance', 'Cal Reyes'],
      ['locked-out', 'done', 'maintenance', 'Cal Reyes'],
      ['zero-energy', 'done', 'maintenance', 'Cal Reyes'],
      ['diagnosed', 'done', 'maintenance', 'Cal Reyes'],
      ['repaired', 'done', 'maintenance', 'Cal Reyes'],
      ['lock-off', 'done', 'maintenance', 'Cal Reyes'],
      ['tested', 'done', 'maintenance', 'Cal Reyes'],
      ['signed-off', 'done', 'operator', 'Ana Ruiz'],
      ['approved', 'done', 'supervisor', 'Dee Ward'],
    ]);
  });

  // Intent: the list before the restart says what the approval checks; on the dish soap plant the approval also waits
  // for the confined space permit of a repair inside the reactor to be closed (safety.test.ts).
  it('holds the restart for an open work permit on a plant that has permits', () => {
    const sim = createSimulation(dishSoapPlant, { seed: 1, simulated: ROLES.filter(role => !['operator', 'engineer', 'supervisor', 'maintenance'].includes(role)) });
    advance(sim, 1000);
    expect(perform(sim, 'lucia', 'inject-fault', { station: 'reactor', equipment: 'a-311', mode: 'agitator-motor-overload' }).ok).toBe(true);
    const reactor = { station: 'reactor', workOrder: 'WO-0001' };
    expect(perform(sim, 'owen', 'dispatch', { ...reactor, technician: 'marta' }).ok).toBe(true);
    advance(sim, sim.now + 1800);
    expect(perform(sim, 'marta', 'wear-ppe', { station: 'reactor' }).ok).toBe(true);
    expect(perform(sim, 'marta', 'request-permit', reactor).ok).toBe(true);
    expect(perform(sim, 'owen', 'issue-permit', { station: 'reactor', permit: 'P-001' }).ok).toBe(true);
    for (const action of ['lock', 'try-start', 'find-cause'] as const) expect(perform(sim, 'marta', action, reactor).ok).toBe(true);
    advance(sim, sim.now + 600);
    expect(perform(sim, 'marta', 'repair', reactor).ok).toBe(true);
    advance(sim, sim.now + 3600);
    for (const action of ['unlock', 'verify'] as const) expect(perform(sim, 'marta', action, reactor).ok).toBe(true);
    expect(perform(sim, 'ines', 'sign-off', reactor).ok).toBe(true);
    const order = sim.workOrders.find(candidate => candidate.id === 'WO-0001')!;
    const unmet = () => signOffsOf(sim, order).filter(signOff => !signOff.met).map(signOff => signOff.label);
    expect(unmet()).toEqual(['Every work permit here closed']);
    expect(perform(sim, 'marta', 'close-permit', { station: 'reactor', permit: 'P-001' }).ok).toBe(true);
    expect(unmet()).toEqual([]);
  });

  // Intent: the repair level says what the stop has cost. The clamp cylinder fails at 06:12 (720 s into the shift),
  // and with these steps the restart is approved at 06:41 (2461 s): 1741 s stopped, 31 whole 56-second framing cycles.
  it('counts the time the station stood for the repair and the cycles that time would have run', () => {
    const sim = atFramingFault();
    expect(perform(sim, 'priya', 'dispatch', { ...FRAMING, technician: 'sam' }).ok).toBe(true);
    advance(sim, sim.now + 240);
    expect(perform(sim, 'sam', 'lock', FRAMING).ok).toBe(true);
    expect(perform(sim, 'sam', 'repair', FRAMING).ok).toBe(true);
    advance(sim, sim.now + 25 * 60);
    expect(perform(sim, 'sam', 'unlock', FRAMING).ok).toBe(true);
    expect(perform(sim, 'sam', 'verify', FRAMING).ok).toBe(true);
    expect(perform(sim, 'priya', 'approve-restart', FRAMING).ok).toBe(true);
    advance(sim, sim.now + 600);
    expect(stopOf(sim, framingOrder(sim))).toEqual({ seconds: 1741, cycles: 31 });
  });

  // Intent: the cost of a stop is never shown before the station stops. A planned repair's technician reaches the Respot
  // line at 1384 s, while a 55-second cycle runs on to 1393 s, when the station stops for the repair.
  it('shows no stop for a planned repair until the cycle under way ends', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(sim, current => current.workOrders.some(order => order.mode === 'cap-wear'), 4 * 3600)).toBe(true);
    const caps = sim.workOrders.find(order => order.mode === 'cap-wear')!;
    expect(perform(sim, 'priya', 'dispatch', { station: 'respot', workOrder: caps.id, technician: 'sam' }).ok).toBe(true);
    expect(runUntil(sim, () => caps.state === 'on-site', sim.now + 600)).toBe(true);
    expect([sim.now, caps.stoppedAt]).toEqual([1384, 1393]);
    expect(stopOf(sim, caps)).toBeNull();
    advance(sim, 1393 + 110);
    expect(stopOf(sim, caps)).toEqual({ seconds: 110, cycles: 2 });
  });

  // Intent: a jam is the operator's relay: guard open, cleared, guard shut, reset and restarted at the cell, each step
  // done shown with who took it and when, in the lane of whoever took it.
  it('gives a press line jam to the operator, from the guard to the restart', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(sim, current => current.workOrders.some(order => order.kind === 'jam'), 8 * 3600)).toBe(true);
    const jam = sim.workOrders.find(order => order.kind === 'jam')!;
    const at = { station: jam.station };
    const relay = relayOf(sim, jam);
    expect(relay.lanes).toEqual(['plant', 'operator']);
    expect(relay.steps.map(step => [step.label, step.state])).toEqual([
      ['Stopped', 'done'], ['Guard open', 'current'], ['Cleared', 'next'], ['Guard shut', 'next'], ['Reset', 'next'], ['Restarted', 'next'],
    ]);
    expect(relay.steps[1].pending?.action).toBe('open-guard');
    expect(signOffsOf(sim, jam).map(signOff => [signOff.label, signOff.met])).toEqual([['Jam cleared', false], ['Guard shut', true], ['Safety stop reset', true]]);

    expect(perform(sim, 'luis', 'open-guard', at).ok).toBe(true);
    expect(perform(sim, 'luis', 'clear-jam', at).ok).toBe(true);
    expect(runUntil(sim, () => jam.state === 'repaired', sim.now + 3600)).toBe(true);
    expect(perform(sim, 'priya', 'close-guard', at).ok).toBe(true);
    expect(perform(sim, 'luis', 'reset', at).ok).toBe(true);
    expect(perform(sim, 'luis', 'restart', at).ok).toBe(true);
    // Clearing the press line's misfeed takes 4 min (press.ts); every other step is taken at once.
    const stopped = jam.createdAt;
    const cleared = stopped + 4 * 60;
    const done = relayOf(sim, jam);
    expect(done.lanes).toEqual(['plant', 'operator', 'team-leader']);
    expect(done.steps.map(step => [step.id, step.state, step.lane, step.owner, step.at])).toEqual([
      ['stopped', 'done', 'plant', 'The station', stopped],
      ['guard-open', 'done', 'operator', 'Luis Romero', stopped],
      ['cleared', 'done', 'operator', 'Luis Romero', cleared],
      ['guard-shut', 'done', 'team-leader', 'Priya Nair', cleared],
      ['reset', 'done', 'operator', 'Luis Romero', cleared],
      ['restarted', 'done', 'operator', 'Luis Romero', cleared],
    ]);
  });

  // Intent: a station's repair level shows the work order that stopped it, before an older one still open there, and no
  // repair level where none was asked for.
  it('shows the work order that stopped a station, and none where nothing was asked for', () => {
    const sim = createSimulation({ ...carPlant, scenario: [] }, { seed: 7, simulated: [] });
    expect(runUntil(sim, current => current.workOrders.some(order => order.mode === 'cap-wear'), 4 * 3600)).toBe(true);
    expect(perform(sim, 'ken', 'inject-fault', { station: 'respot', equipment: 'welders', mode: 'gun-servo' }).ok).toBe(true);
    expect(sim.workOrders.filter(order => order.station === 'respot').map(order => [order.mode, order.state]))
      .toEqual([['cap-wear', 'requested'], ['gun-servo', 'requested']]);
    expect(repairOrderAt(sim, 'respot')?.mode).toBe('gun-servo');
    expect(repairOrderAt(sim, 'sides')).toBeUndefined();
  });
});
