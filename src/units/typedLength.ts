/* A length typed into a field of the 3D workspace. The field is labelled with the document's length
 * unit; what is typed may carry a unit of either system ("2 in", "50 mm", "5 ft 6 in"). */
import { lengthFromMm } from '../lib/visualAuthoring';
import type { AuthoringUnit } from '../types';
import { parse } from './units';

/** A stored length as a field is prefilled with it. */
export const lengthFieldText = (mm: number, unit: AuthoringUnit): string => String(Number(lengthFromMm(mm, unit).toFixed(4)));

/** What was typed, in millimetres, or NaN when it cannot be read. A bare number is in the field's unit.
 * A field left as it was prefilled gives back `original`, so opening a value and applying it does not
 * move it by the rounding of the display. */
export function typedLength(text: string, unit: AuthoringUnit, original?: number): number {
  const typed = text.trim();
  if (!typed) return Number.NaN;
  if (original !== undefined && typed === lengthFieldText(original, unit)) return original;
  const result = parse('length', typed, unit === 'in' ? 'us' : 'metric', { unit });
  return result.ok ? result.value : Number.NaN;
}
