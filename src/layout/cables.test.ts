// Tension cables of a layout. Expected figures come from statics, the capstan equation and the makers'
// published tables, worked here by hand, never from the code under test.
import { describe, expect, it } from 'vitest';
import { builtInChecks } from '../checks/providers';
import type { CheckInput } from '../checks/types';
import { insertItem } from '../library/part';
import { itemById } from '../library/catalog';
import { fingerprintOf, needText, torqueNeed } from '../library/motorTorque';
import { sharedView } from '../library/view';
import { parseDocument, saveDocument } from '../precision/documentFile';
import { newAssembly, type AssemblyDocument, type Layout, type LayoutCable } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import { STANDARD_GRAVITY } from '../precision/studies';
import { unitsFor } from '../units/units';
import { judgeCable } from './cableCheck';
import { analyzeCable, cableStrength, pulleyRatios, routeCable, totalPointLoads } from './cables';
import { addCable, addLink, addPoint, movePoint, ropeOf, updateCable, updateFitting } from './edit';
import { layoutOf } from './geometry';
import { jointLoads, type LoadContext } from './loads';
import { mountOn } from './mounts';

const units = unitsFor('metric');
const POUND_FORCE = 4.4482216152605;
const context: LoadContext = { needs: new Map(), rebuilt: () => null, library: sharedView, safetyFactor: 1 };
const rope = (id: string) => ropeOf(itemById(id)!);

/** Fixed points and one cable through them, in order. */
function strung(at: Vec3[], cable: Partial<LayoutCable> = {}): { layout: Layout; cable: LayoutCable } {
  const made: LayoutCable = { id: 'c1', name: 'Cable 1', via: at.map((_, i) => `p${i}`), tensionN: 100, ...cable };
  return { layout: { points: at.map((atMm, i) => ({ id: `p${i}`, name: `Point ${i + 1}`, atMm, fixed: true })), standIns: [], cables: [made] }, cable: made };
}
const loads = (layout: Layout, cable: LayoutCable) => analyzeCable(layout, cable).points.map(point => point.loadN);
/** Down to a corner and along: the cable turns 90° at the middle point. */
const CORNER: Vec3[] = [[0, 0, 300], [0, 0, 0], [300, 0, 0]];
/** Out along the top of a pulley and back along its underside: it turns 180°. */
const UTURN: Vec3[] = [[-300, 0, 50], [0, 0, 0], [-300, 0, -50]];

describe('what a cable carries', () => {
  it('pulls its own tension on each anchor, and on a pulley the sum of the two runs, with friction either way', () => {
    const { layout, cable } = strung(CORNER);
    const [start, pulley, end] = loads(layout, cable);
    // A ball-bearing pulley passes on 98%, so the far run is 98 N or 100/0.98 N, whichever end drives.
    expect(start).toBeCloseTo(100, 6);
    expect(pulley).toBeCloseTo(Math.hypot(100, 100 / 0.98), 6);
    expect(end).toBeCloseTo(100 / 0.98, 6);
    expect(analyzeCable(layout, cable)).toMatchObject({ lowestN: 98, lengthMm: 600 });
    expect(loads(layout, { ...cable, fittings: [{ pointId: 'p1', efficiency: 1 }] })[1]).toBeCloseTo(100 * Math.SQRT2, 6);
  });

  it('loses the capstan share round a fixed guide', () => {
    const { layout, cable } = strung(CORNER, { rope: rope('cable-amsteel-blue-1-8'), fittings: [{ pointId: 'p1', kind: 'guide' }] });
    // e^(-μθ) with μ 0.1 for HMPE on steel, over a quarter turn.
    expect(analyzeCable(layout, cable).lowestN).toBeCloseTo(100 * Math.exp(-0.1 * Math.PI / 2), 6);
    const rough = { ...cable, fittings: [{ pointId: 'p1', kind: 'guide' as const, friction: 0.3 }] };
    expect(analyzeCable(layout, rough).highestN).toBeCloseTo(100 * Math.exp(0.3 * Math.PI / 2), 6);
  });

  it('runs tangent to a pulley with a diameter and reads how far round it goes', () => {
    const { layout, cable } = strung(UTURN, { fittings: [{ pointId: 'p1', diameterMm: 100 }] });
    const analysis = analyzeCable(layout, cable);
    expect(analysis.route.bends[0]!.wrapRad).toBeCloseTo(Math.PI, 6);
    // Two straight runs of 300 mm and half the rim.
    expect(analysis.lengthMm).toBeCloseTo(600 + 50 * Math.PI, 6);
    // Both runs pull the same way, so the axle takes their sum.
    expect(analysis.points[1]!.loadN).toBeCloseTo(100 + 100 / 0.98, 4);
  });

  it('adds the cables on one point as forces', () => {
    const { layout, cable } = strung([[100, 0, 0], [0, 0, 0]]);
    const against: LayoutCable = { id: 'c2', name: 'Cable 2', via: ['p2', 'p1'], tensionN: 60 };
    const both: Layout = { ...layout, points: [...layout.points, { id: 'p2', name: 'Point 3', atMm: [-100, 0, 0] }], cables: [cable, against] };
    expect(totalPointLoads(both).get('p1')).toBeCloseTo(40, 6);
  });
});

describe('whether a cable holds', () => {
  const made = (tensionN: number, more: Partial<LayoutCable> = {}) => strung(CORNER, { tensionN, rope: rope('cable-ss-7x19-1-8'), fittings: [{ pointId: 'p1', efficiency: 1, diameterMm: 80 }], ...more });

  it('holds a fifth of the published breaking strength at end fittings that keep 80% of it', () => {
    // 1/8 in 7×19 stainless breaks at 1,760 lbf.
    const allowed = 1760 * POUND_FORCE * 0.8 / 5;
    const under = made(Math.floor(allowed) - 1), over = made(Math.ceil(allowed) + 1);
    expect(judgeCable(under.layout, under.cable, units, 2)).toMatchObject({ state: 'pass' });
    const failed = judgeCable(over.layout, over.cable, units, 2);
    expect(failed.state).toBe('fail');
    expect(failed.why).toContain('Cable tension');
    expect(failed.fix).toBeTruthy();
    // The project's safety factor takes over where it asks for more than the design factor.
    expect(cableStrength(analyzeCable(under.layout, under.cable), 8)).toMatchObject({ factor: 8, passes: false });
  });

  it('judges pulleys by the maker’s diameters for the construction', () => {
    const judged = (diameterMm: number) => {
      const { layout, cable } = made(100, { fittings: [{ pointId: 'p1', diameterMm }] });
      return judgeCable(layout, cable, units, 2);
    };
    // 7×19 asks at least 18 times its 3.175 mm (57 mm) and recommends 24 times (76 mm).
    // An undersized pulley fails the cable, and says nothing about the project's safety factor.
    expect(judged(40)).toMatchObject({ state: 'fail', judged: false });
    expect(judged(60)).toMatchObject({ state: 'pass', caution: expect.stringContaining('below the recommended size') });
    expect(judged(80).caution).toBeUndefined();
    const braid = strung(CORNER, { rope: rope('cable-amsteel-blue-1-8'), fittings: [{ pointId: 'p1', diameterMm: 20 }] });
    expect(pulleyRatios(braid.cable, routeCable(braid.layout, braid.cable))[0]).toMatchObject({ minimumRatio: null, recommendedRatio: null });
  });

  it('judges anchors and pulleys against what they are said to hold, at the project’s safety factor', () => {
    const { layout, cable } = made(100, { fittings: [{ pointId: 'p2', holdsN: 150 }] });
    expect(judgeCable(layout, cable, units, 1).state).toBe('pass');
    const failed = judgeCable(layout, cable, units, 2);
    expect(failed.state).toBe('fail');
    expect(failed.why).toContain('Point 3, anchor');
  });

  it('is not checked without a breaking strength, and only noted while slack', () => {
    const bare = strung(CORNER);
    expect(judgeCable(bare.layout, bare.cable, units, 2)).toMatchObject({ state: 'not-checked', judged: false });
    const slack = made(0);
    expect(judgeCable(slack.layout, slack.cable, units, 2)).toMatchObject({ state: 'note', judged: false });
  });
});

/** A 200 mm arm along X on a shoulder, with a 1 kg link and a cable to a post. */
function tendonArm(postZ = 300, tensionN = 1) {
  const first = addLink(newAssembly('Machine'), { atMm: [0, 0, 100] }, { atMm: [200, 0, 100] });
  const post = addPoint(first.assembly, [0, 0, postZ], { fixed: true });
  const cabled = addCable(post.assembly, [post.pointId, first.toId], tensionN);
  const assembly = { ...cabled.assembly, layout: { ...cabled.assembly.layout!, standIns: cabled.assembly.layout!.standIns.map(item => ({ ...item, massKg: 1 })) } };
  return { assembly: assembly as AssemblyDocument, shoulder: layoutOf(assembly).points[0]!.id, tip: first.toId, cableId: cabled.cableId };
}
const at = (assembly: AssemblyDocument, pointId: string) => jointLoads(assembly, context).find(item => item.pointId === pointId)!;

describe('a cable and the joint it crosses', () => {
  it('gives the tension that holds the joint with no motor, and setting it leaves the motor only the acceleration', () => {
    const { assembly, shoulder, cableId } = tendonArm();
    // 1 kg at 100 mm, against a cable at 45° acting 200 mm out.
    const tension = STANDARD_GRAVITY * 0.1 / (0.2 / Math.SQRT2);
    const [hold] = at(assembly, shoulder).holds;
    expect(hold).toMatchObject({ cableId, name: 'Cable 1' });
    expect(hold!.tensionN).toBeCloseTo(tension, 4);
    const need = at(updateCable(assembly, cableId, { tensionN: tension }), shoulder).need!;
    expect(need.totalNm - need.accelerationNm).toBeCloseTo(0, 6);
  });

  it('gives no tension for a cable that pulls the arm the way it already falls', () => {
    const { assembly, shoulder } = tendonArm(-100);
    expect(at(assembly, shoulder).holds[0]!.tensionN).toBeNull();
    expect(at(assembly, shoulder).cableNm).toBeGreaterThan(0);
  });

  it('counts the cable in the check of the motor mounted on that joint', () => {
    const { assembly, shoulder, cableId } = tendonArm(300, 5);
    // A motor on the joint, and a bearing on it for the motor to turn.
    let mounted = assembly;
    for (const item of ['motor-nema17-17hs19-2004s1', 'bearing-608zz']) {
      const added = insertItem(mounted, item);
      mounted = mountOn(added, added.instances.at(-1)!.id, shoulder, true);
    }
    const motorNeed = (current: AssemblyDocument) => {
      const found = torqueNeed(current, current.mates[0]!.id, context.needs, context.rebuilt, context.library);
      if (!found.ok) throw new Error(found.why);
      return found.need;
    };
    const slack = motorNeed(updateCable(mounted, cableId, { tensionN: 0 })), pulled = motorNeed(mounted);
    expect(slack).toMatchObject({ cables: ['Cable 1'], cableNm: 0 });
    // A slack cable leaves a recorded figure as it was, and is not mentioned.
    const drive = { mateId: mounted.mates[0]!.id, gearRatio: 1, efficiency: 0.9 }, motor = itemById('motor-nema17-17hs19-2004s1')!;
    expect(fingerprintOf(slack, drive, motor)).toBe(fingerprintOf({ ...slack, cables: [] }, drive, motor));
    expect(needText(slack, units)).not.toContain('Cable 1');
    expect(needText(pulled, units)).toContain('more for the pull of Cable 1');
    // The cable at 45° lifts 5/√2 N at 0.2 m, far more than the bearing weighs, so the motor holds it down.
    expect(pulled.cableNm).toBeCloseTo(pulled.totalNm - pulled.accelerationNm - (slack.totalNm - slack.accelerationNm), 6);
    expect(pulled.totalNm - pulled.accelerationNm).toBeCloseTo(5 * 0.2 / Math.SQRT2 - slack.weightNm, 4);
  });

  it('follows a change of the drawing', () => {
    const { assembly, shoulder, tip } = tendonArm(300, 5);
    const before = at(assembly, shoulder).cableNm;
    expect(at(movePoint(assembly, tip, [200, 0, 250]), shoulder).cableNm).not.toBeCloseTo(before, 3);
  });
});

describe('saving and checking cables', () => {
  it('saves what a cable is made of and runs over, and reads it back', () => {
    const { assembly, cableId, tip } = tendonArm();
    let next = updateCable(assembly, cableId, { rope: rope('cable-ss-7x19-3-32'), safetyFactor: 8, terminationShare: 0.9 });
    next = updateFitting(next, cableId, tip, { holdsN: 500 });
    expect(parseDocument(JSON.stringify(saveDocument(next))).document).toEqual(next);
    // A setting cleared, or put back to what it is anyway, leaves nothing behind.
    const cleared = updateCable(updateFitting(next, cableId, tip, { holdsN: null, kind: 'bearing' }), cableId, { rope: null, safetyFactor: null, terminationShare: null });
    expect(cleared.layout!.cables[0]).toEqual(assembly.layout!.cables[0]);
  });

  it('puts one row in Checks for each cable, pointing back at it', () => {
    const { assembly, cableId } = tendonArm(300, 50);
    const document = updateCable(assembly, cableId, { rope: rope('cable-ss-7x19-3-32') });
    const provider = builtInChecks.find(item => item.id === 'tendons')!;
    const [entry, ...rest] = provider.run({ document, units, library: sharedView, rebuilt: () => null, safetyFactor: { value: 2, basis: 'default' }, stated: new Map() } as unknown as CheckInput);
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({ title: 'Cable 1: tension cable strength', state: 'pass', needs: ['safety-factor'], show: { kind: 'layout', itemId: cableId } });
    expect(entry!.figures!.rows.map(row => row.name)).toEqual(['Cable tension']);
    expect(entry!.working!.steps.join(' ')).toContain('At Joint 1 the cables add');
  });
});
