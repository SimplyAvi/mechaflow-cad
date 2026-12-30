/* What the screen says when a person looks closer than the whole plant: one shop's stations and how a stop spreads
 * along its line, and one cell's robots and machines by group, which of them has failed or is wearing, its wear
 * readings the most urgent first, and what an alarm there means. Plain functions of the simulation, so they can be
 * tested without the screen. */
import {
  equipmentDef, modeDef, past, reaches, statusNames, STOPPED,
  type Alarm, type EquipmentDef, type PlantDefinition, type SignalDef, type Simulation, type StationDef, type StationRun,
} from '../sim';
import { listWords, span } from './words';

/** One shop of a plant on its own, laid out and drawn as a plant of one area. Flows from other shops arrive from
 * outside it and flows to them leave it. */
export function shopOnly(def: PlantDefinition, area: string): PlantDefinition {
  return { ...def, areas: def.areas.filter(item => item.id === area), stations: def.stations.filter(station => station.area === area) };
}

const be = (names: readonly unknown[]): string => names.length === 1 ? 'is' : 'are';

/** A station that only puts right what a check rejected: it waits for rejects whatever else happens on the line. */
const reworks = (def: PlantDefinition, station: StationDef): boolean =>
  station.inputs.every(input => def.stations.some(other => other.reject === input.buffer));

/** The stations each station sends its good units to. Rejects are left out: they loop back through rework, which
 * would put every station between a check and the place its reworked units return both before and after the other. */
const flowOf = (def: PlantDefinition): Map<string, string[]> => new Map(def.stations.map(station => [station.id,
  def.stations.filter(taker => taker.inputs.some(input => input.buffer === station.output.buffer)).map(taker => taker.id)]));

/** How the stops in a shop spread along its line, in sentences: each stopped station, the stations before it that
 * are blocked or still filling the buffers between, and the ones after it that are starved or still working through
 * what is already past it; then the stations blocked or starved for another reason, such as another shop. A station
 * that only puts right rejects is starved whenever nothing is rejected, so it is never called starved. */
export function spreadWords(sim: Simulation, area: string): string[] {
  const def = sim.def;
  const shop = def.areas.find(item => item.id === area)!;
  const line = def.stations.filter(station => station.area === area);
  const flow = flowOf(def);
  const status = (station: StationDef) => sim.stations[station.id].status;
  const starvedHere = (station: StationDef) => status(station) === 'starved' && !reworks(def, station);
  const stopped = line.filter(station => STOPPED.has(status(station)));
  const named = (stations: StationDef[]) => listWords(stations.map(station => station.name));
  // Only the stations a sentence names are explained, so one blocked or starved for another reason is still said.
  const explained = new Set<string>();
  const words: string[] = [];
  for (const stop of stopped) {
    // A station that puts right rejects sits beside the line, not on it: while it stands its rejects queue for it, and
    // only once that queue is full do the checks that send them block (engine.ts unload).
    if (reworks(def, stop)) {
      const queue = def.buffers.find(buffer => buffer.id === stop.inputs[0].buffer)!;
      const checks = def.stations.filter(station => station.reject === queue.id);
      words.push(`${stop.name} is ${statusNames[status(stop)]}.`);
      words.push(`Rejects wait for it in ${queue.name}, and the rest of the line runs on until that is full; then ${named(checks)} ${checks.length === 1 ? 'blocks' : 'block'}.`);
      continue;
    }
    const before = line.filter(station => station !== stop && reaches(def, station.id, stop.id, flow));
    const after = line.filter(station => station !== stop && reaches(def, stop.id, station.id, flow));
    words.push(`${stop.name} is ${statusNames[status(stop)]}.`);
    const blocked = before.filter(station => status(station) === 'blocked');
    const filling = before.filter(station => status(station) === 'working');
    if (blocked.length) words.push(`Before it, ${named(blocked)} ${be(blocked)} blocked: full, with nowhere to send.`);
    if (filling.length) words.push(`Before it, ${named(filling)} still ${filling.length === 1 ? 'works' : 'work'} while the buffers between fill up.`);
    const starved = after.filter(starvedHere);
    const draining = after.filter(station => status(station) === 'working');
    for (const station of [...blocked, ...starved]) explained.add(station.id);
    if (starved.length) words.push(`After it, ${named(starved)} ${be(starved)} starved: nothing arrives.`);
    if (draining.length) words.push(`After it, ${named(draining)} still ${draining.length === 1 ? 'works' : 'work'} through what is already past it.`);
  }
  const starved = line.filter(station => !explained.has(station.id) && starvedHere(station));
  const blocked = line.filter(station => !explained.has(station.id) && status(station) === 'blocked');
  if (starved.length) words.push(`${named(starved)} ${be(starved)} starved, waiting on another shop.`);
  if (blocked.length) words.push(`${named(blocked)} ${be(blocked)} blocked: the next shop takes nothing.`);
  if (!words.length) {
    words.push(`Every station in the ${shop.name.toLowerCase()} is working. A stop here blocks the stations before it once the buffers between fill, and starves the ones after it once theirs run dry.`);
  }
  return words;
}

/** A group of identical robots, machines or people in a cell, with the letter the drawing marks them by. */
export interface CellGroup {
  letter: string;
  equipment: EquipmentDef;
  count: number;
  /** Robots and people stand around the line; machines, tools and the like stand on it; a conveyor is the line. */
  place: 'around' | 'on-line' | 'conveyor';
  /** Failed: its fault stops the station. Worn: one of its readings has passed its warning level since it was last
   * put right, even if a routine such as tip dressing has brought it back under it for now. */
  state: 'failed' | 'worn' | 'ok';
}

const AROUND: ReadonlySet<EquipmentDef['kind']> = new Set(['robot', 'person']);

export const PLACE_WORDS: Record<CellGroup['place'], string> = { around: 'around the line', 'on-line': 'on the line', conveyor: 'carrying the work' };

export function cellGroups(sim: Simulation, station: string): CellGroup[] {
  const def = sim.def.stations.find(candidate => candidate.id === station)!;
  const run = sim.stations[station];
  return def.equipment.map((equipment, index) => ({
    letter: String.fromCharCode(65 + index),
    equipment,
    count: equipment.count ?? 1,
    place: AROUND.has(equipment.kind) ? 'around' : equipment.kind === 'conveyor' ? 'conveyor' : 'on-line',
    state: run.fault?.equipment === equipment.id ? 'failed'
      : (equipment.signals ?? []).some(signal => warnedOf(run, equipment.id, signal)) ? 'worn' : 'ok',
  }));
}

/** A reading past its warning level now, or since it was last put right: the engine keeps the warning until then. */
const warnedOf = (run: StationRun, equipment: string, signal: SignalDef): boolean =>
  past(signal, run.signals[`${equipment}/${signal.id}`], signal.warn) || run.warned.includes(`${equipment}/${signal.id}`);

/** The healthy end of a set of values on a reading's scale: the lowest for a reading that rises toward trouble, the
 * highest for one that falls. The one direction rule the meter, the bands and the trend chart share. */
export const healthiest = (signal: SignalDef, values: number[]): number => (signal.falls ? Math.max(...values) : Math.min(...values));

/** The end of a scale nearest trouble: the opposite pick to `healthiest`. */
export const troubledmost = (signal: SignalDef, values: number[]): number => (signal.falls ? Math.min(...values) : Math.max(...values));

/** Where a value sits on a scale that runs from the healthy end (0) toward trouble (1), whichever way the reading moves. */
export const placeOn = (healthy: number, far: number) => (value: number): number => (value - healthy) / (far - healthy || 1);

export type Zone = 'normal' | 'warning' | 'alarm' | 'limit';

/** The zone a reading is in, for one that rises toward trouble or one that falls toward it, with an alarm level
 * between its warning level and its limit where it has one. */
export const zoneOf = (signal: SignalDef, value: number): Zone =>
  past(signal, value, signal.limit) ? 'limit' : signal.alarm !== undefined && past(signal, value, signal.alarm) ? 'alarm' : past(signal, value, signal.warn) ? 'warning' : 'normal';

export const ZONE_WORDS: Readonly<Record<Zone, string>> = {
  normal: 'Normal', warning: 'Past its warning level', alarm: 'Past its alarm level', limit: 'At its limit',
};

export interface Reading {
  equipment: EquipmentDef;
  signal: SignalDef;
  value: number;
  trend: Array<[number, number]>;
  zone: Zone;
  /** It has passed its warning level since it was last put right, wherever it reads now. */
  warned: boolean;
}

const urgency = (reading: Reading): number => (reading.zone === 'limit' ? 0 : reading.zone === 'alarm' ? 1 : reading.warned ? 2 : 3);

/** Every wear reading in a station, the most urgent first: at its limit, then past its alarm level, then past its
 * warning level since it was last put right, then the rest, and within each the one that has come furthest from a fresh machine's value toward
 * its limit. A tool at 84% of its life is nearer its limit than a probe that drifted to 8 of 12 µm, but the probe has
 * passed its warning level and asked for maintenance, so it leads. */
export function readingsAt(sim: Simulation, station: string): Reading[] {
  const def = sim.def.stations.find(candidate => candidate.id === station)!;
  const run = sim.stations[station];
  const share = (reading: Reading) => (reading.value - reading.signal.start) / (reading.signal.limit - reading.signal.start || 1);
  return def.equipment.flatMap(equipment => (equipment.signals ?? []).map(signal => {
    const value = run.signals[`${equipment.id}/${signal.id}`];
    return {
      equipment, signal, value, trend: sim.trends[`${station}/${equipment.id}/${signal.id}`] ?? [], zone: zoneOf(signal, value),
      warned: warnedOf(run, equipment.id, signal),
    };
  })).sort((a, b) => urgency(a) - urgency(b) || share(b) - share(a));
}

/** A product's name for more than one: bodies, gearboxes, cars. */
export function plural(name: string): string {
  const word = name.toLowerCase();
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  if (/(s|x|z|ch|sh)$/.test(word)) return `${word}es`;
  return `${word}s`;
}

/** What an alarm means for a person deciding what to do: its likely cause and what happens if nobody acts. */
export function alarmMeaning(sim: Simulation, alarm: Alarm): { cause: string; ifNobodyActs: string } {
  const station = sim.def.stations.find(candidate => candidate.id === alarm.station)!;
  const run = sim.stations[alarm.station];
  // A counted output makes `make` units a cycle (engine.ts makeUnits); a measured one makes one batch of that amount.
  const counted = sim.def.buffers.find(buffer => buffer.id === station.output.buffer)?.measure === 'count';
  const perHour = Math.round((3600 / station.cycleSeconds) * (counted ? station.output.make : 1));
  const lost = `Each hour it stands, about ${perHour} ${plural(station.output.unitName)} are not made here.`;
  const order = alarm.workOrder ? sim.workOrders.find(item => item.id === alarm.workOrder) : undefined;
  if (alarm.kind === 'warning' && order) {
    const equipment = equipmentDef(sim, alarm.station, order.equipment);
    const mode = modeDef(sim, alarm.station, order.equipment, order.mode);
    const signal = equipment.signals?.find(candidate => candidate.id === mode.signal);
    if (signal) {
      const value = run.signals[`${equipment.id}/${signal.id}`];
      // A routine such as tip dressing takes back part of each cycle's rise, so the reading climbs by what is left.
      const lowered = (equipment.routines ?? []).filter(routine => routine.lowers.signal === signal.id)
        .reduce((sum, routine) => sum + routine.lowers.by / routine.everyCycles, 0);
      const rise = signal.risePerCycle - lowered;
      const away = rise > 0 ? `, about ${span((Math.max(0, signal.falls ? value - signal.limit : signal.limit - value) / rise) * station.cycleSeconds)} of running away` : '';
      const limit = `${signal.limit} ${signal.unit}`;
      const defect = (mode.defect ?? mode.name).toLowerCase();
      // Past its warning level a wear that makes defects makes more the nearer it gets to its limit (engine.ts).
      const ifNobodyActs = mode.effect !== 'defects' ? `It stops ${station.name} at its limit of ${limit}${away}. ${lost}`
        : past(signal, value, signal.limit) ? `It is at its limit of ${limit} and makes the most bad parts it will: ${defect}.`
          : `${past(signal, value, signal.warn) ? 'It makes some bad parts already' : 'It makes bad parts whenever it is past its warning level'}, ${defect}, and more the nearer it gets to its limit of ${limit}${away}.`;
      return {
        cause: `Wear: the ${signal.name.toLowerCase()} of the ${equipment.name.toLowerCase()} is past its warning level of ${signal.warn} ${signal.unit}.`,
        ifNobodyActs,
      };
    }
  }
  if (alarm.kind === 'safety') {
    return { cause: 'A guard was opened or a light curtain broken while the robots could move.', ifNobodyActs: `The cell stays stopped until its guard is closed, the stop reset at the cell and the cell restarted. ${lost}` };
  }
  if (alarm.kind === 'hold' && station.quality?.hold) {
    return {
      cause: `Every batch made here is held until ${station.quality.hold.reason}.`,
      ifNobodyActs: 'The batch stays held until a quality inspector releases it, and the stations after it run dry.',
    };
  }
  const fault = order ?? (run.fault ? { equipment: run.fault.equipment, mode: run.fault.mode } : null);
  if (fault) {
    const equipment = equipmentDef(sim, alarm.station, fault.equipment);
    const mode = modeDef(sim, alarm.station, fault.equipment, fault.mode);
    const how = mode.cause === 'wear' ? 'worn past its limit' : mode.cause === 'jam' ? 'a part caught or out of place' : 'a failure no reading warns of';
    return { cause: `${equipment.name}: ${mode.name.toLowerCase()}, ${how}.`, ifNobodyActs: `${station.name} stays stopped: the stations before it block as their buffers fill, and the ones after it starve. ${lost}` };
  }
  return { cause: alarm.text, ifNobodyActs: lost };
}
