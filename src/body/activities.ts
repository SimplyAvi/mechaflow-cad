/* Everyday activities as motions of the lifelike body: the arm at rest, walking, eating, combing the hair, washing under
 * the other arm, reaching to a table and across it and up to a shelf, reaching behind the back, sitting back in a chair,
 * going through a doorway, lying in bed, putting on a coat, bending the elbow all the way and the assisted lift. Each is a
 * few poses by joint angles (lifelike/joints.ts) that the body moves through in turn, and the place and turn of the whole
 * body. The peak angles are the published ones for that activity, each with its source; the body moves to them from the
 * arm at rest, unless a reach is stopped short where the hand, or what is worn on the forearm or the hand, first meets the
 * body (`stoppedAt`; the everyday checks find where). Something worn on the arm is checked on the body at the shares of each motion that `looks`
 * lists.
 *
 * The worn arm takes the activity's angles and the other arm its own. Nothing here knows what is worn. Millimetres and
 * degrees, in the frame of lifelike/joints.ts: x the way the person faces, y to their left, z up. */
import { Matrix4 } from 'three';
import {
  legJoints, poseAtJoints, RELAXED_ARM, shoulderTurn, STRAIGHT_LEG, ZERO_ARM,
  type ArmPose, type BodySide, type JointPose, type LegPose, type PosedBody, type Vec,
} from './lifelike/joints';
import type { MeasuredSkeleton } from './lifelike/measured';

export type ActivityId =
  | 'rest' | 'walk' | 'mouth' | 'comb' | 'wash' | 'reach' | 'across' | 'shelf' | 'behind' | 'chair' | 'car' | 'doorway' | 'bed' | 'coat' | 'bend' | 'lift';
/** How the whole body is held: on its feet, walking forward, sitting on a chair, or lying on its back. */
export type Posture = 'standing' | 'walking' | 'sitting' | 'lying';
/** What is round the person: a chair's seat and backrest, its armrests, a car's seat with its head restraint, a table, a
 * doorway, a bed. */
export type SurroundingKind = 'chair' | 'armrests' | 'car-seat' | 'table' | 'doorway' | 'bed';

/** A pose along a motion: the worn arm's angles, the other arm's, and the legs', at a share of the motion from 0 to 1. */
export interface ActivityFrame { share: number; arm: ArmPose; free: ArmPose; legs: { left: LegPose; right: LegPose } }

export interface Activity {
  id: ActivityId;
  /** In a few words, for a button. */
  label: string;
  /** What the person is doing, and what it is for, in a sentence. */
  purpose: string;
  posture: Posture;
  surroundings: readonly SurroundingKind[];
  /** The poses the body moves through, in order, the first at share 0 and the last at 1. */
  frames: readonly ActivityFrame[];
  /** How long it plays, s. */
  seconds: number;
  /** The shares of the motion at which what is worn is checked. */
  looks: readonly number[];
  /** Where the angles come from. */
  source: string;
}

/* ---- Sources ---- */

export const SOURCES = {
  gates: 'Gates DH, Walters LS, Cowley J, Wilken JM, Resnik L. Range of motion requirements for upper-limb activities of daily living. American Journal of Occupational Therapy 70(1), 2016, Table 1. https://doi.org/10.5014/ajot.2016.015487',
  oosterwijk: 'Oosterwijk AM, Nieuwenhuis MK, van der Schans CP, Mouton LJ. Shoulder and elbow range of motion for the performance of activities of daily living: a systematic review. Physiotherapy Theory and Practice 34(7), 2018, Appendix 2. https://doi.org/10.1080/09593985.2017.1422206',
  morrey: 'Morrey BF, Askew LJ, Chao EY. A biomechanical study of normal functional elbow motion. Journal of Bone and Joint Surgery (American) 63(6), 1981. https://pubmed.ncbi.nlm.nih.gov/7240327/',
  kahn: 'Kahn MB, Clark RA, Williams G, Bower KJ, Banky M, Olver J, Mentiplay BF. The nature and extent of upper limb associated reactions during walking in people with acquired brain injury. Journal of NeuroEngineering and Rehabilitation 16, 160, 2019, Table 2, the people without injury. https://doi.org/10.1186/s12984-019-0637-2',
  soucie: 'Soucie JM, Wang C, Forsyth A, et al. Range of motion measurements: reference values and a database for comparison studies. Haemophilia 17(3), 2011. https://doi.org/10.1111/j.1365-2516.2010.02399.x',
  fmvss202a: 'US National Highway Traffic Safety Administration. Federal Motor Vehicle Safety Standard No. 202a, Head restraints, 49 CFR 571.202a (2024 edition): a front outboard head restraint’s top at least 800 mm above the seat’s H-point, at least 170 mm wide, and at most 55 mm behind the back of the head. https://www.ecfr.gov/current/title-49/subtitle-B/chapter-V/part-571/subpart-B/section-571.202a',
  ryu: 'Ryu JY, Cooney WP 3rd, Askew LJ, An KN, Chao EY. Functional ranges of motion of the wrist joint. Journal of Hand Surgery (American) 16(3), 1991. https://doi.org/10.1016/0363-5023(91)90006-w',
  namdari: 'Namdari S, Yagnik G, Ebaugh DD, et al. Defining functional shoulder range of motion for activities of daily living. Journal of Shoulder and Elbow Surgery 21(9), 2012. https://doi.org/10.1016/j.jse.2011.07.032',
} as const;

/* ---- Poses ---- */

/**
 * A shoulder's pose as the studies give it, read onto this body's angles. Gates (2016) and the studies it follows give the
 * upper arm against the trunk by the International Society of Biomechanics' "globe": the plane it is raised in (0 out to
 * the side, 90 forward, -90 back, past 90 across the body), how far it is raised from hanging, and its turn about its own
 * length (inward positive), turned in that order. This body raises an arm out, then forward, then turns it (joints.ts).
 * The two give the same upper arm when the arm points the same way and the elbow's bend goes the same way, which is what
 * this works out. The globe's turn is about the raised arm's own length, so a raised arm turned by 0 has its elbow's bend
 * turned by the plane it was raised in: raising it forward with its bend still forward takes a turn of -90.
 */
export function fromGlobe(planeDeg: number, elevationDeg: number, axialDeg: number): Pick<ArmPose, 'flexionDeg' | 'abductionDeg' | 'rotationDeg'> {
  // Worked for the right arm, in the society's frame (x forward, y up, z out to the right); the body's angles are the
  // same for the left arm, its mirror image.
  const r = (deg: number) => deg * Math.PI / 180;
  type V = [number, number, number];
  const aboutY = (t: number, [x, y, z]: V): V => [x * Math.cos(t) + z * Math.sin(t), y, -x * Math.sin(t) + z * Math.cos(t)];
  const aboutX = (t: number, [x, y, z]: V): V => [x, y * Math.cos(t) - z * Math.sin(t), y * Math.sin(t) + z * Math.cos(t)];
  const globe = (v: V): V => aboutY(r(planeDeg), aboutX(-r(elevationDeg), aboutY(r(axialDeg), v)));
  // Into the body's frame: forward stays, up is z, and out to the right is -y.
  const body = ([x, y, z]: V): Vec => [x, -z, y];
  const down = body(globe([0, -1, 0])), bend = body(globe([1, 0, 0]));
  const abductionDeg = Math.asin(Math.max(-1, Math.min(1, -down[1]))) * 180 / Math.PI;
  const flexionDeg = Math.atan2(down[0], -down[2]) * 180 / Math.PI;
  const raised = shoulderTurn({ ...ZERO_ARM, flexionDeg, abductionDeg }, 'right');
  const along = (i: 0 | 1) => raised[i][0] * bend[0] + raised[i][1] * bend[1] + raised[i][2] * bend[2];
  return { flexionDeg, abductionDeg, rotationDeg: Math.atan2(along(1), along(0)) * 180 / Math.PI };
}

const arm = (angles: Partial<ArmPose>): ArmPose => ({ ...ZERO_ARM, ...angles });
/** An arm posed by the globe at the shoulder, and the elbow and forearm as the studies give them. */
const globeArm = (planeDeg: number, elevationDeg: number, axialDeg: number, rest: Partial<ArmPose>): ArmPose => arm({ ...fromGlobe(planeDeg, elevationDeg, axialDeg), ...rest });
const STANDING_LEGS = { left: STRAIGHT_LEG, right: STRAIGHT_LEG } as const;
const SEATED: LegPose = { hipDeg: 90, kneeDeg: 90 };
const SEATED_LEGS = { left: SEATED, right: SEATED } as const;
/** The other arm while the worn one moves: hanging by the side, out as far as clears the belt worn with the arm assist
 * (measure/arm/wearer.ts holds it the same). */
const FREE = { ...RELAXED_ARM, abductionDeg: 12 };
/** Sitting at a table, the forearm lying level on it, palm down: the upper arm 50° forward and the elbow bent 40°, which
 * puts the forearm's underside within the 28 to 34 in an accessible table's top may be (surroundings.ts, TABLE_MM). */
const ON_TABLE = arm({ flexionDeg: 50, abductionDeg: 8, elbowDeg: 40, forearmDeg: 90 });
/** Sitting back with the forearm on an armrest: the upper arm hanging, a little out, the elbow bent square, the palm down,
 * as the standard rates its lift with the elbow bent (docs/motor-torque.md). */
const ON_ARMREST = arm({ abductionDeg: 10, elbowDeg: 90, forearmDeg: 90 });

/** The other arm raised out of the way of the hand washing under it (Gates 2016, the raised arm): 107° up, the elbow
 * bent 103°, raised in a plane 40° forward and turned to bring the hand toward the head, as in combing the hair. */
const RAISED_FOR_WASHING = globeArm(40, 107, -90, { elbowDeg: 103 });

/** A motion from `from` to `peak` and back: the body reaches the published peak at its middle. */
function outAndBack(peak: ArmPose, legs: ActivityFrame['legs'] = STANDING_LEGS, from: ArmPose = RELAXED_ARM, free: ArmPose = FREE): ActivityFrame[] {
  return [{ share: 0, arm: from, free: FREE, legs }, { share: 0.5, arm: peak, free, legs }, { share: 1, arm: from, free: FREE, legs }];
}
/** A motion held at one pose. */
const held = (pose: ArmPose, legs: ActivityFrame['legs'], free: ArmPose = FREE): ActivityFrame[] => [{ share: 0, arm: pose, free, legs }, { share: 1, arm: pose, free, legs }];

/** Walking, peak to peak of the arm's swing (Kahn 2019, the people without injury): the shoulder from 7.7° back to 16.7°
 * forward, the elbow from straight to 27.4°, the other arm the other way and each leg against its own side's arm. */
export const SWING = { backDeg: 7.7, forwardDeg: 16.7, elbowForwardDeg: 27.4 } as const;
function strides(cycles: number, side: BodySide): ActivityFrame[] {
  const back = arm({ flexionDeg: -SWING.backDeg, abductionDeg: RELAXED_ARM.abductionDeg });
  const forward = arm({ flexionDeg: SWING.forwardDeg, abductionDeg: RELAXED_ARM.abductionDeg, elbowDeg: SWING.elbowForwardDeg });
  const freeBack = { ...back, abductionDeg: FREE.abductionDeg }, freeForward = { ...forward, abductionDeg: FREE.abductionDeg };
  const legBack: LegPose = { hipDeg: -10, kneeDeg: 5 }, legForward: LegPose = { hipDeg: 20, kneeDeg: 10 };
  const legs = (worn: LegPose, other: LegPose) => (side === 'left' ? { left: worn, right: other } : { left: other, right: worn });
  const frames: ActivityFrame[] = [];
  for (let k = 0; k <= 2 * cycles; k++) {
    const share = k / (2 * cycles);
    frames.push(k % 2 === 0
      ? { share, arm: back, free: freeForward, legs: legs(legForward, legBack) }
      : { share, arm: forward, free: freeBack, legs: legs(legBack, legForward) });
  }
  return frames;
}

/** As far as an elbow bends: 150°, the mean for women aged 20 to 44 (Soucie 2011; 144.6° for men), and the most the
 * activities of daily living take (Oosterwijk 2018). */
export const FULL_BEND_DEG = 150;

/**
 * The activities, for a person whose `side` arm is the one that wears something. Each peak is as its source gives it;
 * where a source gives the upper arm by the globe, `fromGlobe` reads it onto this body's angles.
 */
export function activitiesFor(side: BodySide): Activity[] {
  return [
    {
      id: 'rest', label: 'Arm at rest', purpose: 'Standing with the arm relaxed at the side, as the device is worn all day.', posture: 'standing', surroundings: [],
      frames: held(RELAXED_ARM, STANDING_LEGS), seconds: 1, looks: [0],
      source: 'The relaxed standing arm of the lifelike body: a little out from the side, the elbow bent 12° (docs/lifelike-body.md).',
    },
    {
      id: 'walk', label: 'Walk', purpose: 'Walking with the arms swinging, one stride each way.', posture: 'walking', surroundings: [],
      frames: strides(1, side), seconds: 1.2, looks: [0, 0.5],
      source: `The shoulder swings from 7.7° back to 16.7° forward and the elbow bends to 27.4°: ${SOURCES.kahn}`,
    },
    {
      id: 'mouth', label: 'Hand to mouth', purpose: 'Eating and drinking at a table: the hand brought up to the mouth.', posture: 'sitting', surroundings: ['chair', 'table'],
      frames: outAndBack(globeArm(81, 71, -53, { elbowDeg: 121, forearmDeg: -22 }), SEATED_LEGS, ON_TABLE), seconds: 2.4, looks: [0, 0.25, 0.5],
      source: `Drinking from a cup: the upper arm raised 71° in a plane 81° forward, turned 53° outward, the elbow bent 121°, the forearm turned 22° palm up: ${SOURCES.gates}`,
    },
    {
      id: 'comb', label: 'Comb the hair', purpose: 'Combing the hair: the hand to the back of the head.', posture: 'standing', surroundings: [],
      frames: outAndBack(globeArm(40, 125, -90, { elbowDeg: 144, forearmDeg: 0 })), seconds: 2.6, looks: [0.25, 0.5],
      source: `The upper arm raised 125°, the most that combing the hair takes out to the side (${SOURCES.oosterwijk}), the elbow bent 144° to reach the back of the head (${SOURCES.morrey}); raised in a plane 40° forward and turned until the fingers reach the back of the head.`,
    },
    {
      id: 'wash', label: 'Wash under the arm', purpose: 'Washing: the hand to the other shoulder and armpit.', posture: 'standing', surroundings: [],
      frames: outAndBack(globeArm(100, 55, 0, { elbowDeg: 104, forearmDeg: -28 }), STANDING_LEGS, RELAXED_ARM, RAISED_FOR_WASHING), seconds: 2.4, looks: [0.25, 0.5],
      source: `Putting deodorant under the other arm: the upper arm raised 55° in a plane 100° forward and across, the elbow bent 104°, the forearm turned 28° palm up, the other arm raised 107° with its elbow bent 103°; the upper arm not turned, within the 39° outward to 13° inward it was measured to turn, which brings the hand round the chest to the armpit: ${SOURCES.gates}`,
    },
    {
      id: 'reach', label: 'Reach forward', purpose: 'Sitting at a table and reaching forward to something on it.', posture: 'sitting', surroundings: ['chair', 'table'],
      frames: outAndBack(globeArm(90, 80, -90, { elbowDeg: 15, forearmDeg: 50 }), SEATED_LEGS, ON_TABLE), seconds: 2.2, looks: [0, 0.25, 0.5],
      source: `Reaching forward: the upper arm raised 80° forward, the elbow as straight as 15° (${SOURCES.oosterwijk}); the forearm turned 50° palm down, within the 50° either way most activities use (${SOURCES.morrey})`,
    },
    {
      id: 'across', label: 'Reach across', purpose: 'Sitting at a table and reaching across it, past the other side of the body.', posture: 'sitting', surroundings: ['chair', 'table'],
      frames: outAndBack(globeArm(135, 80, -90, { elbowDeg: 15, forearmDeg: 50 }), SEATED_LEGS, ON_TABLE), seconds: 2.4, looks: [0, 0.25, 0.5],
      source: `As reaching forward, swung across to a plane 135° from out to the side, where Oosterwijk (2018) counts a reach as across the body: ${SOURCES.oosterwijk}`,
    },
    {
      id: 'shelf', label: 'Reach up', purpose: 'Reaching up to a shelf above the shoulder.', posture: 'standing', surroundings: [],
      frames: outAndBack(globeArm(90, 142, -90, { elbowDeg: 18, forearmDeg: 0 })), seconds: 2.4, looks: [0.25, 0.5],
      source: `Reaching to a shelf above shoulder height: the upper arm raised 142° forward, the elbow as straight as 18°: ${SOURCES.oosterwijk}`,
    },
    {
      id: 'behind', label: 'Behind the back', purpose: 'Reaching behind the back, as to a back pocket or to tuck in a shirt.', posture: 'standing', surroundings: [],
      frames: outAndBack(globeArm(-65, 70, 102, { elbowDeg: 101, forearmDeg: -32 })), seconds: 2.4, looks: [0.25, 0.5],
      source: `Hand to a back pocket: the upper arm in a plane 65° back, the elbow bent 101°, the forearm turned 32° palm up (${SOURCES.gates}); raised 70°, between the 50° back that Oosterwijk (2018) lists and the 80° Gates measured (${SOURCES.oosterwijk}); turned 102° inward, the most that daily activities take with the arm at the side (${SOURCES.namdari})`,
    },
    {
      id: 'chair', label: 'Sit back', purpose: 'Sitting back in a chair against its backrest, the forearms on the armrests.', posture: 'sitting', surroundings: ['chair', 'armrests'],
      frames: held(ON_ARMREST, SEATED_LEGS, ON_ARMREST), seconds: 1, looks: [0],
      source: 'The upper arms hanging and the forearms level, as the standard’s own lift rating with the elbow bent (docs/motor-torque.md); the chair is placed against the body.',
    },
    {
      id: 'car', label: 'Car seat', purpose: 'Sitting in a car’s front seat, the back against the seat back and the head just before its head restraint, the forearms over the lap.', posture: 'sitting', surroundings: ['car-seat'],
      frames: held(ON_ARMREST, SEATED_LEGS, ON_ARMREST), seconds: 1, looks: [0],
      source: `The forearms level over the lap, as sitting back in a chair; the seat back is placed against the back, and the head restraint as far behind the head, as low and as narrow as a car’s may be: ${SOURCES.fmvss202a}`,
    },
    {
      id: 'doorway', label: 'Doorway', purpose: 'Walking through a doorway as narrow as an accessible door may be.', posture: 'walking', surroundings: ['doorway'],
      frames: strides(2, side), seconds: 2.4, looks: [0.25, 0.5],
      source: `The arms swing as in walking (${SOURCES.kahn}); the doorway is the narrowest an accessible door may be: 2010 ADA Standards for Accessible Design, 404.2.3, US Department of Justice. https://www.ada.gov/law-and-regs/design-standards/2010-stds/`,
    },
    {
      id: 'bed', label: 'Lie in bed', purpose: 'Lying on the back in bed with the arms at the sides.', posture: 'lying', surroundings: ['bed'],
      frames: held(RELAXED_ARM, STANDING_LEGS), seconds: 1, looks: [0],
      source: 'The arms relaxed at the sides, as in the arm at rest (docs/lifelike-body.md); the bed is placed against the body.',
    },
    {
      id: 'coat', label: 'Put on a coat', purpose: 'Putting on a coat: the arm reaching back and out into its sleeve.', posture: 'standing', surroundings: [],
      frames: outAndBack(globeArm(-45, 46, 0, { elbowDeg: 15, forearmDeg: 0 })), seconds: 2.4, looks: [0, 0.25, 0.5],
      source: `No study found measures putting on a coat (Oosterwijk 2018 found dressing almost never measured), so the arm reaches back and out, half way between straight back and out to the side, to the 46° back that tucking in a shirt takes (${SOURCES.namdari}), the elbow nearly straight.`,
    },
    {
      id: 'bend', label: 'Bend fully', purpose: 'Bending the elbow as far as it goes, the hand up toward the shoulder.', posture: 'standing', surroundings: [],
      frames: outAndBack(arm({ abductionDeg: RELAXED_ARM.abductionDeg, elbowDeg: FULL_BEND_DEG, forearmDeg: 0 })), seconds: 2, looks: [0.25, 0.5],
      source: `The elbow bent ${FULL_BEND_DEG}°: ${SOURCES.soucie}; ${SOURCES.oosterwijk}`,
    },
    {
      id: 'lift', label: 'Assisted lift', purpose: 'The lift the arm assist is rated for: a load held with the elbow bent, then raised with the arm stretched out.', posture: 'standing', surroundings: [],
      frames: [
        { share: 0, arm: RELAXED_ARM, free: FREE, legs: STANDING_LEGS },
        { share: 0.4, arm: arm({ abductionDeg: RELAXED_ARM.abductionDeg, elbowDeg: 90, forearmDeg: 90 }), free: FREE, legs: STANDING_LEGS },
        { share: 1, arm: arm({ flexionDeg: 90, forearmDeg: 90 }), free: FREE, legs: STANDING_LEGS },
      ],
      seconds: 3, looks: [0.4, 0.7, 1],
      source: 'The standard’s own two lift ratings: the upper arm hanging with the forearm level, and the arm stretched out level, palm down (docs/motor-torque.md).',
    },
  ];
}

/* ---- Along a motion ---- */

const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const mixArm = (a: ArmPose, b: ArmPose, k: number): ArmPose => Object.fromEntries(Object.keys(a).map(key => [key, mix(a[key as keyof ArmPose], b[key as keyof ArmPose], k)])) as unknown as ArmPose;
const mixLeg = (a: LegPose, b: LegPose, k: number): LegPose => ({ hipDeg: mix(a.hipDeg, b.hipDeg, k), kneeDeg: mix(a.kneeDeg, b.kneeDeg, k) });
/** Eased in and out, so a motion starts and ends at rest, as a person's does. */
const ease = (k: number) => k * k * (3 - 2 * k);

/** The share of a reach (`reachesOut`) at which each of the worn arm's joints is `progress` of its way from rest to the
 * peak: the easing on the way out, undone. */
export function reachShare(progress: number): number {
  const p = Math.max(0, Math.min(1, progress));
  return (0.5 - Math.sin(Math.asin(1 - 2 * p) / 3)) / 2;
}

/** The pose at a share of the motion, between the frames on either side of it. */
export function frameAt(activity: Activity, share: number): ActivityFrame {
  const s = Math.max(0, Math.min(1, share)), frames = activity.frames;
  const after = frames.findIndex(frame => frame.share >= s);
  if (after <= 0) return { ...frames[Math.max(0, after)]!, share: s };
  const a = frames[after - 1]!, b = frames[after]!, k = ease((s - a.share) / (b.share - a.share));
  return { share: s, arm: mixArm(a.arm, b.arm, k), free: mixArm(a.free, b.free, k), legs: { left: mixLeg(a.legs.left, b.legs.left, k), right: mixLeg(a.legs.right, b.legs.right, k) } };
}

/** Whether a motion is a reach, as `outAndBack` makes it: the worn arm out to one pose at the middle and back, the legs
 * still. A person stops a reach short where their hand meets their own body. A single stride swings the arm out and back
 * too, but the legs step, so it is not one. */
export function reachesOut(activity: Activity): boolean {
  const { frames } = activity, legs = JSON.stringify(frames[0]?.legs);
  return frames.length === 3 && frames[1]!.share === 0.5 && frames.every(frame => JSON.stringify(frame.legs) === legs);
}

/** A reach stopped `share` of the way through: out to the pose it has there and back, in the same time, so it is looked at
 * the same shares of its motion. */
export function stoppedAt(activity: Activity, share: number): Activity {
  const [from, , to] = activity.frames;
  return { ...activity, frames: [from!, { ...frameAt(activity, share), share: 0.5 }, to!] };
}

/** The joints' angles at a share of the motion, the worn arm on `side`. */
export function jointsAt(activity: Activity, share: number, side: BodySide): JointPose {
  const frame = frameAt(activity, share), other: BodySide = side === 'left' ? 'right' : 'left';
  return { arms: { [side]: frame.arm, [other]: frame.free } as JointPose['arms'], legs: frame.legs };
}

/** How far a stride carries the body forward, as a share of standing height: about 0.8 of it at an easy walk. */
const STRIDE_SHARE = 0.8;
/** Going through a doorway, the moment the body is in it: halfway from a stride before it to a stride past it. */
export const IN_DOORWAY_SHARE = 0.5;
/** Lying in bed, the hips' joints are this far above the floor at 1750 mm tall, mm: a mattress top about as high as a
 * seat, and the hip joint about 110 mm above the back of the pelvis. */
const LYING_HIP_MM = 610;

/** The turn and move from the body as poseAtJoints stands it to the body in the activity: none standing or sitting;
 * walking through a doorway, forward from a stride before it to a stride past it; lying, turned onto its back about its
 * hips, the head toward -x, the hips `LYING_HIP_MM` up. Walking with nothing round it, the body walks on the spot. */
export function bodyMove(activity: Activity, share: number, posed: PosedBody): Matrix4 {
  const H = posed.body.heightMm;
  if (activity.id === 'doorway') return new Matrix4().makeTranslation(2 * (Math.max(0, Math.min(1, share)) - IN_DOORWAY_SHARE) * STRIDE_SHARE * H, 0, 0);
  if (activity.posture === 'lying') {
    const hip = midHip(posed);
    // About y by -90°: up becomes -x (the head toward -x) and forward becomes up (the face up).
    return new Matrix4().makeTranslation(hip[0], hip[1], LYING_HIP_MM * H / 1750)
      .multiply(new Matrix4().makeRotationY(-Math.PI / 2))
      .multiply(new Matrix4().makeTranslation(-hip[0], -hip[1], -hip[2]));
  }
  return new Matrix4();
}
const midHip = (posed: PosedBody): Vec => {
  const l = legJoints(posed, 'left').hip, r = legJoints(posed, 'right').hip;
  return [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2, (l[2] + r[2]) / 2];
};

/** A posed body moved and turned whole: its frames carry the move, so its skin, joints and everything it carries do. */
export function movedBody(posed: PosedBody, move: Matrix4): PosedBody {
  return { ...posed, frames: posed.frames.map(frame => move.clone().multiply(frame)) };
}

/** The body at a share of an activity, and the move bodyMove made of it (none standing or sitting). */
export interface ActivityBody { posed: PosedBody; move: Matrix4 | null }

/**
 * The body at a share of an activity, with the worn arm's shoulder joint across the floor from `shoulderAt`, as the
 * design places it standing, then moved for the posture. Sitting, poseAtJoints lowers it until its lower sole is on the
 * floor, so the seat is under it at the height its legs give.
 */
export function activityBody(body: MeasuredSkeleton, activity: Activity, share: number, side: BodySide, shoulderAt: Vec): ActivityBody {
  const posed = poseAtJoints(body, jointsAt(activity, share, side), { shoulder: { side, at: shoulderAt } });
  if (activity.id !== 'doorway' && activity.posture !== 'lying') return { posed, move: null };
  const move = bodyMove(activity, share, posed);
  return { posed: movedBody(posed, move), move };
}
