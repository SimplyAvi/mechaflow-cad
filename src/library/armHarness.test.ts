// @vitest-environment node
/* The whole arm wired and run through its links, on the real geometry kernel (plan task ELE2): the electronics on
 * their plate, the motors and the servo, and the harness between them across two joints. Every pin that matters is
 * wired or left alone with a reason, the bill lists every wire and connector, the cable through the upper arm link
 * and the forearm is given a hole sized for its bundle, the flex over both joints is checked and the WireViz file
 * holds the lot. */
import { OcctKernel } from 'occt-wasm';
import { beforeAll, describe, expect, it } from 'vitest';
import { evaluateAssembly } from '../kernel/assembly';
import { evaluatePart } from '../kernel/evaluate';
import { kernelPart } from '../kernel/types';
import { type AssemblyDocument, type PartDocument, type RouteWaypoint } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import { acceptProposal, pendingProposals } from '../precision/proposals';
import { addMate, poseMatrix } from '../precision/mates';
import { Vector3 } from 'three';
import type { Rebuilt } from '../precision/partSolid';
import { billOfMaterials, bomCsv, harnessBill, harnessOf, wireVizYaml } from '../precision/harness';
import { checkHarness, routePath } from '../precision/routing';
import { componentBounds } from '../precision/useAssembly';
import { insertComponent } from '../precision/placeSources';
import { heatOfCable } from '../precision/wireHeat';
import { checkWires, wireStanding, type BlockedCrossing } from '../precision/wireFit';
import { proposePassage, type PassageContext } from '../precision/wirePassage';
import { cableRuns, setRoute } from '../precision/wiring';
import { chosen, node, placedArm } from '../test/armFixtures';
import { plate } from '../test/wiringFixtures';
import { choosePart } from './breakdown';
import { pinCoverage, wireTheArm } from './armWiring';

let kernel: OcctKernel;
beforeAll(async () => { kernel = await OcctKernel.init(); });
const rebuilt: Rebuilt = part => {
  const { solid } = evaluatePart(kernel, kernelPart(part));
  return solid ? { solid, revision: part.versionId } : null;
};
const wireKernel = { evaluateAssembly: async (...args: Parameters<typeof evaluateAssembly> extends [unknown, ...infer Rest] ? Rest : never) => evaluateAssembly(kernel, ...args) };
const context: PassageContext = { evaluate: async part => evaluatePart(kernel, kernelPart(part)), wires: { kernel: wireKernel, rebuilt } };

/** A block with real features, so a hole can be made in it. */
const block = (name: string, size: [number, number, number]): PartDocument => plate(name, size);
const idOf = (assembly: AssemblyDocument, name: string) => assembly.instances.find(instance => instance.name === name)!.id;

/** Where each part of the plate sits, from its middle. The plate is 260 by 150 and the parts keep clear of each other. */
const layout: Record<string, [number, number]> = {
  'Power supply': [-60, -30], Controller: [60, -45], 'Yaw motor driver': [60, 5], 'Elbow motor driver': [90, 5], 'Servo converter': [120, 5],
  'Motor power relay': [-100, 45], 'Motor rail fuse': [-60, 45], 'Yaw end stop': [-20, 45], 'Elbow end stop': [10, 45], 'Emergency stop': [100, 45],
  'Shoulder motor': [-100, -30],
};

/** The arm: the electronics on a plate, the upper arm link 56 mm above it on a yaw joint through its middle, the forearm end to end with it on an elbow
 * joint, the elbow motor on the upper arm over its driver and the gripper servo on the forearm's end. */
function arm(): AssemblyDocument {
  let assembly = placedArm(['Elbow motor', 'Gripper actuator']);
  // The plate is placed first, so it is the one that is held.
  const plate = insertComponent(assembly, block('Electronics plate', [260, 150, 6]));
  assembly = plate.assembly;
  const mate = (input: Parameters<typeof addMate>[1]) => { assembly = addMate(assembly, input).assembly; };
  for (const [name, [x, y]] of Object.entries(layout)) {
    mate({ kind: 'fastened', axis: 'Z', limits: null, offsetMm: [x, y, 0], base: { instanceId: plate.instanceId, anchorId: '+Z' }, moving: { instanceId: idOf(assembly, name), anchorId: '-Z' } });
  }
  const upper = insertComponent(assembly, block('Upper arm link', [200, 40, 20]));
  assembly = upper.assembly;
  mate({ kind: 'revolute', axis: 'Z', limits: { translationMm: null, rotationRad: [-Math.PI / 2, Math.PI / 2] }, motion: 'driven', offsetMm: [100, 5, 60], base: { instanceId: plate.instanceId, anchorId: '+Z' }, moving: { instanceId: upper.instanceId, anchorId: 'center' } });
  const fore = insertComponent(assembly, block('Forearm link', [160, 30, 16]));
  assembly = fore.assembly;
  mate({ kind: 'revolute', axis: 'Z', limits: { translationMm: null, rotationRad: [-Math.PI / 2, Math.PI / 2] }, motion: 'driven', base: { instanceId: upper.instanceId, anchorId: '+X' }, moving: { instanceId: fore.instanceId, anchorId: '-X' } });
  for (const name of ['Elbow motor', 'Gripper actuator']) assembly = choosePart(assembly, node(assembly, name).id, chosen[name]!);
  mate({ kind: 'fastened', axis: 'Z', limits: null, offsetMm: [-10, 0, 0], base: { instanceId: upper.instanceId, anchorId: '+Z' }, moving: { instanceId: idOf(assembly, 'Elbow motor'), anchorId: '-Z' } });
  mate({ kind: 'fastened', axis: 'Z', limits: null, offsetMm: [10, 0, 0], base: { instanceId: fore.instanceId, anchorId: '+Z' }, moving: { instanceId: idOf(assembly, 'Gripper actuator'), anchorId: '-Z' } });
  return wireTheArm(assembly);
}

/** A waypoint at a place in the world, as it is kept: in one component's own coordinates. */
const at = (assembly: AssemblyDocument, name: string, world: Vec3): RouteWaypoint => {
  const instance = assembly.instances.find(item => item.name === name)!;
  const local = new Vector3(...world).applyMatrix4(poseMatrix(instance).invert());
  return { instanceId: instance.id, atMm: [Math.round(local.x * 100) / 100, Math.round(local.y * 100) / 100, Math.round(local.z * 100) / 100] };
};
/** A place measured from the plate's corner, in the world. */
const onPlate = (assembly: AssemblyDocument, [x, y, z]: Vec3): Vec3 => {
  const { min } = componentBounds(assembly, idOf(assembly, 'Electronics plate'));
  return [min.x + x, min.y + y, min.z + z];
};
const runBetween = (assembly: AssemblyDocument, from: string, to: string) => {
  const ids = [from, to].map(name => idOf(assembly, name));
  return cableRuns(assembly).find(run => ids.every(id => run.ends.some(end => end.instanceId === id)))!;
};

/** The cables to the elbow motor and the servo as a person routes them: the motor's straight up through the thickness of the upper arm
 * link from its driver, the servo's under both links and then up through the forearm to the servo that sits on it. */
function routed(assembly: AssemblyDocument): AssemblyDocument {
  const motor = runBetween(assembly, 'Elbow motor driver', 'Elbow motor');
  const servo = runBetween(assembly, 'Servo converter', 'Gripper actuator');
  const signal = runBetween(assembly, 'Controller', 'Gripper actuator');
  /** Where the cable has left the servo's lead: it comes up from under the forearm to there, so it meets the forearm square. */
  const underStub = (run: typeof servo, depth: number): Vec3 => {
    const servoAt = run.ends.findIndex(end => end.instanceId === idOf(assembly, 'Gripper actuator'));
    const path = routePath(assembly, run).points;
    const point = servoAt === 1 ? path.at(-2)! : path[1]!;
    const world = new Vector3(...point.atMm).applyMatrix4(poseMatrix(assembly.instances.find(item => item.id === point.instanceId)!));
    return [world.x, world.y, onPlate(assembly, [0, 0, depth])[2]];
  };
  const plateAt = (x: number, y: number, z: number) => onPlate(assembly, [x, y, z]);
  let next = setRoute(assembly, motor.ends, { via: [] });
  // Each comes up through the forearm to its own place at the servo's lead.
  for (const run of [servo, signal]) next = setRoute(next, run.ends, { via: [at(next, 'Electronics plate', plateAt(250, 80, 30)), at(next, 'Forearm link', underStub(run, 30))] });
  return next;
}

const length = (value: number) => `${value} mm`;

describe('the whole arm wired', () => {
  it('has every pin that matters connected or left alone with a reason', () => {
    const assembly = arm();
    expect(pinCoverage(assembly).filter(row => row.state === 'open')).toEqual([]);
    expect(pinCoverage(assembly).filter(row => row.state === 'wired').length).toBeGreaterThan(50);
  });

  it('has a current on every wire, so heat can be estimated through the links, and none runs over what its table allows', () => {
    const assembly = arm();
    for (const run of cableRuns(assembly)) {
      const heat = heatOfCable(run);
      const where = run.conductors.map(item => item.net.name).join(', ');
      expect(heat.wires.filter(wire => wire.state === 'unknown'), where).toEqual([]);
      expect(heat.wires.filter(wire => wire.state === 'known' && wire.overRating), where).toEqual([]);
    }
    // The motor cable to the elbow carries four wires at the motor's rated 2 A.
    const motor = runBetween(assembly, 'Elbow motor driver', 'Elbow motor');
    expect(motor.conductors).toHaveLength(4);
    expect(heatOfCable(motor).wires.every(wire => wire.state === 'known' && wire.load.currentA === 2)).toBe(true);
  });

  it('checks the flex of the servo\u2019s cables over both joints and the elbow motor\u2019s over the yaw joint only', () => {
    const assembly = arm();
    const checks = checkHarness(assembly, cableRuns(assembly), length);
    const through = (name: string) => checks.filter(check => check.names.some(entry => entry.startsWith(`${name} \u00b7`)));
    const servo = through('Gripper actuator');
    expect(servo.length).toBeGreaterThanOrEqual(2);
    for (const check of servo) expect(check.joints, check.names.join(' to ')).toEqual(expect.arrayContaining(['Revolute 1', 'Revolute 2']));
    expect(through('Elbow motor').length).toBeGreaterThanOrEqual(1);
    for (const check of through('Elbow motor')) expect(check.joints).toEqual(['Revolute 1']);
    // Nothing between two parts of the plate flexes.
    const moving = ['Gripper actuator', 'Elbow motor'];
    for (const check of checks.filter(item => !item.names.some(entry => moving.some(name => entry.startsWith(`${name} \u00b7`))))) expect(check.joints, check.names.join(' to ')).toEqual([]);
    // The cut is long enough for the longest path, wherever the joints are.
    for (const check of [...servo, ...through('Elbow motor')]) expect(check.cutMm! + 1e-6).toBeGreaterThanOrEqual(check.requiredMm);
  });

  it('puts the cable through the upper arm link and the forearm and offers each a hole sized for its bundle', async () => {
    let assembly = routed(arm());
    let result = await checkWires(wireKernel, assembly, rebuilt);
    expect(result.unbuilt).toEqual([]);
    expect(wireStanding(assembly, result)).toBe('fail');
    // The cables between the boards cross the plate and each other's boards, as straight runs do: it is the links that are asked about here.
    const links = ['Upper arm link', 'Forearm link'];
    const blockedIn = (found: typeof result) => found.runs.flatMap(run => run.crossings.map(crossing => ({ run, crossing })))
      .filter((item): item is { run: typeof item.run; crossing: BlockedCrossing } => item.crossing.kind === 'blocked' && links.includes(item.crossing.partName));
    expect([...new Set(blockedIn(result).map(item => item.crossing.partName))].sort()).toEqual(['Forearm link', 'Upper arm link']);
    // Each place is offered a hole as wide as its bundle needs, with the room the opening must have; the cables are checked again after each is accepted.
    const proposedFor = new Set<string>();
    for (let round = 0; round < 6 && blockedIn(result).length; round++) {
      const place = blockedIn(result)[0]!;
      const proposed = await proposePassage(assembly, result, place.crossing.id, 'hole', context);
      const proposal = pendingProposals(proposed).at(-1)!;
      const revised = proposal.changes.find(item => item.collection === 'parts')!.after as PartDocument;
      const hole = revised.features.filter(item => item.kind === 'hole' && item.metadata.wirePassage).at(-1);
      expect(hole, place.crossing.partName).toBeTruthy();
      const diameter = (hole as Extract<typeof hole, { kind: 'hole' }>).diameterMm;
      expect(diameter).toBeGreaterThanOrEqual(place.run.bundleMm + 0.2 - 1e-6);
      expect(diameter, 'sized from the bundle, not wider than it needs').toBeLessThan(place.run.bundleMm + 1);
      proposedFor.add(place.crossing.partName);
      assembly = acceptProposal(proposed, proposal.id);
      result = await checkWires(wireKernel, assembly, rebuilt);
    }
    expect([...proposedFor].sort()).toEqual(['Forearm link', 'Upper arm link']);
    // With both holes in, the cable passes through them.
    const again = result;
    expect(blockedIn(again)).toEqual([]);
    expect([...new Set(again.runs.flatMap(run => run.crossings).filter(item => item.kind === 'opening').map(item => item.partName))].sort()).toEqual(expect.arrayContaining(['Forearm link', 'Upper arm link']));
  }, 120_000);
});

describe('the harness as things to buy and cut', () => {
  it('lists every connector and every wire, in the bill and the CSV and the WireViz file', () => {
    const assembly = arm();
    const checks = checkHarness(assembly, cableRuns(assembly), length);
    const harness = harnessOf(assembly, checks);
    const wires = assembly.nets.reduce((sum, net) => sum + net.pins.length - 1, 0);
    expect(wires).toBeGreaterThan(40);
    expect(harness.cables.reduce((sum, cable) => sum + cable.wires.length, 0)).toBe(wires);
    // Each connector the nets use is in the harness once, and counted in the bill by its kind.
    const used = new Set(assembly.nets.flatMap(net => net.pins.map(pin => `${pin.instanceId}/${pin.portId}`)));
    expect(harness.connectors).toHaveLength(used.size);
    const lines = billOfMaterials(harness);
    expect(lines.filter(line => line.item === 'Connector').reduce((sum, line) => sum + line.quantity, 0)).toBe(used.size);
    expect(lines.filter(line => line.item === 'Wire').length).toBeGreaterThan(3);
    // The same lines are what Materials and where to buy list.
    expect(harnessBill(assembly).lines).toEqual(lines);
    // One CSV row and one WireViz wire label for every wire, and every connector's number.
    const csv = bomCsv(harness).split('\r\n');
    const rows = csv.slice(csv.indexOf('') + 2).filter(Boolean);
    expect(rows).toHaveLength(wires);
    const yaml = wireVizYaml('Arm', harness);
    for (const connector of harness.connectors) expect(yaml).toContain(`  ${connector.id}:`);
    for (const cable of harness.cables) {
      expect(yaml).toContain(`  ${cable.id}:`);
      expect(yaml).toContain(`wirelabels: [${cable.wires.map(wire => JSON.stringify(wire.net)).join(', ')}]`);
    }
  });
});
