/* The shape of a measured forearm. Each reading fixes an oval of four tangent arcs, which sketches
 * can draw (they have no ellipse), and the ovals are blended between readings. Nothing is drawn
 * before the first reading or past the last: guessing there was 18 to 61 mm out in tests.
 *
 * Arm coordinates, in millimetres: x from the wrist crease toward the elbow, y across the arm and
 * z from the palm side up to the back of the forearm, palm down. In the view the arm's middle line
 * is AXIS_HEIGHT_MM above the floor. */

import type { AroundArm, BodyPoint, BodyReading, MeasuredReference } from '../precision/documents';
import type { Vec3 } from '../precision/model';

/** How far round each of the two tighter end arcs turns, either side of the oval's long axis.
 * At 55 degrees the arcs stay within 0.5 mm of an ellipse of forearm proportions. */
const END_HALF_ANGLE = 55 * Math.PI / 180;
/* With arc joints at that angle, the way round is 2π·long - SHORTFALL·(long - short). */
const SHORTFALL = 4 * (Math.PI / 2 * Math.cos(END_HALF_ANGLE) - Math.PI / 2 + END_HALF_ANGLE) / (Math.cos(END_HALF_ANGLE) + Math.sin(END_HALF_ANGLE) - 1);
/** The flattest a section may be, shorter way over longer. A forearm is between about 0.6 and 0.9,
 * so anything past this is a mistyped number. */
const FLATTEST = 0.45;
/** The way round of the flattest oval of a width, per millimetre of it. */
const LEAST_AROUND = (2 * Math.PI - SHORTFALL * (1 - FLATTEST)) / 2;
/** The widths a forearm or a child's wrist could have. */
export const WIDTH_LIMITS_MM: readonly [number, number] = [15, 300];
const DISTANCE_LIMIT_MM = 800;
/** How high above the floor the arm's middle line is shown, clear of the thickest elbow. */
export const AXIS_HEIGHT_MM = 60;

/** The way round a section of this width can be. */
export const aroundLimits = (widthMm: number): [number, number] => [widthMm * LEAST_AROUND, widthMm * LEAST_AROUND / FLATTEST];

export interface Arc { centerU: number; centerV: number; radius: number; /** Outward directions it turns through, radians, from u toward v. */ from: number; to: number }
/** A section: u across the arm, v from the palm side up. */
export interface Oval { halfWidth: number; halfDepth: number; arcs: [Arc, Arc, Arc, Arc] }

/** The oval of four arcs with exactly this width and this way round. */
export function ovalOf(widthMm: number, circumferenceMm: number): Oval {
  const half = widthMm / 2;
  const wide = circumferenceMm <= 2 * Math.PI * half;
  const long = wide ? half : (circumferenceMm - SHORTFALL * half) / (2 * Math.PI - SHORTFALL);
  const short = wide ? half - (2 * Math.PI * half - circumferenceMm) / SHORTFALL : half;
  const join = (long - short) / (Math.cos(END_HALF_ANGLE) + Math.sin(END_HALF_ANGLE) - 1);
  const endRadius = long - join * Math.cos(END_HALF_ANGLE), sideRadius = endRadius + join;
  const end = long - endRadius, side = sideRadius - short;
  // The arcs, going round from the long axis along u (wide) or along v (deep).
  const turn = wide ? 0 : Math.PI / 2, a = END_HALF_ANGLE;
  const center = (along: number, across: number): [number, number] => wide ? [along, across] : [-across, along];
  const arc = ([centerU, centerV]: [number, number], radius: number, from: number, to: number): Arc => ({ centerU, centerV, radius, from: from + turn, to: to + turn });
  return {
    halfWidth: half, halfDepth: wide ? short : long,
    arcs: [
      arc(center(end, 0), endRadius, -a, a),
      arc(center(0, -side), sideRadius, a, Math.PI - a),
      arc(center(-end, 0), endRadius, Math.PI - a, Math.PI + a),
      arc(center(0, side), sideRadius, Math.PI + a, 2 * Math.PI - a),
    ],
  };
}

/** How round the ends of a sized oval are: their radius, of its half depth. */
const SIZED_END_SHARE = 0.8;
/** The oval of four arcs with exactly this width and this depth, as a hand is sized. Unlike `ovalOf`, its arcs meet
 * wherever keeps the ends round, so even a section as flat as the palm has no sharp edge. */
export function ovalSized(widthMm: number, depthMm: number): Oval {
  const wide = widthMm >= depthMm;
  const [long, short] = [Math.max(widthMm, depthMm) / 2, Math.min(widthMm, depthMm) / 2];
  const endRadius = SIZED_END_SHARE * short;
  // The ends' half angle: where an end arc meets a side arc with the same tangent, both through the section's edges.
  const half = Math.max(1e-3, Math.PI / 2 - 2 * Math.atan((short - endRadius) / Math.max(1e-9, long - endRadius)));
  const sideRadius = (long - endRadius) / Math.cos(half) + endRadius;
  const end = long - endRadius, side = sideRadius - short;
  const turn = wide ? 0 : Math.PI / 2;
  const center = (along: number, across: number): [number, number] => wide ? [along, across] : [-across, along];
  const arc = ([centerU, centerV]: [number, number], radius: number, from: number, to: number): Arc => ({ centerU, centerV, radius, from: from + turn, to: to + turn });
  return {
    halfWidth: widthMm / 2, halfDepth: depthMm / 2,
    arcs: [
      arc(center(end, 0), endRadius, -half, half),
      arc(center(0, -side), sideRadius, half, Math.PI - half),
      arc(center(-end, 0), endRadius, Math.PI - half, Math.PI + half),
      arc(center(0, side), sideRadius, Math.PI + half, 2 * Math.PI - half),
    ],
  };
}

const TURN = 2 * Math.PI;
/** The arc that faces `direction`. */
export function arcFacing(oval: Oval, direction: number): Arc {
  const [first] = oval.arcs;
  const at = first.from + ((direction - first.from) % TURN + TURN) % TURN;
  return oval.arcs.find(arc => at <= arc.to + 1e-12) ?? first;
}
/** The point of the outline whose outward direction is `direction`, pushed `outMm` further out. */
export function ovalPoint(oval: Oval, direction: number, outMm = 0, arc = arcFacing(oval, direction)): [number, number] {
  const radius = arc.radius + outMm;
  return [arc.centerU + radius * Math.cos(direction), arc.centerV + radius * Math.sin(direction)];
}
export const ovalAround = (oval: Oval): number => oval.arcs.reduce((sum, arc) => sum + arc.radius * (arc.to - arc.from), 0);

export interface Complete { id: string; distanceMm: number; circumferenceMm: number; widthMm: number }
export type ReadingState =
  | { state: 'empty' }
  | { state: 'incomplete'; missing: ('distance' | 'around' | 'width')[] }
  | { state: 'invalid'; reason: string; field: 'distance' | 'around' | 'width' }
  | { state: 'ready'; reading: Complete };

/** Whether a row of the table can be drawn, and if not, why. `length` writes a length for a message. */
export function readingState(reading: BodyReading, readings: readonly BodyReading[], length: (mm: number) => string): ReadingState {
  const { id, distanceMm, circumferenceMm, widthMm } = reading;
  if (distanceMm === null && circumferenceMm === null && widthMm === null) return { state: 'empty' };
  if (distanceMm === null || circumferenceMm === null || widthMm === null) {
    return { state: 'incomplete', missing: [...distanceMm === null ? ['distance' as const] : [], ...circumferenceMm === null ? ['around' as const] : [], ...widthMm === null ? ['width' as const] : []] };
  }
  if (distanceMm > DISTANCE_LIMIT_MM) return { state: 'invalid', field: 'distance', reason: `No forearm is ${length(distanceMm)} long. Check the distance.` };
  if (widthMm < WIDTH_LIMITS_MM[0] || widthMm > WIDTH_LIMITS_MM[1]) {
    return { state: 'invalid', field: 'width', reason: `A width is between ${length(WIDTH_LIMITS_MM[0])} and ${length(WIDTH_LIMITS_MM[1])}.` };
  }
  const [least, most] = aroundLimits(widthMm);
  if (circumferenceMm < least || circumferenceMm > most) {
    return { state: 'invalid', field: 'around', reason: `A section ${length(widthMm)} wide measures ${length(Math.ceil(least))} to ${length(Math.floor(most))} around. Check both numbers.` };
  }
  const before = readings.slice(0, readings.findIndex(item => item.id === id));
  if (before.some(item => item.distanceMm === distanceMm && item.circumferenceMm !== null && item.widthMm !== null)) {
    return { state: 'invalid', field: 'distance', reason: `Another reading is already at ${length(distanceMm)}.` };
  }
  return { state: 'ready', reading: { id, distanceMm, circumferenceMm, widthMm } };
}

/** The readings that can be drawn, from the wrist up. */
export function drawableReadings(readings: readonly BodyReading[]): Complete[] {
  return readings.flatMap(reading => {
    const found = readingState(reading, readings, String);
    return found.state === 'ready' ? [found.reading] : [];
  }).sort((a, b) => a.distanceMm - b.distanceMm);
}

/** A smooth curve through the points that never overshoots between two of them (Fritsch-Carlson). */
export function smoothThrough(xs: readonly number[], ys: readonly number[]): (x: number) => number {
  const n = xs.length;
  if (n === 1) return () => ys[0]!;
  const step = xs.slice(1).map((x, i) => x - xs[i]!);
  const slope = step.map((h, i) => (ys[i + 1]! - ys[i]!) / h);
  const tangent = xs.map((_, i) => {
    if (i === 0) return slope[0]!;
    if (i === n - 1) return slope[n - 2]!;
    const before = slope[i - 1]!, after = slope[i]!;
    if (before * after <= 0) return 0;
    const w1 = 2 * step[i]! + step[i - 1]!, w2 = step[i]! + 2 * step[i - 1]!;
    return (w1 + w2) / (w1 / before + w2 / after);
  });
  return x => {
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]!) i++;
    const h = step[i]!, t = (x - xs[i]!) / h, u = 1 - t;
    return ys[i]! * u * u * (1 + 2 * t) + tangent[i]! * h * t * u * u + ys[i + 1]! * t * t * (3 - 2 * t) - tangent[i + 1]! * h * t * t * u;
  };
}

export interface ArmShape {
  readings: Complete[];
  /** The first and last distance drawn. Nothing exists outside them. */
  fromMm: number; toMm: number;
  /** The section at a distance, or null outside the readings. */
  sectionAt: (distanceMm: number) => Oval | null;
}

/** The arm between its first and last reading, or null with nothing to draw. */
export function armShape(readings: readonly BodyReading[]): ArmShape | null {
  const found = drawableReadings(readings);
  if (!found.length) return null;
  const at = found.map(item => item.distanceMm);
  const width = smoothThrough(at, found.map(item => item.widthMm));
  const around = smoothThrough(at, found.map(item => item.circumferenceMm));
  const fromMm = at[0]!, toMm = at.at(-1)!;
  return {
    readings: found, fromMm, toMm,
    sectionAt(distanceMm) {
      if (distanceMm < fromMm || distanceMm > toMm) return null;
      const w = width(distanceMm), [least, most] = aroundLimits(w);
      // Two curves blended apart can step just past the flattest oval between two readings at its limit.
      return ovalOf(w, Math.min(most, Math.max(least, around(distanceMm))));
    },
  };
}

/** How many points go round a section of the drawn surface, every 5 degrees, so the arc joints are among them. */
export const AROUND_STEPS = 72;
const STATION_MM = 3;

export interface Surface { positions: Float32Array; normals: Float32Array; indices: number[] }

/** The skin between the first and last reading, open at both ends, or null with fewer than two readings. */
export function armSurface(shape: ArmShape): Surface | null {
  if (shape.readings.length < 2) return null;
  // A station at every reading, so the surface passes exactly through what was measured.
  const stations = shape.readings.slice(1).flatMap((next, i) => {
    const start = shape.readings[i]!.distanceMm, count = Math.max(1, Math.ceil((next.distanceMm - start) / STATION_MM));
    return Array.from({ length: count }, (_, k) => start + (next.distanceMm - start) * k / count);
  });
  stations.push(shape.toMm);
  const positions = new Float32Array(stations.length * AROUND_STEPS * 3), normals = new Float32Array(positions.length);
  stations.forEach((x, s) => {
    const oval = shape.sectionAt(x)!;
    for (let k = 0; k < AROUND_STEPS; k++) {
      const direction = k * TURN / AROUND_STEPS, [u, v] = ovalPoint(oval, direction), at = (s * AROUND_STEPS + k) * 3;
      positions.set([x, u, v + AXIS_HEIGHT_MM], at);
      normals.set([0, Math.cos(direction), Math.sin(direction)], at);
    }
  });
  const indices: number[] = [];
  for (let s = 0; s + 1 < stations.length; s++) {
    for (let k = 0; k < AROUND_STEPS; k++) {
      const a = s * AROUND_STEPS + k, b = s * AROUND_STEPS + (k + 1) % AROUND_STEPS, c = a + AROUND_STEPS, d = b + AROUND_STEPS;
      indices.push(a, b, d, a, d, c);
    }
  }
  return { positions, normals, indices };
}

/** The closed outline of the section at a distance, for drawing. */
export function sectionLine(oval: Oval, distanceMm: number): Vec3[] {
  return Array.from({ length: AROUND_STEPS + 1 }, (_, k) => {
    const [u, v] = ovalPoint(oval, k * TURN / AROUND_STEPS);
    return [distanceMm, u, v + AXIS_HEIGHT_MM] as const;
  });
}

/** Which way each place round the arm faces. The thumb is on the body's inner side with the palm
 * down, so it depends on the arm; top and underneath do not. */
export function directionAround(around: AroundArm, arm: MeasuredReference['arm']): number | null {
  if (around === 'top') return Math.PI / 2;
  if (around === 'underneath') return -Math.PI / 2;
  if (!arm) return null;
  // The right arm's thumb is toward -y and the left's toward +y.
  const thumb = arm === 'right' ? Math.PI : 0, little = Math.PI - thumb;
  const between = (side: number, vertical: number) => Math.atan2(vertical, Math.cos(side));
  if (around === 'thumb') return thumb;
  if (around === 'little') return little;
  if (around === 'top-thumb') return between(thumb, 1);
  if (around === 'under-thumb') return between(thumb, -1);
  if (around === 'top-little') return between(little, 1);
  return between(little, -1);
}

export type PointPlace = { at: Vec3 } | { reason: string };

/** Where a marked point is on the drawn skin, or why it cannot be shown there. */
export function pointPlace(point: BodyPoint, shape: ArmShape | null, arm: MeasuredReference['arm']): PointPlace {
  if (point.distanceMm === null) return { reason: 'Say how far from the wrist crease it is.' };
  const direction = directionAround(point.around, arm);
  if (direction === null) return { reason: 'Say which arm, to place a point on the thumb or little-finger side.' };
  const oval = shape?.sectionAt(point.distanceMm);
  if (!oval) return { reason: 'Outside the measured length, so it is not drawn.' };
  const [u, v] = ovalPoint(oval, direction);
  return { at: [point.distanceMm, u, v + AXIS_HEIGHT_MM] };
}
