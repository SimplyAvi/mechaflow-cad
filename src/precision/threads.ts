/* Standard screw thread sizes: ISO metric (coarse and common fine pitches) and Unified inch
 * (UNC and UNF), names and nominal geometry only, not strength ratings; and how a cosmetic
 * thread is drawn. */
import { faceAxes } from '../kernel/references';
import type { KernelCylinder, KernelThread } from '../kernel/types';
import type { Vec3 } from './model';

export type ThreadSeries = 'Metric coarse' | 'Metric fine' | 'UNC' | 'UNF';
export interface ThreadSize { designation: string; series: ThreadSeries; diameterMm: number; pitchMm: number }

const metric = (series: ThreadSeries, sizes: [number, number][]): ThreadSize[] =>
  sizes.map(([diameterMm, pitchMm]) => ({ designation: `M${diameterMm}x${pitchMm}`, series, diameterMm, pitchMm }));
const INCH_MM = 25.4;
const tidy = (value: number) => Math.round(value * 1e4) / 1e4;
/** `[name, major diameter in inches, threads per inch]`. Numbered sizes are 0.060 in + 0.013 in per number. */
const unified = (series: 'UNC' | 'UNF', sizes: [string, number, number][]): ThreadSize[] =>
  sizes.map(([name, inches, perInch]) => ({ designation: `${name}-${perInch} ${series}`, series, diameterMm: tidy(inches * INCH_MM), pitchMm: tidy(INCH_MM / perInch) }));

export const threadSizes: ThreadSize[] = [
  ...metric('Metric coarse', [[1.6, 0.35], [2, 0.4], [2.5, 0.45], [3, 0.5], [4, 0.7], [5, 0.8], [6, 1], [8, 1.25], [10, 1.5], [12, 1.75], [14, 2], [16, 2], [20, 2.5], [24, 3], [30, 3.5], [36, 4]]),
  ...metric('Metric fine', [[8, 1], [10, 1.25], [12, 1.25], [16, 1.5], [20, 1.5]]),
  ...unified('UNC', [['#2', 0.086, 56], ['#4', 0.112, 40], ['#6', 0.138, 32], ['#8', 0.164, 32], ['#10', 0.19, 24], ['1/4', 0.25, 20], ['5/16', 0.3125, 18], ['3/8', 0.375, 16], ['7/16', 0.4375, 14], ['1/2', 0.5, 13], ['5/8', 0.625, 11], ['3/4', 0.75, 10], ['1', 1, 8]]),
  ...unified('UNF', [['#4', 0.112, 48], ['#6', 0.138, 40], ['#8', 0.164, 36], ['#10', 0.19, 32], ['1/4', 0.25, 28], ['5/16', 0.3125, 24], ['3/8', 0.375, 24], ['1/2', 0.5, 20]]),
];

export const threadSize = (designation: string): ThreadSize | undefined => threadSizes.find(size => size.designation === designation);

/** The usual drill for an internal thread: the major diameter less one pitch. */
export const tapDrillMm = ({ diameterMm, pitchMm }: ThreadSize): number => tidy(diameterMm - pitchMm);

/** Whether a round face of this diameter takes the thread: a hole near its tap drill, or a
 * shaft near its major diameter. */
export function threadFits(size: Pick<ThreadSize, 'diameterMm' | 'pitchMm'>, surfaceMm: number, internal: boolean): boolean {
  const [low, high] = internal
    ? [size.diameterMm - 1.15 * size.pitchMm, size.diameterMm - 0.65 * size.pitchMm]
    : [size.diameterMm - 0.25 * size.pitchMm, size.diameterMm + 0.01];
  return surfaceMm >= low - 1e-6 && surfaceMm <= high + 1e-6;
}

/** The sizes a round face takes, the closest first. */
export function fittingThreads(surfaceMm: number, internal: boolean): ThreadSize[] {
  const off = (size: ThreadSize) => Math.abs((internal ? tapDrillMm(size) : size.diameterMm) - surfaceMm);
  return threadSizes.filter(size => threadFits(size, surfaceMm, internal)).sort((a, b) => off(a) - off(b));
}

/** Where a thread sits on its round face, and what to draw there. */
export function threadOn(cylinder: KernelCylinder, thread: { featureId: string; lengthMm: number | null; fromFarEnd?: boolean; diameterMm: number; pitchMm: number }): KernelThread {
  const { point, direction, fromMm: low, toMm: high } = cylinder;
  const lengthMm = Math.min(thread.lengthMm ?? high - low, high - low);
  // Measured from the higher end along the axis, which for a hole in a top face is its mouth.
  const sign = [2, 0, 1].map(i => direction[i]).find(value => Math.abs(value) > 1e-9)! > 0 ? 1 : -1;
  const [top, bottom] = sign > 0 ? [high, low] : [low, high];
  const from = thread.fromFarEnd ? bottom : top, step = thread.fromFarEnd ? sign : -sign;
  return {
    featureId: thread.featureId,
    start: point.map((value, i) => value + direction[i] * from) as unknown as Vec3,
    direction: direction.map(value => value * step || 0) as unknown as Vec3,
    lengthMm, radiusMm: cylinder.radiusMm, majorMm: thread.diameterMm, pitchMm: thread.pitchMm, internal: cylinder.internal,
  };
}

const STEPS = 32;
/** The most turns drawn: a long fine thread reads the same with fewer. */
const MAX_TURNS = 120;

/** The lines of a cosmetic thread: a helix lying on the surface, and at the end it starts from,
 * a circle at the major diameter of a hole or the minor diameter of a shaft. */
export function threadLines(mark: KernelThread): { helix: Vec3[]; circle: Vec3[] } {
  const { u, v } = faceAxes(mark.direction);
  const at = (radius: number, angle: number, along: number): Vec3 => mark.start.map((value, i) =>
    value + mark.direction[i] * along + radius * (u[i] * Math.cos(angle) + v[i] * Math.sin(angle))) as unknown as Vec3;
  const turns = Math.min(mark.lengthMm / mark.pitchMm, MAX_TURNS), steps = Math.max(2, Math.ceil(turns * STEPS));
  // Just proud of the surface, so it is not lost in it.
  const surface = mark.radiusMm + (mark.internal ? -1 : 1) * Math.min(0.02, mark.radiusMm * 0.01);
  const ring = mark.internal ? mark.majorMm / 2 : (mark.majorMm - 1.2269 * mark.pitchMm) / 2;
  return {
    helix: Array.from({ length: steps + 1 }, (_, i) => at(surface, i / steps * turns * 2 * Math.PI, i / steps * mark.lengthMm)),
    circle: Array.from({ length: 65 }, (_, i) => at(ring, i / 32 * Math.PI, 0)),
  };
}
