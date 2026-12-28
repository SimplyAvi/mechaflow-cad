/* The plant's mechanics as discrete events: a station takes from its input buffers, works for its cycle, and puts what
 * it made into its output buffer, waiting while an input is empty (starved) or its output is full (blocked). Wear
 * raises signals every cycle, a signal past its warning level asks for maintenance, and a failure stops the station
 * until people put it right (actions.ts). Events at one time run in the order they were scheduled, and every draw
 * comes from the seeded source, so a run replays exactly. */
import type { EquipmentDef, FailureModeDef, PlantDefinition, RoleId, Seconds, SignalDef, StationDef } from './model';
import { checkParts } from './parts';
import { seeded } from './random';
import { ROLES } from './roles';
import { DOWN, type ActiveFault, type Alarm, type LogEntry, type SimEvent, type Simulation, type StationRun, type StationStatus, type Unit, type WorkOrder } from './state';

const DEFAULT_CREW = { acknowledge: 30, dispatch: 60, travel: 240, lockout: 120, verify: 180, approve: 60, reset: 20, release: 600 };

/** What is wrong with a definition, in words; an empty list means it can run. */
export function checkDefinition(def: PlantDefinition): string[] {
  const problems: string[] = [];
  const buffers = new Set(def.buffers.map(buffer => buffer.id));
  const areas = new Set(def.areas.map(area => area.id));
  const named = (id: string, what: string): void => { if (!buffers.has(id)) problems.push(`${what} names buffer "${id}", which the plant does not have.`); };
  for (const source of def.sources) named(source.into, `Source ${source.id}`);
  for (const sink of def.sinks) named(sink, 'The plant\'s output');
  for (const station of def.stations) {
    if (!areas.has(station.area)) problems.push(`Station ${station.id} is in area "${station.area}", which the plant does not have.`);
    if (!(station.cycleSeconds > 0)) problems.push(`Station ${station.id} needs a cycle time above zero.`);
    for (const input of station.inputs) named(input.buffer, `Station ${station.id}`);
    named(station.output.buffer, `Station ${station.id}`);
    if (station.reject) named(station.reject, `Station ${station.id}'s rejects`);
    if (station.quality?.inspects && !station.reject) problems.push(`Station ${station.id} inspects but has no reject buffer.`);
    for (const equipment of station.equipment) {
      const signals = new Set((equipment.signals ?? []).map(signal => signal.id));
      for (const mode of equipment.failureModes) {
        if (mode.cause === 'wear' && (!mode.signal || !signals.has(mode.signal))) problems.push(`${station.id}/${equipment.id}: wear mode ${mode.id} needs one of its equipment's signals.`);
        if (mode.cause !== 'wear' && !(mode.mtbfHours && mode.mtbfHours > 0)) problems.push(`${station.id}/${equipment.id}: mode ${mode.id} needs a mean time between failures.`);
      }
      for (const routine of equipment.routines ?? []) {
        if (!signals.has(routine.lowers.signal)) problems.push(`${station.id}/${equipment.id}: routine ${routine.id} lowers a signal its equipment does not have.`);
      }
    }
  }
  problems.push(...checkMachines(def), ...checkParts(def));
  return problems;
}

/** What is wrong with the machines' data sheets: a sheet must be findable by its tag and say where its machine is. */
function checkMachines(def: PlantDefinition): string[] {
  const problems: string[] = [];
  const areas = new Set(def.areas.map(area => area.id));
  const tags = new Set<string>();
  for (const sheet of def.machines ?? []) {
    if (tags.has(sheet.tag)) problems.push(`Two data sheets carry the tag ${sheet.tag}.`);
    tags.add(sheet.tag);
    if (!areas.has(sheet.area)) problems.push(`Data sheet ${sheet.tag} is in area "${sheet.area}", which the plant does not have.`);
    if (!sheet.at.length && !sheet.outside) problems.push(`Data sheet ${sheet.tag} has no place in the plant and does not say why.`);
    for (const place of sheet.at) {
      if ('buffer' in place) {
        if (!def.buffers.some(buffer => buffer.id === place.buffer)) problems.push(`Data sheet ${sheet.tag} names buffer "${place.buffer}", which the plant does not have.`);
      } else if ('source' in place) {
        if (!def.sources.some(source => source.id === place.source)) problems.push(`Data sheet ${sheet.tag} names source "${place.source}", which the plant does not have.`);
      } else {
        const station = def.stations.find(candidate => candidate.id === place.station);
        if (!station) problems.push(`Data sheet ${sheet.tag} names station "${place.station}", which the plant does not have.`);
        else if (place.equipment && !station.equipment.some(equipment => equipment.id === place.equipment)) {
          problems.push(`Data sheet ${sheet.tag} names equipment "${place.equipment}", which station ${place.station} does not have.`);
        }
      }
    }
    for (const mode of sheet.failureModes) {
      if (mode.reading && !mode.basis) problems.push(`Data sheet ${sheet.tag}: the limits of "${mode.name}" do not say what they rest on.`);
    }
  }
  return problems;
}

const key = (...parts: string[]): string => parts.join('/');

export const stationDef = (sim: Simulation, id: string): StationDef => {
  const found = sim.def.stations.find(station => station.id === id);
  if (!found) throw new Error(`No station ${id}`);
  return found;
};

export const equipmentDef = (sim: Simulation, station: string, id: string): EquipmentDef => {
  const found = stationDef(sim, station).equipment.find(equipment => equipment.id === id);
  if (!found) throw new Error(`No equipment ${id} in ${station}`);
  return found;
};

export const modeDef = (sim: Simulation, station: string, equipment: string, id: string): FailureModeDef => {
  const found = equipmentDef(sim, station, equipment).failureModes.find(mode => mode.id === id);
  if (!found) throw new Error(`No failure mode ${id} on ${station}/${equipment}`);
  return found;
};

export const level = (sim: Simulation, buffer: string): number => sim.buffers[buffer].units.reduce((sum, unit) => sum + unit.quantity, 0);

const capacity = (sim: Simulation, buffer: string): number => sim.def.buffers.find(candidate => candidate.id === buffer)!.capacity;
const measureOf = (sim: Simulation, buffer: string) => sim.def.buffers.find(candidate => candidate.id === buffer)!.measure;
const isSink = (sim: Simulation, buffer: string): boolean => sim.def.sinks.includes(buffer);

function nextId(sim: Simulation, counter: string): number {
  sim.counters[counter] = (sim.counters[counter] ?? 0) + 1;
  return sim.counters[counter];
}

const serial = (n: number): string => String(n).padStart(4, '0');

export function log(sim: Simulation, entry: Omit<LogEntry, 'at'>): void {
  sim.log.push({ at: sim.now, ...entry });
}

export function schedule(sim: Simulation, event: Omit<SimEvent, 'seq'>): void {
  const item: SimEvent = { ...event, seq: sim.seq++ };
  // The queue stays sorted by time, then by when it was scheduled; insertion from the back is cheap because most
  // events land near the end.
  let index = sim.queue.length;
  while (index > 0 && (sim.queue[index - 1].at > item.at || (sim.queue[index - 1].at === item.at && sim.queue[index - 1].seq > item.seq))) index -= 1;
  sim.queue.splice(index, 0, item);
}

/** The name of what a buffer holds: what the station feeding it makes, or what its source delivers. */
function unitNameFor(def: PlantDefinition, buffer: string): string {
  const station = def.stations.find(candidate => candidate.output.buffer === buffer);
  if (station) return station.output.unitName;
  const source = def.sources.find(candidate => candidate.into === buffer);
  if (source) return source.unitName;
  return def.buffers.find(candidate => candidate.id === buffer)?.name ?? buffer;
}

/** The names the units in a buffer can carry: what the stations filling it make, or what its sources deliver. */
const namesIn = (def: PlantDefinition, buffer: string): string[] => [
  ...def.stations.filter(station => station.output.buffer === buffer || station.reject === buffer).map(station => station.output.unitName),
  ...def.sources.filter(source => source.into === buffer).map(source => source.unitName),
  unitNameFor(def, buffer),
];

/** Whether a station makes one unit from one, so the unit keeps its number: Body 0042 is the same body in every shop. */
function keepsNumber(def: PlantDefinition, station: StationDef): boolean {
  const first = station.inputs[0];
  const counted = (buffer: string) => def.buffers.find(candidate => candidate.id === buffer)?.measure === 'count';
  return first !== undefined && first.take === 1 && station.output.make === 1 && counted(first.buffer) && counted(station.output.buffer);
}

function numberingOf(def: PlantDefinition): Map<string, string> {
  const joined = new Map<string, string>();
  const lead = (name: string): string => {
    while (joined.has(name)) name = joined.get(name)!;
    return name;
  };
  for (const station of def.stations.filter(candidate => keepsNumber(def, candidate))) {
    for (const name of namesIn(def, station.inputs[0].buffer)) {
      const [from, to] = [lead(name), lead(station.output.unitName)];
      if (from !== to) joined.set(to, from);
    }
  }
  return new Map([...joined.keys()].map(name => [name, lead(name)]));
}

function newUnit(sim: Simulation, name: string, quantity: number, from?: Unit[]): Unit {
  const n = nextId(sim, `unit:${sim.numbering.get(name) ?? name}`);
  return {
    id: `${name}-${serial(n)}`,
    name: `${name} ${serial(n)}`,
    quantity,
    lot: from?.[0]?.name,
    defects: from ? from.flatMap(unit => unit.defects) : [],
    reworked: from ? from.reduce((sum, unit) => sum + unit.reworked, 0) : 0,
    startedAt: from && from.length ? Math.min(...from.map(unit => unit.startedAt)) : sim.now,
  };
}

function fill(sim: Simulation, buffer: string, quantity: number, name: string): void {
  const run = sim.buffers[buffer];
  if (measureOf(sim, buffer) === 'count') {
    for (let i = 0; i < quantity; i += 1) run.units.push(newUnit(sim, name, 1));
  } else if (quantity > 0) {
    run.units.push(newUnit(sim, name, quantity));
  }
}

function topUpSources(sim: Simulation, buffer: string): void {
  for (const source of sim.def.sources.filter(candidate => candidate.into === buffer)) {
    while (level(sim, buffer) + source.quantity <= capacity(sim, buffer)) fill(sim, buffer, source.quantity, source.unitName);
  }
}

function emptyTime(): Record<StationStatus, Seconds> {
  return {
    'in-repair': 0, 'locked-out': 0, 'safety-stop': 0, faulted: 0, 'awaiting-restart': 0, held: 0, routine: 0,
    'planned-stop': 0, paused: 0, working: 0, blocked: 0, starved: 0,
  };
}

function newStationRun(sim: Simulation, station: StationDef): StationRun {
  const run: StationRun = {
    id: station.id, current: null, cycleEndsAt: null, frozenLeft: null, cycleToken: 0, out: [], held: false, fault: null,
    guardOpen: false, safetyLatched: false, needsRestart: false, locks: [], repair: null, awaitingApproval: false,
    paused: false, planned: false, routine: null, cycles: 0, runningSeconds: 0, workingSince: null, nextFailure: {},
    signals: {}, warned: [], sinceRoutine: {}, status: 'starved', since: 0, statuses: [{ status: 'starved', at: 0 }], time: emptyTime(), made: 0, madeBad: 0,
    rejected: 0, reworked: 0,
  };
  for (const equipment of station.equipment) {
    for (const signal of equipment.signals ?? []) run.signals[key(equipment.id, signal.id)] = signal.initial ?? signal.start;
    for (const routine of equipment.routines ?? []) run.sinceRoutine[key(equipment.id, routine.id)] = 0;
    for (const mode of equipment.failureModes) {
      if (mode.cause !== 'wear') run.nextFailure[key(equipment.id, mode.id)] = drawFailure(sim, equipment, mode);
    }
  }
  return run;
}

/** Running seconds until a random mode next happens. A group of identical machines fails that many times as often. */
function drawFailure(sim: Simulation, equipment: EquipmentDef, mode: FailureModeDef): Seconds {
  return sim.random.exponential((mode.mtbfHours! * 3600) / (equipment.count ?? 1));
}

export interface SimulationOptions {
  seed?: number;
  /** The roles the simulation plays itself; the rest wait for a person. Every role by default. */
  simulated?: Iterable<RoleId>;
}

export function createSimulation(def: PlantDefinition, options: SimulationOptions = {}): Simulation {
  const problems = checkDefinition(def);
  if (problems.length) throw new Error(`The plant ${def.id} cannot run:\n${problems.join('\n')}`);
  const seed = options.seed ?? 1;
  const sim: Simulation = {
    def, seed, random: seeded(seed), now: 0, seq: 0, queue: [], buffers: {}, stations: {}, alarms: [], workOrders: [],
    log: [], trends: {}, finished: [], counters: {}, numbering: numberingOf(def), simulated: new Set(options.simulated ?? ROLES),
    crewTimes: { ...DEFAULT_CREW, ...def.crew }, planned: new Set(), lineDown: { seconds: 0, since: null },
    areaDown: Object.fromEntries(def.areas.map(area => [area.id, { seconds: 0, since: null }])),
  };
  for (const buffer of def.buffers) sim.buffers[buffer.id] = { id: buffer.id, units: [] };
  for (const buffer of def.buffers) if (buffer.initial) fill(sim, buffer.id, buffer.initial, unitNameFor(def, buffer.id));
  for (const source of def.sources) topUpSources(sim, source.into);
  for (const station of def.stations) sim.stations[station.id] = newStationRun(sim, station);
  for (const fault of def.scenario ?? []) {
    schedule(sim, { at: fault.at, kind: 'scenario', station: fault.station, equipment: fault.equipment, mode: fault.mode });
  }
  for (const station of def.stations) tryStart(sim, station.id);
  refreshAll(sim);
  return sim;
}

/** Stopped for a reason of its own, so its cycle is frozen and nothing leaves it. */
export const halted = (run: StationRun): boolean =>
  run.guardOpen || run.safetyLatched || run.needsRestart || run.fault !== null || run.locks.length > 0 || run.repair !== null
  || run.awaitingApproval || run.paused;

const canStart = (run: StationRun): boolean =>
  !halted(run) && !run.routine && !run.planned && !run.held && run.out.length === 0 && run.current === null;

export function statusOf(run: StationRun): StationStatus {
  if (run.repair) return 'in-repair';
  if (run.locks.length) return 'locked-out';
  if (run.guardOpen || run.safetyLatched || run.needsRestart) return 'safety-stop';
  if (run.fault) return 'faulted';
  if (run.awaitingApproval) return 'awaiting-restart';
  if (run.held) return 'held';
  if (run.routine) return 'routine';
  if (run.paused) return 'paused';
  if (run.cycleEndsAt !== null) return 'working';
  if (run.planned) return 'planned-stop';
  if (run.out.length) return 'blocked';
  return 'starved';
}

/** The stations whose output leaves the plant: the end of the line, where the plant's figures are read. */
export const endStations = (sim: Simulation): StationDef[] => sim.def.stations.filter(station => sim.def.sinks.includes(station.output.buffer));

/** The stations a shop's work leaves it from: those whose product leaves the plant, goes to a station in another shop,
 * or goes to no station at all. */
export function areaExits(def: PlantDefinition, area: string): StationDef[] {
  return def.stations.filter(station => {
    if (station.area !== area) return false;
    const takers = def.stations.filter(taker => taker.inputs.some(input => input.buffer === station.output.buffer));
    return def.sinks.includes(station.output.buffer) || takers.length === 0 || takers.some(taker => taker.area !== area);
  });
}

const exits = new WeakMap<PlantDefinition, Map<string, StationDef[]>>();
/** A plant's shop exits, worked out once per plant, since the status refresh runs on every event. */
function exitsOf(sim: Simulation, area: string): StationDef[] {
  let known = exits.get(sim.def);
  if (!known) exits.set(sim.def, known = new Map(sim.def.areas.map(item => [item.id, areaExits(sim.def, item.id)])));
  return known.get(area)!;
}

/** Adds to a down-time tally when it starts or stops being down. */
function tally(down: boolean, time: { seconds: Seconds; since: Seconds | null }, now: Seconds): void {
  if (down && time.since === null) time.since = now;
  if (!down && time.since !== null) {
    time.seconds += now - time.since;
    time.since = null;
  }
}

export function refreshAll(sim: Simulation): void {
  let anyDown = false;
  for (const run of Object.values(sim.stations)) {
    const status = statusOf(run);
    anyDown ||= DOWN.has(status);
    if (status === run.status) continue;
    run.time[run.status] += sim.now - run.since;
    if (DOWN.has(status) !== DOWN.has(run.status)) {
      log(sim, { kind: 'status', station: run.id, text: `${stationDef(sim, run.id).name}: ${statusNames[status]}.` });
    }
    run.status = status;
    run.since = sim.now;
    run.statuses.push({ status, at: sim.now });
  }
  // The line is down while some station is stopped and no station at the end of the line is working. Which stop holds
  // the end up is not traced, so a stop the buffers ride through still counts whenever the end of the line waits, even
  // for its usual gap between units. The end of the line waiting with nothing stopped is lost speed instead.
  const notWorking = (stations: StationDef[]): boolean => stations.every(station => sim.stations[station.id].status !== 'working');
  tally(anyDown && notWorking(endStations(sim)), sim.lineDown, sim.now);
  // A shop is down by the same rule, on its own stations and the ones its work leaves it from. A shop that waits on
  // another shop's stop is starved or blocked, not down, so the stop counts against the shop it is in.
  for (const area of sim.def.areas) {
    const stopped = sim.def.stations.some(station => station.area === area.id && DOWN.has(sim.stations[station.id].status));
    tally(stopped && notWorking(exitsOf(sim, area.id)), sim.areaDown[area.id], sim.now);
  }
}

export const statusNames: Readonly<Record<StationStatus, string>> = {
  'in-repair': 'in repair',
  'locked-out': 'locked out',
  'safety-stop': 'in a safety stop',
  faulted: 'stopped by a fault',
  'awaiting-restart': 'waiting for restart approval',
  held: 'held for quality',
  routine: 'running a routine',
  'planned-stop': 'stopped for planned maintenance',
  paused: 'paused',
  working: 'working',
  blocked: 'blocked',
  starved: 'starved',
};

function takeFrom(sim: Simulation, buffer: string, quantity: number): Unit[] {
  const run = sim.buffers[buffer];
  const taken: Unit[] = [];
  let needed = quantity;
  while (needed > 1e-9 && run.units.length) {
    const head = run.units[0];
    if (head.quantity <= needed + 1e-9) {
      taken.push(run.units.shift()!);
      needed -= head.quantity;
    } else {
      // A piece cut from a bigger unit, such as half a litre from a batch, keeps the batch's name, so what is made from
      // it names that batch as its lot.
      taken.push({ ...head, id: `${head.id}.${nextId(sim, `cut:${head.id}`)}`, quantity: needed, defects: [...head.defects] });
      head.quantity -= needed;
      needed = 0;
    }
  }
  return taken;
}

/** Stations that feed or reject into a buffer, which may move once it has room. */
const feeders = (sim: Simulation, buffer: string): StationDef[] =>
  sim.def.stations.filter(station => station.output.buffer === buffer || station.reject === buffer);
const takers = (sim: Simulation, buffer: string): StationDef[] =>
  sim.def.stations.filter(station => station.inputs.some(input => input.buffer === buffer));

export function tryStart(sim: Simulation, id: string): void {
  const run = sim.stations[id];
  if (!canStart(run)) return;
  const def = stationDef(sim, id);
  if (def.inputs.some(input => level(sim, input.buffer) + 1e-9 < input.take)) return;
  const current: Unit[] = [];
  for (const input of def.inputs) current.push(...takeFrom(sim, input.buffer, input.take));
  run.current = current;
  begin(sim, run, def.cycleSeconds);
  for (const input of def.inputs) {
    topUpSources(sim, input.buffer);
    for (const feeder of feeders(sim, input.buffer)) unload(sim, feeder.id);
  }
}

/** Starts or restarts the clock on a cycle with this much left, and schedules any random failure that falls inside it. */
function begin(sim: Simulation, run: StationRun, seconds: Seconds): void {
  run.cycleEndsAt = sim.now + seconds;
  run.workingSince = sim.now;
  run.cycleToken += 1;
  schedule(sim, { at: run.cycleEndsAt, kind: 'cycle-end', station: run.id, token: run.cycleToken });
  let soonest: { at: Seconds; equipment: string; mode: string } | null = null;
  for (const [modeKey, due] of Object.entries(run.nextFailure)) {
    const at = sim.now + Math.max(0, due - run.runningSeconds);
    if (at < run.cycleEndsAt && (!soonest || at < soonest.at)) {
      const [equipment, mode] = modeKey.split('/');
      soonest = { at, equipment, mode };
    }
  }
  if (soonest) schedule(sim, { at: soonest.at, kind: 'failure', station: run.id, token: run.cycleToken, equipment: soonest.equipment, mode: soonest.mode });
}

function stopClock(sim: Simulation, run: StationRun): void {
  if (run.workingSince !== null) run.runningSeconds += sim.now - run.workingSince;
  run.workingSince = null;
}

/** Stops a cycle under way where it is; it finishes the time it has left when the station runs again. */
export function freeze(sim: Simulation, run: StationRun): void {
  if (run.routine?.endsAt != null) {
    run.routine.left = run.routine.endsAt - sim.now;
    run.routine.endsAt = null;
  }
  if (run.cycleEndsAt === null) return;
  run.frozenLeft = run.cycleEndsAt - sim.now;
  run.cycleEndsAt = null;
  run.cycleToken += 1;
  stopClock(sim, run);
}

/** Lets a station go on once nothing halts it: the frozen cycle first, then what waits to leave, then the next cycle. */
export function resume(sim: Simulation, id: string): void {
  const run = sim.stations[id];
  if (halted(run)) return;
  if (run.routine) {
    if (run.routine.endsAt === null) scheduleRoutineEnd(sim, id, run.routine.left);
    return;
  }
  if (run.frozenLeft !== null && run.current) {
    const left = run.frozenLeft;
    run.frozenLeft = null;
    begin(sim, run, left);
    return;
  }
  unload(sim, id);
  tryStart(sim, id);
}

export function unload(sim: Simulation, id: string): void {
  const run = sim.stations[id];
  if (halted(run) || run.held) return;
  const returns = stationDef(sim, id).quality?.rework === true;
  while (run.out.length) {
    const { unit, to } = run.out[0];
    if (isSink(sim, to)) {
      run.out.shift();
      finish(sim, unit);
      continue;
    }
    // A reworked unit goes back to the check that sent it away, where it held a place before. Holding it back while
    // that queue is full would leave the check waiting on rework and rework on the check, and the line stopped for good.
    if (!returns && level(sim, to) + unit.quantity > capacity(sim, to) + 1e-9) break;
    run.out.shift();
    sim.buffers[to].units.push(unit);
    for (const taker of takers(sim, to)) tryStart(sim, taker.id);
  }
  tryStart(sim, id);
}

function finish(sim: Simulation, unit: Unit): void {
  const good = unit.defects.length === 0;
  sim.finished.push({ at: sim.now, unit, good });
  log(sim, { kind: good ? 'finished' : 'escaped', text: good ? `${unit.name} finished.` : `${unit.name} left the plant with ${unit.defects.map(defect => defect.name).join(', ')}.` });
}

function riseSignals(sim: Simulation, def: StationDef, run: StationRun): Array<{ equipment: EquipmentDef; signal: SignalDef }> {
  const crossed: Array<{ equipment: EquipmentDef; signal: SignalDef }> = [];
  for (const equipment of def.equipment) {
    for (const signal of equipment.signals ?? []) {
      const signalKey = key(equipment.id, signal.id);
      const spread = signal.noise ? signal.noise * (2 * sim.random.next() - 1) : 0;
      const value = Math.min(signal.limit, run.signals[signalKey] + signal.risePerCycle * (1 + spread));
      run.signals[signalKey] = value;
      const trendKey = key(def.id, signalKey);
      (sim.trends[trendKey] ??= []).push([sim.now, value]);
      if (value >= signal.warn && !run.warned.includes(signalKey)) crossed.push({ equipment, signal });
    }
  }
  return crossed;
}

/** The share of units a station makes bad now: its own rate, and more from each wear mode of effect `defects` past warn. */
function defectsNow(def: StationDef, run: StationRun): Array<{ rate: number; name: string }> {
  const rates: Array<{ rate: number; name: string }> = [];
  if (def.quality?.defectRate) rates.push({ rate: def.quality.defectRate, name: def.quality.defect ?? 'Defect' });
  for (const equipment of def.equipment) {
    for (const mode of equipment.failureModes) {
      if (mode.effect !== 'defects' || !mode.signal || !mode.defectRate) continue;
      const signal = equipment.signals!.find(candidate => candidate.id === mode.signal)!;
      const value = run.signals[key(equipment.id, signal.id)];
      if (value <= signal.warn) continue;
      rates.push({ rate: mode.defectRate * Math.min(1, (value - signal.warn) / (signal.limit - signal.warn)), name: mode.defect ?? mode.name });
    }
  }
  return rates;
}

function cycleEnd(sim: Simulation, id: string): void {
  const def = stationDef(sim, id);
  const run = sim.stations[id];
  stopClock(sim, run);
  run.cycleEndsAt = null;
  const inputs = run.current ?? [];
  run.current = null;
  run.cycles += 1;

  const crossed = riseSignals(sim, def, run);
  for (const { equipment, signal } of crossed) warn(sim, def, equipment, signal);

  const made = makeUnits(sim, def, inputs);
  for (const unit of made) {
    for (const { rate, name } of defectsNow(def, run)) {
      if (sim.random.chance(rate)) unit.defects.push({ name, station: id, at: sim.now });
    }
    let to = def.output.buffer;
    const inspects = def.quality?.inspects;
    const visible = inspects ? unit.defects.filter(defect => !inspects.finds || inspects.finds.includes(defect.name)) : [];
    if (inspects && visible.some(() => sim.random.chance(inspects.detection))) {
      to = def.reject!;
      run.rejected += 1;
      log(sim, { kind: 'reject', station: id, text: `${def.name} rejected ${unit.name}: ${visible.map(defect => defect.name).join(', ')}.` });
      // New defect objects, since the units cut from one batch share theirs.
      unit.defects = unit.defects.map(defect => visible.includes(defect) ? { ...defect, markedBy: id } : defect);
    }
    const fixed = def.quality?.rework ? unit.defects.filter(defect => defect.markedBy) : [];
    if (fixed.length) {
      log(sim, { kind: 'rework', station: id, text: `${def.name} reworked ${unit.name}: ${fixed.map(defect => defect.name).join(', ')} put right.` });
      unit.defects = unit.defects.filter(defect => !fixed.includes(defect));
      unit.reworked += 1;
      run.reworked += 1;
    }
    run.made += 1;
    if (unit.defects.length) run.madeBad += 1;
    run.out.push({ unit, to });
  }
  if (def.quality?.hold && made.length) {
    run.held = true;
    raiseAlarm(sim, {
      station: id, priority: 'medium', kind: 'hold', text: `${made[0].name} waits for a quality release: ${def.quality.hold.reason}.`,
      next: 'A quality inspector tests it and releases it.',
    });
  }

  startRoutines(sim, def, run);
  for (const equipment of def.equipment) {
    for (const mode of equipment.failureModes) {
      if (mode.cause !== 'wear' || mode.effect !== 'stop') continue;
      const signal = equipment.signals!.find(candidate => candidate.id === mode.signal)!;
      if (run.signals[key(equipment.id, signal.id)] >= signal.limit && !run.fault) fail(sim, id, equipment.id, mode.id);
    }
  }
  unload(sim, id);
}

function makeUnits(sim: Simulation, def: StationDef, inputs: Unit[]): Unit[] {
  const { buffer, make, unitName } = def.output;
  const first = inputs[0];
  const number = first?.name.match(/(\d+)$/)?.[1];
  if (keepsNumber(sim.def, def) && number) {
    return [{
      ...first, id: `${unitName}-${number}`, name: `${unitName} ${number}`,
      defects: inputs.flatMap(unit => unit.defects), reworked: inputs.reduce((sum, unit) => sum + unit.reworked, 0),
      startedAt: Math.min(...inputs.map(unit => unit.startedAt)),
    }];
  }
  if (measureOf(sim, buffer) === 'count') return Array.from({ length: make }, () => newUnit(sim, unitName, 1, inputs));
  return [newUnit(sim, unitName, make, inputs)];
}

function startRoutines(sim: Simulation, def: StationDef, run: StationRun): void {
  if (run.routine) return;
  for (const equipment of def.equipment) {
    for (const routine of equipment.routines ?? []) {
      const routineKey = key(equipment.id, routine.id);
      run.sinceRoutine[routineKey] += 1;
      if (run.sinceRoutine[routineKey] < routine.everyCycles || run.routine) continue;
      run.sinceRoutine[routineKey] = 0;
      run.routine = { id: routineKey, endsAt: null, left: routine.seconds };
      scheduleRoutineEnd(sim, def.id, routine.seconds);
    }
  }
}

function scheduleRoutineEnd(sim: Simulation, station: string, seconds: Seconds): void {
  const routine = sim.stations[station].routine!;
  const [equipment, id] = routine.id.split('/');
  routine.endsAt = sim.now + seconds;
  schedule(sim, { at: routine.endsAt, kind: 'routine-end', station, equipment, mode: id });
}

function routineEnd(sim: Simulation, event: SimEvent): void {
  const run = sim.stations[event.station!];
  // A routine held by a stop was given a new end when the station ran again; the end it was first given has passed.
  if (run.routine?.endsAt !== event.at) return;
  const routine = equipmentDef(sim, event.station!, event.equipment!).routines!.find(candidate => candidate.id === event.mode)!;
  const signalKey = key(event.equipment!, routine.lowers.signal);
  const signal = equipmentDef(sim, event.station!, event.equipment!).signals!.find(candidate => candidate.id === routine.lowers.signal)!;
  run.signals[signalKey] = Math.max(signal.start, run.signals[signalKey] - routine.lowers.by);
  run.routine = null;
  resume(sim, event.station!);
}

export function raiseAlarm(sim: Simulation, alarm: Omit<Alarm, 'id' | 'at' | 'active' | 'acknowledged' | 'clearedAt'>): Alarm {
  const raised: Alarm = { ...alarm, id: `A-${serial(nextId(sim, 'alarm'))}`, at: sim.now, active: true, acknowledged: null, clearedAt: null };
  sim.alarms.push(raised);
  log(sim, { kind: 'alarm', station: alarm.station, text: `${alarm.priority} alarm: ${alarm.text}` });
  return raised;
}

export function clearAlarm(sim: Simulation, alarm: Alarm | undefined): void {
  if (!alarm || !alarm.active) return;
  alarm.active = false;
  alarm.clearedAt = sim.now;
}

export function openWorkOrder(sim: Simulation, order: Pick<WorkOrder, 'kind' | 'station' | 'equipment' | 'mode'> & { text: string }): WorkOrder {
  const created: WorkOrder = {
    id: `WO-${serial(nextId(sim, 'work-order'))}`, kind: order.kind, station: order.station, equipment: order.equipment, mode: order.mode,
    createdAt: sim.now, state: 'requested', assignee: null, arrivesAt: null, closedAt: null, stoppedAt: null,
    history: [{ at: sim.now, text: order.text, stage: order.kind === 'jam' ? 'stopped' : 'reported' }],
  };
  sim.workOrders.push(created);
  return created;
}

const openOrderFor = (sim: Simulation, station: string, equipment: string, mode: string): WorkOrder | undefined =>
  sim.workOrders.find(order => order.station === station && order.equipment === equipment && order.mode === mode && order.state !== 'closed');

function warn(sim: Simulation, def: StationDef, equipment: EquipmentDef, signal: SignalDef): void {
  const run = sim.stations[def.id];
  run.warned.push(key(equipment.id, signal.id));
  const value = run.signals[key(equipment.id, signal.id)];
  log(sim, { kind: 'warning', station: def.id, text: `${def.name}, ${equipment.name}: ${signal.name} reached ${round(value)} ${signal.unit}, past its warning level of ${signal.warn}.` });
  for (const mode of equipment.failureModes.filter(candidate => candidate.signal === signal.id)) {
    if (openOrderFor(sim, def.id, equipment.id, mode.id)) continue;
    const order = openWorkOrder(sim, {
      kind: 'predictive', station: def.id, equipment: equipment.id, mode: mode.id,
      text: `Asked for by its ${signal.name.toLowerCase()} at ${round(value)} ${signal.unit}: plan "${mode.name}" before it reaches ${signal.limit} ${signal.unit}.`,
    });
    raiseAlarm(sim, {
      station: def.id, equipment: equipment.id, priority: 'low', kind: 'warning', workOrder: order.id,
      text: `Maintenance due soon: ${equipment.name}, ${signal.name.toLowerCase()} ${round(value)} ${signal.unit} (warning at ${signal.warn}, limit ${signal.limit}).`,
      next: mode.effect === 'defects'
        ? `Plan "${mode.repair.steps[0] ?? mode.name}" soon: ${(mode.defect ?? mode.name).toLowerCase()} defects start past its warning level and grow as it nears its limit of ${signal.limit} ${signal.unit}.`
        : `Send a technician while it still runs: it stops at ${signal.limit} ${signal.unit}.`,
    });
  }
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** A failure mode happens now: the station stops, a work order and an alarm go out. A drill is marked so in the log. */
export function fail(sim: Simulation, station: string, equipment: string, mode: string, drill = false): ActiveFault | null {
  const run = sim.stations[station];
  if (run.fault) return null;
  const def = stationDef(sim, station);
  const equipmentInfo = equipmentDef(sim, station, equipment);
  const modeInfo = modeDef(sim, station, equipment, mode);
  freeze(sim, run);
  const jam = modeInfo.cause === 'jam';
  let order = openOrderFor(sim, station, equipment, mode);
  if (order) {
    order.kind = jam ? 'jam' : 'corrective';
    order.history.push({ at: sim.now, text: 'It failed before it was repaired.' });
  } else {
    order = openWorkOrder(sim, {
      kind: jam ? 'jam' : 'corrective', station, equipment, mode,
      text: `${modeInfo.name} stopped ${def.name}.`,
    });
  }
  order.stoppedAt = sim.now;
  const alarm = raiseAlarm(sim, {
    station, equipment, priority: modeInfo.priority, kind: 'fault', workOrder: order.id,
    text: `${def.name} stopped: ${equipmentInfo.name}, ${modeInfo.name.toLowerCase()}.`,
    next: jam ? 'An operator opens the guard, clears it, closes the guard, resets and restarts.' : 'Send a maintenance technician to repair it.',
  });
  run.fault = { equipment, mode, at: sim.now, alarm: alarm.id, workOrder: order.id };
  if (modeInfo.cause !== 'wear') run.nextFailure[key(equipment, mode)] = run.runningSeconds + drawFailure(sim, equipmentInfo, modeInfo);
  log(sim, { kind: drill ? 'drill' : 'fault', station, text: `${drill ? 'Drill: ' : ''}${def.name} stopped: ${equipmentInfo.name}, ${modeInfo.name.toLowerCase()}.` });
  return run.fault;
}

function failureEvent(sim: Simulation, event: SimEvent): void {
  const run = sim.stations[event.station!];
  if (event.token !== run.cycleToken || run.cycleEndsAt === null) return;
  fail(sim, event.station!, event.equipment!, event.mode!);
}

function repairEnd(sim: Simulation, event: SimEvent): void {
  const run = sim.stations[event.station!];
  if (!run.repair || run.repair.workOrder !== event.workOrder) return;
  const order = sim.workOrders.find(candidate => candidate.id === event.workOrder)!;
  const mode = modeDef(sim, order.station, order.equipment, order.mode);
  for (const signalId of mode.repair.resets ?? []) {
    const signal = equipmentDef(sim, order.station, order.equipment).signals!.find(candidate => candidate.id === signalId)!;
    run.signals[key(order.equipment, signalId)] = signal.start;
    run.warned = run.warned.filter(warned => warned !== key(order.equipment, signalId));
  }
  const person = run.repair.person;
  run.repair = null;
  if (run.fault?.workOrder === order.id) run.fault = null;
  order.state = 'repaired';
  order.history.push({ at: sim.now, text: order.kind === 'jam' ? 'Jam cleared.' : 'Repair done.', person, stage: order.kind === 'jam' ? 'cleared' : 'repaired' });
  log(sim, { kind: 'repair', station: order.station, person, text: `${stationDef(sim, order.station).name}: ${order.kind === 'jam' ? 'jam cleared' : 'repair done'} (${order.id}).` });
  // A cleared jam waits for the guard to shut, a reset and a restart; a repair, for its lock to come off, a test and an approval.
  if (order.kind === 'jam') run.needsRestart = true;
  else run.awaitingApproval = true;
}

function arrive(sim: Simulation, event: SimEvent): void {
  const order = sim.workOrders.find(candidate => candidate.id === event.workOrder);
  if (!order || order.state !== 'assigned') return;
  order.state = 'on-site';
  order.history.push({ at: sim.now, text: 'Technician arrived.', person: order.assignee ?? undefined, stage: 'on-site' });
  // A repair asked for by a warning waits for the cycle under way, then the station stops for it.
  if (order.kind === 'predictive') {
    const run = sim.stations[order.station];
    run.planned = true;
    order.stoppedAt ??= run.cycleEndsAt ?? sim.now;
  }
}

/** Runs one event that is not a crew step (those are run.ts's, which knows the crew). */
export function processEvent(sim: Simulation, event: SimEvent): void {
  switch (event.kind) {
    case 'cycle-end': {
      const run = sim.stations[event.station!];
      if (event.token === run.cycleToken && run.cycleEndsAt !== null) cycleEnd(sim, event.station!);
      break;
    }
    case 'failure': failureEvent(sim, event); break;
    case 'routine-end': routineEnd(sim, event); break;
    case 'repair-end': repairEnd(sim, event); break;
    case 'arrive': arrive(sim, event); break;
    case 'scenario': fail(sim, event.station!, event.equipment!, event.mode!, true); break;
    case 'crew': break;
  }
}
