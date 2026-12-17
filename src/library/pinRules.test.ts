// Voltage and pin rules: rails against each pin's range, pins that must be connected, and a common ground.
import { describe, expect, it } from 'vitest';
import { editDocument } from '../precision/documentFile';
import { resolvePart, type AssemblyDocument, type NetPin } from '../precision/documents';
import { markUnused, pinKey } from '../precision/wiring';
import { placedArm } from '../test/armFixtures';
import { METRIC } from '../units/units';
import { wireTheArm } from './armWiring';
import { judgePinRules, pinRulesRecordOf, recordPinRulesCheck } from './pinRules';
import { standardRecord } from './records';
import { libraryView, sharedView } from './view';

const wired = (): AssemblyDocument => wireTheArm(placedArm(), sharedView);
const judge = (assembly: AssemblyDocument) => judgePinRules(assembly, sharedView, METRIC)!;
const instanceNamed = (assembly: AssemblyDocument, name: string) => assembly.instances.find(item => item.name === name)!;
/** A pin of a placed part, by the part's name in the design. */
const pinOf = (assembly: AssemblyDocument, part: string, label: string): NetPin => {
  const instance = instanceNamed(assembly, part);
  const port = resolvePart(assembly, instance.reference).ports.find(item => item.pins.includes(label))!;
  return { instanceId: instance.id, portId: port.id, pin: label };
};
/** The assembly with one pin off its net. A net left with a single pin is no net: it goes. */
const unplug = (assembly: AssemblyDocument, part: string, label: string): AssemblyDocument => editDocument(assembly, draft => {
  const gone = pinOf(assembly, part, label);
  for (const found of draft.nets) found.pins = found.pins.filter(item => pinKey(item) !== pinKey(gone));
  draft.nets = draft.nets.filter(found => found.pins.length > 1);
});
/** The assembly with a net taken away, and the pins it joined put on another net, which has to exist. */
const rewire = (assembly: AssemblyDocument, from: string, onto: string, pins: [string, string][]): AssemblyDocument => editDocument(assembly, draft => {
  draft.nets = draft.nets.filter(item => item.name !== from);
  draft.nets.find(item => item.name === onto)!.pins.push(...pins.map(([part, label]) => pinOf(assembly, part, label)));
});

/** One pin moved onto another net by name, off whatever net it was on. */
const move = (assembly: AssemblyDocument, part: string, label: string, onto: string): AssemblyDocument => editDocument(assembly, draft => {
  const found = pinOf(assembly, part, label);
  for (const other of draft.nets) other.pins = other.pins.filter(item => pinKey(item) !== pinKey(found));
  draft.nets.find(item => item.name === onto)!.pins.push(found);
  draft.nets = draft.nets.filter(other => other.pins.length > 1);
});

/** The servo's V+ moved off its own 6 V net and onto the 24 V net the relay switches. */
const servoOn24 = (assembly: AssemblyDocument): AssemblyDocument => rewire(assembly, 'Servo 6 V', '24 V switched', [['Gripper actuator', 'V+']]);

describe('voltage and pin rules, as the arm is wired', () => {
  it('says nothing about a design with no library electronics', () => {
    expect(judgePinRules({ ...placedArm(), instances: [] }, sharedView, METRIC)).toBeNull();
  });

  it('passes the arm wired from its placed parts, with each rail inside the range its pin takes', () => {
    const judged = judge(wired());
    expect(judged.findings).toEqual([]);
    expect(judged.state).toBe('pass');
    const names = judged.figures.map(row => row.name);
    for (const expected of ['Gripper actuator V+', 'Servo converter VIN', 'Yaw motor driver VMOT', 'Elbow motor driver VMOT', 'Motor power relay Coil 1', 'Motor rail fuse Blade 1']) expect(names).toContain(expected);
    const servo = judged.figures.find(row => row.name === 'Gripper actuator V+')!;
    expect([servo.takes, servo.limit]).toEqual(['6 V', '4.8 V to 7.2 V']);
    expect(servo.share).toBeLessThan(1);
    expect(judged.inside).toBe(judged.voltagePins);
  });

  it('reads the controller\u2019s 5 V as the rail of a driver\u2019s logic supply', () => {
    const row = judge(wired()).figures.find(figure => figure.name === 'Yaw motor driver VDD')!;
    expect([row.takes, row.limit]).toEqual(['5 V', '3 V to 5.5 V']);
  });
});

describe('the MG996R on a 24 V net', () => {
  it('Fails, naming the net, the pin and the range it takes', () => {
    const judged = judge(servoOn24(wired()));
    expect(judged.state).toBe('fail');
    const finding = judged.findings.find(item => item.kind === 'voltage')!;
    expect(finding.text).toContain('MG996R');
    expect(finding.text).toContain('Gripper actuator V+');
    expect(finding.text).toContain('\u201c24 V switched\u201d');
    expect(finding.text).toContain('24 V');
    expect(finding.text).toContain('4.8 V to 7.2 V');
    expect(finding.text).toMatch(/too high/);
    expect(finding.fix).toMatch(/DC-DC converter/);
    expect(judged.figures.find(row => row.name === 'Gripper actuator V+')!.share).toBeGreaterThan(1);
  });

  it('reads Fail too low as well as too high: a driver\u2019s motor supply on the 6 V rail', () => {
    const low = rewire(wired(), '24 V switched', 'Servo 6 V', [['Yaw motor driver', 'VMOT']]);
    const finding = judge(low).findings.find(item => item.kind === 'voltage')!;
    expect(finding.text).toContain('Yaw motor driver VMOT');
    expect(finding.text).toContain('8 V to 35 V');
    expect(finding.text).toMatch(/too low/);
  });

  it('is Pass again once the servo is back on its 6 V rail', () => {
    expect(judge(wired()).state).toBe('pass');
  });
});

/** The arm judged with the 24 V supply giving another voltage, as a trimmed supply would. */
const supplyAt = (volts: number) => {
  const record = structuredClone(standardRecord('supply-meanwell-lrs-150-24')!);
  record.item.ratings = record.item.ratings.map(rating => rating.label === 'Output voltage' ? { ...rating, limit: volts } : rating);
  return libraryView({ pins: [record] });
};
const coilRow = (volts: number) => {
  const judged = judgePinRules(wired(), supplyAt(volts), METRIC)!;
  return { judged, row: judged.figures.find(figure => figure.name === 'Motor power relay Coil 1')!, finding: judged.findings.find(item => item.kind === 'voltage' && item.text.includes('Coil 1')) };
};

describe('the relay coil, judged over the maker\u2019s operate-to-maximum range', () => {
  it('reads the range the library gives: 70% to 170% of the 24 V rated voltage', () => {
    const { row } = coilRow(24);
    expect([row.takes, row.limit]).toEqual(['24 V', '16.8 V to 40.8 V']);
  });

  it.each([[24], [24.5], [26.4], [16.8], [40.8]])('passes a 24 V coil on a %s V rail', volts => {
    const { judged, finding, row } = coilRow(volts);
    expect(finding).toBeUndefined();
    expect(row.share).toBeLessThanOrEqual(1);
    expect(judged.findings.filter(item => item.kind === 'voltage' && item.text.includes('Coil 1'))).toEqual([]);
  });

  it('Fails high above the maker\u2019s maximum, without saying the part is damaged', () => {
    const { finding } = coilRow(48);
    expect(finding!.text).toContain('16.8 V to 40.8 V');
    expect(finding!.text).toMatch(/too high/);
    expect(finding!.text).not.toMatch(/damage/);
    expect(finding!.text).toMatch(/over the published maximum/);
  });

  it('Fails low below the operate voltage, saying the coil will not pull in', () => {
    const { finding } = coilRow(12);
    expect(finding!.text).toMatch(/too low/);
    expect(finding!.text).toMatch(/under the published minimum, so it may not run/);
  });

  it('cites the maker\u2019s datasheet for the range', () => {
    const { judged } = coilRow(24);
    expect(judged.working.steps.some(step => /Coil operating voltage range/.test(step) && /omronfs\.omron\.com/.test(step))).toBe(true);
  });
});

describe('a required pin left floating', () => {
  it('reads a finding naming the part and the pin, and the row Fails', () => {
    const arm = wired();
    const judged = judge(unplug(arm, 'Gripper actuator', 'SIGNAL'));
    expect(judged.state).toBe('fail');
    const finding = judged.findings.find(item => item.kind === 'floating')!;
    expect(finding.text).toBe('Gripper actuator has a pin it needs unconnected: SIGNAL.');
    expect(finding.instanceIds).toEqual([instanceNamed(arm, 'Gripper actuator').id]);
  });

  it('is dealt with by leaving the pin alone on purpose, with a reason', () => {
    const open = unplug(wired(), 'Gripper actuator', 'SIGNAL');
    const left = markUnused(open, pinOf(open, 'Gripper actuator', 'SIGNAL'), 'Driven by hand for the test');
    expect(judge(left).findings.filter(item => item.kind === 'floating')).toEqual([]);
    expect(judge(left).state).toBe('pass');
  });

  it('is not a mistake in a part with nothing wired yet: that part is Not checked', () => {
    const judged = judge(placedArm());
    expect(judged.state).toBe('not-checked');
    expect(judged.findings.every(item => item.kind === 'unwired')).toBe(true);
    expect(judged.findings.map(item => item.text)).toContain('Gripper actuator is not wired to anything yet.');
  });

  it('counts the pins the plan leaves alone, mains and VIN included, as dealt with', () => {
    expect(judge(wired()).findings.filter(item => item.kind === 'floating')).toEqual([]);
  });

  it('names every pin a driver needs when several are open', () => {
    const open = unplug(unplug(wired(), 'Yaw motor driver', 'STEP'), 'Yaw motor driver', 'VMOT');
    expect(judge(open).findings.find(item => item.kind === 'floating')!.text).toBe('Yaw motor driver has pins it needs unconnected: STEP and VMOT.');
  });
});

describe('a missing common ground', () => {
  /** The servo and converter taken off the ground net and put on one of their own. */
  const split = (assembly: AssemblyDocument): AssemblyDocument => editDocument(assembly, draft => {
    const ground = draft.nets.find(item => item.name === 'Ground (0 V)')!;
    const moved = [pinOf(assembly, 'Gripper actuator', 'GND'), pinOf(assembly, 'Servo converter', 'GND')];
    ground.pins = ground.pins.filter(item => !moved.some(other => pinKey(other) === pinKey(item)));
    draft.nets.push({ ...ground, id: 'island', name: 'Servo ground', pins: moved });
  });

  it('reads a finding naming the two sides, and the row Fails', () => {
    const judged = judge(split(wired()));
    expect(judged.state).toBe('fail');
    const finding = judged.findings.find(item => item.kind === 'ground')!;
    expect(finding.text).toMatch(/^No common ground: /);
    expect(finding.text).toContain('Gripper actuator');
    expect(finding.text).toContain('another');
    expect(judged.findings.filter(item => item.kind === 'floating')).toEqual([]);
  });

  it('is put right by joining the grounds again', () => {
    expect(judge(wired()).findings.filter(item => item.kind === 'ground')).toEqual([]);
  });

  it('counts the ground pins of one part as one point, so the logic ground and the motor ground are one', () => {
    const arm = wired();
    expect(arm.nets.find(item => item.name === 'Ground (0 V)')).not.toBe(arm.nets.find(item => item.name === 'Logic ground'));
    expect(judge(arm).findings.filter(item => item.kind === 'ground')).toEqual([]);
  });
});

describe('two outputs on one rail', () => {
  it('Fails when a 24 V output and a 6 V output are on one net', () => {
    const joined = move(wired(), 'Controller', '5V', '24 V switched');
    const finding = judge(joined).findings.find(item => item.kind === 'rail')!;
    expect(finding.text).toMatch(/different voltages/);
    expect(finding.text).toContain('24 V');
    expect(finding.text).toContain('5 V');
    expect(judge(joined).state).toBe('fail');
  });
});

describe('a rail that meets no supply', () => {
  it('is Not checked, never Pass', () => {
    const arm = wired();
    const alone = editDocument(arm, draft => {
      draft.nets = draft.nets.filter(item => item.name !== 'Servo 6 V');
      draft.nets.push({ id: 'lone', name: 'Servo power', signal: 'power', gaugeAwg: 20, metadata: {}, pins: [pinOf(arm, 'Gripper actuator', 'V+'), pinOf(arm, 'Controller', 'A2')] });
    });
    const adrift = markUnused(alone, pinOf(arm, 'Servo converter', 'VOUT'), 'Not used in this test');
    const judged = judge(adrift);
    expect(judged.state).toBe('not-checked');
    expect(judged.findings.find(item => item.kind === 'unknown')!.text).toContain('meets no supply, converter or controller output');
  });
});

describe('recording the check', () => {
  it('keeps a fingerprint that changes with a net, a pin left alone or a part', () => {
    const arm = wired();
    const recorded = recordPinRulesCheck(arm, sharedView);
    expect(pinRulesRecordOf(recorded)?.fingerprint).toBe(judge(arm).fingerprint);
    expect(judge(servoOn24(arm)).fingerprint).not.toBe(judge(arm).fingerprint);
    expect(pinRulesRecordOf(arm)).toBeNull();
  });

  it('cannot be recorded for a design with nothing to check', () => {
    expect(() => recordPinRulesCheck({ ...placedArm(), instances: [] }, sharedView)).toThrow(/no electronics/);
  });

  it('ignores a pin\u2019s key order in the fingerprint', () => {
    const arm = wired();
    const reordered = editDocument(arm, draft => { for (const item of draft.nets) item.pins = [...item.pins].reverse(); });
    expect(judge(reordered).fingerprint).toBe(judge(arm).fingerprint);
  });
});
