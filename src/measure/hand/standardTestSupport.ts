/* Simulated hands for the hand assist's tests: a sample arm's forearm at its true sizes, as a tape would read it, with
 * its hand's two sizes, and a simulated wearer's measured finger. */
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

/** A simulated wearer whose finger is looser than the relaxed stroke hand the standard starts from: 0.4 N at the middle
 * ring straightens it with the wrist level, a fifth of the published figure. The gate's hand-standard journeys type the
 * same figure to take a hand to its parts. */
export const LOOSER_FINGER = { openPullN: 0.4 } as const;

/** What fails on every sample hand at the standard's starting pull, a relaxed stroke hand's, in the order the checks
 * come: only the strongest spring opens the hand, and the wearer's grip, the finger and the skin cannot take it. */
export const FAIL_AT_THE_START = ['close-effort', 'anchor-pressure', 'guide-pressure', 'knuckle-pressure', 'middle-knuckle-pressure', 'finger-force', 'steady-pressure'];
