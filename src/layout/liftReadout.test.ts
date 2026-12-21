// "This arm can lift X": the motor check solved backwards. The study's figures (docs/motor-torque.md#what-the-arm-can-lift) are 26 lb with the
// arm straight out and 14.5 lb with the elbow bent (the study's 27 lb had the cable wrapping the elbow pulley, which a hanging upper arm does not allow); the others are worked here from statics and Winter's segment figures, never from the
// code under test.
import { describe, expect, it } from 'vitest';
import { liftKgOf, nioshLimitKg, poundsText, pounds, RATED_BENT_LB, RATED_REACH_LB } from '../library/lifting';
import { setMotorDrive } from '../library/motorTorque';
import { insertItem } from '../library/part';
import { sharedView } from '../library/view';
import { openDocument, saveDocument } from '../precision/documentFile';
import { newAssembly, type AssemblyDocument } from '../precision/documents';
import { STANDARD_GRAVITY } from '../precision/studies';
import { lightArm, poweredArm } from '../test/lightArm';
import { addLink, changeLayout, setLiftLoad, updateCable, updateFitting, updatePoint, updateStandIn } from './edit';
import { turnIntoPart } from './parts';
import type { StatedNeed } from '../checks/types';
import { addStarter } from './starter';
import { liftReadout, mostThatHolds } from './liftReadout';
import { poseHung } from './bentPose';
import { elbowOf, jointLoads, type LoadContext } from './loads';
import { layoutOf } from './geometry';
import { mountOn } from './mounts';

const context: LoadContext = { needs: new Map(), rebuilt: () => null, library: sharedView, safetyFactor: 2 };
const lb = (kg: number | null) => kg! / 0.45359237;

describe('solving the motor check backwards', () => {
  it('finds the load a straight line of torque to spare runs out at, in a few tries', () => {
    let tries = 0;
    const found = mostThatHolds(kg => { tries++; return 80 - 3 * kg; }, { startKg: 11.34 });
    expect(found.kg).toBeCloseTo(80 / 3, 6);
    expect(found.capped).toBe(false);
    expect(tries).toBeLessThanOrEqual(5);
  });

  it('finds the load where the line bends, and one that holds nothing, or everything', () => {
    // Twice as steep past 20 kg, as when a cable stops helping.
    const bent = mostThatHolds(kg => 100 - 2 * kg - 2 * Math.max(0, kg - 20), { startKg: 11.34 });
    expect(bent.kg).toBeCloseTo(35, 2);
    expect(mostThatHolds(() => -1, { startKg: 11.34 })).toEqual({ kg: 0, capped: false });
    expect(mostThatHolds(kg => kg > 0 ? -Infinity : 5, { startKg: 11.34 }).kg).toBe(0);
    expect(mostThatHolds(kg => 10 + kg, { startKg: 11.34, ceilingKg: 400 })).toEqual({ kg: 400, capped: true });
  });

  it('never reports a load that fails, to the step it looks to', () => {
    // A margin that is not a line at all: the answer holds, and a hundredth of a pound more does not.
    const margin = (kg: number) => 50 - kg ** 1.5;
    const { kg } = mostThatHolds(margin, { startKg: 11.34 });
    expect(margin(kg)).toBeGreaterThanOrEqual(-1e-9);
    expect(margin(kg + 0.01)).toBeLessThan(0);
  });
});

describe('what the study arm can lift', () => {
  it('lifts 26 lb with the arm straight out and 14.5 lb with the elbow bent, both held by the shoulder motor, the bent figure short of its 25 lb rating', () => {
    const { assembly } = poweredArm();
    const readout = liftReadout(assembly, context)!;
    expect(lb(readout.reach.maxKg)).toBeGreaterThan(25.6);
    expect(lb(readout.reach.maxKg)).toBeLessThan(26.6);
    expect(readout.reach.limit!.name).toBe('Shoulder');
    // Worked by hand (docs/motor-torque.md): with the upper arm hanging, the elbow cable runs straight from the shoulder pulley to its
    // anchor, 117 mm from the elbow, so at 25 lb it holds the forearm with 365 N and takes only 18 N·m of the shoulder's load.
    expect(lb(readout.bent!.maxKg)).toBeGreaterThan(13.5);
    expect(lb(readout.bent!.maxKg)).toBeLessThan(15.5);
    expect(readout.bent!.limit!.name).toBe('Shoulder');
    expect(readout.bent!.joints.find(joint => joint.name === 'Elbow')!.maxKg).toBeGreaterThan(pounds(RATED_BENT_LB));
    expect(readout.reach.maxKg!).toBeGreaterThan(pounds(RATED_REACH_LB));
    expect(readout.bent!.maxKg!).toBeLessThan(pounds(RATED_BENT_LB));
    // The hand is 66 cm from the shoulder stretched out and 34 cm from the elbow bent.
    expect(readout.reach.handM).toBeCloseTo(0.658, 3);
    expect(readout.bent!.handM).toBeCloseTo(0.342, 3);
    expect(readout.loadKg).toBeCloseTo(pounds(25), 9);
    expect(readout.reach.slow).toEqual([]);
  });

  it('is the load at which each motor check only just holds, counting the cable stage', () => {
    const { assembly, shoulder, elbow } = poweredArm();
    const readout = liftReadout(assembly, context)!;
    for (const [pointId, found] of [[shoulder, readout.reach.joints[0]!], [elbow, readout.reach.joints[1]!]] as const) {
      expect(found.pointId).toBe(pointId);
      const at = (kg: number) => jointLoads({ ...assembly, liftLoadKg: kg }, context).find(load => load.pointId === pointId)!;
      // The motor check at that load asks what the motor gives, through its cable stage: nothing to spare, and a little more fails.
      const just = at(found.maxKg).verdict!, over = at(found.maxKg * 1.01).verdict!;
      expect(just.requiredNm).toBeCloseTo(just.capacity.outputNm, 4);
      expect(just.capacity.stage).not.toBeNull();
      expect(just.torque).toBe(true);
      expect(over.torque).toBe(false);
    }
  });

  it('does not depend on the load the motors are being checked at, which only moves their verdicts', () => {
    const { assembly } = poweredArm();
    const heavy = setLiftLoad(assembly, pounds(40));
    expect(liftKgOf(heavy)).toBeCloseTo(pounds(40), 9);
    const [plain, set] = [liftReadout(assembly, context)!, liftReadout(heavy, context)!];
    expect(set.reach.maxKg).toBeCloseTo(plain.reach.maxKg!, 3);
    expect(set.bent!.maxKg).toBeCloseTo(plain.bent!.maxKg!, 3);
    expect(set.loadKg).toBeCloseTo(pounds(40), 9);
    const states = (document: AssemblyDocument) => jointLoads(document, context).map(load => load.state);
    expect(states(assembly)).toEqual(['pass', 'pass']);
    expect(states(heavy)).toEqual(['fail', 'fail']);
    // Taking the load back to the default takes the field away.
    expect(setLiftLoad(heavy, null).liftLoadKg).toBeUndefined();
  });

  it('lifts less with a motor that does not wind a cable, which is what the stage gives', () => {
    const { assembly, elbow } = poweredArm();
    const wound = liftReadout(assembly, context)!.reach.joints.find(joint => joint.pointId === elbow)!.maxKg;
    const direct = liftReadout(updateCable(assembly, layoutOf(assembly).cables[0]!.id, { drive: null }), context)!.reach.joints.find(joint => joint.pointId === elbow)!.maxKg;
    // Fixed on the joint, the same motor holds a fraction of that: the study's "3 lb against 26".
    expect(direct).toBeLessThan(wound / 1.8);
  });

  it('lifts nothing in either pose when the shoulder cable already pulls the wrong way with the arm as drawn, and blames no bend', () => {
    const arm = poweredArm();
    const assembly = updateFitting(arm.assembly, arm.shoulderCableId, arm.shoulder, { otherSide: false });
    const drawn = jointLoads(assembly, context).find(load => load.pointId === arm.shoulder)!.verdict!;
    expect(drawn.wrongWay).toBe(true);
    const readout = liftReadout(assembly, context)!;
    expect(readout.reach).toMatchObject({ maxKg: 0, limit: { name: 'Shoulder', wrongWay: true } });
    expect(readout.bent).toMatchObject({ maxKg: 0, limit: { name: 'Shoulder', wrongWay: true }, cautions: [] });
  });

  it('says what is missing rather than a figure: no motor, or no mass', () => {
    const { assembly } = poweredArm();
    const bare = lightArm().assembly;
    expect(liftReadout(bare, context)!.reach).toMatchObject({ maxKg: null, why: 'Mount a motor on Shoulder and Elbow to see what the arm can lift.' });
    expect(liftReadout(bare, context)!.bent).toMatchObject({ maxKg: null });
    // A part with no stated mass is weighed from its size, so every part of the study's arm counts: there is something to say, and a figure.
    expect(liftReadout(assembly, context)!.reach.maxKg).not.toBeNull();
    expect(liftReadout(assembly, context)!.reach.why).toBeNull();
  });

  it('works only for an arm a person lifts with, and says when there is no elbow to bend', () => {
    const hand = { ...newAssembly('Hand'), brief: { statement: '', templateId: 'hand-robot', requirements: [] } };
    const drawn = addLink(hand, { atMm: [0, 0, 300] }, { atMm: [316, 0, 300] }).assembly;
    expect(liftReadout(drawn, context)).toBeNull();
    // One joint is an arm with no elbow.
    const single = addLink(newAssembly('Single'), { atMm: [0, 0, 300] }, { atMm: [316, 0, 300] }).assembly;
    expect(elbowOf(layoutOf(single))).toBeNull();
    const arm = lightArm();
    expect(elbowOf(layoutOf(arm.assembly))).toBe(arm.elbow);
    expect(liftReadout(single, context)?.bent).toBeNull();
  });
});

/** A person's arm drawn level: two links with stated masses and a motor on each joint, nothing else. */
function plainArm() {
  const start = { ...newAssembly('Arm'), brief: { statement: '', templateId: 'arm-human', requirements: [] } };
  const upper = addLink(start, { atMm: [0, 0, 300] }, { atMm: [316, 0, 300] });
  const lower = addLink(upper.assembly, { pointId: upper.toId }, { atMm: [657, 0, 300] });
  let assembly = updateStandIn(updateStandIn(lower.assembly, upper.standInId, { massKg: 0.4 }), lower.standInId, { massKg: 0.3 });
  const shoulder = layoutOf(assembly).points[0]!.id, elbow = upper.toId;
  for (const pointId of [shoulder, elbow]) {
    assembly = insertItem(assembly, 'motor-nema23-23hs22-2804s');
    const id = assembly.instances.at(-1)!.id;
    assembly = setMotorDrive(mountOn(assembly, id, pointId, true), id, { mateId: '', gearRatio: 100, efficiency: 0.9, checked: null });
  }
  return { assembly, shoulder, elbow };
}

/** What each kilogram more in the hand adds to the torque a joint needs: its weight at the hand's distance, and the push to speed it up
 * over a quarter turn in the 5 s assumed (lifting.test.ts), worked here from the distance alone. */
const perKg = (leverM: number) => STANDARD_GRAVITY * leverM + leverM ** 2 * 16 * (Math.PI / 2) / 25;
const needAt = (assembly: AssemblyDocument, pointId: string, kg: number, bent?: boolean) =>
  jointLoads({ ...assembly, liftLoadKg: kg }, { ...context, bent }).find(load => load.pointId === pointId)!.need!.totalNm;

describe('the arm’s own geometry in the figure, worked by hand', () => {
  it('has each kilogram in the hand ask for its weight at the hand’s distance, stretched out and folded', () => {
    const { assembly, shoulder, elbow } = plainArm();
    // Stretched out: 657 mm from the shoulder, 341 mm from the elbow.
    expect((needAt(assembly, shoulder, 2) - needAt(assembly, shoulder, 1))).toBeCloseTo(perKg(0.657), 6);
    expect((needAt(assembly, elbow, 2) - needAt(assembly, elbow, 1))).toBeCloseTo(perKg(0.341), 6);
    // Bent: the upper arm hangs, so gravity's lever is the forearm's 341 mm, while the hand is still 465 mm from the shoulder axis.
    const axisM = Math.hypot(0.316, 0.341);
    const bentPerKg = STANDARD_GRAVITY * 0.341 + axisM ** 2 * 16 * (Math.PI / 2) / 25;
    expect(needAt(assembly, shoulder, 2, true) - needAt(assembly, shoulder, 1, true)).toBeCloseTo(bentPerKg, 6);
    expect(needAt(assembly, elbow, 2, true)).toBeCloseTo(needAt(assembly, elbow, 2), 6);
  });

  it('hangs the upper arm and holds the forearm level, and lays the wearer along those two links', () => {
    const { assembly, shoulder, elbow } = plainArm();
    const posed = poseHung(assembly)!;
    const at = (id: string) => posed.assembly.layout!.points.find(point => point.id === id)!.atMm;
    // Shoulder stays. The elbow drops 316 mm. The hand, 341 mm along the forearm, comes back out level.
    expect(at(shoulder)).toEqual([0, 0, 300]);
    expect(at(elbow)[0]).toBeCloseTo(0, 3);
    expect(at(elbow)[2]).toBeCloseTo(300 - 316, 3);
    expect(at(posed.assembly.layout!.points.at(-1)!.id)[0]).toBeCloseTo(341, 3);
    expect(at(posed.assembly.layout!.points.at(-1)!.id)[2]).toBeCloseTo(300 - 316, 3);
    const bent = jointLoads({ ...assembly, liftLoadKg: pounds(25) }, { ...context, bent: true });
    const segments = bent.find(load => load.pointId === shoulder)!.need!.lift!.segments;
    const stature = 1.7, forearm = 0.146 * stature, hand = 0.108 * stature;
    const behindForearm = 0.506 * hand + (1 - 0.430) * forearm;
    // The upper arm hangs on the shoulder's line, so it is not carried out. Winter's forearm sits 0.234 m back from the hand.
    expect(segments.map(segment => segment.name)).toEqual(['forearm', 'hand']);
    expect(segments.find(segment => segment.name === 'hand')!.leverM).toBeCloseTo(0.341, 3);
    expect(segments.find(segment => segment.name === 'forearm')!.leverM).toBeCloseTo(0.341 - behindForearm, 3);
  });

  it('bends the elbow, not the shoulder, of an arm that turns at the waist', () => {
    const industrial = { ...newAssembly('Industrial'), brief: { statement: '', templateId: 'arm-industrial', requirements: [] } };
    const layout = layoutOf(addStarter(industrial, 'arm-industrial').assembly);
    expect(layout.points.find(point => point.id === elbowOf(layout))?.name).toBe('Elbow');
  });

  it('holds exactly the load at which the joint’s motor, at the safety factor, has nothing to spare', () => {
    const { assembly, shoulder, elbow } = plainArm();
    const readout = liftReadout(assembly, context)!;
    const capacityNm = 1.24 * 100 * 0.9;
    const axisM = Math.hypot(0.316, 0.341);
    const bentPerKg = STANDARD_GRAVITY * 0.341 + axisM ** 2 * 16 * (Math.PI / 2) / 25;
    for (const [pose, slope, pointId] of [[readout.reach, perKg(0.657), shoulder], [readout.reach, perKg(0.341), elbow], [readout.bent!, bentPerKg, shoulder]] as const) {
      const found = pose.joints.find(joint => joint.pointId === pointId)!;
      const bend = pose === readout.bent;
      // required = need x safety factor, and the need is a line in the load with the lever worked above.
      const noLoad = needAt(assembly, pointId, 1e-9, bend);
      expect(found.maxKg).toBeCloseTo((capacityNm / 2 - noLoad) / slope, 3);
    }
    expect(readout.reach.limit!.pointId).toBe(shoulder);
    // Folded, the shoulder has less to lift: the hand is nearer.
    expect(readout.bent!.joints.find(joint => joint.pointId === shoulder)!.maxKg).toBeGreaterThan(readout.reach.joints.find(joint => joint.pointId === shoulder)!.maxKg);
  });
});

describe('the bent pose of arms drawn another way', () => {
  const bentOf = (assembly: AssemblyDocument, needs?: LoadContext['needs']) => liftReadout(assembly, { ...context, needs: needs ?? context.needs })!.bent!;
  // Intent: the figure is worked in the posed arm whatever the parts were made from.
  it('poses a forearm made into a part with the rest of the arm, so the figure is the same as for the drawn link', () => {
    const { assembly } = plainArm();
    const forearm = layoutOf(assembly).standIns[1]!.id;
    const made = turnIntoPart(assembly, forearm).assembly;
    // The part's own centre of mass sits a little off the link's middle, so the figures agree to a fraction of a pound, not exactly.
    expect(Math.abs(lb(bentOf(made).maxKg!) - lb(bentOf(assembly).maxKg!))).toBeLessThan(0.2);
  });

  // Intent: a link may be drawn from the hand to the elbow; its part still follows the arm into the bent pose.
  it('poses a forearm link drawn from the hand to the elbow, made into a part, as the same arm drawn the other way', () => {
    const { assembly } = plainArm();
    const fore = layoutOf(assembly).standIns[1]!;
    const reversed = changeLayout(assembly, draft => {
      const link = draft.standIns.find(item => item.id === fore.id)!;
      if (link.shape.kind === 'link') [link.shape.from, link.shape.to] = [link.shape.to, link.shape.from];
    });
    const made = turnIntoPart(reversed, fore.id).assembly;
    expect(Math.abs(lb(bentOf(made).maxKg!) - lb(bentOf(assembly).maxKg!))).toBeLessThan(0.2);
  });

  // Intent: a stated reach describes the stretched-out arm, so the posed lever comes from the posed arm alone.
  it('is not moved by a stated reach, which describes the arm stretched out', () => {
    const { assembly } = plainArm();
    const reach = new Map([['reach', { id: 'reach', value: 0.66, unit: 'm' } as unknown as StatedNeed]]);
    expect(bentOf(assembly, reach).maxKg).toBeCloseTo(bentOf(assembly).maxKg!, 6);
  });

  // Intent: an arm that cannot be posed gives no bent figure, and says why.
  it('says why there is no bent figure where the elbow cannot level the forearm', () => {
    const { assembly, elbow } = plainArm();
    const tilted = updatePoint(assembly, elbow, { joint: { kind: 'turns', axis: [Math.sqrt(3) / 2, 0, 0.5] } });
    expect(poseHung(tilted)).toBeNull();
    expect(liftReadout(tilted, context)).toMatchObject({ bent: null, bentWhy: expect.stringContaining('cannot be posed') });
  });
});

describe('the words around the figure', () => {
  it('says loads in pounds to a tenth, and gives the NIOSH limit at a distance: 20 lb at 63 cm, nothing farther', () => {
    expect(poundsText(pounds(25))).toBe('25 lb');
    expect(poundsText(pounds(26.14))).toBe('26.1 lb');
    expect(lb(nioshLimitKg(0.63))).toBeCloseTo(20.1, 1);
    expect(nioshLimitKg(0.631)).toBe(0);
    // The study's 34 cm: about 37 lb, and nearer than a quarter metre it is 23 kg.
    expect(lb(nioshLimitKg(0.34))).toBeCloseTo(37.3, 1);
    expect(nioshLimitKg(0.1)).toBeCloseTo(23, 9);
  });

  it('keeps the load set for lifting in the saved file', () => {
    const { assembly } = poweredArm();
    const set = setLiftLoad(assembly, 7);
    expect(saveDocument(openDocument(saveDocument(set)).document)).toEqual(saveDocument(set));
    expect((openDocument(saveDocument(set)).document as AssemblyDocument).liftLoadKg).toBe(7);
    expect(() => setLiftLoad(assembly, 0)).toThrow('more than nothing');
    expect(() => setLiftLoad(assembly, 1001)).toThrow('at most a tonne');
  });
});
