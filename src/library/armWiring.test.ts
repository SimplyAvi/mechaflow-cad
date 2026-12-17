import { describe, expect, it } from 'vitest';
import type { AssemblyDocument, NetPin } from '../precision/documents';
import { clearUnused, markUnused, netOf, pinKey } from '../precision/wiring';
import { chosen, node, placedArm, tree } from '../test/armFixtures';
import { armParts, pinCoverage, planArmWiring, wireTheArm } from './armWiring';
import { choosePart } from './breakdown';
import { judgeDriver } from './driverCheck';
import { RESTART_ON_RELEASE_PLANNED } from './stopCheck';
import { sharedView } from './view';
import { METRIC } from '../units/units';

const nameOf = (assembly: AssemblyDocument, pin: NetPin) => `${assembly.instances.find(instance => instance.id === pin.instanceId)!.name} ${pin.pin}`;
const netNamed = (assembly: AssemblyDocument, name: string) => assembly.nets.find(net => net.name === name)!;
const ends = (assembly: AssemblyDocument, name: string) => netNamed(assembly, name).pins.map(pin => nameOf(assembly, pin));

describe('the plan for wiring the arm', () => {
  it('finds every part of the arm the plan wires, by the node it fills', () => {
    const parts = armParts(placedArm());
    expect([...parts.keys()].sort()).toEqual(['controller', 'converter', 'elbow-driver', 'elbow-end-stop', 'elbow-motor', 'fuse', 'relay', 'servo', 'stop', 'supply', 'yaw-driver', 'yaw-end-stop', 'yaw-motor']);
    expect(planArmWiring(placedArm()).absent).toEqual([]);
    // With nothing chosen, no wire has anything to join and each part is named as not placed.
    expect(planArmWiring(tree()).wires.every(wire => wire.pins.length === 0)).toBe(true);
  });

  it('runs power from the supply through the fuse and the relay to both drivers and the converter, with the stop in series with the relay coil', () => {
    const assembly = wireTheArm(placedArm());
    expect(ends(assembly, '24 V supply')).toEqual(['Power supply +V', 'Motor rail fuse Blade 1']);
    expect(ends(assembly, '24 V fused')).toEqual(['Motor rail fuse Blade 2', 'Motor power relay C', 'Emergency stop NC-1']);
    expect(ends(assembly, 'Stop to relay coil')).toEqual(['Emergency stop NC-2', 'Motor power relay Coil 1']);
    expect(ends(assembly, '24 V switched')).toEqual(['Motor power relay NO', 'Yaw motor driver VMOT', 'Elbow motor driver VMOT', 'Servo converter VIN']);
    expect(ends(assembly, 'Servo 6 V')).toEqual(['Servo converter VOUT', 'Gripper actuator V+']);
    expect(ends(assembly, 'Ground (0 V)')).toEqual(expect.arrayContaining(['Power supply -V', 'Motor power relay Coil 2', 'Yaw motor driver GND-1', 'Elbow motor driver GND-1', 'Servo converter GND', 'Gripper actuator GND', 'Controller GND', 'Controller GND-1']));
  });

  it('says where the stop is wired that releasing it closes the contact again and nothing here asks for a reset', () => {
    const plan = planArmWiring(placedArm());
    const why = plan.wires.find(wire => wire.name === 'Stop to relay coil')!.why;
    expect(why).toMatch(/^The stop\u2019s normally closed contact is in series with the relay coil: pressing it drops the coil/);
    expect(why).toMatch(/releasing it closes the contact again, the coil pulls in and motor power comes back with no reset; nothing here needs one/i);
    expect(RESTART_ON_RELEASE_PLANNED).toContain('the arm\u2019s wiring plan has none');
  });

  it('joins each driver\u2019s four coil pins to its motor\u2019s four phases, by the pins the library calls a motor coil', () => {
    const assembly = wireTheArm(placedArm());
    expect(['Yaw A+', 'Yaw A-', 'Yaw B+', 'Yaw B-'].map(name => ends(assembly, name))).toEqual([
      ['Yaw motor driver 1A', 'Shoulder motor A+'], ['Yaw motor driver 1B', 'Shoulder motor A-'],
      ['Yaw motor driver 2A', 'Shoulder motor B+'], ['Yaw motor driver 2B', 'Shoulder motor B-'],
    ]);
    // The other driver names its coils the other way round; the same phases are reached.
    expect(['Elbow A+', 'Elbow A-', 'Elbow B+', 'Elbow B-'].map(name => ends(assembly, name))).toEqual([
      ['Elbow motor driver A1', 'Elbow motor A+'], ['Elbow motor driver A2', 'Elbow motor A-'],
      ['Elbow motor driver B1', 'Elbow motor B+'], ['Elbow motor driver B2', 'Elbow motor B-'],
    ]);
  });

  it('wires the controller\u2019s signals to the drivers, the servo and the end stops, and gives a driver with no logic supply pin none', () => {
    const assembly = wireTheArm(placedArm());
    expect(ends(assembly, 'Yaw step')).toEqual(['Controller D2', 'Yaw motor driver STEP']);
    expect(ends(assembly, 'Elbow direction')).toEqual(['Controller D5', 'Elbow motor driver DIR']);
    expect(ends(assembly, 'Driver enable')).toEqual(['Controller D8', 'Yaw motor driver EN', 'Elbow motor driver EN']);
    expect(ends(assembly, 'Servo signal')).toEqual(['Controller D9', 'Gripper actuator SIGNAL']);
    expect(ends(assembly, 'Yaw end stop signal')).toEqual(['Controller A0', 'Yaw end stop NO']);
    expect(ends(assembly, 'Elbow end stop signal')).toEqual(['Controller A1', 'Elbow end stop NO']);
    // The A4988 has a logic supply pin and the DRV8825 has its own regulator.
    expect(ends(assembly, '5 V logic')).toEqual(['Controller 5V', 'Yaw motor driver VDD']);
    expect(ends(assembly, 'Logic ground')).toEqual(expect.arrayContaining(['Controller GND-2', 'Yaw motor driver GND-2', 'Elbow motor driver GND-2', 'Yaw end stop C', 'Elbow end stop C']));
  });

  it('enters a current on every net from a library rating, and says where it comes from, or that it is assumed', () => {
    const assembly = wireTheArm(placedArm());
    const current = (name: string) => netNamed(assembly, name).currentA;
    expect(current('24 V supply')).toBe(6.5);
    expect(current('Yaw A+')).toBe(2);
    expect(current('Elbow B-')).toBe(2);
    // The servo's figure is its stall current, the most it can ask.
    expect(current('Servo 6 V')).toBeGreaterThan(2);
    expect(current('Stop to relay coil')).toBeCloseTo(0.0218, 4);
    expect(current('Yaw step')).toBe(0.05);
    expect(netNamed(assembly, 'Yaw A+').metadata.currentBasis).toMatch(/rated current per phase/i);
    expect(netNamed(assembly, 'Yaw step').metadata.currentBasis).toMatch(/^Assumed/);
    expect(assembly.nets.every(net => net.currentA !== undefined)).toBe(true);
    // The trunk is a wire the 10 A fuse protects.
    expect(netNamed(assembly, '24 V fused').gaugeAwg).toBe(18);
  });
});

describe('pins that matter, wired or left alone on purpose', () => {
  it('has every one connected or marked unused, with a reason, once the arm is wired', () => {
    const assembly = wireTheArm(placedArm());
    const rows = pinCoverage(assembly);
    expect(rows.length).toBeGreaterThan(60);
    expect(rows.filter(row => row.state === 'open')).toEqual([]);
    const unused = rows.filter(row => row.state === 'unused');
    expect(unused.map(row => row.name)).toEqual(expect.arrayContaining([
      'Power supply AC/L', 'Power supply AC/N', 'Power supply FG', 'Controller VIN (Power and analog header)', 'Motor power relay NC (Contacts)', 'Yaw end stop NC', 'Elbow end stop NC',
      'Elbow motor driver FLT (Motor and supply side)', 'Servo converter VRP', 'Servo converter EN', 'Servo converter PG',
    ]));
    for (const row of unused) expect(row.reason!.length).toBeGreaterThan(20);
    // Each pin of a wire really is on its net, and each unused one on none.
    for (const row of rows) expect(Boolean(netOf(assembly, row.pin)), row.name).toBe(row.state === 'wired');
    expect(assembly.unusedPins!.map(pinKey).sort()).toEqual(unused.map(row => pinKey(row.pin)).sort());
  });

  it('reads a pin as open until it is wired or marked, and a marked pin is wired no more once a wire reaches it', () => {
    const wired = wireTheArm(placedArm());
    const fin = pinCoverage(wired).find(row => row.name === 'Yaw end stop NC')!;
    // Taking the word back asks about the pin again.
    const asked = clearUnused(wired, fin.pin);
    expect(pinCoverage(asked).find(row => row.name === 'Yaw end stop NC')!.state).toBe('open');
    expect(pinCoverage(asked).filter(row => row.state === 'open')).toHaveLength(1);
    // The user's own reason is kept.
    const own = markUnused(asked, fin.pin, 'Used later for a second stop.');
    expect(pinCoverage(own).find(row => row.name === 'Yaw end stop NC')).toMatchObject({ state: 'unused', reason: 'Used later for a second stop.' });
    expect(() => markUnused(asked, fin.pin, '  ')).toThrow(/why/);
    // A pin on a net cannot be called unused, and a wire to an unused pin takes the mark away.
    expect(() => markUnused(wired, pinCoverage(wired).find(row => row.name.startsWith('Controller D2'))!.pin, 'no')).toThrow(/wired to a net/);
  });

  it('asks about nothing before there is anything to wire, and about each part as it is placed', () => {
    expect(pinCoverage(tree())).toEqual([]);
    const some = placedArm(['Controller', 'Elbow motor', 'Gripper actuator']);
    const plan = planArmWiring(some);
    expect(plan.absent).toEqual(['Controller', 'Elbow motor', 'Gripper servo']);
    const rows = pinCoverage(wireTheArm(some));
    // The coil pins of the elbow driver wait for the motor, so they are open, and nothing reads as Pass for them.
    expect(rows.filter(row => row.state === 'open').map(row => row.name)).toEqual([]);
    expect(rows.some(row => row.name.startsWith('Elbow motor driver'))).toBe(true);
  });
});

describe('wiring the arm again', () => {
  it('changes nothing it has done, tops up what a new part leaves to do, and never touches wiring the user made differently', () => {
    const first = wireTheArm(placedArm(['Elbow motor', 'Gripper actuator']));
    expect(() => wireTheArm(first)).toThrow(/wired as far as/);
    // Placing the motor and the servo brings their wires in, and the nets already made are joined, not remade.
    let more = first;
    for (const name of ['Elbow motor', 'Gripper actuator']) more = choosePart(more, node(more, name).id, chosen[name]!);
    const done = wireTheArm(more);
    expect(done.nets.length).toBeGreaterThan(first.nets.length);
    expect(ends(done, 'Ground (0 V)')).toContain('Gripper actuator GND');
    expect(done.nets.filter(net => net.name === 'Ground (0 V)')).toHaveLength(1);
    expect(pinCoverage(done).filter(row => row.state === 'open')).toEqual([]);
    // A gauge the user changed stays.
    const thick = { ...done, nets: done.nets.map(net => net.name === 'Yaw step' ? { ...net, gaugeAwg: 20 } : net) };
    expect(wireTheArm(clearAll(thick, 'Yaw A+')).nets.find(net => net.name === 'Yaw step')!.gaugeAwg).toBe(20);
  });

  it('is one edit, valid as a saved document', () => {
    const assembly = wireTheArm(placedArm());
    expect(assembly.revision).toBeGreaterThanOrEqual(1);
    expect(assembly.nets.length).toBeGreaterThan(20);
    expect(() => JSON.parse(JSON.stringify(assembly))).not.toThrow();
  });
});

describe('the driver check on the wired arm', () => {
  it('follows the wiring through the fuse and the relay to the supply, and finds each motor on its driver\u2019s coils', () => {
    const assembly = wireTheArm(placedArm());
    const instance = assembly.instances.find(item => item.name === 'Yaw motor driver')!;
    const judged = judgeDriver(assembly, instance, { library: sharedView, units: METRIC });
    expect(judged!.motors.map(motor => motor.instance.name)).toEqual(['Shoulder motor']);
    expect(judged!.sources.map(source => [source.name, source.via])).toEqual([['Power supply', ['Motor power relay', 'Motor rail fuse']]]);
  });
});

/** Take a net away, so the plan has something to do for it again. */
function clearAll(assembly: AssemblyDocument, name: string): AssemblyDocument {
  return { ...assembly, nets: assembly.nets.filter(net => net.name !== name) };
}
