// @vitest-environment node
/* The arm assist's stop. Intent (the goal: "on a stop or a power loss the arm holds and then lowers to the wearer's side at
 * a slow set speed, with its source, and never drops"): after a stop, and after the battery is lost, the arm is held where
 * it was for 2 s, then each driven joint comes down at no more than 10° a second to the side, where it stays; and on the
 * simulated arms 01, 12 and 24 and right arm 06 the hand moves no faster than ISO 10218-1's reduced speed of 250 mm/s
 * while it does. The arm starts held out level in front, palm down, the top of the standard's assisted lift. And (the goal:
 * "a stop button ... that the other hand can reach (check the reach on the body)") on all six simulated arms the other
 * hand's fingertip comes onto the stop button's head with every angle inside the range daily activities take, and (the
 * goal: the "stop button readings come from poses a person can take") with the reaching forearm and hand outside the trunk
 * and the worn arm; and the wearer is told the pose, or that the hand does not reach and by how much. And (the goal: "a
 * mechanical release that frees the cables in an emergency, and a helper can take the harness off quickly") the steps of
 * taking it off free the cables first, and nothing is left holding on to the trunk. And (the goal: "Redesign the arm
 * assist's take-off so a helper can remove it for CPR within the check's 10 s") the first step, one pull of the shoulder
 * release, parts the arm from the back frame with its cuffs and hand assist still strapped on, and the trunk's buckles and
 * back plate follow; how long that takes, against CPR's 10 s, is everyday.test.ts's. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bodySurface } from '../../body/bodySurface';
import { parseBodySkin } from '../../body/lifelike/body';
import { leastAbductionDeg, ON_IT_MM, REACH_RANGE, TOUCHING_MM } from '../../body/reach';
import { personBrief, withPerson } from '../../body/person';
import { armJoints, poseAtJoints, RELAXED_ARM, STRAIGHT_LEG, type ArmPose, type BodySide } from '../../body/lifelike/joints';
import { newAssembly } from '../../precision/documents';
import { armInBodyMm } from '../../test/armInBody';
import { SAMPLE_ARMS } from '../sample/arms';
import { armDesign } from './standard';
import { drawArm, inputsOf, savedOf, withSimulatedArm } from './progress';
import { withTheArm } from './everyday';
import { armAt, HELD_OUT, lifting, lowering, reachWords, STOP, stopReach, stopReachWords, takingOff, type Motion } from './stopping';
import { wearerOf } from './wearer';
import { wornArm } from './worn';

const WHOLE_ARM = ['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'] as const;
/** The other arm, hanging a little out from the side as the worn view holds it (activities.ts). */
const FREE: ArmPose = { ...RELAXED_ARM, abductionDeg: 12 };
const at = (motion: Motion, s: number) => armAt(motion, s);
const ARMS = [['arm-01', 'left'], ['arm-12', 'left'], ['arm-24', 'left'], ['arm-06', 'right']] as const;
const drawnFor = (id: string, side: BodySide) => drawArm(withSimulatedArm(withPerson(newAssembly(`Arm ${id}`), personBrief(WHOLE_ARM, side)), SAMPLE_ARMS.find(arm => arm.id === id)!), 2);

describe('stopping the arm held out', () => {
  // Stopped at 5 s of the session's clock, from flexion 90° and the forearm turned 90°, to the side's abduction 6° and
  // elbow 12°: the shoulder has 90° to come down, 9 s at 10°/s, so it is down at 5 + 2 + 9 = 16 s.
  for (const power of ['motors', 'reserve'] as const) {
    it(`holds 2 s, then lowers at 10° a second to the side ${power === 'motors' ? 'after a stop' : 'after the power is lost, on the hold-up bank'}`, () => {
      const stop = lowering(HELD_OUT, 5, power);
      expect(stop).toMatchObject({ kind: 'lower', power, seconds: 9 });
      expect(at(stop, 5)).toEqual({ arm: HELD_OUT, phase: 'holding' });
      expect(at(stop, 6.9)).toEqual({ arm: HELD_OUT, phase: 'holding' });
      expect(at(stop, 7.5)).toMatchObject({ phase: 'lowering', arm: { flexionDeg: expect.closeTo(85, 6), abductionDeg: expect.closeTo(6 / 18, 6), elbowDeg: expect.closeTo(12 / 18, 6) } });
      expect(at(stop, 11.5)).toMatchObject({ phase: 'lowering', arm: { flexionDeg: expect.closeTo(45, 6), abductionDeg: expect.closeTo(3, 6), elbowDeg: expect.closeTo(6, 6), forearmDeg: expect.closeTo(45, 6) } });
      expect(at(stop, 16)).toEqual({ arm: RELAXED_ARM, phase: 'down' });
      expect(at(stop, 60)).toEqual({ arm: RELAXED_ARM, phase: 'down' });
      // Never faster than the set speed at any joint, so it never drops: read every tenth of a second.
      for (let s = 5; s < 17; s += 0.1) {
        const a = at(stop, s).arm, b = at(stop, s + 0.1).arm;
        for (const key of ['flexionDeg', 'abductionDeg', 'elbowDeg'] as const) expect(Math.abs(b[key] - a[key]) / 0.1, `${key} at ${s.toFixed(1)} s`).toBeLessThanOrEqual(STOP.degPerS + 1e-6);
      }
    });
  }

  it('lowers from where a lift had got to when it was stopped, at the same speed', () => {
    // Half way through the 3 s lift the eased motion is half way: flexion 45°, abduction 3°, elbow 6°. 45° to come down is 4.5 s.
    const lift = lifting(RELAXED_ARM, 0), midway = at(lift, 1.5).arm;
    expect(midway).toMatchObject({ flexionDeg: expect.closeTo(45, 6), abductionDeg: expect.closeTo(3, 6), elbowDeg: expect.closeTo(6, 6) });
    const stop = lowering(midway, 1.5, 'motors');
    expect(stop).toMatchObject({ seconds: expect.closeTo(4.5, 6) });
    expect(at(stop, 3.5 + 2.25).arm.flexionDeg).toBeCloseTo(22.5, 6);
    expect(at(stop, 8).phase).toBe('down');
  });

  // A bug fixed: once a lift was over, each frame gave a new copy of the held-out pose, so the worn view, kept for as long
  // as the pose is the same one, was drawn again on every render.
  it('ends a lift on the held-out pose itself, not a new copy of it', () => {
    const lift = lifting(RELAXED_ARM, 0);
    expect(at(lift, 3)).toEqual({ arm: HELD_OUT, phase: 'still' });
    expect(at(lift, 3).arm).toBe(HELD_OUT);
    expect(at(lift, 40).arm).toBe(HELD_OUT);
  });
});

describe('the hand while the arm lowers, on the simulated arms', () => {
  it.each(ARMS)('arm %s (%s) moves the hand no faster than 250 mm/s', (id, side: BodySide) => {
    const drawn = drawnFor(id, side);
    const wearer = wearerOf(drawn, drawn.measuredReference!)!, other: BodySide = side === 'left' ? 'right' : 'left';
    const place = { shoulder: { side, at: armJoints(wearer.posed, side).shoulder } };
    const hand = (arm: ArmPose) => armJoints(poseAtJoints(wearer.posed.body, { arms: { [side]: arm, [other]: FREE } as Record<BodySide, ArmPose>, legs: { left: STRAIGHT_LEG, right: STRAIGHT_LEG } }, place), side);
    const stop = lowering(HELD_OUT, 0, 'motors'), step = 0.05, speed = (a: readonly number[], b: readonly number[]) => Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!) / step;
    let fastest = 0, elbowFastest = 0;
    for (let s = 0; s < STOP.holdS + 9 + step; s += step) {
      const a = hand(at(stop, s).arm), b = hand(at(stop, s + step).arm);
      fastest = Math.max(fastest, speed(a.fingertip, b.fingertip));
      elbowFastest = Math.max(elbowFastest, speed(a.elbow, b.elbow));
    }
    // The elbow turns about the shoulder on the upper arm's length at the set speed, the sideways turn of 6° in 9 s adding
    // under 1% to it; the hand, further out, under the reduced speed.
    const held = hand(HELD_OUT), upperMm = Math.hypot(held.elbow[0] - held.shoulder[0], held.elbow[1] - held.shoulder[1], held.elbow[2] - held.shoulder[2]);
    expect(elbowFastest / (upperMm * STOP.degPerS * Math.PI / 180)).toBeGreaterThan(0.99);
    expect(elbowFastest / (upperMm * STOP.degPerS * Math.PI / 180)).toBeLessThan(1.01);
    expect(fastest).toBeLessThan(STOP.handMmPerS);
  });
});

describe('the other hand reaching the stop button, on the simulated arms', () => {
  const bytes = readFileSync(new URL('../../../public/body/skin.bin', import.meta.url));
  const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const worn = (id: string, side: BodySide) => {
    const drawn = drawnFor(id, side), wearer = wearerOf(drawn, drawn.measuredReference!)!;
    return { wearer, free: (side === 'left' ? 'right' : 'left') as BodySide, parts: wornArm({ machine: drawn, ids: savedOf(drawn).made!.ids, design: armDesign(inputsOf(drawn, 2)!), wearer, surface: bodySurface(skin, wearer.posed) }).parts };
  };
  it.each([...ARMS, ['arm-03', 'right'], ['arm-22', 'right']] as const)('arm %s (%s): the fingertip comes onto the button’s head from outside the body, each angle within range', (id, side: BodySide) => {
    const { wearer, free, parts } = worn(id, side);
    const reach = stopReach(skin, wearer, parts)!, head = parts.find(part => part.id === 'stop-button')!.label.at;
    expect(reach.reaches).toBe(true);
    expect(reach.missMm).toBeLessThanOrEqual(ON_IT_MM);
    const tip = armJoints(reach.posed, free).fingertip;
    expect(Math.hypot(tip[0] - head[0], tip[1] - head[1], tip[2] - head[2])).toBeLessThanOrEqual(ON_IT_MM);
    for (const [key, [low, high]] of Object.entries(REACH_RANGE)) {
      const angle = reach.arm[key as keyof typeof REACH_RANGE];
      expect(angle, key).toBeGreaterThanOrEqual(low);
      expect(angle, key).toBeLessThanOrEqual(high);
    }
    expect(reach.arm.abductionDeg).toBeGreaterThanOrEqual(leastAbductionDeg(reach.arm.flexionDeg));
    // The worn arm is not moved to do it.
    expect(reach.posed.joints.arms[side]).toEqual(wearer.posed.joints.arms[side]);
    // Read on the posed skin itself, by none of what the search reads the body through: a search that leaves the body out
    // puts the hand 8 to 19 mm inside the chest on arms 12, 24, 06 and 22.
    expect(armInBodyMm(skin, reach.posed, free)).toBeLessThanOrEqual(TOUCHING_MM);
    expect(reach.inBodyMm).toBeLessThanOrEqual(TOUCHING_MM);
    expect(stopReachWords(reach, free)).toBe(`Checked on the body, your ${free} hand reaches it with the shoulder ${Math.round(reach.arm.flexionDeg)}° forward and ${Math.round(reach.arm.abductionDeg)}° out, the elbow bent ${Math.round(reach.arm.elbowDeg)}°.`);
  });

  // From the goal that the readings come from poses a person can take: a button the hand does not come to is not said to
  // be reached. Arm 12's button is put 600 mm in front of the belt, further than the arm is long.
  it('tells the wearer the hand does not reach a button too far in front, and by how much', () => {
    const { wearer, free, parts } = worn('arm-12', 'left'), FORWARD_MM = 600;
    const moved = parts.map(part => (part.id === 'stop-button' ? { ...part, at: [part.at![0] + FORWARD_MM, part.at![1], part.at![2]] as typeof part.at, label: { ...part.label, at: [part.label.at[0] + FORWARD_MM, part.label.at[1], part.label.at[2]] as typeof part.label.at } } : part));
    const near = stopReach(skin, wearer, parts)!, far = stopReach(skin, wearer, moved)!;
    expect(far.reaches).toBe(false);
    // The arm that reached the button where it is comes no nearer one 600 mm further on than the arm's own length allows.
    const { shoulder, elbow, wrist, fingertip } = armJoints(near.posed, free), span = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
    const armMm = span(shoulder, elbow) + span(elbow, wrist) + span(wrist, fingertip), place = moved.find(part => part.id === 'stop-button')!.label.at;
    expect(far.missMm).toBeGreaterThanOrEqual(span(shoulder, place) - armMm - 1);
    expect(far.missMm).toBeGreaterThan(ON_IT_MM);
    expect(stopReachWords(far, free)).toBe(`Checked on the body, your right hand does not reach it: its fingertip stays ${Math.ceil(far.missMm)} mm from it.`);
    // A fingertip on the button with the arm inside the body is not a reach either, and an arm across the body is said so.
    expect(stopReachWords({ ...near, reaches: false, inBodyMm: 3.2 }, free)).toBe('Checked on the body, your right hand does not reach it: it comes to it only with its arm 4 mm inside your body.');
    expect(stopReachWords({ ...near, arm: { ...near.arm, flexionDeg: 60.4, abductionDeg: -12.3, elbowDeg: 88.2 } }, free)).toBe('Checked on the body, your right hand reaches it with the shoulder 60° forward and 12° across, the elbow bent 88°.');
  });

  it('tells the wearer a reach across the body, or back, in words and not as an angle below zero', () => {
    expect(reachWords({ ...RELAXED_ARM, flexionDeg: 26.25, abductionDeg: 40.45, elbowDeg: 99 })).toBe('the shoulder 26° forward and 40° out, the elbow bent 99°');
    expect(reachWords({ ...RELAXED_ARM, flexionDeg: 61.6, abductionDeg: -12.4, elbowDeg: 80.2 })).toBe('the shoulder 62° forward and 12° across, the elbow bent 80°');
    expect(reachWords({ ...RELAXED_ARM, flexionDeg: -8, abductionDeg: -0.3, elbowDeg: 80 })).toBe('the shoulder 8° back and 0° out, the elbow bent 80°');
  });
});

describe('taking the arm assist off', () => {
  it('parts the arm from the back frame in one pull that frees the cables, then frees the trunk of arm 12’s design', () => {
    const drawn = drawnFor('arm-12', 'left'), wearer = wearerOf(drawn, drawn.measuredReference!)!;
    const bytes = readFileSync(new URL('../../../public/body/skin.bin', import.meta.url));
    const skin = parseBodySkin(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
    const parts = wornArm({ machine: drawn, ids: savedOf(drawn).made!.ids, design: armDesign(inputsOf(drawn, 2)!), wearer, surface: bodySurface(skin, wearer.posed) }).parts;
    const steps = takingOff(parts, withTheArm);
    // The release: both cables, and the arm with everything strapped on it from the shoulder's flexion link down, the elbow
    // guard's plates and what holds each to its bar included.
    expect([...steps[0]!.frees].sort()).toEqual([
      'abduction-bearing', 'abduction-link', 'elbow-cable', 'elbow-hinge', 'elbow-pulley', 'elbow-sheath', 'flexion-link', 'forearm-bar', 'forearm-cuff', 'forearm-guard',
      'forearm-guard-fixing', 'forearm-ring', 'forearm-straps', 'hand-assist', 'palm-hook', 'sheath-stop', 'shoulder-cable', 'shoulder-joint', 'shoulder-pulley',
      'upper-bar', 'upper-cuff', 'upper-guard', 'upper-guard-fixing', 'upper-straps',
    ]);
    // Then what holds the rest on the trunk: the chest strap's and the belt's buckles, and last the shoulder straps with the
    // back plate and everything the plate and the frame carry.
    expect(steps.slice(1).map(step => [...step.frees].sort())).toEqual([
      ['chest-strap'], ['waist-belt'], [
        'alert-light', 'back-frame', 'back-plate', 'battery', 'controller', 'elbow-drum', 'elbow-motor', 'flexion-bearing', 'guide-pulley', 'power-cable',
        'sheath-end', 'shoulder-drum', 'shoulder-motor', 'shoulder-release', 'shoulder-strap-left', 'shoulder-strap-right', 'stop-button', 'stop-cable',
      ],
    ]);
  });
});
