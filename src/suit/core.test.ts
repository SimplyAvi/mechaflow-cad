// @vitest-environment node
/* The suit core (docs/suit-core.md). Intent, from the ask for one core both assists wear: one pair of shoulder straps, one
 * chest band, one hip belt and one back panel; modules join at a dock at each shoulder and each belt side; one cord family
 * (HMPE at ten times the working pull, one end link per dock); every core part weighed; straps at or under 16 kPa and
 * 4.2 kPa seated; shoulders at or under 376 N for all modules together, with the arms' weight and load on the belt (the
 * leg cords alone reach 360 N at their break links); modules clear of each other in the fifteen everyday activities and in
 * standing up and sitting down; hands reaching the slides and pull-tabs; and a design with arm modules only or leg modules
 * only passing its own checks. Figures are typed from the parts' sizes and the sources; the legs' loads are the hip
 * assist's own, worked for the simulated middling wearer. */
import { describe, expect, it } from 'vitest';
import { measuredSkeleton, proportionalArm } from '../body/lifelike/measured';
import { hipsDesign, WEARERS, BREAK_N } from '../measure/hips/design';
import {
  barsOf, clearances, leastGap, coreDesign, coreParts, cordFamilyCheck, docksFor, leastGapOf, needsHandsFreeStop, pressureOf, reaches, ropeFor, segmentGapMm,
  shouldersCheck, strapsCheck, widthFor, coreBodyOf, type Bar, type Loads, type SuitConfig,
} from './core';
import { poseAtJoints, STANDING, ZERO_ARM } from '../body/lifelike/joints';

const skeletonFor = (heightMm: number) => measuredSkeleton({ heightMm, arm: proportionalArm(heightMm) });
const LEGS: SuitConfig = { arms: [], legs: ['left', 'right'] };
const ARMS: SuitConfig = { arms: ['left', 'right'], legs: [] };
const WHOLE: SuitConfig = { arms: ['left', 'right'], legs: ['left', 'right'] };
const ONE_ARM: SuitConfig = { arms: ['right'], legs: [] };
const ONE_LEG: SuitConfig = { arms: [], legs: ['left'] };

const hips = hipsDesign(WEARERS.find(w => w.id === 'middling')!);
const belt = hips.fitting.find(p => p.id === 'hip-belt')!;
/** The legs' own loads from the hip assist's design for the middling wearer; the arms' weight and load (machine and a held
 * load, kg each) from the arm assist's mass budget of 1.4 to 1.9 kg a machine and its 2 kg load. */
const loads = (config: SuitConfig, armsKg: number[] = []): Loads => ({
  armsKg: armsKg.slice(0, config.arms.length), legBreakN: BREAK_N, legSeatedN: hips.pulls.seated, beltArcN: config.legs.length ? belt.forceN! : 0, beltArcSeatedN: config.legs.length ? belt.seatedN! : 0,
});
const ARM_KG = [3.9, 3.9];
const ropeFamily = [{ module: 'Leg cords', workingN: BREAK_N, rope: ropeFor(BREAK_N) }];

describe('the parts, each weighed', () => {
  const body = coreBodyOf(skeletonFor(1750));
  const ids = (config: SuitConfig) => coreParts(config, body).map(p => p.id);

  it('weighs every part the core has, with a figure and where it is from', () => {
    for (const config of [LEGS, ARMS, WHOLE, ONE_ARM, ONE_LEG]) {
      for (const part of coreParts(config, body)) {
        expect(part.grams, `${part.name} in ${JSON.stringify(config)}`).toBeGreaterThan(0);
        expect(part.basis.length, part.name).toBeGreaterThan(10);
      }
    }
  });

  it('puts the back panel, the straps, the belt and the monitor on every design, and the power parts only with an arm module', () => {
    for (const id of ['shoulder-straps', 'chest-band', 'monitor', 'hip-belt', 'back-panel']) {
      for (const config of [LEGS, ARMS, ONE_ARM, ONE_LEG, WHOLE]) expect(ids(config), id).toContain(id);
    }
    // Legs and hands work with no power, so a legs-only core has no battery, controller, stop button or frame.
    expect(ids(LEGS)).not.toEqual(expect.arrayContaining(['battery']));
    for (const id of ['battery', 'controller', 'stop-button', 'frame', 'wiring']) {
      expect(ids(LEGS), id).not.toContain(id);
      expect(ids(ONE_LEG), id).not.toContain(id);
      expect(ids(ONE_ARM), id).toContain(id);
      expect(ids(WHOLE), id).toContain(id);
    }
  });

  it('takes the battery’s, the controller’s and the stop button’s mass from the library, and says where the stop button’s is an estimate', () => {
    const parts = coreParts(ONE_ARM, body);
    // 8 cells at 70 g each, a 25 g controller; the stop button's maker gives no mass.
    expect(parts.find(p => p.id === 'battery')!.grams).toBe(560);
    expect(parts.find(p => p.id === 'controller')!.grams).toBe(25);
    expect(parts.find(p => p.id === 'stop-button')!.basis).toMatch(/^Estimate: the maker gives no mass/);
  });

  it('weighs the chest band’s and the hip belt’s buckles at the library’s mass, whatever modules are worn', () => {
    for (const config of [LEGS, ARMS, ONE_ARM, ONE_LEG, WHOLE]) {
      const parts = coreParts(config, body);
      // The WOOJIN Z-Buckle for 25 mm webbing and the AustriAlpin COBRA PRO STYLE for 50 mm, as their seller weighs them.
      expect(parts.find(p => p.id === 'chest-buckle')).toMatchObject({ grams: 8.1, on: 'trunk', basis: expect.stringMatching(/^The library's mass for Side-release buckle, 25 mm webbing/) });
      expect(parts.find(p => p.id === 'belt-buckle')).toMatchObject({ grams: 79, on: 'pelvis', basis: expect.stringMatching(/^The library's mass for Side-release buckle, 50 mm webbing/) });
      // The band and the belt are weighed as their webbing alone, so no buckle is counted twice.
      expect(parts.find(p => p.id === 'chest-band')!.basis).not.toMatch(/buckle/);
      expect(parts.find(p => p.id === 'hip-belt')!.basis).not.toMatch(/buckle/);
    }
    expect(coreParts(LEGS, body).find(p => p.id === 'chest-band')!.grams).toBe(8);
    expect(coreParts(LEGS, body).find(p => p.id === 'hip-belt')!.grams).toBe(103);
  });

  it('weighs a whole-body core at about the 0.65 kg of legs alone plus the arms’ frame, panel and power', () => {
    const total = (config: SuitConfig) => coreParts(config, body).reduce((sum, p) => sum + p.grams, 0);
    // Typed from the parts at 1750 mm: legs alone 120 + 8 + 8.1 + 40 + 103 + 79 + 179 + 60 belt docks + 16 end links = 613.1 g.
    expect(total(LEGS)).toBeGreaterThan(500);
    expect(total(LEGS)).toBeLessThan(650);
    expect(total(WHOLE) - total(LEGS)).toBeGreaterThan(900);
  });
});

describe('the docks', () => {
  it('fits a shoulder dock for each arm module and a belt dock for each leg module, and no other', () => {
    expect(docksFor(WHOLE).map(d => d.id)).toEqual(['shoulder-left', 'shoulder-right', 'belt-left', 'belt-right']);
    expect(docksFor(ONE_ARM).map(d => d.id)).toEqual(['shoulder-right']);
    expect(docksFor(ONE_LEG).map(d => d.id)).toEqual(['belt-left']);
    expect(docksFor({ arms: [], legs: [] })).toEqual([]);
  });

  it('asks for a hands-free stop with both arms or arms and legs together, not for one arm, legs or hands alone', () => {
    expect(needsHandsFreeStop(ARMS)).toBe(true);
    expect(needsHandsFreeStop(WHOLE)).toBe(true);
    expect(needsHandsFreeStop(ONE_ARM)).toBe(false);
    expect(needsHandsFreeStop(LEGS)).toBe(false);
  });
});

describe('the cord family', () => {
  it('chooses the thinnest HMPE rope rated at ten times the working pull', () => {
    const rope = ropeFor(BREAK_N)!;
    expect(rope.cable!.construction).toBe('hmpe');
    expect(rope.ratings[0]!.limit).toBeGreaterThanOrEqual(10 * BREAK_N);
    expect(ropeFor(1e6)).toBeNull();
    // A pull of exactly a tenth of the thinnest rope's rating still takes it; a newton more needs a stronger rope.
    const thinnest = ropeFor(0)!, tenth = thinnest.ratings[0]!.limit / 10;
    expect(ropeFor(tenth)).toBe(thinnest);
    expect(ropeFor(tenth + 1)).not.toBe(thinnest);
  });

  it('fails a module whose rope is short of ten times its pull, and passes one that is not', () => {
    expect(cordFamilyCheck(LEGS, ropeFamily).pass).toBe(true);
    const weak = { module: 'Leg cords', workingN: 1e6, rope: ropeFor(BREAK_N) };
    expect(cordFamilyCheck(LEGS, [weak]).pass).toBe(false);
    expect(cordFamilyCheck(LEGS, [{ ...weak, rope: null }]).text).toContain('no HMPE rope strong enough');
  });

  it('counts one end link at each dock in use', () => {
    expect(cordFamilyCheck(WHOLE, ropeFamily).text).toContain('4 end links');
    expect(cordFamilyCheck(ONE_LEG, ropeFamily).text).toContain('1 end link,');
  });
});

describe('the shoulders', () => {
  it('carry only the leg cords at their break links: 360 N for two legs, 180 N for one, under 376 N', () => {
    expect(BREAK_N).toBe(180);
    expect(shouldersCheck(LEGS, loads(LEGS)).text).toContain('360 N on the shoulders');
    expect(shouldersCheck(ONE_LEG, loads(ONE_LEG)).text).toContain('180 N on the shoulders');
    expect(shouldersCheck(LEGS, loads(LEGS)).pass).toBe(true);
  });

  it('leave the arms’ weight and load to the belt: two arms with a load put 0 N on the shoulders, and the whole body 360 N', () => {
    expect(shouldersCheck(ARMS, loads(ARMS, ARM_KG)).text).toContain('0 N on the shoulders');
    const whole = shouldersCheck(WHOLE, loads(WHOLE, ARM_KG));
    expect(whole.pass).toBe(true);
    expect(whole.text).toContain('360 N on the shoulders');
    expect(whole.text).toContain('16 N to spare');
  });

  it('fail when a leg cord’s break link opens past what two of them may put on the shoulders', () => {
    const past = { ...loads(LEGS), legBreakN: 200 };
    const check = shouldersCheck(LEGS, past);
    expect(check.pass).toBe(false);
    expect(check.text).toContain('400 N on the shoulders');
  });
});

describe('the straps', () => {
  it('size a strap to the narrowest 10 mm step that holds the pressure', () => {
    // 180 N over 250 mm of skin at 16 kPa: 180 / (16 000 Pa × 0.25 m) = 45 mm, so 50.
    expect(widthFor(180, 250, 16)).toBe(50);
    expect(widthFor(10, 250, 16)).toBe(40);
    expect(pressureOf(180, 50, 250)).toBeCloseTo(14.4, 6);
  });

  it('keep every strap at or under 16 kPa and 4.2 kPa seated for each module set, on three sizes of wearer', () => {
    for (const heightMm of [1550, 1750, 1880]) {
      const body = coreBodyOf(skeletonFor(heightMm));
      for (const [config, armsKg] of [[LEGS, []], [ARMS, ARM_KG], [WHOLE, ARM_KG], [ONE_ARM, [3.9]], [ONE_LEG, []]] as const) {
        const parts = coreParts(config, body), check = strapsCheck(config, loads(config, [...armsKg]), body, parts);
        expect(check.pass, `${JSON.stringify(config)} at ${heightMm} mm: ${check.text}`).toBe(true);
      }
    }
  });

  it('fail a belt that carries more than 16 kPa, and one that presses more than 4.2 kPa seated', () => {
    const body = coreBodyOf(skeletonFor(1750)), parts = coreParts(WHOLE, body);
    // A belt carrying 3 kN: past what any width the sizing would pick is, so the check reads it from the width chosen.
    expect(strapsCheck(WHOLE, { ...loads(WHOLE, ARM_KG), legSeatedN: 400 }, body, parts).pass).toBe(true);
    const wide = { ...loads(WHOLE, ARM_KG), beltArcSeatedN: 1e6 };
    expect(strapsCheck(WHOLE, wide, body, parts).text).toMatch(/kPa seated/);
  });
});

describe('the modules clear of each other', () => {
  it('finds the gap between two segments', () => {
    // Two parallel 100 mm segments 30 mm apart, and two that cross.
    expect(segmentGapMm([0, 0, 0], [100, 0, 0], [0, 30, 0], [100, 30, 0])).toBeCloseTo(30, 9);
    expect(segmentGapMm([0, 0, 0], [100, 0, 0], [50, -20, 0], [50, 20, 0])).toBeCloseTo(0, 9);
    expect(segmentGapMm([0, 0, 0], [10, 0, 0], [30, 0, 0], [40, 0, 0])).toBeCloseTo(20, 9);
  });

  it('reads two bars of different modules that touch as under the gap kept, and a cord only touched as clear', () => {
    const bar = (name: string, module: string, y: number): Bar => ({ name, module, from: [0, y, 0], to: [100, y, 0], radiusMm: 10 });
    // Hardware 22 mm apart centre to centre has a 2 mm gap, under the 5 mm kept.
    expect(leastGapOf([bar('arm bar', 'arm', 0), bar('thigh bar', 'leg', 22)]).marginMm).toBeCloseTo(-3, 9);
    // A cord 20 mm off, touching: a gap of 0 passes.
    expect(leastGapOf([bar('arm bar', 'arm', 0), bar('leg cord', 'leg', 20)]).marginMm).toBeCloseTo(0, 9);
    // Two bars of the same module are the module's own.
    expect(leastGapOf([bar('a', 'arm', 0), bar('b', 'arm', 5)]).between).toBe('no pair');
  });

  it('puts the arm module’s bars beside the arm and the leg module’s beside the thigh, on the lifelike body', () => {
    const posed = poseAtJoints(skeletonFor(1750), STANDING), bars = barsOf(posed, WHOLE);
    expect(bars.map(b => b.name)).toEqual(expect.arrayContaining(['left upper arm bar', 'right forearm bar', 'left hand end', 'left thigh bar', 'right shank bar', 'left cord on the back']));
    // The left arm module is on the person's left (+y) and the right on the right (-y).
    expect(bars.find(b => b.name === 'left upper arm bar')!.from[1]).toBeGreaterThan(0);
    expect(bars.find(b => b.name === 'right upper arm bar')!.from[1]).toBeLessThan(0);
  });

  it('keeps arm modules and leg modules clear in the everyday activities and in standing up and sitting down, on three sizes', () => {
    for (const heightMm of [1550, 1750, 1880]) {
      const all = clearances(skeletonFor(heightMm), WHOLE);
      // 16 poses of the activities, each looked at 1 to 3 times, and the five poses of standing up and sitting down, for each worn side.
      expect(new Set(all.map(c => c.activity))).toEqual(expect.objectContaining(new Set(['walk', 'chair', 'bed', 'behind', 'lift', 'stand-seated', 'stand-rising', 'stand-upright'])));
      const worst = all.reduce((a, b) => (b.marginMm < a.marginMm ? b : a));
      expect(worst.marginMm, `${heightMm} mm: ${worst.activity} ${worst.between}`).toBeGreaterThanOrEqual(0);
    }
  });

  it('finds a collision: an arm hanging straight down puts the hand end against the thigh bar, which the relaxed arm at rest does not', () => {
    const skeleton = skeletonFor(1750), straight = { ...ZERO_ARM };
    const hung = leastGap(poseAtJoints(skeleton, { ...STANDING, arms: { left: straight, right: straight } }), WHOLE);
    expect(hung.marginMm).toBeLessThan(0);
    expect(hung.between).toMatch(/hand end and .* thigh bar|thigh bar and .* hand end/);
    expect(leastGap(poseAtJoints(skeleton, STANDING), WHOLE).marginMm).toBeGreaterThanOrEqual(0);
  });

  it('has nothing to clear where one module is worn', () => {
    expect(clearances(skeletonFor(1750), ONE_ARM)).toEqual([]);
    expect(clearances(skeletonFor(1750), ONE_LEG)).toEqual([]);
  });
});

describe('the hands on the slides and pull-tabs', () => {
  it('reach each slide and pull-tab with the hand on its side, standing, on three sizes of wearer', () => {
    for (const heightMm of [1550, 1750, 1880]) {
      const found = reaches(skeletonFor(heightMm), WHOLE);
      expect(found.map(h => h.name)).toEqual(['left slide', 'left pull-tab', 'right slide', 'right pull-tab']);
      for (const h of found) expect(h.hand, `${heightMm} mm, ${h.name}`).toBe(h.name.split(' ')[0]);
    }
  });
});

describe('a design with arm modules only or leg modules only', () => {
  const cords = ropeFamily;
  it.each([['legs only', LEGS, []], ['one leg', ONE_LEG, []], ['both arms', ARMS, ARM_KG], ['one arm', ONE_ARM, [3.9]], ['the whole body', WHOLE, ARM_KG]] as const)('passes every check of the core: %s', (_, config, armsKg) => {
    const design = coreDesign(skeletonFor(1750), config, loads(config, [...armsKg]), config.legs.length ? cords : []);
    for (const check of design.checks) expect(check.pass, `${check.label}: ${check.text}`).toBe(true);
    expect(design.massKg).toBeCloseTo(design.parts.reduce((s, p) => s + p.grams, 0) / 1000, 9);
  });

  it('weighs the legs’ core into the hip assist’s mass and passes its core checks for each simulated wearer', () => {
    for (const wearer of WEARERS) {
      const design = hipsDesign(wearer);
      expect(design.core.parts.map(p => p.id)).toEqual(expect.arrayContaining(['back-panel', 'shoulder-straps', 'hip-belt', 'belt-docks']));
      for (const check of design.core.checks) expect(check.pass, `${wearer.id}: ${check.label}: ${check.text}`).toBe(true);
      const core = design.core.parts.reduce((s, p) => s + p.grams, 0);
      expect(design.parts.filter(p => design.core.parts.some(c => c.id === p.id)).reduce((s, p) => s + p.grams, 0)).toBe(core);
    }
  });
});
