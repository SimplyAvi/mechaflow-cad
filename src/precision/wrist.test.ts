/* The wrist control: the rule that keeps a grip through a wobble, the sensors it puts in a design and the jaws it moves. */
import { describe, expect, it } from 'vitest';
import saved from '../../tests/fixtures/documents/gripper.mfassembly.json';
import { pinCoverage, planArmWiring, wireTheArm } from '../library/armWiring';
import { standardInstances } from '../library/part';
import { judgePinRules } from '../library/pinRules';
import { sharedView } from '../library/view';
import { placedArm, tree } from '../test/armFixtures';
import { openDocument, saveDocument } from './documentFile';
import { DOCUMENT_SCHEMA_VERSION, newAssembly, type AssemblyDocument, type WristControl } from './documents';
import { mateValues, removeInstance } from './mates';
import {
  addWristControl, jawNow, radians, readWrist, removeWristControl, SAMPLE_SECONDS, sampleSimAt, sampleWristRad,
  sensorsWired, setWristControl, stepWrist, WRIST_DEFAULTS, wristDrive, wristPose, type WristState,
} from './wrist';

const control: WristControl = { handSensorId: 'hand', forearmSensorId: 'arm', ...WRIST_DEFAULTS };
const gripper = () => openDocument(saved).document as AssemblyDocument;
const placedSensors = (assembly: AssemblyDocument) => standardInstances(assembly).filter(entry => entry.item?.category === 'sensor').map(entry => entry.instance);

/** The hand after a run of wrist angles, each held for some seconds. */
const after = (from: WristState, ...held: [degrees: number, seconds: number][]) =>
  held.reduce((state, [angle, seconds]) => readWrist(control, state, radians(angle), seconds), from);
const closed: WristState = { hand: 'closed', raisedS: 0 }, open: WristState = { hand: 'open', raisedS: 0 };

describe('the rule from a wrist angle to the hand', () => {
  it('opens only once the wrist has stayed up for the hold, and closes as soon as it is down', () => {
    expect(after(closed, [25, 0.3]).hand).toBe('closed');
    expect(after(closed, [25, 0.3], [25, 0.2]).hand).toBe('open');
    expect(after(open, [-25, 0.02]).hand).toBe('closed');
    // The thresholds themselves count.
    expect(after(closed, [20, 0.5]).hand).toBe('open');
    expect(after(open, [-20, 0.02]).hand).toBe('closed');
  });

  it('keeps the grip through a wobble, and the hold starts over after one', () => {
    for (const wobble of [-19, -5, 0, 12, 19]) expect(after(closed, [wobble, 10]).hand).toBe('closed');
    expect(after(open, [19, 10], [-19, 10]).hand).toBe('open');
    // Two short raises are not one long one.
    expect(after(closed, [30, 0.4], [10, 0.1], [30, 0.4]).hand).toBe('closed');
  });

  it('opens at once when no hold is asked for', () => {
    expect(readWrist({ ...control, openHoldS: 0 }, closed, radians(21), 0).hand).toBe('open');
  });
});

describe('the sample wrist motion', () => {
  const handAt = (seconds: number) => sampleSimAt(control, seconds, 0.3).hand;
  it('shows a grip, a wobble that does not drop it, a release and a grip again', () => {
    expect([handAt(0), handAt(2.5), handAt(4), handAt(5.1), handAt(6), handAt(8.4), handAt(10), handAt(12)])
      .toEqual(['open', 'closed', 'closed', 'closed', 'closed', 'open', 'open', 'closed']);
    expect(sampleWristRad(0)).toBe(0);
    expect(sampleWristRad(SAMPLE_SECONDS)).toBe(0);
    // The wobble at 4.8 s is past the opening angle but shorter than the hold.
    expect(sampleWristRad(4.8)).toBeGreaterThan(control.openAboveRad);
  });

  it('moves the jaws at their own speed, not at once', () => {
    let sim = { hand: 'open' as const, raisedS: 0, wristRad: 0, jaw: 1 };
    const next = stepWrist(control, sim, radians(-30), 0.1, 0.4);
    expect(next.hand).toBe('closed');
    expect(next.jaw).toBeCloseTo(0.75);
    sim = { ...sim, jaw: 0.1 };
    expect(stepWrist(control, sim, radians(-30), 1, 0.4).jaw).toBe(0);
    expect(stepWrist(control, sim, radians(-30), 0.01, 0).jaw).toBe(0);
  });
});

describe('the wrist control in a design', () => {
  it('adds a hand sensor and a forearm sensor with their roles and the starting thresholds, and takes them out again', () => {
    const before = gripper(), made = addWristControl(before);
    const sensors = placedSensors(made);
    expect(sensors.map(sensor => [sensor.name, sensor.wiringRole])).toEqual([['Hand sensor', 'hand-sensor'], ['Forearm sensor', 'forearm-sensor']]);
    expect(made.wristControl).toEqual({ handSensorId: sensors[0]!.id, forearmSensorId: sensors[1]!.id, ...WRIST_DEFAULTS });
    expect(standardInstances(made).filter(entry => entry.item?.category === 'sensor').map(entry => entry.item!.mass)).toMatchObject([{ g: 1.7 }, { g: 1.7 }]);
    expect(() => addWristControl(made)).toThrow(/already/);
    const removed = removeWristControl(made);
    expect(removed.wristControl).toBeUndefined();
    expect(removed.instances.map(instance => instance.name)).toEqual(before.instances.map(instance => instance.name));
  });

  it('goes with either of its sensors', () => {
    const made = addWristControl(gripper());
    expect(removeInstance(made, made.wristControl!.forearmSensorId).wristControl).toBeUndefined();
    // The sensor left behind is used again, so a second one of its kind is not placed.
    const again = addWristControl(removeInstance(made, made.wristControl!.forearmSensorId));
    expect(placedSensors(again)).toHaveLength(2);
    expect(again.wristControl!.handSensorId).toBe(made.wristControl!.handSensorId);
  });

  it('saves and opens with the design, and refuses thresholds that cross', () => {
    const made = addWristControl(gripper());
    const file = saveDocument(made);
    expect(file.schema_version).toBe(DOCUMENT_SCHEMA_VERSION);
    expect((openDocument(file).document as AssemblyDocument).wristControl).toEqual(made.wristControl);
    expect(() => setWristControl(made, { ...made.wristControl!, openAboveRad: -0.2, closeBelowRad: 0.2 })).toThrow(/from 5 to 60/);
    expect(() => setWristControl(made, { ...made.wristControl!, forearmSensorId: made.wristControl!.handSensorId })).toThrow(/two different/);
  });

  it('drives the gripper’s pinion between its closed and open limits, so the jaws follow', () => {
    const assembly = gripper(), drive = wristDrive(assembly, () => null, sharedView);
    if ('why' in drive) throw Error(drive.why);
    expect(drive.openGapMm).toBeGreaterThan(drive.closedGapMm);
    expect(drive.travelS).toBeGreaterThan(0);
    const pinion = drive.gripper.pinionMateId;
    for (const jaw of [0, 0.5, 1]) {
      const posed = wristPose(assembly, drive, jaw);
      const turn = mateValues(posed, posed.mates.find(mate => mate.id === pinion)!).rz;
      expect(turn).toBeCloseTo(drive.closedRad + (drive.openRad - drive.closedRad) * jaw);
      expect(jawNow(posed, drive)).toBeCloseTo(jaw);
    }
  });

  it('says why it cannot drive a design with no gripper', () => {
    expect(wristDrive(newAssembly('Empty'), () => null, sharedView)).toEqual({ why: expect.stringMatching(/gripper/i) });
  });
});

describe('wiring the sensors on the arm', () => {
  const wired = () => wireTheArm(addWristControl(placedArm()), sharedView);

  it('powers both sensors from the controller and reads them on one I2C bus at two addresses', () => {
    const assembly = wired(), sensors = placedSensors(assembly);
    const net = (name: string, pin: string) => {
      const id = sensors.find(sensor => sensor.name === name)!.id;
      return assembly.nets.find(found => found.pins.some(end => end.instanceId === id && end.pin === pin))?.name;
    };
    expect(net('Hand sensor', 'SDA')).toBe(net('Forearm sensor', 'SDA'));
    expect(net('Hand sensor', 'SCL')).toBe(net('Forearm sensor', 'SCL'));
    expect(net('Forearm sensor', 'D0')).toBe(net('Hand sensor', '3Vo'));
    expect(net('Forearm sensor', 'D0')).toBeDefined();
    expect(net('Hand sensor', 'D0')).toBeUndefined();
    expect(sensorsWired(assembly, assembly.wristControl!)).toBe(true);
    const unwired = addWristControl(placedArm());
    expect(sensorsWired(unwired, unwired.wristControl!)).toBe(false);
  });

  it('leaves no pin open and breaks no pin rule', () => {
    const assembly = wired();
    expect(pinCoverage(assembly).filter(row => row.state === 'open')).toEqual([]);
    const judged = judgePinRules(assembly, sharedView)!, plain = judgePinRules(wireTheArm(placedArm(), sharedView), sharedView)!;
    expect(judged.state).toBe(plain.state);
  });

  it('asks for no sensor in a design that has none', () => {
    expect(planArmWiring(placedArm()).absent).toEqual([]);
    expect(planArmWiring(tree()).wires.filter(wire => wire.key.startsWith('sensor'))).toEqual([]);
  });
});
