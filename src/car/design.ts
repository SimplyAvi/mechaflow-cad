/* A car designed in full is data (data/cars/<id>.json): what the car and its engine are, why each call was made, and
 * every part it is built from. This reads it strictly, so a part cannot be listed without saying what it is made of,
 * how it is made and where it goes, and works out the figures that follow from it rather than storing them. */

import mf1Data from '../../data/cars/mf1.json';

export type PartSource = 'make' | 'buy';
export type ControlKind = 'driver' | 'service';
export type WarningColor = 'red' | 'amber' | 'white';

export interface CarPart {
  id: string;
  /** The part number a plant and its suppliers would use. */
  number: string;
  name: string;
  system: string;
  assembly: string;
  quantity: number;
  unitMassKg: number;
  material: string;
  /** How it is made, in order. A bought part's process is its supplier's. */
  process: string[];
  source: PartSource;
  /** How it is fixed to what it goes on. */
  join: string;
  role: string;
  /** A part the driver or a technician works. */
  control: ControlKind | null;
  /** The warning lights this part's signal can turn on. */
  feeds: string[];
}

export interface CarSystem { id: string; number: string; name: string; role: string }
export interface CarAssembly { id: string; system: string; name: string }
export interface Named { id: string; name: string }
export interface CarProcess extends Named { kind: string }
export interface CarWarning { id: string; name: string; color: WarningColor; meaning: string; driverAction: string }
export interface Decision { id: string; topic: string; choice: string; alternatives: string[]; why: string }

export interface ValveTiming {
  intakeOpensBeforeTdcDeg: number;
  intakeClosesAfterBdcDeg: number;
  exhaustOpensBeforeBdcDeg: number;
  exhaustClosesAfterTdcDeg: number;
}

export interface EngineSpec {
  code: string;
  name: string;
  type: string;
  cylinders: number;
  arrangement: string;
  boreMm: number;
  strokeMm: number;
  connectingRodMm: number;
  compressionRatio: number;
  firingOrder: number[];
  valvesPerCylinder: number;
  camshafts: string;
  intakeValveMm: number;
  exhaustValveMm: number;
  intakeLiftMm: number;
  exhaustLiftMm: number;
  /** At the camshaft phasers' rest position. */
  valveTiming: ValveTiming;
  camPhasingDeg: { intakeAdvance: number; exhaustRetard: number };
  /** One intake runner, from the manifold's plenum to the valves: its length and inner diameter set where the torque peaks. */
  intakeRunnerLengthMm: number;
  intakeRunnerDiameterMm: number;
  throttleBoreMm: number;
  idleRpm: number;
  redlineRpm: number;
  fuelCutRpm: number;
  injection: string;
  ignition: string;
  emissionsControl: string;
  oilL: number;
  coolantL: number;
  /** `carbonMassShare` is the share of the fuel's mass that is carbon, which leaves the exhaust as carbon dioxide. */
  fuel: { name: string; lowerHeatingValueMjKg: number; densityKgL: number; stoichiometricAirFuel: number; carbonMassShare: number };
  /** What the engine was laid out to reach, set before it was simulated: the simulated figures are shown beside these. */
  targets: { torqueNm: number; torqueRpm: number; powerKw: number; powerRpm: number; brakeEfficiency: number };
}

/** The zones of the body the drag rating method reads, from the nose back, then the two it adds for the whole surface and
 * for the air let through the car. */
export const bodyZones = ['frontPlan', 'frontElevation', 'scuttle', 'windscreenPlan', 'windscreenPeak', 'roofPlan', 'rearEnd', 'rearQuarters',
  'underbody', 'surface', 'coolingAir'] as const;
export type BodyZoneId = typeof bodyZones[number];

/** How the body is shaped where the air meets it, in the terms of the drag rating method docs/car-figures.md names. */
export interface AeroSpec {
  /** The form the body has in each zone, and the rating the method gives that form: a higher rating is more drag. */
  zones: Record<BodyZoneId, { form: string; rating: number }>;
  /** How the body covers a wheel, and the constant the method gives that cover. */
  wheels: { form: string; constant: number };
  liftCoefficient: number;
  /** How far the roof spoiler's trailing edge is tilted up from the line of the roof. */
  spoilerPitchDeg: number;
}

/** The roof spoiler angles the study behind its drag covers with figures it states in words. */
export const spoilerPitch = { leastDeg: 0, mostDeg: 15 };

export interface CarSpec {
  bodyStyle: string;
  seats: number;
  layout: string;
  lengthMm: number;
  widthMm: number;
  heightMm: number;
  wheelbaseMm: number;
  /** From the front of the car to the front wheels' center; the rear overhang is what the length leaves. */
  frontOverhangMm: number;
  frontTrackMm: number;
  rearTrackMm: number;
  groundClearanceMm: number;
  frontalAreaM2: number;
  dragCoefficientTarget: number;
  aero: AeroSpec;
  massBudgetKg: number;
  /** Share of the curb mass on the front wheels. */
  frontAxleShare: number;
  centerOfGravityHeightMm: number;
  fuelTankL: number;
  tire: { size: string; rollingRadiusMm: number; rollingResistance: number };
  brakes: { frontDiscMm: number; frontDiscThicknessMm: number; rearDiscMm: number; rearDiscThicknessMm: number };
}

export interface DrivetrainSpec {
  gearbox: string;
  /** First gear first. */
  gearRatios: number[];
  reverseRatio: number;
  finalDrive: number;
  clutch: string;
  drivenWheels: string;
}

export const serviceActions = ['replace', 'inspect'] as const;
export type ServiceAction = typeof serviceActions[number];

/** When a service task falls due: every so many kilometers or months, whichever comes first, from a first time that may
 * be later. A task the maker gives by distance alone has no months. */
export interface ServiceTask {
  action: ServiceAction;
  everyKm: number;
  everyMonths: number | null;
  firstKm: number | null;
  firstMonths: number | null;
}

/** A line of the maintenance schedule: what is serviced, the parts it is done to, and when. No task is the maker's
 * "no check, no service required". */
export interface ServiceItem { id: string; name: string; parts: string[]; tasks: ServiceTask[] }

/** The maintenance schedule, and the maker's schedule it was taken from. */
export interface Maintenance { basis: string; items: ServiceItem[] }

export interface CarDesign {
  id: string;
  name: string;
  title: string;
  version: number;
  summary: string;
  car: CarSpec;
  engine: EngineSpec;
  drivetrain: DrivetrainSpec;
  decisions: Decision[];
  systems: CarSystem[];
  assemblies: CarAssembly[];
  materials: Named[];
  processes: CarProcess[];
  warnings: CarWarning[];
  parts: CarPart[];
  maintenance: Maintenance;
}

type Json = Record<string, unknown>;
const fail = (message: string): never => { throw Error(`Car design: ${message}`); };

function record(value: unknown, where: string, required: string[], optional: string[] = []): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail(`${where} must be an object.`);
  const keys = Object.keys(value);
  const unknown = keys.filter(key => !required.includes(key) && !optional.includes(key));
  if (unknown.length) fail(`${where} has unknown field ${unknown.join(', ')}.`);
  const missing = required.filter(key => !keys.includes(key));
  if (missing.length) fail(`${where} is missing ${missing.join(', ')}.`);
  return value as Json;
}
const list = (value: unknown, where: string): unknown[] => Array.isArray(value) ? value : fail(`${where} must be a list.`);
const text = (value: unknown, where: string): string =>
  typeof value === 'string' && value.trim() ? value : fail(`${where} must be text.`);
const texts = (value: unknown, where: string): string[] => list(value, where).map(item => text(item, where));
const positive = (value: unknown, where: string): number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fail(`${where} must be a positive number.`);
const whole = (value: unknown, where: string): number =>
  Number.isInteger(value) && (value as number) > 0 ? value as number : fail(`${where} must be a whole number above zero.`);
const oneOf = <T extends string>(value: unknown, allowed: readonly T[], where: string): T =>
  allowed.includes(value as T) ? value as T : fail(`${where} must be one of ${allowed.join(', ')}.`);
function distinct(values: string[], where: string): void {
  const repeated = values.find((value, i) => values.indexOf(value) !== i);
  if (repeated !== undefined) fail(`${where} repeats ${repeated}.`);
}
function figures<T>(value: unknown, where: string, numbers: string[], words: string[] = []): T {
  const spec = record(value, where, [...numbers, ...words]);
  numbers.forEach(key => positive(spec[key], `${where} ${key}`));
  words.forEach(key => text(spec[key], `${where} ${key}`));
  return spec as T;
}

function parseEngine(value: unknown): EngineSpec {
  const numbers = ['cylinders', 'boreMm', 'strokeMm', 'connectingRodMm', 'compressionRatio', 'valvesPerCylinder', 'intakeValveMm', 'exhaustValveMm',
    'intakeLiftMm', 'exhaustLiftMm', 'intakeRunnerLengthMm', 'intakeRunnerDiameterMm', 'throttleBoreMm', 'idleRpm', 'redlineRpm', 'fuelCutRpm', 'oilL', 'coolantL'];
  const words = ['code', 'name', 'type', 'arrangement', 'camshafts', 'injection', 'ignition', 'emissionsControl'];
  const spec = record(value, 'engine', [...numbers, ...words, 'firingOrder', 'valveTiming', 'camPhasingDeg', 'fuel', 'targets']);
  numbers.forEach(key => positive(spec[key], `engine ${key}`));
  words.forEach(key => text(spec[key], `engine ${key}`));
  const cylinders = whole(spec.cylinders, 'engine cylinders');
  const order = list(spec.firingOrder, 'engine firingOrder').map(item => whole(item, 'engine firingOrder'));
  if (order.length !== cylinders || [...order].sort((a, b) => a - b).some((item, i) => item !== i + 1)) {
    fail('engine firingOrder must name each cylinder once.');
  }
  if (positive(spec.connectingRodMm, 'engine connectingRodMm') <= positive(spec.strokeMm, 'engine strokeMm') / 2) {
    fail('engine connectingRodMm must be longer than the crank throw.');
  }
  if (positive(spec.compressionRatio, 'engine compressionRatio') <= 1) fail('engine compressionRatio must be above 1.');
  if (!(positive(spec.idleRpm, 'engine idleRpm') < positive(spec.redlineRpm, 'engine redlineRpm')
    && positive(spec.redlineRpm, 'engine redlineRpm') <= positive(spec.fuelCutRpm, 'engine fuelCutRpm'))) {
    fail('engine idle, redline and fuel cut must rise in that order.');
  }
  const timing = record(spec.valveTiming, 'engine valveTiming', ['intakeOpensBeforeTdcDeg', 'intakeClosesAfterBdcDeg', 'exhaustOpensBeforeBdcDeg', 'exhaustClosesAfterTdcDeg']);
  Object.entries(timing).forEach(([key, angle]) => {
    if (typeof angle !== 'number' || !Number.isFinite(angle) || Math.abs(angle) >= 90) fail(`engine valveTiming ${key} must be an angle under 90 degrees.`);
  });
  const fuel = figures<EngineSpec['fuel']>(spec.fuel, 'engine fuel', ['lowerHeatingValueMjKg', 'densityKgL', 'stoichiometricAirFuel', 'carbonMassShare'], ['name']);
  if (fuel.carbonMassShare >= 1) fail('engine fuel carbonMassShare must be a share under 1.');
  return {
    ...(spec as unknown as EngineSpec),
    firingOrder: order,
    camPhasingDeg: figures(spec.camPhasingDeg, 'engine camPhasingDeg', ['intakeAdvance', 'exhaustRetard']),
    fuel,
    targets: figures(spec.targets, 'engine targets', ['torqueNm', 'torqueRpm', 'powerKw', 'powerRpm', 'brakeEfficiency']),
  };
}

/** A tire size as its sidewall gives it, "205/55 R16": the tread's width, and the diameter the rim and two sidewalls make. */
export function tireSize(size: string): { widthMm: number; diameterMm: number } {
  const read = /^(\d{3})\/(\d{2}) R(\d{2})\b/.exec(size);
  if (!read) return fail(`tire size ${size} must read like 205/55 R16.`);
  const widthMm = Number(read[1]);
  return { widthMm, diameterMm: Number(read[3]) * 25.4 + 2 * widthMm * Number(read[2]) / 100 };
}

function parseAero(value: unknown): AeroSpec {
  const spec = record(value, 'car aero', ['zones', 'wheels', 'liftCoefficient', 'spoilerPitchDeg']);
  const zones = record(spec.zones, 'car aero zones', [...bodyZones]);
  for (const zone of bodyZones) {
    const { rating } = record(zones[zone], `car aero zones ${zone}`, ['form', 'rating']);
    text((zones[zone] as Json).form, `car aero zones ${zone} form`);
    if (!Number.isInteger(rating) || (rating as number) < 0 || (rating as number) > 9) fail(`car aero zones ${zone} rating must be a whole number from 0 to 9.`);
  }
  return {
    zones: zones as AeroSpec['zones'],
    wheels: figures(spec.wheels, 'car aero wheels', ['constant'], ['form']),
    liftCoefficient: typeof spec.liftCoefficient === 'number' && Number.isFinite(spec.liftCoefficient) ? spec.liftCoefficient : fail('car aero liftCoefficient must be a number.'),
    spoilerPitchDeg: typeof spec.spoilerPitchDeg === 'number' && spec.spoilerPitchDeg >= spoilerPitch.leastDeg && spec.spoilerPitchDeg <= spoilerPitch.mostDeg
      ? spec.spoilerPitchDeg : fail(`car aero spoilerPitchDeg must be a number from ${spoilerPitch.leastDeg} to ${spoilerPitch.mostDeg}.`),
  };
}

function parseCar(value: unknown): CarSpec {
  const numbers = ['seats', 'lengthMm', 'widthMm', 'heightMm', 'wheelbaseMm', 'frontOverhangMm', 'frontTrackMm', 'rearTrackMm', 'groundClearanceMm',
    'frontalAreaM2', 'dragCoefficientTarget', 'massBudgetKg', 'frontAxleShare', 'centerOfGravityHeightMm', 'fuelTankL'];
  const spec = record(value, 'car', [...numbers, 'bodyStyle', 'layout', 'aero', 'tire', 'brakes']);
  numbers.forEach(key => positive(spec[key], `car ${key}`));
  text(spec.bodyStyle, 'car bodyStyle');
  text(spec.layout, 'car layout');
  if ((spec.frontAxleShare as number) >= 1) fail('car frontAxleShare must be a share under 1.');
  if ((spec.frontOverhangMm as number) + (spec.wheelbaseMm as number) >= (spec.lengthMm as number)) fail('car frontOverhangMm and wheelbaseMm must leave a rear overhang within lengthMm.');
  const tire = figures<CarSpec['tire']>(spec.tire, 'car tire', ['rollingRadiusMm', 'rollingResistance'], ['size']);
  tireSize(tire.size);
  return {
    ...(spec as unknown as CarSpec),
    aero: parseAero(spec.aero),
    tire,
    brakes: figures(spec.brakes, 'car brakes', ['frontDiscMm', 'frontDiscThicknessMm', 'rearDiscMm', 'rearDiscThicknessMm']),
  };
}

function parseDrivetrain(value: unknown): DrivetrainSpec {
  const spec = record(value, 'drivetrain', ['gearbox', 'gearRatios', 'reverseRatio', 'finalDrive', 'clutch', 'drivenWheels']);
  const ratios = list(spec.gearRatios, 'drivetrain gearRatios').map(item => positive(item, 'drivetrain gearRatios'));
  if (!ratios.length || ratios.some((ratio, i) => i > 0 && ratio >= ratios[i - 1])) fail('drivetrain gearRatios must fall from first gear up.');
  return {
    gearbox: text(spec.gearbox, 'drivetrain gearbox'), gearRatios: ratios, reverseRatio: positive(spec.reverseRatio, 'drivetrain reverseRatio'),
    finalDrive: positive(spec.finalDrive, 'drivetrain finalDrive'), clutch: text(spec.clutch, 'drivetrain clutch'), drivenWheels: text(spec.drivenWheels, 'drivetrain drivenWheels'),
  };
}

function parseMaintenance(value: unknown, partIds: readonly string[]): Maintenance {
  const spec = record(value, 'maintenance', ['basis', 'items']);
  const items = list(spec.items, 'maintenance items').map((raw): ServiceItem => {
    const item = record(raw, 'maintenance item', ['id', 'name', 'parts', 'tasks']);
    const at = `maintenance item ${text(item.id, 'maintenance item id')}`;
    const parts = texts(item.parts, `${at} parts`).map(id => partIds.includes(id) ? id : fail(`${at} names the unknown part ${id}.`));
    if (!parts.length) fail(`${at} must name the parts it services.`);
    const tasks = list(item.tasks, `${at} tasks`).map((entry): ServiceTask => {
      const task = record(entry, `${at} task`, ['action', 'everyKm'], ['everyMonths', 'firstKm', 'firstMonths']);
      const maybe = (key: string): number | null => task[key] === undefined ? null : whole(task[key], `${at} ${key}`);
      const parsed: ServiceTask = {
        action: oneOf(task.action, serviceActions, `${at} action`), everyKm: whole(task.everyKm, `${at} everyKm`),
        everyMonths: maybe('everyMonths'), firstKm: maybe('firstKm'), firstMonths: maybe('firstMonths'),
      };
      if (parsed.firstMonths !== null && parsed.everyMonths === null) fail(`${at} gives a first time in months but no months between.`);
      return parsed;
    });
    distinct(tasks.map(task => task.action), `${at} tasks`);
    return { id: String(item.id), name: text(item.name, `${at} name`), parts, tasks };
  });
  distinct(items.map(item => item.id), 'maintenance items');
  return { basis: text(spec.basis, 'maintenance basis'), items };
}

export function parseCarDesign(raw: unknown): CarDesign {
  const root = record(raw, 'the file', ['id', 'name', 'title', 'version', 'summary', 'car', 'engine', 'drivetrain', 'decisions', 'systems', 'assemblies',
    'materials', 'processes', 'warnings', 'parts', 'maintenance']);
  const named = (value: unknown, where: string, extra: string[] = []): Json[] => {
    const items = list(value, where).map(item => {
      const entry = record(item, where, ['id', ...extra]);
      text(entry.id, `${where} id`);
      return entry;
    });
    distinct(items.map(item => String(item.id)), where);
    return items;
  };

  const systems = named(root.systems, 'systems', ['number', 'name', 'role']).map((item): CarSystem => ({
    id: String(item.id), number: text(item.number, 'system number'), name: text(item.name, 'system name'), role: text(item.role, 'system role'),
  }));
  const systemIds = systems.map(item => item.id);
  const assemblies = named(root.assemblies, 'assemblies', ['system', 'name']).map((item): CarAssembly => ({
    id: String(item.id), system: oneOf(item.system, systemIds, `assembly ${String(item.id)} system`), name: text(item.name, 'assembly name'),
  }));
  const materials = named(root.materials, 'materials', ['name']).map((item): Named => ({ id: String(item.id), name: text(item.name, 'material name') }));
  const processes = named(root.processes, 'processes', ['name', 'kind']).map((item): CarProcess => ({
    id: String(item.id), name: text(item.name, 'process name'), kind: text(item.kind, 'process kind'),
  }));
  const warnings = named(root.warnings, 'warnings', ['name', 'color', 'meaning', 'driverAction']).map((item): CarWarning => ({
    id: String(item.id), name: text(item.name, 'warning name'), color: oneOf(item.color, ['red', 'amber', 'white'] as const, `warning ${String(item.id)} color`),
    meaning: text(item.meaning, 'warning meaning'), driverAction: text(item.driverAction, 'warning driverAction'),
  }));
  const decisions = named(root.decisions, 'decisions', ['topic', 'choice', 'alternatives', 'why']).map((item): Decision => ({
    id: String(item.id), topic: text(item.topic, 'decision topic'), choice: text(item.choice, 'decision choice'),
    alternatives: texts(item.alternatives, 'decision alternatives'), why: text(item.why, 'decision why'),
  }));

  const ids = { material: materials.map(item => item.id), process: processes.map(item => item.id), warning: warnings.map(item => item.id) };
  const parts = list(root.parts, 'parts').map((item): CarPart => {
    const part = record(item, 'part', ['id', 'number', 'name', 'system', 'assembly', 'quantity', 'unitMassKg', 'material', 'process', 'source', 'join', 'role'], ['control', 'feeds']);
    const at = `part ${text(part.id, 'part id')}`;
    const system = oneOf(part.system, systemIds, `${at} system`);
    const assembly = assemblies.find(entry => entry.id === part.assembly) ?? fail(`${at} names the unknown assembly ${String(part.assembly)}.`);
    if (assembly.system !== system) fail(`${at} is in ${system} but its assembly ${assembly.id} is in ${assembly.system}.`);
    const process = texts(part.process, `${at} process`).map(step => oneOf(step, ids.process, `${at} process`));
    if (!process.length) fail(`${at} must say how it is made.`);
    return {
      id: String(part.id), number: text(part.number, `${at} number`), name: text(part.name, `${at} name`), system, assembly: assembly.id,
      quantity: whole(part.quantity, `${at} quantity`), unitMassKg: positive(part.unitMassKg, `${at} unitMassKg`),
      material: oneOf(part.material, ids.material, `${at} material`), process, source: oneOf(part.source, ['make', 'buy'] as const, `${at} source`),
      join: text(part.join, `${at} join`), role: text(part.role, `${at} role`),
      control: part.control === undefined ? null : oneOf(part.control, ['driver', 'service'] as const, `${at} control`),
      feeds: part.feeds === undefined ? [] : texts(part.feeds, `${at} feeds`).map(id => oneOf(id, ids.warning, `${at} feeds`)),
    };
  });
  distinct(parts.map(part => part.id), 'parts');
  distinct(parts.map(part => part.number), 'part numbers');
  const unused = [
    ...systems.filter(system => !parts.some(part => part.system === system.id)).map(system => `system ${system.id}`),
    ...assemblies.filter(assembly => !parts.some(part => part.assembly === assembly.id)).map(assembly => `assembly ${assembly.id}`),
    ...warnings.filter(warning => !parts.some(part => part.feeds.includes(warning.id))).map(warning => `warning ${warning.id}`),
  ];
  // An empty group or a warning nothing can raise would show on screen as if the design held it.
  if (unused.length) fail(`nothing in the parts list uses ${unused.join(', ')}.`);

  return {
    id: text(root.id, 'id'), name: text(root.name, 'name'), title: text(root.title, 'title'), version: whole(root.version, 'version'),
    summary: text(root.summary, 'summary'), car: parseCar(root.car), engine: parseEngine(root.engine), drivetrain: parseDrivetrain(root.drivetrain),
    decisions, systems, assemblies, materials, processes, warnings, parts, maintenance: parseMaintenance(root.maintenance, parts.map(part => part.id)),
  };
}

export const mf1: CarDesign = parseCarDesign(mf1Data);

/** Mass of one line of the list: every piece of it. */
export const lineMassKg = (part: CarPart): number => part.quantity * part.unitMassKg;

/** What the listed parts weigh together. With the fluids and a full tank in the list, for a whole car this is its curb mass. */
export const massKg = (parts: readonly CarPart[]): number => parts.reduce((sum, part) => sum + lineMassKg(part), 0);

export const pieces = (parts: readonly CarPart[]): number => parts.reduce((sum, part) => sum + part.quantity, 0);

export const partsOf = (design: CarDesign, system: string): CarPart[] => design.parts.filter(part => part.system === system);

export interface EngineGeometry {
  /** Swept by one piston, in cubic millimeters. */
  sweptPerCylinderMm3: number;
  displacementCc: number;
  /** Left above one piston at top dead center. */
  clearancePerCylinderCc: number;
  crankThrowMm: number;
  /** Connecting rod length over crank throw. */
  rodRatio: number;
  strokeToBore: number;
  /** Mean piston speed at the redline, in meters a second. */
  pistonSpeedAtRedlineMs: number;
  intakeDurationDeg: number;
  exhaustDurationDeg: number;
  /** Crank angle with both valves open round top dead center. */
  overlapDeg: number;
}

export function engineGeometry(engine: EngineSpec): EngineGeometry {
  const swept = Math.PI / 4 * engine.boreMm ** 2 * engine.strokeMm;
  const timing = engine.valveTiming;
  return {
    sweptPerCylinderMm3: swept,
    displacementCc: swept * engine.cylinders / 1000,
    clearancePerCylinderCc: swept / (engine.compressionRatio - 1) / 1000,
    crankThrowMm: engine.strokeMm / 2,
    rodRatio: engine.connectingRodMm / (engine.strokeMm / 2),
    strokeToBore: engine.strokeMm / engine.boreMm,
    // Two strokes a revolution.
    pistonSpeedAtRedlineMs: 2 * engine.strokeMm / 1000 * engine.redlineRpm / 60,
    intakeDurationDeg: timing.intakeOpensBeforeTdcDeg + 180 + timing.intakeClosesAfterBdcDeg,
    exhaustDurationDeg: timing.exhaustOpensBeforeBdcDeg + 180 + timing.exhaustClosesAfterTdcDeg,
    overlapDeg: timing.intakeOpensBeforeTdcDeg + timing.exhaustClosesAfterTdcDeg,
  };
}

export interface Group<T> { group: T; parts: CarPart[]; lines: number; pieces: number; massKg: number }

const grouped = <T extends { id: string }>(groups: readonly T[], parts: readonly CarPart[], key: (part: CarPart) => string): Group<T>[] =>
  groups.map(group => {
    const members = parts.filter(part => key(part) === group.id);
    return { group, parts: members, lines: members.length, pieces: pieces(members), massKg: massKg(members) };
  });

/** Each system with its parts, in the order the design lists its systems. */
export const bySystem = (design: CarDesign): Group<CarSystem>[] => grouped(design.systems, design.parts, part => part.system);

/** Each assembly of one system with its parts. */
export const byAssembly = (design: CarDesign, system: string): Group<CarAssembly>[] =>
  grouped(design.assemblies.filter(assembly => assembly.system === system), partsOf(design, system), part => part.assembly);

/** The parts whose signal can turn this warning light on. */
export const raisedBy = (design: CarDesign, warning: string): CarPart[] => design.parts.filter(part => part.feeds?.includes(warning));

export interface ValveEvents {
  intakeOpensBeforeTdcDeg: number;
  intakeClosesAfterBdcDeg: number;
  exhaustOpensBeforeBdcDeg: number;
  exhaustClosesAfterTdcDeg: number;
  overlapDeg: number;
}

/** Valve timing with the intake cam advanced and the exhaust cam retarded by these crank angles.
 * A phaser turns its whole cam, so each valve opens and closes earlier or later by the same angle and its duration stays. */
export function valveEvents(engine: EngineSpec, intakeAdvanceDeg: number, exhaustRetardDeg: number): ValveEvents {
  const range = engine.camPhasingDeg;
  if (!(intakeAdvanceDeg >= 0 && intakeAdvanceDeg <= range.intakeAdvance)) throw Error(`The intake cam advances 0 to ${range.intakeAdvance} degrees.`);
  if (!(exhaustRetardDeg >= 0 && exhaustRetardDeg <= range.exhaustRetard)) throw Error(`The exhaust cam retards 0 to ${range.exhaustRetard} degrees.`);
  const timing = engine.valveTiming;
  const intakeOpens = timing.intakeOpensBeforeTdcDeg + intakeAdvanceDeg;
  const exhaustCloses = timing.exhaustClosesAfterTdcDeg + exhaustRetardDeg;
  return {
    intakeOpensBeforeTdcDeg: intakeOpens,
    intakeClosesAfterBdcDeg: timing.intakeClosesAfterBdcDeg - intakeAdvanceDeg,
    exhaustOpensBeforeBdcDeg: timing.exhaustOpensBeforeBdcDeg - exhaustRetardDeg,
    exhaustClosesAfterTdcDeg: exhaustCloses,
    overlapDeg: intakeOpens + exhaustCloses,
  };
}
