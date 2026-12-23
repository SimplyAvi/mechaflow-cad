/* Simulated hands for the hand assist standard's tests: a sample arm's forearm at its true sizes, as a tape would read
 * it, with its hand's two sizes. */
import { newAssembly, type AssemblyDocument, type MeasuredReference } from '../../precision/documents';
import { withReference } from '../reference';
import { SAMPLE_ARMS, trueSize, type SampleArm } from '../sample/arms';
import { sampleReference } from '../sample/reference';

export const arm = (id: string): SampleArm => SAMPLE_ARMS.find(item => item.id === id)!;

/** A sample arm's forearm at its true sizes, read at the suggested distances, with its hand's two sizes. */
export function measured(arm: SampleArm): MeasuredReference {
  const reference = sampleReference(arm, '2026-12-21');
  reference.id = `measured-${arm.id}`;
  reference.readings = reference.readings.map((reading, i) => {
    const distanceMm = [15, 60, 105, 150, 195][i]!;
    const size = trueSize(arm, distanceMm);
    return { ...reading, id: `${arm.id}-${i}`, distanceMm, circumferenceMm: Math.round(size.circumferenceMm), widthMm: Math.round(size.widthMm), method: 'calipers' };
  });
  reference.hand = { lengthMm: arm.handLengthMm, breadthMm: arm.handBreadthMm };
  return reference;
}

export const assemblyFor = (arm: SampleArm): AssemblyDocument => withReference(newAssembly(`Left hand and fingers, ${arm.id}`), measured(arm));
