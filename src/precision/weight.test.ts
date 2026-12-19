import { describe, expect, it } from 'vitest';
import { insertItem } from '../library/part';
import { screwItemId } from '../library/standards';
import { METRIC } from '../units/units';
import { newAssembly, newPart, referenceTo, resolvePart, type AssemblyDocument, type PartDocument, type SystemNode } from './documents';
import { massRollUp, partMassKg, partWeight } from './massProperties';
import { estimatePrint, setProcess, setSetup } from './printing';
import { filamentMm3, FDM_SHELL_MM } from './printedMaterial';
import { solidToCheck, type CheckedSolid } from './findings';
import { newFastenerPart } from './partAuthoring';
import { basisSummary, weightNote } from './WeightFigure';
import { insertComponent } from './placeSources';

/** 100 × 100 × 10 mm, so 100 cm³ and 240 cm² of surface. */
const SIZE: [number, number, number] = [100, 100, 10];
const VOLUME = 100 * 100 * 10, AREA = 2 * (100 * 100 + 2 * 100 * 10);
const PETG = { materialId: 'mat-petg-generic', name: 'Generic PETG printed polymer' };
const PETG_KG_M3 = 1270;

const plate = (name = 'Base plate'): PartDocument => {
  const part = newPart(name), id = `${part.id}-box`;
  part.features = [{ id, kind: 'imported-primitive', name: 'Box', primitive: { kind: 'box', size: SIZE }, metadata: {} }];
  part.body = { id: `${part.id}-body`, featureId: id, color: '#356caa' };
  part.material = PETG;
  return part;
};
const solidKg = VOLUME * 1e-9 * PETG_KG_M3;
const printedKg = (infill: number) => filamentMm3(VOLUME, AREA, infill) * 1e-9 * PETG_KG_M3;

describe('what a part weighs, and on what basis', () => {
  it('counts a part whose process is not decided as solid, with no estimate beside it', () => {
    const weight = partWeight(plate())!;
    expect(weight).toMatchObject({ basis: 'solid', beside: null, infillPercent: null });
    expect(weight.kg).toBeCloseTo(solidKg, 9);
  });

  it('weighs FDM printing at its shell and infill, with the solid figure beside it', () => {
    const part = setProcess(plate(), 'fdm');
    expect(part.manufacturing).toMatchObject({ process: 'fdm', infillPercent: 20 });
    const weight = partWeight(part)!;
    expect(weight.basis).toBe('printed');
    expect(weight.infillPercent).toBe(20);
    expect(weight.kg).toBeCloseTo(printedKg(20), 9);
    expect(weight.kg).toBeLessThan(solidKg);
    expect(weight.beside!.basis).toBe('solid');
    expect(weight.beside!.kg).toBeCloseTo(solidKg, 9);
    // A 1.2 mm shell is most of this thin plate: 28.8 cm³ of shell, and a fifth of the other 71.2 cm³.
    expect(filamentMm3(VOLUME, AREA, 20)).toBeCloseTo(AREA * FDM_SHELL_MM + (VOLUME - AREA * FDM_SHELL_MM) * 0.2, 6);
  });

  it('says nothing is saved by 100% infill, and treats resin and powder as solid', () => {
    const full = setSetup(setProcess(plate(), 'fdm'), { ...setProcess(plate(), 'fdm').manufacturing!, infillPercent: 100 } as never);
    expect(partWeight(full)).toMatchObject({ basis: 'printed', beside: null });
    expect(partWeight(full)!.kg).toBeCloseTo(solidKg, 9);
    for (const process of ['sla', 'sls'] as const) expect(partWeight(setProcess(plate(), process))).toMatchObject({ basis: 'solid', beside: null });
    expect(partWeight(setProcess(plate(), 'cnc-milling'))).toMatchObject({ basis: 'solid' });
  });

  it('uses the same shell and infill as the print estimate lays', async () => {
    const part = setProcess(plate(), 'fdm');
    const made = solidToCheck(part, () => null);
    // No kernel needed for a box: the estimate and the weight read the same triangles.
    const solid = made as CheckedSolid;
    const estimate = estimatePrint(part, solid)!;
    const laid = Number(/About ([\d.]+) cm³ of filament laid/.exec(estimate.assumptions.join(' '))![1]);
    // The estimate states it to three figures in cm³.
    expect(laid).toBeCloseTo(filamentMm3(VOLUME, AREA, 20) / 1000, 1);
  });

  it('counts the mass you measured before any estimate, and keeps the calculation beside it', () => {
    const part = { ...setProcess(plate(), 'fdm'), measuredMassKg: 0.083 };
    const weight = partWeight(part)!;
    expect(weight).toMatchObject({ kg: 0.083, basis: 'measured' });
    expect(weight.beside!.basis).toBe('printed');
    expect(weight.beside!.kg).toBeCloseTo(printedKg(20), 9);
    // A measured part needs no material.
    const bare = { ...plate(), material: null, measuredMassKg: 0.5 };
    expect(partWeight(bare)).toMatchObject({ kg: 0.5, basis: 'measured', beside: null });
    expect(partWeight({ ...plate(), material: null })).toBeNull();
  });

  it('counts a standard part at what its library publishes', () => {
    const assembly = insertItem(newAssembly(), 'bearing-608zz');
    const part = resolvePart(assembly, assembly.instances[0]!.reference);
    expect(partWeight(part)).toMatchObject({ basis: 'published', beside: null });
    expect(partWeight(part)!.kg).toBeCloseTo(0.0122, 9);
  });

  it('says a standard part’s mass is estimated where none is published', () => {
    // No mass is published here for an ISO 4762 M10 × 1.25 screw; its size as solid steel gives one.
    const size = { component: 'screw', type: 'socket-head', thread: 'M10x1.25', lengthMm: 30, grade: '8.8' } as const;
    const weight = partWeight(newFastenerPart(size))!;
    expect(weight).toMatchObject({ basis: 'estimated', beside: null });
    expect(weightNote(weight, METRIC)).toMatch(/^Estimated by the library/);
    const total = massRollUp(insertItem(newAssembly(), screwItemId(size)));
    expect(total.bases.estimated.count).toBe(1);
    expect(basisSummary(total)).toBe('Counted: 1 estimated.');
  });

  it('gives every analysis that uses mass the same figure the part shows', () => {
    for (const part of [plate(), setProcess(plate(), 'fdm'), { ...plate(), measuredMassKg: 0.2 }]) expect(partMassKg(part)).toBe(partWeight(part)!.kg);
  });
});

const node = (id: string, name: string, kind: SystemNode['kind'], parentId: string | null, part: PartDocument | null): SystemNode => ({
  id, parentId, kind, name, role: name, fidelity: 'placeholder', fidelitySource: 'template',
  part: part ? referenceTo(part) : null, origin: null, metadata: {},
});

/** A plan of four parts under two subassemblies, with only some of them placed. */
function planned(): { assembly: AssemblyDocument; parts: PartDocument[] } {
  const parts = [plate('Base plate'), setProcess(plate('Upper link'), 'fdm'), plate('Lower link'), plate('Gripper')];
  let assembly = newAssembly();
  for (const part of parts) assembly = { ...assembly, parts: [...assembly.parts, structuredClone(part)] };
  assembly = { ...assembly, nodes: [
    node('arm', 'Arm', 'subassembly', null, null),
    node('base', 'Base plate', 'part', 'arm', parts[0]!),
    node('upper', 'Upper link', 'part', 'arm', parts[1]!),
    node('hand', 'Hand', 'subassembly', null, null),
    node('lower', 'Lower link', 'part', 'hand', parts[2]!),
    node('gripper', 'Gripper', 'part', 'hand', parts[3]!),
  ] };
  assembly = insertComponent(assembly, parts[0]!).assembly;
  assembly = insertComponent(assembly, parts[1]!).assembly;
  return { assembly, parts };
}

describe('what a total leaves out', () => {
  it('states how many planned parts it counts and names the others', () => {
    const { assembly } = planned();
    const total = massRollUp(assembly);
    expect(total.massKg).toBeCloseTo(solidKg + printedKg(20), 9);
    expect(total.counted).toBe(2);
    expect(total.plan).toEqual({ planned: 4, counted: 2, notCounted: ['Lower link', 'Gripper'] });
    expect(total.bases.solid).toMatchObject({ count: 1 });
    expect(total.bases.printed).toMatchObject({ count: 1 });
    expect(total.bases.printed.kg).toBeCloseTo(printedKg(20), 9);
  });

  it('weighs a subassembly over the parts planned under it', () => {
    const { assembly } = planned();
    const arm = massRollUp(assembly, undefined, undefined, 'arm');
    expect(arm.massKg).toBeCloseTo(solidKg + printedKg(20), 9);
    expect(arm.plan).toEqual({ planned: 2, counted: 2, notCounted: [] });
    const hand = massRollUp(assembly, undefined, undefined, 'hand');
    expect(hand.massKg).toBe(0);
    expect(hand.counted).toBe(0);
    expect(hand.plan).toEqual({ planned: 2, counted: 0, notCounted: ['Lower link', 'Gripper'] });
    expect(massRollUp(assembly, undefined, undefined, 'base').plan).toEqual({ planned: 1, counted: 1, notCounted: [] });
  });

  it('does not count a placed part that has no weight, and has no plan to compare an unplanned assembly with', () => {
    const { assembly, parts } = planned();
    const bare = { ...parts[2]!, material: null };
    const withBare = insertComponent({ ...assembly, parts: assembly.parts.map(part => part.id === bare.id ? bare : part) }, bare).assembly;
    expect(massRollUp(withBare).plan).toEqual({ planned: 4, counted: 2, notCounted: ['Lower link', 'Gripper'] });
    expect(massRollUp(withBare).missing).toEqual(['Lower link']);
    expect(massRollUp(insertComponent(newAssembly(), parts[0]!).assembly).plan).toBeNull();
  });
});
