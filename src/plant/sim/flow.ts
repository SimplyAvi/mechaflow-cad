/* What a process flow drawing shows of a running plant, read from the simulation and never kept beside it: which lamp
 * of its stack light each machine lights, how much a tank holds and what is on its way into it, which pipes are
 * moving, and the batch a vessel is making with the phase it has reached. */
import { level, statusNames } from './engine';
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
}

/** The lamp each station status lights, after IEC 60073's meanings: red for stopped by a fault or for safety, blue
 * for waiting on a person's decision, amber for attention, green for running. */
const LAMP_OF: Readonly<Record<StationStatus, Lamp>> = {
  faulted: 'red', 'safety-stop': 'red', 'locked-out': 'red', 'in-repair': 'red',
  'awaiting-restart': 'blue', held: 'blue', paused: 'blue',
  'planned-stop': 'amber', starved: 'amber', blocked: 'amber',
  working: 'green', routine: 'green',
};

/** Which light wins where several stations run one machine: red, then blue, then a warning on a machine that still
 * runs, then running, and only when none of them runs the amber of waiting. */
const rank = (lamp: Lamp, warned: boolean): number => (lamp === 'red' ? 5 : lamp === 'blue' ? 4 : warned ? 3 : lamp === 'green' ? 2 : 1);

/** How long a machine may wait before its light and its pipes say so, in seconds: three of its own cycles, and a
 * minute at most. A real machine's light has such a delay, so it does not blink in the gap between two units. */
const gapSeconds = (station: StationDef): Seconds => Math.min(3 * station.cycleSeconds, 60);

/** A station's status as its light reads it: still working in the gap between two units. Only a station that has
 * finished a cycle has a gap, so one that never ran reads as waiting at once, and a batch that waits for a phase's
 * material is never in a gap. */
function reads(sim: Simulation, station: StationDef): StationStatus {
  const run = sim.stations[station.id];
  const waiting = run.status === 'starved' || run.status === 'blocked';
  return waiting && !station.phases && run.cycles > 0 && sim.now - run.since < gapSeconds(station) ? 'working' : run.status;
}

/** One station's light. A maintenance warning turns a running station's light amber: it runs, and asks for attention. */
function stationLight(sim: Simulation, station: StationDef): StackLight & { rank: number } {
  const status = reads(sim, station);
  const lamp = LAMP_OF[status];
  const warned = sim.alarms.some(alarm => alarm.active && alarm.kind === 'warning' && alarm.station === station.id);
  const state = statusNames[status];
  if (warned && (lamp === 'green' || lamp === 'amber')) return { lamp: 'amber', state, says: `${state}, with a maintenance warning`, rank: rank('amber', true) };
  return { lamp, state, says: state, rank: rank(lamp, false) };
}

/** What a station's next take is: the step its phases have reached, or the first of a cycle not yet started. */
function nextTakes(sim: Simulation, station: StationDef): StationInput[] {
  if (!station.phases) return station.inputs;
  const phase = phaseAt(station, sim.stations[station.id].step ?? 0).phase;
  const steps = phase.steps ?? 1;
  return (phase.takes ?? []).map(take => ({ buffer: take.buffer, take: take.take / steps }));
}

/** The buffers a starved station is waiting for: those that hold less than its next take. */
export function waitsFor(sim: Simulation, station: string): BufferDef[] {
  const def = sim.def.stations.find(candidate => candidate.id === station)!;
  if (sim.stations[station].status !== 'starved') return [];
  return nextTakes(sim, def)
    .filter(take => level(sim, take.buffer) + 1e-9 < take.take)
    .map(take => sim.def.buffers.find(buffer => buffer.id === take.buffer)!);
}

/** The light of a tank or a conveyor no station runs. A queue between stations asks for attention when it is full,
 * since whatever fills it then waits, runs while something is put onto it or taken off it, and is dark while it
 * stands still; a tank or a store asks for attention when a station waits for more than it holds. */
function bufferLight(sim: Simulation, buffer: BufferDef): StackLight {
  const queue = buffer.kind === 'conveyor' || buffer.kind === 'rack' || buffer.kind === 'vehicle-loop';
  if (queue) {
    if (level(sim, buffer.id) >= buffer.capacity) return { lamp: 'amber', state: 'full', says: 'full' };
    return carrying(sim, buffer.id) ? { lamp: 'green', state: 'running', says: 'running' } : { lamp: null, state: 'idle', says: 'idle' };
  }
  const waiting = sim.def.stations.find(station => waitsFor(sim, station.id).some(lacked => lacked.id === buffer.id));
  return waiting ? { lamp: 'amber', state: 'low', says: `low: ${waiting.name} waits for it` } : { lamp: 'green', state: 'in service', says: 'in service' };
}

/** The stack light of a machine on the drawing. */
export function stackLight(sim: Simulation, symbol: FlowSymbol): StackLight {
  const stations = (symbol.stations ?? []).map(id => sim.def.stations.find(station => station.id === id)!);
  if (stations.length) {
    const lights = stations.map(station => ({ station, light: stationLight(sim, station) }));
    const worst = lights.reduce((found, item) => (item.light.rank > found.light.rank ? item : found));
    return { lamp: worst.light.lamp, state: worst.light.state, says: stations.length > 1 ? `${worst.station.name} is ${worst.light.says}` : worst.light.says };
  }
  if (symbol.buffer !== undefined) return bufferLight(sim, sim.def.buffers.find(buffer => buffer.id === symbol.buffer)!);
  return { lamp: null, state: 'not simulated', says: 'not simulated' };
}

export interface Contents {
  buffer: BufferDef;
  /** What the machine holds: what is in its buffer, with what its own stations have in a cycle under way or ready
   * to put into it, as a vessel holds the batch it is making. */
  amount: number;
  /** What other stations have on its way in: pumped over and not yet released, or waiting for room. */
  arriving: number;
  /** Both as shares of its capacity, from 0 to 1 together. */
  fill: number;
  arrivingFill: number;
}

/** How much the tank a symbol stands for holds, or null for a symbol that is no tank. */
export function contents(sim: Simulation, symbol: FlowSymbol): Contents | null {
  if (symbol.buffer === undefined) return null;
  const buffer = sim.def.buffers.find(candidate => candidate.id === symbol.buffer)!;
  const own = new Set(symbol.stations ?? []);
  let amount = level(sim, buffer.id);
  let arriving = 0;
  for (const station of sim.def.stations) {
    const run = sim.stations[station.id];
    let coming = run.out.filter(item => item.to === buffer.id).reduce((sum, item) => sum + item.unit.quantity, 0);
    // The material of a cycle under way is counted in the plant's balance measure, so only a tank in that measure reads it.
    if (station.output.buffer === buffer.id && buffer.measure === sim.def.balance) coming += run.material;
    if (own.has(station.id)) amount += coming;
    else arriving += coming;
  }
  const fill = Math.min(1, amount / buffer.capacity);
  return { buffer, amount, arriving, fill, arrivingFill: Math.min(1 - fill, arriving / buffer.capacity) };
}

/** Whether a station is moving material out of a buffer or into it now. A station with phases takes from a buffer
 * only in the phase that names it, and what it makes leaves it in its last phase; a station without phases moves
 * both for as long as it works, the gap between two units included. */
export function flowing(sim: Simulation, link: FlowLink): boolean {
  const run = sim.stations[link.station];
  const station = sim.def.stations.find(candidate => candidate.id === link.station)!;
  if (reads(sim, station) !== 'working') return false;
  if (!station.phases) return true;
  const { phase, index } = phaseAt(station, run.step ?? 0);
  if (station.inputs.some(input => input.buffer === link.buffer)) return (phase.takes ?? []).some(take => take.buffer === link.buffer);
  return index === station.phases.length;
}

/** Whether anything is moving onto a buffer or off it now: what makes a conveyor run. */
export const carrying = (sim: Simulation, buffer: string): boolean =>
  sim.def.stations.some(station => moves(station, buffer) && flowing(sim, { station: station.id, buffer }));

/** The phase a step of a station's phases belongs to, with its place among them from one. */
function phaseAt(station: StationDef, step: number): { phase: PhaseDef; index: number; before: number } {
  const phases = station.phases!;
  let before = 0;
  for (let index = 0; index < phases.length; index += 1) {
    const steps = phases[index].steps ?? 1;
    if (step < before + steps) return { phase: phases[index], index: index + 1, before };
    before += steps;
  }
  throw new Error(`Station ${station.id} has no step ${step}`);
}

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
  const station = sim.def.stations.find(candidate => candidate.id === id);
  if (!station?.phases) return null;
  const run = sim.stations[id];
  const mine = sim.batches.filter(record => record.station === id);
  const batch = mine.find(record => record.id === run.batch) ?? null;
  const last = [...mine].reverse().find(record => record.endedAt !== null) ?? null;
  const of = station.phases.length;
  if (!batch || run.step === null) return { station, batch: null, phase: null, index: 0, of, lacks: [], done: 0, last };

  const { phase, index, before } = phaseAt(station, run.step);
  const stepSeconds = phase.seconds / (phase.steps ?? 1);
  const left = run.cycleEndsAt !== null ? run.cycleEndsAt - sim.now : run.frozenLeft ?? stepSeconds;
  const earlier = station.phases.slice(0, index - 1).reduce((sum, item) => sum + item.seconds, 0);
  const done = (earlier + (run.step - before) * stepSeconds + Math.max(0, stepSeconds - left)) / station.cycleSeconds;
  const lacks = run.waitingSince === null ? [] : nextTakes(sim, station)
    .filter(take => level(sim, take.buffer) + 1e-9 < take.take)
    .map(take => sim.def.buffers.find(buffer => buffer.id === take.buffer)!);
  return { station, batch, phase, index, of, lacks, done: Math.min(1, done), last };
}
