/* The design a sample arm starts. */

import type { MeasuredReference } from '../../precision/documents';
import { newPoint, newReference } from '../reference';
import { sampleArm, sampleTitle, type SampleArm } from './arms';

/** A blank table for the arm, with its side, its marked points and where the numbers come from.
 * The sizes are left for the photos. */
export function sampleReference(arm: SampleArm, takenOn: string): MeasuredReference {
  return {
    ...newReference(takenOn), arm: arm.side, posture: 'Palm down, relaxed',
    points: arm.points.map(point => ({ ...newPoint(), ...point })),
    notes: `${sampleTitle(arm)}. A simulated arm, not a real person: its photos are drawn by computer from published body sizes.`,
  };
}

/** The simulated arm a design's measurements were started from, as its notes name it, or undefined for a real one. */
export function sampleOf(reference: MeasuredReference | null | undefined): SampleArm | undefined {
  const number = reference && /^Sample arm (\d{2}):/.exec(reference.notes)?.[1];
  return number ? sampleArm(`arm-${number}`) : undefined;
}
