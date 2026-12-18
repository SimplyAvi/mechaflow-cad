/* Hole sizes for screws. Geometry conventions, not strength ratings. */
import { designationOfKey, holeDiameterMm, threadInfo } from './standards';

export interface HoleSize { screwMm: number; holeMm: number; fineMm: number; coarseMm: number; tapMm: number }

/** ISO 273 clearance holes, medium series (`holeMm`) with the fine and coarse series either side of it,
 * and the usual coarse-thread tapping drill. These are the sizes a hole is recognized by from its
 * diameter alone; any other size is known only where the hole references its screw. */
export const holeSizes: Record<string, HoleSize> = {
  M3: { screwMm: 3, holeMm: 3.4, fineMm: 3.2, coarseMm: 3.6, tapMm: 2.5 },
  M4: { screwMm: 4, holeMm: 4.5, fineMm: 4.3, coarseMm: 4.8, tapMm: 3.3 },
  M5: { screwMm: 5, holeMm: 5.5, fineMm: 5.3, coarseMm: 5.8, tapMm: 4.2 },
  M6: { screwMm: 6, holeMm: 6.6, fineMm: 6.4, coarseMm: 7, tapMm: 5 },
  M8: { screwMm: 8, holeMm: 9, fineMm: 8.4, coarseMm: 10, tapMm: 6.8 },
};
/** How far a modeled hole may sit from a size and still count as it. Less than the
 * 0.1 mm between an M3 clearance hole and an M4 tapping hole. */
const TOLERANCE_MM = 0.05;

/** The sizes for any screw, by its library thread key: `M5`, `M10`, `1/4-20 UNC`, `ST4.2`. */
export function holeSize(thread: string): HoleSize | undefined {
  if (holeSizes[thread]) return holeSizes[thread];
  const designation = designationOfKey(thread), size = designation ? threadInfo(designation) : undefined;
  if (!designation || !size) return undefined;
  const screwMm = size.diameterMm;
  // A tapping screw makes its own thread in a pilot; anything from its diameter up lets it pass.
  if (size.series === 'ST') return { screwMm, holeMm: screwMm, fineMm: screwMm, coarseMm: screwMm + 0.8, tapMm: holeDiameterMm({ type: 'self-tapping', thread: designation, fit: 'pilot' })! };
  const of = (fit: 'close' | 'normal' | 'loose' | 'tapped') => holeDiameterMm({ type: 'socket-head', thread: designation, fit });
  const fineMm = of('close'), holeMm = of('normal'), coarseMm = of('loose'), tapMm = of('tapped');
  return fineMm === undefined || holeMm === undefined || coarseMm === undefined || tapMm === undefined
    ? undefined : { screwMm, holeMm, fineMm, coarseMm, tapMm };
}

export const clearanceThread = (diameterMm: number): string | undefined =>
  Object.keys(holeSizes).find(thread => Math.abs(holeSizes[thread].holeMm - diameterMm) <= TOLERANCE_MM);
export const tappingThread = (diameterMm: number): string | undefined =>
  Object.keys(holeSizes).find(thread => Math.abs(holeSizes[thread].tapMm - diameterMm) <= TOLERANCE_MM);

/** How far from the tapping drill a threaded hole may be and still take its screw. */
const TAP_RANGE_MM = { below: 0.1, above: 0.2 };

/** What a hole of this size is to a screw of `thread`: a clearance hole the screw passes through,
 * a hole it threads into, or neither. A clearance hole is any ISO 273 series, fine to coarse. */
export function holeFor(thread: string, diameterMm: number): 'clearance' | 'tapped' | undefined {
  const size = holeSize(thread);
  if (!size) return undefined;
  const EPS = 1e-6;
  if (diameterMm >= size.fineMm - EPS && diameterMm <= size.coarseMm + EPS) return 'clearance';
  if (diameterMm >= size.tapMm - TAP_RANGE_MM.below - EPS && diameterMm <= size.tapMm + TAP_RANGE_MM.above + EPS) return 'tapped';
  return undefined;
}
