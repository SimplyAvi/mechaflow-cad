import { describe, expect, it } from 'vitest';
import materials from '../../schema/materials.json';
import { openDocument, saveDocument } from '../precision/documentFile';
import { newAssembly, referenceTo, type AssemblyDocument, type DesignBrief, type PartDocument } from '../precision/documents';
import { describeProposal } from '../precision/describeProposal';
import { massRollUp } from '../precision/massProperties';
import { createStudy, putLoad, studyFor } from '../precision/studies';
import { acceptProposal, acceptProposals, addsGeometry, pendingProposals, proposeDocument, reopenProposal } from '../precision/proposals';
import { proposeStandardParts } from './fasteners';
import { insertItem } from './part';
import { proposeFastenerSizing } from './sizing';

const PLA = materials.find(item => /pla/i.test(item.name)) ?? materials[0];
const reopened = <T extends AssemblyDocument>(document: T) =>
  openDocument(JSON.parse(JSON.stringify(saveDocument(document)))).document;
const acceptAll = <T extends AssemblyDocument | PartDocument>(document: T): T =>
  acceptProposals(document, pendingProposals(document).map(item => item.id));

const plate = (holes = 'M5'): PartDocument => {
  const document = proposeDocument('mounting-plate', `plate 80 x 60 x 5 mm with ${holes} holes`, 'Plate') as PartDocument;
  return { ...acceptProposal(document, document.proposals[0].id), material: { materialId: PLA.materialId, name: PLA.name } };
};
const place = (part: PartDocument, id: string, name: string, z: number, grounded = false) =>
  ({ id, name, reference: referenceTo(part), positionMm: [0, 0, z] as [number, number, number], rotationRad: [0, 0, 0] as [number, number, number], grounded, metadata: {} });
/** Two plates screwed together, the lower one grounded. */
const bolted = (): AssemblyDocument => {
  const part = plate();
  const assembly = { ...newAssembly('Stack'), parts: [part], instances: [place(part, 'base', 'Base', 0, true), place(part, 'top', 'Top', 5)] };
  return acceptAll(proposeStandardParts(assembly));
};
const payload = (value: number, unit: string): DesignBrief =>
  ({ statement: 'A bracket', templateId: null, requirements: [{ id: 'payload', label: 'Payload', value, unit, provenance: 'user-stated' }] });
const screwsOf = (assembly: AssemblyDocument) => assembly.instances.filter(instance => /socket head/.test(instance.name));

describe('sizing beside studies', () => {
  it('leaves studies and their pending proposals alone, and weighs and sizes the same', () => {
    const plain = bolted();
    const made = createStudy(plain, 'top');
    const studied = putLoad(made.document, made.studyId, {
      id: 'gravity', name: 'Gravity', kind: 'gravity', accelerationMS2: [0, 0, -9.80665], provenance: 'defaulted', reason: 'Standard gravity.',
    });
    const waiting = { ...studied, proposals: [...studied.proposals, {
      id: 'study-load', title: 'Load: sway', rationale: ['Why.'], status: 'pending' as const, requires: [],
      source: { recipeId: 'study-setup', recipeVersion: 1, groupId: 'g', prompt: null, parameters: [] },
      changes: [{ collection: 'studyLoads' as const, studyId: made.studyId, before: null, after: {
        id: 'sway', name: 'Sway', kind: 'gravity' as const, accelerationMS2: [1, 0, 0] as [number, number, number], provenance: 'estimated' as const, reason: 'Why.',
      } }],
    }] };

    expect(massRollUp(waiting)).toEqual(massRollUp(plain));
    const sized = proposeFastenerSizing(waiting);
    const mine = pendingProposals(sized).filter(item => item.id !== 'study-load');
    expect(mine.map(item => item.title)).toEqual(pendingProposals(proposeFastenerSizing(plain)).map(item => item.title));
    const accepted = acceptProposals(sized, mine.map(item => item.id));
    expect(studyFor(accepted, 'top')).toEqual(studyFor(studied, 'top'));
    expect(pendingProposals(accepted).map(item => item.id)).toEqual(['study-load']);
    expect(reopened(accepted)).toEqual(accepted);
  });
});

describe('mass of standard parts', () => {
  it('counts each at its published mass, at the middle of its envelope', () => {
    let assembly = insertItem(newAssembly(), 'motor-nema17-17hs19-2004s1');
    assembly = insertItem(assembly, 'bearing-608zz');
    const mass = massRollUp(assembly);
    expect(mass.massKg).toBeCloseTo(0.39 + 0.0122, 6);
    expect(mass).toMatchObject({ counted: 2, missing: [], unpublished: [], unbuilt: [] });
    const [motor, bearing] = assembly.instances;
    expect(mass.centerMm![0]).toBeCloseTo(bearing.positionMm[0] * 0.0122 / mass.massKg + motor.positionMm[0], 2);
  });

  it('leaves out, and names, a standard part with no published mass', () => {
    let assembly = insertItem(newAssembly(), 'bearing-608zz');
    assembly = insertItem(assembly, 'iso4762-m5x8-8.8');
    const mass = massRollUp(assembly);
    expect(mass.massKg).toBeCloseTo(0.0122, 6);
    expect(mass.unpublished).toEqual(['M5 × 8 socket head cap screw, class 8.8']);
  });

  it('adds standard parts to custom ones', () => {
    const assembly = bolted();
    const custom = massRollUp({ ...assembly, instances: assembly.instances.slice(0, 2) }).massKg;
    const hardware = 4 * (3.45 + 0.44 + 1.23) / 1000;
    expect(massRollUp(assembly).massKg).toBeCloseTo(custom + hardware, 6);
  });
});

describe('sizing the fasteners of a joint', () => {
  it('loads each screw with its share of what hangs beyond the joint, and shows the margin', () => {
    const before = bolted();
    const proposed = proposeFastenerSizing(before);
    expect(proposed.instances).toEqual(before.instances);
    const [joint, ...others] = pendingProposals(proposed);
    expect(others).toEqual([]);
    expect(joint.title).toBe('Base – Top: 4 × M5 within rating');
    const rationale = joint.rationale.join('\n');
    // The top plate and its four washers; the nuts stay with the grounded plate.
    expect(rationale).toContain('Carried: Top, 4 × M5 plain washer');
    expect(rationale).toMatch(/Tension, each screw: .* against 8,230 N: uses .*, margin .*%\. Optimas\./);
    expect(rationale).toMatch(/Shear, each screw: .* against 6,816 N.*Estimate from Fastenal\./);
    expect(rationale).not.toContain('Left out');
    expect(addsGeometry(joint)).toBe(false);

    const accepted = acceptProposal(proposed, joint.id);
    for (const screw of screwsOf(accepted)) expect(screw.demand).toMatchObject({ safetyFactor: 1.5, axialN: expect.any(Number), shearN: expect.any(Number) });
    expect(reopened(accepted)).toEqual(accepted);
    expect(screwsOf(reopenProposal(accepted, joint.id)).every(screw => !screw.demand)).toBe(true);
    expect(() => proposeFastenerSizing(accepted)).toThrow('already up to date');
    expect(() => proposeFastenerSizing(proposed)).toThrow('already waiting');
  });

  it('adds the payload of the brief at the farthest point of what is carried', () => {
    const proposed = proposeFastenerSizing({ ...bolted(), brief: payload(10, 'kg') });
    const [joint] = pendingProposals(proposed);
    expect(joint.rationale[0]).toContain('the 10 kg payload of the brief');
    const demand = screwsOf(acceptProposal(proposed, joint.id))[0].demand!;
    // 98 N shared by four screws is 24.5 N; a payload about 50 mm off the pattern also
    // bends it (more tension) and twists it (more shear).
    expect(demand.shearN!).toBeGreaterThan(40);
    expect(demand.shearN!).toBeLessThan(80);
    expect(demand.axialN!).toBeGreaterThan(24.5 + 98 * 50 / (4 * 40));
    const lines = describeProposal(proposed, joint, 'mm');
    expect(lines).toHaveLength(4);
    expect(lines[0].text).toMatch(/socket head cap screw.*: record axial load [\d.,]+ N and shear load [\d.,]+ N/);
    const pounds = proposeFastenerSizing({ ...bolted(), brief: payload(10, 'lb') });
    expect(screwsOf(acceptAll(pounds))[0].demand!.axialN!).toBeLessThan(demand.axialN!);
  });

  it('says when the screws are over their rating, and which size would carry the load', () => {
    const sized = (kg: number) => pendingProposals(proposeFastenerSizing({ ...bolted(), brief: payload(kg, 'kg') }))[0];
    expect(sized(700).title).toBe('Base – Top: 4 × M5 over rating');
    expect(sized(700).rationale.join(' ')).toMatch(/short by .*With this pattern M6 screws would carry it/);
    expect(sized(1500).rationale.join(' ')).toContain('No screw size in the library carries it');
  });

  it('keeps the safety factor already stated on a screw', () => {
    const assembly = bolted();
    screwsOf(assembly)[0].demand = { safetyFactor: 3, temperatureC: 40 };
    const accepted = acceptAll(proposeFastenerSizing(assembly));
    expect(screwsOf(accepted)[0].demand).toMatchObject({ safetyFactor: 3, temperatureC: 40, axialN: expect.any(Number) });
  });

  it('puts the link on the motor shaft and the motor torque on the motor screws', () => {
    const document = proposeDocument('motor-joint', 'joint with NEMA 17 motor mount', 'Joint') as AssemblyDocument;
    const built = acceptAll(document);
    const proposed = proposeFastenerSizing(built);
    const [joint, ...others] = pendingProposals(proposed);
    expect(others).toEqual([]);
    const rationale = joint.rationale.join('\n');
    expect(joint.title).toMatch(/4 × M3 within rating for the load known$/);
    expect(joint.title).toMatch(/^Motor mount plate – NEMA 17 stepper motor/);
    // The link turns on the shaft, so it hangs on the motor's screws. Neither made part has a material.
    expect(rationale).toMatch(/Left out of the load, mass unknown: .*Output link/);
    expect(rationale).toContain('0.59 N·m from the motor, its holding torque');
    // 590 N·mm of torque on four screws 21.9 mm from the shaft is 6.7 N of shear each.
    const [screw] = screwsOf(acceptProposal(proposed, joint.id));
    expect(screw.demand!.shearN!).toBeGreaterThan(6.7);
  });

  it('does not call a joint covered when one line of screws would have to resist bending', () => {
    const assembly = { ...bolted(), brief: payload(1, 'kg') };
    const middle = screwsOf(assembly).reduce((sum, screw) => sum + screw.positionMm[1], 0) / 4;
    const keep = screwsOf(assembly).filter(screw => screw.positionMm[1] > middle).map(screw => screw.id);
    expect(keep).toHaveLength(2);
    assembly.instances = assembly.instances.filter(instance => !/socket head/.test(instance.name) || keep.includes(instance.id));
    assembly.mates = assembly.mates.filter(mate => mate.ends.every(end => assembly.instances.some(instance => instance.id === end.instanceId)));
    const [joint] = pendingProposals(proposeFastenerSizing(assembly));
    expect(joint.title).toBe('Base – Top: 2 × M5 within rating for the load known');
    expect(joint.rationale.join(' ')).toContain('Not covered: bending: the screws are in one line');
  });

  it('refuses rather than guesses', () => {
    expect(() => proposeFastenerSizing(insertItem(newAssembly(), 'bearing-608zz'))).toThrow('no library screws');
    const floating = bolted();
    floating.instances[0].grounded = false;
    expect(() => proposeFastenerSizing(floating)).toThrow('Anchor the component');
    const loose = insertItem(insertItem(newAssembly(), 'bearing-608zz'), 'iso4762-m5x16-8.8');
    // The screw is well clear of the bearing.
    loose.instances[1].positionMm = [100, 0, 0];
    expect(() => proposeFastenerSizing(loose)).toThrow('is not fastened to anything');
  });
});
