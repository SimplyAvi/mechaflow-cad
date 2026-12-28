import type { CarDesign, EngineSpec } from './design';
import { driveCycle, gearRule, runCycle, type CycleRun } from './cycleSim';
import { cycleModel, fullLoadTorque, mapFuelKgS, type EngineMap } from './engineSim';
import {
  KMH, RAD_S_PER_RPM, airDragN, dragBuildUp, engineInertiaKgM2, fastest, overall, roadCar, roadForceN, roadModel, rollingN, speedingUpMassKg,
  topSpeeds, type RoadCar, type RoadModel,
} from './roadSim';

/* The car driven from the driver's seat, a hundredth of a second at a time: the pedals, the gear lever, cruise control, an
 * automatic run over the WLTC that the driver can take over from, and four faults the engine controller has to find and
 * answer. The engine gives the torque its simulated map gives at the accelerator's share of full load; the clutch, the
 * gearbox and the road follow the road model of the drag step; the coolant warms with the heat the map's cycles send
 * through the cylinder walls and into friction. Every constant here has its source, or says it is an assumption, in
 * docs/car-figures.md, "Driving the car"; what the model leaves out is in docs/car.md. */

/** The simulation's time step, in seconds. */
export const STEP_S = 0.01;

/** A gear lever position: reverse, neutral, or a forward gear counted from 1. */
export type Gear = 'R' | 'N' | number;
export type PedalId = 'clutch' | 'brake' | 'accelerator';
/** How far each pedal is pressed, from 0, let go, to 1, all the way down. */
export type Pedals = Record<PedalId, number>;
export type CruiseButton = 'cruise' | 'set' | 'resume' | 'cancel';
/** `ready` is switched on and holding nothing; `holding` keeps the car at the set speed. */
export type CruiseMode = 'off' | 'ready' | 'holding';
export type FaultId = 'overheating' | 'oil-pressure' | 'misfire' | 'pedal-sensor';

export interface Fault {
  id: FaultId;
  name: string;
  /** The trouble code the engine controller stores for it, and the code's SAE J2012 title. */
  code: string;
  codeTitle: string;
  /** What breaks. */
  cause: string;
  /** The part whose signal finds it: each light the fault turns on is one this part's `feeds` names. */
  foundBy: string;
  /** The part a technician replaces to repair it. */
  repair: string;
}

export const faults: readonly Fault[] = [
  { id: 'overheating', name: 'Overheating', code: 'P0217', codeTitle: 'Engine coolant over temperature',
    cause: 'The thermostat sticks shut, so no coolant reaches the radiator.', foundBy: 'engine.coolant-temp-sensor', repair: 'engine.thermostat' },
  { id: 'oil-pressure', name: 'Low oil pressure', code: 'P0524', codeTitle: 'Engine oil pressure too low',
    cause: 'The oil pump is worn and gives a tenth of its pressure.', foundBy: 'engine.oil-pressure-switch', repair: 'engine.oil-pump' },
  { id: 'misfire', name: 'Misfire, cylinder 3', code: 'P0303', codeTitle: 'Cylinder 3 misfire detected',
    cause: 'The ignition coil of cylinder 3 has failed, so that cylinder does not fire.', foundBy: 'engine.crank-sensor', repair: 'engine.ignition-coil' },
  { id: 'pedal-sensor', name: 'Failed pedal sensor', code: 'P2138', codeTitle: 'Throttle/pedal position sensor D/E voltage correlation',
    cause: 'The accelerator pedal’s second sensor reads half what it should.', foundBy: 'controls.accelerator-pedal', repair: 'controls.accelerator-pedal' },
];
export const fault = (id: FaultId): Fault => faults.find(item => item.id === id)!;
/** The fault that stores this trouble code. */
export const faultOfCode = (code: string): Fault | undefined => faults.find(item => item.code === code);
/** The codes that turn the check engine light on while they are stored. Low oil pressure has its own red light. */
const CHECK_ENGINE_CODES = new Set(['P0217', 'P0303', 'P2138']);

/* The constants. */

/** The clutch carries this many times the engine's peak torque when let fully out. An assumption. */
const CLUTCH_CAPACITY_SHARE = 1.4;
/** The clutch pedal carries nothing pressed past this share of its travel, and its whole capacity let out under the
 * second; it bites in a straight line between. An assumption. */
const CLUTCH_FREE_AT = 0.85;
const CLUTCH_HOME_AT = 0.2;
/** The clutch pedal pressed this far counts as down for the starter and for a gear change. An assumption. */
export const CLUTCH_DOWN = 0.9;
/** Pressed past these, the brake and the clutch cancel cruise control. Assumptions. */
const BRAKE_ON = 0.02;
const CLUTCH_CANCELS = 0.1;
/** With both the brake and the accelerator held this long, the controller lets the brake win and cuts the engine's
 * torque: the delay of the 2012 US brake override proposal. */
export const BRAKE_OVERRIDE_S = 1;
/** Under idle speed the controller adds this much torque for each rpm the engine has lost, and over it takes as much
 * away, down to no fuel, so the engine idles at its idle speed whatever loads it. An assumption. */
const IDLE_NM_PER_RPM = 0.5;
/** Under this the engine stalls. An assumption. */
export const STALL_RPM = 400;
/** Cruise control sets no speed under this. An assumption. */
export const CRUISE_LEAST_MS = 30 / KMH;
/** Cruise control closes a gap to the set speed over this time, and asks the car for no more than these gains and
 * losses of speed, in m/s², beside what the engine's braking gives. Assumptions. */
const CRUISE_CLOSE_S = 3;
const CRUISE_MOST_GAIN = 0.8;
const CRUISE_MOST_LOSS = 0.5;
/** How fast cruise control's correction for what its model of the road misses grows, in N for each m/s of error each
 * second, and the most it may add. Assumptions. */
const CRUISE_CORRECTION = 150;
const CRUISE_MOST_CORRECTION_N = 2000;
/** The automatic run closes a gap to the cycle's speed over this time, and asks for no more than this gain or loss of
 * speed, in m/s². Assumptions. */
const AUTO_CLOSE_S = 1;
const AUTO_MOST_MS2 = 3;
/** Of a gear change's time, the clutch is held down for this share and let out over the rest. An assumption. */
const SHIFT_DOWN_SHARE = 0.6;
/** The automatic run holds the brake this far standing still. An assumption. */
const AUTO_HOLD_BRAKE = 0.3;
/** Under this speed, in m/s, a gear the other way round may be engaged. An assumption. */
const STANDING_MS = 0.5;

/** The coolant's thermal mass: 50 % ethylene glycol by mass at 90 °C, the engine's running temperature, and the
 * aluminum block and head the coolant runs through. */
const COOLANT_KG_PER_L = 1.036;
const COOLANT_J_KGK = 3690;
const ALUMINUM_J_KGK = 900;
const COOLED_PARTS = ['engine.cylinder-block', 'engine.cylinder-head'];
/** The radiator is sized to shed this share of the fuel's energy at the car's top speed with its throttle wide open,
 * the top of the range given for sizing a cooling system. */
const COOLING_SIZING_SHARE = 0.3;
/** The thermostat starts to open, and is fully open, at these coolant temperatures, in °C. Assumptions. */
const THERMOSTAT_OPENS_C = 88;
const THERMOSTAT_OPEN_C = 98;
/** How a radiator's heat transfer grows with the air through it: as its speed to this power. An assumption. */
const AIR_SPEED_POWER = 0.8;
/** The air through the radiator with the fan running and with the car standing and the fan off, in m/s. Assumptions. */
const FAN_AIR_MS = 40 / KMH;
const STILL_AIR_MS = 1;
/** What the engine loses to the air round it from its own surface, in W for each kelvin it is above the air. An assumption. */
const SURFACE_W_K = 15;
/** The fan comes on and goes off at these, in °C. Assumptions. */
const FAN_ON_C = 100;
const FAN_OFF_C = 95;
/** At this coolant temperature the controller limits torque and holds the fan on, until the coolant is back under the
 * second. Assumptions. */
export const HOT_LIMIT_C = 112;
export const HOT_LIFTED_C = 105;
/** What the controller limits torque to when hot, as a share of full load. An assumption. */
export const HOT_TORQUE_SHARE = 0.5;
/** The red engine temperature light comes on here. An assumption. */
export const RED_HOT_C = 120;
/** The simulation holds the coolant here, where it would boil under the expansion tank's cap. An assumption. */
export const COOLANT_MOST_C = 130;
/** The coolant's temperature when a drive starts warm. */
const WARM_C = 90;

/** Oil pressure rises from this at idle in a straight line with engine speed until its relief valve holds it at the
 * second, in bar. A worn pump gives this share of it. Assumptions. */
const OIL_IDLE_BAR = 1.4;
const OIL_MOST_BAR = 4.5;
const WORN_PUMP_SHARE = 0.1;
/** The oil pressure switch lights the red light under this, in bar. An assumption. */
export const OIL_SWITCH_BAR = 0.5;
/** The controller stores the low oil pressure code once the pressure has been low this long with the engine running. An assumption. */
export const OIL_CODE_S = 2;

/** The misfire monitor's window, in crankshaft revolutions: a misfire bad enough to harm the catalyst over one window
 * flashes the check engine light and stores the code. */
export const MISFIRE_WINDOW_REVS = 200;
/** The controller cuts the dead cylinder's fuel a window after the code is stored. */
const CUT_REVS = 2 * MISFIRE_WINDOW_REVS;
/** A cylinder that has not fired is a quarter of a four-cylinder engine's work. */
const FIRING_SHARE = 0.75;

/** The accelerator pedal's two sensors, in volts at each end of the pedal's travel. The second runs at half the first's
 * slope, and the two agree while the first less twice the second stays under `PEDAL_PLAUSIBLE_V`. The voltages are an
 * assumption; the check and the limit are the ones the Bosch manual gives. */
const PEDAL_1_V: readonly [number, number] = [0.5, 4.5];
const PEDAL_2_V: readonly [number, number] = [0.25, 2.25];
const PEDAL_PLAUSIBLE_V = 0.5;
/** A failed second sensor reads this share of what it should. */
const FAILED_SENSOR_SHARE = 0.5;
/** What the controller limits torque to while the pedal sensors disagree, as a share of full load. An assumption. */
export const PEDAL_FAULT_TORQUE_SHARE = 0.25;
/** The low fuel light comes on under this, in liters. An assumption. */
const LOW_FUEL_L = 6;
/** The most log lines a drive keeps. */
const LOG_KEPT = 80;

/* The car as the driver's seat sees it. */

export interface DriveCar {
  engine: EngineSpec;
  map: EngineMap;
  road: RoadCar;
  model: RoadModel;
  reverseOverall: number;
  tankL: number;
  /** The fuel step's run of the WLTC, which the automatic run follows gear for gear. */
  wltc: CycleRun;
  inertiaKgM2: number;
  clutchNm: number;
  /** The most the driven tires push with, N. */
  tractionN: number;
  /** For each speed of the map: the torque with no fuel, negative, and the share of the fuel's energy that heats the coolant. */
  motoringNm: number[];
  coolantShare: number[];
  heatCapacityJK: number;
  /** The radiator's heat transfer at the top speed's air, W/K. */
  radiatorWK: number;
  topSpeedMs: number;
  airC: number;
}

export function driveCar(design: CarDesign, map: EngineMap, model: RoadModel = roadModel): DriveCar {
  const { engine } = design;
  const road = roadCar(design, dragBuildUp(design.car).cd, model);
  const weightN = road.massKg * model.gravityMs2;
  // The engine's torque with no fuel at each simulated speed: the line through its two lightest part throttles, fuel
  // against torque, carried on to no fuel at all (the Willans line).
  const motoringNm = map.columns.map(({ points: [light, next] }) =>
    light!.torqueNm - light!.fuelKgS * (next!.torqueNm - light!.torqueNm) / (next!.fuelKgS - light!.fuelKgS));
  const coolantShare = map.columns.map(({ fullLoad: { energy } }) => (energy.coolantJ + energy.frictionJ) / energy.fuelJ);
  const top = fastest(topSpeeds(road, engine, map, model));
  const topHeatW = COOLING_SIZING_SHARE * mapFuelKgS(map, top.rpm, fullLoadTorque(map, top.rpm))!.fuelKgS * engine.fuel.lowerHeatingValueMjKg * 1e6;
  const airC = cycleModel.ambientK - 273.15;
  const metalKg = COOLED_PARTS.reduce((sum, id) => {
    const part = design.parts.find(item => item.id === id);
    if (!part) throw Error(`Drive: the design has no ${id}.`);
    return sum + part.quantity * part.unitMassKg;
  }, 0);
  return {
    engine, map, road, model,
    reverseOverall: design.drivetrain.reverseRatio * design.drivetrain.finalDrive,
    tankL: design.car.fuelTankL,
    wltc: runCycle(road, engine, map, driveCycle('wltc'), gearRule(engine, map), model),
    inertiaKgM2: engineInertiaKgM2(road),
    clutchNm: CLUTCH_CAPACITY_SHARE * Math.max(...map.columns.map(column => column.fullLoad.torqueNm)),
    // Speeding up moves weight off the front wheels, as in the run from rest of the drag step.
    tractionN: model.grip * weightN * road.drivenShare / (1 + model.grip * road.centerOfGravityHeightM / road.wheelbaseM),
    motoringNm, coolantShare,
    heatCapacityJK: engine.coolantL * COOLANT_KG_PER_L * COOLANT_J_KGK + metalKg * ALUMINUM_J_KGK,
    radiatorWK: topHeatW / (THERMOSTAT_OPEN_C - airC),
    topSpeedMs: top.speedMs,
    airC,
  };
}

/** A figure given at each speed of the map, at any speed in a straight line between, held at the ends. */
function alongMap(car: DriveCar, rpm: number, values: readonly number[]): number {
  const columns = car.map.columns;
  const after = columns.findIndex(column => column.rpm >= rpm);
  if (after <= 0) return values[after < 0 ? values.length - 1 : 0]!;
  const low = columns[after - 1]!, high = columns[after]!;
  return values[after - 1]! + (values[after]! - values[after - 1]!) * (rpm - low.rpm) / (high.rpm - low.rpm);
}

/** The engine speed the map is read at: the map covers idle to the redline, and outside it the nearest end stands in. */
const mapRpm = (engine: EngineSpec, rpm: number): number => Math.min(Math.max(rpm, engine.idleRpm), engine.redlineRpm);
const motoring = (car: DriveCar, rpm: number): number => alongMap(car, mapRpm(car.engine, rpm), car.motoringNm);
const fullLoad = (car: DriveCar, rpm: number): number => fullLoadTorque(car.map, mapRpm(car.engine, rpm));

/** Fuel for this torque at this speed: read from the map from no torque up, and below no torque down the Willans line to
 * no fuel at the motoring torque. The fuel for each turn is the map's nearest speed's outside the map. */
export function fuelFor(car: DriveCar, rpm: number, torqueNm: number): number {
  const at = mapRpm(car.engine, rpm);
  const motor = motoring(car, at);
  let fuel: number;
  if (torqueNm >= 0) fuel = mapFuelKgS(car.map, at, Math.min(torqueNm, fullLoad(car, at)))!.fuelKgS;
  else if (torqueNm <= motor) fuel = 0;
  else fuel = mapFuelKgS(car.map, at, 0)!.fuelKgS * (torqueNm - motor) / -motor;
  return fuel * rpm / at;
}

/** The accelerator's share that asks the engine for this torque at this speed. */
function shareFor(car: DriveCar, rpm: number, torqueNm: number): number {
  const motor = motoring(car, rpm), full = fullLoad(car, rpm);
  return Math.min(1, Math.max(0, (torqueNm - motor) / (full - motor)));
}

/** The engine's turns for each turn of the wheels, negative in reverse and nothing in neutral. */
export function gearRatio(car: DriveCar, gear: Gear): number {
  if (gear === 'N') return 0;
  if (gear === 'R') return -car.reverseOverall;
  return overall(car.road, gear);
}

/** What the clutch carries with its pedal pressed this far, N·m. */
const clutchCarries = (car: DriveCar, pedal: number): number =>
  car.clutchNm * Math.min(1, Math.max(0, (CLUTCH_FREE_AT - pedal) / (CLUTCH_FREE_AT - CLUTCH_HOME_AT)));
/** How far to press the clutch pedal for it to carry this torque. */
const clutchPedalFor = (car: DriveCar, torqueNm: number): number =>
  CLUTCH_FREE_AT - Math.min(1, Math.max(0, torqueNm / car.clutchNm)) * (CLUTCH_FREE_AT - CLUTCH_HOME_AT);

/** Engine speed at this road speed in this gear with the clutch home; nothing in neutral. */
const rpmAt = (car: DriveCar, gear: Gear, speedMs: number): number => speedMs * gearRatio(car, gear) / (car.road.wheelRadiusM * RAD_S_PER_RPM);

/* What happens, for the log. Speeds are in m/s and temperatures in °C; the screen shows them in its own units. */

export type CancelCause = 'brake' | 'clutch' | 'button' | 'neutral' | 'stall' | 'pedal-sensor';
export type Refusal = 'off' | 'slow' | 'gear' | 'clutch' | 'brake' | 'nothing-set' | 'unavailable';
export type DriveEvent =
  | { kind: 'cruise-on' } | { kind: 'cruise-off' }
  | { kind: 'cruise-set'; setMs: number }
  | { kind: 'cruise-resume'; setMs: number }
  | { kind: 'cruise-change'; setMs: number }
  | { kind: 'cruise-cancel'; by: CancelCause }
  | { kind: 'cruise-refused'; why: Refusal }
  | { kind: 'brake-override' }
  | { kind: 'gear-refused'; gear: Gear; why: 'clutch' | 'moving' | 'overspeed'; rpm?: number }
  | { kind: 'start' } | { kind: 'start-refused' }
  | { kind: 'stall'; speedMs: number } | { kind: 'out-of-fuel' }
  | { kind: 'auto-start' }
  | { kind: 'auto-end'; distanceKm: number; fuelKg: number }
  | { kind: 'take-over'; cycleS: number; speedMs: number; by: PedalId | 'lever' | 'cruise' | 'start' }
  | { kind: 'fault-on'; fault: FaultId } | { kind: 'fault-off'; fault: FaultId }
  | { kind: 'hot-limit'; coolantC: number } | { kind: 'hot-red'; coolantC: number } | { kind: 'hot-lifted'; coolantC: number }
  | { kind: 'oil-low'; bar: number; rpm: number }
  | { kind: 'misfire-counted' } | { kind: 'cylinder-cut' } | { kind: 'cylinder-restored' }
  | { kind: 'pedal-disagree'; sensor1V: number; sensor2V: number } | { kind: 'pedal-agree' }
  | { kind: 'codes-cleared'; cleared: string[] }
  | { kind: 'reset' };
/** A line of the log: what happened, and when, in seconds since the drive started. */
export type LogLine = DriveEvent & { t: number };

export interface StoredCode { code: string; t: number }

/** What the engine controller keeps of the moment a code was stored, for a scan tool to read: the signals 13 CCR
 * 1968.2(g)(4.3.1)(B) asks a freeze frame for that the simulation has, and the drive's clock. */
export interface FreezeFrame {
  /** The code it was stored with. */
  code: string;
  t: number;
  rpm: number;
  speedMs: number;
  coolantC: number;
  calculatedLoad: number;
}

/** What the engine controller keeps track of between steps. */
interface Controller {
  hotLimit: boolean;
  redHot: boolean;
  oilLowS: number;
  misfireRevs: number;
  misfireCounted: boolean;
  cylinderCut: boolean;
  pedalFault: boolean;
  bothPedalsS: number;
  overriding: boolean;
}

export interface AutoRun {
  /** Seconds into the cycle. */
  t: number;
  /** A gear change under way: the gear it goes to and how long the clutch stays down. */
  shift: { to: Gear; downS: number } | null;
  fuelKg: number;
  distanceM: number;
  /** The furthest the car has been from the cycle's speed, km/h. */
  furthestKmh: number;
}

export interface DriveState {
  /** Seconds since the drive started. */
  t: number;
  /** Time handed to `advance` that is less than a step, kept for the next. */
  carryS: number;
  /** Forward is positive. */
  speedMs: number;
  rpm: number;
  running: boolean;
  gear: Gear;
  /** The clutch carries the engine round at the gearbox's speed. */
  locked: boolean;
  pedals: Pedals;
  /** At the flywheel over the last step; negative while the wheels turn the engine. */
  torqueNm: number;
  fuelKgS: number;
  /** The engine controller's calculated load: the air the engine draws as a share of what it draws flat out at this
   * speed. The simulated engine burns its fuel at the stoichiometric ratio, so this is the fuel for the torque asked of
   * it over the fuel for full load, read before a misfire's cut, as a dead cylinder still draws its air. */
  calculatedLoad: number;
  cruise: { mode: CruiseMode; setMs: number | null; correctionN: number };
  coolantC: number;
  fan: boolean;
  oilBar: number;
  tankL: number;
  faults: Record<FaultId, boolean>;
  controller: Controller;
  codes: StoredCode[];
  /** One freeze frame, the first stored code's, which only a misfire's may replace (13 CCR 1968.2(d)(2.2.7)). */
  freezeFrame: FreezeFrame | null;
  log: LogLine[];
  /** How many lines the drive has logged, those dropped off the front of the log among them. */
  logged: number;
  auto: AutoRun | null;
  /** The driver has taken over, from cruise control with the brake or the clutch or from the automatic run with a pedal,
   * the lever, a cruise control button or Start, and has seen a warning light come on: the two things the step asks of
   * a newcomer. Kept through a reset. */
  tookOver: boolean;
  sawWarning: boolean;
  /** A trouble code has been cleared for good with its fault repaired: what the Service step asks of a newcomer. Kept
   * through a reset. */
  serviced: boolean;
  /** What the last Clear codes did, for the scan tool to say. */
  lastClear: ClearedCodes | null;
}

/** What a Clear codes erased, and which of those codes will be stored again: those whose fault is still there for its
 * monitor to find, and the overheating code while the coolant is still over the limit that stores it, though the
 * thermostat is new. */
export interface ClearedCodes { t: number; cleared: string[]; stillFaulty: string[]; stillHot: string[] }

const noFaults = (): Record<FaultId, boolean> => ({ overheating: false, 'oil-pressure': false, misfire: false, 'pedal-sensor': false });
const freshController = (): Controller => ({
  hotLimit: false, redHot: false, oilLowS: 0, misfireRevs: 0, misfireCounted: false, cylinderCut: false, pedalFault: false, bothPedalsS: 0, overriding: false,
});
const oilFor = (car: DriveCar, rpm: number, worn: boolean): number =>
  Math.min(OIL_MOST_BAR, OIL_IDLE_BAR * rpm / car.engine.idleRpm) * (worn ? WORN_PUMP_SHARE : 1);

/** Where a drive starts: warm, on a full tank, holding 100 km/h in top gear on cruise control. */
export function startDrive(car: DriveCar): DriveState {
  const speedMs = 100 / KMH;
  const gear = car.road.gearRatios.length;
  const rpm = rpmAt(car, gear, speedMs);
  const state: DriveState = {
    t: 0, carryS: 0, speedMs, rpm, running: true, gear, locked: true,
    pedals: { clutch: 0, brake: 0, accelerator: 0 },
    torqueNm: 0, fuelKgS: 0, calculatedLoad: 0,
    cruise: { mode: 'holding', setMs: speedMs, correctionN: 0 },
    coolantC: WARM_C, fan: false, oilBar: oilFor(car, rpm, false), tankL: car.tankL,
    faults: noFaults(), controller: freshController(), codes: [], freezeFrame: null, log: [{ t: 0, kind: 'cruise-set', setMs: speedMs }], logged: 1,
    auto: null, tookOver: false, sawWarning: false, serviced: false, lastClear: null,
  };
  // A step of no time works out the torque and fuel the cluster shows before the first step is taken.
  step(state, car, 0);
  return state;
}

const copy = (state: DriveState): DriveState => ({
  ...state, pedals: { ...state.pedals }, cruise: { ...state.cruise }, faults: { ...state.faults }, controller: { ...state.controller },
  codes: [...state.codes], log: [...state.log], auto: state.auto && { ...state.auto, shift: state.auto.shift && { ...state.auto.shift } },
});
const note = (state: DriveState, event: DriveEvent): void => {
  state.log.push({ ...event, t: state.t });
  state.logged += 1;
  if (state.log.length > LOG_KEPT) state.log.splice(0, state.log.length - LOG_KEPT);
};
const store = (state: DriveState, code: string): void => {
  if (state.codes.some(item => item.code === code)) return;
  state.codes.push({ code, t: state.t });
  const misfire = fault('misfire').code;
  if (!state.freezeFrame || (code === misfire && state.freezeFrame.code !== misfire)) {
    state.freezeFrame = { code, t: state.t, rpm: state.rpm, speedMs: state.speedMs, coolantC: state.coolantC, calculatedLoad: state.calculatedLoad };
  }
};
const forward = (gear: Gear): gear is number => typeof gear === 'number';

/** What the accelerator pedal's two sensors read, in volts. */
export function pedalVolts(state: DriveState): [number, number] {
  const share = state.pedals.accelerator;
  return [
    PEDAL_1_V[0] + (PEDAL_1_V[1] - PEDAL_1_V[0]) * share,
    (PEDAL_2_V[0] + (PEDAL_2_V[1] - PEDAL_2_V[0]) * share) * (state.faults['pedal-sensor'] ? FAILED_SENSOR_SHARE : 1),
  ];
}

/** The misfires of cylinder 3 the controller has counted since the fault or its code was last cleared: one each time
 * the cylinder should fire, every second revolution, until its fuel is cut and it is no longer asked to. */
export const misfireCount = (state: DriveState): number => Math.floor(Math.min(state.controller.misfireRevs, CUT_REVS) / 2);

/* The lights and the message on the cluster. */

export type LightState = 'on' | 'flashing';

/** The warning lights the drive has on, by the design's warning ids. */
export function lightsOf(state: DriveState): Partial<Record<string, LightState>> {
  const { controller: c } = state;
  const lights: Partial<Record<string, LightState>> = {};
  // The misfire monitor flashes the light while the misfire can harm the catalyst, then holds it on (13 CCR 1968.2).
  if (state.faults.misfire && c.misfireCounted && !c.cylinderCut && state.running) lights['check-engine'] = 'flashing';
  else if (state.codes.some(item => CHECK_ENGINE_CODES.has(item.code))) lights['check-engine'] = 'on';
  if (c.pedalFault) lights['reduced-power'] = 'on';
  if (state.oilBar < OIL_SWITCH_BAR) lights['oil-pressure'] = 'on';
  if (state.coolantC >= RED_HOT_C) lights['coolant-temperature'] = 'on';
  if (!state.running) lights.charging = 'on';
  if (state.tankL < LOW_FUEL_L) lights['low-fuel'] = 'on';
  return lights;
}

export type ClusterMessage = 'stalled' | 'out-of-fuel' | 'oil' | 'hot-stop' | 'hot-power' | 'misfire' | 'pedal';

/** The one message the cluster shows, the most urgent first. */
export function messageOf(state: DriveState): ClusterMessage | null {
  const lights = lightsOf(state);
  if (!state.running) return state.tankL <= 0 ? 'out-of-fuel' : 'stalled';
  if (lights['oil-pressure']) return 'oil';
  if (lights['coolant-temperature']) return 'hot-stop';
  if (state.controller.hotLimit) return 'hot-power';
  if (lights['check-engine'] === 'flashing') return 'misfire';
  if (state.controller.pedalFault) return 'pedal';
  return null;
}

/* The driver's controls. Any of them stops an automatic run and hands the car to the driver. */

function takeOver(state: DriveState, by: PedalId | 'lever' | 'cruise' | 'start'): void {
  if (!state.auto) return;
  note(state, { kind: 'take-over', cycleS: state.auto.t, speedMs: state.speedMs, by });
  state.auto = null;
  state.tookOver = true;
  // The automatic run lets go of the accelerator and the brake; the clutch and the lever stay where it left them.
  state.pedals.accelerator = 0;
  state.pedals.brake = 0;
}

export function setPedal(state: DriveState, pedal: PedalId, value: number): DriveState {
  const next = copy(state);
  takeOver(next, pedal);
  next.pedals[pedal] = Math.min(1, Math.max(0, value));
  return next;
}

export function moveLever(state: DriveState, car: DriveCar, to: Gear): DriveState {
  const next = copy(state);
  takeOver(next, 'lever');
  if (next.gear === to) return next;
  if (to !== 'N') {
    const rpm = rpmAt(car, to, next.speedMs);
    if (next.pedals.clutch < CLUTCH_DOWN) { note(next, { kind: 'gear-refused', gear: to, why: 'clutch' }); return next; }
    if ((to === 'R' && next.speedMs > STANDING_MS) || (to !== 'R' && next.speedMs < -STANDING_MS)) {
      note(next, { kind: 'gear-refused', gear: to, why: 'moving' });
      return next;
    }
    if (rpm > car.engine.fuelCutRpm) { note(next, { kind: 'gear-refused', gear: to, why: 'overspeed', rpm }); return next; }
  }
  next.gear = to;
  next.locked = false;
  return next;
}

export function pressStart(state: DriveState, car: DriveCar): DriveState {
  const next = copy(state);
  if (next.running) return next;
  takeOver(next, 'start');
  if (next.pedals.clutch < CLUTCH_DOWN) { note(next, { kind: 'start-refused' }); return next; }
  if (next.tankL <= 0) { note(next, { kind: 'out-of-fuel' }); return next; }
  next.running = true;
  next.rpm = Math.max(next.rpm, car.engine.idleRpm);
  note(next, { kind: 'start' });
  return next;
}

/** A cruise control button. SET − and RES + step the set speed by `stepMs`, one unit of the speedometer. */
export function pressCruise(state: DriveState, button: CruiseButton, stepMs: number): DriveState {
  const next = copy(state);
  takeOver(next, 'cruise');
  const cruise = next.cruise;
  const refuse = (why: Refusal): DriveState => { note(next, { kind: 'cruise-refused', why }); return next; };
  const blocked = (): Refusal | null => !forward(next.gear) || !next.running ? 'gear'
    : next.pedals.clutch > CLUTCH_CANCELS ? 'clutch' : next.pedals.brake > BRAKE_ON ? 'brake' : null;
  const whole = (ms: number): number => Math.round(ms / stepMs) * stepMs;
  if (next.controller.pedalFault && button !== 'cancel') return refuse('unavailable');
  switch (button) {
    case 'cruise':
      if (cruise.mode === 'off') { cruise.mode = 'ready'; note(next, { kind: 'cruise-on' }); }
      else { next.cruise = { mode: 'off', setMs: null, correctionN: 0 }; note(next, { kind: 'cruise-off' }); }
      return next;
    case 'set': {
      if (cruise.mode === 'off') return refuse('off');
      if (cruise.mode === 'holding') {
        const lower = whole(cruise.setMs!) - stepMs;
        if (lower < CRUISE_LEAST_MS - 1e-9) return refuse('slow');
        cruise.setMs = lower;
        note(next, { kind: 'cruise-change', setMs: lower });
        return next;
      }
      const why = blocked();
      if (why) return refuse(why);
      if (next.speedMs < CRUISE_LEAST_MS) return refuse('slow');
      Object.assign(cruise, { mode: 'holding', setMs: Math.max(whole(next.speedMs), CRUISE_LEAST_MS), correctionN: 0 });
      note(next, { kind: 'cruise-set', setMs: cruise.setMs! });
      return next;
    }
    case 'resume': {
      if (cruise.mode === 'off') return refuse('off');
      if (cruise.mode === 'holding') {
        cruise.setMs = whole(cruise.setMs!) + stepMs;
        note(next, { kind: 'cruise-change', setMs: cruise.setMs });
        return next;
      }
      if (cruise.setMs === null) return refuse('nothing-set');
      const why = blocked();
      if (why) return refuse(why);
      if (next.speedMs < CRUISE_LEAST_MS) return refuse('slow');
      Object.assign(cruise, { mode: 'holding', correctionN: 0 });
      note(next, { kind: 'cruise-resume', setMs: cruise.setMs });
      return next;
    }
    case 'cancel':
      if (cruise.mode === 'holding') { cruise.mode = 'ready'; note(next, { kind: 'cruise-cancel', by: 'button' }); }
      return next;
  }
}

/** A fault is set off, or repaired if it is on. Faults are the lab's, not the driver's, so they leave an automatic run running. */
export function toggleFault(state: DriveState, id: FaultId): DriveState {
  const next = copy(state);
  next.faults[id] = !next.faults[id];
  note(next, { kind: next.faults[id] ? 'fault-on' : 'fault-off', fault: id });
  return next;
}

/** The part of a fault replaced, which repairs it; a fault already repaired stays as it is. */
export function repairFault(state: DriveState, id: FaultId): DriveState {
  return state.faults[id] ? toggleFault(state, id) : state;
}

/** A scan tool's Clear trouble codes (SAE J1979 service $04): every stored code and the freeze frame are erased, which
 * turns the check engine light off, and the controller's monitors start again from nothing, so a fault still there is
 * found again as its monitor first sees it: an engine over its limit at once, with a new thermostat or not, a failed
 * pedal sensor as soon as the pedal is pressed an eighth of the way and the two disagree, low oil pressure after
 * `OIL_CODE_S`, a misfire after another `MISFIRE_WINDOW_REVS`. */
export function clearCodes(state: DriveState): DriveState {
  const next = copy(state);
  const cleared = next.codes.map(item => item.code);
  const stillFaulty = cleared.filter(code => next.faults[faultOfCode(code)!.id]);
  const stillHot = cleared.filter(code => !stillFaulty.includes(code) && code === fault('overheating').code && next.coolantC >= HOT_LIMIT_C);
  next.codes = [];
  next.freezeFrame = null;
  Object.assign(next.controller, { hotLimit: false, oilLowS: 0, misfireRevs: 0, misfireCounted: false, cylinderCut: false, pedalFault: false });
  note(next, { kind: 'codes-cleared', cleared });
  next.lastClear = { t: next.t, cleared, stillFaulty, stillHot };
  if (cleared.some(code => !stillFaulty.includes(code) && !stillHot.includes(code))) next.serviced = true;
  return next;
}

/** The car standing with its engine idling in neutral, and the automatic run of the WLTC about to drive it. Faults,
 * stored codes and the coolant's temperature stay as they are. */
export function startAutomatic(state: DriveState, car: DriveCar): DriveState {
  const next = copy(state);
  Object.assign(next, {
    speedMs: 0, rpm: car.engine.idleRpm, running: true, gear: 'N', locked: false,
    pedals: { clutch: 0, brake: AUTO_HOLD_BRAKE, accelerator: 0 },
    cruise: { mode: 'off', setMs: null, correctionN: 0 },
    auto: { t: 0, shift: null, fuelKg: 0, distanceM: 0, furthestKmh: 0 },
  });
  next.controller = { ...freshController(), pedalFault: next.controller.pedalFault, hotLimit: next.controller.hotLimit, redHot: next.controller.redHot };
  note(next, { kind: 'auto-start' });
  return next;
}

/** A new drive, with what the driver and the technician have done so far kept. */
export function resetDrive(state: DriveState, car: DriveCar): DriveState {
  const fresh = startDrive(car);
  return {
    ...fresh, tookOver: state.tookOver, sawWarning: state.sawWarning, serviced: state.serviced,
    log: [{ t: 0, kind: 'reset' }, ...fresh.log], logged: fresh.logged + 1,
  };
}

/* The automatic run: a driver that follows the fuel step's run of the WLTC, its gear each second included. */

function driveAutomatically(state: DriveState, car: DriveCar, dt: number): void {
  const auto = state.auto!;
  const { road, model, engine } = car;
  const speeds = car.wltc.cycle.speedsKmh;
  const last = speeds.length - 1;
  const pedals = state.pedals;
  if (auto.t >= last) {
    note(state, { kind: 'auto-end', distanceKm: auto.distanceM / 1000, fuelKg: auto.fuelKg });
    state.auto = null;
    Object.assign(pedals, { clutch: 0, accelerator: 0, brake: AUTO_HOLD_BRAKE });
    return;
  }
  const second = Math.min(Math.floor(auto.t), last - 1);
  const targetMs = (speeds[second]! + (speeds[second + 1]! - speeds[second]!) * (auto.t - second)) / KMH;
  const want = Math.min(AUTO_MOST_MS2, Math.max(-AUTO_MOST_MS2, (speeds[second + 1]! - speeds[second]!) / KMH + (targetMs - state.speedMs) / AUTO_CLOSE_S));
  auto.furthestKmh = Math.max(auto.furthestKmh, Math.abs(targetMs - state.speedMs) * KMH);
  auto.fuelKg += state.fuelKgS * dt;
  auto.distanceM += Math.abs(state.speedMs) * dt;
  auto.t += dt;

  const plan = car.wltc.seconds[second]!;
  const wanted: Gear = plan.gear === null ? 'N' : plan.gear;
  const r = road.wheelRadiusM, gripN = model.grip * road.massKg * model.gravityMs2;
  const wheelsOnly = speedingUpMassKg(road, null);
  const brakeFor = (forceN: number): number => Math.min(1, Math.max(0, forceN / gripN));
  const shiftS = model.shiftSeconds;

  if (auto.shift) {
    // The clutch is down: halfway through, the lever goes across, and the engine is brought to the new gear's speed.
    const shift = auto.shift;
    shift.downS -= dt;
    if (shift.downS <= SHIFT_DOWN_SHARE * shiftS / 2) state.gear = shift.to;
    const targetRpm = Math.max(engine.idleRpm, rpmAt(car, shift.to, state.speedMs));
    pedals.clutch = 1;
    pedals.brake = 0;
    pedals.accelerator = shareFor(car, state.rpm, car.inertiaKgM2 * (targetRpm - state.rpm) * RAD_S_PER_RPM / Math.max(shift.downS, STEP_S));
    if (shift.downS <= 0) auto.shift = null;
    return;
  }
  if (wanted === 'N') {
    // Too slow for 1st with the clutch home: out of gear, on the brake.
    if (state.gear !== 'N') { pedals.clutch = 1; state.gear = 'N'; state.locked = false; return; }
    pedals.clutch = 0;
    pedals.accelerator = 0;
    pedals.brake = plan.state === 'stopped' && state.speedMs < STANDING_MS ? AUTO_HOLD_BRAKE
      : brakeFor(-(roadForceN(road, state.speedMs, model) + wheelsOnly * want));
    return;
  }
  if (state.gear !== wanted) {
    auto.shift = { to: wanted, downS: SHIFT_DOWN_SHARE * shiftS };
    pedals.clutch = 1;
    pedals.accelerator = 0;
    return;
  }
  const ratio = gearRatio(car, wanted);
  const gearboxRpm = rpmAt(car, wanted, state.speedMs);
  if (!state.locked && gearboxRpm < engine.idleRpm) {
    // Pulling away: the clutch slips to carry the torque that gives the speed wanted, and the engine makes that torque at idle.
    const forceN = roadForceN(road, state.speedMs, model) + wheelsOnly * want;
    const torqueNm = Math.max(forceN, 0) * r / (ratio * model.drivelineEfficiency);
    pedals.clutch = clutchPedalFor(car, torqueNm);
    pedals.accelerator = shareFor(car, state.rpm, torqueNm);
    pedals.brake = brakeFor(-forceN);
    return;
  }
  // In gear: the clutch is let out over what is left of a gear change, and the speed is held with the accelerator and the brake.
  pedals.clutch = state.locked ? 0 : Math.max(0, pedals.clutch - dt / ((1 - SHIFT_DOWN_SHARE) * shiftS));
  const forceN = roadForceN(road, state.speedMs, model) + (state.locked ? speedingUpMassKg(road, wanted) : wheelsOnly) * want;
  const eta = model.drivelineEfficiency;
  const torqueNm = forceN >= 0 ? forceN * r / (ratio * eta) : forceN * r * eta / ratio;
  const motor = motoring(car, state.rpm);
  pedals.accelerator = shareFor(car, state.rpm, torqueNm);
  pedals.brake = torqueNm >= motor ? 0 : brakeFor(motor * ratio / (r * eta) - forceN);
}

/* One step. */

function step(state: DriveState, car: DriveCar, dt: number): void {
  if (state.auto) driveAutomatically(state, car, dt);
  const { engine, road, model } = car;
  const c = state.controller, pedals = state.pedals, cruise = state.cruise;
  const r = road.wheelRadiusM, eta = model.drivelineEfficiency;

  // The accelerator's two sensors, and the controller's check that they agree.
  const [sensor1V, sensor2V] = pedalVolts(state);
  const agree = Math.abs(sensor1V - 2 * sensor2V) < PEDAL_PLAUSIBLE_V;
  if (!agree && !c.pedalFault) {
    c.pedalFault = true;
    store(state, fault('pedal-sensor').code);
    note(state, { kind: 'pedal-disagree', sensor1V, sensor2V });
    if (cruise.mode !== 'off') {
      if (cruise.mode === 'holding') note(state, { kind: 'cruise-cancel', by: 'pedal-sensor' });
      state.cruise = { mode: 'off', setMs: null, correctionN: 0 };
    }
  } else if (agree && c.pedalFault && !state.faults['pedal-sensor']) {
    c.pedalFault = false;
    note(state, { kind: 'pedal-agree' });
  }
  // With the sensors disagreeing the controller believes the lower of them.
  let pedal = c.pedalFault
    ? Math.min(pedals.accelerator, Math.max(0, (sensor2V - PEDAL_2_V[0]) / (PEDAL_2_V[1] - PEDAL_2_V[0])))
    : pedals.accelerator;
  const braking = pedals.brake > BRAKE_ON;
  c.bothPedalsS = braking && pedal > 0 ? c.bothPedalsS + dt : 0;
  if (c.bothPedalsS >= BRAKE_OVERRIDE_S) {
    if (!c.overriding) note(state, { kind: 'brake-override' });
    c.overriding = true;
    pedal = 0;
  } else c.overriding = false;

  // Cruise control lets go when the driver brakes or declutches, or the car can no longer be held.
  if (state.cruise.mode === 'holding') {
    const by: CancelCause | null = braking ? 'brake' : pedals.clutch > CLUTCH_CANCELS ? 'clutch' : !forward(state.gear) ? 'neutral' : null;
    if (by) {
      state.cruise.mode = 'ready';
      note(state, { kind: 'cruise-cancel', by });
      if (by === 'brake' || by === 'clutch') state.tookOver = true;
    }
  }
  let demand = pedal;
  if (state.cruise.mode === 'holding' && forward(state.gear) && state.running) {
    const ratio = gearRatio(car, state.gear);
    const set = state.cruise.setMs!;
    const want = Math.min(CRUISE_MOST_GAIN, Math.max(-CRUISE_MOST_LOSS, (set - state.speedMs) / CRUISE_CLOSE_S));
    const forceN = roadForceN(road, state.speedMs, model) + speedingUpMassKg(road, state.gear) * want + state.cruise.correctionN;
    const share = shareFor(car, state.rpm, forceN >= 0 ? forceN * r / (ratio * eta) : forceN * r * eta / ratio);
    // The correction only grows while cruise control is the one driving, so a held accelerator does not wind it up.
    if (share >= pedal && share > 0 && share < 1) {
      const grown = state.cruise.correctionN + CRUISE_CORRECTION * (set - state.speedMs) * dt;
      state.cruise.correctionN = Math.min(CRUISE_MOST_CORRECTION_N, Math.max(-CRUISE_MOST_CORRECTION_N, grown));
    }
    demand = Math.max(demand, share);
  }

  // The engine.
  const rpm = state.rpm;
  let torqueNm: number, fuelKgS: number;
  if (!state.running) {
    torqueNm = rpm > 0 ? motoring(car, rpm) : 0;
    fuelKgS = 0;
    state.calculatedLoad = 0;
  } else {
    const full = fullLoad(car, rpm), motor = motoring(car, rpm);
    let asked = motor + demand * (full - motor);
    asked = Math.max(asked, Math.min(full, Math.max(motor, IDLE_NM_PER_RPM * (engine.idleRpm - rpm))));
    const limit = Math.min(c.hotLimit ? HOT_TORQUE_SHARE : 1, c.pedalFault ? PEDAL_FAULT_TORQUE_SHARE : 1);
    asked = Math.min(asked, limit * full);
    if (rpm >= engine.fuelCutRpm) asked = motor;
    fuelKgS = fuelFor(car, rpm, asked);
    state.calculatedLoad = rpm > 0 ? fuelKgS / fuelFor(car, rpm, full) : 0;
    torqueNm = asked;
    if (state.faults.misfire) {
      // The cylinder that does not fire gives none of its share of the work but still turns against its friction and
      // pumping, and still gets its fuel until the controller cuts it.
      torqueNm = FIRING_SHARE * (asked - motor) + motor;
      if (c.cylinderCut) fuelKgS *= FIRING_SHARE;
    }
  }
  state.torqueNm = torqueNm;
  state.fuelKgS = fuelKgS;

  // The clutch, the gearbox and the road.
  const ratio = gearRatio(car, state.gear);
  const brakeN = pedals.brake * model.grip * road.massKg * model.gravityMs2;
  const holdN = rollingN(road, model) + brakeN;
  const airN = airDragN(road, Math.abs(state.speedMs), model);
  const wheelsOnly = speedingUpMassKg(road, null);
  const je = car.inertiaKgM2;
  const carries = ratio === 0 ? 0 : Math.min(clutchCarries(car, pedals.clutch), car.tractionN * r / (Math.abs(ratio) * eta));
  const v = state.speedMs;
  let omega = rpm * RAD_S_PER_RPM;
  let speed = v;
  // The car rolling on, with this force pushing it: what holds it back always opposes its motion, and standing it stays
  // standing until the push is more than its tires and brakes hold.
  const roll = (pushN: number, massKg: number): number => {
    const direction = Math.sign(v) || Math.sign(pushN);
    if (v === 0 && Math.abs(pushN) <= holdN) return 0;
    const next = v + (pushN - direction * (holdN + airN)) / massKg * dt;
    return v !== 0 && Math.sign(next) !== Math.sign(v) ? 0 : next;
  };
  let handled = false;
  if (ratio !== 0 && state.locked) {
    if (!state.running && Math.abs(v) < STANDING_MS / 10) {
      speed = 0;
      omega = 0;
      handled = true;
    } else {
      const direction = Math.sign(v) || Math.sign(ratio * torqueNm);
      // Together, engine and car speed up as one: k is the driveline's efficiency when the engine drives the wheels, and
      // its inverse when the wheels drive the engine, so the gearbox's losses always add to what holds the car back.
      const gain = (k: number): number => (k * torqueNm * ratio / r - direction * (holdN + airN)) / (wheelsOnly + k * je * ratio ** 2 / r ** 2);
      let k = eta, a = gain(k);
      let carried = torqueNm - je * ratio * a / r;
      if (carried * ratio * direction < 0) { k = 1 / eta; a = gain(k); carried = torqueNm - je * ratio * a / r; }
      // A clutch pressed down carries nothing, so it parts the engine from the wheels even when nothing passes between
      // them, as with an engine just started in gear.
      if (carries > 0 && Math.abs(carried) <= carries) {
        speed = v + a * dt;
        if (v !== 0 && Math.sign(speed) !== Math.sign(v)) speed = 0;
        omega = speed * ratio / r;
        handled = true;
      } else state.locked = false;
    }
  }
  if (!handled && ratio !== 0 && carries > 0) {
    const slip = omega - v * ratio / r;
    const carried = slip === 0 ? 0 : Math.sign(slip) * carries;
    omega += (torqueNm - carried) / je * dt;
    const pushN = carried * ratio / r;
    const along = pushN * (Math.sign(v) || Math.sign(pushN)) >= 0;
    speed = roll((along ? eta : 1 / eta) * pushN, wheelsOnly);
    const after = omega - speed * ratio / r;
    // The two sides of the clutch have met: from here they turn together while the clutch can carry what passes.
    if (slip !== 0 && Math.sign(after) !== Math.sign(slip)) { state.locked = true; omega = speed * ratio / r; }
  } else if (!handled) {
    state.locked = false;
    omega += torqueNm / je * dt;
    speed = roll(0, wheelsOnly);
  }
  state.speedMs = speed;
  state.rpm = Math.max(0, omega / RAD_S_PER_RPM);

  // The engine running, stalling and running out of fuel.
  state.tankL = Math.max(0, state.tankL - fuelKgS * dt / engine.fuel.densityKgL);
  if (state.running && (state.rpm < STALL_RPM || state.tankL <= 0)) {
    state.running = false;
    note(state, state.tankL <= 0 ? { kind: 'out-of-fuel' } : { kind: 'stall', speedMs: state.speedMs });
    if (state.cruise.mode !== 'off') {
      if (state.cruise.mode === 'holding') note(state, { kind: 'cruise-cancel', by: 'stall' });
      state.cruise = { mode: 'off', setMs: null, correctionN: 0 };
    }
  }

  // Oil pressure.
  state.oilBar = state.running ? oilFor(car, state.rpm, state.faults['oil-pressure']) : 0;
  c.oilLowS = state.running && state.oilBar < OIL_SWITCH_BAR ? c.oilLowS + dt : 0;
  if (c.oilLowS >= OIL_CODE_S && !state.codes.some(item => item.code === fault('oil-pressure').code)) {
    store(state, fault('oil-pressure').code);
    note(state, { kind: 'oil-low', bar: state.oilBar, rpm: state.rpm });
  }

  // The misfire monitor counts revolutions with the misfire, and the controller cuts the dead cylinder's fuel a window later.
  if (state.faults.misfire && state.running) {
    c.misfireRevs += state.rpm / 60 * dt;
    if (!c.misfireCounted && c.misfireRevs >= MISFIRE_WINDOW_REVS) {
      c.misfireCounted = true;
      store(state, fault('misfire').code);
      note(state, { kind: 'misfire-counted' });
    }
    if (!c.cylinderCut && c.misfireRevs >= CUT_REVS) { c.cylinderCut = true; note(state, { kind: 'cylinder-cut' }); }
  } else if (!state.faults.misfire && (c.misfireCounted || c.misfireRevs > 0)) {
    if (c.cylinderCut) note(state, { kind: 'cylinder-restored' });
    Object.assign(c, { misfireRevs: 0, misfireCounted: false, cylinderCut: false });
  }

  // The coolant: the engine's heat in, the radiator's and the engine's surface's out.
  const heatW = state.running ? fuelKgS * engine.fuel.lowerHeatingValueMjKg * 1e6 * alongMap(car, mapRpm(engine, state.rpm), car.coolantShare) : 0;
  const airMs = Math.max(Math.abs(state.speedMs), state.fan ? FAN_AIR_MS : STILL_AIR_MS);
  const radiatorWK = car.radiatorWK * (airMs / car.topSpeedMs) ** AIR_SPEED_POWER;
  const open = state.faults.overheating ? 0 : Math.min(1, Math.max(0, (state.coolantC - THERMOSTAT_OPENS_C) / (THERMOSTAT_OPEN_C - THERMOSTAT_OPENS_C)));
  const lostW = (radiatorWK * open + SURFACE_W_K) * (state.coolantC - car.airC);
  state.coolantC = Math.min(COOLANT_MOST_C, state.coolantC + (heatW - lostW) / car.heatCapacityJK * dt);
  if (!c.hotLimit && state.coolantC >= HOT_LIMIT_C) {
    c.hotLimit = true;
    store(state, fault('overheating').code);
    note(state, { kind: 'hot-limit', coolantC: state.coolantC });
  } else if (c.hotLimit && state.coolantC < HOT_LIFTED_C) {
    c.hotLimit = false;
    note(state, { kind: 'hot-lifted', coolantC: state.coolantC });
  }
  const redHot = state.coolantC >= RED_HOT_C;
  if (redHot && !c.redHot) note(state, { kind: 'hot-red', coolantC: state.coolantC });
  c.redHot = redHot;
  state.fan = state.running && (c.hotLimit || state.coolantC >= FAN_ON_C || (state.fan && state.coolantC > FAN_OFF_C));

  state.t += dt;
  if (!state.sawWarning && Object.keys(lightsOf(state)).length) state.sawWarning = true;
}

/** The drive this many seconds on, in steps of `STEP_S`. */
export function advance(state: DriveState, car: DriveCar, seconds: number): DriveState {
  const next = copy(state);
  const total = next.carryS + seconds;
  const steps = Math.floor(total / STEP_S + 1e-9);
  for (let i = 0; i < steps; i++) step(next, car, STEP_S);
  next.carryS = Math.max(0, total - steps * STEP_S);
  return next;
}

/** Fuel use as it is now, in L/100 km, or in L/h with the car under walking pace. */
export function fuelNow(state: DriveState, car: DriveCar): { lPer100Km: number } | { lPerH: number } {
  const lPerS = state.fuelKgS / car.engine.fuel.densityKgL;
  return Math.abs(state.speedMs) * KMH < 5 ? { lPerH: lPerS * 3600 } : { lPer100Km: lPerS / Math.abs(state.speedMs) * 100_000 };
}
