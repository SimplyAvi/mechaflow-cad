/* Which side of the body a design is for: the arms and the legs each take left, right, both or none. See docs/body-outline.md. */

import { ARM_REGIONS, LEG_REGIONS, type BodyRegionId, type BodySide, type PersonBrief } from '../precision/documents';
import { leadsToHipsStandard } from './regions';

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

/** The side of the legs before one is named: both where the hip assist standard takes the design, so its suit starts on
 * each leg until one is named (docs/hips-assist-standard.md#legs), and the right otherwise, as for the arms. */
export const unnamedLegs = (regions: readonly BodyRegionId[]): BodySide => leadsToHipsStandard(regions) ? 'both' : 'right';

/** The side of each group of regions: left, right or both for a group that has a region, none for one that has not. */
export const sidesFor = (regions: readonly BodyRegionId[], arms: SideChoice, legs: SideChoice): Pick<PersonBrief, 'arms' | 'legs'> =>
  ({ arms: hasArms(regions) ? arms ?? 'right' : null, legs: hasLegs(regions) ? legs ?? unnamedLegs(regions) : null });

export const capital = (side: Side): string => side === 'left' ? 'Left' : 'Right';

/** The one arm the arm standard works on in a design's person: the arm it names, or the left where it names both (a design for
 * both arms is worked one arm at a time, on a view of it with one arm). */
export const armSideOf = (person: Pick<PersonBrief, 'arms'>): Side | null => sidesOf(person.arms)[0] ?? null;
