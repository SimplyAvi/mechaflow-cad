// @vitest-environment node
/* Nets, cable routes and their checks, and the harness exports. */
import { OcctKernel } from 'occt-wasm';
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { evaluatePart } from '../kernel/evaluate';
import { kernelPart } from '../kernel/types';
import { libraryPartDocument } from '../library/part';
import { WORN_NOTE } from '../measure/worn';
import { parseCsv } from '../shops/exchange';
import { assemblyOf, plate } from '../test/wiringFixtures';
import { editDocument, openDocument, saveDocument } from './documentFile';
import type { AssemblyDocument, Mate, NetPin } from './documents';
import { billOfMaterials, bomCsv, harnessOf, wireVizYaml } from './harness';
import { driveMates, removeInstance } from './mates';
import type { Vec3 } from './model';
import { extrusionOf, setExtrusionDepth } from './partAuthoring';
import { setMateDrive, setMateMotion } from './motion';
import { facePlane, frameOnFace, portFrame } from './portFrames';
import { bendRadii, checkHarness, filletPath, routeLines, wireDiameterMm, type RunCheck } from './routing';
import { updateComponent } from './useAssembly';
import { placesOn } from './useConnectorEditor';
import { cableRuns, connectPins, pairPins, removeNet, setRoute, signalOf, updateNet } from './wiring';

const length = (mm: number) => `${Math.round(mm * 10) / 10} mm`;
const check = (assembly: AssemblyDocument): RunCheck[] => checkHarness(assembly, cableRuns(assembly), length);
const problems = (result: RunCheck) => result.findings.filter(item => item.severity === 'problem').map(item => item.text);
const pin = (instanceId: string, portId: string, name: string): NetPin => ({ instanceId, portId, pin: name });

const motor = () => plate('Motor', [40, 40, 30], [{ id: 'drive', name: 'Drive', pins: ['V+', 'GND', 'PWM'], connector: 'JST XH', face: 'end' }]);
const board = () => plate('Controller', [60, 40, 10], [
  { id: 'out', name: 'Motor output', pins: ['V+', 'GND', 'PWM'], face: 'end' },
  { id: 'aux', name: 'Aux', pins: ['GND', 'TX'], face: 'end', at: [10, 10] },
]);
/** Motor at the origin and the controller 200 mm along X, unmated. */
const rig = () => assemblyOf([motor(), [0, 0, 0]], [board(), [200, 0, 0]]);
const wired = () => connectPins(rig(), ['V+', 'GND', 'PWM'].map(name => [pin('Motor', 'drive', name), pin('Controller', 'out', name)]));

/** The controller on an arm that swings the motor about a vertical axis at x = 100. */
function jointed(limits: Mate['limits'], kind: Mate['kind'] = 'revolute'): AssemblyDocument {
  return editDocument(wired(), draft => {
    draft.instances[0].grounded = false;
    draft.instances[1].grounded = true;
    const frame = (x: number) => ({ originMm: [x, 0, 0] as Vec3, zAxis: [0, 0, 1] as Vec3, xAxis: [1, 0, 0] as Vec3 });
    draft.mates.push({
      id: 'swing', name: 'Swing', kind, motion: null, limits, metadata: {},
      // The axis is 100 mm from each component's origin, between them.
      ends: [{ instanceId: 'Controller', portId: null, frame: frame(-100) }, { instanceId: 'Motor', portId: null, frame: frame(100) }],
    });
  });
}

describe('ports on named faces', () => {
  it('follow their face when the part is resized', () => {
    const part = motor(), port = part.ports[0];
    expect(portFrame(part, port)!.originMm).toEqual([20, 20, 30]);
    const taller = setExtrusionDepth(part, extrusionOf(part)!.id, 55);
    expect(portFrame(taller, taller.ports[0])).toMatchObject({ originMm: [20, 20, 55], zAxis: [0, 0, 1] });
  });

  it('keeps the saved frame for a port with no face, and nothing for one never placed', () => {
    const part = motor();
    expect(portFrame(part, { ...part.ports[0], face: null })).toEqual(part.ports[0].frame);
    expect(portFrame(part, { ...part.ports[0], frame: null })).toBeNull();
  });

  describe('against the geometry kernel', () => {
    let kernel: OcctKernel;
    beforeAll(async () => { kernel = await OcctKernel.init(); });

    it('finds the plane and outward normal of every cap and wall', () => {
      const part = plate('Block', [50, 20, 8]);
      const solid = evaluatePart(kernel, kernelPart(part)).solid!;
      const flat = solid.faces.filter(face => face.surface === 'plane');
      expect(flat).toHaveLength(6);
      for (const face of flat) {
        const plane = facePlane(part, face.ref)!;
        const normal = new Vector3(...face.normal!);
        expect(new Vector3(...plane.normal).distanceTo(normal), face.ref.face).toBeLessThan(1e-6);
        expect(new Vector3(...face.center).sub(new Vector3(...plane.point)).dot(normal), face.ref.face).toBeCloseTo(0, 6);
      }
    });
  });
});

describe('connectors on library parts', () => {
  it('go on a side of a stacked solid, and stay there', () => {
    const part = libraryPartDocument('motor-nema17-17hs19-2004s1');
    const places = placesOn(part, null);
    expect(places.map(place => place.label)).toEqual(['Top side', 'Bottom side', 'Front side', 'Back side', 'Right side', 'Left side']);
    const back = places.find(place => place.label === 'Back side')!;
    const port = { id: 'p', name: 'Phases', kind: 'electrical' as const, pins: ['A+', 'A-'], face: null, frame: frameOnFace(back, [0, -10]), metadata: {} };
    const wiredPart = editDocument(part, draft => { draft.ports = [port]; });
    expect(portFrame(wiredPart, wiredPart.ports[0])).toEqual(port.frame);
  });
});

describe('nets', () => {
  it('guesses what a pin carries from its label', () => {
    expect(['GND', 'V-', 'PGND'].map(signalOf)).toEqual(['ground', 'ground', 'ground']);
    expect(['V+', '5V', '3V3', 'VCC', 'M+', 'A-'].map(signalOf)).toEqual(['power', 'power', 'power', 'power', 'power', 'power']);
    expect(['SDA', 'TX', 'CANH'].map(signalOf)).toEqual(['data', 'data', 'data']);
    expect(['PWM', 'A', 'DIR', 'SIG'].map(signalOf)).toEqual(['signal', 'signal', 'signal', 'signal']);
  });

  it('pairs pins by label, then the only other supply or ground pin', () => {
    const port = (pins: string[]) => ({ ...motor().ports[0], pins });
    expect(pairPins(port(['5V', 'GND', 'SIG']), port(['sig', 'GND', 'VCC']))).toEqual(['VCC', 'GND', 'sig']);
    expect(pairPins(port(['A+', 'B+']), port(['V+']))).toEqual([null, null]);
  });

  it('makes one net per connected pair, typed and sized from its labels', () => {
    const { nets } = wired();
    expect(nets.map(net => [net.name, net.signal, net.gaugeAwg])).toEqual([['V+', 'power', 20], ['GND', 'ground', 20], ['PWM', 'signal', 24]]);
    expect(nets[0].pins).toEqual([pin('Motor', 'drive', 'V+'), pin('Controller', 'out', 'V+')]);
  });

  it('extends a net from a pin already on it, one pin per connector', () => {
    const bus = connectPins(wired(), [[pin('Motor', 'drive', 'GND'), pin('Controller', 'aux', 'GND')]]);
    expect(bus.nets).toHaveLength(3);
    expect(bus.nets[1].pins).toHaveLength(3);
    expect(() => connectPins(bus, [[pin('Motor', 'drive', 'GND'), pin('Controller', 'aux', 'TX')]])).toThrow('A net takes one pin from each connector');
    expect(() => connectPins(wired(), [[pin('Motor', 'drive', 'PWM'), pin('Controller', 'out', 'V+')]])).toThrow('Disconnect one first');
    expect(() => connectPins(rig(), [[pin('Controller', 'out', 'GND'), pin('Controller', 'out', 'V+')]])).toThrow('two different connectors');
    // Wiring the same pair again changes nothing.
    expect(connectPins(wired(), [[pin('Controller', 'out', 'PWM'), pin('Motor', 'drive', 'PWM')]]).nets).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'PWM' })]));
  });

  it('groups the wires between two connectors into one run, wired from the first pin', () => {
    const bus = connectPins(wired(), [[pin('Motor', 'drive', 'GND'), pin('Controller', 'aux', 'GND')]]);
    expect(cableRuns(bus).map(run => run.conductors.map(item => item.net.name))).toEqual([['V+', 'GND', 'PWM'], ['GND']]);
  });

  it('loses its wiring with the component, and survives a save', () => {
    let assembly = connectPins(wired(), [[pin('Motor', 'drive', 'GND'), pin('Controller', 'aux', 'GND')]]);
    assembly = setRoute(assembly, cableRuns(assembly)[0].ends, { via: [{ instanceId: 'Motor', atMm: [0, 0, 60] }, { instanceId: 'Controller', atMm: [0, 0, 40] }] });
    const reopened = openDocument(JSON.parse(JSON.stringify(saveDocument(assembly)))).document as AssemblyDocument;
    expect(reopened.nets).toEqual(assembly.nets);
    expect(reopened.routes).toEqual(assembly.routes);
    const removed = removeInstance(assembly, 'Motor');
    // Only the jumper between the controller's two connectors is left.
    expect(removed.nets.map(net => [net.name, net.pins.map(item => item.instanceId)])).toEqual([['GND', ['Controller', 'Controller']]]);
    expect(removed.routes).toEqual([]);
  });

  it('drops a run\'s route with its last wire, and a route with nothing decided', () => {
    let assembly = wired();
    const { ends } = cableRuns(assembly)[0];
    assembly = setRoute(assembly, ends, { lengthMm: 300 });
    expect(assembly.routes).toHaveLength(1);
    expect(setRoute(assembly, ends, { lengthMm: null }).routes).toEqual([]);
    for (const net of assembly.nets) assembly = removeNet(assembly, net.id);
    expect(assembly.routes).toEqual([]);
  });

  it('disconnects only the pins a new part revision no longer has', () => {
    const assembly = wired();
    const changed = editDocument(assembly.parts[0], draft => { draft.ports[0].pins = ['V+', 'GND']; draft.versionId = 'v2'; draft.revision += 1; });
    const updated = updateComponent(assembly, 'Motor', changed);
    expect(updated.nets.map(net => net.name)).toEqual(['V+', 'GND']);
    expect(updated.nets.every(net => net.pins.length === 2)).toBe(true);
  });

  it('drops a route with the connector a new revision removed', () => {
    const routed = setRoute(wired(), cableRuns(wired())[0].ends, { lengthMm: 500 });
    const changed = editDocument(routed.parts[0], draft => { draft.ports = []; draft.versionId = 'v2'; draft.revision += 1; });
    const updated = updateComponent(routed, 'Motor', changed);
    expect(updated.nets).toEqual([]);
    expect(updated.routes).toEqual([]);
  });
});

describe('bend radius', () => {
  const corner = (leg: number) => [new Vector3(0, 0, 0), new Vector3(leg, 0, 0), new Vector3(leg, leg, 0)];

  it('is the largest arc that fits the segments beside a corner', () => {
    expect(bendRadii(corner(40))[1]).toBeCloseTo(40);
    // Two corners share the segment between them.
    const path = [...corner(40), new Vector3(0, 40, 0)];
    expect(bendRadii(path)[1]).toBeCloseTo(20);
    expect(bendRadii([new Vector3(0, 0, 0), new Vector3(10, 0, 0), new Vector3(0, 0, 0)])[1]).toBe(0);
    expect(bendRadii([new Vector3(0, 0, 0), new Vector3(10, 0, 0), new Vector3(20, 0, 0)])[1]).toBe(Infinity);
  });

  it('rounds the drawn corner without moving the ends', () => {
    const drawn = filletPath([[0, 0, 0], [40, 0, 0], [40, 40, 0]], 10);
    expect(drawn[0]).toEqual([0, 0, 0]);
    expect(drawn.at(-1)).toEqual([40, 40, 0]);
    expect(drawn).toContainEqual([30, 0, 0]);
    expect(drawn).toContainEqual([40, 10, 0]);
    expect(drawn).not.toContainEqual([40, 0, 0]);
  });
});

describe('routes', () => {
  it('leave each connector straight and cut wire for the path plus an allowance', () => {
    const [result] = check(wired());
    // Both connectors face up: out, across and back down.
    expect(result.points.map(point => point.atMm)).toEqual([[20, 20, 30], [20, 20, expect.any(Number)], [30, 20, expect.any(Number)], [30, 20, 10]]);
    expect(result.automatic).toBe(true);
    expect(result.cutMm).toBeGreaterThanOrEqual(result.requiredMm);
    expect(result.cutMm! % 5).toBe(0);
    expect(result.joints).toEqual([]);
    expect(problems(result)).toEqual([]);
    expect(result.bend.basis).toBe('estimate');
    expect(result.bend.tightestMm).toBeGreaterThan(result.bend.requiredMm);
  });

  it('say which connector has no position', () => {
    const loose = plate('Sensor', [10, 10, 5], [{ id: 'lead', name: 'Lead', pins: ['PWM'] }]);
    const assembly = connectPins(assemblyOf([motor(), [0, 0, 0]], [loose, [80, 0, 0]]), [[pin('Motor', 'drive', 'PWM'), pin('Sensor', 'lead', 'PWM')]]);
    const [result] = check(assembly);
    expect(result.cutMm).toBeNull();
    expect(problems(result)).toEqual(['Sensor · Lead has no position on its part. Open Sensor\'s part and place it on a face.']);
    expect(routeLines(assembly, cableRuns(assembly))[0].points).toEqual([]);
  });

  it('pass a joint on its axis and allow for its travel, whatever pose it is saved in', () => {
    const assembly = jointed({ translationMm: null, rotationRad: [-1.5, 1.5] });
    const [result] = check(assembly);
    expect(result.joints).toEqual(['Swing']);
    // The axis is at x = 100 in the controller's coordinates, so x = -100 there.
    expect(result.via).toEqual([expect.objectContaining({ instanceId: 'Controller' })]);
    expect(result.via[0].atMm.slice(0, 2)).toEqual([-100, 0]);
    expect(result.requiredMm).toBeGreaterThanOrEqual(result.lengthMm);
    const turned = driveMates(assembly, { swing: { rz: 1.2 } });
    const [moved] = check(turned);
    expect(moved.via).toEqual(result.via);
    expect(moved.requiredMm).toBeCloseTo(result.requiredMm, 1);
    expect(moved.cutMm).toBe(result.cutMm);
  });

  it('leave room to bend where a joint will flex the wire', () => {
    const [fixed] = check(wired()), [flexing] = check(jointed({ translationMm: [0, 150], rotationRad: null }, 'slider'));
    const stub = (result: RunCheck) => new Vector3(...result.points[1].atMm).distanceTo(new Vector3(...result.points[0].atMm));
    expect(stub(flexing)).toBeGreaterThan(2 * stub(fixed));
  });

  it('go straight across a sliding joint, without dipping to where it is', () => {
    const [result] = check(jointed({ translationMm: [0, 150], rotationRad: null }, 'slider'));
    expect(result.via).toEqual([]);
    expect(result.requiredMm).toBeGreaterThan(result.lengthMm);
  });

  it('leave a hinge axis alone when reaching it is a long way round', () => {
    // A horizontal hinge far below the connectors.
    const low = editDocument(jointed({ translationMm: null, rotationRad: [-0.2, 0.2] }), draft => {
      draft.mates[0].ends.forEach((end, i) => { end.frame = { originMm: [i ? 100 : -100, 0, -200], zAxis: [0, 1, 0], xAxis: [1, 0, 0] }; });
    });
    const [result] = check(low);
    expect(result.joints).toEqual(['Swing']);
    expect(result.via).toEqual([]);
    expect(result.requiredMm).toBeGreaterThan(result.lengthMm);
  });

  it('report a wire too short for the joint travel', () => {
    const assembly = jointed({ translationMm: [0, 150], rotationRad: null }, 'slider');
    const [automatic] = check(assembly);
    expect(automatic.requiredMm).toBeGreaterThan(automatic.lengthMm + 50);
    const short = setRoute(assembly, automatic.run.ends, { lengthMm: Math.ceil(automatic.lengthMm) + 1 });
    const [result] = check(short);
    expect(problems(result)).toContainEqual(expect.stringMatching(/^Too short: a .* wire goes taut before the joints reach the end of their travel\. It needs at least/));
  });

  it('do not sweep a joint held static', () => {
    const assembly = jointed({ translationMm: [0, 150], rotationRad: null }, 'slider');
    const [moving] = check(assembly), [held] = check(setMateMotion(assembly, assembly.mates[0].id, 'static'));
    expect(held.joints).toEqual([]);
    expect(held.requiredMm).toBeCloseTo(held.lengthMm);
    expect(held.requiredMm).toBeLessThan(moving.requiredMm);
  });

  it('check a driven joint without limits over the range it is asked to cover', () => {
    const assembly = jointed(null, 'slider'), [{ id }] = assembly.mates;
    const driven = setMateMotion(assembly, id, 'driven');
    const [unstated] = check(driven);
    const [stated] = check(setMateDrive(driven, id, { rotationRadPerS: null, translationMmPerS: null, rotationRad: null, translationMm: [0, 150] }));
    expect(stated.findings.map(item => item.text)).not.toContainEqual(expect.stringContaining('has no travel limit'));
    expect(stated.requiredMm).toBeGreaterThan(unstated.requiredMm + 50);
  });

  it('warn where a joint turns without limit or slides without one', () => {
    expect(check(jointed(null))[0].findings).toContainEqual({ severity: 'warning', text: expect.stringContaining('Swing turns more than a full revolution') });
    expect(check(jointed(null, 'slider'))[0].findings).toContainEqual({ severity: 'warning', text: expect.stringContaining('Swing has no travel limit') });
  });

  it('report a bend tighter than the datasheet radius that was entered', () => {
    const assembly = wired();
    const [result] = check(setRoute(assembly, cableRuns(assembly)[0].ends, {
      via: [{ instanceId: 'Motor', atMm: [20, 20, 80] }, { instanceId: 'Motor', atMm: [28, 20, 80] }], minBendRadiusMm: 25,
    }));
    expect(result.bend.basis).toBe('datasheet');
    expect(problems(result)).toContainEqual(expect.stringMatching(/radius at waypoint \d\. The minimum here is 25 mm \(your value\)\./));
  });

  it('sizes wire from its gauge', () => {
    expect(wireDiameterMm(24) - 0.8).toBeCloseTo(0.511, 3);
    expect(wireDiameterMm(18) - 0.8).toBeCloseTo(1.024, 3);
  });
});

describe('harness exports', () => {
  const harness = (assembly = wired()) => harnessOf(assembly, check(assembly));

  it('splits a run into one cable per gauge, with connectors numbered in order of use', () => {
    const { connectors, cables } = harness();
    expect(connectors).toEqual([
      { id: 'X1', name: 'Motor · Drive', type: 'JST XH', pins: ['V+', 'GND', 'PWM'] },
      { id: 'X2', name: 'Controller · Motor output', type: null, pins: ['V+', 'GND', 'PWM'] },
    ]);
    expect(cables.map(cable => [cable.id, cable.gaugeAwg, cable.wires.map(wire => wire.color)])).toEqual([['W1', 20, ['RD', 'BK']], ['W2', 24, ['YE']]]);
    expect(cables[0].wires[1]).toMatchObject({ net: 'GND', from: { connector: 'X1', pin: 2 }, to: { connector: 'X2', pin: 2 } });
  });

  it('counts connectors and totals wire', () => {
    const made = harness(), cut = made.cables[0].lengthMm!;
    expect(billOfMaterials(made)).toEqual([
      { item: 'Connector', description: 'JST XH, 3 pins', quantity: 1, unit: 'pcs' },
      { item: 'Connector', description: 'Unspecified connector, 3 pins', quantity: 1, unit: 'pcs' },
      { item: 'Wire', description: '20 AWG red wire', quantity: cut, unit: 'mm' },
      { item: 'Wire', description: '20 AWG black wire', quantity: cut, unit: 'mm' },
      { item: 'Wire', description: '24 AWG yellow wire', quantity: cut, unit: 'mm' },
    ]);
  });

  it('writes CSV that a spreadsheet will not run', () => {
    const base = wired();
    const hostile = updateNet(base, base.nets[2].id, { name: '=HYPERLINK("x")' });
    const csv = bomCsv(harness(hostile));
    expect(csv).toContain('Item,Description,Quantity,Unit\r\nConnector,"JST XH, 3 pins",1,pcs');
    expect(csv).toContain('"\'=HYPERLINK(""x"")"');
    expect(csv).toContain('W1,V+,Motor · Drive pin 1 (V+),Controller · Motor output pin 1 (V+),20,Red,');
  });

  it('puts the clinician note in the files of a worn design', () => {
    const made = harness();
    const plain = parseCsv(bomCsv(made)), worn = parseCsv(bomCsv(made, true));
    expect(worn.slice(0, -1)).toEqual(plain);
    expect(worn.at(-1)!.filter(Boolean)).toEqual([WORN_NOTE]);
    const yaml = wireVizYaml('Rig', made, true);
    expect(yaml.split('\n')).toContain(`# ${WORN_NOTE}`);
    expect(parse(yaml)).toEqual(parse(wireVizYaml('Rig', made)));
  });

  it('writes a WireViz file connecting pin to pin', () => {
    const made = harness(), metres = made.cables[0].lengthMm! / 1000;
    expect(wireVizYaml('Rig', made)).toBe([
      '# Wiring harness of Rig, from MechaFlow CAD.',
      '# Cable lengths are cut lengths in metres. No current or voltage drop has been analyzed.',
      'connectors:',
      '  X1:',
      '    type: "JST XH"',
      '    pinlabels: ["V+", "GND", "PWM"]',
      '    notes: "Motor · Drive"',
      '  X2:',
      '    pinlabels: ["V+", "GND", "PWM"]',
      '    notes: "Controller · Motor output"',
      'cables:',
      '  W1:',
      '    gauge: "20 AWG"',
      `    length: ${metres}`,
      '    colors: ["RD", "BK"]',
      '    wirelabels: ["V+", "GND"]',
      '  W2:',
      '    gauge: "24 AWG"',
      `    length: ${metres}`,
      '    colors: ["YE"]',
      '    wirelabels: ["PWM"]',
      'connections:',
      '  - - X1: [1, 2]',
      '    - W1: [1, 2]',
      '    - X2: [1, 2]',
      '  - - X1: [3]',
      '    - W2: [1]',
      '    - X2: [3]',
      '',
    ].join('\n'));
  });
});

describe('the current of a wire', () => {
  const base = () => connectPins(assemblyOf([plate('A', [60, 40, 10], [{ id: 'out', pins: ['V+', 'GND'], face: 'end' }]), [0, 0, 0]], [plate('B', [60, 40, 10], [{ id: 'out', pins: ['V+', 'GND'], face: 'end' }]), [200, 0, 0]]),
    ['V+', 'GND'].map(pin => [{ instanceId: 'A', portId: 'out', pin }, { instanceId: 'B', portId: 'out', pin }] as [NetPin, NetPin]));

  it('is nothing until it is entered, is kept as entered, and clears when it is emptied', () => {
    const assembly = base();
    expect(assembly.nets[0]).not.toHaveProperty('currentA');
    const entered = updateNet(assembly, assembly.nets[0].id, { currentA: 2.5, insulationC: 200 });
    expect(entered.nets[0]).toMatchObject({ currentA: 2.5, insulationC: 200 });
    expect(entered.nets[1]).not.toHaveProperty('currentA');
    const kept = openDocument(JSON.parse(JSON.stringify(saveDocument(entered))));
    expect(kept.document).toMatchObject({ nets: [{ currentA: 2.5, insulationC: 200 }, {}] });
    const cleared = updateNet(entered, entered.nets[0].id, { currentA: null, insulationC: null });
    expect(cleared.nets[0]).not.toHaveProperty('currentA');
    expect(cleared.nets[0]).not.toHaveProperty('insulationC');
    // Zero is a current: a wire that carries none worth heating, and says so.
    expect(updateNet(assembly, assembly.nets[0].id, { currentA: 0 }).nets[0].currentA).toBe(0);
  });

  it('refuses a current no wire carries', () => {
    const assembly = base();
    for (const currentA of [-1, 1001, Number.NaN, Infinity]) expect(() => updateNet(assembly, assembly.nets[0].id, { currentA })).toThrow(/0 to 1000 amperes/);
  });
});
