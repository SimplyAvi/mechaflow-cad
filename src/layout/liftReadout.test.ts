// "This arm can lift X": the motor check solved backwards. The study's figures (docs/layout.md#what-the-arm-can-lift) are 26 lb with the
// arm straight out and 27 lb with the elbow bent; the others are worked here from statics and Winter's segment figures, never from the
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
import { addLink, setLiftLoad, updateCable, updateFitting, updateStandIn } from './edit';
import { BEND_RAD, liftReadout, mostThatHolds } from './liftReadout';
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
  it('lifts 26 lb with the arm straight out, held by the shoulder motor, and 27 lb with the elbow bent, held by the elbow motor', () => {
    const { assembly } = poweredArm();
    const readout = liftReadout(assembly, context)!;
    expect(lb(readout.reach.maxKg)).toBeGreaterThan(25.6);
    expect(lb(readout.reach.maxKg)).toBeLessThan(26.6);
    expect(readout.reach.limit!.name).toBe('Shoulder');
    expect(lb(readout.bent!.maxKg)).toBeGreaterThan(26.6);
    expect(lb(readout.bent!.maxKg)).toBeLessThan(27.6);
    expect(readout.bent!.limit!.name).toBe('Elbow');
    // The elbow holds the same either way: it always holds the forearm level.
    expect(readout.bent!.joints.find(joint => joint.name === 'Elbow')!.maxKg).toBeCloseTo(readout.reach.joints.find(joint => joint.name === 'Elbow')!.maxKg, 6);
    // The rating the study recommends sits inside both.
    expect(readout.reach.maxKg!).toBeGreaterThan(pounds(RATED_REACH_LB));
    expect(readout.bent!.maxKg!).toBeGreaterThan(pounds(RATED_BENT_LB));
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
const needAt = (assembly: AssemblyDocument, pointId: string, kg: number, bendRad?: number) =>
  jointLoads({ ...assembly, liftLoadKg: kg }, { ...context, bendRad }).find(load => load.pointId === pointId)!.need!.totalNm;

describe('the arm’s own geometry in the figure, worked by hand', () => {
  it('has each kilogram in the hand ask for its weight at the hand’s distance, stretched out and folded', () => {
    const { assembly, shoulder, elbow } = plainArm();
    // Stretched out: 657 mm from the shoulder, 341 mm from the elbow.
    expect((needAt(assembly, shoulder, 2) - needAt(assembly, shoulder, 1))).toBeCloseTo(perKg(0.657), 6);
    expect((needAt(assembly, elbow, 2) - needAt(assembly, elbow, 1))).toBeCloseTo(perKg(0.341), 6);
    // Folded a right angle, either way, the hand is across 316 and up 341: 465 mm from the shoulder. The elbow does not move.
    const along = Math.hypot(0.316, 0.341);
    for (const bend of [BEND_RAD, -BEND_RAD]) {
      expect(needAt(assembly, shoulder, 2, bend) - needAt(assembly, shoulder, 1, bend)).toBeCloseTo(perKg(along), 6);
      expect(needAt(assembly, elbow, 2, bend)).toBeCloseTo(needAt(assembly, elbow, 2), 9);
    }
  });

  it('holds exactly the load at which the joint’s motor, at the safety factor, has nothing to spare', () => {
    const { assembly, shoulder, elbow } = plainArm();
    const readout = liftReadout(assembly, context)!;
    const capacityNm = 1.24 * 100 * 0.9;
    for (const [pose, leverM, pointId] of [[readout.reach, 0.657, shoulder], [readout.reach, 0.341, elbow], [readout.bent!, Math.hypot(0.316, 0.341), shoulder]] as const) {
      const found = pose.joints.find(joint => joint.pointId === pointId)!;
      const bend = pose === readout.bent ? BEND_RAD : undefined;
      // required = need x safety factor, and the need is a line in the load with the lever worked above.
      const noLoad = needAt(assembly, pointId, 1e-9, bend);
      expect(found.maxKg).toBeCloseTo((capacityNm / 2 - noLoad) / perKg(leverM), 3);
    }
    expect(readout.reach.limit!.pointId).toBe(shoulder);
    // Folded, the shoulder has less to lift: the hand is nearer.
    expect(readout.bent!.joints.find(joint => joint.pointId === shoulder)!.maxKg).toBeGreaterThan(readout.reach.joints.find(joint => joint.pointId === shoulder)!.maxKg);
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
