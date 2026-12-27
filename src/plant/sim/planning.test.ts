/* How the plant layer plans upkeep, on the lemonade plant with upkeep: work that can wait is left for a gap until a
 * reading's alarm level calls for it now, a renewed part wears at its own pace, a job that renews a part closes the
 * job a reading had asked for, the crew sends whichever technician is free, and a plant that counts pieces reads its
 * line as down at the station that makes them. */
import { describe, expect, it } from 'vitest';
import { lemonadeUpkeep, PUMP_VIBRATION } from '../../test/lemonadeUpkeep';
import { advance, createSimulation, perform, ROLES, runUntil, type PlantDefinition, type Simulation, type StationDef, type WorkOrder } from './index';

const SHIFT = 8 * 3600;
/** The layer's own crew times, typed: a minute to send a technician, four to walk. */
const DISPATCH = 60;
const PLANNED = 3600;

const TWO_MORE = [{ id: 'fay', name: 'Fay Lund', role: 'maintenance' as const }, { id: 'gus', name: 'Gus Marsh', role: 'maintenance' as const }];

const withStation = (plant: PlantDefinition, id: string, change: (station: StationDef) => StationDef): PlantDefinition => ({
  ...plant, stations: plant.stations.map(station => (station.id === id ? change(station) : station)),
});
const orderFor = (sim: Simulation, mode: string): WorkOrder | undefined => sim.workOrders.find(order => order.mode === mode);
const sentAt = (order: WorkOrder): number | undefined => order.history.find(entry => / sent\.$/.test(entry.text))?.at;
const refusals = (sim: Simulation): string[] => sim.log.filter(entry => entry.kind === 'refused').map(entry => entry.text);

describe('work that can wait', () => {
  // Intent: requirement 4, a reading crosses a warning and then an alarm limit. The warning asks for work that can be
  // planned; the alarm level means now. The crew leaves the first for its planned time and goes at once on the second.
  it('is left for the crew\'s planned time after a warning, and sent for at once when the reading passes its alarm level', () => {
    // Three technicians, so that none of the three jobs this hour brings waits for a free pair of hands.
    const base = lemonadeUpkeep();
    const plant = { ...base, people: [...base.people, ...TWO_MORE], crew: { planned: PLANNED } };
    const sim = createSimulation(plant, { seed: 3, simulated: [...ROLES] });

    // The label gap passes its warning and has no alarm level to make it urgent: a technician is sent an hour later.
    expect(runUntil(sim, current => orderFor(current, 'crooked') !== undefined, SHIFT)).toBe(true);
    const crooked = orderFor(sim, 'crooked')!;
    expect(runUntil(sim, () => sentAt(crooked) !== undefined, SHIFT)).toBe(true);
    expect(crooked.urgent).toBeUndefined();
    expect(sentAt(crooked)).toBe(crooked.createdAt + PLANNED);

    // The pump's vibration passes its alarm level 11 running minutes after its warning (1.1 mm/s at 6 mm/s an hour),
    // well inside the planned hour: the technician is sent a minute after that.
    const bearing = orderFor(sim, 'bearing')!;
    expect(sentAt(bearing)).toBeDefined();
    const alarmed = bearing.history.find(entry => entry.text === `Bearing vibration passed its alarm level of ${PUMP_VIBRATION.alarm} mm/s: do it now.`)!;
    expect(bearing.urgent).toBe(true);
    expect(alarmed.at).toBeLessThan(bearing.createdAt + PLANNED - DISPATCH);
    expect(sentAt(bearing)).toBe(alarmed.at + DISPATCH);
  });
});

describe('a renewed part', () => {
  // Intent: requirement 3, gradual wear: a bearing at the end of its life climbs fast, and the new one the repair
  // fits wears at its life's pace, not at the old one's.
  it('wears at its own rate once a repair has returned its reading to the start value', () => {
    const renewedPerHour = 0.6;
    const plant = withStation(lemonadeUpkeep(), 'transfer', station => ({
      ...station, equipment: [{ ...station.equipment[0], signals: [{ ...station.equipment[0].signals![0], renewed: { risePerHour: renewedPerHour } }] }],
    }));
    const sim = createSimulation(plant, { seed: 3, simulated: [...ROLES] });
    const pump = sim.stations.transfer;
    const reading = (): number => pump.signals['pump/vibration'];

    expect(runUntil(sim, () => reading() > PUMP_VIBRATION.start, SHIFT)).toBe(true);
    const [early, earlyAt] = [reading(), pump.readAt];
    expect(runUntil(sim, () => pump.readAt > earlyAt, SHIFT)).toBe(true);
    expect((reading() - early) / ((pump.readAt - earlyAt) / 3600)).toBeCloseTo(PUMP_VIBRATION.risePerHour, 6);

    expect(runUntil(sim, current => orderFor(current, 'bearing')?.state === 'closed', SHIFT)).toBe(true);
    expect(reading()).toBe(PUMP_VIBRATION.start);
    expect(runUntil(sim, () => reading() > PUMP_VIBRATION.start, SHIFT)).toBe(true);
    const [first, firstAt] = [reading(), pump.readAt];
    expect(runUntil(sim, () => pump.readAt > firstAt, SHIFT)).toBe(true);
    expect((reading() - first) / ((pump.readAt - firstAt) / 3600)).toBeCloseTo(renewedPerHour, 6);
  });

  // Intent: requirement 4, a work order from each signal, and requirement 5, the repair: a planned task that fits the
  // part a reading had warned of does that reading's work too, so its order closes with the task's and its alarm
  // clears, instead of sending a technician twice for one part.
  it('closes the waiting work order of a reading when another job renews that reading\'s part', () => {
    const plant = withStation(lemonadeUpkeep(), 'filler', station => ({
      ...station, equipment: [{ ...station.equipment[0], tasks: station.equipment[0].tasks!.map(task => ({ ...task, resets: ['flow'] })) }],
    }));
    const sim = createSimulation(plant, { seed: 3, simulated: ['quality'] });
    // The fill rate falls a point a drum from 100: its warning at 90 comes at ten drums, and at twenty, when the seals
    // fall due, it is at its alarm level of 80, so the reading has raised two alarms on its work order.
    expect(runUntil(sim, current => orderFor(current, 'seals') !== undefined, SHIFT)).toBe(true);
    const clogged = orderFor(sim, 'clogged')!;
    const seals = orderFor(sim, 'seals')!;
    expect(clogged.state).toBe('requested');
    expect(sim.alarms.filter(alarm => alarm.workOrder === clogged.id).map(alarm => alarm.active)).toEqual([true, true]);

    const target = { station: 'filler', workOrder: seals.id };
    expect(perform(sim, 'cal', 'dispatch', target).ok).toBe(true);
    expect(runUntil(sim, current => current.stations.filler.status === 'planned-stop', SHIFT)).toBe(true);
    expect(perform(sim, 'cal', 'lock', target).ok).toBe(true);
    expect(perform(sim, 'cal', 'try-start', target).ok).toBe(true);
    expect(perform(sim, 'cal', 'repair', target).ok).toBe(true);
    advance(sim, sim.now + 10 * 60);

    expect(seals.state).toBe('repaired');
    expect(sim.stations.filler.signals['valve/flow']).toBe(100);
    expect(clogged).toMatchObject({ state: 'closed', closedAt: sim.now });
    expect(clogged.history[clogged.history.length - 1]).toEqual({ at: sim.now, text: `Done with ${seals.id}, which renewed the part.` });
    expect(sim.alarms.filter(alarm => alarm.workOrder === clogged.id).map(alarm => alarm.active)).toEqual([false, false]);
  });
});

describe('the simulated crew', () => {
  // Intent: requirement 5, everything recorded with who and when: the crew is refused nothing it should not have
  // tried. A technician it had planned to send to a reading's work order is not sent once another job has closed
  // that order. Here the seals fall due at fifteen drums, five after the fill rate's warning, the supervisor sends
  // Cal to the seals at once, and the hour the warning's work was left for runs out after the seals are in.
  it('does not send a technician to a work order that another job closed while it waited for its planned time', () => {
    const base = lemonadeUpkeep();
    // Three technicians, so that one is free when the hour runs out; with none free the crew sends nobody anyway.
    const plant = withStation({ ...base, people: [...base.people, ...TWO_MORE], crew: { planned: PLANNED } }, 'filler', station => ({
      ...station, equipment: [{
        ...station.equipment[0],
        signals: station.equipment[0].signals!.map(({ alarm: _alarm, ...signal }) => signal),
        tasks: station.equipment[0].tasks!.map(task => ({ ...task, every: { cycles: 15 }, resets: ['flow'] })),
      }],
    }));
    const sim = createSimulation(plant, { seed: 3, simulated: [...ROLES] });
    expect(runUntil(sim, current => orderFor(current, 'seals') !== undefined, SHIFT)).toBe(true);
    const clogged = orderFor(sim, 'clogged')!;
    const seals = orderFor(sim, 'seals')!;
    expect(clogged.state).toBe('requested');
    expect(perform(sim, 'dee', 'dispatch', { station: 'filler', workOrder: seals.id, technician: 'cal' }).ok).toBe(true);
    expect(runUntil(sim, () => seals.state === 'closed', SHIFT)).toBe(true);
    expect(clogged.state).toBe('closed');
    expect(sim.now).toBeLessThan(clogged.createdAt + PLANNED);
    advance(sim, clogged.createdAt + PLANNED + DISPATCH);
    expect(sentAt(clogged)).toBeUndefined();
    expect(refusals(sim)).toEqual([]);
  });

  // Intent: requirement 5, the technician takes the work order: with two breakdowns at once, the crew sends the
  // technician who is free to the second, and with one technician the second waits for them, neither by being refused.
  it('sends a free technician to a second breakdown, and with one technician waits for them without a refusal', () => {
    const two = { ...lemonadeUpkeep(), people: [...lemonadeUpkeep().people, { id: 'fay', name: 'Fay Lund', role: 'maintenance' as const }] };
    const breakBoth = (sim: Simulation): [WorkOrder, WorkOrder] => {
      advance(sim, 100);
      expect(perform(sim, 'eli', 'inject-fault', { station: 'filler', equipment: 'valve', mode: 'stuck' }).ok).toBe(true);
      expect(perform(sim, 'eli', 'inject-fault', { station: 'transfer', equipment: 'pump', mode: 'bearing' }).ok).toBe(true);
      return [orderFor(sim, 'stuck')!, orderFor(sim, 'bearing')!];
    };

    const pair = createSimulation(two, { seed: 3, simulated: [...ROLES] });
    const [valve, pump] = breakBoth(pair);
    expect(runUntil(pair, () => sentAt(valve) !== undefined && sentAt(pump) !== undefined, SHIFT)).toBe(true);
    expect([valve.assignee, pump.assignee].sort()).toEqual(['cal', 'fay']);
    expect([sentAt(valve), sentAt(pump)]).toEqual([100 + DISPATCH, 100 + DISPATCH]);
    expect(refusals(pair)).toEqual([]);

    const alone = createSimulation(lemonadeUpkeep(), { seed: 3, simulated: [...ROLES] });
    const [first, second] = breakBoth(alone);
    expect(runUntil(alone, () => first.state === 'closed' && second.state === 'closed', SHIFT)).toBe(true);
    expect(first.assignee).toBe('cal');
    expect(second.assignee).toBe('cal');
    expect(refusals(alone)).toEqual([]);
  });
});

describe('one technician with two jobs waiting', () => {
  // Intent: requirement 4, alarms by priority, carried into who is sent: when the technician comes free with a
  // planned task and a reading past its alarm level both waiting, the crew sends them to the alarm first, though the
  // planned task has waited longer.
  it('goes to the work a reading\'s alarm level calls for before the planned task that was asked for earlier', () => {
    const sim = createSimulation({ ...lemonadeUpkeep(), crew: { planned: PLANNED } }, { seed: 3, simulated: [...ROLES] });
    const urgentBearing = (): WorkOrder | undefined => sim.workOrders.find(order => order.mode === 'bearing' && order.state === 'requested' && order.urgent);
    // The pump's second bearing warning of the shift: the first set was changed in the morning.
    expect(runUntil(sim, () => sim.workOrders.filter(order => order.mode === 'bearing').length === 2 && urgentBearing() !== undefined, SHIFT)).toBe(true);
    const bearing = urgentBearing()!;
    const seals = orderFor(sim, 'seals')!;
    expect(seals).toMatchObject({ kind: 'planned', state: 'requested' });
    expect(seals.createdAt).toBeLessThan(bearing.createdAt);
    expect(runUntil(sim, () => sentAt(bearing) !== undefined && sentAt(seals) !== undefined, SHIFT)).toBe(true);
    expect(sentAt(bearing)).toBeLessThan(sentAt(seals)!);
  });
});

describe('a plant that counts pieces', () => {
  // Intent: requirement 3, downtime: availability is the share of the shift the line ran. Where the last station works
  // once for many pieces, the line is read at the station that makes the piece: while it fills, the line is not down.
  it('reads the line as down at the station that makes the piece, not at the last station', () => {
    const jamTheLabeller = (plant: PlantDefinition): Simulation => {
      const sim = createSimulation(plant, { seed: 3, simulated: ['quality'] });
      expect(runUntil(sim, current => current.stations.filler.status === 'working' && current.stations.filler.made > 0, SHIFT)).toBe(true);
      expect(perform(sim, 'eli', 'inject-fault', { station: 'labeller', equipment: 'head', mode: 'label-jam' }).ok).toBe(true);
      return sim;
    };
    const base = lemonadeUpkeep();
    const byPiece = jamTheLabeller({ ...base, product: { ...base.product, piece: { station: 'filler', unit: 'drum', units: 'drums', perUnit: 1 } } });
    expect(byPiece.stations.filler.status).toBe('working');
    expect(byPiece.lineDown.since).toBeNull();

    const byEnd = jamTheLabeller(base);
    expect(byEnd.stations.filler.status).toBe('working');
    expect(byEnd.lineDown.since).toBe(byEnd.now);
  });
});
