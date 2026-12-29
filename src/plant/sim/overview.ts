/* The plant on one page, for the person who runs the shift: output against plan, the downtime by machine, the open
 * alarms and work orders, the spare parts store, what the plant has used of energy and water, and what the next shift
 * takes over. Every figure is read from the simulation's own clock, counts and ledgers; nothing here changes it. */
import { alarmFigures, annunciated, type AlarmFigures } from './alarms';
import { consumption } from './balance';
import { level, log, stationDef } from './engine';
import { causeTime, plantFigures, type PlantFigures } from './figures';
import type { Measure, PersonDef, PlantDefinition, Seconds } from './model';
import type { Simulation, WorkOrder } from './state';
import { arrivalOf, partMissing, type DowntimeCause } from './upkeep';

/** Output counted in the pieces people buy, for a plant that ships them packed. */
export interface PieceOutput {
  unit: string;
  units: string;
  /** Pieces the station that makes them has made. */
  made: number;
  /** Pieces that have left the plant in finished units. */
  shipped: number;
  /** Pieces the plan asked for by now: the finished units planned, times the pieces each holds. */
  planned: number;
}

export interface MachineDowntime {
  station: string;
  name: string;
  /** Seconds stopped for a reason of its own: waiting on its neighbours is left out. */
  seconds: Seconds;
  /** Its reasons, the longest first. */
  causes: Array<{ cause: DowntimeCause; seconds: Seconds }>;
}

export interface SpareLevel {
  id: string;
  name: string;
  stock: number;
  reorderAt: number;
  onOrder: number;
  /** When the next delivery of it arrives; null with none on order. */
  arrivesAt: Seconds | null;
  /** At or under its reorder level. */
  low: boolean;
}

export interface MeterReading {
  id: string;
  name: string;
  measure: Measure;
  quantity: number;
  /** The quantity for each 1,000 kg shipped, for a plant balanced in kilograms that has shipped some. */
  perTonne: number | null;
}

/** A finished unit that left the plant with a defect no check caught, and when. */
export interface Escape {
  unit: string;
  at: Seconds;
  /** The defects it left with, by name. */
  defects: string[];
}

/** One thing left open that the next shift has to know about. */
export interface OpenItem {
  kind: 'lock' | 'bypass' | 'permit' | 'hold' | 'emergency-stop' | 'spill' | 'out-of-service';
  station: string;
  text: string;
}

export interface Overview {
  figures: PlantFigures;
  pieces: PieceOutput | null;
  /** Batches by where they stand, `held` counting every batch not yet released or rejected and `reworked` every
   * batch corrected at least once; null for a plant that tests none. */
  batches: { started: number; held: number; released: number; reworked: number; rejected: number } | null;
  machines: MachineDowntime[];
  alarms: AlarmFigures;
  /** How many alarms the alarm list shows now. */
  alarmCount: number;
  orders: { open: number; unassigned: number; waitingForPart: number; planned: number; list: WorkOrder[] };
  spares: SpareLevel[];
  meters: MeterReading[];
  /** Balanced material shipped, in the plant's balance measure. */
  shipped: number;
  handover: OpenItem[];
  /** The finished units that left with a defect no check caught, newest first. */
  escapes: Escape[];
}

const WAITS: ReadonlySet<DowntimeCause> = new Set<DowntimeCause>(['starved', 'blocked']);

/** What is wrong with a plant's meters: each reads a buffer the plant has. */
export function checkMeters(def: PlantDefinition): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const meter of def.meters ?? []) {
    if (seen.has(meter.id)) problems.push(`Two meters carry the id ${meter.id}.`);
    seen.add(meter.id);
    if (!def.buffers.some(buffer => buffer.id === meter.buffer)) problems.push(`Meter ${meter.id} reads buffer "${meter.buffer}", which the plant does not have.`);
  }
  return problems;
}

function machineDowntime(sim: Simulation): MachineDowntime[] {
  const machines: MachineDowntime[] = [];
  for (const def of sim.def.stations) {
    const causes = (Object.entries(causeTime(sim, def.id)) as Array<[DowntimeCause, Seconds]>)
      .filter(([cause, seconds]) => seconds > 0 && !WAITS.has(cause))
      .map(([cause, seconds]) => ({ cause, seconds }))
      .sort((a, b) => b.seconds - a.seconds);
    const seconds = causes.reduce((sum, item) => sum + item.seconds, 0);
    if (seconds > 0) machines.push({ station: def.id, name: def.name, seconds, causes });
  }
  return machines.sort((a, b) => b.seconds - a.seconds);
}

function meterReadings(sim: Simulation): MeterReading[] {
  const used = consumption(sim);
  const tonnes = sim.def.balance === 'kilogram' && sim.shipped > 0 ? sim.shipped / 1000 : null;
  const readings: MeterReading[] = [];
  if (used.electricity.length) readings.push({ id: 'electricity', name: 'Electricity', measure: 'kilowatt-hour', quantity: used.electricityTotal, perTonne: null });
  for (const meter of sim.def.meters ?? []) {
    const buffer = sim.def.buffers.find(candidate => candidate.id === meter.buffer)!;
    const quantity = meter.reads === 'held' ? level(sim, meter.buffer) : used.byBuffer[meter.buffer] ?? 0;
    readings.push({ id: meter.id, name: meter.name, measure: buffer.measure, quantity, perTonne: null });
  }
  return readings.map(reading => ({ ...reading, perTonne: tonnes === null ? null : reading.quantity / tonnes }));
}

function openItems(sim: Simulation): OpenItem[] {
  const items: OpenItem[] = [];
  const person = (id: string): string => sim.def.people.find(candidate => candidate.id === id)?.name ?? id;
  for (const def of sim.def.stations) {
    const run = sim.stations[def.id];
    for (const lock of run.locks) items.push({ kind: 'lock', station: def.id, text: `${def.name} is locked out by ${person(lock.person)}.` });
    if (run.bypass) items.push({ kind: 'bypass', station: def.id, text: `${def.name} runs with an interlock bypassed, signed by ${person(run.bypass.by)}.` });
    if (run.held) items.push({ kind: 'hold', station: def.id, text: `${def.name} holds its work for quality.` });
  }
  for (const [zone, pressed] of Object.entries(sim.safety.pressed)) {
    const def = sim.def.assurance?.estops?.find(candidate => candidate.id === zone);
    items.push({ kind: 'emergency-stop', station: def?.stations[0] ?? '', text: `${def?.name ?? zone} is pressed, by ${person(pressed.by)}.` });
  }
  for (const permit of sim.safety.permits) {
    if (permit.closedAt !== null || permit.def === 'interlock-bypass' || (permit.expiresAt ?? Infinity) <= sim.now) continue;
    const def = sim.def.assurance?.permits?.find(candidate => candidate.id === permit.def);
    items.push({
      kind: 'permit', station: permit.station,
      text: `${def?.name ?? permit.def} at ${stationDef(sim, permit.station).name} is ${permit.issuedBy ? `open, signed by ${person(permit.issuedBy)}` : 'asked for and not yet signed'}.`,
    });
  }
  for (const spill of sim.safety.spills) {
    if (spill.cleanedAt === null) items.push({ kind: 'spill', station: spill.station, text: `A spill at ${stationDef(sim, spill.station).name} is not cleaned up.` });
  }
  return items;
}

/** The supervisor's handover, written into the shift log where the next shift reads it: what the shift made against
 * its plan and its OEE, any units that left with a defect no check caught, the work orders and alarms still open, each thing left open, and the supervisor's own note.
 * A second handover in one shift is another entry, as a corrected handover is on paper; the first stays on record. */
export function handOver(sim: Simulation, person: PersonDef, note: string): string {
  const figures = plantFigures(sim);
  const { unit, units } = sim.def.product;
  const counted = (value: number, one: string, many: string): string => `${value} ${value === 1 ? one : many}`;
  const orders = sim.workOrders.filter(order => order.state !== 'closed').length;
  const alarms = sim.alarms.filter(annunciated).length;
  const items = openItems(sim);
  const words = [
    `${person.name} handed the shift over: ${counted(figures.finished, unit, units)} made of ${figures.target} planned, OEE ${Math.round(figures.oee * 100)}%;`,
    figures.escaped > 0 ? `${counted(figures.escaped, unit, units)} left the plant with a defect no check caught;` : '',
    `${counted(orders, 'work order', 'work orders')} open and ${counted(alarms, 'alarm', 'alarms')} on the list;`,
    items.length ? `${counted(items.length, 'thing', 'things')} left open: ${items.map(item => item.text).join(' ')}` : 'nothing left open.',
    note.trim() ? `Note: ${note.trim()}` : '',
  ].filter(Boolean).join(' ');
  log(sim, { kind: 'handover', person: person.id, text: words });
  return words;
}

/** The store, part by part: the one reading of it, and the one rule for a part that is low, for every screen. */
export const spareLevels = (sim: Simulation): SpareLevel[] => (sim.def.spares ?? []).map(spare => {
  const stock = sim.stock[spare.id] ?? 0;
  return {
    id: spare.id, name: spare.name, stock, reorderAt: spare.reorderAt,
    onOrder: sim.onOrder.filter(order => order.part === spare.id).reduce((sum, order) => sum + order.quantity, 0),
    arrivesAt: arrivalOf(sim, spare.id),
    low: stock <= spare.reorderAt,
  };
});

export function plantOverview(sim: Simulation): Overview {
  const piece = sim.def.product.piece;
  const figures = plantFigures(sim);
  const qc = Object.values(sim.quality.batches);
  const open = sim.workOrders.filter(order => order.state !== 'closed');
  return {
    figures,
    pieces: piece ? {
      unit: piece.unit,
      units: piece.units,
      made: sim.stations[piece.station].made,
      shipped: sim.finished.reduce((sum, item) => sum + (item.unit.pieces ?? 0), 0),
      planned: Math.floor((sim.now / sim.def.taktSeconds) * piece.perUnit),
    } : null,
    batches: sim.def.assurance?.batch ? {
      started: qc.length,
      held: qc.filter(batch => batch.status === 'quarantined' || batch.status === 'in-lab' || batch.status === 'results' || batch.status === 'reworked').length,
      released: qc.filter(batch => batch.status === 'released').length,
      reworked: qc.filter(batch => batch.rounds > 0).length,
      rejected: qc.filter(batch => batch.status === 'rejected').length,
    } : null,
    machines: machineDowntime(sim),
    alarms: alarmFigures(sim),
    alarmCount: sim.alarms.filter(annunciated).length,
    orders: {
      open: open.length,
      unassigned: open.filter(order => order.assignee === null).length,
      waitingForPart: open.filter(order => partMissing(sim, order)).length,
      planned: open.filter(order => order.kind === 'planned').length,
      list: open,
    },
    spares: spareLevels(sim),
    meters: meterReadings(sim),
    shipped: sim.shipped,
    handover: openItems(sim),
    escapes: sim.finished.filter(item => !item.good).reverse()
      .map(item => ({ unit: item.unit.name, at: item.at, defects: item.unit.defects.map(defect => defect.name) })),
  };
}
