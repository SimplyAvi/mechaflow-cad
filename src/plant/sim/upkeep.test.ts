/* Keeping machines running on the plant layer, on the lemonade plant with upkeep: planned work that falls due by a
 * counter, the checks a repair goes through, the spare part it takes, what people outside maintenance may ask for,
 * stops nobody repairs, and the downtime each of them is counted under. */
import { describe, expect, it } from 'vitest';
import { lemonadeFlowsheet } from '../../test/lemonadePlant';
import { lemonadeUpkeep, upkeepShift } from '../../test/lemonadeUpkeep';
import {
  advance, arrivalOf, causeTime, checkDefinition, createSimulation, downtimeByCause, pendingSteps, perform, plantFigures, ROLES, runUntil, stackLight, taskCounters, type PlantDefinition, type Simulation, type Target,
} from './index';
import type { SpareDef } from './model';
import { partCount, partName } from './upkeep';

const SHIFT = 8 * 3600;
const TRAVEL = 240;
const orderFor = (sim: Simulation, mode: string) => sim.workOrders.find(order => order.mode === mode && order.state !== 'closed')!;
const lineLight = (sim: Simulation) => stackLight(sim, lemonadeFlowsheet.symbols.find(symbol => symbol.id === 'line')!);
const stuck = (sim: Simulation) => perform(sim, 'eli', 'inject-fault', { station: 'filler', equipment: 'valve', mode: 'stuck' });
const refusal = (reason: string) => ({ ok: false, reason });

/** Sends Cal to the valve's work order and has him lock out, prove zero energy and find the cause. */
function toDiagnosed(sim: Simulation, target: Target): void {
  expect(perform(sim, 'cal', 'dispatch', target).ok).toBe(true);
  advance(sim, sim.now + TRAVEL);
  expect(perform(sim, 'cal', 'lock', target).ok).toBe(true);
  expect(perform(sim, 'cal', 'try-start', target).ok).toBe(true);
  expect(perform(sim, 'cal', 'find-cause', target).ok).toBe(true);
}

/** Takes a finished repair back into service: lock off, test run, the operator's sign-off, the supervisor's approval. */
function toService(sim: Simulation, target: Target): void {
  expect(perform(sim, 'cal', 'unlock', target).ok).toBe(true);
  expect(perform(sim, 'cal', 'verify', target).ok).toBe(true);
  expect(perform(sim, 'ana', 'sign-off', target).ok).toBe(true);
  expect(perform(sim, 'dee', 'approve-restart', target).ok).toBe(true);
}

describe('planned maintenance', () => {
  // Intent: requirement 4, cycle counters bring planned maintenance due, with a work order and an amber light; the
  // technician does it under lockout with a part from the store, and it is counted as planned maintenance.
  it('raises a work order and no alarm when a task reaches its cycles, and starts the count again once it is done', () => {
    const sim = upkeepShift();
    expect(runUntil(sim, current => orderFor(current, 'seals') !== undefined, SHIFT)).toBe(true);
    const order = orderFor(sim, 'seals');
    expect(sim.stations.filler.cycles).toBe(20);
    expect(order).toMatchObject({ kind: 'planned', station: 'filler', equipment: 'valve', state: 'requested' });
    expect(order.history[0].text).toBe('Due by its counter: 20 cycles of 20.');
    expect(sim.alarms.some(alarm => alarm.workOrder === order.id)).toBe(false);
    expect(sim.stations.filler.fault).toBeNull();
    expect(taskCounters(sim).find(counter => counter.task.id === 'seals')).toMatchObject({ cycles: 20, used: 1, order });
    expect(lineLight(sim)).toMatchObject({ lamp: 'amber', warning: true });

    const target = { station: 'filler', workOrder: order.id };
    expect(perform(sim, 'cal', 'dispatch', target).ok).toBe(true);
    expect(runUntil(sim, current => current.stations.filler.status === 'planned-stop', SHIFT)).toBe(true);
    const stoppedAt = sim.now;
    expect(perform(sim, 'cal', 'lock', target).ok).toBe(true);
    expect(perform(sim, 'cal', 'try-start', target).ok).toBe(true);
    // Planned work has no cause to find.
    expect(perform(sim, 'cal', 'find-cause', target)).toEqual(refusal(`${order.id} does not wait for its cause.`));
    expect(perform(sim, 'cal', 'repair', target).ok).toBe(true);
    expect(order.partUsed).toBe('valve-seal');
    expect(sim.stock['valve-seal']).toBe(0);
    advance(sim, sim.now + 10 * 60);
    expect(order.state).toBe('repaired');
    toService(sim, target);
    expect(order.state).toBe('closed');
    expect(taskCounters(sim).find(counter => counter.task.id === 'seals')).toMatchObject({ cycles: 0, used: 0, order: undefined });
    expect(causeTime(sim, 'filler')['planned-maintenance']).toBe(sim.now - stoppedAt);
    expect(causeTime(sim, 'filler').breakdown).toBeUndefined();
  });

  // Intent: requirement 8, downtime by cause and the mean repair. A planned stop that stands for want of its part is
  // counted as waiting for a part, like a repair's, and planned work is no repair in the mean time to repair. The
  // store opens without the seal kit; Cal's first try at 20 cycles orders two, which take 30 minutes.
  it('counts a planned stop without its part as waiting for a part, and its work as no repair', () => {
    const plant = lemonadeUpkeep();
    const sim = createSimulation({ ...plant, spares: plant.spares!.map(spare => (spare.id === 'valve-seal' ? { ...spare, stock: 0 } : spare)) }, { seed: 3, simulated: ['quality'] });
    expect(runUntil(sim, current => orderFor(current, 'seals') !== undefined, SHIFT)).toBe(true);
    const order = orderFor(sim, 'seals');
    const target = { station: 'filler', workOrder: order.id };
    expect(perform(sim, 'cal', 'dispatch', target).ok).toBe(true);
    expect(runUntil(sim, current => current.stations.filler.status === 'planned-stop', SHIFT)).toBe(true);
    const stoppedAt = sim.now;
    expect(perform(sim, 'cal', 'lock', target).ok).toBe(true);
    expect(perform(sim, 'cal', 'try-start', target).ok).toBe(true);
    expect(perform(sim, 'cal', 'repair', target)).toEqual(refusal('there is no valve seal kit in the store; more arrive in 30 min.'));
    advance(sim, stoppedAt + 30 * 60);
    expect(perform(sim, 'cal', 'repair', target).ok).toBe(true);
    advance(sim, sim.now + 10 * 60);
    toService(sim, target);
    expect(order.state).toBe('closed');
    expect(causeTime(sim, 'filler')).toMatchObject({ 'waiting-part': 30 * 60, 'planned-maintenance': 10 * 60 });
    expect(plantFigures(sim)).toMatchObject({ meanRepairMinutes: null, repairs: 0 });
  });

  // Intent: requirement 4, run-hour counters bring planned maintenance due; requirement 3, calibration is its own
  // downtime cause.
  it('raises a task by running hours counted from when it was last done, and counts a calibration as calibration', () => {
    const sim = upkeepShift();
    expect(runUntil(sim, current => orderFor(current, 'sensor') !== undefined, SHIFT)).toBe(true);
    const order = orderFor(sim, 'sensor');
    // Due at 500 h, last done 499.9 h ago: a tenth of an hour of labelling, twelve drums of 30 s each.
    expect(sim.stations.labeller.cycles).toBe(12);
    expect(order.history[0].text).toBe('Due by its counter: 500 running hours of 500.');
    const target = { station: 'labeller', workOrder: order.id };
    expect(perform(sim, 'cal', 'dispatch', target).ok).toBe(true);
    expect(runUntil(sim, current => current.stations.labeller.status === 'planned-stop', SHIFT)).toBe(true);
    const stoppedAt = sim.now;
    expect(perform(sim, 'cal', 'repair', target).ok).toBe(true);
    advance(sim, sim.now + 5 * 60);
    expect(perform(sim, 'cal', 'verify', target).ok).toBe(true);
    expect(perform(sim, 'ana', 'sign-off', target).ok).toBe(true);
    expect(perform(sim, 'dee', 'approve-restart', target).ok).toBe(true);
    expect(causeTime(sim, 'labeller').calibration).toBe(sim.now - stoppedAt);
    expect(sim.now - stoppedAt).toBe(300);
    expect(taskCounters(sim).find(counter => counter.task.id === 'sensor')!.hours).toBe(0);
  });
});

describe('a repair with people in the loop', () => {
  // Intent: requirement 5, the technician locks out, verifies zero energy, finds the cause, repairs and returns the
  // machine to service with its checks (locks off, test run, the operator's sign-off), each in that order and each
  // recorded with who did it and when; the repair level reads which step each entry finishes from its stage.
  it('refuses each step taken before the one it rests on, and records who did each and when', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(stuck(sim).ok).toBe(true);
    const order = orderFor(sim, 'stuck');
    const target = { station: 'filler', workOrder: order.id };
    expect(perform(sim, 'cal', 'dispatch', target).ok).toBe(true);
    advance(sim, 100 + TRAVEL);

    expect(perform(sim, 'cal', 'try-start', target)).toEqual(refusal('put your own lock on first, then try to start it.'));
    expect(perform(sim, 'cal', 'lock', target).ok).toBe(true);
    expect(perform(sim, 'cal', 'repair', target)).toEqual(refusal('verify zero energy first: try to start it with your lock on.'));
    expect(perform(sim, 'cal', 'find-cause', target)).toEqual(refusal('verify zero energy first: nobody reaches into a machine that was only locked.'));
    expect(perform(sim, 'cal', 'try-start', target).ok).toBe(true);
    expect(perform(sim, 'cal', 'repair', target)).toEqual(refusal('find the cause first, so the repair puts the right thing right.'));
    expect(perform(sim, 'cal', 'find-cause', target).ok).toBe(true);
    expect(perform(sim, 'cal', 'repair', target).ok).toBe(true);
    advance(sim, 100 + TRAVEL + 20 * 60);
    expect(order.state).toBe('repaired');

    expect(perform(sim, 'cal', 'verify', target)).toEqual(refusal('take every lock off first: the test cycle runs under power.'));
    expect(perform(sim, 'cal', 'unlock', target).ok).toBe(true);
    expect(perform(sim, 'dee', 'approve-restart', target)).toEqual(refusal('the repair has not been tested yet.'));
    expect(perform(sim, 'cal', 'verify', target).ok).toBe(true);
    expect(perform(sim, 'dee', 'approve-restart', target)).toEqual(refusal('an operator has not signed the machine off yet.'));
    expect(perform(sim, 'cal', 'sign-off', target)).toEqual(refusal('a maintenance technician may not sign a repaired machine off; ask an operator or team leader.'));
    expect(perform(sim, 'ana', 'sign-off', target).ok).toBe(true);
    expect(perform(sim, 'dee', 'approve-restart', target).ok).toBe(true);

    expect(order.history).toEqual([
      { at: 100, text: 'Filling valve stuck stopped Drum filler.', stage: 'reported' },
      { at: 100, text: 'Cal Reyes sent.', person: 'cal', stage: 'sent' },
      { at: 340, text: 'Technician arrived.', person: 'cal', stage: 'on-site' },
      { at: 340, text: 'Locked out and tagged with their own lock.', person: 'cal', stage: 'locked-out' },
      { at: 340, text: 'Zero energy verified: tried to start it and nothing moved; pressure, heat and stored motion released.', person: 'cal', stage: 'zero-energy' },
      { at: 340, text: 'Cause found: The valve seal has swollen and holds the stem. It needs 1 valve seal kit; 1 in the store.', person: 'cal', stage: 'diagnosed' },
      { at: 340, text: 'Took 1 valve seal kit from the store; 0 left.', person: 'cal' },
      { at: 340, text: 'Repair started: Free the valve.', person: 'cal' },
      { at: 1540, text: 'Repair done.', person: 'cal', stage: 'repaired' },
      { at: 1540, text: 'Lock and tag taken off; tools out and everyone clear of the cell.', person: 'cal', stage: 'lock-off' },
      { at: 1540, text: 'Return to service: locks off, guards on, test run at slow speed passed.', person: 'cal', stage: 'tested' },
      { at: 1540, text: 'Signed off by the operator: the machine is clean, clear and ready to run.', person: 'ana', stage: 'signed-off' },
      { at: 1540, text: 'Restart approved.', person: 'dee', stage: 'approved' },
    ]);
    expect(sim.stations.filler.status).not.toBe('awaiting-restart');
  });

  // Intent: requirement 5, people in the loop: the roles nobody plays at the screen are played by the simulated crew,
  // which goes through the same checks in the same order.
  it('has the simulated crew take a breakdown from the alarm to the approved restart through every check', () => {
    const sim = upkeepShift([...ROLES]);
    advance(sim, 100);
    expect(stuck(sim).ok).toBe(true);
    const order = orderFor(sim, 'stuck');
    expect(runUntil(sim, () => order.state === 'closed', 2 * 3600)).toBe(true);
    expect(order.history.map(entry => [entry.text.split(/[:;.]/)[0], entry.person])).toEqual([
      ['Filling valve stuck stopped Drum filler', undefined],
      ['Cal Reyes sent', 'dee'],
      ['Technician arrived', 'cal'],
      ['Locked out and tagged with their own lock', 'cal'],
      ['Zero energy verified', 'cal'],
      ['Cause found', 'cal'],
      ['Took 1 valve seal kit from the store', 'cal'],
      ['Repair started', 'cal'],
      ['Repair done', 'cal'],
      ['Lock and tag taken off', 'cal'],
      ['Return to service', 'cal'],
      ['Signed off by the operator', 'ana'],
      ['Restart approved', 'dee'],
    ]);
    expect(sim.alarms[0]).toMatchObject({ kind: 'fault', active: false, acknowledged: { person: 'ana' } });
  });

  // Intent: requirement 5, the repair uses a spare part from stock; requirement 3, downtime is counted by cause:
  // waiting for a technician, waiting for a spare part, and the breakdown's repair.
  it('takes the part from the store, orders more at the reorder level, waits when the shelf is empty, and counts each wait by its cause', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(stuck(sim).ok).toBe(true);
    const first = { station: 'filler', workOrder: orderFor(sim, 'stuck').id };
    toDiagnosed(sim, first);
    expect(perform(sim, 'cal', 'repair', first).ok).toBe(true);
    expect(sim.stock['valve-seal']).toBe(0);
    // One was on the shelf and the reorder level is one, so two are ordered as it is taken; they take 30 minutes.
    expect(arrivalOf(sim, 'valve-seal')).toBe(340 + 30 * 60);
    expect(sim.log.filter(entry => entry.kind === 'stock').map(entry => entry.text)).toEqual([
      `1 valve seal kit taken from the store for ${first.workOrder}; 0 left.`,
      '2 valve seal kits ordered: 0 left, at or under the reorder level of 1.',
    ]);
    advance(sim, 1540);
    toService(sim, first);

    expect(stuck(sim).ok).toBe(true);
    const order = orderFor(sim, 'stuck');
    const second = { station: 'filler', workOrder: order.id };
    toDiagnosed(sim, second);
    expect(sim.now).toBe(1780);
    expect(perform(sim, 'cal', 'repair', second)).toEqual(refusal('there is no valve seal kit in the store; more arrive in 6 min.'));
    expect(pendingSteps(sim).some(step => step.action === 'repair')).toBe(false);
    expect(order.state).toBe('diagnosed');

    advance(sim, 2140);
    expect(sim.stock['valve-seal']).toBe(2);
    expect(sim.log.filter(entry => entry.kind === 'stock').at(-1)!.text).toBe('2 valve seal kits arrived; 2 in the store.');
    expect(perform(sim, 'cal', 'repair', second).ok).toBe(true);
    expect(sim.stock['valve-seal']).toBe(1);
    advance(sim, 3340);
    toService(sim, second);

    // 0 to 100 it waited for lemonade; each failure waited 240 s for Cal; the second waited 360 s for the seals;
    // each repair took 1,200 s.
    expect(causeTime(sim, 'filler')).toEqual({ starved: 100, 'waiting-technician': 480, 'waiting-part': 360, breakdown: 2400 });
    expect(downtimeByCause(sim).find(entry => entry.cause === 'waiting-part')).toEqual({
      cause: 'waiting-part', seconds: 360, stations: [{ station: 'filler', name: 'Drum filler', seconds: 360 }],
    });
  });

  // Intent: requirement 5, the store's entries in the shift log read as English: a count above one takes the
  // plural, and an initialism in a part's name keeps its capitals.
  it('names a count of spare parts in the plural and keeps an initialism in a part name', () => {
    const part = (name: string): SpareDef => ({ id: 'part', name, stock: 1, reorderAt: 0, orderQuantity: 1, leadMinutes: 60 });
    expect([partCount(1, part('Valve seal kit')), partCount(4, part('Suction cup set')), partCount(2, part('Brush')), partCount(2, part('UV lamp'))])
      .toEqual(['1 valve seal kit', '4 suction cup sets', '2 brushes', '2 UV lamps']);
    expect(partName(part('UV lamp'))).toBe('UV lamp');
  });

  // Intent: requirement 5, a repair's step and its log entry name the machine part as it reads inside a sentence.
  it('names the part under repair in lower case inside the step and the log entry', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(stuck(sim).ok).toBe(true);
    const target = { station: 'filler', workOrder: orderFor(sim, 'stuck').id };
    toDiagnosed(sim, target);
    expect(pendingSteps(sim).find(step => step.action === 'repair')?.text).toBe('Repair filling valve');
    expect(perform(sim, 'cal', 'repair', target)).toEqual({ ok: true, text: 'Cal Reyes started repairing filling valve (20 min).' });
  });

  // Intent: requirement 5, the operator calls maintenance and holds a batch; each role does only its own part.
  it('lets an operator call maintenance to a machine and hold its work, each with a reason, and nobody else', () => {
    const sim = upkeepShift([]);
    const call = { station: 'transfer', equipment: 'pump', mode: 'bearing' };
    expect(perform(sim, 'cal', 'call-maintenance', { ...call, reason: 'It rattles' })).toEqual(refusal('a maintenance technician may not call maintenance to a machine; ask an operator or team leader.'));
    expect(perform(sim, 'ana', 'call-maintenance', call)).toEqual(refusal('say what you saw, so the technician knows what to look for.'));
    expect(perform(sim, 'ana', 'call-maintenance', { ...call, reason: 'It rattles on start' }).ok).toBe(true);
    const order = orderFor(sim, 'bearing');
    expect(order).toMatchObject({ kind: 'predictive', state: 'requested', history: [{ at: 0, text: 'Called by Ana Ruiz: It rattles on start', person: 'ana' }] });
    expect(perform(sim, 'ana', 'call-maintenance', { ...call, reason: 'Again' })).toEqual(refusal(`${order.id} is already open for that.`));

    expect(perform(sim, 'ana', 'hold-work', { station: 'transfer', reason: 'Looks cloudy' })).toEqual(refusal('there is nothing in the station to hold.'));
    expect(runUntil(sim, current => current.stations.mixer.current !== null, SHIFT)).toBe(true);
    expect(perform(sim, 'eli', 'hold-work', { station: 'mixer', reason: 'Looks cloudy' })).toEqual(refusal('a plant engineer may not hold work for quality; ask an operator, team leader or quality inspector.'));
    expect(perform(sim, 'ana', 'hold-work', { station: 'mixer' })).toEqual(refusal('say why it is held.'));
    expect(perform(sim, 'ana', 'hold-work', { station: 'mixer', reason: 'Looks cloudy' }).ok).toBe(true);
    expect(sim.alarms[sim.alarms.length - 1]).toMatchObject({ kind: 'hold', priority: 'medium', text: 'Mixing vessel: work held by Ana Ruiz: Looks cloudy' });
    expect(perform(sim, 'ben', 'release-hold', { station: 'mixer' }).ok).toBe(true);
    expect(sim.stations.mixer.held).toBe(false);
  });
});

describe('stops nobody repairs', () => {
  // Intent: requirement 3, power dips; a drive that tripped is restarted by an operator and counted as a minor stop.
  it('trips the running stations a disturbance reaches, lights them red, and counts the stop as a minor stop until an operator restarts them', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(perform(sim, 'eli', 'inject-fault', { station: 'filler', disturbance: 'dip' }).ok).toBe(true);
    expect([sim.stations.filler.status, sim.stations.labeller.status, sim.stations.transfer.status]).toEqual(['tripped', 'tripped', 'starved']);
    expect(lineLight(sim).lamp).toBe('red');
    expect(sim.alarms.map(alarm => alarm.text)).toEqual([
      'Drum filler stopped: its drive tripped on undervoltage.',
      'Drum labeller stopped: its drive tripped on undervoltage.',
    ]);
    expect(sim.workOrders).toHaveLength(0);
    advance(sim, 400);
    expect(perform(sim, 'cal', 'restart', { station: 'filler' }).ok).toBe(false);
    expect(perform(sim, 'ana', 'restart', { station: 'filler' }).ok).toBe(true);
    expect(sim.stations.filler.status).toBe('starved');
    expect(causeTime(sim, 'filler')['minor-stop']).toBe(300);
  });

  // Intent: requirement 3, jams and minor stops; a machine without a guard door is cleared without one.
  it('lets an operator clear a jam at a machine without a guard, and counts it as a minor stop', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(perform(sim, 'eli', 'inject-fault', { station: 'labeller', equipment: 'head', mode: 'label-jam' }).ok).toBe(true);
    const target = { station: 'labeller', workOrder: orderFor(sim, 'label-jam').id };
    expect(pendingSteps(sim).filter(step => step.target.workOrder === target.workOrder).map(step => step.action)).toEqual(['clear-jam']);
    expect(perform(sim, 'ana', 'clear-jam', target).ok).toBe(true);
    advance(sim, 100 + 2 * 60);
    expect(perform(sim, 'ana', 'restart', target).ok).toBe(true);
    expect(sim.workOrders[0].state).toBe('closed');
    expect(causeTime(sim, 'labeller')['minor-stop']).toBe(120);
  });

  // Intent: THIS STEP, downtime by cause read by a plant engineer. A jam nobody clears for a quarter of an hour is not
  // fifteen minutes of minor stops: the first five minutes are, and the rest is lost waiting for an operator, both while
  // it stands and once it is cleared.
  it('counts no more than five minutes of a jam left standing as a minor stop, and the rest as waiting for an operator', () => {
    const sim = upkeepShift([]);
    advance(sim, 100);
    expect(perform(sim, 'eli', 'inject-fault', { station: 'labeller', equipment: 'head', mode: 'label-jam' }).ok).toBe(true);
    advance(sim, 100 + 15 * 60);
    expect(causeTime(sim, 'labeller')).toMatchObject({ 'minor-stop': 300, 'waiting-operator': 600 });
    const target = { station: 'labeller', workOrder: orderFor(sim, 'label-jam').id };
    expect(perform(sim, 'ana', 'clear-jam', target).ok).toBe(true);
    advance(sim, 100 + 17 * 60);
    expect(perform(sim, 'ana', 'restart', target).ok).toBe(true);
    expect(sim.stations.labeller.causeTime).toMatchObject({ 'minor-stop': 300, 'waiting-operator': 720 });
  });
});

describe('cleaning', () => {
  // Intent: requirement 3, downtime by cause: CIP and changeover. A repair that is a cleaning is counted as cleaning,
  // not as a breakdown or planned maintenance.
  it('counts a repair that is a cleaning under cleaning', () => {
    const sim = upkeepShift();
    expect(runUntil(sim, current => current.stations.filler.made > 0, SHIFT)).toBe(true);
    expect(perform(sim, 'ana', 'call-maintenance', { station: 'filler', equipment: 'valve', mode: 'clogged', reason: 'Drums fill slowly' }).ok).toBe(true);
    const target = { station: 'filler', workOrder: orderFor(sim, 'clogged').id };
    expect(perform(sim, 'cal', 'dispatch', target).ok).toBe(true);
    expect(runUntil(sim, current => current.stations.filler.status === 'planned-stop', SHIFT)).toBe(true);
    const stoppedAt = sim.now;
    expect(perform(sim, 'cal', 'lock', target).ok).toBe(true);
    expect(perform(sim, 'cal', 'try-start', target).ok).toBe(true);
    expect(perform(sim, 'cal', 'find-cause', target).ok).toBe(true);
    expect(perform(sim, 'cal', 'repair', target).ok).toBe(true);
    advance(sim, sim.now + 15 * 60);
    toService(sim, target);
    expect(sim.now - stoppedAt).toBe(900);
    expect(causeTime(sim, 'filler').cleaning).toBe(900);
    expect(causeTime(sim, 'filler').breakdown).toBeUndefined();
    expect(causeTime(sim, 'filler')['planned-maintenance']).toBeUndefined();
  });

  // Intent: the same cause, for a station that waits for a vessel to be handed back clean: a buffer marked as a
  // cleaning wait makes the time its taker lacks it cleaning, not starved. The pump waits 1,200 s, one batch's
  // making, for the first batch.
  it('counts the wait for a buffer marked as a cleaning wait under cleaning, and under starved without the mark', () => {
    const base = lemonadeUpkeep();
    const marked = { ...base, buffers: base.buffers.map(buffer => (buffer.id === 'blend' ? { ...buffer, waitIs: 'cleaning' as const } : buffer)) };
    const waits = (plant: PlantDefinition) => {
      const sim = createSimulation(plant, { seed: 3, simulated: ['quality'] });
      advance(sim, 1200);
      return causeTime(sim, 'transfer');
    };
    expect(waits(marked)).toMatchObject({ cleaning: 1200 });
    expect(waits(marked).starved).toBeUndefined();
    expect(waits(base)).toMatchObject({ starved: 1200 });
    expect(waits(base).cleaning).toBeUndefined();
  });
});

describe('a plant definition with upkeep', () => {
  // Intent: the layer refuses a definition whose upkeep cannot run, so a plant author hears of it before a shift does.
  it('says what is wrong with an alarm level outside its band and a part the store does not list', () => {
    const plant = lemonadeUpkeep();
    expect(checkDefinition(plant)).toEqual([]);
    const pump = plant.stations.find(station => station.id === 'transfer')!.equipment[0];
    const broken = {
      ...plant,
      spares: plant.spares!.filter(spare => spare.id !== 'bearing-kit'),
      stations: plant.stations.map(station => (station.id !== 'transfer' ? station : {
        ...station, equipment: [{ ...pump, signals: [{ ...pump.signals![0], alarm: 9.5 }] }],
      })),
    };
    expect(checkDefinition(broken)).toEqual([
      'transfer/pump: the alarm level of vibration must lie between its warning and its limit.',
      'transfer/pump: mode bearing uses spare part "bearing-kit", which the plant\'s store does not list.',
    ]);
  });
});
