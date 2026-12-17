import { describe, expect, it } from 'vitest';
import materials from '../../schema/materials.json';
import { editDocument } from '../precision/documentFile';
import { newAssembly, referenceTo, type AssemblyDocument, type DesignBrief, type PartDocument } from '../precision/documents';
import { setProcess } from '../precision/printing';
import { acceptProposal, acceptProposals, pendingProposals, proposeDocument } from '../precision/proposals';
import { METRIC, US_CUSTOMARY } from '../units/units';
import { judgeBolts, type BoltResult } from './bolts';
import { proposeStandardParts } from './fasteners';
import { proposeThreadChange } from './joints';

const PLA = materials.find(item => item.name.toLowerCase().includes('pla')) ?? materials[0];
const ALUMINUM = materials.find(item => item.name.toLowerCase().includes('aluminum'))!;
const acceptAll = <T extends AssemblyDocument | PartDocument>(document: T): T =>
  acceptProposals(document, pendingProposals(document).map(item => item.id));

/** An 80 x 60 x 5 mm plate with four holes, made of `material`, printed unless it is told not to be. */
const plate = ({ material = PLA, print = true, holes = 'M5' }: { material?: { materialId: string; name: string } | null; print?: boolean; holes?: string } = {}): PartDocument => {
  const document = proposeDocument('mounting-plate', `plate 80 x 60 x 5 mm with ${holes} holes`, 'Plate') as PartDocument;
  const made = { ...acceptProposal(document, document.proposals[0].id), material: material ? { materialId: material.materialId, name: material.name } : null };
  return print && material ? setProcess(made, 'fdm') : made;
};
const place = (part: PartDocument, id: string, name: string, z: number, grounded = false) =>
  ({ id, name, reference: referenceTo(part), positionMm: [0, 0, z] as [number, number, number], rotationRad: [0, 0, 0] as [number, number, number], grounded, metadata: {} });
/** Two plates screwed together, the lower one anchored. */
const bolted = (base = plate(), top = base, payloadKg?: number): AssemblyDocument => {
  const assembly = { ...newAssembly('Stack'), parts: [...new Map([base, top].map(part => [part.versionId, part])).values()], instances: [place(base, 'base', 'Base', 0, true), place(top, 'top', 'Top', 5)] };
  return withPayload(acceptAll(proposeStandardParts(assembly)), payloadKg);
};
const withPayload = (assembly: AssemblyDocument, kg: number | undefined): AssemblyDocument => kg === undefined ? assembly : {
  ...assembly, brief: { statement: 'A bracket', templateId: null, requirements: [{ id: 'payload', label: 'Payload', value: kg, unit: 'kg', provenance: 'user-stated' }] } as DesignBrief,
};
const judge = (assembly: AssemblyDocument, safetyFactor = 2, units = METRIC): BoltResult[] => judgeBolts(assembly, { units, safetyFactor });
/** The one row a single joint makes. */
const one = (assembly: AssemblyDocument, safetyFactor?: number, units = METRIC): BoltResult => {
  const rows = judge(assembly, safetyFactor, units);
  expect(rows).toHaveLength(1);
  return rows[0];
};

describe('a screwed joint, judged from what it carries', () => {
  it('passes with its numbers, the safety factor, and the plastic labelled as a rough estimate', () => {
    const result = one(bolted(plate(), plate(), 10));
    expect(result.state).toBe('pass');
    expect(result.title).toBe('Base – Top: 4 × M5');
    expect(result.why).toMatch(/^Holds\. The weakest link is the Base under the nut \(crushing\), at \d+% of what it can take\./);
    expect(result.why).toMatch(/Each screw takes [\d.]+ N of tension and [\d.]+ N of shear at the worst pose, from Top and 4 × M5 plain washer \([\d.]+ g\) plus the 10 kg payload of the brief/);
    expect(result.why).toMatch(/The material figures are a rough estimate from assumed strengths; tightening, creep and fatigue are not counted\./);
    // The working, line by line, at the safety factor.
    expect(result.figures!.caption).toBe('With the safety factor of 2, what each takes against what it can take');
    const rows = result.figures!.rows;
    expect(rows.map(row => row.name)).toEqual([
      'Screw tension', 'Screw shear', 'Top under the washer: crushing', 'Top under the washer: pull-through', 'Base under the nut: crushing', 'Base under the nut: pull-through',
    ]);
    expect(rows[0]).toMatchObject({ limit: '8,230 N', note: 'proof load of the screw' });
    expect(rows[1]).toMatchObject({ limit: '6,820 N', note: 'estimated shear rating of the screw' });
    expect(rows[2]).toMatchObject({ limit: '33 MPa', group: 'Material under the screws: a rough estimate', note: 'Generic PLA printed polymer, FDM printed at 20% infill, 5 mm thick, Ø10 mm washer on a Ø5.5 mm hole' });
    expect(rows[3].limit).toBe('19.8 MPa');
    expect(rows[4].note).toBe('Generic PLA printed polymer, FDM printed at 20% infill, 5 mm thick, Ø8 mm nut on a Ø5.5 mm hole');
    expect(rows.every(row => row.share > 0 && row.share < 1)).toBe(true);
    expect(result.fix).toBeUndefined();
    expect(result.remedyThreads).toEqual([]);
    expect(result.usesPayload).toBe(true);
    expect(result.components).toContain('top');
  });

  it('is worked out again when the payload changes, and fails when the load is too much', () => {
    const light = one(bolted(plate(), plate(), 10)), heavy = one(bolted(plate(), plate(), 60));
    expect(light.state).toBe('pass');
    expect(heavy.state).toBe('fail');
    expect(heavy.why).toMatch(/^Over what it can take: the Base under the nut \(crushing\) is at \d{3}%/);
    expect(Number(/takes ([\d,.]+) N of tension/.exec(heavy.why)![1].replace(',', ''))).toBeGreaterThan(Number(/takes ([\d,.]+) N of tension/.exec(light.why)![1]));
  });

  it('is worked out again when the mass of a part changes', () => {
    const base = bolted(plate(), plate(), 10);
    const heavier = editDocument(base, draft => {
      draft.parts = draft.parts.map(part => ({ ...part, measuredMassKg: 30 }));
    });
    const before = /takes ([\d.,]+) N of tension/.exec(one(base).why)![1], after = /takes ([\d.,]+) N of tension/.exec(one(heavier).why)![1];
    expect(Number(after.replace(',', ''))).toBeGreaterThan(Number(before.replace(',', '')) + 30);
  });

  it('suggests a larger screw or more of them when it is over, and the larger screw passes once the review is accepted', () => {
    const assembly = bolted(plate(), plate(), 60);
    const result = one(assembly);
    expect(result.state).toBe('fail');
    expect(result.fix).toMatch(/^Any of these would carry it: M6 screws, the same 4 \(uses \d+%; the holes change with them, in one review\); \d+ × M5 instead of 4, spread the same way \(uses \d+%\)(; an M5 washer under the head.*)?\.$/);
    expect(result.remedyThreads).toEqual(['M6']);

    const changed = acceptAll(proposeThreadChange(assembly, result.screwIds, 'M6'));
    const after = one(changed);
    expect(after.state).toBe('pass');
    expect(after.title).toBe('Base – Top: 4 × M6');
  });

  it('suggests a washer where the head presses on the plastic itself', () => {
    const assembly = bolted(plate(), plate(), 25);
    // No washers and no nuts: the head of an M5 (Ø8.5) presses on the plastic alone.
    const bare = editDocument(assembly, draft => {
      const gone = new Set(draft.instances.filter(item => /washer|hex nut/.test(item.name)).map(item => item.id));
      draft.instances = draft.instances.filter(item => !gone.has(item.id));
      draft.mates = draft.mates.filter(mate => !mate.ends.some(end => gone.has(end.instanceId)));
    });
    const result = one(withPayload(bare, 60));
    expect(result.state).toBe('fail');
    expect(result.why).toMatch(/^Over what it can take: the Top under the head \(crushing\) is at \d+%/);
    expect(result.fix).toMatch(/; an M5 washer under the head, which widens the area it presses on \(uses \d+%\)\.$/);
  });

  it('holds a printed part to less than the same part solid', () => {
    const printed = one(bolted(plate(), plate(), 30)), solid = one(bolted(plate({ print: false }), plate({ print: false }), 30));
    const pull = (result: BoltResult) => result.figures!.rows.find(row => row.name === 'Top under the washer: pull-through')!;
    // The wall that carries a pull-through is the two shells and a share of infill for a printed part, all of it for a solid one.
    expect(pull(printed).share).toBeGreaterThan(pull(solid).share);
    expect(solid.figures!.rows.find(row => row.name === 'Top under the washer: crushing')!.note).toMatch(/^Generic PLA printed polymer, 5 mm thick/);
  });

  it('holds metal at its handbook strength, not as printed plastic', () => {
    const result = one(bolted(plate({ material: ALUMINUM, print: false }), plate({ material: ALUMINUM, print: false }), 60));
    expect(result.state).toBe('pass');
    const crushing = result.figures!.rows.find(row => row.name === 'Top under the washer: crushing')!;
    expect(crushing.note).toMatch(/^Aluminum 6061-T6, 5 mm thick/);
    expect(crushing.limit).toBe('310 MPa');
  });

  it('is held to the project safety factor, and to a higher one stated on a screw', () => {
    const assembly = bolted(plate(), plate(), 40);
    expect(one(assembly, 2).state).toBe('pass');
    expect(one(assembly, 3).state).toBe('fail');
    expect(one(assembly, 3).figures!.caption).toMatch(/^With the safety factor of 3,/);
    const strict = editDocument(assembly, draft => { for (const item of draft.instances) if (/socket head/.test(item.name)) item.demand = { safetyFactor: 3 }; });
    expect(one(strict, 2).figures!.caption).toMatch(/^With the safety factor of 3,/);
  });

  it('is never Pass when part of the load or of what bears it is not known', () => {
    const bare = plate({ material: null });
    // Top has no material, so it has no mass and nothing is known about what it can bear.
    const result = one(bolted(plate(), bare, 5));
    expect(result.state).toBe('not-checked');
    expect(result.why).toMatch(/^Holds for what is known, the weakest link being the Base under the nut \(crushing\) at \d+%, but it is not called Pass: Top has no mass yet, so the load is only a floor; Top has no material, so what it can bear under the screw is not checked\./);
    expect(result.fix).toMatch(/Give Top a material/);
    // A failure stays a failure with parts left out.
    expect(one(bolted(plate(), bare, 500)).state).toBe('fail');
  });

  it('says so when nothing anchors the design, and when a screw holds nothing', () => {
    const floating = editDocument(bolted(plate(), plate(), 5), draft => { for (const item of draft.instances) item.grounded = false; });
    expect(judge(floating)).toMatchObject([{ id: 'bolt:all', state: 'not-checked', why: expect.stringContaining('Anchor the component the design stands on') }]);

    const loose = editDocument(bolted(), draft => {
      const screw = draft.instances.find(item => /socket head/.test(item.name))!;
      screw.positionMm = [500, 500, 500];
      draft.mates = draft.mates.filter(mate => !mate.ends.some(end => end.instanceId === screw.id));
    });
    const rows = judge(loose);
    expect(rows.find(row => row.title.includes('not fastened to anything'))).toMatchObject({ state: 'not-checked', why: expect.stringContaining('holds nothing in the model') });
  });

  it('has nothing to say about a design with no screws', () => {
    expect(judge({ ...newAssembly('Empty') })).toEqual([]);
  });

  it('shows its figures in US customary units, with no metric number left', () => {
    const result = one(bolted(plate(), plate(), 10), 2, US_CUSTOMARY);
    const text = [result.why, result.fix ?? '', ...result.figures!.rows.flatMap(row => [row.takes, row.limit, row.note ?? ''])].join(' ');
    expect(result.why).toMatch(/lbf of tension/);
    expect(text).toMatch(/psi/);
    expect(text).toMatch(/in thick/);
    expect(text).not.toMatch(/\d (N|MPa|mm|kg|g)\b/);
  });
});
