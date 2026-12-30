import { describe, expect, it } from 'vitest';
import cycleData from '../../data/cars/drive-cycles.json';
import { mf1 } from './design';
import { fullLoadTorque, fuelFor, mapFuelKgS, motoring, simulateMap } from './engineSim';
import { KMH, RAD_S_PER_RPM, dragBuildUp, roadCar, roadForceN, speedingUpMassKg } from './roadSim';
import {
  FUEL_CUT_ABOVE_RPM, co2GPerKm, cycleDistanceKm, cycleFigures, driveCycle, epaCombined, gearRule, leastShiftUpRpm, litersPer100Km,
  parseDriveCycles, ruleGear, runCycle, type CycleId,
} from './cycleSim';

/* The ask is to "simulate fuel use over the WLTC and EPA cycles with each cycle's operating points drawn on the engine's
 * efficiency map". These test that the cycles are the published ones, that the gears follow the rule of UN GTR No. 15,
 * Annex 2, that each second's fuel is read from the map as docs/car-figures.md says, and the MF-1's results that
 * docs/car.md quotes. Expected values are typed from the sources or worked out by hand in the comments from
 * data/cars/mf1.json. */

const engine = mf1.engine;
const map = simulateMap(engine);
const car = roadCar(mf1, dragBuildUp(mf1.car).cd);
const rule = gearRule(engine, map);
const run = (id: CycleId) => runCycle(car, engine, map, driveCycle(id), rule);
const MILE_KM = 1.609344;

describe('the cycles are the ones published', () => {
  it('drives the WLTC for class 3b over 1,800 s and 23.266 km, in four phases of 3,095, 4,756, 7,162 and 8,254 m', () => {
    // UN GTR No. 15 (2014), Annex 1, table A1/12.
    const wltc = driveCycle('wltc');
    expect(wltc.speedsKmh).toHaveLength(1801);
    expect(wltc.phases).toEqual([{ name: 'Low', endS: 589 }, { name: 'Medium', endS: 1022 }, { name: 'High', endS: 1477 }, { name: 'Extra High', endS: 1800 }]);
    expect(cycleDistanceKm(wltc)).toBeCloseTo(23.266, 3);
    expect([[0, 589], [589, 1022], [1022, 1477], [1477, 1800]].map(([from, to]) => cycleDistanceKm(wltc, from, to))
      .map(km => Math.round(km * 1000))).toEqual([3095, 4756, 7162, 8254]);
    expect(Math.max(...wltc.speedsKmh)).toBe(131.3);
  });

  it('drives the EPA city cycle over 1,369 s and 7.45 miles, and the EPA highway cycle over 765 s and 10.26 miles', () => {
    // The EPA's own descriptions of the UDDS and HWFET, which publish their speeds in mph to a tenth.
    const city = driveCycle('udds'), highway = driveCycle('hwfet');
    expect([city.speedsKmh.length - 1, highway.speedsKmh.length - 1]).toEqual([1369, 765]);
    expect(cycleDistanceKm(city) / MILE_KM).toBeCloseTo(7.45, 2);
    expect(cycleDistanceKm(highway) / MILE_KM).toBeCloseTo(10.26, 2);
    expect(Math.max(...city.speedsKmh) / MILE_KM).toBeCloseTo(56.7, 9);
    expect(Math.max(...highway.speedsKmh) / MILE_KM).toBeCloseTo(59.9, 9);
  });
});

describe('the cycles file is read strictly', () => {
  const edited = (change: (cycles: Record<string, unknown>[]) => void): unknown => {
    const copy = structuredClone(cycleData) as { cycles: Record<string, unknown>[] };
    change(copy.cycles);
    return copy;
  };

  it('reads a cycle given in mph into km/h', () => {
    const cycles = parseDriveCycles(edited(cycles => { cycles[2]!.speeds = [0, 10, 0]; }));
    expect(cycles[2]!.speedsKmh[1]).toBeCloseTo(16.09344, 9);
  });

  it.each([
    ['an unknown field', (cycles: Record<string, unknown>[]) => { cycles[0]!.gear = 3; }, 'cycle has unknown field gear.'],
    ['a speed under zero', (cycles: Record<string, unknown>[]) => { (cycles[1]!.speeds as number[])[5] = -1; }, 'cycle udds speeds must be numbers of zero or more.'],
    ['a cycle that ends on the move', (cycles: Record<string, unknown>[]) => { (cycles[2]!.speeds as number[]).push(3); }, 'cycle hwfet must start and end standing still.'],
    ['phases that stop short of the last second', (cycles: Record<string, unknown>[]) => { (cycles[0]!.phases as { endS: number }[])[3]!.endS = 1799; }, 'cycle wltc phases must end in order, the last at 1800 s.'],
    ['a cycle missing', (cycles: Record<string, unknown>[]) => { cycles.pop(); }, 'the file must hold each of wltc, udds, hwfet once.'],
  ])('refuses %s', (_name, change, message) => {
    expect(() => parseDriveCycles(edited(change))).toThrow(`Drive cycles: ${message}`);
  });
});

describe('the gears follow the rule test drivers use', () => {
  it('keeps 3rd gear and up above 1,437.5 rpm, an eighth of the way from idle to the speed of most power', () => {
    // Idle 750 rpm and most power at 6,250 rpm: 750 + 0.125 × 5,500. 2nd from 750 + 0.03 × 5,500, more than 1.15 × idle;
    // the rule's most, 750 + 1.2 × 5,500 = 7,350 rpm, is past the 6,500 rpm redline.
    expect(leastShiftUpRpm(engine, map)).toBe(1437.5);
    expect(rule).toEqual({ idleRpm: 750, ratedRpm: 6250, secondRpm: 915, shiftUpRpm: 1437.5, topRpm: 6500 });
  });

  it('holds a steady 50 km/h in 5th at 1,459 rpm, since 6th would turn the engine at only 1,199 rpm', () => {
    // 50 km/h is 13.89 m/s; the wheel turns 13.89 / 0.31 = 44.8 rad/s. 5th: 0.84 × 4.06 × 44.8 = 152.8 rad/s = 1,459 rpm.
    // 6th: 0.69 × 4.06 × 44.8 = 125.5 rad/s = 1,199 rpm.
    expect(ruleGear(car, map, rule, 50, 0)).toBe(5);
    expect(ruleGear(car, map, gearRule(engine, map, 1500), 50, 0)).toBe(4);
  });

  it('shifts down to the highest gear whose engine has the power to speed up, with 10 % in hand', () => {
    const speedKmh = 50, gain = 1.5, speed = speedKmh / KMH;
    // What the rule asks for: the road's drag, and the car's mass a tenth heavier for the drivetrain's turning parts.
    const neededKw = (roadForceN(car, speed) + 1.1 * car.massKg * gain) * speed / 1000;
    const inHandKw = (gear: number): number => {
      const rpm = speed / car.wheelRadiusM * car.gearRatios[gear - 1]! * car.finalDrive / RAD_S_PER_RPM;
      return 0.9 * fullLoadTorque(map, rpm) * rpm * RAD_S_PER_RPM / 1000;
    };
    const gear = ruleGear(car, map, rule, speedKmh, gain)!;
    expect(gear).toBeLessThan(5);
    expect(inHandKw(gear)).toBeGreaterThanOrEqual(neededKw);
    expect(inHandKw(gear + 1)).toBeLessThan(neededKw);
  });

  it('starts off in 1st with the clutch slipping while 1st would turn the engine under idle', () => {
    // 1st turns the engine 3.77 × 4.06 / 0.31 / (π / 30) / 3.6 = 131.0 rpm for each km/h: idle is reached at 5.73 km/h.
    expect(ruleGear(car, map, rule, 5.7, 1)).toBeNull();
    expect(ruleGear(car, map, rule, 5.8, 1)).toBe(1);
  });

  it('keeps every second of all three cycles in 3rd and up at or above the shift-up speed, the rule’s least or a later one', () => {
    for (const [shiftUpRpm, least] of [[0, 1437.5], [2000, 2000]] as const) {
      for (const id of ['wltc', 'udds', 'hwfet'] as const) {
        const seconds = runCycle(car, engine, map, driveCycle(id), gearRule(engine, map, shiftUpRpm)).seconds;
        const inThirdAndUp = seconds.filter(second => second.gear !== null && second.gear >= 3);
        expect(inThirdAndUp.length, `${id}, shifting up from ${least} rpm`).toBeGreaterThan(0);
        expect(Math.min(...inThirdAndUp.map(second => second.rpm)), `${id}, shifting up from ${least} rpm`).toBeGreaterThanOrEqual(least);
      }
    }
  });

  it('turns the engine at the road speed through its gear and the final drive whenever the clutch is home', () => {
    // data/cars/mf1.json: gears of 3.77, 2.05, 1.37, 1.04, 0.84 and 0.69, a final drive of 4.06 and a 310 mm rolling radius.
    const ratios = [3.77, 2.05, 1.37, 1.04, 0.84, 0.69];
    for (const id of ['wltc', 'udds', 'hwfet'] as const) {
      const inGear = run(id).seconds.filter(second => second.state === 'pulling' || second.state === 'coasting');
      expect(inGear.length, id).toBeGreaterThan(0);
      for (const second of inGear) {
        expect(second.rpm, `${id} at ${second.t} s`).toBeCloseTo(second.speedKmh / 3.6 / 0.31 * ratios[second.gear! - 1]! * 4.06 * 30 / Math.PI, 6);
      }
    }
  });
});

describe('each second takes the fuel the map gives for what it asks of the engine', () => {
  const wltc = run('wltc');

  it('covers the cycle’s own distance, with the car keeping up with every second of all three cycles', () => {
    expect(wltc.distanceKm).toBeCloseTo(cycleDistanceKm(driveCycle('wltc')), 9);
    expect((['wltc', 'udds', 'hwfet'] as const).map(id => cycleFigures(engine, mf1.car.fuelTankL, run(id)).shortS)).toEqual([0, 0, 0]);
  });

  it('idles out of gear while standing, on the fuel that keeps the engine turning at 750 rpm', () => {
    const standing = wltc.seconds[0]!;
    expect(standing).toMatchObject({ state: 'stopped', gear: null, rpm: 750, torqueNm: 0 });
    expect(standing.fuelKgS).toBe(mapFuelKgS(map, 750, 0)!.fuelKgS);
    // About half a litre an hour, as a warm small engine idles.
    expect(standing.fuelKgS * 3600 / engine.fuel.densityKgL).toBeGreaterThan(0.3);
    expect(standing.fuelKgS * 3600 / engine.fuel.densityKgL).toBeLessThan(0.7);
  });

  it('cuts the fuel off in gear above 1,000 rpm only where what the road asks of the engine is at or below its motoring torque', () => {
    // docs/car.md: the engine gives up less than the road asks through the driveline's 93 %, and a push-free second can
    // still ask more of the engine than its own braking, where the drive sim's Willans line gives the fuel.
    const coasting = wltc.seconds.filter(second => second.state === 'coasting');
    const fast = coasting.filter(second => second.rpm > FUEL_CUT_ABOVE_RPM), slow = coasting.filter(second => second.rpm <= FUEL_CUT_ABOVE_RPM);
    expect(FUEL_CUT_ABOVE_RPM).toBe(1000);
    expect(slow.length).toBeGreaterThan(0);
    expect(slow.every(second => second.fuelKgS > 0)).toBe(true);
    const speeds = driveCycle('wltc').speedsKmh;
    // The torque the road asks of the engine, worked out as the run does it.
    const askedNm = (second: (typeof fast)[number]): number => {
      const pushN = roadForceN(car, second.speedKmh / KMH) + speedingUpMassKg(car, second.gear) * (speeds[second.t + 1]! - speeds[second.t]!) / KMH;
      return pushN * car.wheelRadiusM * 0.93 / (car.gearRatios[second.gear! - 1]! * car.finalDrive);
    };
    const cut = fast.filter(second => second.fuelKgS === 0), burning = fast.filter(second => second.fuelKgS > 0);
    expect(cut.length).toBeGreaterThan(0);
    expect(burning.length).toBeGreaterThan(0);
    for (const second of cut) expect(askedNm(second), `cut at ${second.t} s`).toBeLessThanOrEqual(motoring(engine, map, second.rpm));
    for (const second of burning) {
      expect(askedNm(second), `burning at ${second.t} s`).toBeGreaterThan(motoring(engine, map, second.rpm));
      expect(second.fuelKgS).toBeCloseTo(fuelFor(engine, map, second.rpm, askedNm(second)), 12);
    }
  });

  it('reads a second the engine drives the wheels on the map at its own speed and torque', () => {
    // From 1,724 s the WLTC slows from its top speed, 131.3 km/h, to 131.2 km/h, less than the road's drag would slow it.
    // In 6th at the mean 131.25 km/h: 0.69 × 4.06 × 131.25 / 3.6 / 0.31 = 329.5 rad/s = 3,146 rpm.
    const second = wltc.seconds[1724]!;
    expect(second).toMatchObject({ state: 'pulling', gear: 6 });
    expect(second.rpm).toBeCloseTo(3146, 0);
    expect(second.fuelKgS).toBe(mapFuelKgS(map, second.rpm, second.torqueNm)!.fuelKgS);
  });
});

describe('fuel use comes to carbon dioxide, range and the EPA’s combined figure', () => {
  it('makes 2,263 g of carbon dioxide from each litre of E10 gasoline', () => {
    // 0.745 kg/L × 82.9 % carbon × 44.009 / 12.011 = 2.2630 kg. One litre over 1 km is 100 L/100 km.
    expect(co2GPerKm(engine, engine.fuel.densityKgL, 1)).toBeCloseTo(2263.0, 0);
    expect(litersPer100Km(engine, engine.fuel.densityKgL, 1)).toBe(100);
  });

  it('weighs the city cycle at 55 % and the highway cycle at 45 %, by fuel for each distance', () => {
    expect(epaCombined(6, 4)).toBeCloseTo(5.1, 12);
  });

  it('takes the MF-1 5.5 L/100 km on the WLTC, 5.5 on the EPA city cycle and 4.3 on the EPA highway cycle, 5.0 combined', () => {
    // The figures docs/car.md quotes. A full 50 L tank at 5.52 L/100 km goes 906 km.
    const [wltc, city, highway] = (['wltc', 'udds', 'hwfet'] as const).map(id => cycleFigures(engine, mf1.car.fuelTankL, run(id)));
    expect([wltc!.lPer100Km, city!.lPer100Km, highway!.lPer100Km].map(value => value.toFixed(1))).toEqual(['5.5', '5.5', '4.3']);
    expect(epaCombined(city!.lPer100Km, highway!.lPer100Km).toFixed(1)).toBe('5.0');
    expect(Math.round(wltc!.co2GKm)).toBe(125);
    expect(Math.round(wltc!.rangeKm)).toBe(906);
  });
});
