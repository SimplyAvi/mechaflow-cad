import { describe, expect, it } from 'vitest';
import type { StatedNeed } from '../checks/types';
import { insertItem } from '../library/part';
import { editDocument } from '../precision/documentFile';
import { sharedView } from '../library/view';
import { newAssembly, resolvePart, type AssemblyDocument } from '../precision/documents';
import { partWeight } from '../precision/massProperties';
import { addBox, addCable, addLink, addPoint, setMassTarget, updateCable, updatePoint, updateStandIn } from './edit';
import { layoutOf } from './geometry';
import { materialById } from './hollow';
import { jointLoads, type LoadContext } from './loads';
import { massBudget, massTarget, standInMass, WEARABLE_TARGET_KG } from './massBudget';
import { bodyOf, mountOn } from './mounts';
import { followParts, turnIntoPart } from './parts';

const needs = (stated: Record<string, [number, string]> = {}): ReadonlyMap<string, StatedNeed> =>
  new Map(Object.entries(stated).map(([id, [value, unit]]) => [id, { id, value, unit } as unknown as StatedNeed]));
const context = (stated?: Record<string, [number, string]>) => ({ needs: needs(stated), rebuilt: () => null, library: sharedView });
const loadContext = (stated?: Record<string, [number, string]>): LoadContext => ({ ...context(stated), safetyFactor: 1 });

/** A design briefed as a hand, so that only the machine's own loads count. */
const plain = (name = 'Machine'): AssemblyDocument => ({ ...newAssembly(name), brief: { statement: '', templateId: 'hand-robot', requirements: [] } });
const worn = (): AssemblyDocument => ({ ...newAssembly('Arm'), brief: { statement: '', templateId: 'arm-human', requirements: [] } });

/** A shoulder fixed at the origin, an elbow 316 mm along and a hand 341 mm past it; a battery box on the shoulder. */
function arm(base: AssemblyDocument = plain()) {
  const upper = addLink(base, { atMm: [0, 0, 100] }, { atMm: [316, 0, 100] });
  const fore = addLink(upper.assembly, { pointId: upper.toId }, { atMm: [657, 0, 100] });
  const layout = layoutOf(fore.assembly), shoulder = layout.points[0]!.id;
  const battery = addBox(fore.assembly, { pointId: shoulder });
  const hand = addBox(battery.assembly, { pointId: fore.toId });
  return { assembly: hand.assembly, upper: upper.standInId, fore: fore.standInId, shoulder, elbow: upper.toId, tip: fore.toId, battery: battery.standInId, hand: hand.standInId };
}
const withMass = (assembly: AssemblyDocument, id: string, patch: Parameters<typeof updateStandIn>[2]) => updateStandIn(assembly, id, patch);
const line = (assembly: AssemblyDocument, name: string, stated?: Record<string, [number, string]>) => massBudget(assembly, context(stated)).lines.find(item => item.name === name)!;

describe('weighing a stand-in', () => {
  it('takes a stated mass first, then the mass for each metre, then solid PLA for a link, and leaves an envelope with none out', () => {
    const { assembly, upper, battery } = arm();
    const layout = layoutOf(assembly), link = layout.standIns.find(item => item.id === upper)!;
    const pla = 316 * 40 * 10 * 1e-9 * materialById('mat-pla-generic')!.densityKgM3;
    expect(standInMass(layout, link)).toEqual({ kg: pla, basis: 'estimate' });
    const tube = layoutOf(withMass(assembly, upper, { kgPerMetre: 0.214 }));
    const tubed = standInMass(tube, tube.standIns.find(item => item.id === upper)!)!;
    expect(tubed.basis).toBe('material');
    expect(tubed.kg).toBeCloseTo(0.214 * 0.316, 12);
    const stated = layoutOf(withMass(withMass(assembly, upper, { kgPerMetre: 0.214 }), upper, { massKg: 0.2 }));
    expect(standInMass(stated, stated.standIns.find(item => item.id === upper)!)).toEqual({ kg: 0.2, basis: 'stated' });
    expect(standInMass(layout, layout.standIns.find(item => item.id === battery)!)).toBeNull();
  });

  it('weighs a link set as a tube from its section and material, counts it as chosen, and still prefers a typed mass for each metre', () => {
    const { assembly, upper } = arm();
    const section = { outerMm: 30, wallMm: 1.5 }, material = materialById('mat-aluminum-6061-t6')!;
    const tubed = withMass(assembly, upper, { hollow: section, materialId: material.materialId });
    const layout = layoutOf(tubed), link = layout.standIns.find(item => item.id === upper)!;
    const area = Math.PI / 4 * (30 ** 2 - 27 ** 2);
    expect(standInMass(layout, link)).toEqual({ kg: area * 316 * 1e-9 * material.densityKgM3, basis: 'sized' });
    expect(line(tubed, link.name)).toMatchObject({ kind: 'stated', side: 'arm' });
    const typed = layoutOf(withMass(tubed, upper, { kgPerMetre: 0.214 }));
    const typedMass = standInMass(typed, typed.standIns.find(item => item.id === upper)!)!;
    expect(typedMass.basis).toBe('material');
    expect(typedMass.kg).toBeCloseTo(0.214 * 0.316, 12);
  });

  it('refuses a mass for each metre on an envelope, or out of range', () => {
    const { assembly, battery, upper } = arm();
    expect(() => updateStandIn(assembly, battery, { kgPerMetre: 0.2 })).toThrow('for a link');
    expect(() => updateStandIn(assembly, upper, { kgPerMetre: -1 })).toThrow('0 to 10,000');
    expect(layoutOf(updateStandIn(withMass(assembly, upper, { kgPerMetre: 0.2 }), upper, { kgPerMetre: null })).standIns[0]!.kgPerMetre).toBeUndefined();
  });

  it('weighs the joints with the same mass for each metre, so the torques and the budget agree', () => {
    const { assembly, upper, fore, shoulder } = arm();
    const tubes = withMass(withMass(assembly, upper, { kgPerMetre: 0.214 }), fore, { kgPerMetre: 0.178 });
    const typed = withMass(withMass(assembly, upper, { massKg: 0.214 * 0.316 }), fore, { massKg: 0.178 * 0.341 });
    const torque = (current: AssemblyDocument) => jointLoads(current, loadContext()).find(item => item.pointId === shoulder)!;
    expect(torque(tubes).need!.totalNm).toBeCloseTo(torque(typed).need!.totalNm, 9);
    expect(torque(tubes).estimated).toEqual([]);
    expect(torque(assembly).estimated).toEqual(['Link 1', 'Link 2']);
  });
});

describe('the machine mass budget', () => {
  it('adds up chosen parts, allowances and estimates, and sets what rides on the arm against what stays on the back', () => {
    const { assembly, upper, fore, battery, hand } = arm(worn());
    let current = withMass(assembly, upper, { kgPerMetre: 0.214 });
    current = withMass(current, fore, { massKg: 0.2 });
    current = withMass(current, battery, { massKg: 0.63 });
    current = withMass(current, hand, { massKg: 0.135, allowance: true });
    const budget = massBudget(current, context());
    expect(line(current, 'Link 1')).toMatchObject({ side: 'arm', kind: 'stated' });
    expect(line(current, 'Link 1').kg).toBeCloseTo(0.214 * 0.316, 12);
    expect(line(current, 'Link 2')).toMatchObject({ side: 'arm', kind: 'stated', kg: 0.2 });
    expect(line(current, 'Box 1')).toMatchObject({ side: 'back', kind: 'stated', kg: 0.63 });
    expect(line(current, 'Box 2')).toMatchObject({ side: 'arm', kind: 'allowance', kg: 0.135 });
    expect(budget.totalKg).toBeCloseTo(0.214 * 0.316 + 0.2 + 0.63 + 0.135, 9);
    expect(budget.armKg).toBeCloseTo(0.214 * 0.316 + 0.2 + 0.135, 9);
    expect(budget.backKg).toBeCloseTo(0.63, 9);
    expect(budget.byKind.allowance).toBeCloseTo(0.135, 9);
    expect(budget.gaps).toEqual([]);
    expect(budget.marginKg).toBeCloseTo(WEARABLE_TARGET_KG - budget.totalKg, 9);
  });

  it('counts a link weighed from its size as an estimate, and an envelope with no mass as missing', () => {
    const { assembly } = arm();
    const budget = massBudget(assembly, context());
    expect(budget.lines.map(item => item.kind)).toEqual(['estimate', 'estimate']);
    expect(budget.gaps.map(gap => gap.name)).toEqual(['Box 1', 'Box 2']);
    expect(budget.gaps.map(gap => [gap.name, gap.standInId !== null, gap.cableId])).toEqual([['Box 1', true, null], ['Box 2', true, null]]);
    expect(budget.target).toBeNull();
    expect(budget.marginKg).toBeNull();
  });

  it('holds a wearable arm to 5 kg, a target set on the layout over that, and a stated weight limit over both', () => {
    const { assembly } = arm(worn());
    expect(massTarget(assembly, needs())).toEqual({ kg: 5, source: 'default' });
    const set = setMassTarget(assembly, 3.5);
    expect(massTarget(set, needs())).toEqual({ kg: 3.5, source: 'set' });
    expect(massTarget(set, needs({ 'weight-limit': [2, 'kg'] }))).toEqual({ kg: 2, source: 'requirement' });
    expect(massTarget(set, needs({ 'mass-budget': [900, 'g'] }))).toEqual({ kg: 0.9, source: 'requirement' });
    expect(massTarget(setMassTarget(set, null), needs())).toEqual({ kg: 5, source: 'default' });
    expect(() => setMassTarget(set, 0)).toThrow('above 0');
    expect([massBudget(assembly, context()).defaultKg, massBudget(arm().assembly, context()).defaultKg]).toEqual([5, null]);
    // Only a worn design has a default: a machine drawn on its own has no target until one is set.
    expect(massTarget(arm().assembly, needs())).toBeNull();
    expect(massTarget({ ...arm().assembly, measuredReference: { kind: 'forearm', arm: null, readings: [], points: [] } } as unknown as AssemblyDocument, needs())).toEqual({ kg: 5, source: 'default' });
  });

  it('reports the margin below zero when the machine is over', () => {
    const { assembly, battery } = arm(worn());
    const heavy = withMass(assembly, battery, { massKg: 5.5 });
    expect(massBudget(heavy, context()).marginKg).toBeLessThan(0);
  });

  it('weighs a placed part once, by the part itself unless a mass is stated for the stand-in', () => {
    const { assembly, battery, shoulder } = arm();
    const added = insertItem(assembly, 'motor-nema17-17hs19-2004s1'), id = added.instances.at(-1)!.id;
    const mounted = mountOn(added, id, shoulder, true);
    const motorKg = partWeight(resolvePart(mounted, mounted.instances[0]!.reference), undefined, sharedView)!.kg;
    expect(motorKg).toBeGreaterThan(0);
    const budget = massBudget(mounted, context());
    expect(budget.lines.find(item => item.id === id)).toMatchObject({ kind: 'part', kg: motorKg, side: 'back' });
    // An envelope with a part standing in its place is not counted a second time.
    const standIn = insertItem(withMass(assembly, battery, { massKg: 0.63 }), 'motor-nema17-17hs19-2004s1');
    expect(massBudget(standIn, context()).lines.find(item => item.id === battery)!.kg).toBe(0.63);
  });

  it('keeps the mass for each metre of a link after it becomes a part, in the budget and at the joints, until the part is weighed', () => {
    const { assembly, upper, shoulder } = arm();
    const tube = withMass(assembly, upper, { kgPerMetre: 0.214 });
    const made = turnIntoPart(tube, upper).assembly, instanceId = bodyOf(made, upper)!.id;
    const part = resolvePart(made, bodyOf(made, upper)!.reference);
    expect(partWeight(part, undefined, sharedView)!.kg).toBeGreaterThan(0.214 * 0.316 * 2);
    const budget = massBudget(made, context());
    expect(budget.lines.find(item => item.id === instanceId)).toBeUndefined();
    expect(budget.lines.find(item => item.id === upper)).toMatchObject({ kind: 'stated', basis: 'From its mass per metre' });
    expect(budget.lines.find(item => item.id === upper)!.kg).toBeCloseTo(0.214 * 0.316, 12);
    const torque = (current: AssemblyDocument) => jointLoads(current, loadContext()).find(item => item.pointId === shoulder)!.need!.weightNm;
    expect(torque(made)).toBeCloseTo(torque(tube), 9);

    const weighed = followParts(made, () => editDocument(part, draft => { draft.measuredMassKg = 0.05; })).assembly;
    expect(massBudget(weighed, context()).lines.find(item => item.id === instanceId)).toMatchObject({ kind: 'part', kg: 0.05 });
    expect(massBudget(weighed, context()).lines.find(item => item.id === upper)).toBeUndefined();
  });

  it('weighs a cable by its length, the part of it on the arm apart from the part on the back', () => {
    const { assembly, shoulder, elbow, tip } = arm();
    const anchor = addPoint(assembly, [-100, 0, 100], { fixed: true });
    const corded = addCable(anchor.assembly, [anchor.pointId, shoulder, elbow]);
    expect(massBudget(corded.assembly, context()).gaps.map(gap => gap.name)).toContain('Cable 1');
    const weighed = updateCable(corded.assembly, corded.cableId, { kgPerMetre: 0.0074 });
    const lines = massBudget(weighed, context()).lines.filter(item => item.name === 'Cable 1');
    expect(lines.map(item => [item.side, +(item.kg / 0.0074 * 1000).toFixed(1)]).sort()).toEqual([['arm', 316], ['back', 100]]);
    expect(tip).toBeDefined();
  });

  it('moves with a joint: a joint taken away leaves what it carried on the back', () => {
    const { assembly, upper, elbow, shoulder } = arm();
    expect(line(withMass(assembly, upper, { massKg: 1 }), 'Link 1').side).toBe('arm');
    const rigid = updatePoint(updatePoint(assembly, shoulder, { joint: null }), elbow, { joint: null });
    expect(line(withMass(rigid, upper, { massKg: 1 }), 'Link 1').side).toBe('back');
  });
});
