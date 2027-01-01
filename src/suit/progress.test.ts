// @vitest-environment node
/* A suit as a design keeps it (docs/suit-standard.md). Intent, from the ask: the suit bends to one arm, two arms, one leg,
 * two legs or the whole body, so a design can be started for any of them and changed to any other, each arm sized on a
 * simulated arm of its own side. */
import { describe, expect, it } from 'vitest';
import { personBrief, withPerson } from '../body/person';
import { referenceFor } from '../measure/arm/arms';
import { wearerOf } from '../measure/hips/progress';
import { newAssembly } from '../precision/documents';
import { ARMS, LEFT_ARM, LEGS, RIGHT_ARM, RIGHT_LEG, SAFETY_FACTOR, WHOLE, suitDocument } from './fixtures';
import { configOf, simulatedArmFor, suitInputsOf, suitWearerOf, withSuitConfig, withSuitWearer } from './progress';
import { SETS } from './standard';

describe('a suit as a design keeps it', () => {
  it('starts a design for each of the five sets, which reads back as the same limbs', () => {
    for (const set of SETS) expect(configOf(suitDocument(set.config))).toEqual({ arms: [...set.config.arms], legs: [...set.config.legs] });
  });

  it('keeps the wearer it was sized on, for the leg modules too', () => {
    const suit = suitDocument(WHOLE, 'large');
    expect(suitWearerOf(suit)).toBe('large');
    expect(wearerOf(suit)).toBe('large');
    expect(suit.person!.heightMm).toBe(1880);
    expect(suitWearerOf(withSuitWearer(suit, 'small'))).toBe('small');
  });

  it('sizes each arm on a simulated arm of its own side', () => {
    expect(simulatedArmFor('left', 'middling').side).toBe('left');
    expect(simulatedArmFor('right', 'middling').side).toBe('right');
    const suit = suitDocument(ARMS);
    expect(referenceFor(suit, 'left')!.arm).toBe('left');
    expect(referenceFor(suit, 'right')!.arm).toBe('right');
    const inputs = suitInputsOf(suit, SAFETY_FACTOR)!;
    expect(inputs.arms.left!.person.arms).toBe('left');
    expect(inputs.arms.right!.person.arms).toBe('right');
  });

  it('changes from any limbs to any others, sizing an arm that is new', () => {
    // One leg, then an arm added, the other arm, both legs, and back to one arm alone and one leg alone.
    let suit = suitDocument(RIGHT_LEG);
    for (const config of [{ arms: ['right'], legs: ['right'] }, { arms: ['left', 'right'], legs: ['right'] }, WHOLE, LEFT_ARM, ARMS, RIGHT_ARM, LEGS] as const) {
      suit = withSuitConfig(suit, config);
      expect(configOf(suit)).toEqual({ arms: [...config.arms], legs: [...config.legs] });
      const inputs = suitInputsOf(suit, SAFETY_FACTOR)!;
      expect(Object.keys(inputs.arms).sort()).toEqual([...config.arms].sort());
      for (const side of config.arms) expect(inputs.arms[side]!.reference.arm).toBe(side);
    }
  });

  it('sizes the other arm on its own simulated arm when one arm is swapped for the other, and keeps the first arm’s for its return', () => {
    // Straight across, as the figure's two clicks do with a leg worn: right arm, no arm, left arm.
    const withLeg = suitDocument({ arms: ['right'], legs: ['right'] });
    const right = referenceFor(withLeg, 'right')!;
    const swapped = withSuitConfig(withSuitConfig(withLeg, RIGHT_LEG), { arms: ['left'], legs: ['right'] });
    expect(suitInputsOf(swapped, SAFETY_FACTOR)!.arms.left!.reference.arm).toBe('left');
    // And in one step, with no leg.
    const across = withSuitConfig(suitDocument(RIGHT_ARM), LEFT_ARM);
    expect(suitInputsOf(across, SAFETY_FACTOR)!.arms.left!.reference.arm).toBe('left');
    expect(referenceFor(withSuitConfig(across, RIGHT_ARM), 'right')).toEqual(right);
  });

  it('sizes the simulated arms and the person again for another wearer', () => {
    const large = suitDocument(ARMS, 'large'), small = withSuitWearer(large, 'small');
    expect(small.person!.heightMm).toBe(1550);
    for (const side of ['left', 'right'] as const) {
      expect(referenceFor(small, side)).toEqual(referenceFor(suitDocument(ARMS, 'small'), side));
      expect(referenceFor(small, side)!.id).not.toBe(referenceFor(large, side)!.id);
    }
  });

  it('keeps the regions a design already names beside the suit’s modules', () => {
    // A design for a right forearm, wrist and hand with both legs' hips, as the body outline starts one: the suit has leg
    // modules only, and the forearm is not a module.
    const design = withPerson(newAssembly(), personBrief(['forearm', 'wrist', 'hand', 'hip', 'thigh', 'knee'], { arms: 'right', legs: 'both' }, 1700), 'Forearm and hips');
    expect(configOf(design)).toEqual({ arms: [], legs: ['left', 'right'] });
    const oneLeg = withSuitConfig(design, { arms: [], legs: ['left'] });
    expect([...oneLeg.person!.regions].sort()).toEqual(['forearm', 'hand', 'hip', 'knee', 'thigh', 'wrist']);
    expect(oneLeg.person!.arms).toBe('right');
    // An arm module added keeps the wrist and gains the rest of the arm.
    const withArm = withSuitConfig(oneLeg, { arms: ['right'], legs: ['left'] });
    expect([...withArm.person!.regions].sort()).toEqual(['elbow', 'forearm', 'hand', 'hip', 'knee', 'shoulder', 'thigh', 'upper-arm', 'wrist']);
    expect(configOf(withArm)).toEqual({ arms: ['right'], legs: ['left'] });
  });

  it('keeps a suit that would have no limb as it was', () => {
    const suit = suitDocument(RIGHT_ARM);
    expect(withSuitConfig(suit, { arms: [], legs: [] })).toBe(suit);
  });
});
