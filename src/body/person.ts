/* A design for a person: the regions of the body it is for, kept in the design itself. */

import { editDocument } from '../precision/documentFile';
import type { AssemblyDocument, BodyRegionId, CadDocument, PersonBrief } from '../precision/documents';
import { sidesFor, type SideChoice } from './sides';
import { inBodyOrder, leadsToArmStandard, measuresFromPhotos, regionsTitle } from './regions';
import { DEFAULT_HEIGHT_MM } from './proportions';

/** What a design for a person starts from: the regions each once, from the head down, the side of the arms where any region is
 * an arm region and the side of the legs where any is a leg region. The head and neck and the chest and back have no side, and
 * a side left out is the right, except the legs of a design for the hip assist, which are both. One side given for both says
 * the same of the arms and the legs. */
export function personBrief(regions: Iterable<BodyRegionId>, sides: SideChoice | { arms: SideChoice; legs: SideChoice }, heightMm: number = DEFAULT_HEIGHT_MM): PersonBrief {
  const ordered = inBodyOrder(regions), { arms, legs } = sides !== null && typeof sides === 'object' ? sides : { arms: sides, legs: sides };
  return { regions: ordered, ...sidesFor(ordered, arms, legs), heightMm };
}

/** The assembly named for the regions it is for and carrying them, so the workspace sets itself up for that region. */
export function withPerson(document: AssemblyDocument, person: PersonBrief | null, name?: string): AssemblyDocument {
  return editDocument(document, draft => {
    if (person) draft.person = person;
    else delete draft.person;
    if (name) draft.name = name;
  });
}

/** The person a design is for, if it was started from the body outline. */
export const personOf = (document: CadDocument | null | undefined): PersonBrief | null =>
  document?.kind === 'assembly' ? document.person ?? null : null;

/** "Left forearm, wrist and hand and fingers" for a person's design. */
export const personTitle = (person: PersonBrief): string => regionsTitle(person.regions, person);

/** Whether any region the design is for is sized from photos of the arm. */
export const measuresArm = (person: PersonBrief): boolean => person.regions.some(measuresFromPhotos);

/** How the workspace sizes the regions, in a sentence. */
export const personSetup = (person: PersonBrief): string => {
  const arm = person.regions.filter(measuresFromPhotos), rest = person.regions.filter(id => !measuresFromPhotos(id));
  const proportions = `the standard body proportions at ${(person.heightMm / 10).toFixed(0)} cm tall`;
  if (!arm.length) return `Sized from ${proportions}.`;
  const photos = `Sized from photos of the ${regionsTitle(arm, person).toLowerCase()}, or from a simulated arm`;
  return rest.length ? `${photos}; the ${regionsTitle(rest, person).toLowerCase()} from ${proportions}.` : `${photos}.`;
};

/** A design for the forearm, wrist or hand: one that also takes in the shoulder and elbow is a whole arm, the arm assist standard's, which has its layout and motors. */
const forHand = (person: PersonBrief | null): boolean =>
  person !== null && person.regions.some(id => id === 'forearm' || id === 'wrist' || id === 'hand') && !leadsToArmStandard(person.regions);

/** Whether the arm Layout (links, pulleys, cables, motors and the lift readout) stays out of the design: a design for the forearm, wrist or hand is shown as the simulated body and what it wears, not as a machine's free-body drawing. Arm-length regions keep it for later work. */
export const hidesArmLayout = forHand;

/** Whether the design has no motor: a design for the forearm, wrist or hand is moved by its tension cables and the wearer.
 * Motors, their drivers and Wrist control, which drives a gripper's servo, stay out of it. Arm-length regions keep them. */
export const hasNoMotors = forHand;
