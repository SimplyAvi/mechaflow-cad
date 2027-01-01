/* A child's left arm as a design, for tests: arm 01, the smallest simulated arm, photographed, so with no length of its
 * own. The body draws its forearm at 14.6% of the person's height, here a child's, and it is measured at `distancesMm`
 * along that shorter forearm, at its true size there. */
import { personBrief, withPerson } from '../body/person';
import { withSimulatedArm } from '../measure/arm/progress';
import { SAMPLE_ARMS, trueSize } from '../measure/sample/arms';
import { newAssembly, type AssemblyDocument } from '../precision/documents';
import { editDocument } from '../precision/documentFile';

export function childsArm(heightMm: number, distancesMm: readonly number[]): AssemblyDocument {
  const smallest = SAMPLE_ARMS.find(item => item.id === 'arm-01')!;
  const person = personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left', heightMm);
  return editDocument(withSimulatedArm(withPerson(newAssembly('x'), person), smallest), draft => {
    const reference = draft.measuredReference!, first = reference.readings[0]!;
    delete reference.forearmLengthMm;
    reference.readings = distancesMm.map((distanceMm, i) => {
      const size = trueSize(smallest, distanceMm);
      return { ...first, id: `child-${i}`, distanceMm, circumferenceMm: Math.round(size.circumferenceMm), widthMm: Math.round(size.widthMm) };
    });
  });
}
