/* The lifting load case: a person holds 25 lb in the hand, and the motors have to lift that and the
 * person's own arm. The arm's segments are placed back from the hand along each joint's lever, so a joint
 * carries only what is farther from it than its axis: the wrist the hand, the elbow the forearm and hand,
 * the shoulder the upper arm too. See docs/motor-torque.md.
 *
 * Segment figures: D. A. Winter, Biomechanics and Motor Control of Human Movement, 4th ed. (Wiley, 2009),
 * table 4.1 (after Dempster, 1955): each segment's mass as a share of body mass, its centre of mass as a
 * share of its length from the joint nearer the body, and the forearm's density. Segment lengths as shares
 * of stature are figure 4.1 of the same book (after Drillis and Contini, 1966). */
import { Vector3 } from 'three';
import { armShape, ovalPoint, type Oval } from '../measure/armShape';
import { domains } from '../intent/templates';
import type { AssemblyDocument, MeasuredReference } from '../precision/documents';

const KG_PER_LB = 0.45359237;
/** The load the motors are sized for unless the design sets another, and the lighter one shown beside it. */
export const LIFT_LB = 25;
export const LIGHTER_LIFT_LB = 20;
export const pounds = (lb: number): number => lb * KG_PER_LB;
/** The lighter load shown beside a load, which is 20 lb where the load is 25. */
export const lighterKgOf = (kg: number): number => kg * (LIGHTER_LIFT_LB / LIFT_LB);
/** The load a person holds in the hand for the motors' check: the one the design sets, or 25 lb. */
export const liftKgOf = (assembly: Pick<AssemblyDocument, 'liftLoadKg'>): number => assembly.liftLoadKg ?? pounds(LIFT_LB);
/** A load in pounds as the lifting words say it, to a tenth. */
export const poundsText = (kg: number): string => `${Number((kg / KG_PER_LB).toFixed(1)).toLocaleString('en-US')} lb`;

/** What the 5 kg arm study recommended and the captain accepted as the rating: the hand's load with the elbow bent, and the
 * lower one at full reach, which is for short holds only because the wearer's back, not the motors, limits it. */
export const RATED_BENT_LB = 25;
export const RATED_REACH_LB = 20;
/** NIOSH's recommended weight limit for a lift at `leverM` from the body, the horizontal factor alone: 23 kg at 25 cm or nearer,
 * falling as 25/H out to 63 cm, and nothing beyond it. It is for two-handed lifts in front of the body, so for this arm it is a
 * warning and not an approval. Waters, Putz-Anderson, Garg and Fine (1993), Ergonomics 36(7), 749-776. */
export const NIOSH_FAR_M = 0.63;
export const nioshLimitKg = (leverM: number): number => leverM > NIOSH_FAR_M ? 0 : 23 * 0.25 / Math.max(leverM, 0.25);

export type SegmentName = 'upper arm' | 'forearm' | 'hand';
/** `mass` of body mass, `centre` of the segment's length from the joint nearer the body, `length` of stature. */
export const SEGMENTS: Record<SegmentName, { mass: number; centre: number; length: number }> = {
  'upper arm': { mass: 0.028, centre: 0.436, length: 0.186 },
  forearm: { mass: 0.016, centre: 0.430, length: 0.146 },
  hand: { mass: 0.006, centre: 0.506, length: 0.108 },
};
/** Who is assumed where nothing is measured. */
export const DEFAULT_ADULT = { massKg: 70, statureM: 1.7 };
const FOREARM_KG_PER_LITRE = 1.13;
/** Points round a section its area is measured with. */
const AROUND = 72;

export interface Segment {
  name: SegmentName;
  kg: number;
  lengthM: number;
  /** How far the segment's centre of mass is back from the load in the hand, towards the shoulder. */
  behindLoadM: number;
}

export interface PersonArm {
  /** The body the segment masses are shares of. */
  bodyKg: number;
  /** The standing height the lengths are shares of, m: every segment's, but a forearm or hand length the measurement holds, which is used as it is. */
  statureM: number;
  /** The forearm was weighed from the design's measured arm, or the whole body is the default adult's mass. */
  basis: 'measured' | 'default';
  segments: Segment[];
}

const areaMm2 = (oval: Oval): number => {
  const points = Array.from({ length: AROUND }, (_, i) => ovalPoint(oval, i * 2 * Math.PI / AROUND));
  return Math.abs(points.reduce((sum, [u, v], i) => { const [x, y] = points[(i + 1) % AROUND]!; return sum + u * y - x * v; }, 0)) / 2;
};

/** The whole forearm's mass from its measured sections, and its length. The readings stop short of both
 * ends, so the first and last section are taken to carry on to the wrist and the elbow. A measured arm
 * records no elbow, so its length is `defaultLengthM`, the forearm's own length or its share of height, unless the readings reach farther. */
function measuredForearm(reference: MeasuredReference, defaultLengthM: number): { kg: number; lengthM: number } | null {
  const shape = armShape(reference.readings);
  if (!shape || shape.readings.length < 2) return null;
  const lengthMm = Math.max(defaultLengthM * 1000, shape.toMm), slices = 100, step = lengthMm / slices;
  let volumeMm3 = 0;
  for (let i = 0; i < slices; i++) volumeMm3 += areaMm2(shape.sectionAt(Math.min(shape.toMm, Math.max(shape.fromMm, (i + 0.5) * step)))!) * step;
  return { kg: volumeMm3 * 1e-6 * FOREARM_KG_PER_LITRE, lengthM: lengthMm / 1000 };
}

/** Whether the design is an arm, which has to lift what a person does: any design but one briefed as a hand or a car,
 * and that too when it is drawn round a measured arm. */
export const isArm = (assembly: AssemblyDocument): boolean => {
  const domain = domains.find(({ kinds }) => kinds.some(kind => kind.templateId === assembly.brief?.templateId));
  return domain === undefined || domain.id === 'arm' || assembly.measuredReference !== undefined;
};

/** The stature a design's person stands at, m: their standing height where the design is for a person, else the default adult's. */
export const statureOf = (assembly: Pick<AssemblyDocument, 'person'>): number => assembly.person ? assembly.person.heightMm / 1000 : DEFAULT_ADULT.statureM;

/** The arm of the person who lifts: from the design's measured forearm where there is one, its segments' lengths as shares of
 * `statureM`, except a forearm and a hand whose own length the measurement holds, which are used as they are. */
export function personArm(reference?: MeasuredReference, statureM: number = DEFAULT_ADULT.statureM): PersonArm {
  const lengthOf = (name: SegmentName) => name === 'forearm' && reference?.forearmLengthMm ? reference.forearmLengthMm / 1000
    : name === 'hand' && reference?.hand?.lengthMm ? reference.hand.lengthMm / 1000 : SEGMENTS[name].length * statureM;
  const forearm = reference ? measuredForearm(reference, lengthOf('forearm')) : null;
  // The other segments keep their published share of the body the measured forearm comes from.
  const bodyKg = forearm ? forearm.kg / SEGMENTS.forearm.mass : DEFAULT_ADULT.massKg;
  const lengthM = { 'upper arm': lengthOf('upper arm'), forearm: forearm?.lengthM ?? lengthOf('forearm'), hand: lengthOf('hand') };
  // The load sits at the hand's centre of mass, its distance from the wrist.
  const gripM = SEGMENTS.hand.centre * lengthM.hand;
  const behindLoadM: Record<SegmentName, number> = {
    hand: 0,
    forearm: gripM + (1 - SEGMENTS.forearm.centre) * lengthM.forearm,
    'upper arm': gripM + lengthM.forearm + (1 - SEGMENTS['upper arm'].centre) * lengthM['upper arm'],
  };
  return {
    bodyKg, statureM, basis: forearm ? 'measured' : 'default',
    segments: (['upper arm', 'forearm', 'hand'] as const).map(name => ({
      name, kg: SEGMENTS[name].mass * bodyKg, lengthM: lengthM[name], behindLoadM: behindLoadM[name],
    })),
  };
}

/** The segments a joint carries with the load at `loadLeverM` from its axis, each at its own lever. */
export const carriedSegments = (arm: PersonArm, loadLeverM: number): (Segment & { leverM: number })[] =>
  arm.segments.map(segment => ({ ...segment, leverM: loadLeverM - segment.behindLoadM })).filter(segment => segment.leverM > 0);

/** The wearer's segments laid along the hanging upper arm and the level forearm, back from the hand. */
export function foldedSegments(arm: PersonArm, hand: Vector3, elbow: Vector3, shoulder: Vector3): { name: SegmentName; kg: number; at: Vector3 }[] {
  const legs = [{ to: elbow.clone().sub(hand), length: elbow.distanceTo(hand) }, { to: shoulder.clone().sub(elbow), length: shoulder.distanceTo(elbow) }];
  const at = (behindMm: number) => {
    let left = behindMm, place = hand.clone();
    for (const leg of legs) {
      if (left <= 0 || leg.length < 1e-6) break;
      const step = Math.min(left, leg.length);
      place.addScaledVector(leg.to, step / leg.length);
      left -= step;
    }
    return place;
  };
  return arm.segments.map(segment => ({ name: segment.name, kg: segment.kg, at: at(segment.behindLoadM * 1000) }));
}
