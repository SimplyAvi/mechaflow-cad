import { tireSize, type CarSpec } from './design';
import type { DragFeatureId } from './roadSim';

export type Point = readonly [number, number];
const along = (from: Point, to: Point, share: number): Point => [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];
/** A curve from one point to another, pulled toward a third, as the points along it between two shares of its length. */
const bend = (from: Point, pull: Point, to: Point, start = 0, end = 1): Point[] =>
  Array.from({ length: 9 }, (_item, i) => {
    const t = start + (end - start) * i / 8;
    return along(along(from, pull, t), along(pull, to, t), t);
  });

/** The car from the side, in millimeters from its nose and up from the road. Its length, height, wheelbase, overhangs,
 * ground clearance and wheels are the design's; the outline between them is a sketch of a hatchback, split where one
 * feature of the drag build-up ends and the next begins. */
export function sideView(car: CarSpec) {
  const L = car.lengthMm, H = car.heightMm, floor = car.groundClearanceMm;
  const at = (x: number, y: number): Point => [x * L, y * H];
  const sill = floor + 0.07 * H;
  const noseLow: Point = [0.012 * L, sill], nose = at(0, 0.3), hoodEdge = at(0.035, 0.5), cowl = at(0.29, 0.66), screenTop = at(0.43, 0.985);
  const roofPull = at(0.55, 1.02), roofRear = at(0.845, 0.965), glassFoot = at(0.955, 0.66), tail = at(1, 0.58);
  const tailLow: Point = [0.985 * L, sill], floorRear: Point = [0.96 * L, floor], floorFront: Point = [0.04 * L, floor];
  const outline: { feature: DragFeatureId; points: Point[] }[] = [
    { feature: 'front', points: [floorFront, noseLow, nose, ...bend(nose, hoodEdge, cowl, 0, 0.5)] },
    { feature: 'screen', points: [...bend(nose, hoodEdge, cowl, 0.5, 1), screenTop] },
    { feature: 'roof', points: bend(screenTop, roofPull, roofRear) },
    { feature: 'rear', points: [roofRear, ...bend(glassFoot, at(1, 0.66), tail), tailLow, floorRear] },
    { feature: 'underbody', points: [floorRear, floorFront] },
  ];
  const radius = tireSize(car.tire.size).diameterMm / 2;
  const axles = [car.frontOverhangMm, car.frontOverhangMm + car.wheelbaseMm];
  return {
    outline, radius, axles,
    glass: [at(0.31, 0.67), at(0.44, 0.95), at(0.8, 0.93), at(0.9, 0.69)],
    mirror: at(0.315, 0.69),
    grille: [at(0.004, 0.17), at(0.001, 0.28)] as const,
    liftFoot: at(0.55, 1.04),
    // The spoiler carries on from the roof's rear edge: 30 % as long as the rear window's slope, as in the study its drag comes from.
    spoiler: { hinge: roofRear, lengthMm: 0.3 * Math.hypot(glassFoot[0] - roofRear[0], glassFoot[1] - roofRear[1]), roofDeg: Math.atan2(roofRear[1] - roofPull[1], roofRear[0] - roofPull[0]) * 180 / Math.PI },
  };
}
