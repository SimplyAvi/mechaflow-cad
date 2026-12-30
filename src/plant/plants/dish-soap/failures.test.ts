/* The dish soap plant failing, signalling and being repaired on the shared plant layer: every failure mode of the
 * data sheets runs, a reading passes its warning and its alarm level and is put right with a part from the store, a
 * jam is cleared, planned work falls due, a repair waits for a part that is not there, a voltage dip trips the
 * packaging line, and the shift's downtime is counted by cause. Levels and intervals are the data sheets'
 * (docs/dish-soap-plant.md, "Failures, signals and repairs"), typed here. */
import { beforeAll, describe, expect, it } from 'vitest';
import {
  advance, causeTime, checkDefinition, createSimulation, downtimeByCause, pendingSteps, perform, ROLES, runUntil, taskCounters,
  type Simulation, type WorkOrder,
} from '../../sim';
import { dishSoapPlant } from './index';

const SHIFT = 12 * 3600;
const everyone = (seed = 7): Simulation => createSimulation(dishSoapPlant, { seed, simulated: [...ROLES] });
const nobody = (seed = 7): Simulation => createSimulation(dishSoapPlant, { seed, simulated: [] });
const orderFor = (sim: Simulation, station: string, mode: string): WorkOrder | undefined =>
  sim.workOrders.find(order => order.station === station && order.mode === mode);
const told = (order: WorkOrder): string[] => order.history.map(entry => entry.text);
const equipmentOf = (station: string, equipment: string) =>
  dishSoapPlant.stations.find(candidate => candidate.id === station)!.equipment.find(candidate => candidate.id === equipment)!;

describe('the data sheets\' failure modes', () => {
  // Intent: each machine's failure modes from the design document run on the layer. Every mode a data
  // sheet lists is a failure mode of a piece of equipment in the simulation, by the sheet's own name, but for the
  // lines the design names as not run: the laboratory's, the UPS battery's and the controller's (the electrical
  // supply and the control system run as the plant's four disturbances), a line that points at another sheet, and
  // a tank sheet's pump lines, which the pumps' own sheet carries.
  it('are each a failure mode of a machine in the simulation, but for the ones the design leaves out', () => {
    const running = new Set(dishSoapPlant.stations.flatMap(station => station.equipment.flatMap(equipment => equipment.failureModes.map(mode => mode.name.toLowerCase()))));
    const plain = (name: string): string => name.replace(/ on the (centrifugal|lobe) pumps.*$/, '').replace(/ on pumps above 5 kW$/, '').toLowerCase();
    const runs = (name: string): boolean => [...running].some(candidate => candidate === plain(name) || candidate.includes(plain(name).replace(/^pump /, '')));
    const left = dishSoapPlant.machines!.flatMap(sheet => sheet.failureModes.filter(mode => !runs(mode.name)).map(mode => `${sheet.tag}: ${mode.name}`));
    expect(left).toEqual([
      'QC-371: An instrument out of calibration',
      'QC-371: A sample mixed up',
      'QC-371: A queue of samples that holds batches',
      'CIP-501: Supply pump modes, as listed for the transfer pumps',
      // The next two run as the disturbances voltage-dip and breaker-trip.
      'EL-731: Voltage dips that trip drives',
      'EL-731: Breaker trips',
      'EL-731: UPS battery ageing',
      // And these two as controller-supply and network-loss.
      'PLC-801 to CMMS-806: Controller power supply failure',
      'PLC-801 to CMMS-806: Network loss to a remote rack (the outputs go to their safe state)',
      'PLC-801 to CMMS-806: Historian disk full',
      'PLC-801 to CMMS-806: Screen frozen',
    ]);
    expect(dishSoapPlant.disturbances!.map(disturbance => disturbance.id)).toEqual(['voltage-dip', 'breaker-trip', 'network-loss', 'controller-supply']);
    expect(checkDefinition(dishSoapPlant)).toEqual([]);
  });

  // Intent: each machine's failure modes run on that machine. Fault seen on screen: the mixer's pH probe
  // offered "viscometer drift" to call maintenance for. Sheet AT-323/4 is one sheet for the viscometer and the pH
  // probe; each of its three lines names its instrument.
  it('gives each of two instruments on one sheet the lines that name it', () => {
    const lines = (equipment: string): string[] => equipmentOf('mixer', equipment).failureModes.map(mode => mode.name);
    expect(lines('at-323')).toEqual(['Viscometer drift against the lab']);
    expect(lines('at-324')).toEqual(['pH electrode ageing (slope and offset)', 'pH reference junction fouling']);
  });

  // Intent: condition readings with their warning and alarm limits. The feed pump's sheet gives ISO
  // 10816 zones for its bearing housing: warning at 4.5 mm/s, alarm at 5.6, trip at 8.9.
  it('carry the sheet\'s warning, alarm and trip levels into the reading the engine trends', () => {
    const vibration = equipmentOf('filler-feed', 'p-361').signals!.find(signal => signal.id === 'bearing-and-timing-gear-wear')!;
    expect(vibration).toMatchObject({ warn: 4.5, alarm: 5.6, limit: 8.9, initial: 4.2, risePerHour: 1.5 });
    const mode = equipmentOf('filler-feed', 'p-361').failureModes.find(candidate => candidate.signal === vibration.id)!;
    expect(mode).toMatchObject({ cause: 'wear', effect: 'stop', repair: { part: 'bearing-set', lockout: true, by: 'maintenance' } });
  });
});

describe('where a sheet\'s lines run', () => {
  const modesOf = (station: string, equipment: string): string[] => equipmentOf(station, equipment).failureModes.map(mode => mode.name);
  const tasksOf = (station: string, equipment: string): Array<[string | undefined, string]> => (equipmentOf(station, equipment).tasks ?? []).map(task => [task.kind, task.name]);

  // Intent: the Dec 30 code review found overfill and level drift on the reactor and mixer landing on their
  // agitators, the brine cartridge filter on the brine agitator, and the case machines' suction cup wear and
  // miscounted cases on all three of CE-410, PK-411 and CS-412. Each fault is on the machine it names.
  it('puts each fault on the machine its sheet line is about', () => {
    expect(modesOf('reactor', 'r-311')).toEqual(expect.arrayContaining(['Overfill', 'Level transmitter drift']));
    expect(modesOf('reactor', 'a-311')).not.toContain('Overfill');
    expect(modesOf('mixer', 'm-321')).toContain('Overfill');
    expect(modesOf('mixer', 'a-321')).not.toContain('Overfill');
    expect(modesOf('brine', 'cf-131')).toEqual(['Cartridge filter plugging']);
    expect(modesOf('brine', 'agitator')).not.toContain('Cartridge filter plugging');
    expect(modesOf('brine', 'tk-131')).toEqual(['Overfill']);
    expect(modesOf('case-erector', 'former')).toContain('Suction cup wear (dropped blanks)');
    expect(modesOf('case-packer', 'pick-head')).toEqual(expect.arrayContaining(['Suction cup wear (dropped blanks)', 'Miscounted cases', 'Jams']));
    expect(modesOf('case-erector', 'former')).not.toContain('Miscounted cases');
    expect(modesOf('case-sealer', 'sealer')).toEqual(expect.arrayContaining(['Jams']));
    expect(modesOf('case-sealer', 'sealer')).not.toEqual(expect.arrayContaining(['Suction cup wear (dropped blanks)']));
    expect(modesOf('case-sealer', 'sealer')).not.toContain('Miscounted cases');
    expect(modesOf('hot-water-generator', 'e-722')).toContain('E-722 fouling');
    expect(modesOf('hot-water-generator', 'hw-721')).not.toContain('E-722 fouling');
  });

  // Intent: the Dec 30 code review: a line that names no machine was given to the station's first equipment or to every
  // station of its sheet, so checkDefinition now fails it. The compressor's air leaks name no piece of the compressor
  // station on their own, so without the sheet's `on` nothing scores.
  it('fails checkDefinition for a line that nothing places', () => {
    expect(checkDefinition(dishSoapPlant)).toEqual([]);
    const without = (sheet: string, line: string) => ({
      ...dishSoapPlant,
      machines: dishSoapPlant.machines!.map(candidate => (candidate.tag === sheet
        ? { ...candidate, failureModes: candidate.failureModes.map(mode => (mode.name === line ? { name: mode.name } : mode)) }
        : candidate)),
    });
    expect(checkDefinition(without('AC-701 and AD-702', 'Air leaks'))).toEqual([
      'Data sheet AC-701 and AD-702: "Air leaks" names none of the stations or equipment it could be on; give it an `on`.',
    ]);
    expect(checkDefinition(without('CE-410, PK-411 and CS-412', 'Jams'))).toEqual([
      'Data sheet CE-410, PK-411 and CS-412: "Jams" names none of the stations or equipment it could be on; give it an `on`.',
    ]);
  });

  // Intent: the Dec 30 code review: the compressor's "Coolant filter, separator and air filter; check the 109 °C switch"
  // was classed as a calibration by the word "check" inside it. A task's kind follows its verb.
  it('classes a task by its verb, so a filter change with a check in it is no calibration', () => {
    expect(tasksOf('compressor', 'ac-701')).toContainEqual([undefined, 'Coolant filter, separator and air filter; check the 109 °C switch']);
    expect(tasksOf('labeller', 'heads')).toEqual(expect.arrayContaining([['calibration', 'Calibrate the sensors'], ['calibration', 'Full audit']]));
  });

  // Intent: the Dec 30 code review: the shift's readings said the nozzle seals, gripper cups and coder core were near
  // the end of their lives while their planned tasks said 62%, 64% and 56% used. A part near the end of its life has
  // a task near due.
  it('starts the tasks of the parts the shift shows near their end of life near due', () => {
    const sim = nobody();
    const used = (station: string, task: string): number => taskCounters(sim).find(counter => counter.station.id === station && counter.task.id === task)!.used;
    expect(used('filler', 'change-the-nozzle-seals')).toBeCloseTo(0.98, 2);
    expect(used('palletiser', 'change-the-gripper-cups')).toBeCloseTo(0.98, 2);
    expect(used('coder', 'core-service')).toBeGreaterThan(0.9);
  });
});

describe('the feed pump\'s bearing through a shift', () => {
  let day: Simulation;
  let order: WorkOrder;
  beforeAll(() => {
    day = everyone();
    runUntil(day, current => orderFor(current, 'filler-feed', 'bearing-and-timing-gear-wear')?.state === 'closed', SHIFT);
    order = orderFor(day, 'filler-feed', 'bearing-and-timing-gear-wear')!;
  }, 30_000);

  // Intent: a condition reading crosses its warning and then its alarm level, each with an alarm and
  // one work order; the technician's lockout, zero-energy check, cause, spare part, repair and return
  // to service with its checks.
  it('warns, asks for a work order, alarms, and is repaired under lockout with a bearing set from the store', () => {
    expect(order.kind).toBe('predictive');
    expect(order.urgent).toBe(true);
    expect(told(order).map(text => text.split(/[:;.]/)[0])).toEqual([
      'Asked for by its bearing housing vibration at 4',
      'Bearing housing vibration passed its alarm level of 5',
      expect.stringMatching(/ sent$/),
      'Technician arrived',
      'Locked out and tagged with their own lock',
      'Zero energy verified',
      'Cause found',
      'Took 1 bearing and seal set from the store',
      'Repair started',
      'Repair done',
      'Lock and tag taken off',
      'Return to service',
      'Signed off by the operator',
      'Restart approved',
    ]);
    const alarms = day.alarms.filter(alarm => alarm.workOrder === order.id);
    expect(alarms.map(alarm => [alarm.priority, alarm.active])).toEqual([['low', false], ['medium', false]]);
    // Two sets were in the store and the reorder level is one: taking one orders two more.
    expect(day.stock['bearing-set']).toBe(1);
    expect(day.log.filter(entry => entry.kind === 'stock').map(entry => entry.text)).toContain('2 bearing and seal sets ordered: 1 left, at or under the reorder level of 1.');
    expect(order.partUsed).toBe('bearing-set');
  });

  // Intent: gradual wear: the new bearing reads healthy again and wears at its life's pace.
  it('reads healthy again after the repair', () => {
    const start = equipmentOf('filler-feed', 'p-361').signals!.find(signal => signal.id === 'bearing-and-timing-gear-wear')!.start;
    expect(day.stations['filler-feed'].signals['p-361/bearing-and-timing-gear-wear']).toBeCloseTo(start, 2);
  });
});

describe('stops on the packaging line', () => {
  // Intent: conveyor jams as minor stops; the operator clears them. The sheet's two
  // minutes to clear a jam is the stop.
  it('lets the packaging operator clear a conveyor jam at the labeller, counted as a minor stop of two minutes', () => {
    const sim = nobody();
    advance(sim, 100);
    expect(perform(sim, 'lucia', 'inject-fault', { station: 'labeller', equipment: 'cv-409', mode: 'jams' }).ok).toBe(true);
    const order = orderFor(sim, 'labeller', 'jams')!;
    const target = { station: 'labeller', workOrder: order.id };
    expect(order.kind).toBe('jam');
    expect(perform(sim, 'marta', 'clear-jam', target).ok).toBe(false);
    for (const step of ['open-guard', 'clear-jam']) {
      if (pendingSteps(sim).some(pending => pending.action === step && pending.target.workOrder === order.id)) expect(perform(sim, 'kofi', step as never, target).ok).toBe(true);
    }
    advance(sim, 100 + 120);
    while (order.state !== 'closed') {
      const next = pendingSteps(sim).find(pending => pending.target.station === 'labeller')!;
      expect(perform(sim, 'kofi', next.action, next.target).ok).toBe(true);
    }
    expect(causeTime(sim, 'labeller')['minor-stop']).toBe(120);
  });

  // Intent: power dips: a voltage dip trips the drives of the packaging line; nothing is broken, no
  // work order is raised, and an operator restarts each machine.
  it('trips the running packaging machines on a voltage dip, with an alarm each and no work order', () => {
    const sim = nobody();
    expect(runUntil(sim, current => current.stations.labeller.status === 'working', SHIFT)).toBe(true);
    const before = sim.workOrders.length;
    expect(perform(sim, 'lucia', 'inject-fault', { station: 'filler', disturbance: 'voltage-dip' }).ok).toBe(true);
    expect(sim.stations.labeller.status).toBe('tripped');
    expect(sim.stations.mixer.status).not.toBe('tripped');
    expect(sim.alarms.filter(alarm => alarm.active).map(alarm => alarm.text)).toContain('LB-405 labeller stopped: its drive tripped on undervoltage during a dip in the supply.');
    expect(sim.workOrders).toHaveLength(before);
    expect(perform(sim, 'kofi', 'restart', { station: 'labeller' }).ok).toBe(true);
    expect(sim.stations.labeller.status).not.toBe('tripped');
  });
});

describe('planned work and the store', () => {
  // Intent: run-hour counters bring planned maintenance due. The labeller's sensors are calibrated
  // every 500 running hours and were last done 498 hours ago, so they fall due two running hours into the shift;
  // the calibration is counted as calibration.
  it('brings the labeller\'s sensor calibration due after two running hours, with a work order and no alarm', () => {
    const sim = everyone();
    expect(runUntil(sim, current => orderFor(current, 'labeller', 'calibrate-the-sensors') !== undefined, SHIFT)).toBe(true);
    const order = orderFor(sim, 'labeller', 'calibrate-the-sensors')!;
    expect(order.kind).toBe('planned');
    expect(told(order)[0]).toBe('Due by its counter: 500 running hours of 500.');
    expect(sim.stations.labeller.runningSeconds / 3600).toBeCloseTo(2, 1);
    expect(sim.alarms.some(alarm => alarm.workOrder === order.id)).toBe(false);
    expect(runUntil(sim, () => order.state === 'closed', SHIFT)).toBe(true);
    expect(causeTime(sim, 'labeller').calibration).toBeGreaterThanOrEqual(20 * 60);
    expect(taskCounters(sim).find(counter => counter.task.id === 'calibrate-the-sensors' && counter.station.id === 'labeller')!.hours).toBeLessThan(2);
  });

  // Intent: the repair uses a spare part from stock; waiting for a spare part is its
  // own downtime cause. The store holds one set of chuck inserts and the next takes a day to come, so the second
  // capper repair of a shift waits with the machine locked out.
  it('waits for a chuck insert set once the only one in the store is used, and counts the wait as waiting for a part', () => {
    const sim = everyone();
    const wear = { station: 'filler', equipment: 'capping-heads', mode: 'chuck-insert-wear' };
    advance(sim, 100);
    expect(perform(sim, 'lucia', 'inject-fault', wear).ok).toBe(true);
    const first = sim.workOrders.find(order => order.station === 'filler' && order.mode === wear.mode && order.kind === 'corrective')!;
    expect(runUntil(sim, () => first.state === 'closed', SHIFT)).toBe(true);
    expect(first.partUsed).toBe('chuck-inserts');
    expect(sim.stock['chuck-inserts']).toBe(0);

    expect(perform(sim, 'lucia', 'inject-fault', wear).ok).toBe(true);
    const second = sim.workOrders.find(order => order !== first && order.station === 'filler' && order.mode === wear.mode && order.kind === 'corrective')!;
    expect(runUntil(sim, () => second.state === 'diagnosed', SHIFT)).toBe(true);
    const diagnosedAt = sim.now;
    expect(told(second)[told(second).length - 1]).toMatch(/It needs 1 chuck insert set; 0 in the store\.$/);
    advance(sim, diagnosedAt + 1800);
    expect(second.state).toBe('diagnosed');
    // The wait for the part counts from the technician's arrival: the machine stands for want of it from then on.
    const arrivedAt = second.history.find(entry => entry.text === 'Technician arrived.')!.at;
    expect(causeTime(sim, 'filler')['waiting-part']).toBe(sim.now - arrivedAt);
    expect(sim.now - arrivedAt).toBeGreaterThanOrEqual(1800);
  });
});

describe('a shift\'s downtime', () => {
  // Intent: downtime is counted by cause. A shift of seed 7 with its wear, its planned work and its
  // jams has time under planned maintenance, cleaning, calibration, minor stops, starved, blocked and quality hold;
  // the drills above show breakdown and the waits for a technician and a part.
  it('is counted under each cause the shift had', () => {
    const sim = everyone();
    advance(sim, SHIFT);
    const causes = downtimeByCause(sim).filter(entry => entry.seconds > 0).map(entry => entry.cause);
    for (const cause of ['planned-maintenance', 'cleaning', 'calibration', 'minor-stop', 'starved', 'blocked', 'quality-hold']) expect(causes).toContain(cause);
    expect(pendingSteps(sim).filter(step => step.action === 'dispatch' && sim.now - sim.workOrders.find(order => order.id === step.target.workOrder)!.createdAt > 3 * 3600)).toEqual([]);
    expect(sim.log.filter(entry => entry.kind === 'refused')).toEqual([]);
  }, 30_000);
});
