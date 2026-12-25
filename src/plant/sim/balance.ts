/* Where a plant's material is, worked out from the simulation's own units and ledgers: what sources and opening stock
 * put in, what tanks, conveyors and stations hold, and what left in finished units. A plant keeps a balance when its
 * definition names the measure to balance in; what is unaccounted for is then the material a wrong definition made
 * or lost, and is zero when every station sends out what it takes in. The same ledgers give what the plant used:
 * what each station took from each buffer, and the electricity its drives drew while it worked. */
import { level, materialIn } from './engine';
import type { Measure } from './model';
import type { Simulation } from './state';

export interface Holding {
  /** The buffer's or the station's id. */
  id: string;
  name: string;
  quantity: number;
}

export interface MaterialBalance {
  measure: Measure;
  /** What sources and opening stock put in, by buffer. */
  supplied: Holding[];
  suppliedTotal: number;
  /** What buffers hold now: a tank its level, a conveyor what its units carry. */
  inBuffers: Holding[];
  /** What stations hold now, in the cycle under way and waiting to leave. */
  inStations: Holding[];
  held: number;
  /** What left the plant in finished units. */
  shipped: number;
  /** Supplied less held less shipped. */
  unaccounted: number;
}

/** The plant's material balance at this moment, or null for a plant that does not keep one. */
export function materialBalance(sim: Simulation): MaterialBalance | null {
  const measure = sim.def.balance;
  if (!measure) return null;
  const measureOf = new Map(sim.def.buffers.map(buffer => [buffer.id, buffer.measure]));
  const supplied: Holding[] = [];
  const inBuffers: Holding[] = [];
  for (const buffer of sim.def.buffers) {
    if (buffer.measure === measure && sim.supplied[buffer.id]) supplied.push({ id: buffer.id, name: buffer.name, quantity: sim.supplied[buffer.id] });
    const quantity = sim.buffers[buffer.id].units.reduce((sum, unit) => sum + materialIn(sim, unit, buffer.measure), 0);
    if (quantity > 0) inBuffers.push({ id: buffer.id, name: buffer.name, quantity });
  }
  const inStations: Holding[] = [];
  for (const station of sim.def.stations) {
    const run = sim.stations[station.id];
    const leaving = run.out.reduce((sum, item) => sum + materialIn(sim, item.unit, measureOf.get(item.to)!), 0);
    if (run.material + leaving > 0) inStations.push({ id: station.id, name: station.name, quantity: run.material + leaving });
  }
  const total = (list: Holding[]): number => list.reduce((sum, item) => sum + item.quantity, 0);
  const suppliedTotal = total(supplied);
  const held = total(inBuffers) + total(inStations);
  return { measure, supplied, suppliedTotal, inBuffers, inStations, held, shipped: sim.shipped, unaccounted: suppliedTotal - held - sim.shipped };
}

export interface Consumption {
  /** What each station has taken from each buffer, in that buffer's measure. */
  taken: Array<{ station: string; buffer: string; measure: Measure; quantity: number }>;
  /** The same takes added up by buffer, for buffers that hold a utility or a material people meter. */
  byBuffer: Record<string, number>;
  /** Electricity each station's drives drew while it worked, in kilowatt-hours. */
  electricity: Array<{ station: string; name: string; kWh: number }>;
  electricityTotal: number;
}

/** What the plant has used so far. */
export function consumption(sim: Simulation): Consumption {
  const measureOf = new Map(sim.def.buffers.map(buffer => [buffer.id, buffer.measure]));
  const taken: Consumption['taken'] = [];
  const byBuffer: Record<string, number> = {};
  const electricity: Consumption['electricity'] = [];
  for (const station of sim.def.stations) {
    const run = sim.stations[station.id];
    for (const [buffer, quantity] of Object.entries(run.taken)) {
      taken.push({ station: station.id, buffer, measure: measureOf.get(buffer)!, quantity });
      byBuffer[buffer] = (byBuffer[buffer] ?? 0) + quantity;
    }
    if (!station.power) continue;
    const working = run.time.working + (run.status === 'working' ? sim.now - run.since : 0);
    electricity.push({ station: station.id, name: station.name, kWh: (station.power.kW * working) / 3600 });
  }
  return { taken, byBuffer, electricity, electricityTotal: electricity.reduce((sum, item) => sum + item.kWh, 0) };
}

/** How many sold pieces sit in a buffer's units: the bottles in the cases on a conveyor. */
export const piecesIn = (sim: Simulation, buffer: string): number => sim.buffers[buffer].units.reduce((sum, unit) => sum + (unit.pieces ?? 0), 0);

/** How full a tank is by volume, for a buffer measured in kilograms that says its density; null otherwise. */
export function litresIn(sim: Simulation, buffer: string): { litres: number; capacityLitres: number } | null {
  const def = sim.def.buffers.find(candidate => candidate.id === buffer);
  if (!def || def.measure !== 'kilogram' || !def.density) return null;
  return { litres: level(sim, buffer) / def.density, capacityLitres: def.capacity / def.density };
}
