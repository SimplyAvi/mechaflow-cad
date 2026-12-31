/* How the arm assist stops, in the simulation: on the wearer's stop button, a stop in the app, a fault that stops it or a
 * loss of power, the motors hold the arm where it is, then lower it to the wearer's side at one slow set speed, and only
 * then let go. docs/arm-assist-standard.md, "In use: faults, stop, repair and who may do what", gives the reasons. */
import type { BodySkin } from '../../body/lifelike/body';
import { armJoints, RELAXED_ARM, ZERO_ARM, type ArmPose, type BodySide } from '../../body/lifelike/joints';
import { ON_IT_MM, reachFor, type Reach } from '../../body/reach';
import type { WornPart } from '../../body/wornShapes';
import type { ArmDesign } from './standard';
import type { Wearer } from './wearer';

/** The stop's figures. */
export const STOP = {
  /** How long the arm is held where it was before it starts down, s: time for the wearer to feel the buzz and let go of
   * what they hold, and for anyone near to see it stopped. */
  holdS: 2,
  /** The set speed every driven joint lowers at, at most, degrees a second; the joint with furthest to go moves at it and
   * the others slower, so they arrive at the side together. */
  degPerS: 10,
  /** The most the hand may move at while the arm lowers, mm/s: the reduced speed ISO 10218-1 sets for a robot working
   * beside a person. */
  handMmPerS: 250,
  /** How long a lift takes from the side to the arm held out, s: the standard's own assisted lift as everyday.ts plays it. */
  liftS: 3,
} as const;

export const STOP_SOURCES = {
  speed: 'ISO 10218-1:2011, Robots and robotic devices: safety requirements for industrial robots, Part 1: Robots, 5.6: a reduced speed of no more than 250 mm/s at the tool. International Organization for Standardization, 2011. https://www.iso.org/standard/51330.html',
  category: 'IEC 60204-1:2016, Safety of machinery: electrical equipment of machines, Part 1: General requirements, 9.2.2: a stop of category 1 is a controlled stop with power kept on the drives until the machine has stopped, then removed. International Electrotechnical Commission, 2016. https://webstore.iec.ch/en/publication/26037',
  restart: 'ISO 13850:2015, Safety of machinery: emergency stop function, principles for design: resetting the emergency stop must not by itself start the machine again, a separate deliberate start is needed. International Organization for Standardization, 2015. https://www.iso.org/standard/59970.html. As Pilz GmbH explains it in its answer on resetting an emergency stop: https://www.pilz.com/en-INT/support/faq/standards/articles/180045',
} as const;

/** The arm held out level in front, palm down: the top of the standard's assisted lift (activities.ts, "lift"). */
export const HELD_OUT: ArmPose = { ...ZERO_ARM, flexionDeg: 90, forearmDeg: 90 };
/** Where the arm comes to rest when it is lowered: by the wearer's side. */
export const AT_THE_SIDE: ArmPose = RELAXED_ARM;

/** What keeps the motors going while they lower the arm after a stop: the battery, or, the power going, the hold-up bank on
 * the motor drivers' side of the fuse (faults.ts, HOLD_UP). */
export type StopPower = 'motors' | 'reserve';

/** The arm's motion from a moment: still, lifting from the side, or stopped and lowered. */
export type Motion =
  | { kind: 'still'; arm: ArmPose }
  | { kind: 'lift'; from: ArmPose; to: ArmPose; startS: number; seconds: number }
  | { kind: 'lower'; from: ArmPose; to: ArmPose; startS: number; seconds: number; power: StopPower };

/** Where the arm is in its motion: held out working, lifting, held after a stop, lowering, or down at the side and still. */
export type Phase = 'still' | 'lifting' | 'holding' | 'lowering' | 'down';

/** The joints the set speed is for: the shoulder's raising and the elbow, which the cables turn, and the shoulder's swing
 * out, which comes back to the side with them. The forearm's turn and the wrist are the wearer's own and come along. */
const DRIVEN = ['flexionDeg', 'abductionDeg', 'elbowDeg'] as const;
const KEYS = Object.keys(ZERO_ARM) as (keyof ArmPose)[];
const mix = (a: ArmPose, b: ArmPose, k: number): ArmPose => Object.fromEntries(KEYS.map(key => [key, a[key] + (b[key] - a[key]) * k])) as unknown as ArmPose;

/** The stop from the arm as it is at `startS`: held, then lowered to the side at the set speed. */
export function lowering(from: ArmPose, startS: number, power: StopPower): Motion {
  const furthest = Math.max(...DRIVEN.map(key => Math.abs(AT_THE_SIDE[key] - from[key])));
  return { kind: 'lower', from, to: AT_THE_SIDE, startS, seconds: furthest / STOP.degPerS, power };
}

/** A lift from the arm at the side to held out, from `startS`. */
export const lifting = (from: ArmPose, startS: number): Motion => ({ kind: 'lift', from, to: HELD_OUT, startS, seconds: STOP.liftS });

/** The lift eases in and out, as a person's motion does (activities.ts plays it so); the lowering does not: it keeps to its
 * set speed the whole way down. */
const ease = (k: number) => k * k * (3 - 2 * k);

/** The arm's pose and phase at `nowS`. */
export function armAt(motion: Motion, nowS: number): { arm: ArmPose; phase: Phase } {
  if (motion.kind === 'still') return { arm: motion.arm, phase: 'still' };
  const since = nowS - motion.startS;
  if (motion.kind === 'lift') {
    // Over, the lift gives its end pose itself, not a mixed copy: the worn view is drawn again only for a new pose.
    if (since >= motion.seconds) return { arm: motion.to, phase: 'still' };
    return { arm: mix(motion.from, motion.to, ease(Math.max(0, since / motion.seconds))), phase: 'lifting' };
  }
  if (since < STOP.holdS) return { arm: motion.from, phase: 'holding' };
  const moving = since - STOP.holdS;
  if (moving >= motion.seconds) return { arm: motion.to, phase: 'down' };
  return { arm: mix(motion.from, motion.to, moving / motion.seconds), phase: 'lowering' };
}

/** When the arm is down at the side after a stop, s from the stop. */
export const downAfter = (motion: Extract<Motion, { kind: 'lower' }>): number => STOP.holdS + motion.seconds;

/** How the wearer's other hand reaches the stop button on the belt, standing as the design draws them; null where the
 * drawing has no button. The place is the middle of its head's face, facing out from the belt; the wrist stays in front
 * of the panel the head stands out from. */
export function stopReach(skin: BodySkin, wearer: Pick<Wearer, 'posed' | 'side'>, parts: readonly WornPart[]): Reach | null {
  const button = parts.find(part => part.id === 'stop-button');
  if (!button?.label.facing || !button.at) return null;
  const side = wearer.side, free = side === 'left' ? 'right' : 'left';
  return reachFor(skin, wearer.posed, free, { at: button.label.at, facing: button.label.facing, base: button.at }, { shoulder: { side, at: armJoints(wearer.posed, side).shoulder } });
}

/** The free arm's pose on the stop button, as the wearer is told it: an arm that comes across the body, or back, is said
 * so and not as an angle below zero. */
export function reachWords(arm: ArmPose): string {
  const deg = (value: number) => `${Math.abs(Math.round(value))}°`;
  return `the shoulder ${deg(arm.flexionDeg)} ${Math.round(arm.flexionDeg) >= 0 ? 'forward' : 'back'} and ${deg(arm.abductionDeg)} ${Math.round(arm.abductionDeg) >= 0 ? 'out' : 'across'}, the elbow bent ${deg(arm.elbowDeg)}`;
}

/** What the wearer is told of that reach: the pose their `free` hand reaches the button in, or that it does not and by
 * how much. A miss is rounded up, so one just past the limit does not read as the limit. */
export function stopReachWords(reach: Reach, free: BodySide): string {
  if (reach.missMm > ON_IT_MM) return `Checked on the body, your ${free} hand does not reach it: its fingertip stays ${Math.ceil(reach.missMm)} mm from it.`;
  if (!reach.reaches) return `Checked on the body, your ${free} hand does not reach it: it comes to it only with its arm ${Math.ceil(reach.inBodyMm)} mm inside your body.`;
  return `Checked on the body, your ${free} hand reaches it with ${reachWords(reach.arm)}.`;
}

/* ---- Taking it off ---- */

/** One step of taking the arm assist off: what to do, which worn parts it frees from the trunk, and about how long it takes, s. */
export interface ReleaseStep { text: string; frees: string[]; seconds: number }

/** The steps a helper takes the arm assist off the wearer in, for the parts the design has, once the arm is down at the
 * side, so they can lie flat on their back with the chest bare for CPR. Only what is on the trunk comes off: the shoulder
 * release parts the arm from the back frame in one pull, and everything `withTheArm` says goes with the arm stays strapped
 * on it, which neither the chest nor lying flat needs bare. The times are the standard's own estimates for one person who
 * has done it before, to be timed at a fitting: no published figure is known for taking off an arm assist built this way.
 * The release comes first, so no cable pulls on the arm while the harness comes off; the shoulder straps come last, as
 * they carry the back plate. */
export function takingOff(parts: readonly Pick<WornPart, 'id'>[], withTheArm: (id: string) => boolean): ReleaseStep[] {
  const ids = parts.map(part => part.id), has = (id: string) => ids.includes(id);
  const onTheArm = ids.filter(withTheArm), buckled = ['chest-strap', 'waist-belt'].filter(has);
  const steps: (ReleaseStep | null)[] = [
    onTheArm.length ? {
      text: 'Pull the red shoulder release on the back frame, behind the worn shoulder. In one pull it draws the pin the shoulder turns on, frees both cables from their drums and the sheath from its end, parts the arm’s sensor leads at their plug and lets go of that side’s shoulder strap, so the arm comes away from the back frame with everything strapped on it.',
      frees: onTheArm, seconds: 1,
    } : null,
    has('chest-strap') ? { text: 'Press the chest strap’s buckle open.', frees: ['chest-strap'], seconds: 1 } : null,
    has('waist-belt') ? { text: 'Press the waist belt’s buckle open.', frees: ['waist-belt'], seconds: 1 } : null,
    {
      text: onTheArm.length ? 'Slip the other shoulder strap off and lift the back plate away backwards, with both shoulder straps, the opened chest strap and belt, the back frame, the motors and the battery on it.' : 'Slip both shoulder straps off and lift the back plate away backwards.',
      frees: ids.filter(id => !withTheArm(id) && !buckled.includes(id)), seconds: 4,
    },
  ];
  return steps.filter((step): step is ReleaseStep => Boolean(step));
}

/* ---- Moving against the motors ---- */

/** How the wearer moves against the motors, from the design's joint loads. A cable only pulls, so the arm goes on the way
 * it is helped freely. Against the help, the controller never asks a motor for more torque than holding the heaviest load
 * the design is for, so that push at the hand moves it; held against it past the stall time, the controller reads a stall
 * and lowers the arm. With the power off, the motor turns backwards against its maker's back-drive torque where the library
 * has one, and the shoulder release frees the arm from the drums whatever the motor. */
export interface PushBack { joint: 'shoulder' | 'elbow'; mostNm: number; handN: number; asKg: number; unpowered: string }
export function pushBack(design: Pick<ArmDesign, 'loads' | 'ids'>): PushBack[] {
  return (['shoulder', 'elbow'] as const).flatMap(joint => {
    const load = design.loads.find(item => item.pointId === design.ids[joint]);
    if (!load?.need || load.need.leverM <= 0) return [];
    const mostNm = load.need.totalNm, handN = mostNm / load.need.leverM;
    const backDrive = load.item?.facts?.find(([label]) => label === 'Back-drive torque')?.[1];
    const unpowered = backDrive ? `With the power off, the motor turns backwards against ${backDrive.split('. ')[0]}.` : 'With the power off, the shoulder release frees the arm from the drum.';
    return [{ joint, mostNm, handN, asKg: handN / 9.81, unpowered }];
  });
}
