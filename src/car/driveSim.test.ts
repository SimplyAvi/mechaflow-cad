import { describe, expect, it } from 'vitest';
import { mf1 } from './design';
import { cycleDistanceKm, cycleFigures, driveCycle } from './cycleSim';
import { fullLoadTorque, mapFuelKgS, simulateMap } from './engineSim';
import {
  STEP_S, advance, driveCar, fault, faults, lightsOf, messageOf, moveLever, pressCruise, pressStart, resetDrive, setPedal, startAutomatic,
  startDrive, toggleFault, type DriveState, type FaultId, type Gear, type LogLine,
} from './driveSim';

/* The ask is a driver's seat for the MF-1: "the control aspects as well for a human intervening", which the car lab's
 * step 5 was planned as: drive with the pedals and the gear lever, let cruise control or an automatic run drive, take
 * over, and set off four faults to see the warnings and what the engine controller does. These test each of those
 * against figures typed from data/cars/mf1.json, worked out by hand in the comments, or read from the simulated map and
 * the fuel step, whose own tests pin them. */

const map = simulateMap(mf1.engine);
const car = driveCar(mf1, map);
const KMH_STEP = 1 / 3.6;
const MPH_STEP = 1609.344 / 3600;
const kmh = (state: DriveState): number => state.speedMs * 3.6;
const last = (state: DriveState): LogLine => state.log[state.log.length - 1]!;
/** The drive this long on, a second at a time, with what each second looked like. */
function over(state: DriveState, seconds: number, each: (state: DriveState) => void = () => {}): DriveState {
  let now = state;
  for (let t = 0; t < seconds; t++) { now = advance(now, car, 1); each(now); }
  return now;
}
/** The drive on, in steps of `stepS`, until `reached` holds or `mostS` seconds have gone by. */
function until(state: DriveState, reached: (state: DriveState) => boolean, mostS: number, stepS = 0.5): DriveState {
  let now = state;
  for (let t = 0; t < mostS && !reached(now); t += stepS) now = advance(now, car, stepS);
  return now;
}
const press = (state: DriveState, pedal: 'clutch' | 'brake' | 'accelerator', value: number): DriveState => setPedal(state, pedal, value);
/** The car standing, its engine idling in neutral with the clutch and brake let go. */
function standing(): DriveState {
  let state = pressCruise(startDrive(car), 'cancel', KMH_STEP);
  state = moveLever(press(state, 'clutch', 1), car, 'N');
  state = over(press(state, 'brake', 1), 10);
  return press(press(state, 'brake', 0), 'clutch', 0);
}
const lit = (state: DriveState): string[] => Object.keys(lightsOf(state)).sort();
const feedsOf = (id: FaultId): string[] => mf1.parts.find(part => part.id === fault(id).foundBy)!.feeds;

describe('cruise control', () => {
  it('holds 100 km/h in 6th at 2,397 rpm on 45.9 N·m, burning what the map gives there, with no light on', () => {
    // 100 km/h is 27.78 m/s, and 6th turns the engine 0.69 × 4.06 = 2.8014 times each wheel turn of 0.31 m radius:
    // 27.78 / 0.31 × 2.8014 = 251.0 rad/s = 2,397 rpm. The road: air 0.5 × 1.158 kg/m³ × (0.304 × 2.21 m²) × 27.78² =
    // 300.0 N and rolling 0.007 × 1,245.8 kg × 9.807 = 85.5 N; through 93 % of the driveline,
    // 385.5 × 0.31 / (2.8014 × 0.93) = 45.87 N·m at the flywheel.
    const start = startDrive(car);
    expect([kmh(start), start.gear, start.cruise.mode]).toEqual([100, 6, 'holding']);
    expect(start.rpm).toBeCloseTo(2397.1, 1);
    const later = over(start, 600);
    expect(kmh(later)).toBeCloseTo(100, 1);
    expect(later.torqueNm).toBeCloseTo(45.87, 1);
    expect(later.fuelKgS).toBeCloseTo(mapFuelKgS(map, later.rpm, later.torqueNm)!.fuelKgS, 9);
    // With nothing wrong the thermostat holds the coolant inside its opening range, 88 to 98 °C.
    expect(later.coolantC).toBeGreaterThan(88);
    expect(later.coolantC).toBeLessThan(98);
    expect(lit(later)).toEqual([]);
  });

  it('lets go when the brake is pressed, keeping the set speed, and RES + brings the car back to it', () => {
    let state = advance(press(startDrive(car), 'brake', 0.3), car, 0.1);
    expect(state.cruise).toMatchObject({ mode: 'ready', setMs: 100 / 3.6 });
    expect(last(state)).toMatchObject({ kind: 'cruise-cancel', by: 'brake' });
    state = over(press(state, 'brake', 0), 3);
    expect(kmh(state)).toBeLessThan(99);
    state = pressCruise(state, 'resume', KMH_STEP);
    expect(last(state)).toMatchObject({ kind: 'cruise-resume', setMs: 100 / 3.6 });
    expect(kmh(over(state, 60))).toBeCloseTo(100, 1);
  });

  it('lets go when the clutch is pressed or CANCEL is, and holds nothing while the brake or the clutch is down', () => {
    let state = advance(press(startDrive(car), 'clutch', 0.5), car, STEP_S);
    expect(state.cruise.mode).toBe('ready');
    expect(last(state)).toMatchObject({ kind: 'cruise-cancel', by: 'clutch' });
    state = pressCruise(state, 'resume', KMH_STEP);
    expect([state.cruise.mode, last(state)]).toEqual(['ready', expect.objectContaining({ kind: 'cruise-refused', why: 'clutch' })]);
    state = pressCruise(press(press(state, 'clutch', 0), 'brake', 0.5), 'set', KMH_STEP);
    expect([state.cruise.mode, last(state)]).toEqual(['ready', expect.objectContaining({ kind: 'cruise-refused', why: 'brake' })]);
    state = pressCruise(startDrive(car), 'cancel', KMH_STEP);
    expect(state.cruise).toMatchObject({ mode: 'ready', setMs: 100 / 3.6 });
    expect(last(state)).toMatchObject({ kind: 'cruise-cancel', by: 'button' });
  });

  it('steps the set speed by one unit of the speedometer with SET − and RES +: 1 km/h, or 1 mph', () => {
    let state = pressCruise(startDrive(car), 'set', KMH_STEP);
    expect(state.cruise.setMs! * 3.6).toBeCloseTo(99, 9);
    state = pressCruise(state, 'resume', KMH_STEP);
    expect(state.cruise.setMs! * 3.6).toBeCloseTo(100, 9);
    // 100 km/h reads 62.14 mph, so a mile an hour less is 61 mph and two more from there 63 mph.
    state = pressCruise(startDrive(car), 'set', MPH_STEP);
    expect(state.cruise.setMs! / MPH_STEP).toBeCloseTo(61, 9);
    state = pressCruise(pressCruise(state, 'resume', MPH_STEP), 'resume', MPH_STEP);
    expect(state.cruise.setMs! / MPH_STEP).toBeCloseTo(63, 9);
  });

  it('sets no speed under 30 km/h, and SET − lowers it no further', () => {
    let state = startDrive(car);
    // From 100 km/h, 70 presses reach 30 km/h and the 71st is refused.
    for (let k = 0; k < 71; k++) state = pressCruise(state, 'set', KMH_STEP);
    expect(state.cruise.setMs! * 3.6).toBeCloseTo(30, 9);
    expect(last(state)).toMatchObject({ kind: 'cruise-refused', why: 'slow' });
    state = over(press(pressCruise(state, 'cancel', KMH_STEP), 'brake', 0.2), 1);
    state = until(state, now => kmh(now) <= 28, 60, 0.1);
    expect(kmh(state)).toBeLessThanOrEqual(28);
    state = pressCruise(press(state, 'brake', 0), 'set', KMH_STEP);
    expect(state.cruise.mode).toBe('ready');
    expect(last(state)).toMatchObject({ kind: 'cruise-refused', why: 'slow' });
  });

  it('lets the accelerator take the car past the set speed, and brings it back down to it once let go, never running on', () => {
    let state = over(press(startDrive(car), 'accelerator', 0.8), 5);
    expect(kmh(state)).toBeGreaterThan(104);
    expect(state.cruise.mode).toBe('holding');
    const released = kmh(state);
    let fastest = 0;
    state = over(press(state, 'accelerator', 0), 60, now => { fastest = Math.max(fastest, kmh(now)); });
    expect(fastest).toBeLessThanOrEqual(released);
    expect(state.cruise.mode).toBe('holding');
    expect(kmh(state)).toBeCloseTo(100, 1);
  });

  it('lets the brake win once it has been held over the accelerator for a second, cutting the engine’s torque', () => {
    let state = press(press(pressCruise(startDrive(car), 'cancel', KMH_STEP), 'accelerator', 0.6), 'brake', 0.3);
    state = advance(state, car, 0.5);
    expect(state.torqueNm).toBeGreaterThan(0);
    state = advance(state, car, 0.6);
    expect(state.torqueNm).toBeLessThan(0);
    expect(state.log.some(line => line.kind === 'brake-override')).toBe(true);
  });
});

describe('the automatic run', () => {
  it('drives the whole WLTC on the fuel step’s gears, within 3 km/h of it and never stalling, on its fuel within 4 %', () => {
    const run = car.wltc;
    let state = startAutomatic(startDrive(car), car);
    let stalled = false, furthest = 0;
    const offGear: number[] = [];
    // Half a second into each second any gear change the run asked for at its start is done: the clutch is down for
    // 0.3 s of the 0.5 s a change takes, and the lever goes across halfway through that.
    state = advance(state, car, 0.5);
    for (let t = 0; state.auto; t++) {
      const wanted: Gear = run.seconds[t]?.gear ?? 'N';
      if (run.seconds[t] && state.gear !== wanted) offGear.push(t);
      furthest = state.auto.furthestKmh;
      state = advance(state, car, 1);
      stalled ||= !state.running;
    }
    expect(stalled).toBe(false);
    expect(offGear).toEqual([]);
    expect(furthest).toBeLessThan(3);
    const end = state.log.find(line => line.kind === 'auto-end')! as Extract<LogLine, { kind: 'auto-end' }>;
    expect(end.distanceKm).toBeCloseTo(cycleDistanceKm(driveCycle('wltc')), 2);
    const lPer100Km = end.fuelKg / mf1.engine.fuel.densityKgL / end.distanceKm * 100;
    const fuelStep = cycleFigures(mf1.engine, mf1.car.fuelTankL, run).lPer100Km;
    expect(Math.abs(lPer100Km / fuelStep - 1)).toBeLessThan(0.04);
  });

  it('hands the car to the driver at the first press of a pedal or move of the lever, and says when', () => {
    const driving = over(startAutomatic(startDrive(car), car), 100);
    expect(driving.auto).not.toBeNull();
    const taken = press(driving, 'accelerator', 0.2);
    expect([taken.auto, taken.tookOver, taken.pedals.accelerator]).toEqual([null, true, 0.2]);
    expect(last(taken)).toMatchObject({ kind: 'take-over', by: 'accelerator', speedMs: driving.speedMs });
    expect((last(taken) as Extract<LogLine, { kind: 'take-over' }>).cycleS).toBeCloseTo(100, 6);
    expect(moveLever(driving, car, 'N').auto).toBeNull();
    // A fault is the lab's, not the driver's: the run drives on.
    expect(toggleFault(driving, 'misfire').auto).not.toBeNull();
  });
});

describe('the faults and what the engine controller does', () => {
  it('overheats with the thermostat stuck shut: fan on, torque limited to half at 112 °C, the red light at 120 °C', () => {
    let state = toggleFault(startDrive(car), 'overheating');
    state = until(state, now => now.coolantC >= 112, 600);
    expect(state.codes.map(item => item.code)).toEqual(['P0217']);
    expect([state.fan, lit(state)]).toEqual([true, ['check-engine']]);
    expect(messageOf(state)).toBe('hot-power');
    const flatOut = advance(press(state, 'accelerator', 1), car, STEP_S);
    expect(flatOut.torqueNm).toBeCloseTo(0.5 * fullLoadTorque(map, state.rpm), 0);
    state = until(state, now => now.coolantC >= 120, 600);
    expect(lit(state)).toEqual(['check-engine', 'coolant-temperature']);
    expect(lit(state).every(light => feedsOf('overheating').includes(light))).toBe(true);
    // Repaired, the thermostat opens and the coolant comes back down; the code stays stored and keeps the light on.
    state = over(toggleFault(state, 'overheating'), 300);
    expect(state.coolantC).toBeLessThan(98);
    expect([state.controller.hotLimit, lit(state)]).toEqual([false, ['check-engine']]);
  });

  it('lights the red oil pressure light with the pump worn, and stores P0524 once it has been low for 2 s', () => {
    // At 2,397 rpm a sound pump gives the most, 4.5 bar, less a little: 1.4 × 2,397 / 750 = 4.47 bar. A tenth of it,
    // 0.45 bar, is under the switch's 0.5 bar.
    let state = advance(toggleFault(startDrive(car), 'oil-pressure'), car, 1.5);
    expect(state.oilBar).toBeCloseTo(0.447, 3);
    expect([lit(state), state.codes]).toEqual([['oil-pressure'], []]);
    state = advance(state, car, 1);
    expect(state.codes.map(item => item.code)).toEqual(['P0524']);
    expect(lit(state).every(light => feedsOf('oil-pressure').includes(light))).toBe(true);
    expect(lit(advance(toggleFault(state, 'oil-pressure'), car, STEP_S))).toEqual([]);
  });

  it('flashes check engine once cylinder 3 has misfired over 200 revolutions, then cuts its fuel and holds the light on', () => {
    // At 2,397 rpm the engine turns 40 times a second: 200 revolutions take 5.0 s and the second window ends at 10.0 s.
    let state = advance(toggleFault(startDrive(car), 'misfire'), car, 4.9);
    expect(lit(state)).toEqual([]);
    state = advance(state, car, 0.2);
    expect([lightsOf(state)['check-engine'], state.codes.map(item => item.code)]).toEqual(['flashing', ['P0303']]);
    expect(messageOf(state)).toBe('misfire');
    state = advance(state, car, 5);
    expect([state.controller.cylinderCut, lightsOf(state)['check-engine']]).toEqual([true, 'on']);
    expect(lit(state).every(light => feedsOf('misfire').includes(light))).toBe(true);
    // Three cylinders give three quarters of the work over what turning the engine takes, so flat out it gives less
    // than three quarters of its full-load torque.
    const flatOut = advance(press(state, 'accelerator', 1), car, STEP_S);
    expect(flatOut.torqueNm).toBeLessThan(0.75 * fullLoadTorque(map, state.rpm));
    expect(flatOut.torqueNm).toBeGreaterThan(0.6 * fullLoadTorque(map, state.rpm));
    // Cruise control asks for more to make up for it, and holds the speed.
    expect(kmh(state)).toBeCloseTo(100, 0);
    state = advance(toggleFault(state, 'misfire'), car, STEP_S);
    expect(last(state).kind).toBe('cylinder-restored');
  });

  it('limits power and switches cruise control off once the pedal’s two sensors disagree, which a pressed pedal shows', () => {
    // Sensor 1 reads 0.5 + 4a V and a failed sensor 2 half of 0.25 + 2a V: they disagree, 1 less twice 2 at 0.5 V or
    // more, from 0.25 + 2a ≥ 0.5, a pedal pressed an eighth of the way.
    let state = advance(toggleFault(startDrive(car), 'pedal-sensor'), car, 5);
    expect([lit(state), state.cruise.mode]).toEqual([[], 'holding']);
    state = advance(press(state, 'accelerator', 0.12), car, 1);
    expect(lit(state)).toEqual([]);
    state = advance(press(state, 'accelerator', 0.13), car, STEP_S);
    expect(lit(state)).toEqual(['check-engine', 'reduced-power']);
    expect(lit(state).every(light => feedsOf('pedal-sensor').includes(light))).toBe(true);
    expect([state.codes.map(item => item.code), state.cruise.mode]).toEqual([['P2138'], 'off']);
    expect(last(pressCruise(state, 'cruise', KMH_STEP))).toMatchObject({ kind: 'cruise-refused', why: 'unavailable' });
    const flatOut = advance(press(state, 'accelerator', 1), car, STEP_S);
    expect(flatOut.torqueNm).toBeLessThanOrEqual(0.25 * fullLoadTorque(map, state.rpm) + 1e-9);
    const repaired = advance(toggleFault(state, 'pedal-sensor'), car, STEP_S);
    expect([repaired.controller.pedalFault, lit(repaired)]).toEqual([false, ['check-engine']]);
  });

  it('names a code and a detecting part for every fault', () => {
    expect(faults.map(item => [item.name, item.code])).toEqual([
      ['Overheating', 'P0217'], ['Low oil pressure', 'P0524'], ['Misfire, cylinder 3', 'P0303'], ['Failed pedal sensor', 'P2138'],
    ]);
    for (const item of faults) expect(feedsOf(item.id).length, item.foundBy).toBeGreaterThan(0);
  });
});

describe('driving by hand', () => {
  it('pulls away in 1st as the clutch comes up, and refuses a gear the clutch is not down for', () => {
    let state = standing();
    expect([state.speedMs, state.running]).toEqual([0, true]);
    expect(last(moveLever(state, car, 1))).toMatchObject({ kind: 'gear-refused', gear: 1, why: 'clutch' });
    state = press(moveLever(press(state, 'clutch', 1), car, 1), 'accelerator', 0.2);
    expect(state.gear).toBe(1);
    for (let k = 10; k >= 0; k--) state = advance(press(state, 'clutch', k / 10), car, 0.2);
    state = advance(state, car, 3);
    expect([state.running, state.locked]).toEqual([true, true]);
    expect(kmh(state)).toBeGreaterThan(5);
    expect(last(moveLever(state, car, 2))).toMatchObject({ kind: 'gear-refused', gear: 2, why: 'clutch' });
    expect(last(moveLever(press(state, 'clutch', 1), car, 'R'))).toMatchObject({ kind: 'gear-refused', gear: 'R', why: 'moving' });
  });

  it('refuses 1st at 100 km/h, which would turn the engine past its 6,700 rpm fuel cut', () => {
    // 1st turns the engine 3.77 × 4.06 / 0.69 / 4.06 = 5.46 times as fast as 6th: 2,397 × 5.46 = 13,097 rpm.
    const state = moveLever(press(startDrive(car), 'clutch', 1), car, 1);
    expect([state.gear, last(state)]).toEqual([6, expect.objectContaining({ kind: 'gear-refused', why: 'overspeed' })]);
  });

  it('stalls when stopped in gear with the clutch up, lighting oil pressure and charging, and starts only with the clutch down', () => {
    let state = standing();
    state = press(moveLever(press(state, 'clutch', 1), car, 1), 'accelerator', 0.2);
    for (let k = 10; k >= 0; k--) state = advance(press(state, 'clutch', k / 10), car, 0.2);
    state = over(press(press(state, 'accelerator', 0), 'brake', 0.8), 5);
    expect([state.running, state.speedMs, lit(state)]).toEqual([false, 0, ['charging', 'oil-pressure']]);
    expect(state.log.some(line => line.kind === 'stall')).toBe(true);
    expect(messageOf(state)).toBe('stalled');
    state = pressStart(state, car);
    expect([state.running, last(state).kind]).toEqual([false, 'start-refused']);
    state = pressStart(press(state, 'clutch', 1), car);
    expect([state.running, state.rpm, last(state).kind]).toEqual([true, 750, 'start']);
    // Started in 1st with the clutch held down, the engine idles on.
    state = over(state, 2);
    expect([state.running, Math.round(state.rpm), state.speedMs]).toEqual([true, 750, 0]);
  });

  it('creeps on at idle speed in 1st when the clutch is let up standing with no accelerator, rather than leaping or stalling', () => {
    // 1st at idle: 750 rpm × π / 30 × 0.31 m / (3.77 × 4.06) = 1.591 m/s, 5.73 km/h.
    let state = moveLever(press(standing(), 'clutch', 1), car, 1);
    state = press(state, 'clutch', 0);
    let fastest = 0;
    for (let k = 0; k < 500; k++) { state = advance(state, car, STEP_S); fastest = Math.max(fastest, kmh(state)); }
    expect(fastest).toBeLessThan(5.74);
    expect([state.running, kmh(state)]).toEqual([true, expect.closeTo(5.73, 1)]);
  });
});

describe('what the step asks of a newcomer', () => {
  it('counts taking over and seeing a warning apart, and keeps both through a reset', () => {
    const tookOver = advance(press(startDrive(car), 'brake', 0.3), car, 0.1);
    expect([tookOver.tookOver, tookOver.sawWarning]).toEqual([true, false]);
    const sawWarning = advance(toggleFault(startDrive(car), 'oil-pressure'), car, 1);
    expect([sawWarning.tookOver, sawWarning.sawWarning]).toEqual([false, true]);
    const both = resetDrive(advance(toggleFault(tookOver, 'oil-pressure'), car, 1), car);
    expect([both.tookOver, both.sawWarning, both.codes, lit(both), kmh(both)]).toEqual([true, true, [], [], 100]);
  });
});
