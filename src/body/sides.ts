/* Which side of the body a design is for: the arms and the legs each take left, right, both or none. See docs/body-outline.md. */

import { ARM_REGIONS, LEG_REGIONS, type BodyRegionId, type BodySide, type PersonBrief } from '../precision/documents';

export { ARM_REGIONS, LEG_REGIONS };

/** One side of the body, as a limb has it. */
export type Side = 'left' | 'right';
/** What a design says of the arms, or of the legs: a side, both, or none where it has no region of that kind. */
export type SideChoice = BodySide | null;

export const hasArms = (regions: readonly BodyRegionId[]): boolean => regions.some(id => ARM_REGIONS.includes(id));
export const hasLegs = (regions: readonly BodyRegionId[]): boolean => regions.some(id => LEG_REGIONS.includes(id));

/** The sides a choice names, left before right. */
export const sidesOf = (choice: SideChoice | undefined): Side[] => choice === 'both' ? ['left', 'right'] : choice ? [choice] : [];
export const armSides = (person: Pick<PersonBrief, 'arms'> | null | undefined): Side[] => sidesOf(person?.arms);
export const legSides = (person: Pick<PersonBrief, 'legs'> | null | undefined): Side[] => sidesOf(person?.legs);

/** The choice for these sides, or none where there are none. */
export const choiceOf = (sides: readonly Side[]): SideChoice => sides.length === 2 ? 'both' : sides[0] ?? null;

/** The side of each group of regions: left, right or both for a group that has a region, none for one that has not. */
export const sidesFor = (regions: readonly BodyRegionId[], arms: SideChoice, legs: SideChoice): Pick<PersonBrief, 'arms' | 'legs'> =>
  ({ arms: hasArms(regions) ? arms ?? 'right' : null, legs: hasLegs(regions) ? legs ?? 'right' : null });

/** "left", "right" or "both" for a sentence. */
export const sideWord = (choice: SideChoice): string => choice ?? '';

/** The side the arm standard's drawings and the body are worked on where the design has no arm yet: the first it names. */
export const firstSide = (choice: SideChoice): Side | null => sidesOf(choice)[0] ?? null;

export const capital = (side: Side): string => side === 'left' ? 'Left' : 'Right';

/** The one arm the arm standard works on in a design's person: the arm it names, or the left where it names both (a design for
 * both arms is worked one arm at a time, on a view of it with one arm). */
export const armSideOf = (person: Pick<PersonBrief, 'arms'>): Side | null => firstSide(person.arms);
