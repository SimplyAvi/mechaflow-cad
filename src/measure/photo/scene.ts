/* Photos of an object of known size lying on the marker sheet, rendered by casting a ray through
 * every pixel: the tests' photos and the sample arms'. It shares only the sheet's layout with the
 * app's measuring, none of its camera or fitting code, so the two cannot agree by sharing a
 * mistake. */

import { CHECK_BAR_MM, MARKER_MM, PAGES, SHEET_LENGTH_MM, SHEET_MARKERS } from './layout';

export type Rgb = [number, number, number];
type Vec = [number, number, number];

/** An arm, or a can: oval sections across a straight axis, resting on the sheet, the half width
 * and half depth straight between the listed stations. `atMm` is from the wrist crease. */
export interface TestObject {
  stations: { atMm: number; halfWidth: number; halfDepth: number }[];
  fromMm: number; toMm: number;
  /** Where the wrist crease is on the sheet, and how the arm is turned from the sheet's length. */
  wristOnSheet: [number, number];
  turnDegrees: number;
  dotsAtMm: [number, number];
  skin: Rgb;
}

/** A forearm the size of an adult's, narrow at the wrist. */
export const FOREARM: TestObject = {
  stations: [
    { atMm: 0, halfWidth: 29, halfDepth: 20 }, { atMm: 15, halfWidth: 30, halfDepth: 21 }, { atMm: 60, halfWidth: 33, halfDepth: 25 },
    { atMm: 105, halfWidth: 38, halfDepth: 30 }, { atMm: 150, halfWidth: 42, halfDepth: 34 }, { atMm: 195, halfWidth: 44, halfDepth: 37 },
    { atMm: 230, halfWidth: 44, halfDepth: 38 },
  ],
  fromMm: -55, toMm: 250, wristOnSheet: [32, 4], turnDegrees: 3, dotsAtMm: [0, 190], skin: [198, 146, 118],
};

/** A 66 mm drink can's size, the object to try the method on first. */
export const CAN: TestObject = {
  stations: [{ atMm: 0, halfWidth: 33, halfDepth: 33 }, { atMm: 168, halfWidth: 33, halfDepth: 33 }],
  fromMm: -10, toMm: 158, wristOnSheet: [50, 0], turnDegrees: 0, dotsAtMm: [0, 140], skin: [190, 40, 45],
};

export function sizeAt(object: TestObject, atMm: number): { halfWidth: number; halfDepth: number } {
  const { stations } = object;
  let i = 0;
  while (i < stations.length - 2 && atMm > stations[i + 1]!.atMm) i++;
  const low = stations[i]!, high = stations[i + 1]!;
  const share = Math.max(0, Math.min(1, (atMm - low.atMm) / (high.atMm - low.atMm)));
  return { halfWidth: low.halfWidth + (high.halfWidth - low.halfWidth) * share, halfDepth: low.halfDepth + (high.halfDepth - low.halfDepth) * share };
}

/** The way round an oval, added up over short straight steps. */
export function aroundOval(halfWidth: number, halfDepth: number): number {
  const steps = 7200, at = (i: number) => [halfWidth * Math.cos(2 * Math.PI * i / steps), halfDepth * Math.sin(2 * Math.PI * i / steps)] as const;
  let sum = 0;
  for (let i = 0; i < steps; i++) sum += Math.hypot(at(i + 1)[0] - at(i)[0], at(i + 1)[1] - at(i)[1]);
  return sum;
}

export interface Shot {
  /** Degrees down from level: 90 is straight down. */
  elevation: number;
  /** Degrees round the sheet: -90 looks from its -y side, 90 from its +y side. */
  azimuth: number;
  distanceMm: number;
  /** Degrees the phone is tipped from level. */
  roll?: number;
  width: number; height: number; focalPx: number; k1?: number;
  /** How far the object has slid on the sheet for this photo. */
  slid?: [number, number];
}

/** Top and both sides, never quite as square or level as asked. The app asks for sides 30 degrees
 * down and accepts 45, which these are unless told. */
export function shots(size = 1, sideDown = 45): Shot[] {
  const frame = { width: Math.round(2016 * size), height: Math.round(1512 * size), focalPx: 1480 * size, distanceMm: 470 };
  return [
    { ...frame, elevation: 86, azimuth: -90 },
    { ...frame, elevation: sideDown - 2, azimuth: -84 },
    { ...frame, elevation: sideDown + 2, azimuth: 97 },
  ];
}

const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normal = (a: Vec): Vec => { const n = Math.hypot(...a); return [a[0] / n, a[1] / n, a[2] / n]; };

/** The camera of a shot, aimed at the middle of the sheet. */
function aim(shot: Shot) {
  const down = shot.elevation * Math.PI / 180, round = shot.azimuth * Math.PI / 180;
  const target: Vec = [130, 0, 20];
  const eye: Vec = [
    target[0] + shot.distanceMm * Math.cos(down) * Math.cos(round),
    target[1] + shot.distanceMm * Math.cos(down) * Math.sin(round),
    target[2] + shot.distanceMm * Math.sin(down),
  ];
  const forward = normal([target[0] - eye[0], target[1] - eye[1], target[2] - eye[2]]);
  // The sheet's length runs across the photo, held level.
  const sideways: Vec = [-Math.sin(round), Math.cos(round), 0];
  const level = normal([-sideways[0], -sideways[1], -sideways[2]]);
  const under = normal(cross(forward, level));
  const tip = (shot.roll ?? 0) * Math.PI / 180;
  const right: Vec = [0, 1, 2].map(i => level[i]! * Math.cos(tip) + under[i]! * Math.sin(tip)) as Vec;
  const below: Vec = [0, 1, 2].map(i => under[i]! * Math.cos(tip) - level[i]! * Math.sin(tip)) as Vec;
  return { eye, forward, right, below };
}

/** Where a point of the sheet's space lands in a shot, for marking dots and edges in a test. */
export function seenAt(shot: Shot, point: Vec): [number, number] {
  const { eye, forward, right, below } = aim(shot);
  const out: Vec = [point[0] - eye[0], point[1] - eye[1], point[2] - eye[2]];
  const along = (axis: Vec) => out[0] * axis[0] + out[1] * axis[1] + out[2] * axis[2];
  const u = along(right) / along(forward), v = along(below) / along(forward);
  const bend = 1 + (shot.k1 ?? 0) * (u * u + v * v);
  return [(shot.width - 1) / 2 + shot.focalPx * u * bend, (shot.height - 1) / 2 + shot.focalPx * v * bend];
}

/** A point of the object's own space (along, across, up) on the sheet. */
export function onSheet(object: TestObject, [x, y, z]: Vec, slid: [number, number] = [0, 0]): Vec {
  const turn = object.turnDegrees * Math.PI / 180;
  return [
    object.wristOnSheet[0] + slid[0] + x * Math.cos(turn) - y * Math.sin(turn),
    object.wristOnSheet[1] + slid[1] + x * Math.sin(turn) + y * Math.cos(turn),
    z,
  ];
}

/** The two dots, on top of the object. */
export const dotPlaces = (object: TestObject, slid?: [number, number]): Vec[] =>
  object.dotsAtMm.map(at => onSheet(object, [at, 0, 2 * sizeAt(object, at).halfDepth], slid));

/** The two edges a camera sees of the section at a distance: the points of its oval the lines of
 * sight graze, on the side nearer -y first. */
export function edgePlaces(object: TestObject, shot: Shot, atMm: number): [Vec, Vec] {
  const { eye } = aim(shot);
  const turn = object.turnDegrees * Math.PI / 180, slid = shot.slid ?? [0, 0];
  const dx = eye[0] - object.wristOnSheet[0] - slid[0], dy = eye[1] - object.wristOnSheet[1] - slid[1];
  const local: Vec = [dx * Math.cos(turn) + dy * Math.sin(turn), -dx * Math.sin(turn) + dy * Math.cos(turn), eye[2]];
  const { halfWidth: a, halfDepth: b } = sizeAt(object, atMm);
  // In the oval stretched to a circle of radius 1, the two tangent points from the camera.
  const py = local[1] / a, pz = (local[2] - b) / b, d = Math.hypot(py, pz);
  const toward = Math.atan2(pz, py), spread = Math.acos(1 / d);
  const points = [toward + spread, toward - spread].map(angle => onSheet(object, [atMm, a * Math.cos(angle), b + b * Math.sin(angle)], slid));
  return points.sort((p, q) => p[1] - q[1]) as [Vec, Vec];
}

const PAPER: Rgb = [236, 234, 229], INK: Rgb = [28, 28, 30], TABLE: Rgb = [112, 122, 138], DOT: Rgb = [30, 40, 110];

/** A printed page, in millimetres across the arm and along it, with the sheet's own area in its
 * middle and the table beyond. White paper laid each side of a page reads as a wider one. */
export interface Page { width: number; height: number }

function sheetColour(x: number, y: number, page: Page, table: Rgb): Rgb {
  const end = (page.height - SHEET_LENGTH_MM) / 2;
  if (x < -end || x > SHEET_LENGTH_MM + end || Math.abs(y) > page.width / 2) return table;
  if (Math.abs(x - 10) < 0.3 && Math.abs(y) < CHECK_BAR_MM / 2) return INK;
  for (const marker of SHEET_MARKERS) {
    const [x0, y0] = marker.corners[0]!;
    if (x < x0 || x >= x0 + MARKER_MM || y < y0 || y >= y0 + MARKER_MM) continue;
    const row = Math.floor((x - x0) / (MARKER_MM / 6)), column = Math.floor((y - y0) / (MARKER_MM / 6));
    const white = row > 0 && row < 5 && column > 0 && column < 5 && marker.pattern[(row - 1) * 4 + column - 1] === '1';
    return white ? PAPER : INK;
  }
  return PAPER;
}

export interface RenderedPhoto { width: number; height: number; data: Uint8ClampedArray }

export interface RenderOptions { samples?: number; noise?: number; seed?: number; page?: Page; table?: Rgb }

export function render(object: TestObject, shot: Shot, { samples = 2, noise = 3, seed = 1, page = PAGES.a4, table = TABLE }: RenderOptions = {}): RenderedPhoto {
  const { eye, forward, right, below } = aim(shot);
  const turn = object.turnDegrees * Math.PI / 180, cos = Math.cos(turn), sin = Math.sin(turn);
  const slid = shot.slid ?? [0, 0];
  const ox = object.wristOnSheet[0] + slid[0], oy = object.wristOnSheet[1] + slid[1];
  const light = normal([0.25, -0.35, 0.9]);
  const data = new Uint8ClampedArray(shot.width * shot.height * 4);
  const k1 = shot.k1 ?? 0;
  let state = seed;
  const random = () => (state = (state * 16807) % 2147483647) / 2147483647;
  const colourOf = (u: number, v: number): Rgb => {
    let nu = u, nv = v;
    for (let i = 0; k1 && i < 6; i++) {
      const bend = 1 + k1 * (nu * nu + nv * nv);
      nu = u / bend;
      nv = v / bend;
    }
    const rx = forward[0] + nu * right[0] + nv * below[0], ry = forward[1] + nu * right[1] + nv * below[1], rz = forward[2] + nu * right[2] + nv * below[2];
    // The ray in the object's own space.
    const ex = (eye[0] - ox) * cos + (eye[1] - oy) * sin, ey = -(eye[0] - ox) * sin + (eye[1] - oy) * cos, ez = eye[2];
    const dx = rx * cos + ry * sin, dy = -rx * sin + ry * cos, dz = rz;
    // Starting where the ray passes about the arm's middle height, so a ray that grazes a wide part
    // is not tried against a narrow one: the oval there, then the oval where that hit.
    const within = (x: number) => Math.max(object.fromMm, Math.min(object.toMm, x));
    let at = within(ex + (30 - ez) / dz * dx), hit = 0;
    for (let i = 0; i < 4; i++) {
      const { halfWidth: a, halfDepth: b } = sizeAt(object, at);
      const qa = (dy / a) ** 2 + (dz / b) ** 2, qb = 2 * (ey * dy / (a * a) + (ez - b) * dz / (b * b)), qc = (ey / a) ** 2 + ((ez - b) / b) ** 2 - 1;
      const under = qb * qb - 4 * qa * qc;
      if (under < 0) { hit = 0; break; }
      hit = (-qb - Math.sqrt(under)) / (2 * qa);
      at = Math.max(object.fromMm - 1, Math.min(object.toMm + 1, ex + hit * dx));
    }
    if (hit > 0 && at >= object.fromMm && at <= object.toMm) {
      const x = ex + hit * dx, y = ey + hit * dy, z = ez + hit * dz;
      const { halfWidth: a, halfDepth: b } = sizeAt(object, x);
      const out = normal([0, y / (a * a), (z - b) / (b * b)]);
      const shade = 0.62 + 0.38 * Math.max(0, out[1] * (light[0] * sin + light[1] * cos) + out[2] * light[2]);
      const marked = z > b && object.dotsAtMm.some(dot => Math.hypot(x - dot, y) < 4);
      return (marked ? DOT : object.skin).map(value => value * shade) as Rgb;
    }
    if (dz >= 0) return table;
    const t = -ez / dz;
    return sheetColour(eye[0] + t * rx, eye[1] + t * ry, page, table);
  };

  for (let py = 0; py < shot.height; py++) {
    for (let px = 0; px < shot.width; px++) {
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = (px + (sx + 0.5) / samples - 0.5 - (shot.width - 1) / 2) / shot.focalPx;
          const v = (py + (sy + 0.5) / samples - 0.5 - (shot.height - 1) / 2) / shot.focalPx;
          const [cr, cg, cb] = colourOf(u, v);
          r += cr; g += cg; b += cb;
        }
      }
      const grain = noise * (random() + random() + random() - 1.5) * 2, n = samples * samples, i = (py * shot.width + px) * 4;
      data[i] = r / n + grain;
      data[i + 1] = g / n + grain;
      data[i + 2] = b / n + grain;
      data[i + 3] = 255;
    }
  }
  return { width: shot.width, height: shot.height, data };
}
