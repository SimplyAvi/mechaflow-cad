/* From the places marked in three photos to a width and a way round at each line.
 *
 * Two dots on the back of the forearm give the arm's own coordinates (x from the wrist crease toward
 * the elbow, y across, z up off the sheet) and show whether the arm stayed still: all three lines of
 * sight to a dot meet at one point only if it did. Each edge marked in a photo is a line of sight
 * that only grazes the arm, and each line's section is the oval that grazes them all. */

import { dot, rayThrough, scale, solveLinear, subtract, add, length, unit, type Camera, type Pixel, type Ray, type V3 } from './camera';

/** A dot's lines of sight missing each other by more than this says the arm moved between photos,
 * or a dot was marked in the wrong place. */
export const MOVED_MM = 2.5;
/** A marked edge this far off the fitted oval says the photos disagree at that line. An arm is not
 * a perfect oval, so it allows more than the dots do. */
export const DISAGREE_MM = 4;
/** The dots are at least this far apart along the arm. */
const DOTS_APART_MM = 60;

/** The point nearest all the lines, and how far the worst of them passes from it. */
export function meetingPoint(rays: readonly Ray[]): { at: V3; missMm: number } | null {
  const matrix = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], vector = [0, 0, 0];
  for (const { from, toward } of rays) {
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      const across = (i === j ? 1 : 0) - toward[i]! * toward[j]!;
      matrix[i]![j]! += across;
      vector[i]! += across * from[j]!;
    }
  }
  const at = solveLinear(matrix, vector) as V3 | null;
  if (!at) return null;
  return { at, missMm: Math.max(...rays.map(({ from, toward }) => {
    const out = subtract(at, from);
    return length(subtract(out, scale(toward, dot(out, toward))));
  })) };
}

export interface ArmFrame {
  /** A sheet point in the arm's coordinates. */
  point: (sheet: V3) => V3;
  direction: (sheet: V3) => V3;
  /** An arm point back on the sheet. */
  onSheet: (arm: V3) => V3;
}

export interface Dots {
  frame: ArmFrame;
  /** How thick the arm is at the two dots, and how far along the second one is. */
  wristHeightMm: number; elbowHeightMm: number; elbowAtMm: number;
  missMm: number;
  moved: boolean;
}

/** The arm's place from the two dots marked in every photo, or why they cannot be used. */
export function placeDots(cameras: readonly Camera[], wrist: readonly Pixel[], elbow: readonly Pixel[]): Dots | { problem: string } {
  const meet = (dots: readonly Pixel[]) => meetingPoint(dots.map((pixel, i) => rayThrough(cameras[i]!, pixel)));
  const first = meet(wrist), second = meet(elbow);
  if (!first || !second) return { problem: 'The photos are too alike to place the dots. Take the side photos from the two sides.' };
  const along: V3 = [second.at[0] - first.at[0], second.at[1] - first.at[1], 0];
  const apart = length(along);
  if (apart < DOTS_APART_MM) return { problem: 'The two dots are too close. One goes on the wrist crease and the other a hand’s length or more toward the elbow.' };
  const e = unit(along), n: V3 = [-e[1], e[0], 0], origin: V3 = [first.at[0], first.at[1], 0];
  const direction = (v: V3): V3 => [dot(v, e), dot(v, n), v[2]];
  const missMm = Math.max(first.missMm, second.missMm);
  return {
    frame: {
      direction,
      point: sheet => direction(subtract(sheet, origin)),
      onSheet: ([x, y, z]) => add(add(origin, scale(e, x)), add(scale(n, y), [0, 0, z])),
    },
    wristHeightMm: first.at[2], elbowHeightMm: second.at[2], elbowAtMm: apart,
    missMm, moved: missMm > MOVED_MM,
  };
}

/** The line of sight through a pixel, in the arm's coordinates. */
export function armRay(camera: Camera, frame: ArmFrame, pixel: Pixel): Ray {
  const ray = rayThrough(camera, pixel);
  return { from: frame.point(ray.from), toward: frame.direction(ray.toward) };
}

export interface Section { y: number; z: number; /** Half the width. */ a: number; /** Half the depth. */ b: number }

export const wayRound = ({ a, b }: { a: number; b: number }): number => {
  const h = ((a - b) / (a + b)) ** 2;
  return Math.PI * (a + b) * (1 + 3 * h / (10 + Math.sqrt(4 - 3 * h)));
};

/** How far an oval is from grazing a line of sight (0 when it just touches), and where along the
 * arm it would touch. */
function graze(ray: Ray, { y, z, a, b }: Section): { offMm: number; atMm: number } {
  const [, dy, dz] = ray.toward, across = Math.hypot(dy, dz);
  const ny = -dz / across, nz = dy / across;
  const offset = ny * (y - ray.from[1]) + nz * (z - ray.from[2]);
  const reach = Math.hypot(a * ny, b * nz), side = Math.sign(offset) || 1;
  const touchY = y - side * a * a * ny / reach, touchZ = z - side * b * b * nz / reach;
  const t = ((touchY - ray.from[1]) * dy + (touchZ - ray.from[2]) * dz) / (across * across);
  return { offMm: Math.abs(offset) - reach, atMm: ray.from[0] + t * ray.toward[0] };
}

export interface Line {
  id: string;
  distanceMm: number;
  /** The edges marked in each photo at this line, fewer than two where they are not both seen. */
  edges: readonly (readonly Pixel[])[];
}
export interface LineFit {
  id: string; distanceMm: number; widthMm: number; circumferenceMm: number;
  /** The fitted oval, for drawing it back on the photos. */
  oval: Section;
  /** The furthest a marked edge is from grazing it, the arm's widening allowed for. */
  missMm: number;
}

/* The arm lies on the sheet and a forearm is about three quarters as deep as wide: held only
 * loosely, to settle what the lines of sight leave open. */
const RESTING_MM = 8, ROUNDNESS = 0.75, ROUNDNESS_MM = 20;

type Params = [number, number, number, number];
const section = ([y, z, a, b]: Params): Section => ({ y, z, a, b });

/** The least-squares oval for one line's rays, with the arm widening by `slope` per millimetre. */
function fitOval(rays: readonly Ray[], distanceMm: number, start: Params, slope: Params): { params: Params; missMm: number } {
  const residuals = (params: Params) => [
    ...rays.map(ray => {
      let offMm = 0, at = distanceMm;
      // Where the line of sight touches is not quite on the line: the oval there is a little other.
      for (let i = 0; i < 3; i++) {
        const shift = Math.max(-40, Math.min(40, at - distanceMm));
        ({ offMm, atMm: at } = graze(ray, section(params.map((value, k) => value + slope[k]! * shift) as Params)));
      }
      return offMm;
    }),
    (params[1] - params[3]) / RESTING_MM,
    (params[3] - ROUNDNESS * params[2]) / ROUNDNESS_MM,
  ];
  const cost = (values: number[]) => values.reduce((sum, value) => sum + value * value, 0);
  let params = start, values = residuals(params), damping = 1e-3;
  for (let step = 0; step < 60; step++) {
    const jacobian = [0, 1, 2, 3].map(k => {
      const nudged = [...params] as Params;
      nudged[k]! += 1e-3;
      return residuals(nudged).map((value, i) => (value - values[i]!) / 1e-3);
    });
    const normal = jacobian.map((column, i) => jacobian.map((other, j) => column.reduce((sum, value, r) => sum + value * other[r]!, 0) * (i === j ? 1 + damping : 1)));
    const move = solveLinear(normal, jacobian.map(column => -column.reduce((sum, value, r) => sum + value * values[r]!, 0)));
    if (!move) break;
    const next = params.map((value, k) => value + move[k]!) as Params;
    next[2] = Math.max(5, next[2]);
    next[3] = Math.max(5, next[3]);
    const after = residuals(next);
    if (cost(after) < cost(values)) {
      params = next;
      values = after;
      damping /= 4;
      if (Math.hypot(...move) < 1e-4) break;
    } else damping *= 8;
  }
  return { params, missMm: Math.max(...values.slice(0, rays.length).map(Math.abs)) };
}

/** The first guess: where the two edges of the photo looking most nearly straight down fall. */
function firstGuess(byPhoto: readonly (readonly Ray[])[]): Params {
  const steepest = [...byPhoto].sort((a, b) => Math.abs(b[0]!.toward[2]) - Math.abs(a[0]!.toward[2]))[0]!;
  const [one, two] = steepest.map(({ from, toward }) => from[1] + (25 - from[2]) / toward[2] * toward[1]) as [number, number];
  const a = Math.max(10, Math.abs(one - two) / 2);
  return [(one + two) / 2, ROUNDNESS * a, a, ROUNDNESS * a];
}

/** A width and way round for every line with both edges marked in every photo, in the lines' order.
 * Two photos alone leave an oval free to bend to wrong marks without showing that they disagree. */
export function fitLines(cameras: readonly Camera[], frame: ArmFrame, lines: readonly Line[]): LineFit[] {
  const found = lines.flatMap(line => {
    if (line.edges.some(edges => edges.length !== 2)) return [];
    const byPhoto = line.edges.map((edges, i) => edges.map(pixel => armRay(cameras[i]!, frame, pixel)));
    return [{ line, rays: byPhoto.flat(), params: firstGuess(byPhoto), missMm: 0 }];
  });
  const order = [...found].sort((a, b) => a.line.distanceMm - b.line.distanceMm);
  // Each line fitted alone, then again knowing how the arm widens between its neighbours.
  for (let pass = 0; pass < 3; pass++) {
    const slopes = order.map((item, i): Params => {
      const before = order[Math.max(0, i - 1)]!, after = order[Math.min(order.length - 1, i + 1)]!;
      const run = after.line.distanceMm - before.line.distanceMm;
      return [0, 1, 2, 3].map(k => pass && run > 0 ? (after.params[k]! - before.params[k]!) / run : 0) as Params;
    });
    const next = order.map((item, i) => fitOval(item.rays, item.line.distanceMm, item.params, slopes[i]!));
    order.forEach((item, i) => Object.assign(item, next[i]!));
  }
  return found.map(({ line, params, missMm }) => ({
    id: line.id, distanceMm: line.distanceMm,
    widthMm: 2 * params[2], circumferenceMm: wayRound(section(params)), oval: section(params),
    missMm,
  }));
}
