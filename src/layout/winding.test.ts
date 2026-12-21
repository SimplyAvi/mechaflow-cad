// A motor that winds a cable, on the arm of the 5 kg arm study (src/test/lightArm.ts). Expected figures are the study's, worked there by hand,
// and the others here are worked from statics, never from the code under test.
import { describe, expect, it } from 'vitest';
import { builtInChecks } from '../checks/providers';
import type { CheckInput } from '../checks/types';
import { itemById } from '../library/catalog';
import { motorNeed } from '../library/motorCheck';
import { fingerprintOf, judge, needText, verdictText } from '../library/motorTorque';
import { insertItem } from '../library/part';
import { sharedView } from '../library/view';
import { openDocument, saveDocument } from '../precision/documentFile';
import type { AssemblyDocument } from '../precision/documents';
import { unitsFor } from '../units/units';
import { judgeCable } from './cableCheck';
import { analyzeCable, cableStrength } from './cables';
import { lightArm } from '../test/lightArm';
import { addCable, addPoint, updateCable, updateFitting, updatePoint, windBy } from './edit';
import { layoutOf } from './geometry';
import { jointLoads, jointLoadFor, woundLayout, type LoadContext } from './loads';
import { mountOn, turningMateAt } from './mounts';
import { adviceText, sideAdvice } from './windAdvice';

const units = unitsFor('metric');
const context: LoadContext = { needs: new Map(), rebuilt: () => null, library: sharedView, safetyFactor: 2 };

const at = (assembly: AssemblyDocument, pointId: string, from = context) => jointLoads(assembly, from).find(item => item.pointId === pointId)!;

describe('a motor that winds a cable', () => {
  it('holds 25 lb at 861 N and counts the cable as the motor, not as a pull on its own joint', () => {
    const { assembly, elbow } = lightArm();
    const load = at(assembly, elbow);
    // The study: the elbow cable holds 25 lb at 861 N with 42.7 N·m at the elbow.
    expect(load.winding!.holdN.lift1).toBeGreaterThan(855);
    expect(load.winding!.holdN.lift1).toBeLessThan(867);
    expect(load.need!.totalNm).toBeCloseTo(42.7, 0);
    // Its own cable is the motor's, so it is not a pull on the joint, and the motor has no fixed tension to be set.
    expect(load.cableNm).toBe(0);
    expect(load.cables).toEqual([]);
    expect(load.holds).toEqual([]);
    // Speeding the move up takes more than holding.
    expect(load.winding!.peakN).toBeGreaterThan(load.winding!.holdN.lift1);
    expect(load.winding!.peakN).toBeLessThan(load.winding!.holdN.lift1 * 1.06);
  });

  it('follows the load: little at the drum with an empty hand, and the weight it holds with 25 lb', () => {
    const { assembly, elbow } = lightArm(), { winding } = at(assembly, elbow);
    // The forearm and hand alone, then with the person's arm, then with 25 lb, each over about the same lever.
    expect(winding!.holdN.design0).toBeLessThan(25);
    expect(winding!.holdN.lift0).toBeGreaterThan(winding!.holdN.design0 * 3);
    expect(winding!.holdN.lift1).toBeGreaterThan(winding!.holdN.lift0 * 10);
    // The load asked is the lever times the tension: 861 N through the 49 mm the cable stands off the elbow axis, with friction.
    const need = at(assembly, elbow).need!;
    expect(need.stage!.holdN * need.stage!.ratio * need.stage!.efficiency * 0.025).toBeCloseTo(need.totalNm - need.lift!.accelerationNm, 3);
  });

  it('takes the shoulder motor’s share from about 91 to about 49 N·m with the cable over its pulley', () => {
    const { assembly, shoulder, cableId } = lightArm();
    expect(at(updateCable(assembly, cableId, { drive: null, tensionN: 0 }), shoulder).need!.totalNm).toBeCloseTo(91.0, 0);
    const load = at(assembly, shoulder);
    expect(load.need!.totalNm).toBeCloseTo(48.9, 0);
    expect(load.cables).toEqual(['Elbow cable']);
    expect(load.cableNm).toBeLessThan(-40);
  });

  it('leaves the motor that winds the cable out of what the shoulder carries, though it is mounted at the elbow', () => {
    const { assembly, shoulder, elbow } = lightArm();
    const added = insertItem(assembly, 'motor-nema23-23hs22-2804s');
    const mounted = mountOn(added, added.instances.at(-1)!.id, elbow, true);
    const motor = mounted.instances.at(-1)!.name;
    // The motor's own mass is weighed: the shoulder would carry it if the cable did not take it to the drum.
    const load = at(mounted, shoulder);
    expect(load.pending).toEqual([]);
    expect(load.need!.beyond).not.toContain(motor);
    expect(load.need!.motorsBeyond).toEqual([]);
    expect(load.need!.totalNm).toBeCloseTo(48.9, 0);
    // A motor at the elbow that winds nothing is still carried by the shoulder.
    const unwound = at(updateCable(mounted, layoutOf(mounted).cables[0]!.id, { drive: null }), shoulder);
    expect(unwound.need!.beyond).toContain(motor);
    expect(unwound.need!.motorsBeyond).toEqual([motor]);
  });

  it('warns that the cable under the shoulder pulley raises the shoulder to 137 N·m, and what passing over would change', () => {
    const { assembly, shoulder, cableId } = lightArm({ over: false });
    expect(at(assembly, shoulder).need!.totalNm).toBeCloseTo(137, 0);
    const [warning, ...rest] = sideAdvice(assembly, context);
    expect(rest).toEqual([]);
    expect(warning).toMatchObject({ cableId, jointId: shoulder, jointName: 'Shoulder', pulleyName: 'Shoulder', now: 'under', winds: false });
    expect(warning!.nowFigure).toBeCloseTo(137, 0);
    expect(warning!.flippedFigure).toBeCloseTo(48.9, 0);
    expect(adviceText(warning!, units)).toBe(`Elbow cable passes under Shoulder and adds to what Shoulder needs: ${units.fixed('torque', warning!.nowFigure, { digits: 3 })}. Passing over it would need ${units.fixed('torque', warning!.flippedFigure, { digits: 3 })}.`);
    // Doing as it says gives the figure it said.
    const flipped = updateFitting(assembly, cableId, shoulder, { otherSide: true });
    expect(at(flipped, shoulder).need!.totalNm).toBeCloseTo(warning!.flippedFigure, 6);
    expect(sideAdvice(flipped, context)).toEqual([]);
  });

  it('says nothing of a cable that passes the right side, or that no motor winds', () => {
    const { assembly } = lightArm();
    expect(sideAdvice(assembly, context)).toEqual([]);
    expect(sideAdvice(lightArm({ over: false, wound: false }).assembly, context)).toEqual([]);
  });

  it('warns that a cable that pulls the way gravity does at its own joint cannot hold it, and fails its motor', () => {
    // Under the elbow pulley the cable lowers the forearm.
    const { assembly, elbow, cableId } = lightArm({ elbowOver: true });
    const load = at(assembly, elbow);
    expect(load.winding!.wrongWay).toBe(true);
    expect(load.state).toBeNull();
    const [warning] = sideAdvice(assembly, context);
    expect(warning).toMatchObject({ cableId, jointId: elbow, winds: true });
    expect(adviceText(warning!, units)).toContain('cannot hold the joint');
    const flipped = updateFitting(assembly, cableId, elbow, { otherSide: false });
    expect(at(flipped, elbow).winding!.wrongWay).toBe(false);
  });

  it('counts the cable stage in the motor check: the drum against the pulley, and the pulleys’ share', () => {
    const { assembly, elbow } = lightArm();
    const added = insertItem(assembly, 'motor-nema23-23hs22-2804s');
    const mounted = mountOn(added, added.instances.at(-1)!.id, elbow, true);
    const motor = mounted.instances.at(-1)!;
    const found = motorNeed(mounted, motor, turningMateAt(mounted, elbow)!, context);
    if (!found.ok) throw new Error(found.why);
    const { need } = found, item = itemById('motor-nema23-23hs22-2804s')!;
    // A 100 mm pulley on a 50 mm drum: 2:1. Two ball-bearing pulleys pass on 98% each.
    expect(need.stage).toMatchObject({ drumMm: 50, cable: 'Elbow cable', wrongWay: false });
    expect(need.stage!.ratio).toBeCloseTo(2, 6);
    expect(need.stage!.efficiency).toBeCloseTo(0.98 ** 2, 6);
    const verdict = judge(need, item, { gearRatio: 1, efficiency: 0.9 }, 2)!;
    expect(verdict.capacity.outputNm).toBeCloseTo(1.24 * 2 * 0.98 ** 2, 6);
    expect(verdict.requiredNm).toBeCloseTo(need.totalNm * 2, 6);
    expect(judge({ ...need, stage: undefined }, item, { gearRatio: 1, efficiency: 0.9 }, 2)!.capacity.outputNm).toBeCloseTo(1.24, 6);
    // A gearbox goes before the stage, and the speed comes down by the stage.
    const geared = judge(need, itemById('motor-pololu-37d-30-1')!, { gearRatio: 3, efficiency: 0.9 }, 2)!;
    expect(geared.capacity.outputNm).toBeCloseTo(0.98 * 3 * 0.9 * 2 * 0.98 ** 2, 6);
    expect(geared.capacity.speedRpm).toBeCloseTo(330 / 3 / 2, 6);
    expect(needText(need, units)).toContain('Elbow cable is wound by this motor on a 50 mm drum');
    expect(verdictText(verdict, need, units)).toContain('and the cable stage 2:1 at 96%');
    // The recorded check goes out of date when the stage changes.
    const drive = { mateId: 'm', gearRatio: 1, efficiency: 0.9 };
    expect(fingerprintOf(need, drive, item)).not.toBe(fingerprintOf({ ...need, stage: { ...need.stage!, ratio: 3 } }, drive, item));
    // The motor check asks the same of the joint as the Layout panel does.
    expect(jointLoadFor(mounted, elbow, motor, turningMateAt(mounted, elbow)!, context)!.need!.stage).toEqual(need.stage);
  });

  it('judges the cable’s strength at the most its motor pulls, and draws no tension of its own', () => {
    const { assembly, elbow, cableId } = lightArm();
    const loads = jointLoads(assembly, context), layout = layoutOf(assembly);
    const strung = woundLayout(layout, loads), cable = strung.cables.find(item => item.id === cableId)!;
    expect(cable.tensionN).toBeCloseTo(loads.find(load => load.pointId === elbow)!.winding!.peakN, 9);
    const analysis = analyzeCable(strung, cable);
    // The study: peak about 896 N, which the 5x design factor asks 4,480 N of, against 8,185 N held.
    expect(analysis.highestN).toBeGreaterThan(cable.tensionN);
    expect(cableStrength(analysis, 2)).toMatchObject({ passes: true });
    expect(cableStrength(analysis, 2).takesN).toBeGreaterThan(4400);
    expect(judgeCable(strung, cable, units, 2).steps.join(' ')).toContain('The motor at Elbow winds it on a 50 mm drum at Drum');
    // The stored tension is not used for a wound cable.
    expect(woundLayout(layoutOf(updateCable(assembly, cableId, { tensionN: 5 })), loads).cables[0]!.tensionN).toBeCloseTo(cable.tensionN, 9);
  });

  it('lets two motors wind two cables that cross each other’s joints, until both agree', () => {
    const { assembly, shoulder, elbow, cableId } = lightArm();
    // A second cable from a post above the shoulder to the elbow, wound by the shoulder motor.
    const post = addPoint(assembly, [0, 0, 1700], { fixed: true, name: 'Post' });
    const second = addCable(post.assembly, [post.pointId, elbow], 1);
    const both = updateCable(second.assembly, second.cableId, { name: 'Shoulder cable', drive: windBy(shoulder, 50) });
    const loads = jointLoads(both, context);
    const lift = loads.find(load => load.pointId === shoulder)!, forearm = loads.find(load => load.pointId === elbow)!;
    // The elbow's cable is as before, since the second does not cross the elbow.
    expect(forearm.winding!.holdN.lift1).toBeCloseTo(at(assembly, elbow).winding!.holdN.lift1, 6);
    // The shoulder motor holds what the elbow cable leaves, through the lever of the second: 217.5 mm from the shoulder, no pulleys.
    const standOff = 94800 / Math.hypot(316, 300) / 1000;
    expect(lift.winding!.cableId).not.toBe(cableId);
    expect(lift.winding!.holdN.lift1 * standOff).toBeCloseTo(lift.need!.totalNm - lift.need!.lift!.accelerationNm, 3);
    expect(lift.need!.stage!.efficiency).toBeCloseTo(1, 9);
    expect(lift.need!.stage!.ratio).toBeCloseTo(standOff / 0.025, 6);
    expect(lift.cables).toEqual(['Elbow cable']);
  });

  it('is let go when its joint stops being a turning joint, and a joint winds one cable', () => {
    const { assembly, shoulder, elbow, cableId, drum } = lightArm();
    expect(layoutOf(updatePoint(assembly, elbow, { joint: null })).cables[0]!.drive).toBeUndefined();
    expect(() => updateCable(assembly, cableId, { drive: windBy(drum) })).toThrow('A motor winds a cable at a turning joint.');
    const second = addCable(assembly, [drum, shoulder], 1);
    const taken = updateCable(second.assembly, second.cableId, { drive: windBy(elbow, 40) });
    expect(layoutOf(taken).cables.map(cable => cable.drive)).toEqual([undefined, { pointId: elbow, drumDiameterMm: 40 }]);
    expect(saveDocument(openDocument(saveDocument(taken)).document)).toEqual(saveDocument(taken));
  });

  it('puts the strength, the side and the stage in the Checks panel', () => {
    const { assembly } = lightArm({ over: false });
    const input = { document: assembly, library: sharedView, units, rebuilt: () => null, safetyFactor: { value: 2 }, stated: new Map() } as unknown as CheckInput;
    const entries = builtInChecks.flatMap(provider => provider.id === 'tendons' ? provider.run(input) : []);
    expect(entries).toHaveLength(1);
    expect(entries[0]!.state).toBe('pass');
    expect(entries[0]!.caution).toContain('Elbow cable passes under Shoulder and adds to what Shoulder needs');
    expect(entries[0]!.working!.steps.join(' ')).toContain('is wound by this motor on a 50 mm drum');
  });
});
