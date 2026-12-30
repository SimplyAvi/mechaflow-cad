import { describe, expect, it } from 'vitest';
import type { StatedNeed } from '../checks/types';
import { addLink, updateStandIn } from '../layout/edit';
import { bodyOf } from '../layout/mounts';
import { turnIntoPart } from '../layout/parts';
import { jointLoads } from '../layout/loads';
import { newReference } from '../measure/reference';
import { setGraspPoint } from '../precision/grasp';
import { newAssembly, type AssemblyDocument, type MeasuredReference } from '../precision/documents';
import { STANDARD_GRAVITY } from '../precision/studies';
import { unitsFor } from '../units/units';
import { LIFT_LB, personArm, pounds, statureOf } from './lifting';
import { liftLines, liftStatusText, personText } from './motorTorque';
import { sharedView } from './view';

const units = unitsFor('metric');
const contextWith = (payloadKg: number) => ({
  needs: new Map([['payload', { id: 'payload', value: payloadKg, unit: 'kg' } as unknown as StatedNeed]]),
  rebuilt: () => null, library: sharedView, safetyFactor: 2,
});

/* Winter, table 4.1 and figure 4.1, for a 70 kg, 1.7 m adult, worked here and not read from the code. */
const upperArm = { kg: 0.028 * 70, length: 0.186 * 1.7 }, forearm = { kg: 0.016 * 70, length: 0.146 * 1.7 }, hand = { kg: 0.006 * 70, length: 0.108 * 1.7 };
const grip = 0.506 * hand.length;
/** How far behind the load each segment's centre of mass is, m. */
const forearmBack = grip + (1 - 0.430) * forearm.length;
const upperArmBack = grip + forearm.length + (1 - 0.436) * upperArm.length;

/** A person's arm drawn level: shoulder, elbow 316 mm out and the hand 657 mm out, with stated link masses. */
function humanArm(templateId: string | null = 'arm-human'): AssemblyDocument {
  const start = { ...newAssembly('Arm'), brief: { statement: '', templateId, requirements: [] } };
  const upper = addLink(start, { atMm: [0, 0, 300] }, { atMm: [316, 0, 300] });
  const lower = addLink(upper.assembly, { pointId: upper.toId }, { atMm: [657, 0, 300] });
  return updateStandIn(updateStandIn(lower.assembly, upper.standInId, { massKg: 0.4 }), lower.standInId, { massKg: 0.3 });
}
const measured = (scale: number): MeasuredReference => {
  const reference = newReference('2026-12-19');
  const sizes: [number, number, number][] = [[15, 170, 58], [105, 230, 76], [195, 265, 88]];
  return { ...reference, readings: sizes.map(([distanceMm, circumferenceMm, widthMm], i) => ({ ...reference.readings[i]!, distanceMm, circumferenceMm: circumferenceMm * scale, widthMm: widthMm * scale })) };
};

/* A design for a person is lifted at the person's own standing height: Winter's shares of stature, worked here for a 1.9 m person. */
describe('lifting for a person of another height', () => {
  it('lengthens each segment with the standing height of the person the design is for', () => {
    const lengths = (stature: number) => Object.fromEntries(personArm(undefined, stature).segments.map(segment => [segment.name, segment.lengthM]));
    expect(lengths(1.9)['upper arm']).toBeCloseTo(0.186 * 1.9, 9);
    expect(lengths(1.9).forearm).toBeCloseTo(0.146 * 1.9, 9);
    expect(lengths(1.9).hand).toBeCloseTo(0.108 * 1.9, 9);
  });
  it('works a design’s motor check with the arm of the person it is for, so the arm’s own weight about a joint follows the person’s height', () => {
    const armNm = (heightMm: number | null) => {
      const base = humanArm();
      const design = heightMm === null ? base : { ...base, person: { regions: ['shoulder', 'elbow', 'forearm'], arms: 'left', legs: null, heightMm } } as AssemblyDocument;
      return jointLoads(design, contextWith(0))[0]!.need!.lift!.armNm;
    };
    expect(Math.abs(armNm(1900) - armNm(1700))).toBeGreaterThan(0.1);
    expect(armNm(1700)).toBeCloseTo(armNm(null), 9);
  });
  it('reads the height from the person the design is for, and 1.7 m where it is for no one', () => {
    expect(statureOf({ person: { regions: ['shoulder'], arms: 'left', legs: null, heightMm: 1900 } })).toBe(1.9);
    expect(statureOf({})).toBe(1.7);
  });
});

describe('lifting for a person', () => {
  it('works each joint out from the load in the hand and the arm beyond that joint', () => {
    const [shoulder, elbow] = jointLoads(humanArm(), contextWith(2)).map(load => load.need!);
    const load = 25 * 0.45359237;

    const shoulderArm = upperArm.kg * (0.657 - upperArmBack) + forearm.kg * (0.657 - forearmBack) + hand.kg * 0.657;
    expect(shoulder!.lift!.loadNm).toBeCloseTo(load * STANDARD_GRAVITY * 0.657, 9);
    expect(shoulder!.lift!.armNm).toBeCloseTo(shoulderArm * STANDARD_GRAVITY, 9);
    expect(shoulder!.lift!.weightNm).toBeCloseTo((0.4 * 0.158 + 0.3 * 0.4865) * STANDARD_GRAVITY, 9);
    // No cycle time is stated, so 5 s is assumed, over a quarter turn: 16 × span / cycle².
    const inertia = 0.4 * 0.158 ** 2 + 0.3 * 0.4865 ** 2 + upperArm.kg * (0.657 - upperArmBack) ** 2 + forearm.kg * (0.657 - forearmBack) ** 2 + (hand.kg + load) * 0.657 ** 2;
    expect(shoulder!.lift!.accelerationNm).toBeCloseTo(inertia * 16 * (Math.PI / 2) / 25, 9);
    expect(shoulder!.totalNm).toBeCloseTo((0.4 * 0.158 + 0.3 * 0.4865 + shoulderArm + load * 0.657) * STANDARD_GRAVITY + shoulder!.lift!.accelerationNm, 9);

    // The elbow carries the forearm and hand: the upper arm is nearer the shoulder than it is.
    expect(elbow!.lift!.segments.map(segment => segment.name)).toEqual(['forearm', 'hand']);
    expect(elbow!.lift!.armNm).toBeCloseTo((forearm.kg * (0.341 - forearmBack) + hand.kg * 0.341) * STANDARD_GRAVITY, 9);

    // 20 lb is shown beside the 25 lb the motor is judged on.
    const lighter = jointLoads(humanArm(), contextWith(2))[0]!.need!.lift!.lighterNm;
    expect(shoulder!.totalNm - lighter).toBeCloseTo(5 * 0.45359237 * 0.657 * (STANDARD_GRAVITY + 0.657 * 16 * (Math.PI / 2) / 25), 9);
    expect(shoulder!.designNm).toBeLessThan(lighter);
  });

  it('says how the figure is reached', () => {
    const need = jointLoads(humanArm(), contextWith(2))[0]!.need!;
    expect(liftLines(need.lift!, need, units)).toEqual([
      'Load in the hand: 25 lb (11.3 kg) at 657 mm from Joint 1 = 73.1 N·m.',
      "The person's arm: upper arm 1.96 kg at 138 mm, forearm 1.12 kg at 423 mm, hand 420 g at 657 mm = 9.99 N·m.",
      "The design's own parts: 2.05 N·m.",
      expect.stringMatching(/^Speeding it up: /),
      expect.stringMatching(/^Lifting 25 lb takes .* N·m at Joint 1; 20 lb would take .* N·m\.$/),
    ]);
    expect(personText(need.lift!, units)).toContain('a 70 kg, 1.7 m adult is assumed');
    const us = unitsFor('us');
    expect(liftLines(need.lift!, need, us)[0]).toMatch(/^Load in the hand: 25 lb at /);
    expect(personText(need.lift!, us)).not.toMatch(/ kg| m /);
  });

  it('takes the forearm and the hand at the measured arm’s own lengths where it holds them, and the rest as shares of height', () => {
    const reading = { id: 'r', distanceMm: 60, circumferenceMm: 190, widthMm: 66, method: null };
    const reference = { id: 'm', kind: 'forearm' as const, arm: 'left' as const, readings: [reading, { ...reading, id: 's', distanceMm: 150 }], points: [], posture: '', takenOn: '', notes: '', forearmLengthMm: 290, hand: { lengthMm: 205, breadthMm: 90 } };
    const lengths = (arm: ReturnType<typeof personArm>) => Object.fromEntries(arm.segments.map(segment => [segment.name, segment.lengthM]));
    const own = lengths(personArm(reference, 1.75)), shared = lengths(personArm({ ...reference, forearmLengthMm: undefined, hand: undefined }, 1.75));
    expect(own.forearm).toBeCloseTo(0.29, 9);
    expect(own.hand).toBeCloseTo(0.205, 9);
    expect(own['upper arm']).toBeCloseTo(shared['upper arm']!, 9);
    expect(shared.forearm).toBeCloseTo(0.146 * 1.75, 9);
  });

  it('says the standing height of a design for a person, not the default adult’s', () => {
    const tall = { ...humanArm(), person: { regions: ['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'] as const, side: 'left' as const, heightMm: 1900 } };
    const need = jointLoads(tall as never, contextWith(2))[0]!.need!;
    expect(personText(need.lift!, unitsFor('metric'))).toContain('a 70 kg, 1.9 m adult is assumed');
  });

  it('keeps the design’s own payload case where that one asks more', () => {
    const need = jointLoads(humanArm(), contextWith(40))[0]!.need!;
    expect(need.totalNm).toBe(need.designNm);
    expect(need.designNm).toBeGreaterThan(need.lift!.totalNm);
    expect(pounds(LIFT_LB)).toBeCloseTo(11.34, 2);
  });

  it('is applied to every arm, briefed or not, and not to a hand or a car unless it is drawn round a measured arm', () => {
    const lifts = (assembly: AssemblyDocument) => jointLoads(assembly, contextWith(2))[0]!.need!.lift;
    for (const kind of ['arm-human', 'arm-industrial', null]) expect(lifts(humanArm(kind)), String(kind)).toMatchObject({ basis: 'default', bodyKg: 70 });
    for (const kind of ['hand-anatomical', 'hand-robot', 'car-combustion', 'car-electric']) {
      expect(lifts(humanArm(kind)), kind).toBeNull();
      expect(lifts({ ...humanArm(kind), measuredReference: measured(1) })!.basis).toBe('measured');
    }
  });

  it('says whether lifting is counted at a joint of an arm, and nothing of it for a hand', () => {
    const need = (assembly: AssemblyDocument) => jointLoads(assembly, contextWith(2)).map(load => load.need!);
    expect(liftStatusText(need(humanArm(null))[0]!)).toBe('The 25 lb lifting case is included: a person holding 25 lb in the hand, and their own arm.');
    expect(liftStatusText(need(humanArm('hand-robot'))[0]!)).toBeNull();
    // Held on the upper arm, the load hangs from the shoulder and not from the elbow.
    const drawn = humanArm(null), upper = drawn.layout!.standIns[0]!.id, made = turnIntoPart(drawn, upper).assembly;
    const [shoulder, elbow] = need(setGraspPoint(made, { instanceId: bodyOf(made, upper)!.id, atMm: [0, 0, 0], basis: 'entered' }));
    expect(shoulder!.lift).not.toBeNull();
    expect(elbow!.lift).toBeNull();
    expect(liftStatusText(elbow!)).toMatch(/^The 25 lb lifting case is not included at this joint, so a Pass here does not cover lifting\. The grasp point is on .*, which is not beyond it\.$/);
  });

  it('weighs the person from the measured forearm, and assumes an adult without one', () => {
    expect(personArm()).toMatchObject({ basis: 'default', bodyKg: 70 });
    const small = personArm(measured(0.8)), large = personArm(measured(1.1));
    const forearmKg = (arm: ReturnType<typeof personArm>) => arm.segments.find(segment => segment.name === 'forearm')!.kg;
    // Sections scaled by 1.1 both ways hold 1.21 times as much.
    expect(forearmKg(large) / forearmKg(personArm(measured(1)))).toBeCloseTo(1.21, 2);
    expect(forearmKg(small)).toBeLessThan(forearmKg(large));
    expect(large.bodyKg).toBeCloseTo(forearmKg(large) / 0.016, 9);
    // Three sections of a middling adult forearm come to about the published 1.6% of 70 kg.
    expect(forearmKg(personArm(measured(1)))).toBeGreaterThan(0.8);
    expect(forearmKg(personArm(measured(1)))).toBeLessThan(1.4);
  });
});
