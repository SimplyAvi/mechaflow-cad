/* What a process flow drawing shows of a running plant, read from the simulation and never kept beside it: which lamp
 * of its stack light each machine lights, how much a tank holds and what is on its way into it, which pipes are
 * moving, and the batch a vessel is making with the phase it has reached. */
import { level, planOf, short, stationDef, statusNames, type Step } from './engine';
import { moves, type FlowLink, type FlowSymbol } from './flowsheet';
import type { BufferDef, PhaseDef, Seconds, StationDef, StationInput } from './model';
import type { BatchRecord, Simulation, StationStatus } from './state';

/** The lamps of a stack light, top to bottom. */
export const LAMPS = ['red', 'blue', 'amber', 'green'] as const;
export type Lamp = typeof LAMPS[number];

export interface StackLight {
  /** The one lamp that is lit; null while none is: a machine the simulation does not run, or a conveyor standing still. */
  lamp: Lamp | null;
  /** The state behind the lamp in a word or two, such as "starved" or "low". */
  state: string;
  /** The same as a reader needs it: which of several machines it is, or who waits for a low tank. */
  says: string;
  /** Whether the amber lamp is lit by a maintenance warning, on a machine that otherwise runs or waits, and not by the
   * wait alone. A drawing marks the two apart. */
  warning: boolean;
}

/** The lamp each station status lights, after IEC 60073's meanings: red for stopped by a fault or for safety, blue
 * for waiting on a person's decision, amber for attention, green for running. */
const LAMP_OF: Readonly<Record<StationStatus, Lamp>> = {
  faulted: 'red', tripped: 'red', 'safety-stop': 'red', 'locked-out': 'red', 'in-repair': 'red',
  'awaiting-restart': 'blue', held: 'blue', paused: 'blue',
  'planned-stop': 'amber', starved: 'amber', blocked: 'amber',
  working: 'green', routine: 'green',
};

/** Which light wins where several stations run one machine: red, then blue, then a warning on a machine that still
 * runs, then running, and only when none of them runs the amber of waiting. */
const rank = (lamp: Lamp, warned: boolean): number => (lamp === 'red' ? 5 : lamp === 'blue' ? 4 : warned ? 3 : lamp === 'green' ? 2 : 1);

const bufferDef = (sim: Simulation, id: string): BufferDef => sim.def.buffers.find(buffer => buffer.id === id)!;

const plain = (lamp: Lamp | null, state: string, says = state): StackLight => ({ lamp, state, says, warning: false });

/** The step a station's phases have reached, or the first of a cycle not yet started; null for a station without phases. */
const stepNow = (sim: Simulation, station: StationDef): Step | null => planOf(station)?.[sim.stations[station.id].step ?? 0] ?? null;

/** What a station's next take is: its step's share of a phase, or a whole cycle's inputs. */
const nextTakes = (sim: Simulation, station: StationDef): StationInput[] => stepNow(sim, station)?.takes ?? station.inputs;

/** How long a machine may wait before its light and its pipes say so, in seconds: three of its own cycles, or of the
 * steps of its phases, and a minute at most. A real machine's light has such a delay, so it does not blink in the
 * gap between two units. A step has a gap only when it takes counted units, which arrive one by one as a palletiser's
 * cases do; a vessel that waits for a charge of material is waiting, and says so at once. */
function gapSeconds(sim: Simulation, station: StationDef): Seconds {
  const step = stepNow(sim, station);
  if (!step) return Math.min(3 * station.cycleSeconds, 60);
  return step.takes.some(take => bufferDef(sim, take.buffer).measure === 'count') ? Math.min(3 * step.seconds, 60) : 0;
}

/** A station's status as its light reads it: still working in the gap between two units. The gap runs from the end
 * of a cycle or a step, so a station that never ran, or one that was stopped and comes back with nothing to work on,
 * reads as waiting at once. */
function reads(sim: Simulation, station: StationDef): StationStatus {
  const run = sim.stations[station.id];
  return run.gapSince !== null && sim.now - run.gapSince < gapSeconds(sim, station) ? 'working' : run.status;
}

/** One station's light. A maintenance warning turns a running station's light amber: it runs, and asks for attention. */
function stationLight(sim: Simulation, station: StationDef): StackLight & { rank: number } {
  const status = reads(sim, station);
  const lamp = LAMP_OF[status];
  // A reading past its warning level, or planned work that has fallen due: either asks for maintenance.
  const warned = sim.alarms.some(alarm => alarm.active && alarm.kind === 'warning' && alarm.station === station.id)
    || sim.workOrders.some(order => order.station === station.id && order.state !== 'closed' && (order.kind === 'planned' || order.kind === 'predictive'));
  const state = statusNames[status];
  if (warned && (lamp === 'green' || lamp === 'amber')) {
    return { lamp: 'amber', state, says: `${state}, with a maintenance warning`, warning: true, rank: rank('amber', true) };
  }
  return { ...plain(lamp, state), rank: rank(lamp, false) };
}

/** The buffers a station's next take is short of. */
const lacked = (sim: Simulation, station: StationDef): BufferDef[] =>
  nextTakes(sim, station).filter(take => short(sim, take)).map(take => bufferDef(sim, take.buffer));

/** The buffers a starved station is waiting for: those that hold less than its next take. */
export const waitsFor = (sim: Simulation, station: string): BufferDef[] =>
  (sim.stations[station].status === 'starved' ? lacked(sim, stationDef(sim, station)) : []);

/** The light of a tank or a conveyor no station runs. A queue between stations asks for attention when it is full,
 * since whatever fills it then waits, runs while something is put onto it or taken off it, and is dark while it
 * stands still; a tank or a store asks for attention when a station waits for more than it holds. */
function bufferLight(sim: Simulation, buffer: BufferDef): StackLight {
  const queue = buffer.kind === 'conveyor' || buffer.kind === 'rack' || buffer.kind === 'vehicle-loop';
  if (queue) {
    if (level(sim, buffer.id) >= buffer.capacity) return plain('amber', 'full');
    return carrying(sim, buffer.id) ? plain('green', 'running') : plain(null, 'idle');
  }
  const waiting = sim.def.stations.find(station => waitsFor(sim, station.id).some(item => item.id === buffer.id));
  return waiting ? plain('amber', 'low', `low: ${waiting.name} waits for it`) : plain('green', 'in service');
}

/** The stack light of a machine on the drawing. */
export function stackLight(sim: Simulation, symbol: FlowSymbol): StackLight {
  const stations = (symbol.stations ?? []).map(id => stationDef(sim, id));
  if (stations.length) {
    const lights = stations.map(station => ({ station, light: stationLight(sim, station) }));
    const worst = lights.reduce((found, item) => (item.light.rank > found.light.rank ? item : found));
    const { lamp, state, says, warning } = worst.light;
    return { lamp, state, says: stations.length > 1 ? `${worst.station.name} is ${says}` : says, warning };
  }
  if (symbol.buffer !== undefined) return bufferLight(sim, bufferDef(sim, symbol.buffer));
  return plain(null, 'not simulated');
}

export interface Contents {
  buffer: BufferDef;
  /** What the machine holds: what is in its buffer, with what its own stations have in a cycle under way or ready
   * to put into it, as a vessel holds the batch it is making. */
  amount: number;
  /** What other stations have on its way in: pumped over and not yet released, or waiting for room. What a cycle
   * sends down a side route is counted where it goes once the cycle has ended. */
  arriving: number;
  /** Both as shares of its capacity, from 0 to 1 together. */
  fill: number;
  arrivingFill: number;
}

/** How much of a cycle's material its side routes take, in the plant's balance measure. */
const aside = (sim: Simulation, station: StationDef): number =>
  (station.also ?? []).reduce((sum, side) => sum + (bufferDef(sim, side.buffer).measure === sim.def.balance ? side.quantity : 0), 0);

/** How much the tank a symbol stands for holds, or null for a symbol that is no tank. */
export function contents(sim: Simulation, symbol: FlowSymbol): Contents | null {
  if (symbol.buffer === undefined) return null;
  const buffer = bufferDef(sim, symbol.buffer);
  const own = new Set(symbol.stations ?? []);
  let amount = level(sim, buffer.id);
  let arriving = 0;
  for (const station of sim.def.stations) {
    const run = sim.stations[station.id];
    const coming = run.out.filter(item => item.to === buffer.id).reduce((sum, item) => sum + item.unit.quantity, 0);
    // The material of a cycle under way is counted in the plant's balance measure, so only a tank in that measure reads
    // it. A vessel holds all its cycle has taken until the cycle ends; what goes on to another tank is that less the
    // side routes, as the engine makes it.
    const under = station.output.buffer === buffer.id && buffer.measure === sim.def.balance ? run.material : 0;
    if (own.has(station.id)) amount += coming + under;
    else arriving += coming + Math.max(0, under - aside(sim, station));
  }
  const fill = Math.min(1, amount / buffer.capacity);
  return { buffer, amount, arriving, fill, arrivingFill: Math.min(1 - fill, arriving / buffer.capacity) };
}

/** Whether a station is moving material out of a buffer or into it now. A station with phases takes from a buffer
 * only in the phase that names it, and what it makes leaves it in its last phase; a station without phases moves
 * both for as long as it works, the gap between two units included. */
export function flowing(sim: Simulation, link: FlowLink): boolean {
  const station = stationDef(sim, link.station);
  if (reads(sim, station) !== 'working') return false;
  const step = stepNow(sim, station);
  if (!step) return true;
  if (station.inputs.some(input => input.buffer === link.buffer)) return step.takes.some(take => take.buffer === link.buffer);
  return step.phase === station.phases!.at(-1);
}

/** Whether anything is moving onto a buffer or off it now: what makes a conveyor run. */
export const carrying = (sim: Simulation, buffer: string): boolean =>
  sim.def.stations.some(station => moves(station, buffer) && flowing(sim, { station: station.id, buffer }));

export interface BatchNow {
  station: StationDef;
  /** The batch under way, or null between batches. */
  batch: BatchRecord | null;
  /** The phase under way or waiting for its material, and its place among the station's phases, from one. */
  phase: PhaseDef | null;
  index: number;
  of: number;
  /** What the phase waits for before it can go on; empty while it works. */
  lacks: BufferDef[];
  /** The share of the batch's working time that is done, from 0 to 1. */
  done: number;
  /** The station's batch before this one, once it has finished one. */
  last: BatchRecord | null;
}

/** The batch a station with phases is making and the phase it has reached; null for a station without phases. */
export function batchNow(sim: Simulation, id: string): BatchNow | null {
  const station = stationDef(sim, id);
  if (!station.phases) return null;
  const run = sim.stations[id];
  const mine = sim.batches.filter(record => record.station === id);
  const batch = mine.find(record => record.id === run.batch) ?? null;
  const last = [...mine].reverse().find(record => record.endedAt !== null) ?? null;
  const of = station.phases.length;
  if (!batch || run.step === null) return { station, batch: null, phase: null, index: 0, of, lacks: [], done: 0, last };

  const step = stepNow(sim, station)!;
  const index = station.phases.indexOf(step.phase) + 1;
  const left = run.cycleEndsAt !== null ? run.cycleEndsAt - sim.now : run.frozenLeft ?? step.seconds;
  const earlier = station.phases.slice(0, index - 1).reduce((sum, item) => sum + item.seconds, 0);
  const done = (earlier + (step.part - 1) * step.seconds + Math.max(0, step.seconds - left)) / station.cycleSeconds;
  const lacks = run.waitingSince === null ? [] : lacked(sim, station);
  return { station, batch, phase: step.phase, index, of, lacks, done: Math.min(1, done), last };
}
