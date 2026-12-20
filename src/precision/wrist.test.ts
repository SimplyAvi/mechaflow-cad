/* The wrist control: the rule that keeps a grip through a wobble, the sensors it puts in a design and the jaws it moves. */
import { describe, expect, it } from 'vitest';
import saved from '../../tests/fixtures/documents/gripper.mfassembly.json';
import { pinCoverage, planArmWiring, wireTheArm } from '../library/armWiring';
import { insertItem, standardInstances } from '../library/part';
import { judgePinRules } from '../library/pinRules';
import { sharedView } from '../library/view';
import { roleHolder, setWiringRole } from '../library/wiringRoles';
import { placedArm, tree } from '../test/armFixtures';
import { openDocument, saveDocument } from './documentFile';
import { DOCUMENT_SCHEMA_VERSION, newAssembly, type AssemblyDocument, type WiringRole, type WristControl } from './documents';
import { mateValues, removeInstance } from './mates';
import { connectPins } from './wiring';
import {
  addWristControl, jawNow, radians, readWrist, removeWristControl, sensorsWired,
  setWristControl, stepWrist, WRIST_DEFAULTS, WRIST_SENSOR_ITEM, wristDrive, wristPose, type WristState,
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

  it('leaves a part-way-open hand as it is until the wrist asks, and still makes opening wait', () => {
    const part: WristState = { hand: 'part open', raisedS: 0 };
    for (const wobble of [-19, 0, 19]) expect(after(part, [wobble, 10]).hand).toBe('part open');
    expect(after(part, [25, 0.3]).hand).toBe('part open');
    expect(after(part, [25, 0.3], [25, 0.2]).hand).toBe('open');
    expect(after(part, [-25, 0.02]).hand).toBe('closed');
    expect(stepWrist(control, { ...part, wristRad: 0, jaw: 0.4 }, 1, 0.4).jaw).toBe(0.4);
  });

  it('opens at once when no hold is asked for', () => {
    expect(readWrist({ ...control, openHoldS: 0 }, closed, radians(21), 0).hand).toBe('open');
  });
});

describe('the preview of the jaws', () => {
  it('moves the jaws at their own speed, not at once', () => {
    const sim = { hand: 'open' as const, raisedS: 0, wristRad: radians(-30), jaw: 1 };
    const next = stepWrist(control, sim, 0.1, 0.4);
    expect(next.hand).toBe('closed');
    expect(next.jaw).toBeCloseTo(0.75);
    expect(stepWrist(control, { ...sim, jaw: 0.1 }, 1, 0.4).jaw).toBe(0);
    expect(stepWrist(control, sim, 0.01, 0).jaw).toBe(0);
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

  it('follows the two sensor roles: a swap, another board, and a role no part has any more', () => {
    const made = addWristControl(gripper()), { handSensorId: first, forearmSensorId: second } = made.wristControl!;
    const ids = (assembly: AssemblyDocument) => [assembly.wristControl?.handSensorId, assembly.wristControl?.forearmSensorId];
    const roles = (assembly: AssemblyDocument) => [roleHolder(assembly, 'hand-sensor'), roleHolder(assembly, 'forearm-sensor')];
    for (const swapped of [setWiringRole(made, { instanceId: second }, 'hand-sensor'), setWiringRole(made, { instanceId: first }, 'forearm-sensor')]) {
      expect(ids(swapped)).toEqual([second, first]);
      expect(roles(swapped)).toEqual([second, first]);
    }
    const spare = insertItem(made, WRIST_SENSOR_ITEM), third = spare.instances.at(-1)!.id;
    const moved = setWiringRole(spare, { instanceId: third }, 'forearm-sensor');
    expect(ids(moved)).toEqual([first, third]);
    expect(roles(moved)).toEqual([first, third]);
    expect(setWiringRole(made, { instanceId: first }, null).wristControl).toBeUndefined();
    expect(setWiringRole(made, { instanceId: second }, 'controller').wristControl).toBeUndefined();
    // A role that is no sensor's leaves the control as it is.
    expect(setWiringRole(made, { instanceId: made.instances[0]!.id }, 'servo').wristControl).toEqual(made.wristControl);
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

  it('is not wired while both sensors answer at one address, or a bus line is not shared', () => {
    const assembly = wired(), { handSensorId, forearmSensorId } = assembly.wristControl!;
    const without = (instanceId: string, pin: string): AssemblyDocument => ({
      ...assembly, nets: assembly.nets.map(net => ({ ...net, pins: net.pins.filter(end => end.instanceId !== instanceId || end.pin !== pin) })),
    });
    const ok = (next: AssemblyDocument) => sensorsWired(next, next.wristControl!);
    for (const pin of ['VIN', 'GND', 'SDA', 'SCL']) for (const id of [handSensorId, forearmSensorId]) expect(ok(without(id, pin))).toBe(false);
    expect(ok(without(forearmSensorId, 'D0'))).toBe(false);
    const bothHigh: AssemblyDocument = { ...assembly, nets: assembly.nets.map(net => {
      const address = net.pins.find(end => end.instanceId === forearmSensorId && end.pin === 'D0');
      return address ? { ...net, pins: [...net.pins, { ...address, instanceId: handSensorId }] } : net;
    }) };
    expect(ok(bothHigh)).toBe(false);
    const split = without(forearmSensorId, 'SDA'), data = assembly.nets.find(net => net.pins.some(end => end.instanceId === forearmSensorId && end.pin === 'SDA'))!;
    const own = { ...data, id: 'own-data', name: 'Own data', pins: data.pins.filter(end => end.instanceId === forearmSensorId) };
    expect(ok({ ...split, nets: [...split.nets, own] })).toBe(false);
    const alone: AssemblyDocument = { ...assembly, nets: assembly.nets.map(net => net.id === data.id
      ? { ...net, pins: net.pins.filter(end => [handSensorId, forearmSensorId].includes(end.instanceId)) } : net) };
    expect(ok(alone)).toBe(false);
  });

  it('can be wired again after a sensor role moves, to one board at each address', () => {
    const first = insertItem(wired(), WRIST_SENSOR_ITEM), third = first.instances.at(-1)!.id;
    const { handSensorId: hand, forearmSensorId: forearm } = first.wristControl!;
    const on = (assembly: AssemblyDocument, id: string, pin: string) =>
      assembly.nets.find(net => net.pins.some(end => end.instanceId === id && end.pin === pin));
    const moves: [string, WiringRole, string, string][] = [
      [forearm, 'hand-sensor', forearm, hand], [hand, 'forearm-sensor', forearm, hand], [third, 'hand-sensor', third, forearm], [third, 'forearm-sensor', hand, third],
    ];
    for (const [id, role, newHand, newForearm] of moves) {
      const moved = setWiringRole(first, { instanceId: id }, role);
      expect(sensorsWired(moved, moved.wristControl!)).toBe(false);
      const again = wireTheArm(moved, sharedView);
      expect(again.wristControl).toMatchObject({ handSensorId: newHand, forearmSensorId: newForearm });
      expect(sensorsWired(again, again.wristControl!)).toBe(true);
      expect(on(again, newForearm, 'D0')!.pins.map(end => [end.instanceId, end.pin])).toEqual([[newHand, '3Vo'], [newForearm, 'D0']]);
      expect(on(again, newHand, 'D0')).toBeUndefined();
      expect(again.unusedPins!.find(end => end.instanceId === newHand && end.pin === 'D0')?.reason).toMatch(/0x6A/);
      expect(pinCoverage(again).filter(row => row.state === 'open')).toEqual([]);
      const spare = [hand, forearm, third].find(item => item !== newHand && item !== newForearm)!;
      expect(again.nets.flatMap(net => net.pins).filter(end => end.instanceId === spare)).toEqual([]);
    }
  });

  it('takes a sensor off the bus with its role, so a new wrist control can be wired', () => {
    const first = wired(), cleared = setWiringRole(first, { instanceId: first.wristControl!.handSensorId }, null);
    const again = wireTheArm(addWristControl(cleared), sharedView);
    expect(sensorsWired(again, again.wristControl!)).toBe(true);
  });

  it('is not wired while a third board shares the bus, and keeps wires made by hand when a role moves', () => {
    const first = wired(), byHand: AssemblyDocument = { ...first, nets: first.nets.map(net => ({ ...net, metadata: {} })) };
    const spare = insertItem(byHand, WRIST_SENSOR_ITEM), third = spare.instances.at(-1)!.id;
    const moved = setWiringRole(spare, { instanceId: third }, 'hand-sensor');
    expect(moved.nets).toEqual(spare.nets);
    const bus = connectPins(spare, (['SDA', 'SCL'] as const).map(pin => {
      const from = spare.nets.flatMap(net => net.pins).find(end => end.instanceId === first.wristControl!.handSensorId && end.pin === pin)!;
      return [from, { ...from, instanceId: third }];
    }));
    expect(sensorsWired(spare, spare.wristControl!)).toBe(true);
    expect(sensorsWired(bus, bus.wristControl!)).toBe(false);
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
