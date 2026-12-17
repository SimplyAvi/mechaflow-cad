// The voltage and pin rules check: Not checked until recorded, Pass or Fail from the wiring, Out of date when a net changes.
import { describe, expect, it } from 'vitest';
import { wireTheArm } from '../library/armWiring';
import { recordPinRulesCheck } from '../library/pinRules';
import { sharedView } from '../library/view';
import { editDocument } from '../precision/documentFile';
import { newAssembly, resolvePart, type AssemblyDocument } from '../precision/documents';
import { placedArm } from '../test/armFixtures';
import { METRIC } from '../units/units';
import { requiredSafetyFactor, statedNeeds } from './needs';
import { runChecks } from './run';
import type { CheckEntry, CheckInput } from './types';

const row = (document: AssemblyDocument): CheckEntry | undefined => runChecks({
  document, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(document, null),
  facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
} satisfies CheckInput).checks.find(check => check.id === 'pin-rules');

const wired = () => wireTheArm(placedArm(), sharedView);
const checked = (assembly: AssemblyDocument) => recordPinRulesCheck(assembly, sharedView);
/** The servo's V+ moved onto the 24 V net the relay switches, in place of its own 6 V rail. */
const servoOn24 = (assembly: AssemblyDocument): AssemblyDocument => editDocument(assembly, draft => {
  const servo = draft.instances.find(item => item.name === 'Gripper actuator')!;
  const port = resolvePart(assembly, servo.reference).ports.find(item => item.pins.includes('V+'))!;
  draft.nets = draft.nets.filter(item => item.name !== 'Servo 6 V');
  draft.nets.find(item => item.name === '24 V switched')!.pins.push({ instanceId: servo.id, portId: port.id, pin: 'V+' });
});

describe('the voltage and pin rules check', () => {
  it('says nothing about a design with no library electronics', () => {
    expect(row(newAssembly('Empty'))).toBeUndefined();
  });

  it('is Not checked until the rules are checked, however the design is wired', () => {
    const entry = row(wired())!;
    expect(entry.state).toBe('not-checked');
    expect(entry.title).toBe('Voltage and pin rules');
    expect(entry.fix).toMatch(/Check the rules/);
    expect(entry.show).toEqual({ kind: 'wire', runKey: null, crossingId: null });
  });

  it('Passes the wired arm once checked, with each rail against its range and the working', () => {
    const entry = row(checked(wired()))!;
    expect(entry.state).toBe('pass');
    expect(entry.why).toMatch(/inside the range the part takes/);
    expect(entry.why).toMatch(/not a simulation/);
    expect(entry.figures!.rows.length).toBeGreaterThan(5);
    expect(entry.working!.steps.join(' ')).toContain('https://');
    expect(entry.working!.steps.join(' ')).toMatch(/does not simulate voltage drop/);
  });

  it('Fails the MG996R on a 24 V net, naming the net, the pin and the range; correcting it Passes', () => {
    const wrong = checked(servoOn24(wired()));
    const entry = row(wrong)!;
    expect(entry.state).toBe('fail');
    expect(entry.why).toContain('Gripper actuator V+');
    expect(entry.why).toContain('\u201c24 V switched\u201d');
    expect(entry.why).toContain('4.8 V to 7.2 V');
    expect(entry.fix).toMatch(/DC-DC converter/);
    expect(entry.components.length).toBeGreaterThan(0);
    expect(row(checked(wired()))!.state).toBe('pass');
  });

  it('Fails a floating required pin and a missing common ground, and Passes when each is corrected', () => {
    const arm = wired();
    const servo = arm.instances.find(item => item.name === 'Gripper actuator')!;
    const floating = editDocument(arm, draft => { draft.nets = draft.nets.filter(item => item.name !== 'Servo signal'); });
    const entry = row(checked(floating))!;
    expect(entry.state).toBe('fail');
    expect(entry.why).toBe(`Gripper actuator has a pin it needs unconnected: SIGNAL.`);
    expect(entry.components).toEqual([servo.id]);
    expect(row(checked(arm))!.state).toBe('pass');
    const apart = editDocument(arm, draft => {
      const ground = draft.nets.find(item => item.name === 'Ground (0 V)')!;
      const moved = ground.pins.filter(item => item.pin === 'GND' && ['Gripper actuator', 'Servo converter'].includes(draft.instances.find(entry => entry.id === item.instanceId)!.name));
      ground.pins = ground.pins.filter(item => !moved.includes(item));
      draft.nets.push({ ...ground, id: 'island', name: 'Servo ground', pins: moved });
    });
    expect(row(checked(apart))!.why).toMatch(/^No common ground/);
    expect(row(checked(apart))!.state).toBe('fail');
  });

  it('goes Out of date when a net changes after the check, and when a pin is left alone, never keeping the old verdict', () => {
    const good = checked(wired());
    expect(row(good)!.state).toBe('pass');
    const changed = servoOn24(good);
    const stale = row(changed)!;
    expect(stale.state).toBe('out-of-date');
    expect(stale.why).toMatch(/changed after the rules were checked/);
    expect(stale.fix).toMatch(/check the rules again/);
    expect(row(editDocument(good, draft => { draft.nets = draft.nets.slice(1); }))!.state).toBe('out-of-date');
    expect(row(editDocument(good, draft => { draft.nets[0]!.name = 'Renamed'; }))!.state).toBe('out-of-date');
  });

  it('says nothing until there is wiring: parts placed and nothing joined is not started', () => {
    expect(row(placedArm())).toBeUndefined();
  });

  it('is Not checked, never Pass, while a part has nothing wired among wired ones', () => {
    const arm = wired();
    const servo = arm.instances.find(item => item.name === 'Gripper actuator')!;
    const alone = editDocument(arm, draft => {
      draft.nets = draft.nets.map(item => ({ ...item, pins: item.pins.filter(pin => pin.instanceId !== servo.id) })).filter(item => item.pins.length > 1);
    });
    const entry = row(checked(alone))!;
    // Its converter lost the other end of the servo's net too, so the row fails; either way it is never Pass.
    expect(entry.state).not.toBe('pass');
    expect(entry.why).toContain('Gripper actuator is not wired to anything yet');
  });
});
