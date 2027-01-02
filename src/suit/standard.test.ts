// @vitest-environment node
/* The suit standard, SU-1 (docs/suit-standard.md). Intent, from the ask: one suit that bends to one arm, two arms, one
 * leg, two legs or the whole body, with tension cables, so that it is useful. From the limbs picked it gives the core, an
 * arm module (AS-1 with its HS-5 hand end) for each arm and a leg module (an HU-2 cord) for each leg; runs each module's
 * own standard; then checks the suit as one thing: standing up and sitting down with every module's mass where it is
 * worn, the total mass with the back unit weighed, the shoulders and the straps, and a stop within reach for what is
 * worn. The arms are taken at the lightest machine their own checks allow, and a suit still too heavy to stand up in
 * fails and says what would pass. The wearer's stop with no free hand is the chin pad at the collar, as chosen on the
 * plan. Legs and hands work with no power. Suits are the middling simulated wearer's, started as the app starts them. */
import { describe, expect, it } from 'vitest';
import { updateStandIn } from '../layout/edit';
import { armDesign } from '../measure/arm/standard';
import { drawArm, inputsOf } from '../measure/arm/progress';
import { standingBare, WEARERS } from '../measure/hips/design';
import { hipsStandard } from '../measure/hips/standard';
import { SHOULDERS_N } from './core';
import { ARMS, ARM_AND_LEG, LEFT_ARM, LEGS, RIGHT_ARM, RIGHT_LEG, SAFETY_FACTOR, WHOLE, suitDocument, suitOf } from './fixtures';
import { suitInputsOf } from './progress';
import { SETS, motorsOf, setOf, stopsFor, suitDesign, suitName, toggled, type SuitDesign, type TogetherId } from './standard';

const middling = WEARERS.find(wearer => wearer.id === 'middling')!;
const check = (design: SuitDesign, id: TogetherId) => design.checks.find(item => item.id === id)!;
/** The share in a check's figure, "102.9% of …", as a number. */
const percent = (text: string) => Number(/([\d.]+)%/.exec(text)![1]);
const grams = (design: SuitDesign, module: string) => design.parts.filter(part => part.module === module).reduce((sum, part) => sum + (part.grams ?? 0), 0);

const whole = suitOf(WHOLE), legs = suitOf(LEGS), arms = suitOf(ARMS), rightArm = suitOf(RIGHT_ARM), rightLeg = suitOf(RIGHT_LEG);
const wholeOn = { small: suitOf(WHOLE, 'small'), middling: whole, large: suitOf(WHOLE, 'large') };

describe('what is picked', () => {
  it('names the suit from its limbs, by the wearer’s own sides', () => {
    expect([RIGHT_ARM, LEFT_ARM, ARMS, RIGHT_LEG, LEGS, WHOLE, { arms: ['right'], legs: ['left', 'right'] } as const].map(suitName)).toEqual([
      'Right arm suit', 'Left arm suit', 'Both arms suit', 'Right leg suit', 'Both legs suit', 'Whole body suit', 'Right arm and both legs suit',
    ]);
  });

  it('offers one arm, two arms, one leg, two legs and the whole body, and takes any mix of limbs', () => {
    expect(SETS.map(set => set.label)).toEqual(['One arm', 'Two arms', 'One leg', 'Two legs', 'Whole body']);
    expect(SETS.map(set => setOf(set.config))).toEqual(['one-arm', 'two-arms', 'one-leg', 'two-legs', 'whole-body']);
    // A left arm added to a right leg, then the leg dropped: a mix is no set, and what is left is one arm.
    const mixed = toggled(RIGHT_LEG, 'arm', 'left');
    expect(mixed).toEqual({ arms: ['left'], legs: ['right'] });
    expect(setOf(mixed)).toBeNull();
    expect(toggled(mixed, 'leg', 'right')).toEqual(LEFT_ARM);
  });

  it('asks for a limb before it makes a suit', () => {
    expect(() => suitDesign({ config: { arms: [], legs: [] }, wearer: 'middling', arms: {} })).toThrow('Pick at least one arm or one leg');
  });
});

describe('one suit from the limbs', () => {
  it('gives an arm module to each arm and a leg module to each leg, each under its own standard', () => {
    expect(whole.modules.map(module => [module.name, module.standard])).toEqual([
      ['Left arm module', 'AS-1'], ['Right arm module', 'AS-1'], ['Leg modules, left and right', 'HU-2'],
    ]);
    expect(rightArm.modules.map(module => [module.name, module.standard])).toEqual([['Right arm module', 'AS-1']]);
    expect(rightLeg.modules.map(module => [module.name, module.standard])).toEqual([['Right leg module', 'HU-2']]);
    for (const module of whole.modules) expect(module.code).toMatch(module.standard === 'AS-1' ? /^AS1-/ : /^HU2-/);
  });

  it('gives each arm module the hand end, whose palm stays clear and has no motor', () => {
    for (const module of ['Left arm module', 'Right arm module']) expect(whole.parts.filter(part => part.module === module).map(part => part.name)).toContain('Hand end');
  });

  it('has two motors an arm and none for a leg, and no battery, controller or stop button where nothing is powered', () => {
    expect([RIGHT_ARM, ARMS, RIGHT_LEG, LEGS, WHOLE].map(motorsOf)).toEqual([2, 4, 0, 0, 4]);
    const powered = ['Battery pack', 'Controller', 'Stop button'];
    expect(legs.parts.map(part => part.name).filter(name => powered.includes(name))).toEqual([]);
    expect(whole.parts.map(part => part.name).filter(name => powered.includes(name))).toEqual(['Controller', 'Battery pack', 'Stop button']);
  });

  it('gives the same code for the same suit and another for another', () => {
    expect(whole.code).toMatch(/^SU1-[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(suitDesign(whole.inputs).code).toBe(whole.code);
    expect(new Set([whole, legs, arms, rightArm, rightLeg, suitOf(LEFT_ARM), suitOf(WHOLE, 'small')].map(design => design.code)).size).toBe(7);
  });
});

describe('the arms at their lightest', () => {
  it('weighs an arm drawn with a heavier link at the lightest machine its own checks allow, and says how much lighter', () => {
    // The right arm's machine as the arm standard draws it, then its upper link made a thick-walled tube by hand.
    const drawn = drawArm(suitDocument(RIGHT_ARM), SAFETY_FACTOR);
    const asDrawn = inputsOf(drawn, SAFETY_FACTOR)!;
    const link = asDrawn.ids!.upperLink;
    const shape = drawn.layout!.standIns.find(item => item.id === link)!.shape;
    if (shape.kind !== 'link' || !shape.hollow) throw Error('The upper arm is drawn as a hollow link.');
    const outerMm = shape.hollow.outerMm;
    const thick = updateStandIn(drawn, link, { hollow: { outerMm, wallMm: outerMm / 2 - 0.5 } });
    const heavy = armDesign(inputsOf(thick, SAFETY_FACTOR)!), light = armDesign(asDrawn);
    expect(heavy.budget.totalKg).toBeGreaterThan(light.budget.totalKg);

    const suit = suitDesign(suitInputsOf(thick, SAFETY_FACTOR)!);
    expect(suit.arms[0]!.source).toBe('lightest');
    expect(suit.arms[0]!.savedKg).toBeCloseTo(heavy.budget.totalKg - light.budget.totalKg, 3);
    expect(suit.mass.armsKg).toBeCloseTo(light.budget.totalKg, 3);
  });
});

describe('the whole suit, checked', () => {
  it('fails the whole-body suit at standing up on each of the three simulated wearers, and not for want of a check', () => {
    for (const suit of Object.values(wholeOn)) {
      expect(suit.checks[0]!.state).toBe('fail');
      expect(suit.passes).toBe(false);
    }
  });

  it('runs seven checks in the order they are numbered', () => {
    expect(whole.checks.map(item => [item.number, item.id])).toEqual([[1, 'standing'], [2, 'mass'], [3, 'shoulders'], [4, 'straps'], [5, 'clear'], [6, 'reach'], [7, 'stop']]);
  });

  it('weighs the whole suit with the back unit: the core, each arm module and the leg modules add up to the total', () => {
    const sum = whole.parts.reduce((total, part) => total + (part.grams ?? 0), 0);
    // Each part is listed to the gram, so the list adds up to the total within a few grams.
    expect(whole.mass.totalKg).toBeCloseTo(sum / 1000, 1);
    expect(whole.mass.totalKg).toBeCloseTo(whole.mass.coreKg + whole.mass.armsKg + whole.mass.legsKg, 6);
    // The battery pack is weighed in the core: eight cells, 560 g.
    expect(whole.parts.find(part => part.name === 'Battery pack')!.grams).toBe(560);
    expect(grams(whole, 'Core') / 1000).toBeCloseTo(whole.mass.coreKg, 6);
    expect(check(whole, 'mass').value).toBe(`${whole.mass.totalKg.toFixed(1)} kg, every part weighed`);
  });

  it('passes the leg suit alone standing up and sitting down, within the wearer’s own strength', () => {
    const standing = check(legs, 'standing');
    expect(standing.state).toBe('pass');
    expect(percent(standing.value)).toBeLessThanOrEqual(100);
    expect(legs.passes).toBe(true);
  });

  it('fails a whole-body suit too heavy to stand up in, and says what would pass', () => {
    const standing = check(whole, 'standing');
    expect(standing.state).toBe('fail');
    expect(percent(standing.value)).toBeGreaterThan(100);
    expect(whole.passes).toBe(false);
    // The chin pad as tried is pressed by accident, so the stop fails beside it.
    expect(whole.failures.map(item => item.id)).toEqual(['standing', 'stop']);
    // What would pass names a mass to add that is under what this suit adds, and the leg strength that would carry it.
    const [, room, added] = /about ([\d.]+) kg or less added to the leg suit; this suit adds ([\d.]+) kg/.exec(standing.fix!)!;
    expect(Number(room)).toBeLessThan(Number(added));
    expect(Number(added)).toBeCloseTo(whole.mass.totalKg - legs.mass.totalKg, 1);
    const needs = Number(/legs at (\d+)% of a healthy older adult’s strength, not 70%/.exec(standing.fix!)![1]);
    expect(needs).toBeGreaterThan(70);
  });

  it('works the leg modules with every other module’s mass where it is worn: the arms’ on the arms, the back unit’s on the trunk', () => {
    const carried = whole.legs!.carried;
    const on = (where: string) => carried.filter(item => item.on === where).reduce((sum, item) => sum + item.grams, 0);
    const onArms = whole.arms.reduce((sum, arm) => sum + arm.design!.budget.armKg, 0) * 1000;
    expect(on('arms')).toBeCloseTo(onArms, 0);
    expect(on('trunk')).toBeGreaterThan(560);
    expect((on('arms') + on('trunk') + on('pelvis')) / 1000).toBeCloseTo(whole.mass.totalKg - legs.mass.totalKg, 1);
    expect(legs.legs!.carried).toEqual([]);
  });

  it('holds the shoulders to their limit with every module on: the leg cords’ break links, the arms’ weight on the belt', () => {
    const shoulders = check(whole, 'shoulders');
    expect(SHOULDERS_N).toBe(376);
    expect(shoulders.state).toBe('pass');
    // Two leg cords, each let go at its 180 N link.
    expect(shoulders.value).toContain('360 N');
    expect(check(whole, 'straps').state).toBe('pass');
    expect(check(whole, 'clear').state).toBe('pass');
    expect(check(whole, 'reach').state).toBe('pass');
  });

  it('leaves out what a suit has nothing to check', () => {
    expect(rightArm.checks.filter(item => item.state === 'not-part').map(item => item.id)).toEqual(['clear', 'reach']);
    expect(rightArm.passes).toBe(true);
  });

  it('checks standing up in a suit with no leg module against a healthy older adult’s strength, carrying the suit', () => {
    const standing = check(arms, 'standing');
    expect(standing.state).toBe('pass');
    expect(percent(standing.value)).toBeGreaterThan(73);
    expect(percent(standing.value)).toBeLessThan(100);
  });
});

describe('a stop within reach for what is worn', () => {
  const names = (design: SuitDesign) => design.stops.map(stop => stop.id);

  it('needs no stop button with nothing powered: the pull-tabs let the cords go, and the hands reach them', () => {
    expect(names(legs)).toEqual(['pull-tabs']);
    expect(check(legs, 'stop').state).toBe('pass');
    expect(stopsFor(RIGHT_LEG)[0]!.name).toBe('Pull-tab on the cord');
  });

  it('puts the belt button toward the free hand with one arm in a module, and that hand reaches it', () => {
    expect(names(rightArm)).toEqual(['belt-button', 'push-arm', 'app']);
    expect(rightArm.stops[0]!.who).toBe('The wearer’s free left hand, or a helper.');
    expect(suitOf(LEFT_ARM).stops[0]!.who).toBe('The wearer’s free right hand, or a helper.');
    expect(check(rightArm, 'stop').state).toBe('pass');
    expect(check(rightArm, 'stop').text).toContain('left hand');
  });

  it('gives two arms and the whole body the chin pad at the collar first, and fails the check where the pad as tried is pressed by accident', () => {
    expect(names(arms)).toEqual(['chin-pad', 'belt-button', 'push-arm', 'app']);
    expect(names(whole)).toEqual(['chin-pad', 'belt-button', 'push-arm', 'app', 'pull-tabs']);
    const stop = check(arms, 'stop');
    expect(stop.state).toBe('fail');
    expect(stop.value).toBe('Chin pad: reached by a 25° dip of the chin, but 4 of 26 trials press it by accident');
    expect(stop.text).toContain('tying shoes');
    expect(stop.fix).toContain('No place on the chin’s forward path passes both');
    expect(arms.open).toEqual([]);
    expect(arms.failures.map(item => item.id)).toEqual(['stop']);
    expect(arms.passes).toBe(false);
    expect(arms.chinPad!.rows.length).toBe(26);
    expect(rightArm.chinPad).toBeNull();
  });

  it('keeps the belt button for one arm worn with a leg: the other hand is free', () => {
    expect(names(suitOf(ARM_AND_LEG))).toEqual(['belt-button', 'push-arm', 'app', 'pull-tabs']);
  });
});

describe('the hip assist with what else the wearer carries', () => {
  it('takes more of the legs’ strength to stand up with mass carried on the trunk and the arms than without', () => {
    const alone = hipsStandard(middling).design.efforts.today;
    const loaded = hipsStandard({ ...middling, carried: [{ grams: 3000, on: 'trunk' }, { grams: 2000, on: 'arms' }] }).design.efforts.today;
    expect(loaded.knee).toBeGreaterThan(alone.knee);
    expect(loaded.hip).toBeGreaterThan(alone.hip);
  });

  it('reads standing up with nothing carried and no leg module as the share healthy older adults use: 73% at the knee, 88% at the hip', () => {
    const bare = standingBare(middling, []);
    expect(bare.knee).toBeCloseTo(0.73, 6);
    expect(bare.hip).toBeCloseTo(0.88, 6);
    const carrying = standingBare(middling, [{ grams: 5000, on: 'trunk' }]);
    expect(carrying.knee).toBeGreaterThan(0.73);
  });
});
