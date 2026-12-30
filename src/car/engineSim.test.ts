import { describe, expect, it } from 'vitest';
import { engineGeometry, mf1 } from './design';
import {
  bestPoint, cycleAtLoad, cycleModel, fuelFor, fullLoadCurve, fullLoadTorque, motoringAtColumn, peak, percentShares, phasing, readMap, simulateCycle, simulateMap, type EngineMap,
} from './engineSim';

/* The captain asked for "an engine fully designed and simulated for what speeds it can get up to, as well as the gas fuel
 * ... as well as the efficiency of the engine". These test that a simulated cycle obeys the physics it stands on, that
 * MF16 comes out where docs/car-figures.md aims it, and that the map reads between its simulated points without
 * inventing torque or fuel. Simulated figures are compared within a margin: the searches inside the model stop at a
 * quarter of a degree of spark, so the last digits are not the design's. */

const engine = mf1.engine;
const displacementM3 = engineGeometry(engine).displacementCc / 1e6;
const map = simulateMap(engine);
const columnAt = (rpm: number) => map.columns.find(column => column.rpm === rpm)!;

describe('one simulated cycle obeys the laws it is built on', () => {
  it.each([
    ['wide open at 4,000 rpm', { rpm: 4000 }],
    ['throttled to 40 kPa at 2,000 rpm', { rpm: 2000, manifoldPa: 40_000 }],
    ['throttled to 30 kPa at idle speed', { rpm: 750, manifoldPa: 30_000 }],
  ])('accounts for all the heat the fuel releases, %s', (_name, point) => {
    const cycle = simulateCycle(engine, point);
    // Heat released = work + heat to the walls + what the exhaust carries off, to within 0.2 % of the fuel's energy.
    expect(Math.abs(cycle.energyResidual)).toBeLessThan(0.002);
    const { fuelJ, ...shares } = cycle.energy;
    expect(Object.values(shares).reduce((sum, share) => sum + share, 0) / fuelJ).toBeCloseTo(1, 2);
  });

  it('makes the torque and power its mean effective pressure gives', () => {
    const cycle = simulateCycle(engine, { rpm: 3000 });
    // Work a cycle is pressure × displacement, spread over two turns: torque = BMEP × Vd / 4π. 10 bar on 1597.9 cm³ is 127.2 N·m.
    expect(cycle.torqueNm).toBeCloseTo(cycle.bmepBar * 1e5 * displacementM3 / (4 * Math.PI), 6);
    // 3000 rpm is 314.16 rad/s.
    expect(cycle.powerKw).toBeCloseTo(cycle.torqueNm * 314.159265 / 1000, 5);
    expect(cycle.bmepBar).toBeCloseTo(cycle.imepBar - cycle.pmepBar - cycle.fmepBar, 9);
  });

  it('burns one part of fuel to 14.1 of the air it draws in', () => {
    const cycle = simulateCycle(engine, { rpm: 3000 });
    // Air at the test atmosphere: 99 000 Pa / (287 J/(kg·K) × 298 K) = 1.1575 kg/m³. The engine fills its displacement once in two turns.
    const airKgS = cycle.volumetricEfficiency * 1.1575 * displacementM3 * 3000 / 120;
    expect(cycle.fuelKgS / (airKgS / 14.1)).toBeCloseTo(1, 4);
  });

  it('reports fuel per kilowatt hour and efficiency that agree on the fuel’s 41.3 MJ/kg', () => {
    const cycle = simulateCycle(engine, { rpm: 3000 });
    // 1 kWh is 3.6 MJ: g/kWh = 3600 / (efficiency × 41.3). At 36 % that is 242 g/kWh.
    expect(cycle.bsfcGKwh).toBeCloseTo(3600 / (cycle.brakeEfficiency * 41.3), 6);
  });

  it('turns less of the fuel into work on the piston than the ideal cycle of its compression ratio, and more than half of that', () => {
    const cycle = simulateCycle(engine, { rpm: 3000 });
    const indicated = cycle.imepBar * 1e5 * displacementM3 / cycle.energy.fuelJ;
    // The ideal constant-volume cycle on air: 1 − 11.5^−0.4 = 0.624.
    expect(indicated).toBeLessThan(0.624);
    expect(indicated).toBeGreaterThan(0.312);
    expect(cycle.brakeEfficiency).toBeLessThan(indicated);
  });

  it('loses about the gap between exhaust and manifold pressure to pumping when throttled', () => {
    // Exhaust near 99 kPa against a manifold at 40 kPa: the ideal pumping loop is 0.59 bar, and the valves add to it.
    const throttled = simulateCycle(engine, { rpm: 2000, manifoldPa: 40_000 });
    expect(throttled.pmepBar).toBeGreaterThan(0.5);
    expect(throttled.pmepBar).toBeLessThan(0.75);
    expect(simulateCycle(engine, { rpm: 2000 }).pmepBar).toBeLessThan(0.15);
  });

  it('gives the same torque with half the crank angle step', () => {
    const coarse = simulateCycle(engine, { rpm: 4000, sparkDeg: -15 });
    const fine = simulateCycle(engine, { rpm: 4000, sparkDeg: -15 }, { ...cycleModel, stepDeg: 0.5 });
    expect(fine.torqueNm / coarse.torqueNm).toBeCloseTo(1, 2);
  });
});

describe('the spark is held back only where the end gas would autoignite', () => {
  const fullLoad = simulateCycle(engine, { rpm: 1500 });

  it('holds the spark back from best timing at full load and low speed, and not at a light load', () => {
    expect(fullLoad.knockLimited).toBe(true);
    expect(fullLoad.sparkDeg).toBeGreaterThan(fullLoad.bestSparkDeg + 5);
    const light = simulateCycle(engine, { rpm: 1500, manifoldPa: 40_000 });
    expect(light.knockLimited).toBe(false);
    expect(light.sparkDeg).toBe(light.bestSparkDeg);
  });

  it('runs best timing, and makes more torque, on a fuel too slow to autoignite', () => {
    const slowFuel = simulateCycle(engine, { rpm: 1500 }, { ...cycleModel, knockDelayFactor: 100 });
    expect(slowFuel.knockLimited).toBe(false);
    expect(slowFuel.torqueNm).toBeGreaterThan(fullLoad.torqueNm);
  });

  // Carried over from the engine step's own report: at idle speed with the throttle wide open the knock count did not
  // fall steadily with a later spark, which left the spark found there, and the torque at that point, uncertain.
  describe('at idle speed with the throttle wide open, where the spark comes after top center', () => {
    const idle = simulateCycle(engine, { rpm: 750 });
    const countAt = (sparkDeg: number): number => simulateCycle(engine, { rpm: 750, sparkDeg }).knockCount;

    it('counts less knock the later the spark, at every degree from 14° before top center to 22° after', () => {
      // The sweep starts ahead of best timing and ends past the spark the search settles on, which comes after top center.
      expect(idle.bestSparkDeg).toBeGreaterThan(-14);
      expect(idle.sparkDeg).toBeGreaterThan(0);
      expect(idle.sparkDeg).toBeLessThan(22);
      let earlier = countAt(-14);
      for (let spark = -13; spark <= 22; spark++) {
        const count = countAt(spark);
        expect(count, `spark ${spark}°`).toBeLessThan(earlier);
        earlier = count;
      }
    });

    it('settles on the earliest spark that does not knock: every whole degree earlier, back to best timing, does', () => {
      expect(idle.knockCount).toBeLessThan(1);
      const earlier: number[] = [];
      for (let spark = Math.ceil(idle.bestSparkDeg); spark < idle.sparkDeg; spark++) earlier.push(spark);
      // Best timing is before top center and the spark found is over 15° after it, so no fewer than 15 sparks are tried.
      expect(earlier.length).toBeGreaterThanOrEqual(15);
      for (const spark of earlier) expect(countAt(spark), `spark ${spark}°`).toBeGreaterThanOrEqual(1);
    });
  });
});

describe('MF16 comes out near the figures docs/car-figures.md aims it at', () => {
  const curve = fullLoadCurve(map);

  it('peaks within 5 % of 155 N·m between 3,500 and 5,000 rpm', () => {
    const top = peak(curve, point => point.torqueNm);
    expect(top.torqueNm).toBeGreaterThan(155 * 0.95);
    expect(top.torqueNm).toBeLessThan(155 * 1.05);
    expect(top.rpm).toBeGreaterThanOrEqual(3500);
    expect(top.rpm).toBeLessThanOrEqual(5000);
  });

  it('peaks within 5 % of 88 kW between 5,500 rpm and the redline', () => {
    const top = peak(curve, point => point.powerKw);
    expect(top.powerKw).toBeGreaterThan(88 * 0.95);
    expect(top.powerKw).toBeLessThan(88 * 1.05);
    expect(top.rpm).toBeGreaterThanOrEqual(5500);
    expect(top.rpm).toBeLessThanOrEqual(6500);
  });

  it('turns 34 to 37 % of its fuel into work at its best point, against 36 % aimed at', () => {
    const best = bestPoint(engine, map);
    expect(best.brakeEfficiency).toBeGreaterThan(0.34);
    expect(best.brakeEfficiency).toBeLessThan(0.37);
  });

  it.each([2000, 4000, 6000])('gains no torque by moving either cam phaser 10° from the controller’s schedule at %i rpm', rpm => {
    const scheduled = phasing(engine, rpm);
    const torque = simulateCycle(engine, { rpm }).torqueNm;
    const moves = [[10, 0], [-10, 0], [0, 10], [0, -10]].map(([intake, exhaust]) =>
      ({ intakeAdvanceDeg: scheduled.intakeAdvanceDeg + intake!, exhaustRetardDeg: scheduled.exhaustRetardDeg + exhaust! }))
      .filter(moved => moved.intakeAdvanceDeg >= 0 && moved.exhaustRetardDeg >= 0);
    expect(moves.length).toBeGreaterThanOrEqual(2);
    // Half a percent is what the spark search's stopping point can move the torque by.
    for (const moved of moves) expect(simulateCycle(engine, { rpm, ...moved }).torqueNm, JSON.stringify(moved)).toBeLessThan(torque * 1.005);
  });
});

describe('the map reads between its simulated points', () => {
  it('is simulated every 250 rpm from idle to the redline, with part throttles under full load at each', () => {
    expect(map.columns.map(column => column.rpm)).toEqual([750, 1000, 1250, 1500, 1750, 2000, 2250, 2500, 2750, 3000, 3250, 3500, 3750, 4000,
      4250, 4500, 4750, 5000, 5250, 5500, 5750, 6000, 6250, 6500]);
    for (const column of map.columns) {
      expect(column.points.length, `${column.rpm} rpm`).toBeGreaterThan(1);
      expect(column.points[column.points.length - 1]!.torqueNm, `${column.rpm} rpm`).toBe(column.fullLoad.torqueNm);
    }
    expect(fullLoadCurve(map).map(point => point.torqueNm)).toEqual(map.columns.map(column => fullLoadTorque(map, column.rpm)));
  });

  it('reads a simulated point as it was simulated', () => {
    const point = columnAt(2000).points[3]!;
    const reading = readMap(engine, map, 2000, point.torqueNm)!;
    expect(reading.fuelKgS).toBeCloseTo(point.fuelKgS, 12);
    // 2000 rpm is 209.44 rad/s.
    expect(reading.powerKw).toBeCloseTo(point.torqueNm * 209.4395 / 1000, 4);
    expect(reading.bsfcGKwh).toBeCloseTo(3600 / (reading.brakeEfficiency * 41.3), 6);
  });

  it('reads full load halfway between two speeds as the mean of their torque and of their fuel for each turn', () => {
    const low = columnAt(2000).fullLoad, high = columnAt(2250).fullLoad;
    const torque = (low.torqueNm + high.torqueNm) / 2;
    expect(fullLoadTorque(map, 2125)).toBeCloseTo(torque, 9);
    const reading = readMap(engine, map, 2125, torque)!;
    expect(reading.loadShare).toBeCloseTo(1, 9);
    expect(reading.fuelKgS).toBeCloseTo((low.fuelKgS / 2000 + high.fuelKgS / 2250) / 2 * 2125, 12);
  });

  it('reads nothing above the full-load line or outside the simulated speeds', () => {
    expect(readMap(engine, map, 2000, columnAt(2000).fullLoad.torqueNm + 1)).toBeNull();
    expect(readMap(engine, map, 700, 20)).toBeNull();
    expect(readMap(engine, map, 6600, 20)).toBeNull();
  });

  it('reads idle speed near full load as a cycle simulated there, where a part throttle makes more torque than a wide-open one', () => {
    // A fault this map had: at 750 rpm the throttle that leaves the manifold at 85 % of an atmosphere makes more torque
    // than a wide-open one, so it was left out, and every reading above 69 N·m ran in a straight line to the wide-open
    // point: 15 % too much fuel at 93 % of full load.
    const cycle = cycleAtLoad(engine, 750, 0.93);
    const reading = readMap(engine, map, 750, cycle.torqueNm)!;
    expect(reading.bsfcGKwh / cycle.bsfcGKwh).toBeGreaterThan(0.97);
    expect(reading.bsfcGKwh / cycle.bsfcGKwh).toBeLessThan(1.03);
  });

  it('reads less fuel at less torque, down to what the engine burns to turn itself', () => {
    const fuel = (torqueNm: number) => readMap(engine, map, 2000, torqueNm)!.fuelKgS;
    expect(fuel(10)).toBeLessThan(fuel(50));
    expect(fuel(50)).toBeLessThan(fuel(100));
    // At 50 N·m the engine gives 3.9 bar and spends over 1 bar on friction and pumping, so with almost no torque at
    // the crankshaft it still burns over a sixth of that fuel.
    expect(fuel(1)).toBeGreaterThan(fuel(50) / 6);
  });
});

describe('a cycle at a chosen load', () => {
  it('finds the throttle that gives a third of full-load torque at 2,000 rpm and traces the cycle a degree at a time', () => {
    const fullLoad = columnAt(2000).fullLoad;
    const cycle = cycleAtLoad(engine, 2000, 1 / 3);
    expect(cycle.torqueNm / (fullLoad.torqueNm / 3)).toBeCloseTo(1, 2);
    expect(cycle.manifoldPa).toBeLessThan(fullLoad.manifoldPa);
    expect(cycle.trace!.crankDeg).toHaveLength(720);
    expect([cycle.trace!.crankDeg[0], cycle.trace!.crankDeg[719]]).toEqual([-360, 359]);
  });

  it('finds the throttle at idle speed near full load, where torque no longer rises all the way to a wide-open throttle', () => {
    const fullLoad = columnAt(750).fullLoad;
    for (const share of [0.85, 0.93, 0.97]) {
      const cycle = cycleAtLoad(engine, 750, share);
      // The search stops within 0.2 % of full-load torque of what was asked for.
      expect(Math.abs(cycle.torqueNm - share * fullLoad.torqueNm), `${share}`).toBeLessThan(0.0021 * fullLoad.torqueNm);
      expect(cycle.manifoldPa, `${share}`).toBeLessThan(fullLoad.manifoldPa);
    }
  });

  it('still balances its energy at idle speed and a tenth of full load, where pumping takes a share', () => {
    const cycle = cycleAtLoad(engine, 750, 0.1);
    expect(Math.abs(cycle.energyResidual)).toBeLessThan(0.002);
    // The manifold is under a third of an atmosphere there, so the pumping loop is over half a bar.
    expect(cycle.pmepBar).toBeGreaterThan(0.5);
    const { fuelJ, ...shares } = cycle.energy;
    for (const [name, share] of Object.entries(shares)) expect(share / fuelJ, name).toBeGreaterThan(0);
  });

  it('pushes the burned gas out at idle speed with the cylinder at the exhaust’s pressure', () => {
    // A fault this model had: the flow through the exhaust valves was stepped from the pressure before each degree. At
    // idle speed a degree lasts 0.22 ms and the valves pass far more than the piston displaces, so each degree carried
    // the cylinder past the exhaust pressure and the next brought it back, a sawtooth of up to 21 kPa at this point.
    const pressure = cycleAtLoad(engine, 750, 0.1).trace!.pressurePa;
    // From 200° to 340° after firing top center the blowdown is over and the exhaust valves are open. The piston moves
    // at 3.3 m/s at most, which sends the gas through the open valves at some 20 m/s: at 0.33 kg/m³ that takes under
    // 0.1 kPa, and more as the valves close. The exhaust is at the test atmosphere's 99 kPa, the flow at idle adding nothing.
    const stroke = pressure.slice(560, 701);
    for (const [i, pa] of stroke.entries()) expect(Math.abs(pa - 99_000), `${200 + i}°`).toBeLessThan(1500);
    for (let i = 1; i < stroke.length; i++) expect(Math.abs(stroke[i]! - stroke[i - 1]!), `${200 + i}°`).toBeLessThan(200);
  });

  it('peaks its pressure on the power stroke, shortly after top center', () => {
    const cycle = cycleAtLoad(engine, 4000, 1);
    expect(cycle.peakPressureDeg).toBeGreaterThan(5);
    expect(cycle.peakPressureDeg).toBeLessThan(35);
    expect(Math.max(...cycle.trace!.pressurePa)).toBeCloseTo(cycle.peakPressureBar * 1e5, 3);
    // Squeezed 11.5 to 1 with no heat lost, air at 0.99 bar reaches 0.99 × 11.5^1.4 = 30 bar. The burn has to take it at
    // least half as high again.
    expect(cycle.peakPressureBar).toBeGreaterThan(45);
  });
});

describe('shares shown as percentages', () => {
  it('add up to exactly 100 by giving the tenths lost in rounding down to the shares that lost most', () => {
    // Three equal shares lose the same third of a tenth each, so the one tenth left over goes to the first.
    expect(percentShares([1, 1, 1])).toEqual([33.4, 33.3, 33.3]);
    // 239.4, 85.2, 58.3, 284.6, 307.5 and 25.0 tenths round down to 998; the two left go to 284.6 and 307.5.
    expect(percentShares([23.94, 8.52, 5.83, 28.46, 30.75, 2.5])).toEqual([23.9, 8.5, 5.8, 28.5, 30.8, 2.5]);
  });

  // The Cycle view shows the brake efficiency and, under it, the crankshaft's share of the fuel's energy: one figure, shown twice.
  it('keep the crankshaft’s share at the brake efficiency shown beside it and still add up to 100', () => {
    // The simulated cycle at 2,000 rpm and 30 % load, in joules a cycle: 1,893.2 J of fuel, of which 491.1 J, 25.94 %,
    // reaches the crankshaft. Sharing out the lost tenths alone gives the crankshaft one of them and shows 26.0 beside 25.9 %.
    const parts = [491.1, 145.8, 89.6, 522.7, 596.8, 47.3];
    expect(percentShares(parts)).toEqual([26, 7.7, 4.7, 27.6, 31.5, 2.5]);
    expect(percentShares(parts, 0, 1893.2)).toEqual([25.9, 7.7, 4.8, 27.6, 31.5, 2.5]);
  });
});

// Willans line of a hand-made two-speed map; bug fixed: MEC-393 found nothing tested motoringAtColumn or fuelFor directly.
// Column 1000 rpm: part throttles (10 Nm, 2 g/s) and (30 Nm, 4 g/s) -> 10 000 Nm per kg/s; no fuel at 10 - 2e-3 * 10 000 = -10 Nm;
//   fuel at no torque 2e-3 - 10 / 10 000 = 1 g/s; full load 30 Nm.
// Column 3000 rpm: (20 Nm, 6 g/s) and (60 Nm, 12 g/s) -> 6 667 Nm per kg/s; no fuel at 20 - 6e-3 * 6 667 = -20 Nm;
//   fuel at no torque 6e-3 - 20 / 6 667 = 3 g/s; full load 60 Nm.
// At 2000 rpm, halfway between: motoring -15 Nm, full load 45 Nm, fuel at no torque 2 g/s (1 g/s and 3 g/s are the same
// fuel per turn at 1000 and 3000 rpm).
describe('the Willans line on a hand-made map', () => {
  const column = (rpm: number, points: [number, number][], fullNm: number) =>
    ({ rpm, points: points.map(([torqueNm, fuelKgS]) => ({ manifoldPa: 0, torqueNm, fuelKgS })), fullLoad: { torqueNm: fullNm } });
  const small = { columns: [column(1000, [[10, 0.002], [30, 0.004]], 30), column(3000, [[20, 0.006], [60, 0.012]], 60)] } as unknown as EngineMap;
  const spec = { idleRpm: 1000, redlineRpm: 3000 } as typeof engine;

  it('puts the motoring torque where each speed\'s two lightest throttles reach no fuel', () => {
    expect(motoringAtColumn(small.columns[0]!)).toBeCloseTo(-10, 9);
    expect(motoringAtColumn(small.columns[1]!)).toBeCloseTo(-20, 9);
  });

  it('reads fuel from the map from no torque up, down the line to no fuel at the motoring torque, and none below it', () => {
    expect(fuelFor(spec, small, 2000, 0)).toBeCloseTo(0.002, 9);
    expect(fuelFor(spec, small, 2000, 20)).toBeCloseTo(0.0046667, 6);
    expect(fuelFor(spec, small, 2000, -5)).toBeCloseTo(0.002 * 10 / 15, 9);
    expect(fuelFor(spec, small, 2000, -15)).toBe(0);
    expect(fuelFor(spec, small, 2000, -40)).toBe(0);
  });

  it('scales fuel by the turns when the speed is outside the map', () => {
    expect(fuelFor(spec, small, 500, 0)).toBeCloseTo(0.001 * 0.5, 9);
  });
});
