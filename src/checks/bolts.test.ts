/* The bolt check as the Checks panel reads it: one row per screwed joint, from the design as it is. */
import { describe, expect, it } from 'vitest';
import materials from '../../schema/materials.json';
import { proposeStandardParts } from '../library/fasteners';
import { proposeThreadChange } from '../library/joints';
import { proposeFastenerSizing } from '../library/sizing';
import { sharedView } from '../library/view';
import { newAssembly, referenceTo, type AssemblyDocument, type CadDocument, type DesignBrief, type PartDocument } from '../precision/documents';
import { setProcess } from '../precision/printing';
import { acceptProposal, acceptProposals, pendingProposals, proposeDocument } from '../precision/proposals';
import { METRIC } from '../units/units';
import { requiredSafetyFactor, statedNeeds } from './needs';
import { markedComponents, runChecks } from './run';
import type { CheckInput, Remedy } from './types';

const PLA = materials.find(item => item.name.toLowerCase().includes('pla')) ?? materials[0];
const acceptAll = <T extends AssemblyDocument | PartDocument>(document: T): T =>
  acceptProposals(document, pendingProposals(document).map(item => item.id));

function plate(): PartDocument {
  const document = proposeDocument('mounting-plate', 'plate 80 x 60 x 5 mm with M5 holes', 'Plate') as PartDocument;
  return setProcess({ ...acceptProposal(document, document.proposals[0].id), material: { materialId: PLA.materialId, name: PLA.name } }, 'fdm');
}
const place = (part: PartDocument, id: string, name: string, z: number, grounded = false) =>
  ({ id, name, reference: referenceTo(part), positionMm: [0, 0, z] as [number, number, number], rotationRad: [0, 0, 0] as [number, number, number], grounded, metadata: {} });
const payload = (kg: number): DesignBrief =>
  ({ statement: 'A bracket', templateId: null, requirements: [{ id: 'payload', label: 'Payload', value: kg, unit: 'kg', provenance: 'user-stated' }] });
/** Two plates screwed together, the lower one anchored, with a payload of `kg`. */
function bolted(kg: number): AssemblyDocument {
  const part = plate();
  const assembly = { ...newAssembly('Stack'), parts: [part], instances: [place(part, 'base', 'Base', 0, true), place(part, 'top', 'Top', 5)] };
  return { ...acceptAll(proposeStandardParts(assembly)), brief: payload(kg) };
}
const input = (document: CadDocument): CheckInput => ({
  document, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(document, null),
  facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
});
const boltRows = (document: CadDocument) => runChecks(input(document)).checks.filter(item => item.id.startsWith('bolt:'));

describe('the bolt check in the Checks panel', () => {
  it('gives each fastened joint a Pass with its numbers, labelled rough, and judges the payload and safety factor with it', () => {
    const report = runChecks(input(bolted(10)));
    const [row] = report.checks.filter(item => item.id.startsWith('bolt:'));
    expect(row).toMatchObject({ state: 'pass', title: 'Base – Top: 4 × M5 (bolted joint)', needs: ['safety-factor', 'payload'] });
    expect(row.figures!.rows[0]).toMatchObject({ name: 'Screw tension', note: 'proof load of the screw' });
    expect(row.why).toMatch(/rough estimate/);
    expect(row.source).toMatch(/rough estimate/);
    expect(report.needs.find(need => need.id === 'payload')).toMatchObject({ state: 'pass', checks: [row.id] });
    expect(report.needs.find(need => need.id === 'safety-factor')!.checks).toContain(row.id);
  });

  it('fails an overload with the size and count that would carry it, marks the joint and counts it', () => {
    const assembly = bolted(60);
    const report = runChecks(input(assembly));
    const row = report.checks.find(item => item.id.startsWith('bolt:'))!;
    expect(row.state).toBe('fail');
    expect(row.fix).toMatch(/Any of these would carry it: M6 screws, the same 4 .*; \d+ × M5 instead of 4/);
    expect(row.remedies).toEqual([{ label: 'Review: change the screw to M6', action: { kind: 'joint-thread', jointIds: row.components.filter(id => id !== 'base' && id !== 'top'), thread: 'M6' } }]);
    expect(report.toFix).toBeGreaterThanOrEqual(1);
    expect(report.needs.find(need => need.id === 'payload')!.state).toBe('fail');
    expect([...markedComponents(report).keys()]).toEqual(expect.arrayContaining(['base', 'top', ...row.components]));

    // The review the remedy queues clears it.
    const fixed = acceptAll(proposeThreadChange(assembly, (row.remedies![0].action as Extract<Remedy['action'], { kind: 'joint-thread' }>).jointIds, 'M6'));
    expect(boltRows(fixed).map(item => item.state)).toEqual(['pass']);
  });

  it('follows the design: a changed payload changes the row, with nothing to run', () => {
    const before = boltRows(bolted(10))[0], after = boltRows(bolted(60))[0];
    expect([before.state, after.state]).toEqual(['pass', 'fail']);
    expect(before.why).not.toBe(after.why);
    expect(before.id.split(':')[0]).toBe('bolt');
  });

  it('keeps loads recorded by Size fasteners honest: they go Out of date while the bolt row is always current', () => {
    const recorded = acceptAll(proposeFastenerSizing(bolted(10)));
    const heavier = { ...recorded, brief: payload(30) };
    const report = runChecks(input(heavier));
    expect(report.checks.filter(item => item.id.startsWith('rating:') && item.state === 'out-of-date').length).toBeGreaterThan(0);
    const row = report.checks.find(item => item.id.startsWith('bolt:'))!;
    expect(row.state).toBe('pass');
    expect(row.why).toMatch(/30 kg payload/);
  });

  it('leaves a design with no screws alone, and never reads an unknown load as Pass', () => {
    expect(boltRows(newAssembly('Empty'))).toEqual([]);
    const unanchored = { ...bolted(10), instances: bolted(10).instances.map(item => ({ ...item, grounded: false })) };
    const [row] = boltRows(unanchored);
    expect(row).toMatchObject({ id: 'bolt:all', state: 'not-checked', needs: [] });
  });
});
