/* What keeps a plant's machines running besides repairs: planned tasks that fall due by running hours or cycles, the
 * spare parts a repair takes from the store, disturbances from outside that trip several stations at once, and the
 * reason each station is not working, which the downtime figures add up. */
import { equipmentDef, freeze, inSentence, log, openWorkOrder, planOf, raiseAlarm, schedule, short, stationDef } from './engine';
import type { EquipmentDef, PlannedTaskDef, Seconds, SpareDef, StationDef, TaskKind } from './model';
import type { SimEvent, Simulation, StationRun, StationStatus, WorkOrder } from './state';

/** Why a station is not making anything. A breakdown's time is split by what it waits for: a technician, a spare
 * part, or the repair and its checks. */
export type DowntimeCause =
  | 'breakdown'
  | 'waiting-technician'
  | 'waiting-part'
  | 'planned-maintenance'
  | 'calibration'
  | 'cleaning'
  | 'minor-stop'
  | 'waiting-operator'
  | 'quality-hold'
  | 'safety-stop'
  | 'process-trip'
  | 'operator-stop'
  | 'starved'
  | 'blocked';

export const causeNames: Readonly<Record<DowntimeCause, string>> = {
  breakdown: 'Breakdown: repair and checks',
  'waiting-technician': 'Waiting for a technician',
  'waiting-part': 'Waiting for a spare part',
  'planned-maintenance': 'Planned maintenance',
  calibration: 'Calibration',
  cleaning: 'Cleaning in place',
  'minor-stop': 'Minor stops',
  'waiting-operator': 'Waiting for an operator',
  'quality-hold': 'Quality hold',
  'safety-stop': 'Safety stop',
  'process-trip': 'Trip on a process limit',
  'operator-stop': 'Stopped by an operator',
  starved: 'Starved',
  blocked: 'Blocked',
};

const key = (...parts: string[]): string => parts.join('/');

export const taskDef = (equipment: EquipmentDef, id: string): PlannedTaskDef | undefined => equipment.tasks?.find(task => task.id === id);

export const spareDef = (sim: Simulation, id: string): SpareDef => {
  const found = sim.def.spares?.find(spare => spare.id === id);
  if (!found) throw new Error(`No spare part ${id}`);
  return found;
};

const TASK_CAUSE: Readonly<Record<TaskKind, DowntimeCause>> = { maintenance: 'planned-maintenance', calibration: 'calibration', cleaning: 'cleaning' };

/** The work order that keeps a station stopped: the one its fault or repair names, else one a technician has reached. */
function stoppingOrder(sim: Simulation, run: StationRun): WorkOrder | undefined {
  const id = run.repair?.workOrder ?? run.fault?.workOrder;
  if (id) return sim.workOrders.find(order => order.id === id);
  const open = sim.workOrders.filter(order => order.station === run.id && order.state !== 'closed');
  // An order still waiting for its technician stops nothing: a planned one stops its station once the technician is there.
  return open.find(order => order.state !== 'requested' && order.state !== 'assigned');
}

/** Whether a repair that needs a stocked part has none to take. */
export function partMissing(sim: Simulation, order: WorkOrder): boolean {
  if (order.partUsed) return false;
  const part = workOf(sim, order).part;
  return part !== undefined && (sim.stock[part] ?? 0) < 1;
}

const BEFORE_REPAIR: ReadonlySet<WorkOrder['state']> = new Set(['on-site', 'locked-out', 'zero-energy', 'diagnosed']);

/** Whether a starved station waits for nothing but a cleaning to hand its vessel back. */
function waitsForCleaning(sim: Simulation, def: StationDef, run: StationRun): boolean {
  if (!def.inputs.some(input => bufferOf(sim, input.buffer)?.waitIs === 'cleaning')) return false;
  const takes = planOf(def)?.[run.step ?? 0].takes ?? def.inputs;
  const lacking = takes.filter(take => short(sim, take));
  return lacking.length > 0 && lacking.every(take => bufferOf(sim, take.buffer)?.waitIs === 'cleaning');
}

const bufferOf = (sim: Simulation, id: string) => sim.def.buffers.find(buffer => buffer.id === id);

/** Why a station in this status is not working; null while it works. */
export function causeOf(sim: Simulation, run: StationRun, status: StationStatus): DowntimeCause | null {
  switch (status) {
    case 'working': case 'routine': return null;
    case 'blocked': return 'blocked';
    case 'starved': return waitsForCleaning(sim, stationDef(sim, run.id), run) ? 'cleaning' : 'starved';
    case 'held': return 'quality-hold';
    case 'paused': return 'operator-stop';
    // A station trips on a disturbance from outside, which an operator clears, or on one of its own readings past its
    // high-high limit, which waits for the process to come back and for its approver.
    case 'tripped': return stationDef(sim, run.id).readings?.some(reading => reading.id === run.tripped) ? 'process-trip' : 'minor-stop';
    default: break;
  }
  const order = stoppingOrder(sim, run);
  if (!order) return status === 'safety-stop' ? 'safety-stop' : 'breakdown';
  if (order.kind === 'jam') return 'minor-stop';
  const kind = workOf(sim, order).kind ?? 'maintenance';
  const planned = order.kind === 'planned' || order.kind === 'predictive';
  if (!planned && (order.state === 'requested' || order.state === 'assigned')) return 'waiting-technician';
  // Asked before the kind of work: a planned stop that stands for want of its part is lost to the store, not to the plan.
  if (BEFORE_REPAIR.has(order.state) && partMissing(sim, order)) return 'waiting-part';
  return planned || kind !== 'maintenance' ? TASK_CAUSE[kind] : 'breakdown';
}

/** The longest a stop an operator clears counts as a minor stop. The six big losses put minor stops at a minute or
 * two and well under five minutes; a jam left longer is lost to the want of an operator, not to the machine. */
export const MINOR_STOP_SECONDS: Seconds = 300;

/** Adds one stretch of a cause to a ledger, splitting a minor stop that outlasts its limit. */
export function bookCause(time: Partial<Record<DowntimeCause, Seconds>>, cause: DowntimeCause, seconds: Seconds): void {
  const add = (to: DowntimeCause, more: Seconds) => { if (more > 0) time[to] = (time[to] ?? 0) + more; };
  if (cause !== 'minor-stop') { add(cause, seconds); return; }
  add('minor-stop', Math.min(seconds, MINOR_STOP_SECONDS));
  add('waiting-operator', seconds - MINOR_STOP_SECONDS);
}

/** Keeps the ledger of why a station is not working, as its status and its work order move on. */
export function noteCause(sim: Simulation, run: StationRun, status: StationStatus): void {
  const cause = causeOf(sim, run, status);
  if (cause === run.cause) return;
  if (run.cause) bookCause(run.causeTime, run.cause, sim.now - run.causeSince);
  run.cause = cause;
  run.causeSince = sim.now;
}

/** What a work order does and takes: its failure mode's repair, or its planned task. */
export function workOf(sim: Simulation, order: Pick<WorkOrder, 'station' | 'equipment' | 'mode'>): { name: string; minutes: number; steps: string[]; lockout: boolean; part?: string; resets?: string[]; finding?: string; kind?: TaskKind } {
  const equipment = equipmentDef(sim, order.station, order.equipment);
  const task = taskDef(equipment, order.mode);
  if (task) return task;
  const mode = equipment.failureModes.find(candidate => candidate.id === order.mode);
  if (!mode) throw new Error(`No failure mode or task ${order.mode} on ${order.station}/${order.equipment}`);
  return { name: mode.name, ...mode.repair, finding: mode.finding };
}

export interface TaskCounter {
  station: StationDef;
  equipment: EquipmentDef;
  task: PlannedTaskDef;
  /** Running hours and cycles since it was last done. */
  hours: number;
  cycles: number;
  /** The share of its interval used, by whichever counter is furthest along; one or more means due. */
  used: number;
  /** The open work order it has raised, if any. */
  order: WorkOrder | undefined;
}

function counterOf(sim: Simulation, station: StationDef, equipment: EquipmentDef, task: PlannedTaskDef): TaskCounter {
  const run = sim.stations[station.id];
  const since = run.tasksDone[key(equipment.id, task.id)];
  const running = run.runningSeconds + (run.workingSince === null ? 0 : sim.now - run.workingSince);
  const hours = (running - since.seconds) / 3600;
  const cycles = run.cycles - since.cycles;
  const used = Math.max(task.every.hours ? hours / task.every.hours : 0, task.every.cycles ? cycles / task.every.cycles : 0);
  const order = sim.workOrders.find(candidate => candidate.station === station.id && candidate.equipment === equipment.id && candidate.mode === task.id && candidate.state !== 'closed');
  return { station, equipment, task, hours, cycles, used, order };
}

/** Every planned task of the plant with its counters, the nearest to due first. */
export function taskCounters(sim: Simulation): TaskCounter[] {
  return sim.def.stations
    .flatMap(station => station.equipment.flatMap(equipment => (equipment.tasks ?? []).map(task => counterOf(sim, station, equipment, task))))
    .sort((a, b) => b.used - a.used);
}

/** Where each planned task's counters start: at zero, or at what the machine has run since the task was last done. */
export function startTasks(run: StationRun, station: StationDef): void {
  for (const equipment of station.equipment) {
    for (const task of equipment.tasks ?? []) {
      run.tasksDone[key(equipment.id, task.id)] = { seconds: -(task.done?.hours ?? 0) * 3600, cycles: -(task.done?.cycles ?? 0) };
    }
  }
}

const hasTasks = new WeakMap<StationDef, boolean>();

/** Raises a planned work order for each task whose counter has reached its interval. */
export function checkTasks(sim: Simulation, station: StationDef): void {
  let any = hasTasks.get(station);
  if (any === undefined) {
    any = station.equipment.some(equipment => equipment.tasks?.length);
    hasTasks.set(station, any);
  }
  if (!any) return;
  for (const equipment of station.equipment) {
    for (const task of equipment.tasks ?? []) {
      const counter = counterOf(sim, station, equipment, task);
      if (counter.used < 1 || counter.order) continue;
      const reached = task.every.hours && counter.hours >= task.every.hours
        ? `${Math.round(counter.hours).toLocaleString('en')} running hours of ${task.every.hours.toLocaleString('en')}`
        : `${counter.cycles.toLocaleString('en')} cycles of ${task.every.cycles!.toLocaleString('en')}`;
      const order = openWorkOrder(sim, { kind: 'planned', station: station.id, equipment: equipment.id, mode: task.id, text: `Due by its counter: ${reached}.` });
      log(sim, { kind: 'warning', station: station.id, text: `${station.name}, ${equipment.name}: "${task.name}" is due (${reached}); ${order.id} raised.` });
    }
  }
}

/** A planned task is done: its counters start again from now. */
export function taskDone(sim: Simulation, order: WorkOrder): void {
  const run = sim.stations[order.station];
  run.tasksDone[key(order.equipment, order.mode)] = { seconds: run.runningSeconds, cycles: run.cycles };
}

/** Takes the part a work order needs from the store, and orders more when the shelf is at its reorder level. Says
 * false, taking nothing, when the shelf is empty. */
export function takePart(sim: Simulation, order: WorkOrder, person: string): boolean {
  const part = workOf(sim, order).part;
  if (!part || order.partUsed) return true;
  const spare = spareDef(sim, part);
  if ((sim.stock[part] ?? 0) < 1) {
    reorder(sim, spare);
    return false;
  }
  sim.stock[part] -= 1;
  order.partUsed = part;
  order.history.push({ at: sim.now, text: `Took ${partCount(1, spare)} from the store; ${sim.stock[part]} left.`, person });
  log(sim, { kind: 'stock', station: order.station, person, text: `${partCount(1, spare)} taken from the store for ${order.id}; ${sim.stock[part]} left.` });
  reorder(sim, spare);
  return true;
}

/** Orders the part a work order needs when the shelf has none, so the wait for it starts as soon as the need is known. */
export function orderPartFor(sim: Simulation, order: WorkOrder): void {
  if (partMissing(sim, order)) reorder(sim, spareDef(sim, workOf(sim, order).part!));
}

/** When the next order of a part arrives, or null when none is on its way. */
export const arrivalOf = (sim: Simulation, part: string): Seconds | null =>
  sim.onOrder.filter(order => order.part === part).reduce<Seconds | null>((soonest, order) => (soonest === null || order.arrivesAt < soonest ? order.arrivesAt : soonest), null);

/** A spare part's name inside a sentence; an initialism such as UV keeps its capitals. */
export const partName = (spare: SpareDef): string => inSentence(spare.name);

/** A count of a spare part: 1 seal kit, 4 suction cup sets. */
export const partCount = (quantity: number, spare: SpareDef): string =>
  `${quantity} ${quantity === 1 ? partName(spare) : partName(spare).replace(/(s|x|z|ch|sh)?$/, end => `${end}${end ? 'es' : 's'}`)}`;

function reorder(sim: Simulation, spare: SpareDef): void {
  if ((sim.stock[spare.id] ?? 0) > spare.reorderAt || sim.onOrder.some(order => order.part === spare.id)) return;
  const arrivesAt = sim.now + spare.leadMinutes * 60;
  sim.onOrder.push({ part: spare.id, quantity: spare.orderQuantity, arrivesAt });
  schedule(sim, { at: arrivesAt, kind: 'restock', part: spare.id, quantity: spare.orderQuantity });
  log(sim, { kind: 'stock', text: `${partCount(spare.orderQuantity, spare)} ordered: ${sim.stock[spare.id] ?? 0} left, at or under the reorder level of ${spare.reorderAt}.` });
}

export function restock(sim: Simulation, event: SimEvent): void {
  const spare = spareDef(sim, event.part!);
  sim.onOrder = sim.onOrder.filter(order => !(order.part === spare.id && order.arrivesAt === event.at));
  sim.stock[spare.id] = (sim.stock[spare.id] ?? 0) + event.quantity!;
  log(sim, { kind: 'stock', text: `${partCount(event.quantity!, spare)} arrived; ${sim.stock[spare.id]} in the store.` });
}

/** Schedules each disturbance's next arrival, at a random time on the shift's clock. */
export function scheduleDisturbances(sim: Simulation): void {
  for (const disturbance of sim.def.disturbances ?? []) {
    schedule(sim, { at: sim.now + sim.random.exponential(disturbance.everyHours * 3600), kind: 'disturbance', disturbance: disturbance.id });
  }
}

/** A disturbance happens: every station it reaches that is running or waiting stops, and waits for a person to
 * restart it. A station already stopped for its own reason is left as it is. Says how many it stopped. */
export function disturb(sim: Simulation, id: string, drill = false): number {
  const disturbance = sim.def.disturbances?.find(candidate => candidate.id === id);
  if (!disturbance) return 0;
  let stopped = 0;
  for (const stationId of disturbance.stations) {
    const run = sim.stations[stationId];
    if (run.fault || run.locks.length || run.repair || run.awaitingApproval || run.guardOpen || run.safetyLatched || run.needsRestart || run.paused || run.planned) continue;
    freeze(sim, run);
    run.tripped = disturbance.id;
    run.needsRestart = true;
    stopped += 1;
    const name = stationDef(sim, stationId).name;
    raiseAlarm(sim, {
      station: stationId, priority: disturbance.priority, kind: 'trip',
      text: `${name} stopped: ${disturbance.says}.`, next: 'Nothing is broken: an operator checks the machine is clear and restarts it.',
    });
  }
  log(sim, { kind: drill ? 'drill' : 'fault', text: `${drill ? 'Drill: ' : ''}${disturbance.name}: ${stopped} ${stopped === 1 ? 'station' : 'stations'} stopped.` });
  return stopped;
}

export function disturbance(sim: Simulation, event: SimEvent): void {
  disturb(sim, event.disturbance!);
  const def = sim.def.disturbances!.find(candidate => candidate.id === event.disturbance)!;
  schedule(sim, { at: sim.now + sim.random.exponential(def.everyHours * 3600), kind: 'disturbance', disturbance: def.id });
}
