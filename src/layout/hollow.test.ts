import { describe, expect, it } from 'vitest';
import type { StatedNeed } from '../checks/types';
import { sharedView } from '../library/view';
import { saveDocument, parseDocument } from '../precision/documentFile';
import { newAssembly, type AssemblyDocument } from '../precision/documents';
import { STANDARD_GRAVITY } from '../precision/studies';
import { unitsFor } from '../units/units';
import { addCable, addLink, addPoint, updateStandIn } from './edit';
import { layoutOf, linkLengthMm, standInOf } from './geometry';
import { bendingStressMpa, linkKg, materialById, strengthOf, thinnestWall, tubeFigures, tubeKg } from './hollow';
import { hollowLinkIds, lightestWall, linkStrength } from './linkCheck';
import { jointLoads, linkMoment, type LoadContext } from './loads';
import { METRIC } from '../units/units';
import { builtInChecks } from '../checks/providers';
import type { CheckInput } from '../checks/types';

const units = unitsFor('metric');
const context = (safetyFactor = 2): LoadContext => ({ needs: new Map<string, StatedNeed>(), rebuilt: () => null, library: sharedView, safetyFactor });
/** A design briefed as a hand, so only its own loads count: no person lifting. */
const ownLoads = (name: string): AssemblyDocument => ({ ...newAssembly(name), brief: { statement: '', templateId: 'hand-robot', requirements: [] } });

/** A straight arm along X, 500 mm, 100 mm up: a shoulder and an elbow, one link between them with a 1 kg load at the tip. */
function beam() {
  const first = addLink(ownLoads('Machine'), { atMm: [0, 0, 100] }, { atMm: [500, 0, 100] });
  const tip = addLink(first.assembly, { pointId: first.toId }, { atMm: [500.0001 + 1, 0, 100] });
  return { assembly: tip.assembly, link: first.standInId, tipLink: tip.standInId, elbow: first.toId };
}

describe('a tube section', () => {
  it('has the area and modulus of a round tube, and a wall of half its diameter is a rod', () => {
    const tube = tubeFigures({ outerMm: 30, wallMm: 1.5 });
    expect(tube.boreMm).toBe(27);
    expect(tube.areaMm2).toBeCloseTo(Math.PI / 4 * (900 - 729), 6);
    expect(tube.modulusMm3).toBeCloseTo(Math.PI / 32 * (30 ** 4 - 27 ** 4) / 30, 6);
    const rod = tubeFigures({ outerMm: 20, wallMm: 10 });
    expect(rod.boreMm).toBe(0);
    expect(rod.areaMm2).toBeCloseTo(Math.PI * 100, 9);
    expect(rod.modulusMm3).toBeCloseTo(Math.PI * 20 ** 3 / 32, 9);
  });

  it('weighs a 30 x 27 mm carbon-like tube by volume and density', () => {
    // 134.2 mm² at 1600 kg/m³ is the 214 g a metre the study's tube is sold at.
    expect(tubeKg({ outerMm: 30, wallMm: 1.5 }, 1000, 1600)).toBeCloseTo(0.2146, 3);
  });

  it('turns a bending moment into a stress in N/mm²', () => {
    expect(bendingStressMpa(45.6, { outerMm: 30, wallMm: 1.5 })).toBeCloseTo(45600 / tubeFigures({ outerMm: 30, wallMm: 1.5 }).modulusMm3, 6);
  });

  it('holds a brittle material to its tensile strength and one with no figure to nothing', () => {
    expect(strengthOf(materialById('mat-aluminum-6061-t6')!)).toEqual({ mpa: 276, basis: 'yield' });
    expect(strengthOf(materialById('mat-sla-resin-generic')!)).toEqual({ mpa: 55, basis: 'tensile' });
    expect(strengthOf(materialById('mat-eva-foam-generic')!)).toBeNull();
  });
});

describe('the thinnest wall that passes', () => {
  it('finds the first tenth of a millimetre that passes and stops at the floor', () => {
    expect(thinnestWall(0.5, 15, wall => wall >= 1.234)).toBe(1.3);
    expect(thinnestWall(0.5, 15, () => true)).toBe(0.5);
  });

  it('says none when not even a rod passes, and allows a rod', () => {
    expect(thinnestWall(0.5, 15, () => false)).toBeNull();
    expect(thinnestWall(0.5, 15, wall => wall >= 15)).toBe(15);
  });
});

describe('a hollow link in a layout', () => {
  it('weighs as a tube in the material chosen, and a stated mass still wins', () => {
    const { assembly, link } = beam();
    const solid = jointLoads(assembly, context()).find(item => item.name === 'Joint 1')!;
    expect(solid.estimated).toContain('Link 1');
    const tube = updateStandIn(updateStandIn(assembly, link, { hollow: { outerMm: 30, wallMm: 1.5 } }), link, { materialId: 'mat-aluminum-6061-t6' });
    const found = jointLoads(tube, context()).find(item => item.name === 'Joint 1')!;
    expect(found.estimated).not.toContain('Link 1');
    expect(found.sized[0]).toMatch(/^Link 1 \(a hollow tube, 30 mm across with a 1\.5 mm wall, in Aluminum 6061-T6\)/);
    const kg = tubeKg({ outerMm: 30, wallMm: 1.5 }, 500, 2700);
    // Its weight acts at the middle of the link, 250 mm out.
    expect(found.need!.weightNm).toBeGreaterThan(kg * STANDARD_GRAVITY * 0.25 - 1e-6);
    expect(found.need!.weightNm).toBeLessThan(solid.need!.weightNm);
    const stated = jointLoads(updateStandIn(tube, link, { massKg: 1 }), context()).find(item => item.name === 'Joint 1')!;
    expect(stated.sized).toEqual([]);
    expect(stated.need!.weightNm).toBeGreaterThan(1 * STANDARD_GRAVITY * 0.25 - 1e-6);
  });

  it('keeps the bar it was, so turning back to a bar gives the same bar, weight and joint loads', () => {
    const { assembly, link } = beam();
    const bar = standInOf(layoutOf(assembly), link)!;
    expect(bar.shape).toMatchObject({ widthMm: 40, thicknessMm: 10 });
    const tube = updateStandIn(assembly, link, { hollow: { outerMm: 25, wallMm: 2 } });
    expect(standInOf(layoutOf(tube), link)!.shape).toMatchObject({ widthMm: 40, thicknessMm: 10, hollow: { outerMm: 25, wallMm: 2 } });
    const back = updateStandIn(tube, link, { hollow: null });
    const again = standInOf(layoutOf(back), link)!;
    expect(again.shape).not.toHaveProperty('hollow');
    expect(again.shape).toEqual(bar.shape);
    // A 500 mm bar 40 x 10 mm of PLA at 1240 kg/m³ weighs 0.248 kg.
    expect(linkKg(500, again as Parameters<typeof linkKg>[1]).kg).toBeCloseTo(0.248, 6);
    const torques = (current: AssemblyDocument) => jointLoads(current, context()).map(item => item.need?.totalNm);
    expect(torques(back)).toEqual(torques(assembly));
    expect(torques(tube)).not.toEqual(torques(assembly));
    expect(() => updateStandIn(assembly, link, { hollow: { outerMm: 25, wallMm: 13 } })).toThrow('at most half');
    expect(() => updateStandIn(assembly, link, { hollow: { outerMm: 0.5, wallMm: 0.1 } })).toThrow('from 1 mm');
  });

  it('is saved and read back, and a wall past half the tube is refused', () => {
    const { assembly, link } = beam();
    const tube = updateStandIn(updateStandIn(assembly, link, { hollow: { outerMm: 30, wallMm: 1.5 } }), link, { materialId: 'mat-aluminum-6061-t6' });
    expect(parseDocument(JSON.stringify(saveDocument(tube))).document).toEqual(tube);
    const broken = structuredClone(tube);
    (standInOf(broken.layout!, link)!.shape as { hollow: { wallMm: number } }).hollow.wallMm = 20;
    expect(() => saveDocument(broken)).toThrow('at most half');
  });
});

describe('the strength of a hollow link', () => {
  /** A 500 mm aluminium tube held at the shoulder, with 2 kg stated at its tip. */
  function loaded(outerMm = 30, wallMm = 1.5) {
    const { assembly, link, tipLink, elbow } = beam();
    const tube = updateStandIn(updateStandIn(assembly, link, { hollow: { outerMm, wallMm }, massKg: 0.001 }), link, { materialId: 'mat-aluminum-6061-t6' });
    return { assembly: updateStandIn(tube, tipLink, { massKg: 2 }), link, elbow };
  }

  it('takes the moment of what hangs beyond the root, about the axis square to the link', () => {
    const { assembly, link } = loaded();
    const found = linkMoment(assembly, link, context());
    expect(found.ok).toBe(true);
    // 2 kg at 501 mm and the tube's own gram at its middle, held still, then a little more to start the move.
    const still = (2 * 0.5005 + 0.001 * 0.25) * STANDARD_GRAVITY;
    if (found.ok) {
      expect(found.momentNm).toBeGreaterThan(still);
      expect(found.momentNm).toBeLessThan(still * 1.1);
      expect(found.rootName).toBe('Joint 1');
    }
  });

  it('judges the stress against the rating at the design safety factor', () => {
    const { assembly, link } = loaded();
    const found = linkStrength(assembly, link, context(2), units);
    const moment = linkMoment(assembly, link, context(2));
    expect(moment.ok && found.figures!.momentNm).toBe(moment.ok && moment.momentNm);
    expect(found.figures!.stressMpa).toBeCloseTo(bendingStressMpa(found.figures!.momentNm, { outerMm: 30, wallMm: 1.5 }), 9);
    expect(found).toMatchObject({ state: 'pass', figures: { strengthMpa: 276, factor: 2 } });
    expect(found.figures!.margin).toBeCloseTo(276 / (found.figures!.stressMpa * 2), 9);
    // The same tube asked for a larger factor fails.
    expect(linkStrength(assembly, link, context(40), units).state).toBe('fail');
  });

  it('fails a wall too thin and names what to do', () => {
    const thin = loaded(30, 0.05);
    const found = linkStrength(thin.assembly, thin.link, context(2), units);
    expect(found.state).toBe('fail');
    expect(found.fix).toMatch(/Lightest wall/);
  });

  it('does not judge a solid bar or a link with a missing material figure', () => {
    const { assembly, link } = beam();
    expect(linkStrength(assembly, link, context(), units)).toMatchObject({ state: 'not-checked', why: 'Only a hollow link is checked for strength.' });
    const foam = updateStandIn(updateStandIn(assembly, link, { hollow: { outerMm: 30, wallMm: 2 } }), link, { materialId: 'mat-eva-foam-generic' });
    expect(linkStrength(foam, link, context(), units).why).toMatch(/no strength figure/);
    expect(hollowLinkIds(foam)).toEqual([link]);
  });

  it('searches the lightest wall that holds, and shows the mass saved', () => {
    const { assembly, link } = loaded(30, 5);
    const found = lightestWall(assembly, link, context(2), units);
    expect(found.ok).toBe(true);
    if (!found.ok) return;
    expect(found.wallMm).toBeLessThan(5);
    expect(found.savedKg).toBeCloseTo(tubeKg({ outerMm: 30, wallMm: 5 }, 500, 2700) - tubeKg({ outerMm: 30, wallMm: found.wallMm }, 500, 2700), 9);
    expect(found.savedKg).toBeGreaterThan(0);
    // It holds there, and a tenth thinner does not (unless it is the floor).
    const at = (wallMm: number) => linkStrength(updateStandIn(assembly, link, { hollow: { outerMm: 30, wallMm } }), link, context(2), units);
    expect(at(found.wallMm).figures!.margin).toBeGreaterThanOrEqual(1);
    if (found.wallMm > 0.5) expect(at(Math.round((found.wallMm - 0.1) * 10) / 10).figures!.margin).toBeLessThan(1);
  });

  it('says so when no wall holds, and adds mass when the wall now is too thin', () => {
    const { assembly, link } = loaded(10, 1);
    const none = lightestWall(updateStandIn(assembly, link, { massKg: 0.001 }), link, context(1000), units);
    expect(none).toMatchObject({ ok: false });
    const thin = loaded(30, 0.05);
    const found = lightestWall(thin.assembly, thin.link, context(2), units);
    expect(linkStrength(thin.assembly, thin.link, context(2), units).state).toBe('fail');
    expect(found.ok).toBe(true);
    expect(found.ok && found.savedKg).toBeLessThan(0);
  });

  it('is not worked out for an upright link or one held at both ends', () => {
    const up = addLink(ownLoads('Mast'), { atMm: [0, 0, 0] }, { atMm: [0, 0, 400] });
    const tube = updateStandIn(up.assembly, up.standInId, { hollow: { outerMm: 30, wallMm: 2 } });
    const found = linkMoment(tube, up.standInId, context());
    expect(found.ok).toBe(false);
    if (!found.ok) expect(found.why).toMatch(/upright/);
    expect(linkLengthMm(layoutOf(tube), standInOf(layoutOf(tube), up.standInId) as never)).toBe(400);
  });
});

describe('the study arm', () => {
  /** The study's geometry: shoulder to elbow 316 mm, elbow to the load 341 mm, in a design with no brief, so a person lifts 25 lb. */
  function studyArm() {
    const upper = addLink(newAssembly('Arm'), { atMm: [0, 0, 1400] }, { atMm: [316, 0, 1400] });
    const fore = addLink(upper.assembly, { pointId: upper.toId }, { atMm: [657, 0, 1400] });
    return { ...fore, upper: upper.standInId, fore: fore.standInId, elbow: upper.toId };
  }

  it('holds the upper arm to the shoulder joint\'s own torque, which the person lifting 25 lb sets', () => {
    const { assembly, upper } = studyArm();
    const shoulder = jointLoads(assembly, context()).find(item => item.name === 'Joint 1')!;
    const found = linkMoment(assembly, upper, context());
    expect(shoulder.need!.lift).not.toBeNull();
    expect(found.ok && found.momentNm).toBeCloseTo(shoulder.need!.totalNm, 9);
    // The study's 91 N·m for 25 lb at full reach, before the machine's own mass.
    expect(shoulder.need!.totalNm).toBeGreaterThan(80);
  });

  it('stresses a 30 by 1.5 mm upper-arm tube at about 98 N/mm² held straight out, and about half that with a back cable taking the lift', () => {
    const { assembly, upper, elbow } = studyArm();
    const tube = updateStandIn(updateStandIn(assembly, upper, { hollow: { outerMm: 30, wallMm: 1.5 } }), upper, { materialId: 'mat-aluminum-6061-t6' });
    const stress = (document: AssemblyDocument) => {
      const found = linkStrength(document, upper, context(), units);
      return found.figures?.stressMpa ?? Number.NaN;
    };
    expect(stress(tube)).toBeGreaterThan(90);
    expect(stress(tube)).toBeLessThan(105);
    // The study's cable, from behind the shoulder over the elbow to the forearm, counts: its 600 N brings the stress to its ~50.
    const back = addPoint(tube, [-60, 0, 1500], { fixed: true });
    const onForearm = addPoint(back.assembly, [600, 0, 1400]);
    const cabled = addCable(onForearm.assembly, [back.pointId, elbow, onForearm.pointId], 600);
    expect(stress(cabled.assembly)).toBeGreaterThan(45);
    expect(stress(cabled.assembly)).toBeLessThan(58);
  });

  it('holds the forearm to the elbow\'s torque, which is less because less hangs beyond it', () => {
    const { assembly, upper, fore } = studyArm();
    const forearm = linkMoment(assembly, fore, context()), whole = linkMoment(assembly, upper, context());
    expect(forearm.ok && whole.ok && forearm.momentNm < whole.momentNm).toBe(true);
    expect(forearm.ok && forearm.rootName).toBe('Joint 2');
  });
});

describe('the hollow link row of the Checks panel', () => {
  const rows = (document: AssemblyDocument) => builtInChecks.find(item => item.id === 'hollow-links')!
    .run({ document, units: METRIC, library: sharedView, rebuilt: () => null, safetyFactor: { value: 2, basis: 'default' }, stated: new Map() } as unknown as CheckInput);

  it('has a row for each hollow link and none for a bar', () => {
    const { assembly, link } = beam();
    expect(rows(assembly)).toEqual([]);
    const tube = updateStandIn(updateStandIn(assembly, link, { hollow: { outerMm: 30, wallMm: 1.5 } }), link, { materialId: 'mat-aluminum-6061-t6' });
    const [row] = rows(tube);
    expect(row).toMatchObject({ id: `link:${link}`, title: 'Link 1: hollow link strength', state: 'pass', show: { kind: 'layout', itemId: link }, needs: ['safety-factor'] });
    expect(row!.working!.steps.join(' ')).toMatch(/Section: 30 mm across/);
  });

  it('fails one that is too thin, and is not checked where nothing is rated', () => {
    const { assembly, link } = beam();
    const thin = updateStandIn(updateStandIn(assembly, link, { hollow: { outerMm: 30, wallMm: 0.02 } }), link, { massKg: 3 });
    expect(rows(thin)[0]).toMatchObject({ state: 'fail', fix: expect.stringMatching(/Lightest wall/) });
    expect(rows(updateStandIn(thin, link, { materialId: 'mat-eva-foam-generic' }))[0]!.state).toBe('not-checked');
  });
});

describe('the weight of a link by its section', () => {
  it('defaults to PLA and follows the material', () => {
    const { link, assembly } = beam();
    const item = standInOf(layoutOf(assembly), link) as never;
    expect(linkKg(500, item).kg).toBeCloseTo(500 * 40 * 10 * 1e-9 * 1240, 9);
    expect(linkKg(500, item).hollow).toBe(false);
  });
});
