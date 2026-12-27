import { describe, expect, it } from 'vitest';
import { massKg, mf1 } from './design';
import { simulateMap } from './engineSim';
import {
  KMH, airDragN, dragBuildUp, engineRpmAt, fastest, roadCar, roadPowerKw, roadSpeedMs, rollingN, roundedToAdd, shownShares, spoilerCd, sprint,
  roadModel, topSpeedInGear, topSpeeds, wheelPowerKw, type RoadCar,
} from './roadSim';

/* The ask is to "simulate the drag and top speed in each gear", and the design approved for the car lab draws the drag
 * coefficient as a build-up by body feature with a roof spoiler to tilt and a 6th gear to regear, beside the time to
 * 100 km/h. These test that the MF-1's figures follow from its design by the method and sources docs/car-figures.md
 * names. Expected values are worked out by hand in the comments from data/cars/mf1.json. */

const build = dragBuildUp(mf1.car);
const share = (id: string): number => build.features.find(feature => feature.id === id)!.cd;
const map = simulateMap(mf1.engine);
const car = roadCar(mf1, build.cd);
const withSixth = (ratio: number): RoadCar => ({ ...car, gearRatios: [...car.gearRatios.slice(0, 5), ratio] });

describe('the drag coefficient is built up from the form of each part of the body', () => {
  it('adds 0.0095 for each point the method rates a zone of the body', () => {
    // Front: well-rounded from above 2 + medium height, rounded, sloping up 3. Cowl and windscreen: 1 + bowed 3 + rounded top edge 1.
    expect(share('front')).toBeCloseTo(5 * 0.0095, 6);
    expect(share('screen')).toBeCloseTo(5 * 0.0095, 6);
    // Roof tapering to the rear 1, flush floor 1, smooth body with mirrors 4, very good cooling air path 2.
    expect([share('roof'), share('underbody'), share('surface'), share('cooling')].map(cd => Number(cd.toFixed(6)))).toEqual([0.0095, 0.0095, 0.038, 0.019]);
  });

  it('gives each axle the drag of two wheels the fenders leave open at the side, by the tire’s width over its diameter', () => {
    // 205/55 R16: 16 × 25.4 + 2 × 205 × 0.55 = 631.9 mm across, so width over diameter is 0.3244 and its square 0.10525.
    // One axle: 2 × 0.0267 × 0.10525 / (0.10525 + 0.02) = 0.04487.
    expect(share('wheels')).toBeCloseTo(2 * 0.04487, 4);
  });

  it('adds the drag that comes with lift, 0.035 times the lift coefficient squared', () => {
    // 0.035 × 0.32².
    expect(share('lift')).toBeCloseTo(0.003584, 6);
  });

  it('takes off the rear end what a roof spoiler in line with the roof saved the study’s body', () => {
    // Hatchback 40° to 90° rated 4, lower rear corners tapering rated 1: 5 × 0.0095 = 0.0475, less 3 % of the study body’s 0.265.
    expect(share('rear')).toBeCloseTo(0.0475 - 0.00795, 6);
  });

  it('comes to 0.304 for the MF-1 as designed, against a target of 0.29', () => {
    // 0.0475 + 0.0475 + 0.0095 + 0.03955 + 0.0095 + 0.038 + 0.019 + 0.08975 + 0.00358.
    expect(build.cd).toBeCloseTo(0.3039, 4);
    expect(mf1.car.dragCoefficientTarget).toBe(0.29);
  });
});

describe('the roof spoiler changes the drag by what the study found at each pitch', () => {
  it('lowers the drag coefficient in line with the roof, leaves it alone at 5° and raises it at 15°', () => {
    // The study's body has 0.265 with no spoiler: about 3 % less at 0°, the same at 5°, about 11 % more at 15°.
    expect(spoilerCd(0)).toBeCloseTo(-0.00795, 6);
    expect(spoilerCd(5)).toBeCloseTo(0, 6);
    expect(spoilerCd(15)).toBeCloseTo(0.02915, 6);
  });

  it('reads between the study’s angles on a straight line, and no further than they go', () => {
    // Halfway from 5° to 15°: half of 0.02915.
    expect(spoilerCd(10)).toBeCloseTo(0.014575, 6);
    expect(spoilerCd(-5)).toBe(spoilerCd(0));
    expect(spoilerCd(20)).toBe(spoilerCd(15));
  });

  it('moves only the rear end’s share of the build-up', () => {
    const tilted = dragBuildUp(mf1.car, 15);
    // 0.0475 + 0.02915 at the rear, so the car gains 0.02915 + 0.00795 over the design.
    expect(tilted.features.find(feature => feature.id === 'rear')!.cd).toBeCloseTo(0.07665, 6);
    expect(tilted.cd - build.cd).toBeCloseTo(0.0371, 6);
    expect(tilted.features.filter(feature => feature.id !== 'rear').map(feature => feature.cd)).toEqual(build.features.filter(feature => feature.id !== 'rear').map(feature => feature.cd));
  });
});

describe('shares shown to a few decimals add up to the total shown', () => {
  it('gives what rounding down lost to the parts that lost the most', () => {
    // To two decimals the parts round down to 0.33, 0.33 and 0.33, one hundredth short of 1.00; the third lost the most.
    expect(roundedToAdd([0.3333, 0.3333, 0.3334], 2)).toEqual([0.33, 0.33, 0.34]);
  });

  it('holds for the build-up at every whole angle of the spoiler', () => {
    const tenThousandths = (pitch: number): { shares: number; total: number; coefficient: number } => {
      const tilted = dragBuildUp(mf1.car, pitch);
      const { shares, total } = shownShares(tilted);
      return { shares: shares.reduce((whole, part) => whole + Math.round(part * 1e4), 0), total: Math.round(total * 1e4), coefficient: Math.round(tilted.cd * 1e4) };
    };
    for (let pitch = 0; pitch <= 15; pitch++) {
      const shown = tenThousandths(pitch);
      expect([shown.shares, shown.total], `at ${pitch}°`).toEqual([shown.coefficient, shown.coefficient]);
    }
    // 0.30388 as designed, and the 0.0371 the spoiler adds at 15° makes 0.34098.
    expect([tenThousandths(0).shares, tenThousandths(15).shares]).toEqual([3039, 3410]);
    expect(shownShares(build).total).toBe(0.3039);
  });
});

describe('the road holds the car back with the air’s drag and the tires’ rolling', () => {
  it('carries the parts list’s mass and a 75 kg driver', () => {
    expect(car.massKg - massKg(mf1.parts)).toBeCloseTo(75, 6);
  });

  it('takes 432 N of air drag and 86 N of rolling at 120 km/h, 17.2 kW in all', () => {
    // Air at 99 kPa and 298 K: 99,000 / (287 × 298) = 1.1575 kg/m³. Drag area 0.30388 × 2.21 = 0.6716 m².
    // ½ × 1.1575 × 0.6716 × 33.33² = 431.9 N. Rolling: 0.007 × 1,245.8 kg × 9.80665 = 85.5 N.
    expect(airDragN(car, 120 / KMH)).toBeCloseTo(431.9, 0);
    expect(rollingN(car)).toBeCloseTo(85.5, 1);
    // (431.9 + 85.5) N × 33.33 m/s.
    expect(roadPowerKw(car, 120 / KMH)).toBeCloseTo(17.25, 1);
  });

  it('turns the engine 2,876 rpm at 120 km/h in 6th', () => {
    // 33.33 m/s × 0.69 × 4.06 / 0.31 m = 301.2 rad/s.
    expect(engineRpmAt(car, 6, 120 / KMH)).toBeCloseTo(2876.5, 0);
    expect(roadSpeedMs(car, 6, 2876.5) * KMH).toBeCloseTo(120, 1);
  });

  it('puts 93 % of the engine’s full-load power on the road', () => {
    const column = map.columns.find(({ rpm }) => rpm === 4000)!;
    expect(wheelPowerKw(map, 4000)).toBeCloseTo(0.93 * column.fullLoad.powerKw, 6);
  });
});

describe('each gear has a top speed, set by the redline or by the road taking all the power', () => {
  const tops = topSpeeds(car, mf1.engine, map);

  it('runs 1st to 4th to the redline, at the speed their gearing gives there', () => {
    // 6,500 rpm = 680.68 rad/s, × 0.31 m = 211.01 m/s at the tread, over ratio × 4.06: 3.77, 2.05, 1.37 and 1.04.
    expect(tops.slice(0, 4).map(top => top!.limit)).toEqual(['redline', 'redline', 'redline', 'redline']);
    expect(tops.slice(0, 4).map(top => Number((top!.speedMs * KMH).toFixed(1)))).toEqual([49.6, 91.3, 136.6, 179.9]);
  });

  it('stops 5th and 6th where the road takes all the power the gear has', () => {
    for (const gear of [5, 6]) {
      const top = tops[gear - 1]!;
      expect(top.limit, `gear ${gear}`).toBe('power');
      expect(wheelPowerKw(map, top.rpm) - roadPowerKw(car, top.speedMs), `gear ${gear}`).toBeCloseTo(0, 2);
      // Any faster and the road takes more than the gear gives.
      expect(wheelPowerKw(map, top.rpm + 25)).toBeLessThan(roadPowerKw(car, roadSpeedMs(car, gear, top.rpm + 25)));
    }
  });

  it('is fastest in 5th, between 6,000 and 6,250 rpm', () => {
    // In 5th, 0.84 × 4.06, 6,000 rpm is 205.6 km/h and 6,250 rpm is 214.2 km/h.
    const top = fastest(tops);
    expect(top.gear).toBe(5);
    expect(top.speedMs * KMH).toBeGreaterThan(205.6);
    expect(top.speedMs * KMH).toBeLessThan(214.2);
    expect(tops[5]!.speedMs).toBeLessThan(top.speedMs);
  });

  it('goes slower with the roof spoiler tilted up 15°, which adds 0.037 to the drag coefficient', () => {
    const tilted = roadCar(mf1, dragBuildUp(mf1.car, 15).cd);
    const slower = fastest(topSpeeds(tilted, mf1.engine, map));
    // Power at top speed goes with the cube of speed, so 12 % more drag costs about 4 % of it: more than 5 km/h, less than 12.
    expect((fastest(tops).speedMs - slower.speedMs) * KMH).toBeGreaterThan(5);
    expect((fastest(tops).speedMs - slower.speedMs) * KMH).toBeLessThan(12);
  });
});

describe('6th gear can be regeared', () => {
  it('turns the engine slower at 120 km/h with a taller 6th, in proportion to the ratio', () => {
    // 2,876.5 rpm × 0.60 / 0.69.
    expect(engineRpmAt(withSixth(0.6), 6, 120 / KMH)).toBeCloseTo(2501.3, 0);
  });

  it('tops out lower in a taller 6th and higher in a shorter one, since 6th as designed is already too tall to reach peak power', () => {
    const inSixth = (ratio: number): number => topSpeedInGear(withSixth(ratio), mf1.engine, map, 6)!.speedMs;
    expect(inSixth(0.6)).toBeLessThan(inSixth(0.69));
    expect(inSixth(0.83)).toBeGreaterThan(inSixth(0.69));
  });

  it('has no top speed in a gear too tall to hold any speed', () => {
    // At idle, 750 rpm, a 0.05 gear would already be doing 432 km/h.
    expect(topSpeedInGear(withSixth(0.05), mf1.engine, map, 6)).toBeNull();
  });
});

describe('from a standing start', () => {
  const to = (kmh: number) => sprint(car, mf1.engine, map, kmh / KMH)!;

  it('leaves the line as hard as the front tires grip, while the clutch slips', () => {
    // Grip: 0.9 × 12,217 N × 0.61 on the front, over 1 + 0.9 × 0.55 m / 2.64 m for the weight that moves back = 5,648 N,
    // less than the 7,080 N 1st gear could push with. Against about 90 N of road and 1.04 × 1,245.8 kg: 4.29 m/s², so
    // 20 km/h (5.56 m/s) takes 1.295 s.
    expect(to(20).seconds).toBeCloseTo(1.295, 2);
  });

  it('speeds the engine up as well as the car once the clutch is home: 60 to 70 km/h in 2nd takes 1.16 s', () => {
    // 2nd is 2.05 × 4.06 = 8.323 overall, so the engine turns 4,273 to 4,985 rpm, where it gives 154 N·m:
    // 0.93 × 154 × 8.323 / 0.31 m = 3,845 N, less 212 N of road at 65 km/h. The car, its wheels and the engine count as
    // 1,245.8 kg × (1.04 + 0.0025 × 8.323²) = 1,511 kg, so 2.40 m/s², and 2.778 m/s takes 1.156 s.
    expect(to(70).seconds - to(60).seconds).toBeCloseTo(1.156, 2);
  });

  it('holds each gear to the redline, where 1st runs out at 49.6 km/h and 2nd at 91.3 km/h', () => {
    expect([49, 52, 91, 93].map(kmh => to(kmh).gears)).toEqual([[1], [1, 2], [1, 2], [1, 2, 3]]);
  });

  it('loses at each gear change its half second without drive and the time to win back the speed the road took', () => {
    // Out of 1st at 49.6 km/h the road's 159 N slows the 1,295.6 kg of car and wheels by 0.061 m/s in the half second,
    // and 2nd wins that back at 2.32 m/s² (147 N·m at 3,534 rpm) in 0.026 s. Out of 2nd at 91.3 km/h, 335 N takes
    // 0.129 m/s, and 3rd wins it back at 1.60 m/s² (153.5 N·m at 4,344 rpm, 1,392 kg) in 0.081 s. 1 + 0.026 + 0.081.
    const instant = sprint(car, mf1.engine, map, 100 / KMH, { ...roadModel, shiftSeconds: 0 })!.seconds;
    expect(to(100).seconds - instant).toBeCloseTo(1.107, 2);
  });

  it('takes 11.2 s to 100 km/h, and 0.6 s less to 60 mph', () => {
    // By hand, with the engine's mean torque over each stretch: 2.36 s slipping the clutch at the grip limit until the
    // car catches the engine's 4,750 rpm at 36.3 km/h; 1.15 s on to the redline in 1st (146 N·m, 3.24 m/s²); 5.07 s in
    // 2nd (148.5 N·m, 2.29 m/s²); 1.60 s in 3rd from 90.8 km/h (154 N·m, 1.60 m/s²); and two half-second changes:
    // 11.17 s. The simulation follows the torque curve, so it is allowed 0.15 s either side of that.
    const seconds = to(100).seconds;
    expect(seconds).toBeGreaterThan(11.02);
    expect(seconds).toBeLessThan(11.32);
    // 60 mph is 96.56 km/h, 0.956 m/s sooner at 3rd's 1.59 m/s².
    expect(seconds - to(96.56).seconds).toBeCloseTo(0.6, 1);
  });

  it('never reaches a speed the car cannot hold', () => {
    expect(sprint(car, mf1.engine, map, 300 / KMH)).toBeNull();
  });
});
