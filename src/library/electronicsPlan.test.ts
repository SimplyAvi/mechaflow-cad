import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { askedFields, buildBrief, entryText, findDomain, findKind, readStatement } from '../intent/brief';
import { newAssembly, newPart, resolvePart, type AssemblyDocument } from '../precision/documents';
import { addMate } from '../precision/mates';
import { massRollUp, plannedParts } from '../precision/massProperties';
import { acceptProposals } from '../precision/proposals';
import { acceptableIds, builtTree, proposeSystemTree } from '../precision/systemTree';
import { insertComponent } from '../precision/placeSources';
import { systemTemplates } from '../precision/systemTemplates';
import { armPlanCounts, armPlanParts, armPlanSize, spoken } from '../../e2e/video/plan';
import { planSize } from '../precision/DesignTree';
import { choosePart, partsFitting, templateItemOf, unfilledNodes } from './breakdown';
import { itemById } from './catalog';
import { outlineOf } from './outline';

const brief = () => {
  const statement = 'Industrial pick and place robot arm, 5 lb payload, 0.5 m reach';
  const reading = readStatement(statement);
  const entries = Object.fromEntries(askedFields(findKind(findDomain('arm'), 'industrial'), reading).map(field =>
    [field, { text: entryText(reading.values[field]), unit: reading.values[field]?.unit ?? null }]));
  return buildBrief({ statement, domain: { id: 'arm', chosen: false }, kind: { id: 'industrial', chosen: true }, entries });
};
const tree = (): AssemblyDocument => {
  const proposed = proposeSystemTree({ ...newAssembly('Arm'), brief: brief() });
  return acceptProposals(proposed, acceptableIds(proposed));
};
const node = (assembly: AssemblyDocument, name: string) => assembly.nodes.find(entry => entry.name === name)!;

/** The electrical group of the version 2 arm, with the kind of standard part each node is, or null for one that is made. */
const electrical: [string, string | null][] = [
  ['Electronics plate', null],
  ['Controller', 'controller-board'],
  ['Yaw motor driver', 'stepper-driver'],
  ['Elbow motor driver', 'stepper-driver'],
  ['Power supply', 'power-supply'],
  ['Servo converter', 'dc-dc-converter'],
  ['Motor rail fuse', 'fuse'],
  ['Emergency stop', 'emergency-stop'],
  ['Motor power relay', 'relay'],
  ['Yaw end stop', 'limit-switch'],
  ['Elbow end stop', 'limit-switch'],
  ['Cable harness', null],
];
/** What each is filled with in the film's arm. */
const chosen: Record<string, string> = {
  Controller: 'controller-arduino-uno-r3',
  'Yaw motor driver': 'driver-pololu-a4988',
  'Elbow motor driver': 'driver-pololu-drv8825',
  'Power supply': 'supply-meanwell-lrs-150-24',
  'Servo converter': 'converter-pololu-d36v50f6',
  'Motor rail fuse': 'fuse-eaton-atc-10',
  'Emergency stop': 'estop-maple-pbs113',
  'Motor power relay': 'relay-omron-g2r-1-e-dc24',
  'Yaw end stop': 'limit-switch-omron-ss-5gl-f',
  'Elbow end stop': 'limit-switch-omron-ss-5gl-f',
};

describe('the arm template, version 3: electronics in the plan', () => {
  it('lists the version 3 electrical group, each node marked standard or made', () => {
    const assembly = tree();
    expect(assembly.nodes.filter(entry => entry.origin?.nodeKey.startsWith('electrical/')).map(entry => [entry.name, templateItemOf(entry)])).toEqual(electrical);
    expect(systemTemplates.templates.find(template => template.id === 'arm-industrial')!.version).toBe(3);
    expect(node(assembly, 'Electrical').origin).toMatchObject({ templateId: 'arm-industrial', templateVersion: 3 });
  });

  it('has a library part for every standard kind, with a picture, an envelope, and its mass or the plain fact that none is published', () => {
    const kinds = new Set(electrical.flatMap(([, kind]) => kind ?? []));
    expect(kinds.size).toBe(8);
    for (const kind of kinds) {
      expect(partsFitting(kind).length, kind).toBeGreaterThan(0);
      expect(systemTemplates.standardItems[kind], kind).toBeTruthy();
    }
    for (const id of Object.values(chosen)) {
      const item = itemById(id)!;
      expect(outlineOf(item).slabs.length, `${id} has a picture`).toBeGreaterThan(0);
      expect(item.geometry, id).toBeTruthy();
      // A mass is a published figure with its source; where the maker gives none the library says so and records none.
      if (item.mass) expect(item.mass.sourceId, id).toBeTruthy();
    }
  });

  it('fills each standard node with a library part, placed under the node name with its mass where one is published', () => {
    let assembly = tree();
    expect(unfilledNodes(assembly).map(entry => entry.name)).toEqual(expect.arrayContaining(Object.keys(chosen)));
    for (const [name, itemId] of Object.entries(chosen)) assembly = choosePart(assembly, node(assembly, name).id, itemId);
    expect(assembly.instances.map(instance => instance.name).sort()).toEqual(Object.keys(chosen).sort());
    const rolled = massRollUp(assembly);
    // The emergency stop and the fuse have no published mass, so the total names them and leaves them out, never guessing.
    expect(rolled.unpublished.sort()).toEqual(['Emergency stop', 'Motor rail fuse']);
    expect(rolled.plan).toMatchObject({ planned: plannedParts(assembly).length, counted: 8 });
    expect(rolled.massKg * 1000).toBeCloseTo(25 + 1.3 + 1.6 + 420 + 7 + 17 + 1.6 + 1.6, 6);
    for (const placed of assembly.instances) expect(resolvePart(assembly, placed.reference).source).toMatchObject({ kind: 'library', itemId: chosen[placed.name] });
  });

  it('carries the parts on the plate: each is fastened to it at a place of its own along the plate', () => {
    // The plate is any custom block here, placed first so it is the grounded one; the film models its own.
    const block = newPart('Electronics plate'), box = `${block.id}-box`;
    block.features = [{ id: box, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size: [200, 120, 6] }, metadata: {} }];
    block.body = { id: `${block.id}-body`, featureId: box, color: '#356caa' };
    const placed = insertComponent(tree(), block);
    let assembly = placed.assembly;
    for (const [name, itemId] of Object.entries(chosen)) assembly = choosePart(assembly, node(assembly, name).id, itemId);
    const plate = assembly.instances.find(instance => instance.id === placed.instanceId)!;
    const rest = assembly.instances.filter(instance => instance.id !== plate.id);
    rest.forEach((instance, i) => {
      assembly = addMate(assembly, {
        kind: 'fastened', axis: 'Z', limits: null, offsetMm: [-90 + i * 20, 0, 0],
        base: { instanceId: plate.id, anchorId: '+Z' }, moving: { instanceId: instance.id, anchorId: '-Z' },
      }).assembly;
    });
    const xs = assembly.instances.filter(instance => instance.id !== plate.id).map(instance => Math.round(instance.positionMm[0]!));
    expect(new Set(xs).size).toBe(xs.length);
    expect(assembly.mates).toHaveLength(rest.length);
    expect(builtTree(assembly).filter(entry => entry.item !== null && entry.node.name in chosen)).toHaveLength(Object.keys(chosen).length);
  });
});

describe('how many parts the plan has', () => {
  const planned = () => plannedParts(tree()).length;
  /** A number said in words before "planned parts", longest first so "twenty three" is not read as "three". */
  const counts = new RegExp(`\\b(${Array.from({ length: 100 }, (_, n) => spoken(n)).sort((a, b) => b.length - a.length).join('|')}) planned parts\\b`, 'g');

  it('is said in the Plan tab as the parts planned, how many are standard and how many are made', () => {
    expect(planSize(builtTree(tree()))).toBe('36 planned parts: 20 standard, 16 to make.');
  });

  it('is the same wherever the walkthrough says it: the template, the plan, and the narration of every episode that states it', () => {
    expect(planned()).toBe(armPlanSize());
    const script = JSON.parse(readFileSync(resolve(process.cwd(), 'e2e/video/script.json'), 'utf8')) as Record<string, { steps: { id: string; narration: string; expected: string }[] }>;
    const statements = Object.entries(script).flatMap(([episode, value]) => episode === 'inserts' ? [] : value.steps.flatMap(step => {
      const said = [...step.narration.matchAll(counts)].map(match => ['narration', match[1]!]);
      const shown = [...step.expected.matchAll(/(\d+) planned parts/g)].map(match => ['expected', match[1]!]);
      return [...said, ...shown].map(([where, count]) => ({ episode, step: step.id, where, count }));
    }));
    expect(statements.length).toBeGreaterThan(0);
    for (const statement of statements) {
      expect(statement.count, `${statement.episode} ${statement.step} ${statement.where}`).toBe(statement.where === 'narration' ? spoken(armPlanSize()) : String(armPlanSize()));
    }
    // Episode 1 states it, and so does the episode that counts parts against it.
    expect(statements.some(statement => statement.episode === 'design')).toBe(true);
    expect(statements.some(statement => statement.episode === 'prove')).toBe(true);
  });

  it('is split the way the Plan tab splits it, and the plan glance in episode 1 says that split and names the groups it shows', () => {
    const { standard, made } = armPlanCounts();
    expect(`${armPlanSize()} planned parts: ${standard} standard, ${made} to make.`).toBe(planSize(builtTree(tree())));
    expect(standard + made).toBe(armPlanSize());
    const glance = (JSON.parse(readFileSync(resolve(process.cwd(), 'e2e/video/script.json'), 'utf8')) as Record<string, { steps: { id: string; narration: string; expected: string }[] }>)
      .design!.steps.find(step => step.id === 'S05b')!;
    expect(glance.narration).toContain(`${spoken(standard)} of them standard parts to buy and ${spoken(made)} to make`);
    expect(glance.expected).toContain(`${armPlanSize()} planned parts: ${standard} standard, ${made} to make`);
    // The glance names what each group has, as the plan lists it: every part it names is in the template's group, and the other way round.
    const said = (name: string) => glance.narration.toLowerCase().includes(name.toLowerCase());
    const groupOf = (group: string) => armPlanParts().filter(part => part.group === group).map(part => part.name);
    expect(groupOf('Wrist')).toEqual(['Wrist housing', 'Wrist pitch actuator', 'Wrist roll actuator', 'Tool flange']);
    expect(groupOf('Gripper')).toEqual(['Gripper body', 'Gripper actuator', 'Drive pinion', 'Drive bearing', 'Left jaw', 'Right jaw', 'Left pad', 'Right pad']);
    expect(groupOf('Electrical')).toEqual(electrical.map(([name]) => name));
    for (const word of ['wrist', 'housing', 'two actuators', 'tool flange', 'gripper', 'body', 'finger drive', 'servo', 'pinion', 'bearing', 'two jaws', 'two pads',
      'controller', 'two motor drivers', 'supply', 'converter', 'fuse', 'stop', 'relay', 'two end stops', 'plate', 'cable harness']) expect(said(word), word).toBe(true);
  });
});
