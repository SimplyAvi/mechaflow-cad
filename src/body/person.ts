/* A design for a person: the region of the body it is for, kept in the design itself. */

import { editDocument } from '../precision/documentFile';
import type { AssemblyDocument, BodyRegionId, CadDocument, PersonBrief } from '../precision/documents';
import { isPaired, regionOf, regionTitle } from './regions';
import { DEFAULT_HEIGHT_MM } from './proportions';

/** What a design for a person starts from. A region there is only one of has no side. */
export function personBrief(region: BodyRegionId, side: 'left' | 'right' | null, heightMm: number = DEFAULT_HEIGHT_MM): PersonBrief {
  return { region, side: isPaired(region) ? side ?? 'right' : null, heightMm };
}

/** The assembly named for the region it is for and carrying it, so the workspace sets itself up for that region. */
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

/** "Left forearm" for a person's design. */
export const personTitle = (person: PersonBrief): string => regionTitle(person.region, person.side);

/** What the workspace sets up for a region, in a sentence. */
export const personSetup = (person: PersonBrief): string => {
  const region = regionOf(person.region);
  return region.sizeFrom === 'photos'
    ? `Sized from photos of the ${personTitle(person).toLowerCase()}, or from a simulated arm.`
    : `Sized from the standard body proportions at ${(person.heightMm / 10).toFixed(0)} cm tall.`;
};
