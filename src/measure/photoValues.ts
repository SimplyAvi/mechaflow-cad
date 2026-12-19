/* The values photos put in the measurement table: which of them are the photos', and where they
 * and the tape disagree enough to take a reading again. */

import type { BodyReading, MeasuredReference } from '../precision/documents';
import { SUGGESTED_DISTANCES_MM } from './reference';

export type Size = 'around' | 'width';
/** Photo and tape further apart than this ask for the reading again. */
export const RETAKE_MM = 8;

const key = { around: 'circumferenceMm', width: 'widthMm' } as const;

export const isFromPhoto = (reading: BodyReading, size: Size): boolean => reading.photo?.used.includes(size) ?? false;

/** Typing over a value makes it the user's own. What the photos said stays, to check it against. */
export function typedOver(reading: BodyReading, size: Size): void {
  if (reading.photo) reading.photo.used = reading.photo.used.filter(item => item !== size);
}

/** The photos' numbers, when they were taken at this line. */
const atLine = (reading: BodyReading) => reading.photo && reading.photo.distanceMm === reading.distanceMm ? reading.photo : null;

export interface Disagreement { size: Size; typedMm: number; photoMm: number }

/** The typed sizes that are too far from the photos' to both be right. */
export function disagreements(reading: BodyReading): Disagreement[] {
  const photo = atLine(reading);
  if (!photo) return [];
  return (['around', 'width'] as const).flatMap(size => {
    const typedMm = reading[key[size]], photoMm = photo[key[size]];
    return typedMm !== null && !isFromPhoto(reading, size) && Math.abs(typedMm - photoMm) > RETAKE_MM ? [{ size, typedMm, photoMm }] : [];
  });
}

/** What the table says under a line about its photo values, or nothing. */
export function photoNote(reading: BodyReading, length: (mm: number) => string): string {
  const [first] = disagreements(reading);
  if (first) {
    const what = first.size === 'around' ? 'around' : 'wide';
    return `You typed ${length(first.typedMm)} ${what} and the photos say ${length(first.photoMm)}. Take this reading again.`;
  }
  if (reading.photo?.used.length && reading.photo.distanceMm !== reading.distanceMm) {
    return `The photo values were measured at ${length(reading.photo.distanceMm)}. Measure this line by tape, or from photos again.`;
  }
  return '';
}

export interface Line { id: string; distanceMm: number }

/** The lines photos are measured at: each row's distance, or for a row without one the suggested
 * distance, when no other row has it. */
export function photoLines(reference: MeasuredReference): Line[] {
  const taken = new Set(reference.readings.map(reading => reading.distanceMm));
  return reference.readings.flatMap((reading, index) => {
    const suggested = SUGGESTED_DISTANCES_MM[index];
    const distanceMm = reading.distanceMm ?? (suggested !== undefined && !taken.has(suggested) ? suggested : null);
    return distanceMm === null ? [] : [{ id: reading.id, distanceMm }];
  });
}

export interface PhotoValue extends Line { widthMm: number; circumferenceMm: number }

/** Puts the photos' values in the table. A size the user typed stays, and is checked against them. */
export function applyPhotos(draft: MeasuredReference, values: readonly PhotoValue[]): void {
  for (const value of values) {
    const reading = draft.readings.find(item => item.id === value.id);
    if (!reading) continue;
    const photo = { distanceMm: value.distanceMm, circumferenceMm: Math.round(value.circumferenceMm), widthMm: Math.round(value.widthMm) };
    const used = (['around', 'width'] as const).filter(size => reading[key[size]] === null || isFromPhoto(reading, size));
    reading.distanceMm = value.distanceMm;
    for (const size of used) reading[key[size]] = photo[key[size]];
    if (used.includes('width')) reading.method = null;
    reading.photo = { ...photo, used };
  }
}
