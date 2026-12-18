import type { SnapMateInput } from './mates';
import type { Target } from './snap';

/*
 * The joints two picked pieces of geometry can make, and how each reads. The pair says where the
 * part goes and which way the joint's axis runs; the choice only says what is left free, so
 * changing it never moves the part.
 */

export type JointChoice = 'rests' | 'turns' | 'turns-slides' | 'slides' | 'fixed';

export const jointChoices: Record<JointChoice, { label: string; kind: SnapMateInput['kind']; hint: string }> = {
  rests: { label: 'Rests on', kind: 'planar', hint: 'Drag it: it slides, and stays on the face.' },
  turns: { label: 'Turns about this hole', kind: 'revolute', hint: 'Drag it: it only turns.' },
  'turns-slides': { label: 'Turns and slides', kind: 'cylindrical', hint: 'Drag it: it turns, or slides along the axis.' },
  slides: { label: 'Slides along this edge', kind: 'slider', hint: 'Drag it: it only slides along the edge.' },
  fixed: { label: 'Fixed', kind: 'fastened', hint: 'It moves only with what it is fixed to.' },
};

/** What two picked things of one kind can make, the inferred joint first. */
export const choicesFor = (picked: Target['kind']): [JointChoice, ...JointChoice[]] =>
  picked === 'face' ? ['rests', 'fixed'] : picked === 'edge' ? ['slides', 'fixed'] : ['turns', 'turns-slides', 'fixed'];

/** Where the moving part goes and the frame its joint is measured in, with whose geometry it was. */
export interface PickedPair {
  moving: Target;
  base: Target;
  fit: Pick<SnapMateInput, 'transform' | 'frame'>;
}

/** A shaft has its material inside the round face picked; a hole has it outside. */
const isShaft = (picked: Target) => picked.kind === 'round' && !picked.hole;

/** What a choice is called on what it was made on. */
export const choiceLabel = (choice: JointChoice, onto: Target): string =>
  choice === 'turns' && isShaft(onto) ? 'Turns about this shaft' : jointChoices[choice].label;

/** The joint in words, naming both parts. */
export function jointSentence(choice: JointChoice, moving: string, base: string, onto: Target): string {
  const round = isShaft(onto) ? `the shaft of ${base}` : `the hole in ${base}`;
  return {
    rests: `${moving} rests on ${base}`,
    turns: `${moving} turns about ${round}`,
    'turns-slides': `${moving} turns and slides on ${round}`,
    slides: `${moving} slides along the edge of ${base}`,
    fixed: `${moving} is fixed to ${base}`,
  }[choice];
}

/** The mate a choice makes of a picked pair. */
export const jointInput = ({ moving, base, fit }: PickedPair, choice: JointChoice): SnapMateInput =>
  ({ baseId: base.instanceId, movingId: moving.instanceId, kind: jointChoices[choice].kind, ...fit });
