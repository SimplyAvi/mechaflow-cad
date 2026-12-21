/* What a standard part measures, and how a measurement reads on screen.
 *
 * Every dimension the parts library shows or takes goes through the shared units module
 * (`src/units/units.ts`), so it follows the project's unit system. Sizes are stored and
 * compared in millimetres whatever is shown. */
import data from '../../data/standard-parts.seed.json';
import { type Units } from '../units/units';
import { dutyOf, ratedSpeed, type LibraryItem } from './catalog';

/** Four figures, so 103.9 mm is not rounded to 104. */
const DIGITS = 4;
/** A length as a number a person reads in the system's own unit: "8.5" or "0.335". */
export const lengthNumber = (mm: number, units: Units): string => units.figure('length', mm, { digits: DIGITS, grouping: false });
/** A length with its unit: "8.5 mm" or "0.335 in". */
export const lengthText = (mm: number, units: Units): string => units.text('length', mm, { digits: DIGITS, unit: units.unit('length') });
export const diameterText = (mm: number, units: Units): string => `Ø${lengthText(mm, units)}`;
/** A figure written on a drawing, where the unit is named once for the whole sheet. */
export const diameterLabel = (mm: number, units: Units): string => `Ø${lengthNumber(mm, units)}`;
/** The unit a drawing's sheet is in, in words. */
export const lengthUnitName = (units: Units): string => units.unit('length') === 'in' ? 'inches' : 'millimetres';

/** A length typed in, as millimetres: a bare number is in the system's unit, and "2 in" or "5 mm" work in either. */
export const lengthFromInput = (text: string, units: Units): number | undefined => {
  const read = units.parse('length', text);
  return read.ok && read.value > 0 ? read.value : undefined;
};

/** The number typed for a need, as the stored torque or load; speed is plain rpm. */
export const needFromInput = (quantity: NeedQuantity, text: string, units: Units): number | undefined => {
  const kind = quantity === 'torqueNm' ? 'torque' : quantity === 'speedRpm' ? null : 'force';
  if (!kind) {
    const value = Number(text.trim());
    return text.trim() && Number.isFinite(value) && value > 0 ? value : undefined;
  }
  const read = units.parse(kind, text);
  return read.ok && read.value > 0 ? read.value : undefined;
};

/** How far a part's size may sit from the one asked for and still count as it. A washer's
 * hole is a few tenths over the screw it takes, and a screw is sold by whole millimetres. */
export const TOLERANCE_MM = 0.5;

export interface Measurements {
  /** The diameter of the part's own hole: a bearing's bore, a washer's hole, a nut's thread. */
  holeMm?: number;
  /** The diameter of its shaft or thread: a screw's or a pin's, a motor's output shaft. */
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
    if (item.category === 'screw' || item.category === 'pin' || item.category === 'rivet') found.shaftMm = body.sizeMm;
    else if (item.category === 'motor' && rest[0]?.shape === 'circle') found.shaftMm = rest[0].sizeMm;
  } else if (geometry.kind === 'box') {
    found.outsideMm = Math.max(geometry.size[0], geometry.size[1]);
    found.lengthMm = geometry.size[2];
  }
  const shaft = motorData.get(item.itemId)?.envelope;
  if (shaft && 'shaftMm' in shaft && typeof shaft.shaftMm === 'number') found.shaftMm = shaft.shaftMm;
  return found;
}

/** The ratings a person can ask a part to reach. */
export type NeedQuantity = 'torqueNm' | 'speedRpm' | 'axialN' | 'radialN' | 'shearN';
export interface PartFilter {
  holeMm?: number;
  shaftMm?: number;
  lengthMm?: number;
  /** The part must be rated for at least this much of a quantity. */
  need?: { quantity: NeedQuantity; atLeast: number };
}

const near = (have: number | undefined, want: number | undefined, tolerance = TOLERANCE_MM) =>
  want === undefined || (have !== undefined && Math.abs(have - want) <= tolerance);

export const isFiltering = (filter: PartFilter): boolean => Object.values(filter).some(value => value !== undefined);

export function fitsFilter(item: LibraryItem, filter: PartFilter): boolean {
  const own = measurementsOf(item);
  if (!near(own.holeMm, filter.holeMm) || !near(own.shaftMm, filter.shaftMm) || !near(own.lengthMm, filter.lengthMm)) return false;
  if (!filter.need) return true;
  const { quantity, atLeast } = filter.need;
  if (quantity === 'speedRpm') return (ratedSpeed(item)?.rpm ?? -Infinity) >= atLeast;
  // A peak figure is what a part gives for a short time, not what it is rated for.
  return item.ratings.some(rating => rating.quantity === quantity && dutyOf(rating) !== 'peak' && rating.limit >= atLeast);
}
