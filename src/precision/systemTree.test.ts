import { describe, expect, it } from 'vitest';
import data from '../../data/system-templates.json';
import { askedFields, buildBrief, entryText, findDomain, findKind, readStatement } from '../intent/brief';
import { domains } from '../intent/templates';
import { openDocument, saveDocument } from './documentFile';
import { newAssembly, type AssemblyDocument, type DesignBrief } from './documents';
import { acceptProposal, acceptProposals, rejectProposal, reopenProposal } from './proposals';
import {
  acceptableIds, builtTree, chooseDigits, proposedTree, proposeSystemTree, setFidelity, systemTreeProblem, systemTreeProposals,
} from './systemTree';
import { parseSystemTemplates, systemTemplateFor, systemTemplates } from './systemTemplates';

/** The brief the front door records when the sentence's values are left as read. */
const brief = (statement: string, domain: string, kind: string): DesignBrief => {
  const reading = readStatement(statement);
  const entries = Object.fromEntries(askedFields(findKind(findDomain(domain), kind), reading).map(field =>
    [field, { text: entryText(reading.values[field]), unit: reading.values[field]?.unit ?? null }]));
  return buildBrief({ statement, domain: { id: domain, chosen: false }, kind: { id: kind, chosen: true }, entries });
};
const industrial = () => brief('Industrial pick and place robot arm, 5 lb payload, 0.5 m reach', 'arm', 'industrial');
const humanArm = () => brief('A prosthetic arm', 'arm', 'human');
const hand = () => brief('A human hand with a palm, an index finger and a thumb', 'hand', 'anatomical');
const gripper = (statement = 'A robot gripper') => brief(statement, 'hand', 'robot');

const withDigits = (statement: string, value: number): DesignBrief => ({
  ...hand(), statement,
  requirements: hand().requirements.map(item => item.id === 'digits' ? { ...item, value } : item),
});

const design = (from: DesignBrief): AssemblyDocument => proposeSystemTree({ ...newAssembly('Design'), brief: from });
const names = (document: AssemblyDocument) => proposedTree(document).map(entry => entry.node.name);
const under = (document: AssemblyDocument, parent: string) => {
  const entries = proposedTree(document), id = entries.find(entry => entry.node.name === parent)!.node.id;
  return entries.filter(entry => entry.node.parentId === id).map(entry => entry.node.name);
};
const idOf = (document: AssemblyDocument, name: string) => proposedTree(document).find(entry => entry.node.name === name)!.proposal!.id;

describe('loading the templates', () => {
  it('reads each from data, for a kind the front door can ask for', () => {
    expect(systemTemplates.templates.map(template => template.id)).toEqual(['arm-industrial', 'arm-human', 'hand', 'hand-robot', 'vehicle-car']);
    const asked = domains.flatMap(domain => domain.kinds.map(kind => kind.templateId));
    for (const template of systemTemplates.templates) {
      for (const id of template.appliesTo) expect(asked).toContain(id);
    }
    expect(systemTemplateFor('hand-anatomical')!.id).toBe('hand');
    expect(systemTemplateFor('hand-robot')!.id).toBe('hand-robot');
    expect(systemTemplateFor(null)).toBeUndefined();
  });

  type Data = typeof data & Record<string, never>;
  const broken = (change: (copy: Data) => void) => () => {
    const copy = structuredClone(data) as Data;
    change(copy);
    parseSystemTemplates(copy);
  };
  const first = (copy: Data) => copy.templates[0].nodes[0] as unknown as Record<string, unknown> & { children: Record<string, unknown>[] };

  it.each<[string, (copy: Data) => void, RegExp]>([
    ['an unknown field', copy => { first(copy).colour = 'red'; }, /unknown field colour/],
    ['an unknown standard item', copy => { first(copy).children[2].item = 'warp-core'; }, /unknown standard item warp-core/],
    ['an unknown requirement', copy => { first(copy).requirements = ['speed']; }, /unknown requirement speed/],
    ['an unknown fragment', copy => { first(copy).children = [{ use: 'tail' }]; }, /unknown fragment tail/],
    ['an unknown fidelity', copy => { first(copy).fidelity = 'perfect'; }, /unknown fidelity/],
    ['a repeated key', copy => { first(copy).children[1].key = 'plate'; }, /repeats plate/],
    ['a repeated name', copy => { first(copy).children[1].name = 'Base'; }, /repeats Base/],
    ['a finger that is not a count', copy => { first(copy).finger = 'two'; }, /finger is a whole number/],
    ['a standard part with children', copy => { first(copy).item = 'bearing'; }, /cannot be a standard part/],
    ['an unnamed node', copy => { first(copy).name = ' '; }, /name must be text/],
  ])('refuses %s', (_, change, message) => {
    expect(broken(change)).toThrow(message);
  });

  it('refuses a fragment that includes itself', () => {
    expect(broken(copy => { (copy.fragments.hand as unknown[]).push({ use: 'hand' }); })).toThrow('includes itself');
  });
});

describe('generating a tree', () => {
  it('breaks an industrial arm into its joints and gripper, with standard parts marked', () => {
    const document = design(industrial());
    const entries = proposedTree(document);
    expect(entries.filter(entry => entry.node.parentId === null).map(entry => entry.node.name))
      .toEqual(['Base', 'Shoulder', 'Elbow', 'Wrist', 'Gripper', 'Electrical']);
    expect(under(document, 'Gripper')).toEqual(['Gripper body', 'Finger drive', 'Left jaw', 'Right jaw', 'Left pad', 'Right pad']);
    const motor = entries.find(entry => entry.node.name === 'Shoulder motor')!;
    expect(motor.item).toBe('joint-motor');
    expect(motor.node.kind).toBe('part');
    // Names are unique, so a part is never ambiguous.
    expect(new Set(names(document)).size).toBe(entries.length);
  });

  it('plans the arm\'s gripper as a servo-driven rack and pinion, from the same drive as the robot gripper template', () => {
    const arm = design(industrial());
    expect(under(arm, 'Finger drive')).toEqual(['Gripper actuator', 'Drive pinion', 'Drive bearing']);
    expect(under(arm, 'Wrist')).toContain('Tool flange');
    const actuator = proposedTree(arm).find(entry => entry.node.name === 'Gripper actuator')!;
    expect(actuator.item).toBe('servo');
    expect(actuator.node.origin).toMatchObject({ templateId: 'arm-industrial', templateVersion: 3, nodeKey: 'gripper/drive/actuator' });
    // The same drive in both templates: one source for the gripper.
    const single = design(gripper('A robot gripper'));
    const drive = (document: AssemblyDocument) => proposedTree(document).filter(entry => /^(Finger drive|Gripper actuator|Drive pinion|Drive bearing)$/.test(entry.node.name))
      .map(entry => [entry.node.name, entry.node.role, entry.item]);
    expect(drive(arm)).toEqual(drive(single));
    // The plan the Plan tab counts: the arm's leaves are thirty six: twenty seven with the gripper, and the twelve electrical parts in place of three.
    expect(proposedTree(arm).filter(entry => entry.node.kind === 'part')).toHaveLength(36);
    // A pinion is a made part: it is modeled, placed and mated like the jaws, and counts like them.
    expect(proposedTree(arm).find(entry => entry.node.name === 'Drive pinion')!.item).toBeNull();
  });

  it('labels every finger segment of a human arm', () => {
    const document = design(humanArm());
    expect(under(document, 'Hand')).toEqual(['Palm', 'Thumb', 'Index finger', 'Middle finger', 'Ring finger', 'Little finger']);
    expect(under(document, 'Thumb')).toEqual(['Thumb metacarpal', 'Thumb proximal', 'Thumb distal', 'Thumb tendon']);
    for (const finger of ['Index', 'Middle', 'Ring', 'Little']) {
      expect(under(document, `${finger} finger`)).toEqual([`${finger} proximal`, `${finger} middle`, `${finger} distal`, `${finger} tendon`]);
    }
    expect(under(document, 'Finger drive')).toHaveLength(5);
  });

  it('builds a hand with only the fingers that were asked for', () => {
    const document = design(hand());
    for (const name of ['Palm', 'Index proximal', 'Index middle', 'Index distal', 'Thumb proximal', 'Thumb distal']) {
      expect(names(document)).toContain(name);
    }
    expect(names(document).filter(name => /^(Middle|Ring|Little)/.test(name))).toEqual([]);
    expect(under(document, 'Finger drive')).toEqual(['Thumb actuator', 'Index actuator']);
  });

  it.each<[string, number, string[], number]>([
    ['A hand with ring and little fingers and a thumb', 3, ['thumb', 'ring', 'little'], 0],
    ['A hand with three fingers', 3, ['thumb', 'index', 'middle'], 0],
    ['A hand with four fingers and no thumb', 4, ['index', 'middle', 'ring', 'little'], 0],
    ['A hand with one finger', 1, ['index'], 0],
    ['A hand with seven fingers', 7, ['thumb', 'index', 'middle', 'ring', 'little'], 2],
  ])('chooses digits for “%s”', (statement, count, expected, uncovered) => {
    const choice = chooseDigits(withDigits(statement, count));
    expect([...choice.ids]).toEqual(expected);
    expect(choice.uncovered).toBe(uncovered);
  });

  it.each<[string, number]>([
    ['A robot gripper', 3],
    ['A two-finger robot gripper', 2],
    ['A robot gripper with 4 jaws', 4],
  ])('breaks “%s” into %i fingers around one drive', (statement, fingers) => {
    const document = design(gripper(statement));
    const top = proposedTree(document).filter(entry => entry.node.parentId === null).map(entry => entry.node.name);
    const expected = Array.from({ length: fingers }, (_, i) => `Finger ${i + 1}`);
    expect(top).toEqual(['Mounting flange', 'Gripper body', 'Finger drive', ...expected, 'Electrical']);
    expect(under(document, 'Finger drive')).toEqual(['Gripper actuator', 'Drive pinion', 'Drive bearing']);
    expect(under(document, 'Finger 1')).toEqual(['Finger 1 link', 'Finger 1 pad']);
    const last = proposedTree(document).find(entry => entry.node.name === `Finger ${fingers}`)!;
    expect(last.node.origin!.requirementIds).toEqual(['kind', 'grip-force', 'digits']);
    // Names are unique, so a part is never ambiguous.
    expect(new Set(names(document)).size).toBe(document.proposals.length);
  });

  it('says which fingers a gripper template cannot cover', () => {
    const document = design(gripper('A robot gripper with 7 fingers'));
    expect(names(document)).toContain('Finger 5');
    expect(names(document)).not.toContain('Finger 6');
    const fifth = proposedTree(document).find(entry => entry.node.name === 'Finger 5')!;
    expect(fifth.proposal!.rationale.join(' ')).toContain('five fingers, so 2 more you asked for are not covered');
  });

  it('records which template and requirements produced each node', () => {
    const document = design(industrial());
    const entry = proposedTree(document).find(item => item.node.name === 'Upper arm link')!;
    expect(entry.node.origin).toEqual({ templateId: 'arm-industrial', templateVersion: 3, nodeKey: 'shoulder/upper-link', requirementIds: ['kind', 'reach', 'payload'] });
    expect(entry.proposal!.rationale.join(' ')).toContain('arm-industrial, version 3');
    expect(entry.proposal!.rationale.join(' ')).toContain('Reach: 0.5 m (You said)');
  });

  it('proposes nothing for a design it has no template for', () => {
    expect(() => systemTreeProposals({ ...gripper(), templateId: null })).toThrow('no part tree template');
    expect(systemTreeProblem(newAssembly())).toContain('New design');
    expect(systemTreeProblem(design(hand()))).toContain('already has its part tree');
  });
});

describe('deciding on the tree', () => {
  it('applies nothing until accepted, then adds empty parts and pinned standard parts', () => {
    const proposed = design(industrial());
    expect(proposed.nodes).toEqual([]);
    expect(proposed.parts).toEqual([]);

    const accepted = acceptProposals(proposed, acceptableIds(proposed));
    expect(accepted.nodes).toHaveLength(proposed.proposals.length);
    expect(accepted.instances).toEqual([]);
    expect(accepted.mates).toEqual([]);
    for (const part of accepted.parts) {
      expect(part.features).toEqual([]);
      expect(part.body).toBeNull();
    }
    const source = (name: string) => accepted.parts.find(part => part.name === name)!.source;
    expect(source('Upper arm link')).toEqual({ kind: 'custom' });
    expect(source('Shoulder motor')).toEqual({ kind: 'library', libraryId: 'mechaflow.system-templates', itemId: 'joint-motor', version: '1' });
    expect(accepted.nodes.find(node => node.name === 'Shoulder')).toMatchObject({ kind: 'subassembly', part: null });

    // It is all part of the document.
    expect(openDocument(JSON.parse(JSON.stringify(saveDocument(accepted)))).document).toEqual(accepted);
  });

  it('keeps children waiting for their parent, and a rejected branch out of “all”', () => {
    const proposed = design(hand());
    const distal = idOf(proposed, 'Index distal');
    expect(() => acceptProposal(proposed, distal)).toThrow('Accept “Index finger” first.');

    const rejected = rejectProposal(proposed, idOf(proposed, 'Index finger'));
    const all = acceptableIds(rejected);
    expect(all).not.toContain(distal);
    expect(all).toContain(idOf(proposed, 'Thumb distal'));
    expect(acceptProposals(rejected, all).nodes.map(node => node.name)).not.toContain('Index distal');
  });

  it('accepts one branch, and undoes it from the bottom up', () => {
    const proposed = design(hand());
    const thumb = idOf(proposed, 'Thumb');
    const branch = acceptableIds(proposed, thumb);
    const accepted = acceptProposals(proposed, branch);
    expect(builtTree(accepted).map(entry => entry.node.name)).toEqual(['Thumb', 'Thumb metacarpal', 'Thumb proximal', 'Thumb distal', 'Thumb tendon']);
    expect(() => reopenProposal(accepted, thumb)).toThrow('Undo “Thumb metacarpal” first.');

    const emptied = [...branch].reverse().reduce(reopenProposal, accepted);
    expect(emptied.nodes).toEqual([]);
    expect(emptied.parts).toEqual([]);
  });

  it('keeps a chosen fidelity through accepting and undoing', () => {
    const proposed = design(hand());
    const palm = idOf(proposed, 'Palm');
    expect(proposedTree(proposed)[0].node).toMatchObject({ fidelity: 'approximate', fidelitySource: 'template' });

    const detailed = setFidelity(proposed, proposedTree(proposed)[0].node.id, 'detailed');
    expect(detailed.nodes).toEqual([]);
    const accepted = acceptProposal(detailed, palm);
    expect(accepted.nodes[0]).toMatchObject({ fidelity: 'detailed', fidelitySource: 'user' });

    const lowered = setFidelity(accepted, accepted.nodes[0].id, 'placeholder');
    const undone = reopenProposal(lowered, palm);
    expect(undone.nodes).toEqual([]);
    expect(acceptProposal(undone, palm).nodes[0].fidelity).toBe('placeholder');
  });
});
