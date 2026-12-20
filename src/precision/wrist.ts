/* The wrist that opens and closes the gripper. Two motion sensors, on the back of the hand and on the forearm, give
 * the angle between them: wrist up opens, wrist down closes, and in between the gripper stays as it is, so a wobble
 * does not drop the load. Opening also has to be held. This is the rule and its preview; there is no program for a
 * board here. See docs/wrist-control.md. */
import { insertItem } from '../library/part';
import { pinsWithRole, roleOfPin } from '../library/roles';
import { isServo } from '../library/catalog';
import { gripperServo, measureTravel } from '../library/gripForce';
import { roleHolder, setWiringRole } from '../library/wiringRoles';
import { itemFor, sharedView, type LibraryView } from '../library/view';
import { editDocument } from './documentFile';
import { resolvePart, type AssemblyDocument, type AssemblyInstance, type Net, type WiringRole, type WristControl } from './documents';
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

/** 'part open' is a gripper saved between its two ends that the wrist has not yet asked anything of. */
export type Hand = 'open' | 'closed' | 'part open';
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
  return state.hand === 'open' || raisedS >= control.openHoldS - 1e-9 ? { hand: 'open', raisedS: 0 } : { hand: state.hand, raisedS };
}

/** What the preview holds: the wrist, what it has asked for, and where the jaws have got to (0 closed, 1 open). */
export interface WristSim extends WristState {
  wristRad: number;
  jaw: number;
}

/** Whether the wrist is where it asks for the hand it has: lowered far enough, or raised there for long enough. */
export const wristAsked = (control: WristControl, { wristRad, hand }: WristSim): boolean =>
  wristRad <= control.closeBelowRad + 1e-9 || (wristRad >= control.openAboveRad - 1e-9 && hand === 'open');

/** `passedS` later with the wrist held where it is. The jaws cross their whole travel in `travelS`; 0 jumps them. */
export function stepWrist(control: WristControl, sim: WristSim, passedS: number, travelS: number): WristSim {
  const state = readWrist(control, sim, sim.wristRad, passedS);
  const target = state.hand === 'open' ? 1 : state.hand === 'closed' ? 0 : sim.jaw;
  const most = travelS > 0 ? passedS / travelS : 1;
  return { ...state, wristRad: sim.wristRad, jaw: sim.jaw + Math.min(most, Math.max(-most, target - sim.jaw)) };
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

/** What the hand is taken to be with the jaws there. */
const handAt = (jaw: number): Hand => jaw >= 1 - 1e-6 ? 'open' : jaw <= 1e-6 ? 'closed' : 'part open';

/** The preview with the gripper where the design has it. */
export const asSaved = (sim: Pick<WristSim, 'wristRad' | 'raisedS'>, jaw: number): WristSim => ({ ...sim, hand: handAt(jaw), jaw });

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

/** Give the design its wrist control: the two sensors, set down beside what is there and tagged for the wiring,
 * and the starting rule. A sensor already tagged for a place is used instead of another. One step. */
export function addWristControl(assembly: AssemblyDocument, rebuilt: Rebuilt = () => null): AssemblyDocument {
  if (assembly.wristControl) throw Error('This design already has a wrist control.');
  const missing = SENSORS.filter(sensor => !roleHolder(assembly, sensor.role));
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
    draft.wristControl = { handSensorId: roleHolder(next, 'hand-sensor')!, forearmSensorId: roleHolder(next, 'forearm-sensor')!, ...WRIST_DEFAULTS };
  });
}

/** Take the wrist control out with its two sensors and their wires. */
export function removeWristControl(assembly: AssemblyDocument): AssemblyDocument {
  const control = assembly.wristControl;
  if (!control) throw Error('This design has no wrist control.');
  return removeInstance(removeInstance(assembly, control.handSensorId), control.forearmSensorId);
}

/** Whether the two sensors can be read: each has supply and ground, both share a data and a clock net that goes on to
 * another part, and only the forearm sensor's address pin is pulled high, so the two answer at different addresses.
 * Those are the only two addresses such a board has, so a third one on the same data net clashes with one of them. */
export function sensorsWired(assembly: AssemblyDocument, { handSensorId: hand, forearmSensorId: forearm }: WristControl): boolean {
  const instance = (id: string): AssemblyInstance => assembly.instances.find(item => item.id === id)!;
  const netAt = (id: string, role: string): Net | undefined => {
    const pin = pinsWithRole(assembly, instance(id), role)[0];
    return pin && netOf(assembly, pin);
  };
  const powered = [hand, forearm].every(id => netAt(id, 'supply') && netAt(id, 'ground'));
  const onBus = ['i2c-data', 'i2c-clock'].every(role => {
    const net = netAt(hand, role);
    return net && net === netAt(forearm, role) && net.pins.some(pin => pin.instanceId !== hand && pin.instanceId !== forearm);
  });
  const high = (id: string): boolean => Boolean(netAt(id, 'i2c-address')?.pins
    .some(pin => roleOfPin(assembly, instance(pin.instanceId), pin) === 'logic-out'));
  const third = netAt(hand, 'i2c-data')?.pins.some(pin => pin.instanceId !== hand && pin.instanceId !== forearm
    && pinsWithRole(assembly, instance(pin.instanceId), 'i2c-address').length > 0);
  return powered && onBus && !third && high(forearm) && !high(hand);
}
