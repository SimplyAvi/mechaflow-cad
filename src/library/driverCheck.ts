/* Whether a stepper driver can run the motor it is wired to, from the supply it is wired to. Two figures
 * are held against the driver's published ratings:
 *
 *   - the motor's rated current per phase, against the driver's current per phase without a heat sink and,
 *     where the maker gives one, with extra cooling. A motor between the two needs the cooling, and the row
 *     says so; above both, no cooling helps.
 *   - the voltage of the supply that feeds the driver's motor supply pin, found by following the wiring
 *     through any fuse, stop or relay, against the driver's motor supply range.
 *
 * It is a comparison of datasheet figures, not a thermal or electrical simulation: it does not know the
 * driver's current limit setting, the enclosure, the air or how long the motor runs. The cooling is what the
 * user says they have fitted; nothing here checks that a heat sink is big enough. See docs/checks.md. */
import type { CheckEntry, CheckFigure, CheckState } from '../checks/types';
import { editDocument } from '../precision/documentFile';
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type NetPin } from '../precision/documents';
import { netOf } from '../precision/wiring';
import type { Units } from '../units/units';
import { items, ratingOf, type LibraryItem, type Rating } from './catalog';
import { railSources, type RailSource } from './rail';
import { itemFor, type LibraryView } from './view';

/** Where the cooling a driver has is kept: on its component, so it travels with the design. */
export const DRIVER_COOLING = 'driverCooling';
/** `none`: the bare board. `extra`: a heat sink or a fan on it, as the user says. */
export type Cooling = 'none' | 'extra';
export const coolingNames: Record<Cooling, string> = { none: 'None: bare board', extra: 'Heat sink or fan' };

/** The cooling a driver is said to have. A driver that says nothing is the bare board, and `stated` says so. */
export function coolingOf(instance: AssemblyInstance): { cooling: Cooling; stated: boolean } {
  const value = instance.metadata[DRIVER_COOLING];
  return value === 'none' || value === 'extra' ? { cooling: value, stated: true } : { cooling: 'none', stated: false };
}

/** Say what cools a driver; null clears it back to nothing stated. */
export function setDriverCooling(assembly: AssemblyDocument, instanceId: string, cooling: Cooling | null): AssemblyDocument {
  return editDocument(assembly, draft => {
    const instance = draft.instances.find(item => item.id === instanceId);
    if (!instance) throw Error('That part is no longer in the assembly.');
    if (cooling) instance.metadata[DRIVER_COOLING] = cooling;
    else delete instance.metadata[DRIVER_COOLING];
  });
}

/** What a driver is rated for, from its library item. */
export interface DriverRatings {
  /** Current per phase on the bare board. */
  bare: Rating | null;
  /** Current per phase with extra cooling, where the maker gives one. */
  cooled: Rating | null;
  /** The motor supply range. */
  supply: Rating | null;
}

/** The library words a rating is told apart by: `no heat sink` and `extra cooling` for the current, `motor supply` for the voltage. */
export function driverRatings(item: LibraryItem): DriverRatings {
  const current = (words: RegExp) => item.ratings.find(rating => rating.quantity === 'currentA' && words.test(rating.label)) ?? null;
  return {
    bare: current(/no heat sink/i), cooled: current(/extra cooling/i),
    supply: item.ratings.find(rating => rating.quantity === 'voltageV' && rating.min !== undefined && /motor supply/i.test(rating.label)) ?? null,
  };
}

/** Rounding noise must not fail a motor rated exactly what the driver gives. */
const EPSILON = 1e-9;
const within = (value: number, limit: number) => value <= limit + EPSILON;
const stepNames = (names: string[]) => names.length < 3 ? names.join(' and ') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

export type CurrentVerdict = 'bare' | 'cooled' | 'needs-cooling' | 'over';
/** Whether a current per phase is carried, and by what: the bare board, the cooling the user has, or neither. */
export function judgeCurrent(ratedA: number, ratings: DriverRatings, cooling: Cooling): { verdict: CurrentVerdict; limit: Rating } | null {
  if (!ratings.bare) return null;
  if (within(ratedA, ratings.bare.limit)) return { verdict: 'bare', limit: ratings.bare };
  if (ratings.cooled && within(ratedA, ratings.cooled.limit)) return cooling === 'extra' ? { verdict: 'cooled', limit: ratings.cooled } : { verdict: 'needs-cooling', limit: ratings.bare };
  return { verdict: 'over', limit: ratings.cooled ?? ratings.bare };
}

/** The motor's rated current per phase, as the library gives it. */
export const motorCurrent = (item: LibraryItem): Rating | undefined => ratingOf(item, 'currentA', 'continuous');

export interface DriverCandidate { item: LibraryItem; text: string }
/** The library drivers that would carry a motor of `ratedA` per phase, and the supply voltage where it is known. */
export function carriersOf(ratedA: number | null, volts: number | null, cooled: boolean, units: Units, except?: LibraryItem): DriverCandidate[] {
  return items.filter(item => item.category === 'driver' && item.itemId !== except?.itemId).flatMap(item => {
    const ratings = driverRatings(item);
    const current = cooled ? ratings.cooled ?? ratings.bare : ratings.bare;
    if (!current) return [];
    if (ratedA !== null && !within(ratedA, current.limit)) return [];
    if (volts !== null && ratings.supply && (volts < ratings.supply.min! - EPSILON || volts > ratings.supply.limit + EPSILON)) return [];
    const volt = ratings.supply ? `, ${rangeText(ratings.supply, units)} motor supply` : '';
    return [{ item, text: `${item.name}: ${units.text('current', current.limit, { digits: 3 })} per phase${cooled && ratings.cooled ? ' with cooling' : ' on the bare board'}${volt}` }];
  });
}

const rangeText = (rating: Rating, units: Units): string => rating.min === undefined
  ? units.text('voltage', rating.limit, { digits: 3 })
  : `${units.text('voltage', rating.min, { digits: 3 })} to ${units.text('voltage', rating.limit, { digits: 3 })}`;

/** One motor on a driver's coil pins, with the current the library gives it. */
export interface WiredMotor { instance: AssemblyInstance; item: LibraryItem; rated: Rating | null }

export type DriverJudgement = Pick<CheckEntry, 'state' | 'why' | 'fix' | 'figures' | 'working'> & {
  /** What the driver was wired to: the motors on its coil pins and the sources of its motor supply. */
  motors: WiredMotor[];
  sources: RailSource[];
  cooling: Cooling;
  stated: boolean;
};

/** The pins of a driver's connectors that the library says are a kind: its motor coils, or its motor supply. */
export function pinsNoted(assembly: AssemblyDocument, instance: AssemblyInstance, note: RegExp): NetPin[] {
  const part = resolvePart(assembly, instance.reference);
  return part.ports.filter(port => port.kind === 'electrical').flatMap(port => {
    const notes = Array.isArray(port.metadata.pinNotes) ? port.metadata.pinNotes as unknown[] : [];
    return port.pins.flatMap((pin, at): NetPin[] => typeof notes[at] === 'string' && note.test(notes[at]) ? [{ instanceId: instance.id, portId: port.id, pin }] : []);
  });
}

/** The motors a driver's coil pins are wired to, each once. */
export function motorsOf(assembly: AssemblyDocument, instance: AssemblyInstance, library: LibraryView): WiredMotor[] {
  const found = new Map<string, WiredMotor>();
  for (const pin of pinsNoted(assembly, instance, /motor coil/i)) {
    for (const other of netOf(assembly, pin)?.pins ?? []) {
      if (other.instanceId === instance.id || found.has(other.instanceId)) continue;
      const placed = assembly.instances.find(entry => entry.id === other.instanceId);
      const item = placed && itemFor(resolvePart(assembly, placed.reference), library);
      if (placed && item?.category === 'motor') found.set(placed.id, { instance: placed, item, rated: motorCurrent(item) ?? null });
    }
  }
  return [...found.values()];
}

/** Whether a placed part is a driver the library knows. */
export const isDriver = (assembly: AssemblyDocument, instance: AssemblyInstance, library: LibraryView): LibraryItem | null => {
  const item = itemFor(resolvePart(assembly, instance.reference), library);
  return item?.category === 'driver' ? item : null;
};

export function judgeDriver(assembly: AssemblyDocument, instance: AssemblyInstance, context: { library: LibraryView; units: Units }): DriverJudgement | null {
  const { library, units } = context;
  const found = isDriver(assembly, instance, library);
  if (!found) return null;
  const item: LibraryItem = found;
  const ratings = driverRatings(item);
  const { cooling, stated } = coolingOf(instance);
  const motors = motorsOf(assembly, instance, library);
  const sources = pinsNoted(assembly, instance, /motor supply/i).flatMap(pin => railSources(assembly, pin, library))
    .filter((source, at, all) => all.findIndex(other => other.instanceId === source.instanceId && other.pin === source.pin) === at);
  const amps = (value: number) => units.text('current', value, { digits: 3 });
  const volts = (value: number) => units.text('voltage', value, { digits: 3 });
  const cite = (id: string) => { const source = library.source(id); return source ? `${source.title} (${source.url}, read ${source.retrievedOn})` : `source ${id}`; };
  /** A figure with what it is, where it comes from and what it does not cover. */
  const citeRating = (rating: Rating, shown: string) => `${rating.label}: ${shown}. ${units.prose(rating.basis)} Source: ${cite(rating.sourceId)}.`;

  const rows: CheckFigure[] = [], holds: string[] = [], steps: string[] = [], failed: string[] = [], missing: string[] = [], fixes: string[] = [];
  let ratedForCarriers: number | null = null;
  let supplyVolts: number | null = null;
  let coolingNeeded = false;

  // The motor's current, against what the driver gives with the cooling it has.
  if (!motors.length) missing.push(`${instance.name} is not wired to a motor: none of its motor coil pins (${pinsNoted(assembly, instance, /motor coil/i).map(pin => pin.pin).join(', ')}) is joined to one`);
  if (!ratings.bare) missing.push(`The library gives no current per phase for ${item.name}`);
  for (const motor of motors) {
    if (!motor.rated) { missing.push(`The library gives no rated current per phase for ${motor.instance.name}`); continue; }
    const judged = judgeCurrent(motor.rated.limit, ratings, cooling);
    steps.push(`Motor ${motor.instance.name}. ${citeRating(motor.rated, amps(motor.rated.limit))}`);
    if (!judged) continue;
    ratedForCarriers = Math.max(ratedForCarriers ?? 0, motor.rated.limit);
    const { verdict, limit } = judged;
    const name = 'Motor current per phase';
    const who = `${motor.instance.name}: `;
    if (verdict === 'bare' || verdict === 'cooled') {
      rows.push({ name, takes: amps(motor.rated.limit), limit: amps(limit.limit), share: motor.rated.limit / limit.limit, note: `${who}${verdict === 'cooled' ? 'with the cooling you stated' : 'bare board'}` });
      holds.push(`${motor.instance.name} at ${amps(motor.rated.limit)} per phase, under the ${amps(limit.limit)} it gives${verdict === 'cooled' ? ' with the cooling you stated' : ' on the bare board'}`);
    } else if (verdict === 'needs-cooling') {
      coolingNeeded = true;
      rows.push({ name, takes: amps(motor.rated.limit), limit: amps(limit.limit), share: motor.rated.limit / limit.limit, note: `${who}bare board, so it needs cooling` });
      failed.push(`${motor.instance.name} is rated ${amps(motor.rated.limit)} per phase and ${item.name} gives ${amps(limit.limit)} on the bare board: it needs cooling. With a heat sink or fan the maker gives up to ${amps(ratings.cooled!.limit)}.`);
    } else {
      rows.push({ name, takes: amps(motor.rated.limit), limit: amps(limit.limit), share: motor.rated.limit / limit.limit, note: `${who}${ratings.cooled ? 'the most it gives, even with extra cooling' : 'the most it gives'}` });
      failed.push(`${motor.instance.name} is rated ${amps(motor.rated.limit)} per phase, more than the ${amps(limit.limit)} ${item.name} gives${ratings.cooled ? ' even with extra cooling' : ''}. No cooling makes up the difference.`);
    }
  }
  if (ratings.bare) {
    steps.push(`Driver ${item.name}. ${citeRating(ratings.bare, amps(ratings.bare.limit))}`);
    if (ratings.cooled) steps.push(`${citeRating(ratings.cooled, amps(ratings.cooled.limit))}`);
    else steps.push('The maker gives no figure with extra cooling, so cooling is not counted on.');
    if (motors.some(motor => motor.rated)) steps.push(`Cooling: ${stated ? coolingNames[cooling].toLowerCase() : 'nothing stated, so the driver is taken as the bare board'}. MechaFlow takes your word for it and does not check that a heat sink or fan is big enough.`);
  }

  // The voltage of the supply, against the driver's motor supply range.
  if (!ratings.supply) missing.push(`The library gives no motor supply range for ${item.name}`);
  if (!sources.length) missing.push(`${instance.name}'s motor supply pin is not wired to a supply or converter, directly or through a fuse, stop or relay`);
  for (const source of sources) {
    const path = source.via.length ? ` through ${stepNames(source.via)}` : '';
    if (!source.output) { missing.push(`The library gives no output voltage for ${source.name}`); continue; }
    steps.push(`Supply: the motor supply pin is wired${path} to ${source.name} ${source.pin}. ${citeRating(source.output, volts(source.output.limit))}`);
    const adjusts = source.item.ratings.find(rating => rating.quantity === 'voltageV' && rating.min !== undefined && /adjust/i.test(rating.label));
    if (adjusts) steps.push(`${source.name} can be adjusted, and is judged at its stated ${volts(source.output.limit)}. ${citeRating(adjusts, rangeText(adjusts, units))}`);
    if (!ratings.supply) continue;
    supplyVolts = source.output.limit;
    const range = ratings.supply;
    const inside = source.output.limit >= range.min! - EPSILON && source.output.limit <= range.limit + EPSILON;
    rows.push({
      name: 'Motor supply voltage', takes: volts(source.output.limit), limit: rangeText(range, units),
      share: source.output.limit > range.limit ? source.output.limit / range.limit : source.output.limit < range.min! ? range.min! / source.output.limit : source.output.limit / range.limit,
      note: `${source.name}${source.via.length ? `, through ${stepNames(source.via)}` : ''}`,
    });
    if (inside) holds.push(`${source.name} gives ${volts(source.output.limit)}, inside its ${rangeText(range, units)} motor supply range`);
    if (!inside) failed.push(`${source.name} gives ${volts(source.output.limit)} and ${item.name}'s motor supply takes ${rangeText(range, units)}: ${source.output.limit > range.limit ? 'too high, and it can damage the board' : 'too low for the board to run'}.`);
  }
  if (ratings.supply) steps.push(`Driver ${item.name}. ${citeRating(ratings.supply, rangeText(ratings.supply, units))}`);
  steps.push('This compares published figures: it does not know the current limit you set on the driver, the air around it or how long the motor runs, and the library figures are the maker\'s for a particular board. It is an estimate, not a thermal or electrical simulation.');

  if (failed.length) {
    const over = failed.some(line => line.includes('even with extra cooling') || line.includes('No cooling makes up'));
    const voltageFailed = rows.some(row => row.name === 'Motor supply voltage' && row.share > 1);
    if (coolingNeeded) fixes.push(`Fit a heat sink or fan to ${instance.name} and say so under Cooling in Standard parts, which gives it up to ${amps(ratings.cooled!.limit)} per phase, or choose a driver that carries it bare${listCarriers(carriersOf(ratedForCarriers, supplyVolts, false, units, item))}. A lower current limit on the driver also keeps it cool but gives the motor less than its rated torque.`);
    if (over) fixes.push(`Choose a driver rated for at least ${amps(ratedForCarriers ?? 0)} per phase${listCarriers(carriersOf(ratedForCarriers, supplyVolts, true, units, item))}, or set the driver's current limit lower: the motor then gives less than its rated torque.`);
    if (voltageFailed) fixes.push(`Feed the motor supply from a supply or converter inside ${ratings.supply ? rangeText(ratings.supply, units) : 'its range'}, or choose a driver whose motor supply range includes ${supplyVolts === null ? 'it' : volts(supplyVolts)}${listCarriers(carriersOf(null, supplyVolts, true, units, item))}.`);
    return result('fail', failed.join(' '), fixes.join(' '));
  }
  if (missing.length) {
    return result('not-checked', `${missing.join('. ')}. A driver is not passed while a figure is missing.`,
      'Wire the driver in Wiring: its motor coil pins to a motor and its motor supply pin to a power supply or converter, directly or through a fuse, stop or relay.');
  }
  return result('pass', `${item.name} runs ${holds.join('; ')}. A comparison of published figures, not a simulation.`);

  function result(state: CheckState, why: string, fix?: string): DriverJudgement {
    return {
      state, why, ...fix ? { fix } : {}, motors, sources, cooling, stated,
      ...rows.length ? { figures: { caption: `${item.name} against its motor and its supply`, rows } } : {},
      working: { source: 'Published ratings of the driver, the motor and the supply; a datasheet comparison, not a thermal simulation', steps },
    };
  }
}

const listCarriers = (candidates: DriverCandidate[]): string => candidates.length ? ` (${candidates.map(candidate => candidate.text).join('; ')})` : '';
