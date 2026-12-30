import cycleData from '../../data/cars/drive-cycles.json';
import { convert } from '../units/units';
import type { EngineSpec } from './design';
import { fullLoadCurve, fullLoadTorque, fuelFor, mapFuelKgS, peak, type EngineMap } from './engineSim';
import { KMH, RAD_S_PER_RPM, engineRpmAt, overall, roadForceN, roadModel, speedingUpMassKg, type RoadCar, type RoadModel } from './roadSim';

/* The car driven over the standard drive cycles a second at a time, on the simulated engine's map and the road model of
 * the drag step. The gear for each second is chosen by the rule of UN GTR No. 15, Annex 2, and the fuel is read from
 * the map at the engine speed and torque that second asks for. The rule, the cycles and the constants here, with their
 * sources or the word assumption, are in docs/car-figures.md. */

export const cycleIds = ['wltc', 'udds', 'hwfet'] as const;
export type CycleId = typeof cycleIds[number];

export interface CyclePhase { name: string; endS: number }

/** A drive cycle as published: the speed to drive at each whole second from its start. */
export interface DriveCycle {
  id: CycleId;
  name: string;
  source: string;
  /** In km/h, the first at 0 s. */
  speedsKmh: number[];
  /** Each phase and the second it ends at, in order. A cycle with no phases of its own has none. */
  phases: CyclePhase[];
}

type Json = Record<string, unknown>;
const fail = (message: string): never => { throw Error(`Drive cycles: ${message}`); };
function record(value: unknown, where: string, required: string[], optional: string[] = []): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail(`${where} must be an object.`);
  const keys = Object.keys(value);
  const unknown = keys.filter(key => !required.includes(key) && !optional.includes(key));
  if (unknown.length) fail(`${where} has unknown field ${unknown.join(', ')}.`);
  const missing = required.filter(key => !keys.includes(key));
  if (missing.length) fail(`${where} is missing ${missing.join(', ')}.`);
  return value as Json;
}
const text = (value: unknown, where: string): string => typeof value === 'string' && value.trim() ? value : fail(`${where} must be text.`);
const list = (value: unknown, where: string): unknown[] => Array.isArray(value) ? value : fail(`${where} must be a list.`);

/** The cycles file read strictly: each of the three cycles once, every speed a number of zero or more, a cycle that
 * starts and ends standing still, and phases that end in order at the cycle's last second. Speeds the file gives in
 * mph, as the EPA publishes them, are read into km/h. */
export function parseDriveCycles(raw: unknown): DriveCycle[] {
  const root = record(raw, 'the file', ['cycles']);
  const cycles = list(root.cycles, 'cycles').map((item): DriveCycle => {
    const entry = record(item, 'cycle', ['id', 'name', 'source', 'speedUnit', 'speeds'], ['phases']);
    const id = cycleIds.includes(entry.id as CycleId) ? entry.id as CycleId : fail(`cycle id must be one of ${cycleIds.join(', ')}.`);
    const unit = entry.speedUnit === 'km/h' || entry.speedUnit === 'mph' ? entry.speedUnit : fail(`cycle ${id} speedUnit must be km/h or mph.`);
    const perUnit = unit === 'mph' ? convert('distance', 1, 'mi', 'km') : 1;
    const speeds = list(entry.speeds, `cycle ${id} speeds`).map(speed =>
      typeof speed === 'number' && Number.isFinite(speed) && speed >= 0 ? speed * perUnit : fail(`cycle ${id} speeds must be numbers of zero or more.`));
    if (speeds.length < 2 || speeds[0] !== 0 || speeds[speeds.length - 1] !== 0) fail(`cycle ${id} must start and end standing still.`);
    const last = speeds.length - 1;
    const phases = entry.phases === undefined ? [] : list(entry.phases, `cycle ${id} phases`).map((phase): CyclePhase => {
      const read = record(phase, `cycle ${id} phase`, ['name', 'endS']);
      const endS = Number.isInteger(read.endS) && (read.endS as number) > 0 ? read.endS as number : fail(`cycle ${id} phase endS must be a whole second.`);
      return { name: text(read.name, `cycle ${id} phase name`), endS };
    });
    if (phases.some((phase, i) => i > 0 && phase.endS <= phases[i - 1]!.endS) || (phases.length && phases[phases.length - 1]!.endS !== last)) {
      fail(`cycle ${id} phases must end in order, the last at ${last} s.`);
    }
    return { id, name: text(entry.name, `cycle ${id} name`), source: text(entry.source, `cycle ${id} source`), speedsKmh: speeds, phases };
  });
  const ids = cycles.map(cycle => cycle.id);
  if (ids.length !== cycleIds.length || cycleIds.some(id => !ids.includes(id))) fail(`the file must hold each of ${cycleIds.join(', ')} once.`);
  return cycleIds.map(id => cycles.find(cycle => cycle.id === id)!);
}

export const driveCycles: DriveCycle[] = parseDriveCycles(cycleData);
export const driveCycle = (id: CycleId): DriveCycle => driveCycles.find(cycle => cycle.id === id)!;

/** How far the cycle goes from one second to another, in km, the speed taken to change at a steady rate within each second. */
export function cycleDistanceKm(cycle: DriveCycle, fromS = 0, toS = cycle.speedsKmh.length - 1): number {
  let km = 0;
  for (let t = fromS; t < toS; t++) km += (cycle.speedsKmh[t]! + cycle.speedsKmh[t + 1]!) / 2 / 3600;
  return km;
}

/* The gear rule. */

/** Under this road speed the rule takes the car to be standing still, in km/h. */
const STANDING_KMH = 1;
/** In the rule's power needed, what the turning parts of the drivetrain add to the car's mass. */
const ROTATING_SHARE = 1.1;
/** The share of the full-load power the rule counts on in a gear, for the gap between steady running and a change. */
const SAFETY_MARGIN = 0.9;

/** The engine speeds the rule keeps each gear within, in rpm. */
export interface GearRule {
  idleRpm: number;
  /** Where the engine makes its most power: the rule's rated speed. */
  ratedRpm: number;
  /** The least 2nd gear is used at. */
  secondRpm: number;
  /** The least 3rd gear and up are used at: the speed the car shifts up from as soon as it can. */
  shiftUpRpm: number;
  /** The most any gear is used at: the rule's, or the redline if that comes first. */
  topRpm: number;
}

/** The rule's own least engine speed for 3rd gear and up: idle, and an eighth of the way from idle to rated speed. A
 * maker may ask for more, never for less. */
export const leastShiftUpRpm = (engine: EngineSpec, map: EngineMap): number => {
  const rated = peak(fullLoadCurve(map), point => point.powerKw).rpm;
  return engine.idleRpm + 0.125 * (rated - engine.idleRpm);
};

export function gearRule(engine: EngineSpec, map: EngineMap, shiftUpRpm = 0): GearRule {
  const idle = engine.idleRpm;
  const rated = peak(fullLoadCurve(map), point => point.powerKw).rpm;
  return {
    idleRpm: idle,
    ratedRpm: rated,
    secondRpm: Math.max(1.15 * idle, 0.03 * (rated - idle) + idle),
    shiftUpRpm: Math.max(leastShiftUpRpm(engine, map), shiftUpRpm),
    topRpm: Math.min(engine.redlineRpm, 1.2 * (rated - idle) + idle),
  };
}

/** The highest gear the rule allows at this speed and gain in speed: the engine is within that gear's speeds, and 90 % of
 * its full-load power there covers what the road and the gain in speed take, with the drivetrain's turning parts
 * counted as a tenth more mass. Where no gear has the power, the one with the most; nothing where every gear would
 * turn the engine slower than its least or faster than its most. */
export function ruleGear(car: RoadCar, map: EngineMap, rule: GearRule, speedKmh: number, gainMs2: number, model: RoadModel = roadModel): number | null {
  const speed = speedKmh / KMH;
  const neededKw = (roadForceN(car, speed, model) + ROTATING_SHARE * car.massKg * gainMs2) * speed / 1000;
  let chosen: number | null = null, strongest: { gear: number; kw: number } | null = null;
  for (let gear = 1; gear <= car.gearRatios.length; gear++) {
    const rpm = engineRpmAt(car, gear, speed);
    const least = gear === 1 ? rule.idleRpm : gear === 2 ? rule.secondRpm : rule.shiftUpRpm;
    if (rpm < least || rpm > rule.topRpm) continue;
    const kw = SAFETY_MARGIN * fullLoadTorque(map, rpm) * rpm * RAD_S_PER_RPM / 1000;
    if (kw >= neededKw) chosen = gear;
    if (!strongest || kw > strongest.kw) strongest = { gear, kw };
  }
  return chosen ?? strongest?.gear ?? null;
}

/* Driving the cycle. */

/** Above this engine speed, in gear with the wheels turning the engine, no fuel is injected unless the road asks for less
 * braking than the engine's own motoring torque. An assumption. */
export const FUEL_CUT_ABOVE_RPM = 1000;

/** What the car does in one second. `stopped` and `rolling` idle the engine out of gear; `slipping` is a start in 1st
 * with the clutch slipping and the engine at idle speed; `pulling` is in gear with the engine driving the wheels;
 * `coasting` is in gear with the wheels turning the engine: above `FUEL_CUT_ABOVE_RPM` on no fuel unless the road asks
 * for less braking than the engine's motoring torque, and otherwise on just enough to keep it turning. */
export type CycleState = 'stopped' | 'rolling' | 'slipping' | 'pulling' | 'coasting';

export interface CycleSecond {
  /** The second's start, from the start of the cycle. */
  t: number;
  /** The mean road speed over the second, km/h. */
  speedKmh: number;
  state: CycleState;
  /** Out of gear, nothing. */
  gear: number | null;
  rpm: number;
  /** What the engine gives while it drives the wheels; nothing otherwise. */
  torqueNm: number;
  fuelKgS: number;
  /** The engine at full load gives less than the trace asks, so the car falls behind it. It is taken to keep up. */
  short: boolean;
}

export interface PhaseRun { name: string; fromS: number; toS: number }

export interface CycleRun {
  cycle: DriveCycle;
  rule: GearRule;
  seconds: CycleSecond[];
  phases: PhaseRun[];
  distanceKm: number;
}

/** The car over a cycle, second by second. Each second runs at its mean speed with its change in speed: the distance is
 * then the cycle's own, and every gain in speed is given back by the end. The car is warm, carries the drag step's
 * driver, and runs nothing from the engine but itself. */
export function runCycle(car: RoadCar, engine: EngineSpec, map: EngineMap, cycle: DriveCycle, rule: GearRule, model: RoadModel = roadModel): CycleRun {
  const idleFuel = mapFuelKgS(map, engine.idleRpm, 0)!.fuelKgS;
  const speeds = cycle.speedsKmh;
  const seconds: CycleSecond[] = [];
  for (let t = 0; t + 1 < speeds.length; t++) {
    const from = speeds[t]!, to = speeds[t + 1]!;
    const speedKmh = (from + to) / 2, speed = speedKmh / KMH, gain = (to - from) / KMH;
    const idle: CycleSecond = { t, speedKmh, state: 'stopped', gear: null, rpm: engine.idleRpm, torqueNm: 0, fuelKgS: idleFuel, short: false };
    if (from < STANDING_KMH && to < STANDING_KMH) { seconds.push(idle); continue; }
    const gear = ruleGear(car, map, rule, speedKmh, gain, model);
    // Too slow for 1st with the clutch home: the clutch slips to pull away, or is let out to stop.
    const slipping = gear === null;
    const geared = slipping ? 1 : gear;
    const pushN = roadForceN(car, speed, model) + speedingUpMassKg(car, slipping ? null : geared) * gain;
    if (slipping && pushN <= 0) { seconds.push({ ...idle, state: 'rolling' }); continue; }
    const rpm = slipping ? engine.idleRpm : engineRpmAt(car, geared, speed);
    if (pushN <= 0) {
      // The wheels turn the engine through the driveline's losses, so the engine gives up less than the road asks. Above
      // the cut speed the fuel stops only once that is no more than the engine's own braking: a push-free second can
      // still need the engine to push, and then it burns what the Willans line in `fuelFor` gives.
      const torqueNm = pushN * car.wheelRadiusM * model.drivelineEfficiency / overall(car, geared);
      const fuelKgS = rpm > FUEL_CUT_ABOVE_RPM ? fuelFor(engine, map, rpm, torqueNm) : mapFuelKgS(map, rpm, 0)!.fuelKgS;
      seconds.push({ t, speedKmh, state: 'coasting', gear: geared, rpm, torqueNm: 0, fuelKgS, short: false });
      continue;
    }
    const needNm = pushN * car.wheelRadiusM / (overall(car, geared) * model.drivelineEfficiency);
    const fullNm = fullLoadTorque(map, rpm);
    const torqueNm = Math.min(needNm, fullNm);
    seconds.push({
      t, speedKmh, state: slipping ? 'slipping' : 'pulling', gear: geared, rpm, torqueNm,
      fuelKgS: mapFuelKgS(map, rpm, torqueNm)!.fuelKgS, short: needNm > fullNm,
    });
  }
  const phases = cycle.phases.map((phase, i): PhaseRun => ({ name: phase.name, fromS: i ? cycle.phases[i - 1]!.endS : 0, toS: phase.endS }));
  return { cycle, rule, seconds, phases, distanceKm: seconds.reduce((sum, second) => sum + second.speedKmh / 3600, 0) };
}

/* What a run comes to. */

/** Carbon dioxide made from each kilogram of carbon burned: its molar mass over carbon's, from the standard atomic
 * weights of carbon, 12.011, and oxygen, 15.999. */
const CO2_PER_CARBON = (12.011 + 2 * 15.999) / 12.011;

export const litersOf = (engine: EngineSpec, fuelKg: number): number => fuelKg / engine.fuel.densityKgL;
export const litersPer100Km = (engine: EngineSpec, fuelKg: number, distanceKm: number): number => litersOf(engine, fuelKg) / distanceKm * 100;
/** All the fuel's carbon leaving as carbon dioxide, g/km. */
export const co2GPerKm = (engine: EngineSpec, fuelKg: number, distanceKm: number): number => fuelKg * engine.fuel.carbonMassShare * CO2_PER_CARBON * 1000 / distanceKm;

/** The EPA's combined figure: fuel for each distance, 55 % of it the city cycle's and 45 % the highway cycle's. */
export const epaCombined = (city: number, highway: number): number => 0.55 * city + 0.45 * highway;

export interface CycleFigures {
  lPer100Km: number;
  co2GKm: number;
  /** How far a full tank takes the car at this rate, km. */
  rangeKm: number;
  fuelL: number;
  /** Seconds with the engine driving the wheels. */
  pullingS: number;
  /** Seconds in gear with no fuel at all. */
  fuelCutS: number;
  /** Seconds in which the engine at full load could not keep up with the trace. */
  shortS: number;
  /** The share of the fuel burned with the engine idling, standing or rolling out of gear. */
  idleShare: number;
  /** The engine's work over all the fuel's energy, idling and coasting included. */
  efficiency: number;
}

export function cycleFigures(engine: EngineSpec, tankL: number, run: CycleRun, from = 0, to = run.seconds.length): CycleFigures {
  const part = run.seconds.slice(from, to);
  const fuelKg = part.reduce((sum, second) => sum + second.fuelKgS, 0);
  const distanceKm = part.reduce((sum, second) => sum + second.speedKmh / 3600, 0);
  const workKj = part.reduce((sum, second) => sum + second.torqueNm * second.rpm * RAD_S_PER_RPM / 1000, 0);
  const lPer100Km = litersPer100Km(engine, fuelKg, distanceKm);
  const count = (test: (second: CycleSecond) => boolean): number => part.filter(test).length;
  return {
    lPer100Km, co2GKm: co2GPerKm(engine, fuelKg, distanceKm), rangeKm: tankL / lPer100Km * 100, fuelL: litersOf(engine, fuelKg),
    pullingS: count(second => second.torqueNm > 0), fuelCutS: count(second => second.state === 'coasting' && second.fuelKgS === 0),
    shortS: count(second => second.short),
    idleShare: part.filter(second => second.state === 'stopped' || second.state === 'rolling').reduce((sum, second) => sum + second.fuelKgS, 0) / fuelKg,
    efficiency: workKj / (fuelKg * engine.fuel.lowerHeatingValueMjKg * 1000),
  };
}
