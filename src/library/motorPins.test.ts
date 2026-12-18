// @vitest-environment node
/* Library motors as wire endpoints: the pins and lead exit they carry, and a run from a
 * controller to one in the Wiring panel's connectors, the harness bill of materials and
 * the WireViz file. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluateAssembly } from '../kernel/assembly';
import { evaluatePart } from '../kernel/evaluate';
import { kernelPart } from '../kernel/types';
import type { Rebuilt } from '../precision/partSolid';
import { checkWires } from '../precision/wireFit';
import { assemblyOf, plate } from '../test/wiringFixtures';
import { resolvePart, type AssemblyDocument } from '../precision/documents';
import { billOfMaterials, bomCsv, harnessOf, wireVizYaml } from '../precision/harness';
import { checkHarness } from '../precision/routing';
import { cableRuns, connectorsOf, connectPins, pairPins, signalOf } from '../precision/wiring';
import { isElectronics, items } from './catalog';
import { insertItem, insertLibraryPart, libraryPartDocument } from './part';
import { partFromRecord, readRecord, recordBytes, standardRecord, type StandardRecord } from './records';
import { recordDiff, upgradeAssembly, upgradeEffects } from './upgrade';

const NEMA17 = 'motor-nema17-17hs19-2004s1';
const motors = items.filter(item => item.category === 'motor');
const length = (mm: number) => `${Math.round(mm * 10) / 10} mm`;
const check = (assembly: AssemblyDocument) => checkHarness(assembly, cableRuns(assembly), length);

/** A driver board 100 mm from a NEMA 17 stepper, with the board's output a stepper's four wires. */
function driven(itemId = NEMA17): AssemblyDocument {
  const board = plate('Driver', [60, 40, 10], [{ id: 'out', name: 'Motor output', pins: ['A+', 'A-', 'B+', 'B-'], face: 'end' }]);
  const assembly = insertItem(assemblyOf([board, [0, 0, 0]]), itemId);
  // Beside the board, clear of it.
  assembly.instances[1].positionMm = [96.15, 0, assembly.instances[1].positionMm[2]];
  return assembly;
}
const endpoints = (assembly: AssemblyDocument) => {
  const [driver] = connectorsOf(assembly).filter(item => item.instanceName === 'Driver');
  const motor = connectorsOf(assembly).find(item => item.instanceName !== 'Driver')!;
  return { driver, motor, from: { instanceId: driver.instanceId, portId: driver.portId }, to: { instanceId: motor.instanceId, portId: motor.portId } };
};
const wiredStepper = (): AssemblyDocument => {
  const assembly = driven(), { from, to } = endpoints(assembly);
  return connectPins(assembly, ['A+', 'A-', 'B+', 'B-'].map(name => [{ ...from, pin: name }, { ...to, pin: name }]));
};

describe('library motors carry pins and a lead exit', () => {
  it('gives every motor, servo and electronics part at least one connector, and nothing else any', () => {
    expect(motors.length).toBeGreaterThanOrEqual(8);
    for (const item of items) {
      if (item.category === 'motor' || isElectronics(item.category)) expect(item.connectors?.length, item.itemId).toBeGreaterThan(0);
      else expect(item.connectors, item.itemId).toBeUndefined();
    }
  });

  it('puts the exit on the body, pointing out of it, and says how sure the pinout is', () => {
    for (const item of motors) for (const connector of item.connectors!) {
      expect(connector.pins.length, item.itemId).toBeGreaterThan(0);
      expect(['published', 'generic'], item.itemId).toContain(connector.pinout);
      expect(connector.basis.length, item.itemId).toBeGreaterThan(20);
      expect(Math.hypot(...connector.directionAxis)).toBeCloseTo(1);
    }
    // A stepper's leads leave the back of its body, on the axis of the shaft.
    expect(items.find(item => item.itemId === NEMA17)!.connectors![0]).toMatchObject({ atMm: [0, 0, -48], directionAxis: [0, 0, -1] });
    // A servo's leave the short end, pointing away from the output.
    expect(items.find(item => item.itemId === 'servo-sg92r')!.connectors![0]).toMatchObject({ atMm: [-11.5, 0, expect.any(Number)], directionAxis: [-1, 0, 0] });
  });

  it('calls a pinout generic wherever the library does not hold the maker’s own', () => {
    const pinouts = Object.fromEntries(motors.map(item => [item.itemId, item.connectors!.map(connector => connector.pinout)]));
    expect(pinouts['motor-pololu-37d-30-1']).toEqual(['published']);
    expect(pinouts[NEMA17]).toEqual(['generic']);
    expect(pinouts['servo-mg996r']).toEqual(['generic']);
    expect(pinouts['motor-teknic-cpm-sdsk-2321s']).toEqual(['generic', 'generic']);
  });

  it('turns them into electrical ports of the part, placed where the leads leave', () => {
    const part = libraryPartDocument(NEMA17);
    expect(part.ports).toHaveLength(1);
    expect(part.ports[0]).toMatchObject({
      name: 'Motor leads', kind: 'electrical', face: null, pins: ['A+', 'A-', 'B+', 'B-'],
      frame: { originMm: [0, 0, -48], zAxis: [0, 0, -1], xAxis: [1, 0, 0] },
      metadata: { pinout: 'generic' },
    });
    const servo = libraryPartDocument('servo-sg5010').ports[0];
    expect(servo.frame).toMatchObject({ zAxis: [-1, 0, 0], xAxis: [0, 0, 1] });
    expect(servo.pins).toEqual(['SIGNAL', 'V+', 'GND']);
  });

  it('keeps the pins through a stored or shared copy, and refuses a damaged one', () => {
    const record = standardRecord(NEMA17)!;
    expect(readRecord(recordBytes(record))).toEqual(record);
    const damaged = structuredClone(record);
    damaged.item.connectors![0].pins = ['A+', 'A+'];
    expect(() => readRecord(recordBytes(damaged))).toThrow(/not a library part/);
    const unlabelled = structuredClone(record);
    (unlabelled.item.connectors![0] as { pinout: string }).pinout = 'verified';
    expect(() => readRecord(recordBytes(unlabelled))).toThrow(/not a library part/);
  });

  it('reads a motor lead’s pins as supply, ground or signal', () => {
    expect(['M1', 'M2', 'A+', 'B-'].map(signalOf)).toEqual(['power', 'power', 'power', 'power']);
    expect(signalOf('ENC VCC')).toBe('power');
    expect(signalOf('ENC GND')).toBe('ground');
    expect(signalOf('ENC A')).toBe('signal');
    expect(signalOf('SIGNAL')).toBe('signal');
  });
});

describe('a motor pinned before it had connectors', () => {
  /** The first version of the NEMA 17, as projects pinned it: no leads. */
  const first = (): StandardRecord => {
    const record = standardRecord(NEMA17)!, { connectors: _leads, ...item } = record.item;
    return { ...record, version: '1', item: { ...item, version: '1' } };
  };

  it('is shown gaining its connector, and takes the pins in when updated, keeping its place', () => {
    const board = plate('Driver', [60, 40, 10], [{ id: 'out', name: 'Motor output', pins: ['A+', 'A-', 'B+', 'B-'], face: 'end' }]);
    const assembly = insertLibraryPart(assemblyOf([board, [0, 0, 0]]), partFromRecord(first()));
    expect(connectorsOf(assembly).map(item => item.instanceName)).toEqual(['Driver']);
    const to = standardRecord(NEMA17)!;
    expect(recordDiff(first(), to)).toContainEqual({ label: 'Ports', before: 'none', after: 'Motor leads (A+, A-, B+, B-; Stepper lead plug, supplied with the motor)' });
    expect(upgradeEffects(assembly, first(), to).join(' ')).not.toContain('disconnected');
    const upgraded = upgradeAssembly(assembly, first(), to);
    expect(upgraded.instances.map(item => item.positionMm)).toEqual(assembly.instances.map(item => item.positionMm));
    expect(connectorsOf(upgraded).map(item => item.port.name)).toEqual(['Motor output', 'Motor leads']);
  });
});

describe('a run from the controller to a library motor (W4)', () => {
  it('lists the motor as an endpoint beside the controller', () => {
    const assembly = driven();
    const motor = assembly.instances.find(instance => instance.name !== 'Driver')!;
    const { ports } = resolvePart(assembly, motor.reference);
    expect(connectorsOf(assembly).map(item => `${item.instanceName} · ${item.port.name}`)).toEqual([
      'Driver · Motor output', `${motor.name} · Motor leads`,
    ]);
    expect(ports[0].pins).toEqual(['A+', 'A-', 'B+', 'B-']);
    // The four coil wires pair by label, with nothing to choose.
    expect(pairPins(connectorsOf(assembly)[0].port, connectorsOf(assembly)[1].port)).toEqual(['A+', 'A-', 'B+', 'B-']);
  });

  it('routes it and checks it like any other run, with the exit where the leads leave', () => {
    const assembly = wiredStepper();
    expect(assembly.nets.map(net => [net.name, net.signal])).toEqual([['A+', 'power'], ['A-', 'power'], ['B+', 'power'], ['B-', 'power']]);
    const [result] = check(assembly);
    expect(result.findings.filter(item => item.severity === 'problem')).toEqual([]);
    expect(result.cutMm).toBeGreaterThan(0);
    const { motor } = endpoints(assembly);
    // The wire is led out of the back of the body before it turns.
    const stepper = assembly.instances.find(instance => instance.id === motor.instanceId)!;
    expect(resolvePart(assembly, stepper.reference).ports[0].frame!.originMm).toEqual([0, 0, -48]);
  });

  it('puts the motor’s connector and the wire in the harness bill of materials', () => {
    const assembly = wiredStepper(), harness = harnessOf(assembly, check(assembly));
    expect(harness.connectors.map(item => [item.id, item.type, item.pins])).toEqual([
      ['X1', null, ['A+', 'A-', 'B+', 'B-']],
      ['X2', 'Stepper lead plug, supplied with the motor', ['A+', 'A-', 'B+', 'B-']],
    ]);
    const lines = billOfMaterials(harness);
    expect(lines).toContainEqual({ item: 'Connector', description: 'Stepper lead plug, supplied with the motor, 4 pins', quantity: 1, unit: 'pcs' });
    expect(lines.filter(line => line.item === 'Wire')).toHaveLength(1);
    expect(bomCsv(harness)).toContain('Motor leads pin 1 (A+)');
  });

  it('writes the motor into the WireViz file', () => {
    const assembly = wiredStepper(), yaml = wireVizYaml(assembly.name, harnessOf(assembly, check(assembly)));
    expect(yaml).toContain('type: "Stepper lead plug, supplied with the motor"');
    expect(yaml).toMatch(/notes: ".*· Motor leads"/);
    expect(yaml).toContain('pinlabels: ["A+", "A-", "B+", "B-"]');
    expect(yaml).toContain('- X2: [1, 2, 3, 4]');
  });

  it('wires a servo’s three leads', () => {
    const board = plate('Controller', [60, 40, 10], [{ id: 'servo', name: 'Servo 1', pins: ['SIGNAL', 'V+', 'GND'], face: 'end' }]);
    const assembly = insertItem(assemblyOf([board, [0, 0, 0]]), 'servo-sg92r');
    const [a, b] = connectorsOf(assembly);
    const wired = connectPins(assembly, ['SIGNAL', 'V+', 'GND'].map(pin => [{ instanceId: a.instanceId, portId: a.portId, pin }, { instanceId: b.instanceId, portId: b.portId, pin }]));
    expect(wired.nets.map(net => [net.name, net.signal])).toEqual([['SIGNAL', 'signal'], ['V+', 'power'], ['GND', 'ground']]);
    expect(check(wired)[0].cutMm).toBeGreaterThan(0);
  });
});

describe('a run to a library motor against the solids of the parts', () => {
  let kernel: OcctKernel;
  beforeAll(async () => { kernel = await OcctKernel.init(); });
  const rebuilt: Rebuilt = part => {
    const { solid } = evaluatePart(kernel, kernelPart(part));
    return solid ? { solid, revision: part.versionId } : null;
  };

  it('does not count the motor’s own body as in the way of the wire that leaves it', async () => {
    const wired = wiredStepper();
    const kernelFor = { evaluateAssembly: async (...args: Parameters<typeof evaluateAssembly> extends [unknown, ...infer Rest] ? Rest : never) => evaluateAssembly(kernel, ...args) };
    const result = await checkWires(kernelFor, wired, rebuilt);
    expect(result.unbuilt).toEqual([]);
    expect(result.runs).toHaveLength(1);
    expect(result.runs[0].crossings.filter(crossing => crossing.kind === 'blocked')).toEqual([]);
  });
});
