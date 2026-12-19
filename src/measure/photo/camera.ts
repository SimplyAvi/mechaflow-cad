/* A pinhole camera with one radial distortion term, as OpenCV solves it: a sheet point X is at
 * R·X + t in front of the camera. Pixel (0, 0) is the middle of the top left pixel. */

export type V3 = [number, number, number];
export type Pixel = [number, number];

export interface Camera {
  focalPx: number;
  centre: Pixel;
  k1: number;
  /** The rotation from sheet to camera, row by row. */
  rotation: number[];
  translation: V3;
}

export interface Ray { from: V3; /** Unit length. */ toward: V3 }

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const subtract = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const length = (a: V3): number => Math.hypot(...a);
export const unit = (a: V3): V3 => scale(a, 1 / length(a));

const rows = (r: readonly number[], v: V3): V3 => [
  r[0]! * v[0] + r[1]! * v[1] + r[2]! * v[2],
  r[3]! * v[0] + r[4]! * v[1] + r[5]! * v[2],
  r[6]! * v[0] + r[7]! * v[1] + r[8]! * v[2],
];
const columns = (r: readonly number[], v: V3): V3 => [
  r[0]! * v[0] + r[3]! * v[1] + r[6]! * v[2],
  r[1]! * v[0] + r[4]! * v[1] + r[7]! * v[2],
  r[2]! * v[0] + r[5]! * v[1] + r[8]! * v[2],
];

/** Where the camera stands, in sheet coordinates. */
export const cameraPlace = (camera: Camera): V3 => scale(columns(camera.rotation, camera.translation), -1);

/** Where a sheet point lands in the photo, or null behind the camera. */
export function project(camera: Camera, point: V3): Pixel | null {
  const [x, y, z] = add(rows(camera.rotation, point), camera.translation);
  if (z <= 1e-6) return null;
  const u = x / z, v = y / z, bend = 1 + camera.k1 * (u * u + v * v);
  return [camera.centre[0] + camera.focalPx * u * bend, camera.centre[1] + camera.focalPx * v * bend];
}

/** The line of sight through a pixel. */
export function rayThrough(camera: Camera, [px, py]: Pixel): Ray {
  const bentU = (px - camera.centre[0]) / camera.focalPx, bentV = (py - camera.centre[1]) / camera.focalPx;
  let u = bentU, v = bentV;
  for (let i = 0; i < 12; i++) {
    const bend = 1 + camera.k1 * (u * u + v * v);
    u = bentU / bend;
    v = bentV / bend;
  }
  return { from: cameraPlace(camera), toward: unit(columns(camera.rotation, [u, v, 1])) };
}

/** How steeply the camera looks down at a point of the sheet, in degrees: 90 is straight down. */
export function elevationDegrees(camera: Camera, at: V3): number {
  const [x, y, z] = subtract(cameraPlace(camera), at);
  return Math.atan2(z, Math.hypot(x, y)) * 180 / Math.PI;
}

/** `matrix`·x = `vector` for a small square system, by elimination with row swaps. */
export function solveLinear(matrix: number[][], vector: number[]): number[] | null {
  const n = vector.length, a = matrix.map((row, i) => [...row, vector[i]!]);
  for (let column = 0; column < n; column++) {
    let pivot = column;
    for (let row = column + 1; row < n; row++) if (Math.abs(a[row]![column]!) > Math.abs(a[pivot]![column]!)) pivot = row;
    if (Math.abs(a[pivot]![column]!) < 1e-12) return null;
    [a[column], a[pivot]] = [a[pivot]!, a[column]!];
    for (let row = column + 1; row < n; row++) {
      const factor = a[row]![column]! / a[column]![column]!;
      for (let k = column; k <= n; k++) a[row]![k]! -= factor * a[column]![k]!;
    }
  }
  const out = new Array<number>(n).fill(0);
  for (let row = n - 1; row >= 0; row--) {
    let sum = a[row]![n]!;
    for (let k = row + 1; k < n; k++) sum -= a[row]![k]! * out[k]!;
    out[row] = sum / a[row]![row]!;
  }
  return out;
}
