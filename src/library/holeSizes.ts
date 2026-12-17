/* Hole sizes for metric screws. Geometry conventions, not strength ratings. */

/** ISO 273 clearance holes, medium series (`holeMm`) with the fine and coarse series either side of it,
 * and the usual coarse-thread tapping drill. */
export const holeSizes: Record<string, { screwMm: number; holeMm: number; fineMm: number; coarseMm: number; tapMm: number }> = {
  M3: { screwMm: 3, holeMm: 3.4, fineMm: 3.2, coarseMm: 3.6, tapMm: 2.5 },
  M4: { screwMm: 4, holeMm: 4.5, fineMm: 4.3, coarseMm: 4.8, tapMm: 3.3 },
  M5: { screwMm: 5, holeMm: 5.5, fineMm: 5.3, coarseMm: 5.8, tapMm: 4.2 },
  M6: { screwMm: 6, holeMm: 6.6, fineMm: 6.4, coarseMm: 7, tapMm: 5 },
  M8: { screwMm: 8, holeMm: 9, fineMm: 8.4, coarseMm: 10, tapMm: 6.8 },
};
/** How far a modeled hole may sit from a size and still count as it. Less than the
 * 0.1 mm between an M3 clearance hole and an M4 tapping hole. */
const TOLERANCE_MM = 0.05;

export const clearanceThread = (diameterMm: number): string | undefined =>
  Object.keys(holeSizes).find(thread => Math.abs(holeSizes[thread].holeMm - diameterMm) <= TOLERANCE_MM);
export const tappingThread = (diameterMm: number): string | undefined =>
  Object.keys(holeSizes).find(thread => Math.abs(holeSizes[thread].tapMm - diameterMm) <= TOLERANCE_MM);

/** How far from the tapping drill a threaded hole may be and still take its screw. */
const TAP_RANGE_MM = { below: 0.1, above: 0.2 };

/** What a hole of this size is to a screw of `thread`: a clearance hole the screw passes through,
 * a hole it threads into, or neither. A clearance hole is any ISO 273 series, fine to coarse. */
export function holeFor(thread: string, diameterMm: number): 'clearance' | 'tapped' | undefined {
  const size = holeSizes[thread];
  if (!size) return undefined;
  const EPS = 1e-6;
  if (diameterMm >= size.fineMm - EPS && diameterMm <= size.coarseMm + EPS) return 'clearance';
  if (diameterMm >= size.tapMm - TAP_RANGE_MM.below - EPS && diameterMm <= size.tapMm + TAP_RANGE_MM.above + EPS) return 'tapped';
  return undefined;
}
