import type { AssemblyDocument } from './documents';
import { choicesFor, jointChoices, jointSentence, type JointChoice, type PickedPair } from './pickedJoint';

/** A part carried to where it would join: what the joint is, and what it is called. */
export interface SnapPlan { pair: PickedPair; choice: JointChoice; text: string }

export const placeName = (assembly: AssemblyDocument, id: string) => assembly.instances.find(instance => instance.id === id)?.name ?? 'component';

/** The joint in words, naming both parts as the assembly does. */
export const jointText = (assembly: AssemblyDocument, { moving, base }: PickedPair, choice: JointChoice) =>
  jointSentence(choice, placeName(assembly, moving.instanceId), placeName(assembly, base.instanceId), base);

/** What the status line says once a joint is made. */
export const jointMade = (assembly: AssemblyDocument, pair: PickedPair, choice: JointChoice) =>
  `${jointText(assembly, pair, choice)}. ${jointChoices[choice].hint} Undo takes it back.`;

/** The joint that carrying one part to another makes, the inferred one. `release` says what finishes it. */
export function snapPlan(assembly: AssemblyDocument, pair: PickedPair, release: string): SnapPlan {
  const [choice] = choicesFor(pair.base.kind);
  return { pair, choice, text: `${jointText(assembly, pair, choice)}. ${release}` };
}
