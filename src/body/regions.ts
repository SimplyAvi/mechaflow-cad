/* The regions of the body a design can be for: what each is called, how big it is on a standard body, how this
 * person's size is taken for it, and which checks matter on it. See docs/body-outline.md. */

import { ARM_REGIONS, BODY_REGIONS, LEG_REGIONS, UNPAIRED_REGIONS, type BodyRegionId, type BodySide } from '../precision/documents';
import { LENGTH_OF, HEIGHT_OF, millimetres } from './proportions';

export { BODY_REGIONS, type BodyRegionId };

/** How this person's size is taken. Photos are for the forearm, wrist and hand, which the app can measure and draw; every other region is sized from the standard proportions. */
export type SizeFrom = 'photos' | 'proportions';

export interface RegionSize { name: string; mm: number }

export interface Region {
  id: BodyRegionId;
  /** The name on the list and in the title of the design: "Forearm". */
  label: string;
  /** The same lower case, in a sentence: "forearm". */
  noun: string;
  /** What designing for it is about, in a line. */
  hint: string;
  group: 'head' | 'arm' | 'trunk' | 'leg';
  sizeFrom: SizeFrom;
  /** What the standard proportions say of it, in millimetres, for a standing height. Lengths only: how round it is has to be measured. */
  sizes: (heightMm: number) => RegionSize[];
}

const size = (name: string, share: number) => (heightMm: number): RegionSize => ({ name, mm: millimetres(share, heightMm) });
const lengths = (...parts: ReturnType<typeof size>[]) => (heightMm: number): RegionSize[] => parts.map(part => part(heightMm));

const upperArm = size('Upper arm, shoulder to elbow', LENGTH_OF.upperArm);
const forearm = size('Forearm, elbow to wrist', LENGTH_OF.forearm);
const hand = size('Hand, wrist to fingertip', LENGTH_OF.hand);
const thigh = size('Thigh, hip to knee', LENGTH_OF.thigh);
const lowerLeg = size('Lower leg, knee to ankle', LENGTH_OF.lowerLeg);
const shoulderWidth = size('Shoulder width', LENGTH_OF.shoulderWidth);
const hipWidth = size('Hip width', LENGTH_OF.hipWidth);

export const REGIONS: readonly Region[] = [
  { id: 'head-neck', label: 'Head and neck', noun: 'head and neck', hint: 'Headwear, neck supports.', group: 'head', sizeFrom: 'proportions',
    sizes: lengths(size('Head, chin to crown', 1 - HEIGHT_OF.chin), size('Crown to shoulders', 1 - HEIGHT_OF.shoulder)) },
  { id: 'shoulder', label: 'Shoulder', noun: 'shoulder', hint: 'Where the arm joins the body.', group: 'arm', sizeFrom: 'proportions',
    sizes: lengths(shoulderWidth, upperArm) },
  { id: 'upper-arm', label: 'Upper arm', noun: 'upper arm', hint: 'Shoulder to elbow.', group: 'arm', sizeFrom: 'proportions', sizes: lengths(upperArm) },
  { id: 'elbow', label: 'Elbow', noun: 'elbow', hint: 'The joint between upper arm and forearm.', group: 'arm', sizeFrom: 'proportions', sizes: lengths(upperArm, forearm) },
  { id: 'forearm', label: 'Forearm', noun: 'forearm', hint: 'Elbow to wrist: where a padded cuff sits.', group: 'arm', sizeFrom: 'photos', sizes: lengths(forearm) },
  { id: 'wrist', label: 'Wrist', noun: 'wrist', hint: 'Its motion can drive the hand.', group: 'arm', sizeFrom: 'photos', sizes: lengths(forearm, hand) },
  { id: 'hand', label: 'Hand and fingers', noun: 'hand and fingers', hint: 'Opening, closing and gripping.', group: 'arm', sizeFrom: 'photos', sizes: lengths(hand) },
  { id: 'trunk', label: 'Chest and back', noun: 'chest and back', hint: 'Harnesses, packs and frames.', group: 'trunk', sizeFrom: 'proportions',
    sizes: lengths(size('Shoulder to hip', HEIGHT_OF.shoulder - HEIGHT_OF.hip), shoulderWidth, hipWidth) },
  { id: 'hip', label: 'Hip', noun: 'hip', hint: 'Where the leg joins the body.', group: 'leg', sizeFrom: 'proportions', sizes: lengths(hipWidth, thigh) },
  { id: 'thigh', label: 'Thigh', noun: 'thigh', hint: 'Hip to knee.', group: 'leg', sizeFrom: 'proportions', sizes: lengths(thigh) },
  { id: 'knee', label: 'Knee', noun: 'knee', hint: 'The joint between thigh and lower leg.', group: 'leg', sizeFrom: 'proportions', sizes: lengths(thigh, lowerLeg) },
  { id: 'lower-leg', label: 'Lower leg', noun: 'lower leg', hint: 'Knee to ankle.', group: 'leg', sizeFrom: 'proportions', sizes: lengths(lowerLeg) },
  { id: 'foot', label: 'Foot and ankle', noun: 'foot and ankle', hint: 'Footwear, ankle supports.', group: 'leg', sizeFrom: 'proportions',
    sizes: lengths(size('Foot length', LENGTH_OF.footLength), size('Foot width', LENGTH_OF.footWidth), size('Ankle height', HEIGHT_OF.ankle)) },
];

export const regionOf = (id: BodyRegionId): Region => REGIONS.find(region => region.id === id)!;
export const isPaired = (id: BodyRegionId): boolean => !UNPAIRED_REGIONS.includes(id);

/** The regions each once, from the head down, whatever order they were picked in. */
export const inBodyOrder = (ids: Iterable<BodyRegionId>): BodyRegionId[] => {
  const chosen = new Set(ids);
  return BODY_REGIONS.filter(id => chosen.has(id));
};

/** The side of the arms and of the legs a design is for: what its regions are called is said with these. */
export interface PersonSides { arms: BodySide | null; legs: BodySide | null }

/** "forearm, wrist and hand and fingers", in a sentence, with the side before the first region of each limb there are two of:
 * "left forearm, wrist and hand and fingers", or "both-side hip and knee" where the design is for both. */
export function regionsNoun(ids: readonly BodyRegionId[], sides: PersonSides | null): string {
  const firstArm = ids.find(id => ARM_REGIONS.includes(id)), firstLeg = ids.find(id => LEG_REGIONS.includes(id));
  const nouns = ids.map(id => {
    const side = id === firstArm ? sides?.arms : id === firstLeg ? sides?.legs : null;
    return side ? `${side === 'both' ? 'both-side' : side} ${regionOf(id).noun}` : regionOf(id).noun;
  });
  return nouns.length > 1 ? `${nouns.slice(0, -1).join(', ')} and ${nouns.at(-1)}` : nouns[0] ?? '';
}

/** "Left forearm", "Head and neck", "Left forearm, wrist and hand and fingers": what the design is called. */
export function regionsTitle(ids: readonly BodyRegionId[], sides: PersonSides | null): string {
  const noun = regionsNoun(ids, sides);
  return noun.charAt(0).toUpperCase() + noun.slice(1);
}

/** What the standard proportions say of the regions, each length once. */
export function sizesOf(ids: readonly BodyRegionId[], heightMm: number): RegionSize[] {
  const sizes = new Map<string, RegionSize>();
  for (const id of ids) for (const item of regionOf(id).sizes(heightMm)) sizes.set(item.name, item);
  return [...sizes.values()];
}

/* The checks that matter on a region. A design for a person keeps these and those of any need the person stated,
 * and leaves out the machine-shop checks (bearing seats, seal grooves, shaft keys) a worn device does not have.
 * A check that fails is never hidden by this: it is only the ones that do not apply that go. */

/** Anything worn: what it is made of, how heavy and how dear, what presses on the skin, and the small wiring it may carry. */
const WORN = ['cuff-pressure', 'manufacturing', 'weight', 'budget', 'studies', 'ratings', 'downloads', 'fit', 'wires', 'wire-heat', 'wiring-coverage', 'pin-rules'];
/** What a power supply feeds: each rail's budget with its fuses, and the stop in the motor power path. Apart from WORN because a passive suit has neither. */
const POWERED = ['power', 'stop'];
/** Pulling by cable: the cable, the motor that winds it and its driver. */
const PULLING = ['tendons', 'motors', 'drivers'];

export const checksFor = (id: BodyRegionId): readonly string[] => {
  switch (regionOf(id).group) {
    // A design for the hand, wrist or forearm is moved by its tension cables and the wearer, with no motor:
    // it keeps the cable check and leaves out the motor, driver and powered-grip checks.
    case 'arm': return id === 'forearm' || id === 'wrist' || id === 'hand' ? [...WORN, ...POWERED, 'tendons'] : [...WORN, ...POWERED, ...PULLING, 'hollow-links', 'bolts', 'pins'];
    // What is worn on the legs is a passive suit, with no motor and no battery for power (docs/hips-assist-standard.md):
    // 'tendons' judges its cords, and the link, bolt and pin checks its frames and their hinges.
    case 'leg': return [...WORN, 'tendons', 'hollow-links', 'bolts', 'pins'];
    case 'trunk': return [...WORN, ...POWERED, ...PULLING, 'bolts'];
    default: return [...WORN, ...POWERED];
  }
};

/** Whether the region's size can be taken from photos. */
export const measuresFromPhotos = (id: BodyRegionId): boolean => regionOf(id).sizeFrom === 'photos';

/** The checks that matter on any of the regions. */
export const checksForAll = (ids: readonly BodyRegionId[]): Set<string> => new Set(ids.flatMap(checksFor));

/** Whether a design for these regions leads on to the hand assist standard: the hand and fingers or the wrist are among
 * them. See docs/hand-assist-standard.md. */
export const leadsToHandStandard = (ids: readonly BodyRegionId[]): boolean => ids.some(id => id === 'hand' || id === 'wrist');

/** Whether a design for these regions leads on to the hip assist standard: the hip, with the thigh, knee or lower leg its
 * cords reach down to. The suit is worn on both legs, whichever side of the legs is picked. See docs/hips-assist-standard.md. */
export const leadsToHipsStandard = (ids: readonly BodyRegionId[]): boolean =>
  ids.includes('hip') && ids.some(id => id === 'thigh' || id === 'knee' || id === 'lower-leg');

/** Whether a design for these regions leads on to the arm assist standard: the shoulder and elbow are among them, with
 * the forearm, wrist or hand they carry. The upper arm lies between the two. See docs/arm-assist-standard.md. */
export const leadsToArmStandard = (ids: readonly BodyRegionId[]): boolean =>
  ids.includes('shoulder') && ids.includes('elbow') && ids.some(id => id === 'forearm' || id === 'wrist' || id === 'hand');
