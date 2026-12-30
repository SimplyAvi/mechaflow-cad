/* The plant's mechanics as discrete events: a station takes from its input buffers, works for its cycle, and puts what
 * it made into its output buffer, waiting while an input is empty (starved) or its output is full (blocked). Wear
 * raises signals every cycle, a signal past its warning level asks for maintenance, and a failure stops the station
 * until people put it right (actions.ts). Events at one time run in the order they were scheduled, and every draw
 * comes from the seeded source, so a run replays exactly. */
import type { CodingDef } from './assurance';
import { annunciate, floodCheck, unshelve } from './alarms';
import { bypassEnd, readingsEvent, scheduleReadings } from './safety';
import { chartEvent, openBatchQc, scheduleChart } from './quality';
import { checkFlowsheet } from './flowsheet';
import { measureUnits, type BufferDef, type EquipmentDef, type FailureModeDef, type Measure, type PhaseDef, type PlantDefinition, type RoleId, type Seconds, type SignalDef, type SourceDef, type StationDef, type StationInput } from './model';
import { checkMeters } from './overview';
import { checkParts } from './parts';
import { seeded } from './random';
import { hostsOf, placements } from './placement';
import { checkAssurance } from './assurance-check';
import { ROLES } from './roles';
import { checkTasks, disturbance, noteCause, restock, scheduleDisturbances, startTasks, taskDef, taskDone, workOf } from './upkeep';
import { DOWN, type ActiveFault, type Alarm, type BatchPhase, type LogEntry, type SimEvent, type Simulation, type StationRun, type StationStatus, type Unit, type WorkOrder } from './state';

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
    for (const side of station.also ?? []) {
      named(side.buffer, `Station ${station.id}'s ${side.name.toLowerCase()}`);
      if (!(side.quantity > 0)) problems.push(`Station ${station.id}: ${side.name.toLowerCase()} needs a quantity above zero.`);
    }
    problems.push(...checkPhases(station));
    for (const equipment of station.equipment) {
      const signals = new Set((equipment.signals ?? []).map(signal => signal.id));
      for (const mode of equipment.failureModes) {
        if (mode.cause === 'wear' && (!mode.signal || !signals.has(mode.signal))) problems.push(`${station.id}/${equipment.id}: wear mode ${mode.id} needs one of its equipment's signals.`);
        if (mode.cause !== 'wear' && !(mode.mtbfHours && mode.mtbfHours > 0)) problems.push(`${station.id}/${equipment.id}: mode ${mode.id} needs a mean time between failures.`);
      }
      for (const routine of equipment.routines ?? []) {
        if (!signals.has(routine.lowers.signal)) problems.push(`${station.id}/${equipment.id}: routine ${routine.id} lowers a signal its equipment does not have.`);
      }
      problems.push(...checkUpkeep(def, station, equipment));
    }
  }
  const stations = new Set(def.stations.map(station => station.id));
  for (const disturbance of def.disturbances ?? []) {
    for (const station of disturbance.stations) if (!stations.has(station)) problems.push(`Disturbance ${disturbance.id} names station "${station}", which the plant does not have.`);
    if (!(disturbance.everyHours > 0)) problems.push(`Disturbance ${disturbance.id} needs a mean time between two of them.`);
  }
  problems.push(...checkBalance(def), ...checkMachines(def), ...checkParts(def), ...checkMeters(def), ...checkFlowsheet(def), ...checkAssurance(def));
  return problems;
}

/** What is wrong with a piece of equipment's alarm levels, planned tasks and the spare parts its work names. */
function checkUpkeep(def: PlantDefinition, station: StationDef, equipment: EquipmentDef): string[] {
  const problems: string[] = [];
  const at = `${station.id}/${equipment.id}`;
  const spares = new Set((def.spares ?? []).map(spare => spare.id));
  const signals = new Set((equipment.signals ?? []).map(signal => signal.id));
  for (const signal of equipment.signals ?? []) {
    if (signal.alarm !== undefined && !(past(signal, signal.alarm, signal.warn) && past(signal, signal.limit, signal.alarm) && signal.alarm !== signal.warn && signal.alarm !== signal.limit)) problems.push(`${at}: the alarm level of ${signal.id} must lie between its warning and its limit.`);
  }
  for (const mode of equipment.failureModes) {
    if (mode.repair.part && !spares.has(mode.repair.part)) problems.push(`${at}: mode ${mode.id} uses spare part "${mode.repair.part}", which the plant's store does not list.`);
    if (mode.cause === 'jam' && mode.repair.by !== 'operator') problems.push(`${at}: jam ${mode.id} is cleared at the cell, so its repair is an operator's.`);
  }
  for (const task of equipment.tasks ?? []) {
    if (equipment.failureModes.some(mode => mode.id === task.id)) problems.push(`${at}: task ${task.id} has the id of one of its failure modes.`);
    if (!(task.every.hours! > 0) && !(task.every.cycles! > 0)) problems.push(`${at}: task ${task.id} needs an interval in running hours or cycles.`);
    if (task.part && !spares.has(task.part)) problems.push(`${at}: task ${task.id} uses spare part "${task.part}", which the plant's store does not list.`);
    for (const signal of task.resets ?? []) if (!signals.has(signal)) problems.push(`${at}: task ${task.id} resets a signal its equipment does not have.`);
  }
  return problems;
}

const CLOSE = 1e-6;

/** What is wrong with a station's phases: together they must be the station's whole cycle, in time and in material. */
function checkPhases(station: StationDef): string[] {
  if (!station.phases) return [];
  const problems: string[] = [];
  if (!station.phases.length) problems.push(`Station ${station.id} has an empty list of phases.`);
  for (const phase of station.phases) {
    if (!(phase.seconds >= 0)) problems.push(`Station ${station.id}: phase ${phase.id} needs a time of zero or more.`);
    if (phase.steps !== undefined && !(Number.isInteger(phase.steps) && phase.steps >= 1)) problems.push(`Station ${station.id}: phase ${phase.id} needs a whole number of steps.`);
  }
  const seconds = station.phases.reduce((sum, phase) => sum + phase.seconds, 0);
  if (Math.abs(seconds - station.cycleSeconds) > CLOSE) problems.push(`Station ${station.id}: its phases take ${seconds} s, its cycle ${station.cycleSeconds} s.`);
  const taken = new Map<string, number>();
  for (const phase of station.phases) for (const take of phase.takes ?? []) taken.set(take.buffer, (taken.get(take.buffer) ?? 0) + take.take);
  for (const input of station.inputs) {
    const phased = taken.get(input.buffer) ?? 0;
    if (Math.abs(phased - input.take) > CLOSE) problems.push(`Station ${station.id}: its phases take ${round(phased)} from ${input.buffer}, its inputs ${input.take}.`);
    taken.delete(input.buffer);
  }
  for (const buffer of taken.keys()) problems.push(`Station ${station.id}: a phase takes from ${buffer}, which is not one of its inputs.`);
  return problems;
}

/** What is wrong with a plant's material balance, where it keeps one: every station must send out what it takes in. */
function checkBalance(def: PlantDefinition): string[] {
  const problems: string[] = [];
  const measures = new Map(def.buffers.map(buffer => [buffer.id, buffer.measure]));
  const piece = def.product.piece;
  if (piece && !def.stations.some(station => station.id === piece.station)) problems.push(`The plant's ${piece.unit} is made at station "${piece.station}", which the plant does not have.`);
  // The counted buffers whose units can carry material: those a station makes or rejects into after taking material
  // in, itself or through counted units that carry some. Bought-in bottles carry none, and neither does a token that
  // stands for a permission, such as a vessel cleaned and ready, so a station taking only those is still checked.
  const carrying = new Set<string>();
  for (let grew = def.balance !== undefined; grew;) {
    grew = false;
    for (const station of def.stations) {
      if (!station.inputs.some(input => measures.get(input.buffer) === def.balance || carrying.has(input.buffer))) continue;
      for (const buffer of [station.output.buffer, station.reject]) {
        if (buffer === undefined || measures.get(buffer) !== 'count' || carrying.has(buffer)) continue;
        carrying.add(buffer);
        grew = true;
      }
    }
  }
  for (const station of def.stations) {
    const out = measures.get(station.output.buffer);
    if (station.output.contents && (!def.balance || out !== def.balance)) problems.push(`Station ${station.id} makes what its inputs held, which needs a balance in its output's measure.`);
    if (!def.balance) continue;
    const taken = station.inputs.reduce((sum, input) => sum + (measures.get(input.buffer) === def.balance ? input.take : 0), 0);
    const carried = station.inputs.some(input => carrying.has(input.buffer));
    const aside = (station.also ?? []).reduce((sum, side) => sum + (measures.get(side.buffer) === def.balance ? side.quantity : 0), 0);
    const unit = measureUnits[def.balance];
    if (out === def.balance && !station.output.contents) {
      // Counted inputs may carry material of their own, which only a run can tell; fixed takes must already add up.
      if (!carried && Math.abs(taken - aside - station.output.make) > CLOSE) {
        problems.push(`Station ${station.id} takes ${round(taken)} ${unit} and sends out ${round(aside + station.output.make)} ${unit}: the difference has no route.`);
      }
    } else if (out !== def.balance && out !== 'count' && taken - aside > CLOSE) {
      problems.push(`Station ${station.id} takes ${round(taken)} ${unit} and sends out ${round(aside)} ${unit}: the difference has no route.`);
    } else if (taken - aside < -CLOSE && !carried) {
      problems.push(`Station ${station.id} takes ${round(taken)} ${unit} and sends ${round(aside)} ${unit} down its side routes.`);
    }
  }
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
    const unplaced = new Set<string>();
    const { hosts } = hostsOf(sheet, def.stations);
    const wrong = new Set<string>();
    for (const line of placements(sheet, def.stations)) {
      if (line.equipment === null && !unplaced.has(line.text)) {
        unplaced.add(line.text);
        problems.push(`Data sheet ${sheet.tag}: "${line.text}" names none of the stations or equipment it could be on; give it an \`on\`.`);
      }
      for (const id of line.line.on ?? []) {
        if (!def.stations.some(station => station.id === id || station.equipment.some(item => item.id === id))) problems.push(`Data sheet ${sheet.tag}: "${line.text}" is on "${id}", which the plant does not have.`);
        else if (!hosts.some(host => host.station.id === id || host.station.equipment.some(item => item.id === id)) && !wrong.has(`${line.text}/${id}`)) {
          wrong.add(`${line.text}/${id}`);
          problems.push(`Data sheet ${sheet.tag}: "${line.text}" is on "${id}", which is not one of the stations or equipment this sheet is for.`);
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

/** A definition's lookups, built once: the engine asks them on every event. */
interface Index {
  stations: Map<string, StationDef>;
  buffers: Map<string, BufferDef>;
  sinks: Set<string>;
  sources: Map<string, SourceDef[]>;
  /** Stations that put something into each buffer: product, rejects or a side output. */
  feeders: Map<string, StationDef[]>;
  takers: Map<string, StationDef[]>;
}

const indexes = new WeakMap<PlantDefinition, Index>();
const NONE: readonly never[] = [];

function indexOf(def: PlantDefinition): Index {
  const known = indexes.get(def);
  if (known) return known;
  const index: Index = {
    stations: new Map(def.stations.map(station => [station.id, station])),
    buffers: new Map(def.buffers.map(buffer => [buffer.id, buffer])),
    sinks: new Set(def.sinks),
    sources: new Map(),
    feeders: new Map(),
    takers: new Map(),
  };
  const add = <T>(map: Map<string, T[]>, buffer: string, item: T): void => {
    const list = map.get(buffer) ?? [];
    if (!list.includes(item)) list.push(item);
    map.set(buffer, list);
  };
  for (const source of def.sources) add(index.sources, source.into, source);
  for (const station of def.stations) {
    add(index.feeders, station.output.buffer, station);
    if (station.reject) add(index.feeders, station.reject, station);
    for (const side of station.also ?? []) add(index.feeders, side.buffer, station);
    for (const input of station.inputs) add(index.takers, input.buffer, station);
  }
  indexes.set(def, index);
  return index;
}

export const stationDef = (sim: Simulation, id: string): StationDef => {
  const found = indexOf(sim.def).stations.get(id);
  if (!found) throw new Error(`No station ${id}`);
  return found;
};

export const equipmentDef = (sim: Simulation, station: string, id: string): EquipmentDef => {
  const found = stationDef(sim, station).equipment.find(equipment => equipment.id === id);
  if (!found) throw new Error(`No equipment ${id} in ${station}`);
  return found;
};

/** A failure mode by its id. A planned task is read the same way, as work with a name and a repair, so a work order
 * for either is handled by one loop. */
export const modeDef = (sim: Simulation, station: string, equipment: string, id: string): FailureModeDef => {
  const item = equipmentDef(sim, station, equipment);
  const found = item.failureModes.find(mode => mode.id === id);
  if (found) return found;
  const task = taskDef(item, id);
  if (!task) throw new Error(`No failure mode ${id} on ${station}/${equipment}`);
  return {
    id: task.id, name: task.name, cause: 'wear', effect: 'stop', priority: 'low',
    repair: { minutes: task.minutes, by: 'maintenance', steps: task.steps, lockout: task.lockout, part: task.part, resets: task.resets },
    basis: task.basis,
  };
};

const capacity = (sim: Simulation, buffer: string): number => indexOf(sim.def).buffers.get(buffer)!.capacity;
const measureOf = (sim: Simulation, buffer: string): Measure => indexOf(sim.def).buffers.get(buffer)!.measure;
const isSink = (sim: Simulation, buffer: string): boolean => indexOf(sim.def).sinks.has(buffer);

/** A quantity of what a buffer holds, in the unit that buffer is measured in. */
export const amountIn = (sim: Simulation, buffer: string, quantity: number): string =>
  `${quantity.toLocaleString('en-US')} ${measureUnits[measureOf(sim, buffer)]}`.trim();

/** How much a buffer holds. A counted unit is always one, so a conveyor of thousands of bottles is read by its length. */
export const level = (sim: Simulation, buffer: string): number =>
  measureOf(sim, buffer) === 'count' ? sim.buffers[buffer].units.length : sim.buffers[buffer].units.reduce((sum, unit) => sum + unit.quantity, 0);

/** How much of the plant's balanced material a unit is or carries, given the measure of where it sits. */
export const materialIn = (sim: Simulation, unit: Unit, measure: Measure): number =>
  measure === sim.def.balance ? unit.quantity : measure === 'count' ? unit.content ?? 0 : 0;

function nextId(sim: Simulation, counter: string): number {
  sim.counters[counter] = (sim.counters[counter] ?? 0) + 1;
  return sim.counters[counter];
}

const serial = (n: number): string => String(n).padStart(4, '0');

/** A name as it reads inside a sentence: its first letter lowered and the rest left as written, so a tag or an
 * abbreviation keeps its capitals ("the P-361 filler feed pump", "UV lamp", "pH electrode ageing"). */
export const inSentence = (name: string): string => {
  const first = name.split(/\s/, 1)[0];
  return /\d/.test(first) || /[A-Z].*[A-Z]/.test(first) || /^[a-z]/.test(first) ? name : name[0].toLowerCase() + name.slice(1);
};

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
  sim.supplied[buffer] = (sim.supplied[buffer] ?? 0) + quantity;
  if (measureOf(sim, buffer) === 'count') {
    for (let i = 0; i < quantity; i += 1) run.units.push(newUnit(sim, name, 1));
  } else if (quantity > 0) {
    run.units.push(newUnit(sim, name, quantity));
  }
}

function topUpSources(sim: Simulation, buffer: string): void {
  for (const source of indexOf(sim.def).sources.get(buffer) ?? NONE) {
    while (level(sim, buffer) + source.quantity <= capacity(sim, buffer)) fill(sim, buffer, source.quantity, source.unitName);
  }
}

function emptyTime(): Record<StationStatus, Seconds> {
  return {
    'in-repair': 0, 'locked-out': 0, 'safety-stop': 0, faulted: 0, tripped: 0, 'awaiting-restart': 0, held: 0, routine: 0,
    'planned-stop': 0, paused: 0, working: 0, blocked: 0, starved: 0,
  };
}

function newStationRun(sim: Simulation, station: StationDef): StationRun {
  const run: StationRun = {
    id: station.id, current: null, cycleEndsAt: null, frozenLeft: null, cycleToken: 0, step: null, waitingSince: null,
    batch: null, material: 0, taken: {}, out: [], held: false, fault: null,
    guardOpen: false, safetyLatched: false, estop: null, bypass: null, needsRestart: false, tripped: null, tripApproved: false, locks: [], repair: null, awaitingApproval: false,
    paused: false, planned: false, routine: null, cycles: 0, runningSeconds: 0, workingSince: null, nextFailure: {},
    signals: {}, warned: [], alarmed: [], renewed: [], readAt: 0, tasksDone: {}, cause: null, causeSince: 0, causeTime: {},
    sinceRoutine: {}, status: 'starved', since: 0, statuses: [{ status: 'starved', at: 0 }], gapSince: null, time: emptyTime(), made: 0, madeBad: 0,
    rejected: 0, reworked: 0,
  };
  startTasks(run, station);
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
    log: [], trends: {}, finished: [], batches: [], supplied: {}, shipped: 0, counters: {}, numbering: numberingOf(def),
    simulated: new Set(options.simulated ?? ROLES),
    crewTimes: { ...DEFAULT_CREW, ...def.crew }, planned: new Set(), lineDown: { seconds: 0, since: null },
    stock: Object.fromEntries((def.spares ?? []).map(spare => [spare.id, spare.stock])), onOrder: [],
    flood: { since: null, recent: [], floods: 0, heldBack: 0 },
    quality: { batches: {}, chart: [], chartOffset: 0, chartStartedAt: 0, samples: 0, codes: {} },
    safety: { ppe: {}, permits: [], upsets: {}, readings: {}, spills: [], pressed: {}, trips: 0 },
    areaDown: Object.fromEntries(def.areas.map(area => [area.id, { seconds: 0, since: null }])),
  };
  for (const buffer of def.buffers) sim.buffers[buffer.id] = { id: buffer.id, units: [] };
  for (const buffer of def.buffers) if (buffer.initial) fill(sim, buffer.id, buffer.initial, unitNameFor(def, buffer.id));
  for (const source of def.sources) topUpSources(sim, source.into);
  for (const station of def.stations) sim.stations[station.id] = newStationRun(sim, station);
  for (const fault of def.scenario ?? []) {
    schedule(sim, { at: fault.at, kind: 'scenario', station: fault.station, equipment: fault.equipment, mode: fault.mode });
  }
  scheduleDisturbances(sim);
  scheduleChart(sim);
  scheduleReadings(sim);
  for (const station of def.stations) tryStart(sim, station.id);
  refreshAll(sim);
  return sim;
}

/** Stopped for a reason of its own, so its cycle is frozen and nothing leaves it. */
export const halted = (run: StationRun): boolean =>
  (run.guardOpen && !run.bypass) || run.safetyLatched || run.needsRestart || run.fault !== null || run.locks.length > 0 || run.repair !== null
  || run.awaitingApproval || run.paused;

const canStart = (run: StationRun): boolean =>
  !halted(run) && !run.routine && !run.planned && !run.held && run.out.length === 0 && run.current === null;

export function statusOf(run: StationRun): StationStatus {
  if (run.repair) return 'in-repair';
  if (run.locks.length) return 'locked-out';
  if ((run.guardOpen && !run.bypass) || run.safetyLatched) return 'safety-stop';
  if (run.tripped) return 'tripped';
  if (run.needsRestart) return 'safety-stop';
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
  const stopped = new Set<string>();
  for (const run of Object.values(sim.stations)) {
    // A station whose material is there, held back only by a full output, is blocked though nothing waits to leave it.
    const waiting = statusOf(run);
    const status = waiting === 'starved' && run.step === null && awaitsRoom(sim, run.id) ? 'blocked' : waiting;
    if (DOWN.has(status)) stopped.add(stationDef(sim, run.id).area);
    noteCause(sim, run, status);
    if (status === run.status) continue;
    run.time[run.status] += sim.now - run.since;
    if (DOWN.has(status) !== DOWN.has(run.status)) {
      log(sim, { kind: 'status', station: run.id, text: `${stationDef(sim, run.id).name}: ${statusNames[status]}.` });
    }
    const waits = status === 'starved' || status === 'blocked';
    run.gapSince = !waits ? null : run.status === 'working' ? sim.now : run.gapSince;
    run.status = status;
    run.since = sim.now;
    run.statuses.push({ status, at: sim.now });
  }
  // The line is down while some station is stopped and no station at the end of the line is working; a plant that
  // counts pieces is read at the station that makes them, since its last station only works once a pallet. Which stop holds
  // the end up is not traced, so a stop the buffers ride through still counts whenever the end of the line waits, even
  // for its usual gap between units. The end of the line waiting with nothing stopped is lost speed instead.
  const notWorking = (runs: StationRun[]): boolean => runs.every(run => run.status !== 'working');
  const pace = sim.def.product.piece ? [sim.stations[sim.def.product.piece.station]] : endStations(sim).map(station => sim.stations[station.id]);
  tally(stopped.size > 0 && notWorking(pace), sim.lineDown, sim.now);
  // A shop is down by the same rule, on its own stations and the ones its work leaves it from. A shop that waits on
  // another shop's stop is starved or blocked, not down, so the stop counts against the shop it is in.
  for (const area of sim.def.areas) {
    tally(stopped.has(area.id) && notWorking(exitsOf(sim, area.id).map(station => sim.stations[station.id])), sim.areaDown[area.id], sim.now);
  }
}

export const statusNames: Readonly<Record<StationStatus, string>> = {
  'in-repair': 'in repair',
  'locked-out': 'locked out',
  'safety-stop': 'in a safety stop',
  faulted: 'stopped by a fault',
  tripped: 'tripped, waiting for a restart',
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

/** Takes material out of a buffer for something other than a station's cycle, such as a correction added to a batch. */
export function takeFromBuffer(sim: Simulation, buffer: string, quantity: number): Unit[] {
  const taken = takeFrom(sim, buffer, quantity);
  afterTakes(sim, [{ buffer, take: quantity }]);
  return taken;
}

/** Stations that feed, reject or send a side output into a buffer, which may move once it has room. */
const feeders = (sim: Simulation, buffer: string): readonly StationDef[] => indexOf(sim.def).feeders.get(buffer) ?? NONE;
const takers = (sim: Simulation, buffer: string): readonly StationDef[] => indexOf(sim.def).takers.get(buffer) ?? NONE;

/** One step of a station's phases: a phase is one step, or as many equal ones as it says. */
export interface Step {
  phase: PhaseDef;
  /** Which of the phase's steps this is, from one. */
  part: number;
  of: number;
  seconds: Seconds;
  takes: StationInput[];
}

const plans = new WeakMap<StationDef, Step[]>();

export function planOf(def: StationDef): Step[] | null {
  if (!def.phases) return null;
  let plan = plans.get(def);
  if (!plan) {
    plan = def.phases.flatMap(phase => {
      const of = phase.steps ?? 1;
      const takes = (phase.takes ?? []).map(take => ({ buffer: take.buffer, take: take.take / of }));
      return Array.from({ length: of }, (_, index) => ({ phase, part: index + 1, of, seconds: phase.seconds / of, takes }));
    });
    plans.set(def, plan);
  }
  return plan;
}

/** Whether a buffer holds less than a take of it. */
export const short = (sim: Simulation, input: StationInput): boolean => level(sim, input.buffer) + 1e-9 < input.take;

const lacks = (sim: Simulation, takes: readonly StationInput[]): boolean => takes.some(input => short(sim, input));

/** Takes what a cycle or a step needs into the station, and keeps the station's ledgers of it. */
function takeInputs(sim: Simulation, run: StationRun, takes: readonly StationInput[]): void {
  run.current ??= [];
  for (const input of takes) {
    const units = takeFrom(sim, input.buffer, input.take);
    const measure = measureOf(sim, input.buffer);
    for (const unit of units) {
      run.taken[input.buffer] = (run.taken[input.buffer] ?? 0) + unit.quantity;
      // A batch remembers each delivery and each earlier batch it was made from, by name, so a trace can follow them back.
      // Heat and cooling are energy, not material: a batch is not made of them, so they leave no lot on it.
      if (run.batch && measure !== 'count' && measure !== 'kilowatt-hour') {
        const record = sim.batches.find(candidate => candidate.id === run.batch)!;
        record.lots[unit.name] = (record.lots[unit.name] ?? 0) + unit.quantity;
      }
      if (sim.def.balance) run.material += materialIn(sim, unit, measure);
    }
    run.current.push(...units);
  }
}

/** A take leaves room behind it: sources top the buffer up, and whatever was waiting to go into it may move. */
function afterTakes(sim: Simulation, takes: readonly StationInput[]): void {
  for (const input of takes) {
    topUpSources(sim, input.buffer);
    for (const feeder of feeders(sim, input.buffer)) unload(sim, feeder.id);
  }
}

/** Whether a station that starts only into an empty output, or one with room for all it makes, has to wait for that. */
const noRoom = (sim: Simulation, def: StationDef): boolean =>
  (def.emptyFirst === true && level(sim, def.output.buffer) > 1e-9)
  || (def.roomFirst === true && level(sim, def.output.buffer) + def.output.make > capacity(sim, def.output.buffer) + 1e-9);

function awaitsRoom(sim: Simulation, id: string): boolean {
  const def = stationDef(sim, id);
  return noRoom(sim, def) && !lacks(sim, planOf(def)?.[0].takes ?? def.inputs);
}

export function tryStart(sim: Simulation, id: string): void {
  const run = sim.stations[id];
  const def = stationDef(sim, id);
  const plan = planOf(def);
  if (plan && run.step !== null) {
    if (run.waitingSince !== null) startStep(sim, def, run, plan);
    return;
  }
  if (!canStart(run)) return;
  if (noRoom(sim, def)) return;
  if (plan) {
    // A batch starts once its first charge is there; later phases wait with the batch in the vessel.
    if (lacks(sim, plan[0].takes)) return;
    const number = nextId(sim, `batch:${id}`);
    run.batch = `${id}-${serial(number)}`;
    sim.batches.push({
      id: run.batch, station: id, number, startedAt: sim.now, endedAt: null, made: null, lots: {},
      phases: def.phases!.map(phase => ({ id: phase.id, name: phase.name, startedAt: null, endedAt: null, waited: 0, took: {} })),
    });
    run.current = [];
    run.step = 0;
    startStep(sim, def, run, plan);
    return;
  }
  if (lacks(sim, def.inputs)) return;
  takeInputs(sim, run, def.inputs);
  begin(sim, run, def.cycleSeconds);
  afterTakes(sim, def.inputs);
}

const phaseRecord = (sim: Simulation, run: StationRun, phase: PhaseDef): BatchPhase =>
  sim.batches.find(batch => batch.id === run.batch)!.phases.find(candidate => candidate.id === phase.id)!;

/** Starts the step a station's phases have reached, or leaves it waiting when a buffer it takes from is short. */
function startStep(sim: Simulation, def: StationDef, run: StationRun, plan: Step[]): void {
  if (halted(run)) return;
  const step = plan[run.step!];
  const record = phaseRecord(sim, run, step.phase);
  if (lacks(sim, step.takes)) {
    run.waitingSince ??= sim.now;
    return;
  }
  if (run.waitingSince !== null) record.waited += sim.now - run.waitingSince;
  run.waitingSince = null;
  record.startedAt ??= sim.now;
  takeInputs(sim, run, step.takes);
  for (const take of step.takes) record.took[take.buffer] = (record.took[take.buffer] ?? 0) + take.take;
  begin(sim, run, step.seconds);
  afterTakes(sim, step.takes);
}

/** A step of a station's phases is over. Says whether the cycle goes on to another step; after the last it is the
 * cycle that ends. */
function stepEnd(sim: Simulation, id: string): boolean {
  const def = stationDef(sim, id);
  const run = sim.stations[id];
  const plan = planOf(def);
  if (!plan || run.step === null) return false;
  const step = plan[run.step];
  if (step.part === step.of) phaseRecord(sim, run, step.phase).endedAt = sim.now;
  if (run.step === plan.length - 1) {
    run.step = null;
    return false;
  }
  stopClock(sim, run);
  run.cycleEndsAt = null;
  // A long batch is read at each step, so its readings trend and warn inside the batch; it fails only at a cycle's end.
  readSignals(sim, def, run, false);
  checkTasks(sim, def);
  run.step += 1;
  startStep(sim, def, run, plan);
  return true;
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
  if (halted(run)) return;
  const returns = stationDef(sim, id).quality?.rework === true;
  // Product leaves in the order it was made, so the first unit without room keeps the rest behind it, and a quality
  // hold keeps all of it. What the cycle sent down a route of its own, such as the sample a release waits on, goes
  // whenever its own buffer has room. Starting a taker can come back here, so the list is read afresh every time.
  let productWaits = run.held;
  let index = 0;
  while (index < run.out.length) {
    const { unit, to, side } = run.out[index];
    if (productWaits && !side) {
      index += 1;
      continue;
    }
    if (isSink(sim, to)) {
      run.out.splice(index, 1);
      finish(sim, unit, to);
      continue;
    }
    // A reworked unit goes back to the check that sent it away, where it held a place before. Holding it back while
    // that queue is full would leave the check waiting on rework and rework on the check, and the line stopped for good.
    if (!returns && level(sim, to) + unit.quantity > capacity(sim, to) + 1e-9) {
      if (!side) productWaits = true;
      index += 1;
      continue;
    }
    run.out.splice(index, 1);
    sim.buffers[to].units.push(unit);
    for (const taker of takers(sim, to)) tryStart(sim, taker.id);
  }
  tryStart(sim, id);
}

function finish(sim: Simulation, unit: Unit, sink: string): void {
  const good = unit.defects.length === 0;
  sim.finished.push({ at: sim.now, unit, good });
  if (sim.def.balance) sim.shipped += materialIn(sim, unit, measureOf(sim, sink));
  log(sim, { kind: good ? 'finished' : 'escaped', text: good ? `${unit.name} finished.` : `${unit.name} left the plant with ${unit.defects.map(defect => defect.name).join(', ')}.` });
}

/** Whether a reading has reached a level, in the direction its signal moves toward trouble. */
export const past = (signal: SignalDef, value: number, level: number): boolean => (signal.falls ? value <= level : value >= level);

/** The least simulated time between two points of a trend, so a machine that makes two units a second keeps a
 * trend a person can read and not one point a unit. */
const TREND_SECONDS = 30;
/** The least running time between two readings of the signals that rise by the hour. */
const READ_SECONDS = 60;

/** Reads every signal of a station: each rises by its share for the cycle that ended and for the hours run since the
 * last reading. Raises the warning and the alarm of each signal that crossed its level. */
function readSignals(sim: Simulation, def: StationDef, run: StationRun, cycle: boolean): void {
  const ran = run.runningSeconds - run.readAt;
  const hourly = ran >= READ_SECONDS;
  if (hourly) run.readAt = run.runningSeconds;
  for (const equipment of def.equipment) {
    for (const signal of equipment.signals ?? []) {
      const signalKey = key(equipment.id, signal.id);
      const rates = signal.renewed && run.renewed.includes(signalKey) ? { ...signal, ...signal.renewed } : signal;
      const rise = (cycle ? rates.risePerCycle : 0) + (hourly && rates.risePerHour ? rates.risePerHour * ran / 3600 : 0);
      // A signal that rises by the cycle alone is read at every cycle's end, as its trend expects; one that rises by
      // the hour only when there is an hour's share to add.
      if (rise === 0 && (!cycle || signal.risePerHour !== undefined)) continue;
      const spread = signal.noise ? signal.noise * (2 * sim.random.next() - 1) : 0;
      const moved = rise * (1 + spread);
      const value = signal.falls ? Math.max(signal.limit, run.signals[signalKey] - moved) : Math.min(signal.limit, run.signals[signalKey] + moved);
      run.signals[signalKey] = value;
      const trend = (sim.trends[key(def.id, signalKey)] ??= []);
      if (!trend.length || sim.now - trend[trend.length - 1][0] >= TREND_SECONDS) trend.push([sim.now, value]);
      if (past(signal, value, signal.warn) && !run.warned.includes(signalKey)) warn(sim, def, equipment, signal);
      if (signal.alarm !== undefined && past(signal, value, signal.alarm) && !run.alarmed.includes(signalKey)) alarmLevel(sim, def, equipment, signal);
    }
  }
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
      if (value === signal.warn || !past(signal, value, signal.warn)) continue;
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

  readSignals(sim, def, run, true);
  checkTasks(sim, def);

  const material = run.material;
  run.material = 0;
  let aside = 0;
  for (const side of def.also ?? []) {
    const counted = measureOf(sim, side.buffer) === 'count';
    const units = counted ? Array.from({ length: side.quantity }, () => newUnit(sim, side.unitName, 1, inputs)) : [newUnit(sim, side.unitName, side.quantity, inputs)];
    for (const unit of units) {
      // A sample or a purge is not judged as product is: it carries no defect to the tank or the bench it goes to.
      unit.defects = [];
      run.out.push({ unit, to: side.buffer, side: true });
    }
    if (measureOf(sim, side.buffer) === sim.def.balance) aside += side.quantity;
  }
  const made = makeUnits(sim, def, inputs, material - aside);
  if (run.batch) {
    const batch = sim.batches.find(candidate => candidate.id === run.batch)!;
    batch.endedAt = sim.now;
    batch.made = made[0]?.name ?? null;
    run.batch = null;
  }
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
    if (def.codes) unit.code = codeFor(sim, def.codes, unit.lot);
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
    openBatchQc(sim, id, made[0]);
  }

  startRoutines(sim, def, run);
  for (const equipment of def.equipment) {
    for (const mode of equipment.failureModes) {
      if (mode.cause !== 'wear' || mode.effect !== 'stop') continue;
      const signal = equipment.signals!.find(candidate => candidate.id === mode.signal)!;
      if (past(signal, run.signals[key(equipment.id, signal.id)], signal.limit) && !run.fault) fail(sim, id, equipment.id, mode.id);
    }
  }
  unload(sim, id);
}

/** How many of a unit's sold pieces are not right first time: a piece with a defect or a rework, or the count a pack
 * carries from the pieces packed into it. A piece is judged by its own defects whenever it is read, since stations
 * after the one that made it, such as a coder, can still mark it. */
export const badPieces = (unit: Unit): number =>
  unit.badPieces ?? (unit.pieces === 1 && (unit.defects.length > 0 || unit.reworked > 0) ? 1 : 0);

/** What a cycle makes of its inputs. `material` is the balanced material the cycle has left for its product. */
function makeUnits(sim: Simulation, def: StationDef, inputs: Unit[], material: number): Unit[] {
  const made = shapeUnits(sim, def, inputs, material);
  if (measureOf(sim, def.output.buffer) !== 'count') return made;
  // A counted unit carries the material it was made from, and how many sold pieces it is or holds.
  const piece = sim.def.product.piece;
  const pieces = inputs.reduce((sum, unit) => sum + (unit.pieces ?? 0), 0);
  for (const unit of made) {
    if (sim.def.balance) unit.content = material / made.length;
    if (piece?.station === def.id) {
      unit.pieces = 1;
      if (unit.lot) unit.lots = { [unit.lot]: 1 };
    } else if (pieces > 0) {
      unit.pieces = pieces / made.length;
      if (unit.pieces > 1) unit.badPieces = inputs.reduce((sum, input) => sum + badPieces(input), 0) / made.length;
      const lots: Record<string, number> = {};
      for (const input of inputs) for (const [lot, count] of Object.entries(input.lots ?? {})) lots[lot] = (lots[lot] ?? 0) + count / made.length;
      if (Object.keys(lots).length) unit.lots = lots;
    }
  }
  return made;
}

/** The text printed on a unit: its lot, the day it was made and the day it is best before. */
function codeFor(sim: Simulation, codes: CodingDef, lot: string | undefined): string {
  const start = new Date(`${sim.def.assurance!.startDate}T00:00:00Z`);
  // What the shift started with was made before it: it takes lot 0000 and the day before, and a trace stops there.
  const madeHere = sim.batches.some(candidate => candidate.made === lot);
  const made = new Date(start.getTime() + (madeHere ? Math.floor(sim.now / 86400) : -1) * 86400_000);
  const before = new Date(made);
  before.setUTCMonth(before.getUTCMonth() + codes.shelfLifeMonths);
  const day = (date: Date): string => date.toISOString().slice(0, 10);
  const number = madeHere ? lot?.match(/(\d+)$/)?.[1] ?? '0000' : '0000';
  const text = `${codes.prefix}${number} ${day(made)} BB ${day(before)}`;
  const known = (sim.quality.codes[text] ??= { lot: lot ?? '', first: sim.now, count: 0 });
  known.count += 1;
  return text;
}

function shapeUnits(sim: Simulation, def: StationDef, inputs: Unit[], material: number): Unit[] {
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
  const unit = newUnit(sim, unitName, def.output.contents ? material : make, inputs);
  return [def.output.moves && first ? { ...unit, name: first.name, lot: first.lot } : unit];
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
  run.signals[signalKey] = signal.falls ? Math.min(signal.start, run.signals[signalKey] + routine.lowers.by) : Math.max(signal.start, run.signals[signalKey] - routine.lowers.by);
  run.routine = null;
  resume(sim, event.station!);
}

export function raiseAlarm(sim: Simulation, alarm: Omit<Alarm, 'id' | 'at' | 'active' | 'acknowledged' | 'clearedAt' | 'shelved' | 'heldBack'>): Alarm {
  const raised: Alarm = { ...alarm, id: `A-${serial(nextId(sim, 'alarm'))}`, at: sim.now, active: true, acknowledged: null, clearedAt: null, shelved: null, heldBack: false };
  sim.alarms.push(raised);
  log(sim, { kind: 'alarm', station: alarm.station, text: `${alarm.priority} alarm: ${alarm.text}` });
  annunciate(sim, raised);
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
      text: `Asked for by its ${inSentence(signal.name)} at ${round(value)} ${signal.unit}: plan "${mode.name}" before it reaches ${signal.limit} ${signal.unit}.`,
    });
    raiseAlarm(sim, {
      station: def.id, equipment: equipment.id, priority: 'low', kind: 'warning', workOrder: order.id,
      text: `Maintenance due soon: ${equipment.name}, ${inSentence(signal.name)} ${round(value)} ${signal.unit} (warning at ${signal.warn}, limit ${signal.limit}).`,
      next: mode.effect === 'defects'
        ? `Plan "${mode.repair.steps[0] ?? mode.name}" soon: ${inSentence(mode.defect ?? mode.name)} defects start past its warning level and grow as it nears its limit of ${signal.limit} ${signal.unit}.`
        : `Send a technician while it still runs: it stops at ${signal.limit} ${signal.unit}.`,
    });
  }
}

/** Takes back the crew's plan to send a technician to a work order, when the order no longer waits as it did. */
function dropDispatch(sim: Simulation, order: WorkOrder): void {
  const planned = `dispatch:${order.id}`;
  if (sim.planned.delete(planned)) sim.queue = sim.queue.filter(event => event.crew?.key !== planned);
}

/** A signal has passed its alarm level: the work its warning asked for is due now, and says so at a higher priority. */
function alarmLevel(sim: Simulation, def: StationDef, equipment: EquipmentDef, signal: SignalDef): void {
  const run = sim.stations[def.id];
  run.alarmed.push(key(equipment.id, signal.id));
  const value = run.signals[key(equipment.id, signal.id)];
  log(sim, { kind: 'warning', station: def.id, text: `${def.name}, ${equipment.name}: ${signal.name} reached ${round(value)} ${signal.unit}, past its alarm level of ${signal.alarm}.` });
  for (const mode of equipment.failureModes.filter(candidate => candidate.signal === signal.id)) {
    const order = openOrderFor(sim, def.id, equipment.id, mode.id);
    if (order && !order.urgent) {
      order.urgent = true;
      order.history.push({ at: sim.now, text: `${signal.name} passed its alarm level of ${signal.alarm} ${signal.unit}: do it now.` });
      // The crew had planned to send someone later; that plan is dropped so the next one sends them now.
      dropDispatch(sim, order);
    }
    raiseAlarm(sim, {
      station: def.id, equipment: equipment.id, priority: 'medium', kind: 'warning', workOrder: order?.id,
      text: `${equipment.name}: ${inSentence(signal.name)} ${round(value)} ${signal.unit}, past its alarm level of ${signal.alarm} (limit ${signal.limit}).`,
      next: mode.effect === 'defects'
        ? `Stop for "${mode.repair.steps[0] ?? mode.name}" at the next gap: ${inSentence(mode.defect ?? mode.name)} defects are growing.`
        : `Send a technician now: it stops at ${signal.limit} ${signal.unit}.`,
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
    text: `${def.name} stopped: ${equipmentInfo.name}, ${inSentence(modeInfo.name)}.`,
    next: jam ? 'An operator opens the guard, clears it, closes the guard, resets and restarts.' : 'Send a maintenance technician to repair it.',
  });
  run.fault = { equipment, mode, at: sim.now, alarm: alarm.id, workOrder: order.id };
  if (modeInfo.cause !== 'wear') run.nextFailure[key(equipment, mode)] = run.runningSeconds + drawFailure(sim, equipmentInfo, modeInfo);
  log(sim, { kind: drill ? 'drill' : 'fault', station, text: `${drill ? 'Drill: ' : ''}${def.name} stopped: ${equipmentInfo.name}, ${inSentence(modeInfo.name)}.` });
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
  for (const signalId of workOf(sim, order).resets ?? []) {
    const signal = equipmentDef(sim, order.station, order.equipment).signals!.find(candidate => candidate.id === signalId)!;
    run.signals[key(order.equipment, signalId)] = signal.start;
    run.warned = run.warned.filter(warned => warned !== key(order.equipment, signalId));
    run.alarmed = run.alarmed.filter(alarmed => alarmed !== key(order.equipment, signalId));
    if (!run.renewed.includes(key(order.equipment, signalId))) run.renewed.push(key(order.equipment, signalId));
  }
  // Work a reading had asked for and nobody has started is done by this repair when it renewed that reading's part.
  const resets = workOf(sim, order).resets ?? [];
  for (const other of sim.workOrders) {
    if (other === order || other.state !== 'requested' || other.station !== order.station || other.equipment !== order.equipment) continue;
    const signal = equipmentDef(sim, other.station, other.equipment).failureModes.find(mode => mode.id === other.mode)?.signal;
    if (!signal || !resets.includes(signal)) continue;
    other.state = 'closed';
    other.closedAt = sim.now;
    other.history.push({ at: sim.now, text: `Done with ${order.id}, which renewed the part.` });
    dropDispatch(sim, other);
    for (const alarm of sim.alarms.filter(candidate => candidate.workOrder === other.id)) clearAlarm(sim, alarm);
  }
  if (order.kind === 'planned') taskDone(sim, order);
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
  if (order.kind === 'predictive' || order.kind === 'planned') {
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
      if (event.token === run.cycleToken && run.cycleEndsAt !== null && !stepEnd(sim, event.station!)) cycleEnd(sim, event.station!);
      break;
    }
    case 'failure': failureEvent(sim, event); break;
    case 'routine-end': routineEnd(sim, event); break;
    case 'repair-end': repairEnd(sim, event); break;
    case 'arrive': arrive(sim, event); break;
    case 'scenario': fail(sim, event.station!, event.equipment!, event.mode!, true); break;
    case 'unshelve': unshelve(sim, event); break;
    case 'restock': restock(sim, event); break;
    case 'disturbance': disturbance(sim, event); break;
    case 'flood-check': floodCheck(sim); break;
    case 'chart': chartEvent(sim); break;
    case 'readings': readingsEvent(sim); break;
    case 'bypass-end': {
      // The event carries only the station: a bypass closed early and followed by another must not end at the first one's time.
      const bypass = sim.stations[event.station!].bypass;
      if (bypass && bypass.until <= sim.now) bypassEnd(sim, event.station!);
      break;
    }
    // The laboratory's results are ready: nothing changes but what a person may now do, which the crew plans from.
    case 'lab':
    case 'crew': break;
  }
}
