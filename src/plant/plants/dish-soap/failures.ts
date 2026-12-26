/* How the dish soap plant's machines fail. Every failure mode and every planned task comes from the machine's data
 * sheet (sheets/), so the sheet a person reads and the failure the engine runs are one list: a mode whose sheet gives
 * a condition reading with numbers becomes a reading that trends toward its warning, alarm and trip; a jam becomes a
 * stop an operator clears; every other mode happens at random, at a mean time between failures set by its kind.
 * What a sheet does not give (how long a part lasts, how long a repair takes, which spare it uses) is an estimate
 * set by the kind of failure, and says so. See docs/dish-soap-plant.md, "Failures, signals and repairs". */
import type {
  AlarmPriority, AlarmRules, Basis, DataSheet, DisturbanceDef, EquipmentDef, FailureModeDef, PlannedTaskDef, RepairChecks,
  SheetFailureMode, SheetTask, SignalDef, SpareDef, StationDef, TaskKind,
} from '../../sim';
import { cite, citeEstimate, estimate } from './sources';

/** A kind of failure: how the modes whose names match it happen and are put right. The first kind that matches wins. */
interface Kind {
  id: string;
  test: RegExp;
  /** `trend`: follows the sheet's reading when it has numbers, and happens at random when it has none. */
  cause: 'trend' | 'random' | 'jam';
  /** Running hours: a trended part's life from healthy to its limit, and the mean between failures otherwise. */
  hours: number;
  minutes: number;
  lockout: boolean;
  work?: TaskKind;
  part?: string;
  /** The defect a trended mode makes more of past its warning, and the share of units at its limit. */
  defect?: { name: string; rate: number };
  finding: string;
  step: string;
}

const UNDERFILLED = 'Underfilled';
const CODE = 'Code unreadable';

// The order matters: a mode takes the first kind its name matches.
const KINDS: Kind[] = [
  { id: 'hours', test: /core due/i, cause: 'trend', hours: 15000, minutes: 60, lockout: true, part: 'coder-core', finding: 'The ink core has reached its service hours.', step: 'Change the ink core and prime the printhead' },
  { id: 'cups', test: /suction cup|vacuum loss/i, cause: 'trend', hours: 1000, minutes: 20, lockout: true, part: 'suction-cups', finding: 'The suction cups are hard and cracked at the lip.', step: 'Change the suction cups and check the vacuum' },
  { id: 'jam', test: /jam|misfeed|web break|film break|cross-threaded|miscounted/i, cause: 'jam', hours: 12, minutes: 2, lockout: false, finding: 'Something is stuck in the path.', step: 'Clear the path and check the sensors' },
  { id: 'print', test: /print missing/i, cause: 'trend', hours: 1000, minutes: 15, lockout: false, work: 'cleaning', defect: { name: CODE, rate: 0.02 }, finding: 'Dried ink has built up on the nozzle and the gutter.', step: 'Clean the nozzle and the gutter and print a test code' },
  { id: 'overfill', test: /^overfill|tank overfill|tank full/i, cause: 'random', hours: 20000, minutes: 30, lockout: false, finding: 'The inlet valve passed after its charge; the independent high-high switch closed the inlet.', step: 'Check the inlet valve and the level switch, then reset the trip' },
  { id: 'bearing', test: /bearing|gear wear|gearbox|timing gear|chain wear|robot gear/i, cause: 'trend', hours: 25000, minutes: 120, lockout: true, part: 'bearing-set', finding: 'The bearing has play and its grease is dark.', step: 'Change the bearings and their seals, and align the drive' },
  { id: 'oil', test: /gear oil|coolant|overheating \(/i, cause: 'trend', hours: 8000, minutes: 60, lockout: true, part: 'oil-and-filters', finding: 'The oil is dark and its filter is loaded.', step: 'Change the oil and its filters, and clean the cooler' },
  { id: 'overload', test: /overload/i, cause: 'random', hours: 4000, minutes: 30, lockout: true, finding: 'The overload relay tripped; the motor and what it drives turn freely again.', step: 'Find what loaded the motor, check its current and reset the relay' },
  { id: 'diaphragm', test: /diaphragm/i, cause: 'random', hours: 4000, minutes: 45, lockout: true, part: 'diaphragm-kit', finding: 'A diaphragm has split along its flex line.', step: 'Change both diaphragms and the ball valves' },
  { id: 'seal', test: /seal leak|seal wear|nozzle drips|gasket/i, cause: 'trend', hours: 8000, minutes: 90, lockout: true, part: 'seal-kit', defect: { name: UNDERFILLED, rate: 0.02 }, finding: 'The seal faces are scored and the elastomer has swollen.', step: 'Change the seal and check the faces it runs on' },
  { id: 'leak', test: /leak|passing|hose/i, cause: 'trend', hours: 8000, minutes: 60, lockout: true, part: 'seal-kit', finding: 'A joint weeps at its gasket.', step: 'Change the gasket or the hose and test for leaks' },
  { id: 'membrane', test: /membrane|jacket fouling|e-722 fouling|resin fouling|dirty condenser/i, cause: 'trend', hours: 4000, minutes: 120, lockout: true, work: 'cleaning', finding: 'Scale and a film cover the surface.', step: 'Clean it in place with acid, then alkali, and rinse' },
  { id: 'lamp', test: /lamp/i, cause: 'trend', hours: 9000, minutes: 30, lockout: true, part: 'uv-lamp', finding: 'The lamp has dimmed with age and its sleeve is filmed over.', step: 'Change the lamp and clean its sleeve' },
  { id: 'filter', test: /plugging|bag loading|filter blocked|separator blocked/i, cause: 'trend', hours: 400, minutes: 20, lockout: true, work: 'cleaning', part: 'filter-elements', finding: 'The element is loaded with solids.', step: 'Change the element and check the housing seal' },
  { id: 'clog', test: /blockage|clogging|lens fouled|sensor dirt/i, cause: 'trend', hours: 400, minutes: 20, lockout: true, work: 'cleaning', defect: { name: UNDERFILLED, rate: 0.02 }, finding: 'Dried product has built up in the opening.', step: 'Strip and clean the part and check it runs free' },
  { id: 'cavitation', test: /cavitation/i, cause: 'trend', hours: 3000, minutes: 45, lockout: true, work: 'cleaning', finding: 'The suction strainer is partly blocked, so the pump is short of suction pressure.', step: 'Clear the suction strainer and line and check the tank level' },
  { id: 'burst', test: /burst|rupture/i, cause: 'random', hours: 6000, minutes: 30, lockout: true, part: 'filter-elements', finding: 'The bag has split at its seam.', step: 'Change the bag and flush what passed it back to the vessel' },
  { id: 'torque', test: /chuck|clutch|torque/i, cause: 'trend', hours: 3000, minutes: 45, lockout: true, part: 'chuck-inserts', finding: 'The chuck inserts are polished smooth and slip on the cap.', step: 'Change the chuck inserts and check the torque of every head' },
  { id: 'drift', test: /drift|calibration|ageing|stiction|lighting|viscosity|reference image|orientation sensor|junction/i, cause: 'trend', hours: 2000, minutes: 20, lockout: false, work: 'calibration', finding: 'The reading has moved away from its reference.', step: 'Calibrate it against its reference and record the result' },
  { id: 'wear', test: /wear|worn/i, cause: 'trend', hours: 6000, minutes: 90, lockout: true, finding: 'The working faces are worn past their clearance.', step: 'Change the worn parts and check the clearances' },
  { id: 'failure', test: /failure|trips|loss|empty|low |cold|freezing|heating|heat tracing/i, cause: 'random', hours: 5000, minutes: 60, lockout: true, finding: 'The unit has stopped on its own protection.', step: 'Find what tripped it, put it right and reset it' },
  { id: 'upset', test: /./, cause: 'random', hours: 8000, minutes: 45, lockout: false, finding: 'The process left its range and the step stopped.', step: 'Bring the process back into range and check what let it leave' },
];

/** What each kind's estimate rests on, said once where a mode is shown. */
const kindBasis = (kind: Kind, trended: boolean): Basis => estimate(trended
  ? `Estimate: a life of ${kind.hours.toLocaleString('en')} running hours from healthy to its limit and ${kind.minutes} minutes to put right, set by the kind of failure; the levels are the data sheet's.`
  : `Estimate: a mean of ${kind.hours.toLocaleString('en')} running hours between failures and ${kind.minutes} minutes to put right, set by the kind of failure.`);

/** The spare parts store. Stock, reorder level and lead time are estimates for a plant with one line. */
export const spares: SpareDef[] = [
  { id: 'bearing-set', name: 'Bearing and seal set', stock: 2, reorderAt: 1, orderQuantity: 2, leadMinutes: 24 * 60 },
  { id: 'seal-kit', name: 'Seal kit', stock: 3, reorderAt: 1, orderQuantity: 4, leadMinutes: 8 * 60 },
  { id: 'filter-elements', name: 'Filter element', stock: 6, reorderAt: 2, orderQuantity: 12, leadMinutes: 4 * 60 },
  { id: 'suction-cups', name: 'Suction cup set', stock: 2, reorderAt: 1, orderQuantity: 4, leadMinutes: 4 * 60 },
  { id: 'chuck-inserts', name: 'Chuck insert set', stock: 1, reorderAt: 0, orderQuantity: 1, leadMinutes: 24 * 60 },
  { id: 'diaphragm-kit', name: 'Diaphragm kit', stock: 2, reorderAt: 1, orderQuantity: 2, leadMinutes: 8 * 60 },
  { id: 'uv-lamp', name: 'UV lamp', stock: 1, reorderAt: 0, orderQuantity: 1, leadMinutes: 48 * 60 },
  { id: 'oil-and-filters', name: 'Oil and filter set', stock: 2, reorderAt: 1, orderQuantity: 2, leadMinutes: 8 * 60 },
  { id: 'coder-core', name: 'Coder ink core', stock: 1, reorderAt: 0, orderQuantity: 1, leadMinutes: 48 * 60 },
].map(spare => ({ ...spare, basis: estimate('Estimate: stock, reorder level and lead time for a plant with one line and a supplier a day away.') }));

const slug = (text: string): string => text.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').split('-').slice(0, 5).join('-');

/** A number between 0 and 1 that is always the same for the same text: where a machine is in its life when the
 * shift starts, so the plant is the same plant on every run and no two machines are equally worn. */
function fraction(text: string): number {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return ((hash >>> 0) % 1000) / 1000;
}

const PRIORITY: Readonly<Record<NonNullable<SheetFailureMode['severity']>, AlarmPriority>> = { critical: 'high', degraded: 'medium', incipient: 'low' };

/** The pumps the pump sheet's modes name by type; a mode that names a type applies to that type only. */
const CENTRIFUGAL = ['p-113', 'p-114', 'p-131', 'p-206', 'p-501', 'p-502'];
const LOBE = ['p-101', 'p-111', 'p-112', 'p-312', 'p-322', 'p-361'];
/** The pumps of 7.5 kW, the ones "above 5 kW" whose bearings carry a temperature sensor. */
const ABOVE_5_KW = ['p-101', 'p-206', 'p-322', 'p-501'];

function appliesTo(mode: SheetFailureMode, equipment: string): boolean {
  if (!/^p-\d/.test(equipment)) return true;
  if (/lobe pumps/i.test(mode.name)) return LOBE.includes(equipment);
  if (/centrifugal pumps/i.test(mode.name)) return CENTRIFUGAL.includes(equipment);
  if (/above 5 kW/i.test(mode.name)) return ABOVE_5_KW.includes(equipment);
  return true;
}

/** The readings a shift is meant to show moving: each starts close to a level and moves fast enough to cross it
 * while the plant is watched. Everything else starts where its place in its life puts it and moves at its life's
 * pace, which a twelve-hour shift barely shows. Keyed by station, equipment and mode. */
const TODAY: Readonly<Record<string, { initial: number; perHour: number; why: string }>> = {
  'filler-feed/p-361/bearing-and-timing-gear-wear': { initial: 4.2, perHour: 1.5, why: 'a bearing in the last days of its life: it passes its warning after twelve minutes of running and its alarm three quarters of an hour on' },
  'transfer/f-331/bag-loading': { initial: 0.55, perHour: 0.2, why: 'a bag that has filtered many batches: each transfer of half an hour loads it by 0.1 bar' },
  'filler/filling-heads/nozzle-valve-seal-wear': { initial: 1.7, perHour: 0.12, why: 'nozzle seals near their 2,000 hours: the spread of fill weights widens through the shift' },
  'filler/capping-heads/chuck-insert-wear': { initial: 12.9, perHour: 0.08, why: 'chuck inserts near their 1.5 million caps: the application torque sinks toward its lower limit' },
  'water-treatment/ro-203/membrane-fouling-and-scaling': { initial: 90.6, perHour: 0.1, why: 'membranes due a cleaning: the permeate flow is a tenth down by mid-shift' },
  'palletiser/gripper/vacuum-loss': { initial: 25.6, perHour: 0.25, why: 'gripper cups near their 1,000 hours: the vacuum sinks toward 25%' },
  'coder/printhead/core-due': { initial: 12996, perHour: 1, why: 'the core counts its own hours and has 12,996 of its 14,000' },
};

/** The planned tasks a shift is meant to show falling due. Keyed by station, equipment and task; hours or cycles run
 * since the task was last done. */
const DUE_TODAY: Readonly<Record<string, { hours?: number; cycles?: number }>> = {
  'labeller/heads/calibrate-the-sensors': { hours: 498 },
  'filler/capping-heads/replace-the-chuck-inserts': { cycles: 1_470_000 },
};

interface Level { at?: number | { low: number; high: number } }
const numberOf = (level: Level | undefined, low: boolean): number | undefined =>
  (level === undefined || level.at === undefined ? undefined : typeof level.at === 'number' ? level.at : low ? level.at.low : level.at.high);

/** A sheet's reading as a signal: its warning, alarm and trip as the sheet gives them, a healthy value one and a half
 * alarm-steps before the warning, and where the sheet gives no trip a limit one alarm-step past the alarm. */
function signalOf(id: string, mode: SheetFailureMode, kind: Kind, key: string): SignalDef | null {
  const reading = mode.reading;
  if (!reading || kind.cause !== 'trend') return null;
  // A band is left on the side its failure moves to: low for a torque or a temperature that is lost.
  const low = reading.trouble === 'band' && /low|loss|cold/i.test(mode.name);
  const falls = reading.trouble === 'falls' || low;
  const warn = numberOf(reading.warning, low);
  const alarm = numberOf(reading.alarm, low);
  if (warn === undefined || (alarm !== undefined && alarm === warn)) return null;
  const toward = falls ? -1 : 1;
  const step = alarm === undefined ? Math.abs(warn) * 0.2 || 1 : Math.abs(alarm - warn);
  const trip = numberOf(reading.trip, low);
  const limit = trip !== undefined && trip !== alarm ? trip : (alarm ?? warn) + toward * step;
  const healthy = warn - toward * step * (falls ? 1 : 1.5);
  const start = !falls && warn > 0 ? Math.max(0, healthy) : healthy;
  const today = TODAY[key];
  const round = (value: number): number => Math.round(value * 1000) / 1000;
  return {
    id, name: reading.name.split(/[,;]/)[0], unit: reading.unit.split(';')[0], start: round(start), warn, ...(alarm === undefined ? {} : { alarm }), limit: round(limit),
    ...(falls ? { falls: true } : {}),
    // Where it stands today: its own story, or a place between healthy and nine tenths of the way to its warning.
    initial: today ? today.initial : round(start + (warn - start) * 0.9 * fraction(key)),
    risePerCycle: 0,
    risePerHour: today ? today.perHour : Math.abs(limit - start) / kind.hours,
    // The part a repair fits is new: it wears at its life's pace, not at the pace of the one the shift began with.
    ...(today ? { renewed: { risePerHour: Math.abs(limit - start) / kind.hours } } : {}),
    basis: today
      ? { ...(mode.basis ?? estimate()), text: `${mode.basis?.text ?? 'Levels from the data sheet.'} Today's value is chosen: ${today.why}.`, estimate: true }
      : mode.basis ?? estimate(),
  };
}

/** A mode's name without the list of machines it applies to, which the machine it is on already says. */
const nameOf = (mode: SheetFailureMode): string => mode.name.replace(/ on the (centrifugal|lobe) pumps.*$/, '').replace(/ on pumps above 5 kW$/, '');

function modeOf(mode: SheetFailureMode, key: string): { mode: FailureModeDef; signal: SignalDef | null; kind: Kind } {
  const kind = KINDS.find(candidate => candidate.test.test(mode.name))!;
  const id = slug(nameOf(mode));
  const signal = signalOf(id, mode, kind, key);
  const jam = kind.cause === 'jam';
  const stops = signal === null || mode.reading?.trip !== undefined;
  const steps = [signal && mode.reading?.action && kind.id !== 'jam' ? `${kind.step} (${mode.reading.action.replace(/\.$/, '')})` : kind.step];
  return {
    signal, kind,
    mode: {
      id, name: nameOf(mode),
      ...(signal ? { cause: 'wear' as const, signal: signal.id } : { cause: jam ? 'jam' as const : 'random' as const, mtbfHours: kind.hours }),
      effect: stops ? 'stop' : 'defects',
      ...(!stops && kind.defect ? { defectRate: kind.defect.rate, defect: kind.defect.name } : {}),
      priority: jam ? 'low' : mode.severity ? PRIORITY[mode.severity] : signal ? 'medium' : 'high',
      ...(mode.code ? { code: mode.code } : {}),
      finding: kind.finding,
      repair: {
        minutes: kind.minutes, by: jam ? 'operator' : 'maintenance', steps, lockout: kind.lockout,
        ...(kind.part ? { part: kind.part } : {}), ...(signal ? { resets: [signal.id] } : {}), ...(kind.work ? { kind: kind.work } : {}),
      },
      basis: kindBasis(kind, signal !== null),
    },
  };
}

const PART_OF_TASK: ReadonlyArray<[RegExp, string]> = [
  [/diaphragm/i, 'diaphragm-kit'], [/lamp/i, 'uv-lamp'], [/oil|coolant/i, 'oil-and-filters'], [/bearing/i, 'bearing-set'], [/nozzle seal/i, 'seal-kit'],
  [/chuck/i, 'chuck-inserts'], [/cups/i, 'suction-cups'], [/core/i, 'coder-core'], [/filter/i, 'filter-elements'],
];

/** A sheet's maintenance task as planned work the engine counts toward: only a technician's task with an interval
 * in running hours or cycles. A task by the calendar, by the operator or by the machine itself stays on the sheet. */
function taskOf(task: SheetTask, key: string): PlannedTaskDef | null {
  if (!task.by.includes('maintenance') || (!task.every.hours && !task.every.cycles)) return null;
  const id = slug(task.task);
  const every = task.every.cycles ? { cycles: task.every.cycles } : { hours: task.every.hours };
  const interval = task.every.cycles ?? task.every.hours!;
  const done = DUE_TODAY[`${key}/${id}`] ?? (task.every.cycles
    ? { cycles: Math.round(interval * (0.1 + 0.7 * fraction(`${key}/${id}`))) }
    : { hours: Math.round(interval * (0.1 + 0.7 * fraction(`${key}/${id}`))) });
  const calibration = /calibrate|audit|check/i.test(task.task);
  const part = PART_OF_TASK.find(([test]) => test.test(task.task))?.[1];
  return {
    id, name: task.task, ...(calibration ? { kind: 'calibration' as const } : {}), every, done,
    minutes: calibration ? 20 : /oil|coolant|bearing|reducer/i.test(task.task) ? 60 : 30,
    steps: [task.task], lockout: !calibration, ...(part ? { part } : {}), basis: task.basis,
  };
}

/** The tags a sheet's task names, as equipment or station hints: "Change the suction cups of CE-410 and PK-411". */
const tagsIn = (text: string): string[] => (text.match(/[A-Z]{2,3}-\d{3}/g) ?? []).map(tag => tag.toLowerCase());

interface Host { station: StationDef; equipment?: string }

const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^a-zà-ü0-9]+/).filter(word => word.length >= 4).map(word => word.replace(/s$/, ''));

/** The piece of a station's equipment a sheet's line is about, when the sheet is for the whole station: the one whose
 * name shares the most words with it ("Jacket fouling" is the cooling jacket's), and the station's first otherwise. */
function equipmentFor(station: StationDef, text: string): string {
  const words = wordsOf(text);
  let best = station.equipment[0].id;
  let most = 0;
  for (const item of station.equipment) {
    const shared = wordsOf(item.name).filter(word => words.includes(word)).length;
    if (shared > most) [best, most] = [item.id, shared];
  }
  return best;
}

/** Where a sheet's machine is among the stations: the equipment it names, a station it names whole, or, for a tank
 * or a conveyor, a piece of equipment of its own on the station that draws from it. */
function hostsOf(sheet: DataSheet, stations: StationDef[]): { hosts: Host[]; added: Array<{ station: string; equipment: EquipmentDef }> } {
  const hosts: Host[] = [];
  const added: Array<{ station: string; equipment: EquipmentDef }> = [];
  for (const place of sheet.at) {
    if ('station' in place) hosts.push({ station: stations.find(candidate => candidate.id === place.station)!, equipment: place.equipment });
  }
  if (hosts.length) return { hosts, added };
  const id = slug(sheet.tag);
  for (const place of sheet.at) {
    if (!('buffer' in place)) continue;
    const taker = stations.find(candidate => candidate.inputs.some(input => input.buffer === place.buffer));
    if (!taker || hosts.some(host => host.station === taker)) continue;
    hosts.push({ station: taker, equipment: id });
    added.push({ station: taker.id, equipment: { id, name: `${sheet.tag} ${sheet.name.toLowerCase()}`, kind: 'vessel', does: sheet.purpose, failureModes: [] } });
  }
  return { hosts, added };
}

/** The hosts a line of a sheet shared by several stations is about: "Film breaks" on the sheet of the wrapper and the
 * pallet labeller is the wrapper's, whose film carriage it names. A line that names none of them is every host's.
 * Hosts that are single pieces of equipment each keep every line, but for two instruments on one sheet. */
function namedHosts(hosts: Host[], text: string): Host[] {
  if (hosts.length < 2) return hosts;
  if (hosts.some(host => host.equipment)) return instrumentHosts(hosts, text);
  const words = wordsOf(text);
  const score = (host: Host): number => {
    const names = wordsOf([host.station.name, ...host.station.equipment.map(item => item.name)].join(' '));
    return words.filter(word => names.some(other => word.startsWith(other) || other.startsWith(word))).length;
  };
  const most = Math.max(...hosts.map(score));
  return most === 0 ? hosts : hosts.filter(host => score(host) === most);
}

/** One sheet for two instruments of one station, the viscometer and the pH probe: a line is the instrument's whose
 * name it shares a word with, short words too ("pH"), and both instruments' when it names neither. */
function instrumentHosts(hosts: Host[], text: string): Host[] {
  const together = hosts.every(host => host.equipment && host.station === hosts[0].station
    && host.station.equipment.find(item => item.id === host.equipment)?.kind === 'sensor');
  if (!together) return hosts;
  const tokens = (words: string): string[] => words.toLowerCase().split(/[^a-zà-ü]+/).filter(word => word.length >= 2);
  const line = tokens(text);
  const score = (host: Host): number => tokens(host.station.equipment.find(item => item.id === host.equipment)!.name).filter(word => line.includes(word)).length;
  const most = Math.max(...hosts.map(score));
  return most === 0 ? hosts : hosts.filter(host => score(host) === most);
}

const plain = (name: string): string => name.toLowerCase().replace(/^(high-pressure )?pump /, '');

/** Gives each station's equipment the failure modes, readings and planned tasks of its machine's data sheet. */
export function withFailures(stations: StationDef[], machines: DataSheet[]): StationDef[] {
  const equipment = new Map<string, EquipmentDef>();
  const order = new Map<string, string[]>();
  /** The spare each trended mode's repair takes, so the planned task that renews that part resets its reading. */
  const partOf = new Map<string, string>();
  for (const station of stations) {
    order.set(station.id, station.equipment.map(item => item.id));
    for (const item of station.equipment) equipment.set(`${station.id}/${item.id}`, { ...item, failureModes: [], signals: [], tasks: [] });
  }
  for (const sheet of machines) {
    const { hosts, added } = hostsOf(sheet, stations);
    for (const { station, equipment: item } of added) {
      equipment.set(`${station}/${item.id}`, { ...item, signals: [], tasks: [] });
      order.get(station)!.push(item.id);
    }
    const ownTank = added.length > 0;
    for (const host of hosts) {
      for (const sheetMode of sheet.failureModes) {
        // A line that points at another sheet is not a mode, and a tank's pump has its own sheet.
        if (/as listed for/i.test(sheetMode.name) || (ownTank && /^pump /i.test(sheetMode.name))) continue;
        if (!namedHosts(hosts, sheetMode.name).includes(host)) continue;
        const id = host.equipment ?? equipmentFor(host.station, sheetMode.name);
        if (!appliesTo(sheetMode, id)) continue;
        const at = `${host.station.id}/${id}`;
        const target = equipment.get(at)!;
        const { mode, signal, kind } = modeOf(sheetMode, `${at}/${slug(nameOf(sheetMode))}`);
        // Two sheets can list one failure of one machine: the unloading station's pump is also on the pumps' sheet.
        const same = target.failureModes.some(existing => existing.id === mode.id || plain(existing.name).includes(plain(mode.name)) || plain(mode.name).includes(plain(existing.name)))
          || (signal !== null && target.signals!.some(candidate => candidate.name === signal.name));
        if (same) continue;
        target.failureModes.push(mode);
        if (signal) {
          target.signals!.push(signal);
          if (kind.part) partOf.set(`${at}/${signal.id}`, kind.part);
        }
      }
      for (const sheetTask of sheet.maintenance) {
        const named = tagsIn(sheetTask.task);
        if (named.length && !named.some(tag => host.station.name.toLowerCase().includes(tag))) continue;
        const id = host.equipment ?? equipmentFor(host.station, sheetTask.task);
        const at = `${host.station.id}/${id}`;
        const target = equipment.get(at)!;
        const task = taskOf(sheetTask, at);
        if (!task || target.tasks!.some(existing => existing.id === task.id)) continue;
        const resets = task.part ? target.signals!.filter(signal => partOf.get(`${at}/${signal.id}`) === task.part).map(signal => signal.id) : [];
        target.tasks!.push(resets.length ? { ...task, resets } : task);
      }
    }
  }
  return stations.map(station => ({ ...station, equipment: order.get(station.id)!.map(id => equipment.get(`${station.id}/${id}`)!) }));
}

const PACKAGING = ['unscrambler', 'rinser', 'filler', 'labeller', 'coder', 'checkweigher', 'vision', 'case-erector', 'case-packer', 'case-sealer', 'palletiser', 'wrapper', 'pallet-labeller'];

/** What reaches the plant from outside its machines: the failure modes of the electrical supply and the control
 * system, which the simulation runs as no station. Each stops the drives it reaches; nothing is broken, and an
 * operator restarts each station. */
export const disturbances: DisturbanceDef[] = [
  {
    id: 'voltage-dip', name: 'Voltage dip', everyHours: 300, priority: 'medium', says: 'its drive tripped on undervoltage during a dip in the supply',
    stations: [...PACKAGING, 'filler-feed', 'water-loop', 'compressor', 'chiller'],
    basis: citeEstimate('pge-vfd', 'Variable speed drives trip on a sag below about 70 to 85% of nominal for a few cycles; a dip that deep about once a fortnight is an estimate.'),
  },
  {
    id: 'breaker-trip', name: 'Breaker trip on the utilities board', everyHours: 4000, priority: 'high', says: 'the breaker that feeds it opened',
    stations: ['compressor', 'chiller', 'hot-water-generator'],
    basis: estimate('Estimate: a nuisance trip of one distribution breaker about twice a year.'),
  },
  {
    id: 'network-loss', name: 'Network loss to the packaging rack', everyHours: 6000, priority: 'high', says: 'its remote rack lost the controller and put its outputs in their safe state',
    stations: PACKAGING,
    basis: estimate('Estimate: one loss of a remote rack in six thousand hours.'),
  },
  {
    id: 'controller-supply', name: 'Controller power supply failure', everyHours: 40000, priority: 'high', says: 'the batch controller lost its supply and held every phase',
    stations: ['reactor', 'mixer', 'transfer', 'cip', 'brine'],
    basis: estimate('Estimate: a redundant supply fails over in all but one case in forty thousand hours.'),
  },
];

/** More than ten alarms in ten minutes is a flood for one operator (ISA-18.2); it is over when the ten minutes hold
 * fewer than five. A high alarm, the plant's highest until the safety step adds critical ones, is answered, not shelved. */
export const alarmRules: AlarmRules = {
  floodCount: 10, floodSeconds: 600, floodEndCount: 5, shelveMaxMinutes: 120, neverShelve: ['critical', 'high'],
  basis: citeEstimate('isa182', 'ISA-18.2 counts more than 10 alarms in 10 minutes for one operator as a flood and asks that a shelved alarm carry a reason and come back by itself; the two-hour limit and the end of a flood below five are the plant\'s own.'),
};

/** Lockout is proved before anyone reaches in (OSHA 29 CFR 1910.147(d)(6)), the cause is found before the part is
 * changed, and the operator who runs the machine takes it back. */
export const repairChecks: RepairChecks = { zeroEnergy: true, findCause: true, signOff: true };
export const repairChecksBasis: Basis = cite('osha147', 'OSHA 29 CFR 1910.147(d)(6): before starting work on a locked-out machine, verify that it is isolated and de-energised.');
