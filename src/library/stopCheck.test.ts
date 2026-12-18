// The stop check (ANA4): whether the model has a stop in the path of the motor power. Advisory: it never says an arm is safe or certified.
import { describe, expect, it } from 'vitest';
import { runChecks } from '../checks/run';
import type { CheckEntry, CheckInput } from '../checks/types';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import { newAssembly, type AssemblyDocument, type NetPin } from '../precision/documents';
import { connectorsOf, connectPins } from '../precision/wiring';
import { placedArm } from '../test/armFixtures';
import { METRIC } from '../units/units';
import { wireTheArm } from './armWiring';
import { insertItem } from './part';
import { judgeStop, stopText } from './stopCheck';
import { sharedView } from './view';

const row = (document: AssemblyDocument): CheckEntry | undefined => runChecks({
  document, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(document, null),
  facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
} satisfies CheckInput).checks.find(check => check.id === 'stop-present');

const placed = (assembly: AssemblyDocument, name: RegExp) => assembly.instances.find(instance => name.test(instance.name))!;
const end = (assembly: AssemblyDocument, name: RegExp, pin: string): NetPin => {
  const instance = placed(assembly, name);
  const found = connectorsOf(assembly).find(item => item.instanceId === instance.id && item.port.pins.includes(pin))!;
  return { instanceId: found.instanceId, portId: found.portId, pin };
};
const wire = (assembly: AssemblyDocument, a: [RegExp, string], b: [RegExp, string]) => connectPins(assembly, [[end(assembly, a[0], a[1]), end(assembly, b[0], b[1])]]);

const SUPPLY = 'supply-meanwell-lrs-150-24', DRIVER = 'driver-pololu-drv8825', STOP = 'estop-maple-pbs113', FUSE = 'fuse-eaton-atc-10';
const rig = (...items: string[]) => items.reduce((assembly, itemId) => insertItem(assembly, itemId), newAssembly('Stop rig'));
const SUP = /supply/i, DRV = /DRV8825/i, STP = /emergency stop/i, FSE = /fuse/i;

describe('the stop check', () => {
  it('says nothing about a design with no motor power in it', () => {
    expect(row(newAssembly('Empty'))).toBeUndefined();
    expect(row(rig(SUPPLY, STOP))).toBeUndefined();
  });

  it('reads "No stop in the power path" for the arm with no stop, and says what to add and where', () => {
    const arm = wireTheArm(placedArm(['Emergency stop']));
    const entry = row(arm)!;
    expect(entry).toMatchObject({ state: 'fail', title: 'Stop in the motor power path (advisory)', show: { kind: 'library', category: 'estop' } });
    expect(entry.why).toMatch(/^No stop in the power path: /);
    expect(entry.why).toContain('Yaw motor driver');
    expect(entry.fix).toMatch(/Add a latching emergency stop with a normally closed contact from Standard parts \(type: Emergency stops\)/);
  });

  it('reads present for the wired arm, a normally closed stop in series with the relay coil whose contact is the motor supply', () => {
    const arm = wireTheArm(placedArm());
    const entry = row(arm)!;
    expect(entry.state).toBe('pass');
    expect(entry.why).toContain('A stop is present: ');
    expect(entry.why).toContain('in series with the coil of Motor power relay, whose normally open contact is the motor supply');
    for (const name of ['Yaw motor driver', 'Elbow motor driver', 'Servo converter']) expect(entry.why).toContain(name);
    expect(entry.show).toEqual({ kind: 'component', instanceId: placed(arm, /emergency stop/i).id });
  });

  it('says first, before a stop is called present, that releasing the stop can bring motor power back on its own', () => {
    const entry = row(wireTheArm(placedArm()))!;
    expect(entry.state).toBe('pass');
    expect(entry.caution).toMatch(/^Releasing the stop can bring motor power back on its own: this check does not look for a reset, and the arm\u2019s wiring plan has none/);
    expect(entry.why.startsWith(entry.caution!)).toBe(true);
    expect(entry.why.indexOf('A stop is present')).toBeGreaterThan(entry.caution!.length);
    // The restart sentence is said in the row itself, not only in the working behind it.
    expect(entry.working!.steps.join(' ')).toContain('releasing the stop restarts motion on its own');
  });

  it('does not name the arm\u2019s plan when the user wired the stop to the relay coil by hand', () => {
    const arm = wireTheArm(wire(placedArm(), [STP, 'NC-2'], [/motor power relay/i, 'Coil 1']));
    const entry = row(arm)!;
    expect(entry.state).toBe('pass');
    expect(entry.caution).toBe('Releasing the stop can bring motor power back on its own: this check does not look for a reset.');
    expect(entry.why.startsWith(entry.caution!)).toBe(true);
    expect(entry.why).toContain('in series with the coil of Motor power relay');
  });

  it('does not put the restart sentence on a row that has no stop to speak of', () => {
    const none = row(wireTheArm(placedArm(['Emergency stop'])))!;
    expect(none.why).not.toMatch(/Releasing the stop/);
    expect(none.caution).toBeUndefined();
  });

  it('counts a stop wired in series with the motor supply itself', () => {
    let assembly = rig(SUPPLY, FUSE, STOP, DRIVER);
    assembly = wire(assembly, [SUP, '+V'], [FSE, 'Blade 1']);
    assembly = wire(assembly, [FSE, 'Blade 2'], [STP, 'NC-1']);
    assembly = wire(assembly, [STP, 'NC-2'], [DRV, 'VMOT']);
    const judged = judgeStop(assembly, sharedView)!;
    expect(judged.state).toBe('pass');
    expect(judged.why).toMatch(/emergency stop.* is in series with the motor supply/);
    // Wired by hand, not by the arm's plan: the caution does not name a plan the user never used.
    expect(judged.caution).toBe('Releasing the stop can bring motor power back on its own: this check does not look for a reset.');
    expect(judged.why.startsWith(judged.caution!)).toBe(true);
    expect(stopText(judged)).not.toMatch(/wiring plan/);
  });

  it('fails the same rig with no stop between, and with a wire round the stop', () => {
    let none = rig(SUPPLY, FUSE, DRIVER);
    none = wire(none, [SUP, '+V'], [FSE, 'Blade 1']);
    none = wire(none, [FSE, 'Blade 2'], [DRV, 'VMOT']);
    expect(judgeStop(none, sharedView)!.state).toBe('fail');
    let round = rig(SUPPLY, STOP, DRIVER);
    round = wire(round, [SUP, '+V'], [STP, 'NC-1']);
    round = wire(round, [STP, 'NC-2'], [DRV, 'VMOT']);
    expect(judgeStop(round, sharedView)!.state).toBe('pass');
    // A fuse from the same supply to the same pin goes round the stop.
    round = insertItem(round, FUSE);
    round = wire(round, [SUP, '+V'], [FSE, 'Blade 1']);
    round = wire(round, [FSE, 'Blade 2'], [DRV, 'VMOT']);
    const bypassed = judgeStop(round, sharedView)!;
    expect(bypassed.state).toBe('fail');
    expect(bypassed.why).toMatch(/is in the design but not in that path/);
  });

  it('is Not checked, never Pass, while a motor supply is not wired to a power supply', () => {
    const unwired = rig(SUPPLY, STOP, DRIVER);
    const judged = judgeStop(unwired, sharedView)!;
    expect(judged.state).toBe('not-checked');
    expect(judged.why).toMatch(/not wired to a power supply/);
  });

  it('does not count a relay\u2019s normally closed contact as a way to stop the supply', () => {
    // A stop in series with a coil whose NORMALLY CLOSED contact feeds the driver: pressing it closes that contact.
    let assembly = rig(SUPPLY, 'relay-omron-g2r-1-e-dc24', STOP, DRIVER);
    assembly = wire(assembly, [SUP, '+V'], [/relay/i, 'C']);
    assembly = wire(assembly, [/relay/i, 'NC'], [DRV, 'VMOT']);
    assembly = wire(assembly, [SUP, '+V'], [STP, 'NC-1']);
    assembly = wire(assembly, [STP, 'NC-2'], [/relay/i, 'Coil 1']);
    expect(judgeStop(assembly, sharedView)!.state).toBe('fail');
  });

  it('turns to Fail again when the stop is taken out of the wiring, and back to present when it is wired in', () => {
    const wired = wireTheArm(placedArm());
    expect(row(wired)!.state).toBe('pass');
    expect(row(wireTheArm(placedArm(['Emergency stop'])))!.state).toBe('fail');
  });

  it('never says safe or certified, and cites the standards it points to by name without reproducing them', () => {
    for (const arm of [wireTheArm(placedArm()), wireTheArm(placedArm(['Emergency stop'])), rig(SUPPLY, STOP, DRIVER)]) {
      const text = stopText(judgeStop(arm, sharedView)!);
      // The standards' own titles and the words "does not certify" are the only places those words are used.
      const bare = text.replaceAll('Safety of machinery', '').replaceAll('does not certify', '');
      expect(bare).not.toMatch(/\bsafe|certif|complian|approved|guarantee/i);
      expect(text).toContain('ISO 13850');
      expect(text).toContain('IEC 60204-1');
      expect(text).toContain('https://www.iso.org/standard/59970.html');
      expect(text).toContain('not reproduced');
    }
  });
});
