/* Road-load screening for a car on a level road in still air: the textbook balance of
 * power against drag and rolling resistance. It is a best case worked from assumed
 * figures, never a simulation. SI units throughout: kg, m/s, W, N. */

export const GRAVITY = 9.80665;

export interface RoadLoad {
  massKg: number;
  dragCoefficient: number;
  frontalAreaM2: number;
  rollingResistance: number;
  airDensity: number;
}

export interface Launch extends RoadLoad {
  wheelPowerW: number;
  tireGrip: number;
  /** Share of the car's weight on the driven wheels. */
  drivenShare: number;
}

/** Drag plus rolling resistance at a speed. */
export const resistanceN = (load: RoadLoad, speedMs: number): number =>
  0.5 * load.airDensity * load.dragCoefficient * load.frontalAreaM2 * speedMs * speedMs
  + load.rollingResistance * load.massKg * GRAVITY;

/** Power the engine or motor must give to hold a speed. */
export const powerNeededW = (load: RoadLoad, speedMs: number, efficiency: number): number =>
  resistanceN(load, speedMs) * speedMs / efficiency;

/** The speed at which resistance takes all the power at the wheels. No gearing, rev or
 * grip limit is applied, so a real car goes no faster than this on the same figures. */
export function topSpeedMs(load: RoadLoad, wheelPowerW: number): number {
  let low = 0, high = 1;
  const short = (speed: number) => resistanceN(load, speed) * speed < wheelPowerW;
  while (short(high) && high < 1e6) high *= 2;
  for (let step = 0; step < 100; step++) {
    const middle = (low + high) / 2;
    if (short(middle)) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

/** The speed below which grip, not power, limits the push. */
export const gripLimitedToMs = ({ wheelPowerW, tireGrip, drivenShare, massKg }: Launch): number =>
  wheelPowerW / (tireGrip * massKg * GRAVITY * drivenShare);

const STEPS = 400;
/** Simpson's rule over an even number of steps. */
function integral(value: (speed: number) => number, from: number, to: number): number {
  const step = (to - from) / STEPS;
  let sum = value(from) + value(to);
  for (let i = 1; i < STEPS; i++) sum += value(from + i * step) * (i % 2 ? 4 : 2);
  return sum * step / 3;
}

/** Time from rest to a speed with all the power available at every speed, so with no
 * gear changes and nothing spent spinning up the drivetrain. Null when the car never
 * gets there. */
export function timeToSpeedS(launch: Launch, targetMs: number): number | null {
  const grip = launch.tireGrip * launch.massKg * GRAVITY * launch.drivenShare;
  const net = (speed: number) => Math.min(grip, speed > 0 ? launch.wheelPowerW / speed : grip) - resistanceN(launch, speed);
  // The push never grows with speed, so if it is left over at the target it was all the way there.
  if (!(net(targetMs) > 0)) return null;
  const change = Math.min(gripLimitedToMs(launch), targetMs);
  const time = (speed: number) => launch.massKg / net(speed);
  // Split where the limit changes hands, so each piece is smooth.
  return integral(time, 0, change) + (targetMs > change ? integral(time, change, targetMs) : 0);
}
