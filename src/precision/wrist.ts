/* The wrist that opens and closes the gripper. Two motion sensors, on the back of the hand and on the forearm, give
 * the angle between them: wrist up opens, wrist down closes, and in between the gripper stays as it is, so a wobble
 * does not drop the load. Opening also has to be held. This is the rule and its preview; there is no program for a
 * board here. See docs/wrist-control.md. */
import { insertItem } from '../library/part';
import { pinsWithRole } from '../library/roles';
import { isServo } from '../library/catalog';
import { gripperServo, measureTravel } from '../library/gripForce';
import { componentRoles, setWiringRole } from '../library/wiringRoles';
import { itemFor, sharedView, type LibraryView } from '../library/view';
import { editDocument } from './documentFile';
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type WiringRole, type WristControl } from './documents';
import { gripperOf, type Gripper } from './grasp';
import { driveMates, mateValues, removeInstance } from './mates';
import { PREVIEW_SPEED_CAP } from './motion';
import { partExtent, type Rebuilt } from './partSolid';
import { netOf } from './wiring';

export const WRIST_SENSOR_ITEM = 'sensor-adafruit-lsm6dsox';
const DEG = Math.PI / 180;
export const degrees = (radians: number): number => radians / DEG;
export const radians = (angle: number): number => angle * DEG;

/** Starting values, not from a study: the wearer's own range decides them. */
export const WRIST_DEFAULTS = { openAboveRad: radians(20), closeBelowRad: radians(-20), openHoldS: 0.5 };
/** What the screen lets each setting be: the two angles leave at least 10° between them. */
export const WRIST_ANGLE_LIMITS = { min: 5, max: 60 };
export const WRIST_HOLD_LIMITS = { min: 0, max: 5 };
/** How far the preview's wrist bends each way, degrees. */
export const WRIST_REACH = 70;

export type Hand = 'open' | 'closed';
export interface WristState {
  /** What the gripper has been told to be. */
  hand: Hand;
  /** How long the wrist has been raised far enough to open a closed hand, s. */
  raisedS: number;
}

/** The hand after the wrist has been at `wristRad` for `passedS` more. */
export function readWrist(control: WristControl, state: WristState, wristRad: number, passedS: number): WristState {
  // Closing is at once; the tolerance only forgives rounding at the threshold itself.
  if (wristRad <= control.closeBelowRad + 1e-9) return { hand: 'closed', raisedS: 0 };
  if (wristRad < control.openAboveRad - 1e-9) return { hand: state.hand, raisedS: 0 };
  const raisedS = state.raisedS + passedS;
  return state.hand === 'open' || raisedS >= control.openHoldS - 1e-9 ? { hand: 'open', raisedS: 0 } : { hand: 'closed', raisedS };
}

/** A made-up wrist motion that shows each rule, as [seconds, degrees up]: not a recording of a person. */
const SAMPLE: readonly (readonly [number, number])[] = [
  [0, 0], [1, 0], [1.8, -30], [2.6, -30], [3.4, 0], [4.4, 0], [4.7, 28], [4.9, 28], [5.2, 0],
  [6.4, 0], [7.2, 32], [8.6, 32], [9.4, 0], [10.2, 0], [11, -30], [12, -30], [13, 0],
];
export const SAMPLE_SECONDS = SAMPLE[SAMPLE.length - 1]![0];

export function sampleWristRad(seconds: number): number {
  const after = SAMPLE.findIndex(([at]) => at >= seconds);
  if (after <= 0) return radians(SAMPLE[after === 0 ? 0 : SAMPLE.length - 1]![1]);
  const [from, low] = SAMPLE[after - 1]!, [to, high] = SAMPLE[after]!;
  return radians(low + (high - low) * (seconds - from) / (to - from));
}

/** What the preview holds: the wrist, what it has asked for, and where the jaws have got to (0 closed, 1 open). */
export interface WristSim extends WristState {
  wristRad: number;
  jaw: number;
}

/** `passedS` later with the wrist at `wristRad`. The jaws cross their whole travel in `travelS`; 0 jumps them. */
export function stepWrist(control: WristControl, sim: WristSim, wristRad: number, passedS: number, travelS: number): WristSim {
  const state = readWrist(control, sim, wristRad, passedS);
  const target = state.hand === 'open' ? 1 : 0;
  const most = travelS > 0 ? passedS / travelS : 1;
  return { ...state, wristRad, jaw: sim.jaw + Math.min(most, Math.max(-most, target - sim.jaw)) };
}

const TICK_S = 0.02;
/** The sample motion `seconds` in, from its start: an open hand, the wrist level. The same every time. */
export function sampleSimAt(control: WristControl, seconds: number, travelS: number): WristSim {
  let sim: WristSim = { hand: 'open', raisedS: 0, wristRad: sampleWristRad(0), jaw: 1 };
  const until = Math.min(SAMPLE_SECONDS, Math.max(0, seconds));
  for (let at = 0; at < until - 1e-9;) {
    const passed = Math.min(TICK_S, until - at);
    at += passed;
    sim = stepWrist(control, sim, sampleWristRad(at), passed, travelS);
  }
  return sim;
}

/* ---- The gripper it drives ---- */

export interface WristDrive {
  gripper: Gripper;
  /** The pinion's turn with the jaws open and closed, rad. */
  openRad: number;
  closedRad: number;
  /** How long the jaws take from one to the other, s. */
  travelS: number;
  /** The gap between the jaws open and closed, mm. */
  openGapMm: number;
  closedGapMm: number;
  /** The library servo that turns the pinion, when one is mated to the gripper's body. */
  servo: AssemblyInstance | null;
}

/** The gripper the wrist would drive, or why there is none it can. */
export function wristDrive(assembly: AssemblyDocument, rebuilt: Rebuilt, library: LibraryView = sharedView): WristDrive | { why: string } {
  const gripper = gripperOf(assembly);
  if (!gripper) return { why: 'There is no gripper to drive yet: mate two jaws as sliders that follow a pinion.' };
  const travel = measureTravel(assembly, gripper, rebuilt);
  if ('why' in travel) return { why: `${travel.why} ${travel.fix}` };
  const servo = gripperServo(assembly, gripper, library);
  const item = servo ? itemFor(resolvePart(assembly, servo.reference), library) : undefined;
  // The drive's stated speed, else the servo's published one with no load; no faster than the eye can follow.
  const rpm = isServo(item) ? item.ratings.find(rating => rating.quantity === 'speedRpm')?.limit : undefined;
  const stated = assembly.mates.find(mate => mate.id === gripper.pinionMateId)?.drive?.rotationRadPerS;
  const speed = Math.min(PREVIEW_SPEED_CAP.rotation, stated ?? (rpm ? rpm * Math.PI / 30 : PREVIEW_SPEED_CAP.rotation / 2));
  return {
    gripper, openRad: travel.openRad, closedRad: travel.closedRad,
    travelS: speed > 0 ? Math.abs(travel.openRad - travel.closedRad) / speed : 0,
    openGapMm: travel.open, closedGapMm: travel.closed, servo,
  };
}

const pinionAt = (drive: WristDrive, jaw: number): number => drive.closedRad + (drive.openRad - drive.closedRad) * jaw;

/** The assembly with the jaws where the preview has them. A view, never to be saved. */
export const wristPose = (assembly: AssemblyDocument, drive: WristDrive, jaw: number): AssemblyDocument =>
  driveMates(assembly, { [drive.gripper.pinionMateId]: { rz: pinionAt(drive, jaw) } });

/** Where the jaws are now, 0 closed to 1 open, so a preview starts from the design as it is. */
export function jawNow(assembly: AssemblyDocument, drive: WristDrive): number {
  const slide = (of: AssemblyDocument) => mateValues(of, of.mates.find(item => item.id === drive.gripper.jawMateIds[0])!).tz;
  const closed = slide(wristPose(assembly, drive, 0)), open = slide(wristPose(assembly, drive, 1));
  return open === closed ? 0 : Math.min(1, Math.max(0, (slide(assembly) - closed) / (open - closed)));
}

/* ---- The record ---- */

export function setWristControl(assembly: AssemblyDocument, control: WristControl): AssemblyDocument {
  const { openAboveRad, closeBelowRad, openHoldS } = control;
  const within = (value: number, limits: { min: number; max: number }) => Number.isFinite(value) && value >= limits.min - 1e-9 && value <= limits.max + 1e-9;
  if (!within(degrees(openAboveRad), WRIST_ANGLE_LIMITS) || !within(-degrees(closeBelowRad), WRIST_ANGLE_LIMITS)) {
    throw Error(`Each wrist angle is from ${WRIST_ANGLE_LIMITS.min} to ${WRIST_ANGLE_LIMITS.max}°.`);
  }
  if (!within(openHoldS, WRIST_HOLD_LIMITS)) throw Error(`The hold is from ${WRIST_HOLD_LIMITS.min} to ${WRIST_HOLD_LIMITS.max} seconds.`);
  return editDocument(assembly, draft => { draft.wristControl = { ...control }; });
}

const SENSORS: readonly { role: WiringRole; name: string }[] = [
  { role: 'hand-sensor', name: 'Hand sensor' },
  { role: 'forearm-sensor', name: 'Forearm sensor' },
];
/** How far from the rest of the design the sensors are first set down, mm. */
const CLEAR_MM = 40;

const holder = (assembly: AssemblyDocument, role: WiringRole): string | undefined => {
  const roles = componentRoles(assembly);
  return assembly.instances.find(instance => roles.get(instance.id)?.includes(role))?.id;
};

/** Give the design its wrist control: the two sensors, set down beside what is there and tagged for the wiring,
 * and the starting rule. A sensor already tagged for a place is used instead of another. One step. */
export function addWristControl(assembly: AssemblyDocument, rebuilt: Rebuilt = () => null): AssemblyDocument {
  if (assembly.wristControl) throw Error('This design already has a wrist control.');
  const missing = SENSORS.filter(sensor => !holder(assembly, sensor.role));
  let next = assembly;
  if (missing.length) {
    const edge = Math.max(0, ...assembly.instances.map(instance => {
      const extent = partExtent(resolvePart(assembly, instance.reference), rebuilt);
      return extent ? instance.positionMm[0] + Math.hypot(Math.max(-extent.min[0], extent.max[0]), Math.max(-extent.min[1], extent.max[1])) : instance.positionMm[0];
    }));
    next = insertItem(assembly, WRIST_SENSOR_ITEM, missing.length);
    const added = next.instances.slice(-missing.length).map(instance => instance.id);
    next = editDocument(next, draft => {
      added.forEach((id, at) => {
        const instance = draft.instances.find(item => item.id === id)!;
        instance.name = missing[at]!.name;
        instance.positionMm = [edge + CLEAR_MM, at * CLEAR_MM, instance.positionMm[2]];
      });
    });
    added.forEach((id, at) => { next = setWiringRole(next, { instanceId: id }, missing[at]!.role); });
  }
  return editDocument(next, draft => {
    draft.wristControl = { handSensorId: holder(next, 'hand-sensor')!, forearmSensorId: holder(next, 'forearm-sensor')!, ...WRIST_DEFAULTS };
  });
}

/** Take the wrist control out with its two sensors and their wires. */
export function removeWristControl(assembly: AssemblyDocument): AssemblyDocument {
  const control = assembly.wristControl;
  if (!control) throw Error('This design has no wrist control.');
  return removeInstance(removeInstance(assembly, control.handSensorId), control.forearmSensorId);
}

/** Whether every pin the two sensors need is on a net: supply, ground, data and clock. */
export function sensorsWired(assembly: AssemblyDocument, control: WristControl): boolean {
  return [control.handSensorId, control.forearmSensorId].every(id => {
    const instance = assembly.instances.find(item => item.id === id)!;
    const pins = pinsWithRole(assembly, instance, ['supply', 'ground', 'i2c-data', 'i2c-clock']);
    return pins.length === 4 && pins.every(pin => netOf(assembly, pin));
  });
}
