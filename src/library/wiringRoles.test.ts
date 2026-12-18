import { describe, expect, it } from 'vitest';
import drawn from '../../tests/fixtures/documents/drawn.mfpart.json';
import earlierArm from '../../tests/fixtures/documents/v225-arm-nodes.mfassembly.json';
import { wiringCoverage } from '../checks/wiringCoverage';
import { newAssembly, referenceTo, type AssemblyDocument, type NetPin, type WiringRole } from '../precision/documents';
import { openDocument, saveDocument } from '../precision/documentFile';
import { chosen, node, placedArm, tree } from '../test/armFixtures';
import { METRIC } from '../units/units';
import { planArmWiring, wireTheArm } from './armWiring';
import { choosePart } from './breakdown';
import { judgeDriver } from './driverCheck';
import { insertItem } from './part';
import { itemFor, sharedView } from './view';
import { componentRoles, roleHolders, rolesFitting, setWiringRole, takenRoles } from './wiringRoles';

/** A design made from no template: a turntable with one stepper, its electronics placed straight from the library. */
const PARTS: [WiringRole, string][] = [
  ['controller', 'controller-arduino-uno-r3'], ['supply', 'supply-meanwell-lrs-150-24'], ['fuse', 'fuse-eaton-atc-10'], ['stop', 'estop-maple-pbs113'],
  ['relay', 'relay-omron-g2r-1-e-dc24'], ['yaw-driver', 'driver-pololu-a4988'], ['yaw-motor', 'motor-nema17-17hs19-2004s1'],
];
const placed = () => PARTS.reduce((assembly, [, itemId]) => insertItem(assembly, itemId), newAssembly('Turntable'));
const at = (assembly: AssemblyDocument, role: WiringRole) => assembly.instances[PARTS.findIndex(([name]) => name === role)]!;
const tagged = () => PARTS.reduce((assembly, [role]) => setWiringRole(assembly, { instanceId: at(assembly, role).id }, role), placed());
const nameOf = (assembly: AssemblyDocument, pin: NetPin) => `${assembly.instances.find(instance => instance.id === pin.instanceId)!.name} ${pin.pin}`;

describe('wiring a design made from no template', () => {
  it('finds nothing to join until the parts have roles, then wires them by the same plan', () => {
    const bare = placed();
    expect(planArmWiring(bare).wires.every(wire => wire.pins.length === 0)).toBe(true);
    const assembly = wireTheArm(tagged());
    const supply = assembly.nets.find(net => net.name === '24 V supply')!;
    expect(supply.pins.map(pin => nameOf(assembly, pin))).toEqual([`${at(assembly, 'supply').name} +V`, `${at(assembly, 'fuse').name} Blade 1`]);
    // Words that belong to no arm: the motor channels are numbered.
    expect(assembly.nets.map(net => net.name)).toEqual(expect.arrayContaining(['Motor 1 A+', 'Motor 1 B-', 'Motor 1 step', 'Motor 1 direction', '24 V switched']));
    expect(assembly.nets.map(net => net.name).filter(name => /yaw|elbow/i.test(name))).toEqual([]);
    const plan = planArmWiring(assembly);
    expect(plan.todo).toBe(0);
    expect(plan.absent).toEqual(expect.arrayContaining(['Motor 2', 'Motor 2 driver', 'Servo']));
  });

  it('runs the electrical checks on what it wired', () => {
    const assembly = wireTheArm(tagged());
    const [coverage] = wiringCoverage.run({ document: assembly, library: sharedView } as unknown as Parameters<typeof wiringCoverage.run>[0]);
    expect(coverage).toMatchObject({ state: 'pass', source: 'The wiring plan, by role' });
    // The driver is compared with the motor and supply the wiring put on it.
    expect(judgeDriver(assembly, at(assembly, 'yaw-driver'), { library: sharedView, units: METRIC })).not.toBeNull();
  });

  it('keeps the roles through saving and opening', () => {
    const assembly = wireTheArm(tagged());
    expect(openDocument(saveDocument(assembly)).document).toEqual(assembly);
  });
});

describe('giving a part a role', () => {
  it('keeps all instances and roles when nodes share a custom part', () => {
    const part = openDocument(drawn).document;
    if (part.kind !== 'part') throw Error('Expected a part fixture.');
    const reference = referenceTo(part);
    const instance = (id: string): AssemblyDocument['instances'][number] => ({ id, name: id, reference, positionMm: [0, 0, 0], rotationRad: [0, 0, 0], grounded: false, metadata: {} });
    const planNode = (id: string, name: string): AssemblyDocument['nodes'][number] => ({ id, parentId: null, kind: 'part', name, role: 'part', fidelity: 'placeholder', fidelitySource: 'user', part: reference, origin: null, metadata: {} });
    const assembly = { ...newAssembly('Shared'), parts: [part], instances: [instance('one'), instance('two')], nodes: [planNode('first', 'First'), planNode('second', 'Second')] };

    const first = setWiringRole(assembly, { nodeId: 'first' }, 'yaw-motor');
    expect(roleHolders(first).get('yaw-motor')!.map(item => item.id)).toEqual(['one', 'two']);
    expect(componentRoles(first).get('one')).toEqual(['yaw-motor']);

    const moved = setWiringRole(first, { instanceId: 'two' }, 'elbow-motor');
    expect(moved.nodes[0].wiringRole).toBeUndefined();
    expect(componentRoles(moved).get('one')).toEqual(['yaw-motor']);
    expect(componentRoles(moved).get('two')).toEqual(['elbow-motor']);
    expect(roleHolders(moved).get('yaw-motor')!.map(item => item.id)).toEqual(['one']);

    const cleared = setWiringRole(moved, { instanceId: 'one' }, null);
    expect(componentRoles(cleared).get('one')).toBeUndefined();
    expect(componentRoles(cleared).get('two')).toEqual(['elbow-motor']);
    expect(roleHolders(cleared).get('elbow-motor')!.map(item => item.id)).toEqual(['two']);

    const taggedSibling = structuredClone(first);
    taggedSibling.instances.find(item => item.id === 'two')!.wiringRole = 'elbow-motor';
    const clearedOwn = setWiringRole(taggedSibling, { instanceId: 'two' }, null);
    expect(clearedOwn.nodes[0].wiringRole).toBeUndefined();
    expect(componentRoles(clearedOwn).get('one')).toEqual(['yaw-motor']);
    expect(componentRoles(clearedOwn).get('two')).toBeUndefined();

    const both = setWiringRole(first, { nodeId: 'second' }, 'elbow-motor');
    expect(roleHolders(both).get('yaw-motor')!.map(item => item.id)).toEqual(['one', 'two']);
    expect(roleHolders(both).get('elbow-motor')!.map(item => item.id)).toEqual(['one', 'two']);
    expect(componentRoles(both).get('one')).toEqual(['yaw-motor', 'elbow-motor']);
  });

  it('gives a role to one part at a time, and says who had it', () => {
    const two = insertItem(tagged(), 'motor-nema17-17hs19-2004s1');
    const spare = two.instances.at(-1)!, motor = at(two, 'yaw-motor');
    expect(takenRoles(two, { instanceId: spare.id }).get('yaw-motor')).toEqual({ placed: [motor.name], planned: [] });
    const moved = setWiringRole(two, { instanceId: spare.id }, 'yaw-motor');
    expect(roleHolders(moved).get('yaw-motor')!.map(item => item.id)).toEqual([spare.id]);
    expect(componentRoles(moved).has(motor.id)).toBe(false);
    expect(componentRoles(setWiringRole(moved, { instanceId: spare.id }, null)).has(spare.id)).toBe(false);
  });

  it('tags the arm template’s nodes with the roles the arm was wired by', () => {
    const byRole = Object.fromEntries(tree().nodes.filter(item => item.wiringRole).map(item => [item.name, item.wiringRole]));
    expect(byRole).toEqual({
      Controller: 'controller', 'Yaw motor driver': 'yaw-driver', 'Elbow motor driver': 'elbow-driver', 'Power supply': 'supply', 'Servo converter': 'converter',
      'Motor rail fuse': 'fuse', 'Emergency stop': 'stop', 'Motor power relay': 'relay', 'Yaw end stop': 'yaw-end-stop', 'Elbow end stop': 'elbow-end-stop',
      'Base yaw motor': 'yaw-motor', 'Shoulder motor': 'yaw-motor', 'Elbow motor': 'elbow-motor', 'Gripper actuator': 'servo',
    });
  });

  it('takes the arm’s base motor before its shoulder motor, in whichever order they were placed', () => {
    const start = placedArm();
    const both = choosePart(start, node(start, 'Base yaw motor').id, chosen['Shoulder motor']!);
    expect(roleHolders(both).get('yaw-motor')!.map(item => item.name)).toEqual(['Base yaw motor', 'Shoulder motor']);
  });

  it('keeps a role given to a node’s component on the node, so another library part for the node keeps it', () => {
    const start = placedArm();
    const spare = insertItem(start, chosen['Elbow motor']!);
    const own = spare.instances.at(-1)!;
    const moved = setWiringRole(spare, { instanceId: own.id }, 'elbow-motor');
    expect(node(moved, 'Elbow motor').wiringRole).toBeUndefined();
    expect(roleHolders(moved).get('elbow-motor')!.map(item => item.id)).toEqual([own.id]);

    const back = setWiringRole(moved, { nodeId: node(moved, 'Elbow motor').id }, 'elbow-motor');
    expect(node(back, 'Elbow motor').wiringRole).toBe('elbow-motor');
    expect(back.instances.find(item => item.id === own.id)).not.toHaveProperty('wiringRole');
    const swapped = choosePart(back, node(back, 'Elbow motor').id, 'motor-nema23-23hs22-2804s');
    expect(roleHolders(swapped).get('elbow-motor')!.map(item => item.name)).toEqual(['Elbow motor']);
  });

  it('lists first the roles a library part is made for', () => {
    const fitting = (itemId: string) => {
      const assembly = insertItem(newAssembly(), itemId);
      return rolesFitting(itemFor(assembly.parts[0]!), assembly.parts[0]!.ports);
    };
    expect(fitting('driver-pololu-a4988')).toEqual(['yaw-driver', 'elbow-driver']);
    expect(fitting('motor-nema17-17hs19-2004s1')).toEqual(['yaw-motor', 'elbow-motor']);
    expect(fitting('servo-mg996r')).toEqual(['servo']);
  });

  it('refuses a part that is not in the design', () => {
    expect(() => setWiringRole(newAssembly(), { instanceId: 'gone' }, 'servo')).toThrow(/no longer in this design/);
  });
});

describe('an arm saved before parts carried roles', () => {
  it('opens with its nodes tagged by the keys the wiring used to read', () => {
    const document = openDocument(earlierArm).document as AssemblyDocument;
    const roles = (nodes: AssemblyDocument['nodes']) => Object.fromEntries(nodes.flatMap(item => item.wiringRole ? [[item.name, item.wiringRole]] : []));
    expect(roles(document.nodes)).toEqual({ 'Base yaw motor': 'yaw-motor', Controller: 'controller' });
    const proposed = document.proposals.flatMap(item => item.changes).flatMap(change => change.collection === 'nodes' && change.after ? [change.after] : []);
    expect(proposed).toEqual(document.nodes);
  });

  it('refuses a role the plan does not have', () => {
    const file = structuredClone(saveDocument(openDocument(earlierArm).document));
    (file.document as AssemblyDocument).nodes.at(-1)!.wiringRole = 'flux-capacitor' as WiringRole;
    expect(() => openDocument(file)).toThrow();
  });
});
