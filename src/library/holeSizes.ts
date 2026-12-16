/* Hole sizes for metric screws. Geometry conventions, not strength ratings. */

/** ISO 273 medium-series clearance holes, and the usual coarse-thread tapping drill. */
export const holeSizes: Record<string, { screwMm: number; holeMm: number; tapMm: number }> = {
  M3: { screwMm: 3, holeMm: 3.4, tapMm: 2.5 },
  M4: { screwMm: 4, holeMm: 4.5, tapMm: 3.3 },
  M5: { screwMm: 5, holeMm: 5.5, tapMm: 4.2 },
  M6: { screwMm: 6, holeMm: 6.6, tapMm: 5 },
  M8: { screwMm: 8, holeMm: 9, tapMm: 6.8 },
};
/** How far a modeled hole may sit from a size and still count as it. Less than the
 * 0.1 mm between an M3 clearance hole and an M4 tapping hole. */
const TOLERANCE_MM = 0.05;

export const clearanceThread = (diameterMm: number): string | undefined =>
  Object.keys(holeSizes).find(thread => Math.abs(holeSizes[thread].holeMm - diameterMm) <= TOLERANCE_MM);
export const tappingThread = (diameterMm: number): string | undefined =>
  Object.keys(holeSizes).find(thread => Math.abs(holeSizes[thread].tapMm - diameterMm) <= TOLERANCE_MM);
