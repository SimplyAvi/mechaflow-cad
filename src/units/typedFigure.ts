/* A figure of a quantity typed into a field labelled with the project's unit, as the hand assist's fields and a
 * proposal's values take one. What is typed may carry a unit of either system ("1 lbf", "0.03 N·m"). */
import type { Quantity, Units } from './units';

const EXPONENT = /^\s*[-+]?(?:\d+\.?\d*|\.\d+)e[-+]?\d+\s*$/i;

export interface TypedFigureOptions {
  /** The stored number the field showed: that text, however it was edited on the way, reads as this number again. */
  original?: number;
  /** The ends of the range the field's own check accepts, in stored units. This takes a figure typed as an end is shown
   * as that end, and refuses nothing. */
  limits?: readonly [number, number];
}

/** What was typed, as a stored number, or NaN when it reads as none. A bare number is in the unit on the field's label. */
export function typedFigure(quantity: Quantity, text: string, units: Units, { original, limits }: TypedFigureOptions = {}): number {
  if (!text.trim()) return Number.NaN;
  let read = units.read(quantity, text, original);
  // The units' reader takes no exponent, which a bare number here always could.
  if (!read.ok && EXPONENT.test(text)) read = units.read(quantity, String(Number(text)), original);
  if (!read.ok) return Number.NaN;
  return limits ? atLimit(quantity, read.value, units, limits) : read.value;
}

/** The limits are exact in the stored units, metric's, and in US customary they are shown converted to three figures, so
 * a figure typed as the shown limit can fall just outside the stored one: 0.00885 lbf·in is 0.000999916 N·m. There, one
 * outside that reads as a limit at those figures is that limit. A metric figure is never moved. */
function atLimit(quantity: Quantity, value: number, units: Units, [low, high]: readonly [number, number]): number {
  if (units.system === 'metric' || (value >= low && value <= high)) return value;
  const end = value < low ? low : high;
  return units.figure(quantity, value) === units.figure(quantity, end) ? end : value;
}
