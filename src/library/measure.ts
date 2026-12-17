/* What a standard part measures, and how a measurement reads on screen.
 *
 * Every dimension the parts library shows or searches by goes through `lengthNumber`
 * and `LENGTH_UNIT` here. That is the one place to switch when the project's unit
 * system (metric or US customary) reaches the library. Stored sizes stay millimetres. */
import data from '../../data/standard-parts.seed.json';
import type { LibraryItem } from './catalog';

/** The unit every length in the library is stored in and shown in for now. */
export const LENGTH_UNIT = 'mm';
export const LENGTH_UNIT_NAME = 'millimetres';

/** A length as a number a person reads: no stray zeros, at most two decimals. */
export const lengthNumber = (mm: number): string => String(Number(mm.toFixed(2)));
export const lengthText = (mm: number): string => `${lengthNumber(mm)} ${LENGTH_UNIT}`;
export const diameterText = (mm: number): string => `Ø${lengthText(mm)}`;
/** A figure written on a drawing, where the unit is named once for the whole sheet. */
export const diameterLabel = (mm: number): string => `Ø${lengthNumber(mm)}`;

/** What a person asks of a measurement filter. A length typed in is read back to millimetres here. */
export const lengthFromInput = (text: string): number | undefined => {
  const value = Number(text.trim().replace(',', '.'));
  return text.trim() && Number.isFinite(value) && value > 0 ? value : undefined;
};

/** How far a part's size may sit from the one asked for and still count as it. A washer's
 * hole is a few tenths over the screw it takes, and a screw is sold by whole millimetres. */
export const TOLERANCE_MM = 0.5;

export interface Measurements {
  /** The diameter of the part's own hole: a bearing's bore, a washer's hole, a nut's thread. */
  holeMm?: number;
  /** The diameter of its shaft or thread: a screw's, a motor's output shaft. */
  shaftMm?: number;
  /** A screw's length under the head, or the thickness, width or body length of the others. */
  lengthMm?: number;
  /** The widest cross-section: a bearing's outside diameter, a motor's face. */
  outsideMm?: number;
}

const motorData = new Map(data.motors.map(motor => [motor.itemId, motor]));
/** Where a motor's kind and shaft come from: the shipped seed, which the item geometry leaves out. */
export const motorKind = (item: LibraryItem): string | undefined => motorData.get(item.itemId)?.kind;

export function measurementsOf(item: LibraryItem): Measurements {
  const { geometry } = item;
  const found: Measurements = {};
  if (geometry.kind === 'stack') {
    const [body, ...rest] = geometry.sections;
    const bores = geometry.sections.flatMap(section => section.boreMm === null ? [] : [section.boreMm]);
    if (bores.length) found.holeMm = Math.min(...bores);
    found.outsideMm = Math.max(...geometry.sections.map(section => section.sizeMm));
    found.lengthMm = item.lengthMm ?? body.lengthMm;
    if (item.category === 'screw') found.shaftMm = body.sizeMm;
    else if (item.category === 'motor' && rest[0]?.shape === 'circle') found.shaftMm = rest[0].sizeMm;
  } else if (geometry.kind === 'box') {
    found.outsideMm = Math.max(geometry.size[0], geometry.size[1]);
    found.lengthMm = geometry.size[2];
  }
  const shaft = motorData.get(item.itemId)?.envelope;
  if (shaft && 'shaftMm' in shaft && typeof shaft.shaftMm === 'number') found.shaftMm = shaft.shaftMm;
  return found;
}

export interface PartFilter {
  holeMm?: number;
  shaftMm?: number;
  lengthMm?: number;
  /** The part must be rated for at least this much of a quantity. */
  need?: { quantity: 'torqueNm' | 'speedRpm' | 'axialN' | 'radialN' | 'shearN'; atLeast: number };
}

const near = (have: number | undefined, want: number | undefined, tolerance = TOLERANCE_MM) =>
  want === undefined || (have !== undefined && Math.abs(have - want) <= tolerance);

export const isFiltering = (filter: PartFilter): boolean => Object.values(filter).some(value => value !== undefined);

export function fitsFilter(item: LibraryItem, filter: PartFilter): boolean {
  const own = measurementsOf(item);
  if (!near(own.holeMm, filter.holeMm) || !near(own.shaftMm, filter.shaftMm) || !near(own.lengthMm, filter.lengthMm)) return false;
  if (!filter.need) return true;
  const { quantity, atLeast } = filter.need;
  return item.ratings.some(rating => rating.quantity === quantity && rating.limit >= atLeast);
}
