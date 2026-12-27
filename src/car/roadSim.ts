import { massKg, spoilerPitch, tireSize, type BodyZoneId, type CarDesign, type CarSpec, type EngineSpec } from './design';
import { cycleModel, fullLoadCurve, fullLoadTorque, peak, type EngineMap } from './engineSim';

/* The drag coefficient, built up from the body's shape by the drag rating method: every zone of the body has a form, the
 * form has a rating, and each point of rating adds the same drag. The wheels and the drag that comes with lift are added
 * on their own, and the roof spoiler's angle changes the rear end's share by what a study of a simplified hatchback found.
 * The method, its ratings, the study and their accuracy are in docs/car-figures.md. */

/** What one point of a zone's rating adds to the drag coefficient. */
const CD_PER_RATING = 0.0095;
/** Lift-induced drag is this times the lift coefficient squared. */
const INDUCED_PER_LIFT_SQUARED = 0.035;
/** In a wheel's drag, what is added to the square of the tire's width over its diameter. */
const WHEEL_SLENDERNESS = 0.02;
/** The drag coefficient of the spoiler study's body with no spoiler. */
const SPOILER_STUDY_CD = 0.265;
/** What a roof spoiler did to that body's drag, as a share of it, at the pitch angles the study gives in words: a spoiler
 * in line with the roof lowered it, one tilted up 5° left it as it was, and one tilted up 15° raised it. */
const SPOILER_STUDY_CHANGE: readonly (readonly [number, number])[] = [[0, -0.03], [5, 0], [15, 0.11]];
/** The pitch angles the study reports, in degrees up from the line of the roof. */
export const spoilerStudyPitches: readonly number[] = SPOILER_STUDY_CHANGE.map(([deg]) => deg);

/** What the roof spoiler adds to the drag coefficient at this pitch, on straight lines between the study's angles. The
 * MF-1 is taken to gain or lose the same drag coefficient as the study's body did, which is an assumption. */
export function spoilerCd(pitchDeg: number): number {
  const pitch = Math.min(Math.max(pitchDeg, spoilerPitch.leastDeg), spoilerPitch.mostDeg);
  const after = Math.max(1, SPOILER_STUDY_CHANGE.findIndex(([deg]) => deg >= pitch));
  const [[fromDeg, from], [toDeg, to]] = [SPOILER_STUDY_CHANGE[after - 1]!, SPOILER_STUDY_CHANGE[after]!];
  return SPOILER_STUDY_CD * (from + (to - from) * (pitch - fromDeg) / (toDeg - fromDeg));
}

export type DragFeatureId = 'front' | 'screen' | 'roof' | 'rear' | 'underbody' | 'surface' | 'cooling' | 'wheels' | 'lift';
/** One thing that adds drag: a zone of the body with its form and rating, or an axle's wheels, the lift or the roof spoiler, which have no rating. */
export interface DragLine { name: string; form: string; rating: number | null; cd: number }
/** A part of the car a person can point at, with the lines of the method that belong to it. */
export interface DragFeature { id: DragFeatureId; name: string; cd: number; lines: DragLine[] }
export interface DragBuildUp { features: DragFeature[]; cd: number }

const ratedFeatures: readonly { id: DragFeatureId; name: string; zones: readonly (readonly [BodyZoneId, string])[] }[] = [
  { id: 'front', name: 'Front end', zones: [['frontPlan', 'Front, seen from above'], ['frontElevation', 'Front, seen from the side']] },
  { id: 'screen', name: 'Cowl and windscreen', zones: [['scuttle', 'Cowl and fenders, in cross-section'], ['windscreenPlan', 'Windscreen, seen from above'], ['windscreenPeak', 'Windscreen’s top edge']] },
  { id: 'roof', name: 'Roof', zones: [['roofPlan', 'Roof, seen from above']] },
  { id: 'rear', name: 'Rear end', zones: [['rearEnd', 'Rear window and tail'], ['rearQuarters', 'Lower rear corners']] },
  { id: 'underbody', name: 'Underbody', zones: [['underbody', 'Floor']] },
  { id: 'surface', name: 'Surface and mirrors', zones: [['surface', 'Skin, glass and mirrors']] },
  { id: 'cooling', name: 'Cooling air', zones: [['coolingAir', 'Air through the radiator and engine bay']] },
];

/** The drag coefficient of the car, feature by feature, with the roof spoiler at this pitch. The features' shares add up to it. */
export function dragBuildUp(car: CarSpec, spoilerPitchDeg: number = car.aero.spoilerPitchDeg): DragBuildUp {
  const { zones, wheels, liftCoefficient } = car.aero;
  const features: DragFeature[] = ratedFeatures.map(feature => {
    const lines = feature.zones.map(([zone, name]): DragLine => ({ name, form: zones[zone].form, rating: zones[zone].rating, cd: CD_PER_RATING * zones[zone].rating }));
    if (feature.id === 'rear') lines.push({ name: 'Roof spoiler', form: spoilerPitchDeg ? `Tilted up ${spoilerPitchDeg}°` : 'In line with the roof', rating: null, cd: spoilerCd(spoilerPitchDeg) });
    return { id: feature.id, name: feature.name, lines, cd: lines.reduce((sum, line) => sum + line.cd, 0) };
  });
  const tire = tireSize(car.tire.size);
  const slenderness = (tire.widthMm / tire.diameterMm) ** 2;
  const axle = 2 * wheels.constant * slenderness / (slenderness + WHEEL_SLENDERNESS);
  features.push({
    id: 'wheels', name: 'Wheels and arches', cd: 2 * axle,
    lines: ['Front wheels', 'Rear wheels'].map(name => ({ name, form: wheels.form, rating: null, cd: axle })),
  });
  const induced = INDUCED_PER_LIFT_SQUARED * liftCoefficient ** 2;
  features.push({ id: 'lift', name: 'Lift', cd: induced, lines: [{ name: 'Drag that comes with lift', form: `Lift coefficient ${liftCoefficient}`, rating: null, cd: induced }] });
  return { features, cd: features.reduce((sum, feature) => sum + feature.cd, 0) };
}

/** Parts of a whole as they read to this many decimals, adding up to the whole as it reads: each part is rounded down and
 * what is left over goes to the parts that lost the most by it, so a list of shares never disagrees with its own total. */
export function roundedToAdd(parts: readonly number[], decimals: number): number[] {
  const unit = 10 ** decimals;
  const exact = parts.map(part => part * unit);
  const shown = exact.map(Math.floor);
  const order = exact.map((value, i) => [value - shown[i]!, i] as const).sort((a, b) => b[0] - a[0]);
  const whole = Math.round(exact.reduce((sum, value) => sum + value, 0));
  for (let left = whole - shown.reduce((sum, value) => sum + value, 0), k = 0; left > 0; left--, k++) shown[order[k % order.length]![1]]!++;
  return shown.map(value => value / unit);
}

/** The build-up as it reads to four decimals: each feature's share, and the total those shares add up to. */
export function shownShares(build: DragBuildUp): { shares: number[]; total: number } {
  const shares = roundedToAdd(build.features.map(feature => feature.cd), 4);
  return { shares, total: Math.round(shares.reduce((sum, share) => sum + share, 0) * 1e4) / 1e4 };
}

/* The car on a level road in still air. */

/** The constants the car is taken down the road with. Each has its source, or says it is an assumption, in docs/car-figures.md. */
export interface RoadModel {
  airDensityKgM3: number;
  gravityMs2: number;
  /** The driver aboard for every figure here; the parts list's curb mass has no one in the car. */
  driverKg: number;
  /** Share of the engine's work that reaches the road through the gearbox, the final drive and the drive shafts. */
  drivelineEfficiency: number;
  /** The most the driven tires push with on a dry road, as a share of the load on them. */
  grip: number;
  /** How long a gear change leaves the car without drive. */
  shiftSeconds: number;
}

export const roadModel: RoadModel = {
  // The air the engine is simulated in, so the car meets the same air its engine breathes.
  airDensityKgM3: cycleModel.ambientPa / (cycleModel.airGasConstant * cycleModel.ambientK),
  gravityMs2: 9.80665,
  driverKg: 75,
  drivelineEfficiency: 0.93,
  grip: 0.9,
  shiftSeconds: 0.5,
};

/** What of the car the road sees. Gears count from 1. */
export interface RoadCar {
  massKg: number;
  dragAreaM2: number;
  rollingResistance: number;
  wheelRadiusM: number;
  gearRatios: readonly number[];
  finalDrive: number;
  /** Share of the car's weight on the driven wheels at rest. */
  drivenShare: number;
  wheelbaseM: number;
  centerOfGravityHeightM: number;
}

/** The designed car with its driver aboard and this drag coefficient. */
export function roadCar(design: CarDesign, dragCoefficient: number, model: RoadModel = roadModel): RoadCar {
  const { car, drivetrain } = design;
  return {
    massKg: massKg(design.parts) + model.driverKg,
    dragAreaM2: dragCoefficient * car.frontalAreaM2,
    rollingResistance: car.tire.rollingResistance,
    wheelRadiusM: car.tire.rollingRadiusMm / 1000,
    gearRatios: drivetrain.gearRatios,
    finalDrive: drivetrain.finalDrive,
    drivenShare: car.frontAxleShare,
    wheelbaseM: car.wheelbaseMm / 1000,
    centerOfGravityHeightM: car.centerOfGravityHeightMm / 1000,
  };
}

export const KMH = 3.6;
export const RAD_S_PER_RPM = Math.PI / 30;

/** The air's drag at this speed, in newtons. */
export const airDragN = (car: RoadCar, speedMs: number, model: RoadModel = roadModel): number => 0.5 * model.airDensityKgM3 * car.dragAreaM2 * speedMs ** 2;
/** What the tires take to roll, in newtons, the same at any speed. */
export const rollingN = (car: RoadCar, model: RoadModel = roadModel): number => car.rollingResistance * car.massKg * model.gravityMs2;
/** The force that holds the car back at this speed. */
export const roadForceN = (car: RoadCar, speedMs: number, model: RoadModel = roadModel): number => airDragN(car, speedMs, model) + rollingN(car, model);
/** The power at the wheels that holds this speed. */
export const roadPowerKw = (car: RoadCar, speedMs: number, model: RoadModel = roadModel): number => roadForceN(car, speedMs, model) * speedMs / 1000;

/** The engine's turns for each turn of the wheels in this gear: the gear's ratio times the final drive's. */
export const overall = (car: RoadCar, gear: number): number => car.gearRatios[gear - 1]! * car.finalDrive;
/** Road speed at this engine speed in this gear, with the clutch home. */
export const roadSpeedMs = (car: RoadCar, gear: number, rpm: number): number => rpm * RAD_S_PER_RPM * car.wheelRadiusM / overall(car, gear);
export const engineRpmAt = (car: RoadCar, gear: number, speedMs: number): number => speedMs * overall(car, gear) / (car.wheelRadiusM * RAD_S_PER_RPM);

/** Power at the wheels with the throttle wide open at this engine speed. */
export const wheelPowerKw = (map: EngineMap, rpm: number, model: RoadModel = roadModel): number =>
  model.drivelineEfficiency * fullLoadTorque(map, rpm) * rpm * RAD_S_PER_RPM / 1000;

export interface GearPoint { rpm: number; speedMs: number; wheelKw: number }
/** Power at the wheels in one gear at every speed the engine was simulated at. */
export const gearCurve = (car: RoadCar, map: EngineMap, gear: number, model: RoadModel = roadModel): GearPoint[] =>
  map.columns.map(({ rpm }) => ({ rpm, speedMs: roadSpeedMs(car, gear, rpm), wheelKw: wheelPowerKw(map, rpm, model) }));

/** The fastest a gear takes the car, and what stops it there: the redline, or the road taking all the power there is. */
export interface GearTop { gear: number; speedMs: number; rpm: number; limit: 'redline' | 'power' }

/** How far apart the engine speeds are that the search for a gear's top speed looks at before it closes in. */
const SEARCH_RPM = 50;

/** The fastest speed the car holds in this gear, or nothing if the gear is too tall to hold any speed with the clutch home. */
export function topSpeedInGear(car: RoadCar, engine: EngineSpec, map: EngineMap, gear: number, model: RoadModel = roadModel): GearTop | null {
  const spare = (rpm: number): number => wheelPowerKw(map, rpm, model) - roadPowerKw(car, roadSpeedMs(car, gear, rpm), model);
  const at = (rpm: number, limit: GearTop['limit']): GearTop => ({ gear, rpm, speedMs: roadSpeedMs(car, gear, rpm), limit });
  if (spare(engine.redlineRpm) >= 0) return at(engine.redlineRpm, 'redline');
  for (let above = engine.redlineRpm, below = above - SEARCH_RPM; below >= engine.idleRpm; above = below, below -= SEARCH_RPM) {
    if (spare(below) < 0) continue;
    let low = below, high = above;
    while (high - low > 0.01) {
      const middle = (low + high) / 2;
      if (spare(middle) >= 0) low = middle; else high = middle;
    }
    return at(low, 'power');
  }
  return null;
}

export const topSpeeds = (car: RoadCar, engine: EngineSpec, map: EngineMap, model: RoadModel = roadModel): (GearTop | null)[] =>
  car.gearRatios.map((_ratio, index) => topSpeedInGear(car, engine, map, index + 1, model));
/** The car's top speed: the fastest of its gears. */
export const fastest = (tops: readonly (GearTop | null)[]): GearTop =>
  tops.filter(top => top !== null).reduce((best, top) => (top.speedMs > best.speedMs ? top : best));

/* From a standing start. */

/** The share of the car's mass its wheels, brakes and shafts add to what has to be sped up, whatever the gear. */
const WHEELS_MASS_SHARE = 0.04;
/** What the engine, flywheel and clutch add to it, for each unit of the overall gear ratio squared. */
const ENGINE_MASS_SHARE = 0.0025;
/** The mass to be sped up to gain speed, in kg: the car's, with what its wheels, brakes and shafts add and, with a gear
 * engaged and the clutch home, what the engine's turning parts add through that gear. Nothing for the engine while it
 * is out of gear or its clutch slips, since its speed then does not follow the car's. */
export const speedingUpMassKg = (car: RoadCar, gear: number | null): number =>
  car.massKg * (1 + WHEELS_MASS_SHARE + (gear === null ? 0 : ENGINE_MASS_SHARE * overall(car, gear) ** 2));
/** The moment of inertia of the engine's turning parts, flywheel and clutch, in kg·m²: the one that, seen through any
 * gear's overall ratio G at the wheels, adds `ENGINE_MASS_SHARE` × G² of the car's mass, so a simulation that turns the
 * engine on its own speeds the car up as `speedingUpMassKg` does once the clutch is home. */
export const engineInertiaKgM2 = (car: RoadCar): number => ENGINE_MASS_SHARE * car.massKg * car.wheelRadiusM ** 2;
const STEP_SECONDS = 0.002;
/** Under this, in m/s², the car is taken to have stopped gaining speed: near its top speed the gain only ever shrinks, so
 * a run to a speed it cannot hold would otherwise never end. A thousandth of gravity. */
const LEAST_GAIN = 0.01;

export interface Sprint { seconds: number; gears: number[] }

/** The time from rest to this speed with the throttle wide open: the clutch slips with the engine held where its torque
 * peaks until the car has caught up with it, each gear is held to the redline, and the driven tires never push harder
 * than they grip. Nothing if the car cannot reach the speed. */
export function sprint(car: RoadCar, engine: EngineSpec, map: EngineMap, toMs: number, model: RoadModel = roadModel): Sprint | null {
  const weightN = car.massKg * model.gravityMs2;
  // Speeding up moves weight off the front wheels: the push at the limit is grip × (front load − push × height / wheelbase).
  const gripN = model.grip * weightN * car.drivenShare / (1 + model.grip * car.centerOfGravityHeightM / car.wheelbaseM);
  const wheelsOnly = speedingUpMassKg(car, null);
  const launchRpm = peak(fullLoadCurve(map), point => point.torqueNm).rpm;
  let seconds = 0, speed = 0, gear = 1;
  const gears = [1];
  while (speed < toMs) {
    const turning = engineRpmAt(car, gear, speed);
    if (turning >= engine.redlineRpm) {
      if (gear === car.gearRatios.length) return null;
      // No drive during the change: the road slows the car.
      for (let left = model.shiftSeconds; left > 0; left -= STEP_SECONDS) speed -= roadForceN(car, speed, model) / wheelsOnly * Math.min(left, STEP_SECONDS);
      seconds += model.shiftSeconds;
      gears.push(++gear);
      continue;
    }
    const slipping = turning < launchRpm && gear === 1;
    const rpm = slipping ? launchRpm : turning;
    const engineN = model.drivelineEfficiency * fullLoadTorque(map, rpm) * overall(car, gear) / car.wheelRadiusM;
    const road = roadForceN(car, speed, model);
    const geared = speedingUpMassKg(car, slipping ? null : gear);
    const gain = Math.min((engineN - road) / geared, (gripN - road) / wheelsOnly);
    if (gain < LEAST_GAIN) return null;
    const step = Math.min(STEP_SECONDS, (toMs - speed) / gain);
    speed += gain * step;
    seconds += step;
    if (step < STEP_SECONDS) break;
  }
  return { seconds, gears };
}
