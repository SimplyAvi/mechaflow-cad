/* R1: the part's page says what the design says about it. The Upper arm link of episode 4 (Make) had the
 * decision about its material recorded in the assembly and none of its own, so its page showed none of
 * it. The roll-up reads the assemblies, lists a part used in two assemblies under both, and never
 * changes the part or its revision. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runChecks } from '../checks/run';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import type { ChecksReport } from '../checks/types';
import { sharedView } from '../library/view';
import { assemblyOf, plate } from '../test/wiringFixtures';
import { METRIC } from '../units/units';
import { recordDecision, type DecisionDraft } from './decisions';
import { editDocument } from './documentFile';
import { canonicalJson, insertPart, newAssembly, type AssemblyDocument, type CadDocument, type DecisionEvidence, type DesignBrief, type PartDocument } from './documents';
import { partRollup } from './partRollup';
import { connectPins, setRoute } from './wiring';
import { UnitsProvider } from '../units/UnitsContext';
import { UsedByDesign } from './UsedByDesign';
import type { Documents } from './useDocuments';

afterEach(cleanup);
const at = '2026-12-17T10:00:00.000Z';

const connector = [{ id: 'drive', name: 'Drive', pins: ['V+', 'GND'], face: 'end' as const }];
const link = plate('Upper arm link', [100, 20, 10], connector);
const driver = plate('Driver', [60, 40, 10], [{ id: 'out', name: 'Motor output', pins: ['V+', 'GND'], face: 'end' as const }]);
const brief: DesignBrief = { statement: 'A pick-and-place arm', templateId: null, requirements: [
  { id: 'payload', label: 'Payload', value: 1, unit: 'kg', provenance: 'user-stated' },
  { id: 'reach', label: 'Reach', value: 0.5, unit: 'm', provenance: 'user-stated' },
] };
const option = (id: string, label: string, rejectedReason: string | null) => ({ id, label, material: null, process: null, valueMm: null, metrics: [], rejectedReason });
const analysis = (check: string, title: string): DecisionEvidence => ({ id: `link:${check}`, kind: 'analysis', check, title, steps: [] });

/** The arm: the link and a driver wired together, with "which material" decided about the link. */
function arm(evidence: DecisionEvidence[] = []): AssemblyDocument {
  let assembly = assemblyOf([link, [0, 0, 0]], [driver, [200, 0, 0]]);
  assembly = connectPins(assembly, ['V+', 'GND'].map(name => [
    { instanceId: 'Upper arm link', portId: 'drive', pin: name }, { instanceId: 'Driver', portId: 'out', pin: name }]));
  assembly = editDocument(assembly, draft => { draft.name = 'Pick-and-place arm'; draft.brief = brief; });
  const draft: DecisionDraft = {
    id: 'd4', kind: 'material-process', question: 'Which material and process for Upper arm link?', instanceId: 'Upper arm link', subject: 'Upper arm link',
    parameter: null, options: [option('petg', 'Generic PETG, FDM 3D printing', null), option('alu', 'Aluminum 6061, CNC machining', 'Needs a machine shop.')], chosenId: 'petg',
    reason: 'Printable in a classroom and light enough for the motor.', references: [], inputs: null, metadata: {}, evidence,
    requirements: [{ documentId: assembly.id, requirementId: 'payload', label: 'Payload', value: '1 kg' }],
  };
  return recordDecision(assembly, draft, at);
}

const none = (assembly: CadDocument): ChecksReport => runChecks({
  document: assembly, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(assembly, null),
  facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
});

describe('the part page before the roll-up', () => {
  it('holds none of what its assembly says about it: the decision is on the assembly, the part has none', () => {
    const assembly = arm();
    expect(assembly.decisions).toHaveLength(1);
    expect(link.decisions ?? []).toHaveLength(0);
    expect(assembly.parts.find(part => part.id === link.id)!.decisions ?? []).toHaveLength(0);
  });
});

describe('what the roll-up lists', () => {
  it('lists the decision about the part with its state, the need it serves, the assembly and the wires at it', () => {
    const assembly = arm();
    const use = partRollup(link, [assembly], null);
    expect(use.assemblies).toHaveLength(1);
    const [item] = use.assemblies;
    expect(item).toMatchObject({ assemblyId: assembly.id, assembly: 'Pick-and-place arm' });
    expect(item.instances).toEqual([{ id: 'Upper arm link', name: 'Upper arm link', pinnedRevision: link.revision }]);
    expect(item.decisions.map(used => [used.decision.question, used.chosen])).toEqual([['Which material and process for Upper arm link?', 'Generic PETG, FDM 3D printing']]);
    // Nothing is linked, so it is the user's word and says so: the honest reading, never approved.
    expect(item.decisions[0]).toMatchObject({ readable: true, reading: { standing: 'not-analyzed' } });
    expect(item.decisions[0].reading.sentence).not.toMatch(/approved/i);
    expect(item.requirements.map(need => [need.label, need.stated])).toEqual([['Payload', '1 kg']]);
    expect(item.wires.map(wire => [wire.label, wire.how])).toEqual([['Upper arm link · Drive to Driver · Motor output', 'ends']]);
  });

  it('lists a part used in two assemblies under both, each with its own decision', () => {
    const first = arm();
    let second = editDocument(newAssembly('Second arm'), draft => { draft.brief = brief; });
    second = insertPart(second, link);
    second = editDocument(second, draft => { draft.instances[0].id = 'Link B'; draft.instances[0].name = 'Link B'; });
    second = recordDecision(second, {
      id: 'd9', kind: 'other', question: 'How is Link B held?', instanceId: 'Link B', subject: 'Link B', parameter: null,
      options: [option('a', 'Bolted', null), option('b', 'Glued', 'Not serviceable.')], chosenId: 'a', reason: 'It can be taken off.',
      requirements: [], references: [], inputs: null, metadata: {},
    }, at);
    const use = partRollup(link, [first, second], null);
    expect(use.assemblies.map(item => item.assembly)).toEqual(['Pick-and-place arm', 'Second arm']);
    expect(use.assemblies[0].decisions.map(used => used.decision.id)).toEqual(['d4']);
    expect(use.assemblies[1].decisions.map(used => used.decision.id)).toEqual(['d9']);
    expect(use.assemblies[1].wires).toEqual([]);
  });

  it('leaves out an assembly that does not use the part, and a decision about another component', () => {
    const other = plate('Plate', [50, 50, 5]);
    const assembly = arm();
    expect(partRollup(other, [assembly], null).assemblies).toEqual([]);
    const about = recordDecision(assembly, {
      id: 'd5', kind: 'other', question: 'About the driver?', instanceId: 'Driver', subject: 'Driver', parameter: null,
      options: [option('a', 'A', null), option('b', 'B', 'No.')], chosenId: 'a', reason: 'Because.', requirements: [], references: [], inputs: null, metadata: {},
    }, at);
    expect(partRollup(link, [about], null).assemblies[0].decisions.map(used => used.decision.id)).toEqual(['d4']);
  });

  it('lists the needs the part was planned for in the system tree, and ignores a need named from another design', () => {
    const assembly = editDocument(arm(), draft => {
      draft.nodes = [{
        id: 'n1', parentId: null, kind: 'part', name: 'Upper arm', role: 'Carries the load', fidelity: 'approximate', fidelitySource: 'user',
        part: { documentId: link.id, definitionId: link.definitionId, revision: link.revision, versionId: link.versionId },
        origin: { templateId: 't', templateVersion: 1, nodeKey: 'upper', requirementIds: ['reach'] }, metadata: {},
      }];
      draft.decisions![0].requirements.push({ documentId: 'someone-else', requirementId: 'budget', label: 'Budget', value: '$10' });
    });
    const [item] = partRollup(link, [assembly], null).assemblies;
    expect(item.requirements.map(need => [need.label, need.stated, need.by])).toEqual([
      ['Payload', '1 kg', ['Which material and process for Upper arm link?']], ['Reach', '0.5 m', ['Upper arm']]]);
  });

  it('lists a wire routed through a point of the part though it ends elsewhere', () => {
    const third = plate('Fan', [20, 20, 5], [{ id: 'f', name: 'Fan', pins: ['V+'], face: 'end' as const }]);
    let assembly = assemblyOf([link, [0, 0, 0]], [driver, [200, 0, 0]], [third, [100, 100, 0]]);
    assembly = connectPins(assembly, [[{ instanceId: 'Fan', portId: 'f', pin: 'V+' }, { instanceId: 'Driver', portId: 'out', pin: 'V+' }]]);
    expect(partRollup(link, [assembly], null).assemblies[0].wires).toEqual([]);
    assembly = setRoute(assembly, [{ instanceId: 'Fan', portId: 'f' }, { instanceId: 'Driver', portId: 'out' }], { via: [{ instanceId: 'Upper arm link', atMm: [50, 10, 5] }] });
    expect(partRollup(link, [assembly], null).assemblies[0].wires.map(wire => [wire.label, wire.how])).toEqual([['Fan · Fan to Driver · Motor output', 'routed']]);
  });

  it('lists what was recorded on the part itself', () => {
    const own = recordDecision(link, {
      id: 'p1', kind: 'other', question: 'Which end is the pivot?', instanceId: null, subject: 'Upper arm link', parameter: null,
      options: [option('a', 'Left', null), option('b', 'Right', 'Clashes.')], chosenId: 'a', reason: 'Nearer the motor.', requirements: [], references: [], inputs: null, metadata: {},
    }, at);
    const use = partRollup(own, [], null);
    expect(use.assemblies).toEqual([]);
    expect(use.own.map(used => used.decision.question)).toEqual(['Which end is the pivot?']);
  });
});

describe('reading analysis', () => {
  it('does not say how far a decision is backed while its analysis is judged in an assembly that is not open', () => {
    const assembly = arm([analysis('bolt:1', 'Bolted joint at the shoulder')]);
    const [used] = partRollup(link, [assembly], null).assemblies[0].decisions;
    expect(used.readable).toBe(false);
    const [item] = partRollup(link, [assembly], null).assemblies;
    expect(item.checks).toEqual(['Bolted joint at the shoulder']);
  });

  it('reads it where the assembly is the open document: a link that Checks no longer lists is Not checked, never Pass', () => {
    const assembly = arm([analysis('bolt:1', 'Bolted joint at the shoulder')]);
    const [used] = partRollup(link, [assembly], none(assembly)).assemblies[0].decisions;
    expect(used.readable).toBe(true);
    expect(used.reading.standing).toBe('not-analyzed');
    expect(used.reading.rows.find(row => row.kind === 'analysis')).toMatchObject({ state: 'not-checked' });
  });
});

describe('viewing it changes nothing', () => {
  it('leaves the part, its revision and every document as they were', () => {
    const assembly = arm();
    const before = canonicalJson([link, assembly]);
    partRollup(link, [assembly], null);
    partRollup(link, [assembly], none(assembly));
    expect(canonicalJson([link, assembly])).toBe(before);
    expect(link.revision).toBe(1);
  });
});

describe('the roll-up on the part page', () => {
  const documents = (part: PartDocument, assemblies: AssemblyDocument[]) => ({
    savedDocuments: assemblies.map(document => ({ file: { document } })), tabs: [{ file: { document: part } }], busy: false,
  }) as unknown as Documents;
  const onClose = vi.fn();
  const show = (part: PartDocument, assemblies: AssemblyDocument[], onOpen = vi.fn(), checks: ChecksReport | null = null) => {
    render(<UnitsProvider system="metric"><UsedByDesign part={part} documents={documents(part, assemblies)} checks={checks} onOpenAssembly={onOpen} onShow={vi.fn()} onClose={onClose} /></UnitsProvider>);
    return onOpen;
  };

  it('reads "How the design uses this part" with the decision, its state, the need, the assembly and the wire, and opens the assembly', () => {
    const assembly = arm();
    const onOpen = show(link, [assembly]);
    const section = screen.getByRole('region', { name: 'How the design uses Upper arm link' });
    const arms = within(section).getByRole('region', { name: 'In Pick-and-place arm' });
    expect(within(arms).getByRole('heading', { name: 'Which material and process for Upper arm link?' })).toBeTruthy();
    expect(within(arms).getByText(/Chosen by you, not analyzed\./)).toBeTruthy();
    expect(within(arms).getByText('Payload: 1 kg')).toBeTruthy();
    expect(within(arms).getByText(/Upper arm link · Drive to Driver · Motor output/)).toBeTruthy();
    expect(arms.textContent).not.toMatch(/approved/i);
    fireEvent.click(within(arms).getByRole('button', { name: 'Open Pick-and-place arm' }));
    expect(onOpen).toHaveBeenCalledWith(assembly.id);
    fireEvent.click(within(section).getByRole('button', { name: 'Close how the design uses this part' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('says where to read a decision whose analysis is judged in the assembly, and never reads it as unanalyzed', () => {
    show(link, [arm([analysis('bolt:1', 'Bolted joint at the shoulder')])]);
    expect(screen.getByText(/It rests on analysis judged in Pick-and-place arm\. Open Pick-and-place arm to read how far it is backed\./)).toBeTruthy();
    expect(screen.queryByText(/Chosen by you, not analyzed/)).toBeNull();
    expect(screen.getByText('Bolted joint at the shoulder', { selector: 'li' })).toBeTruthy();
  });

  it('lists both assemblies of a part used twice', () => {
    const second = editDocument(arm(), draft => { draft.id = 'second'; draft.name = 'Second arm'; });
    show(link, [arm(), second]);
    expect(screen.getByRole('region', { name: 'In Pick-and-place arm' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'In Second arm' })).toBeTruthy();
  });

  it('says so when nothing uses the part yet', () => {
    show(link, []);
    expect(screen.getByText(/No assembly of this project uses this part yet/)).toBeTruthy();
  });

  it('says when the assembly holds an older revision of the part', () => {
    const newer = editDocument(link, draft => { draft.revision = 3; });
    show(newer, [arm()]);
    expect(screen.getByText(/It holds revision 1 of this part, which is now revision 3/)).toBeTruthy();
  });
});
