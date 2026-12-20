// Tension cables of a layout. Expected figures come from statics, the capstan equation and the makers'
// published tables, worked here by hand, never from the code under test.
import { describe, expect, it } from 'vitest';
import { builtInChecks } from '../checks/providers';
import type { CheckInput, StatedNeed } from '../checks/types';
import { insertItem } from '../library/part';
import { itemById } from '../library/catalog';
import { motorNeed } from '../library/motorCheck';
import { fingerprintOf, needText } from '../library/motorTorque';
import { sharedView } from '../library/view';
import { parseDocument, saveDocument } from '../precision/documentFile';
import { newAssembly, type AssemblyDocument, type Layout, type LayoutCable } from '../precision/documents';
import { localPoint, setGraspPoint } from '../precision/grasp';
import type { Vec3 } from '../precision/model';
import { STANDARD_GRAVITY } from '../precision/studies';
import { unitsFor } from '../units/units';
import { judgeCable } from './cableCheck';
import { analyzeCable, cableStrength, pulleyRatios, routeCable, totalLoadAt } from './cables';
import { addBox, addCable, addLink, addPoint, movePoint, ropeOf, updateCable, updateFitting, updateStandIn } from './edit';
import { layoutOf } from './geometry';
import { jointLoads, type LoadContext } from './loads';
import { bodyOf, mountOn } from './mounts';
import { turnIntoPart } from './parts';

const units = unitsFor('metric');
const POUND_FORCE = 4.4482216152605;
const context: LoadContext = { needs: new Map(), rebuilt: () => null, library: sharedView, safetyFactor: 1 };
const withPayload = (kg: number): LoadContext => ({ ...context, needs: new Map([['payload', { id: 'payload', value: kg, unit: 'kg' } as unknown as StatedNeed]]) });
/** A design briefed as a hand, which is not worked out for a person lifting, so that only its own loads count. */
const ownLoads = (name: string): AssemblyDocument => ({ ...newAssembly(name), brief: { statement: '', templateId: 'hand-robot', requirements: [] } });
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
    expect(totalLoadAt(both, 'p1')).toBeCloseTo(40, 6);
  });

  it('takes the worse friction in each cable on a shared pulley', () => {
    // Both turn 90 degrees at the origin and share their far run; friction e^(-0.4 * 90 degrees) is let act either way in each.
    const { layout, cable } = strung([...CORNER, [0, 0, -300]], { via: ['p0', 'p1', 'p2'], fittings: [{ pointId: 'p1', kind: 'guide' }] });
    const other: LayoutCable = { ...cable, id: 'c2', name: 'Cable 2', via: ['p3', 'p1', 'p2'] };
    const total = totalLoadAt({ ...layout, cables: [cable, other] }, 'p1');
    const share = Math.exp(-0.4 * Math.PI / 2), runs = [100 * share, 100 / share];
    // The near runs pull opposite ways and cancel, so only the far ones are left.
    for (const a of runs) for (const b of runs) expect(total).toBeGreaterThanOrEqual(a + b - 1e-6);
    expect(total).toBeCloseTo(2 * runs[1]!, 6);
  });

  it('adds every visit of a cable to the same point', () => {
    const { layout, cable } = strung([[0, 0, 0], [300, 0, 0]], { via: ['p0', 'p1', 'p0'], fittings: [{ pointId: 'p1', efficiency: 1 }] });
    const { points } = analyzeCable(layout, cable);
    expect(points.map(point => point.pointId)).toEqual(['p0', 'p1']);
    for (const point of points) expect(point.loadN).toBeCloseTo(200, 6);
  });

  it('bends round a guide from the rim of the pulley before it, not from its centre', () => {
    // The run leaves the 80 mm pulley at its top, level with the guide, and drops straight down past the guide.
    const { layout, cable } = strung([[-300, 0, 40], [0, 0, 0], [50, 0, 40], [50, 0, -300]], { fittings: [{ pointId: 'p1', diameterMm: 80, otherSide: true }, { pointId: 'p2', kind: 'guide', friction: 0.4 }] });
    const bend = analyzeCable(layout, cable).route.bends.find(item => item.pointId === 'p2')!;
    expect(bend.wrapRad).toBeCloseTo(Math.PI / 2, 3);
  });

  it('survives points that all lie in one place', () => {
    const { layout, cable } = strung([[10, 0, 0], [10, 0, 0]], { via: ['p0', 'p1', 'p0'] });
    for (const fittings of [undefined, [{ pointId: 'p1', diameterMm: 20 }]]) {
      const analysis = analyzeCable(layout, { ...cable, fittings });
      for (const point of analysis.points) expect(Number.isFinite(point.loadN)).toBe(true);
    }
  });

  it('says the order it runs in, without a pulley it does not touch', () => {
    const at: Vec3[] = [[-300, 0, 0], [0, 0, 60], [200, 0, 0], [200, 0, -300]];
    const { layout, cable } = strung(at, { fittings: [{ pointId: 'p1', diameterMm: 20, otherSide: true }] });
    const judged = judgeCable(layout, cable, units, 2);
    expect(judged.analysis.route.lifted).toEqual(['p1']);
    expect(judged.analysis.points.map(point => point.pointId)).toEqual(['p0', 'p1', 'p2', 'p3']);
    expect(judged.steps[0]).toContain('It runs Point 1 → Point 3 → Point 4,');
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
    // Without the cable's own diameter nothing can be compared, and a pass says so.
    const bare = made(100, { rope: { construction: 'steel-7x19', breakingN: 5000 }, fittings: [{ pointId: 'p1', diameterMm: 10 }] });
    expect(judgeCable(bare.layout, bare.cable, units, 2)).toMatchObject({ state: 'pass', caution: expect.stringContaining('No diameter is given for the cable') });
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

  it('judges a shared anchor against all the cables on it, whichever of them says what it holds', () => {
    const { layout, cable } = strung([[0, 0, 0], [300, 0, 0]], { rope: rope('cable-ss-7x19-1-8'), fittings: [{ pointId: 'p1', holdsN: 150 }] });
    const { fittings: _, ...bare } = cable, second: LayoutCable = { ...bare, id: 'c2', name: 'Cable 2' };
    expect(judgeCable(layout, cable, units, 1).state).toBe('pass');
    // Two tendons of 100 N put 200 N on an anchor that holds 150 N.
    const both: Layout = { ...layout, cables: [cable, second] };
    for (const each of both.cables) expect(judgeCable(both, each, units, 1)).toMatchObject({ state: 'fail', why: expect.stringContaining('200 N') });
    // Pulling against each other they leave it nothing, but each alone still has to be held.
    const against: Layout = { ...layout, points: [...layout.points, { id: 'p2', name: 'Point 3', atMm: [600, 0, 0] }], cables: [cable, { ...second, via: ['p2', 'p1'] }] };
    expect(judgeCable(against, cable, units, 2).state).toBe('fail');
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
  const first = addLink(ownLoads('Machine'), { atMm: [0, 0, 100] }, { atMm: [200, 0, 100] });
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

  it('gives that tension for the pose the arm is drawn in, not for the level one', () => {
    const { assembly, shoulder, tip } = tendonArm();
    // Drawn 60 degrees up, 200 mm long, with the post 200 mm above the shoulder: 30 degrees between them.
    const raised = movePoint(assembly, tip, [100, 0, 100 + 100 * Math.sqrt(3)]);
    // The weight acts 50 mm out, and the cable passes 200 cos 15 degrees from the shoulder.
    expect(at(raised, shoulder).holds[0]!.tensionN).toBeCloseTo(STANDARD_GRAVITY * 0.05 / (0.2 * Math.cos(Math.PI / 12)), 3);
    // Nearly upright, the cable on the far side would not help, and that does not matter as drawn.
    const upright = movePoint(assembly, tip, [10, 0, 290]);
    expect(at(upright, shoulder).holds[0]!.tensionN).toBeGreaterThan(0);
  });

  it('sets a payload off against a counterweight in that tension', () => {
    const front = addLink(ownLoads('Machine'), { atMm: [0, 0, 100] }, { atMm: [300, 0, 100] });
    const shoulder = layoutOf(front.assembly).points[0]!.id;
    const back = addLink(updateStandIn(front.assembly, front.standInId, { massKg: 0.2 }), { pointId: shoulder }, { atMm: [-150, 0, 100] });
    const tail = addBox(updateStandIn(back.assembly, back.standInId, { massKg: 1e-9 }), { pointId: back.toId });
    const post = addPoint(updateStandIn(tail.assembly, tail.standInId, { massKg: 1, sizeMm: [10, 10, 10] }), [0, 0, 400], { fixed: true });
    const cabled = addCable(post.assembly, [post.pointId, front.toId], 1).assembly;
    const [hold] = jointLoads(cabled, withPayload(0.5)).find(item => item.pointId === shoulder)!.holds;
    // 0.2 kg at 150 mm and the 0.5 kg payload at 300 mm against 1 kg at 150 mm behind, on a cable at 45 degrees 300 mm out.
    const leftNm = STANDARD_GRAVITY * (0.2 * 0.15 + 0.5 * 0.3 - 1 * 0.15);
    expect(hold!.tensionN).toBeCloseTo(leftNm / (0.3 / Math.SQRT2), 4);
  });

  it('gives no tension for a cable that pulls the arm the way it already falls', () => {
    const { assembly, shoulder } = tendonArm(-100);
    expect(at(assembly, shoulder).holds[0]!.tensionN).toBeNull();
    expect(at(assembly, shoulder).cableNm).toBeGreaterThan(0);
  });

  it('gives what the cable takes off the lifting case where a person lifting asks more', () => {
    const { assembly, shoulder } = tendonArm(300, 50);
    const human = { ...assembly, brief: { statement: '', templateId: 'arm-human', requirements: [] } };
    // 50 N at 45 degrees, 200 mm out: it outpulls the bare arm, so the motor holds that down, but helps it lift 25 lb.
    expect(at(assembly, shoulder).cableNm).toBeGreaterThan(0);
    expect(at(human, shoulder).cableNm).toBeCloseTo(-50 * 0.2 / Math.SQRT2, 4);
  });

  it('counts the cable in the check of the motor mounted on that joint', () => {
    const { assembly, shoulder, cableId } = tendonArm(300, 20);
    // A motor on the joint, and a bearing on it for the motor to turn.
    let mounted = assembly;
    for (const item of ['motor-nema17-17hs19-2004s1', 'bearing-608zz']) {
      const added = insertItem(mounted, item);
      mounted = mountOn(added, added.instances.at(-1)!.id, shoulder, true);
    }
    const asked = (current: AssemblyDocument) => {
      const motor = current.instances.find(item => item.name.includes('NEMA 17'))!;
      const found = motorNeed(current, motor, current.mates[0]!.id, context);
      if (!found.ok) throw new Error(found.why);
      return found.need;
    };
    const slack = asked(updateCable(mounted, cableId, { tensionN: 0 })), pulled = asked(mounted);
    expect(slack).toMatchObject({ cables: ['Cable 1'], cableNm: 0 });
    // A slack cable leaves a recorded figure as it was, and is not mentioned.
    const drive = { mateId: mounted.mates[0]!.id, gearRatio: 1, efficiency: 0.9 }, motor = itemById('motor-nema17-17hs19-2004s1')!;
    expect(fingerprintOf(slack, drive, motor)).toBe(fingerprintOf({ ...slack, cables: [] }, drive, motor));
    expect(needText(slack, units)).not.toContain('Cable 1');
    expect(needText(pulled, units)).toContain('more for the pull of Cable 1');
    // The cable at 45° lifts 20/√2 N at 0.2 m, far more than the link and bearing weigh, so the motor holds it down.
    expect(pulled.cableNm).toBeCloseTo(pulled.totalNm - pulled.accelerationNm - (slack.totalNm - slack.accelerationNm), 6);
    expect(pulled.totalNm - pulled.accelerationNm).toBeCloseTo(20 * 0.2 / Math.SQRT2 - slack.weightNm, 4);
  });

  it('hangs the payload on the side of the grasp point, though a tail reaches farther the other way', () => {
    const front = addLink(ownLoads('Machine'), { atMm: [0, 0, 100] }, { atMm: [200, 0, 100] });
    const shoulder = layoutOf(front.assembly).points[0]!.id;
    const back = addLink(front.assembly, { pointId: shoulder }, { atMm: [-400, 0, 100] });
    const motor = insertItem(back.assembly, 'motor-nema17-17hs19-2004s1');
    let made = mountOn(motor, motor.instances.at(-1)!.id, shoulder, true);
    for (const id of [front.standInId, back.standInId]) made = turnIntoPart(made, id).assembly;
    const hand = bodyOf(made, front.standInId)!;
    const gripped = setGraspPoint(made, { instanceId: hand.id, atMm: localPoint(made, hand.id, [200, 0, 100]), basis: 'entered' });
    const post = addPoint(gripped, [0, 0, 300], { fixed: true });
    const cabled = addCable(post.assembly, [post.pointId, front.toId], 1).assembly;
    const mate = cabled.mates.find(item => item.metadata.layoutJoint === shoulder)!;
    const found = motorNeed(cabled, cabled.instances.find(item => item.name.includes('NEMA 17'))!, mate.id, withPayload(5));
    if (!found.ok) throw new Error(found.why);
    expect(found.need.payloadNm).toBeCloseTo(5 * STANDARD_GRAVITY * 0.2, 4);
    // The cable lifts the hand with 1/√2 N at 0.2 m, so it takes that off.
    expect(found.need.cableNm).toBeCloseTo(-0.2 / Math.SQRT2, 4);
    // The Layout panel says the same of that joint.
    const { need } = jointLoads(cabled, withPayload(5)).find(item => item.pointId === shoulder)!;
    expect(need!.payloadNm).toBeCloseTo(5 * STANDARD_GRAVITY * 0.2, 4);
    expect(need!.cableNm).toBeCloseTo(-0.2 / Math.SQRT2, 4);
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

  it('says which carried things its joint figures leave out', () => {
    const { assembly, tip } = tendonArm(300, 50);
    const provider = builtInChecks.find(item => item.id === 'tendons')!;
    const steps = (document: AssemblyDocument) => provider.run({ document, units, library: sharedView, rebuilt: () => null, safetyFactor: { value: 2, basis: 'default' }, stated: new Map() } as unknown as CheckInput)[0]!.working!.steps.join(' ');
    const boxed = addBox(assembly, { pointId: tip });
    expect(steps(boxed.assembly)).toContain('This counts only what has been weighed. Left out, no mass yet: Box 1.');
    expect(steps(updateStandIn(boxed.assembly, boxed.standInId, { massKg: 1 }))).not.toContain('Left out');
  });

  it('lists only the joints a cable crosses, even where another has its name', () => {
    const { assembly, tip } = tendonArm(300, 50);
    const far = addPoint(addPoint(assembly, [500, 0, 0], { fixed: true }).assembly, [600, 0, 0], { fixed: true }).assembly;
    const loose = layoutOf(far).points.slice(-2).map(point => point.id);
    const document = addCable(far, loose, 50).assembly;
    const named = layoutOf(document).cables.reduce((current, cable) => updateCable(current, cable.id, { name: 'Tendon' }), document);
    const provider = builtInChecks.find(item => item.id === 'tendons')!;
    const entries = provider.run({ document: named, units, library: sharedView, rebuilt: () => null, safetyFactor: { value: 2, basis: 'default' }, stated: new Map() } as unknown as CheckInput);
    expect(layoutOf(named).cables[0]!.via).toContain(tip);
    expect(entries.map(entry => entry.working!.steps.some(step => step.startsWith('At Joint 1 the cables')))).toEqual([true, false]);
  });
});
