// @vitest-environment node
/* The hand assist standard worked out for a small, a median and a large simulated hand: the same inputs give the same
 * design and code every time, any change to an input changes it, every step says what it decided and why, and a
 * design takes the steps in order as its pieces are made, a right hand whose spring housing ends by a join included.
 * The whole path in the app is the gate's hand-standard and hand-standard-right journeys. */
import { describe, expect, it } from 'vitest';
import { newAssembly, type Proposal } from '../../precision/documents';
import { withReference } from '../reference';
import type { SampleArm } from '../sample/arms';
import { updateCuff } from '../cuff';
import { ASSIST_DEFAULTS, SPRINGS, type HandAssistSettings } from './assist';
import { handAssistRecord, springLabel, standardOf, withHandAssistSettings } from './parts';
import { arm, assemblyFor, measured } from './standardTestSupport';
import { EARLIER_STANDARDS, fitCuff, inputsOf, makeStep, standardDesign, standardOfCode, standardProgress, STEPS, updateToStandard, type StandardInputs } from './standard';

const inputs = (arm: SampleArm, settings: Partial<HandAssistSettings> = {}): StandardInputs => {
  const found = inputsOf(assemblyFor(arm))!;
  return { ...found, settings: { ...found.settings, ...settings } };
};

const HANDS = [
  { id: 'arm-01', size: 'small', fails: ['anchor-pressure', 'middle-knuckle-pressure'], measured: { openPullN: 0.8 } },
  { id: 'arm-12', size: 'median', fails: [], measured: {} },
  { id: 'arm-24', size: 'large', fails: [], measured: {} },
] as const;

describe('the hand assist standard', () => {
  it.each(HANDS)('gives $id ($size) the same design every time, and passes with the wearer’s own figures', ({ id, fails, measured: own }) => {
    const first = standardDesign(inputs(arm(id)));
    const again = standardDesign(inputs(arm(id)));
    expect(again.code).toBe(first.code);
    expect(again.code).toMatch(/^HS2-[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(JSON.stringify(again.steps)).toBe(JSON.stringify(first.steps));
    // At the starting figures it says plainly what fails; with what the wearer measured, it passes.
    expect(first.figures.checks.filter(check => !check.pass).map(check => check.id)).toEqual(fails);
    expect(first.passes).toBe(fails.length === 0);
    const fixed = standardDesign(inputs(arm(id), own));
    expect(fixed.passes).toBe(true);
    if (fails.length) expect(fixed.code).not.toBe(first.code);
  });

  // MEC-19 fit-to-hand: "If the same inputs now give different parts, name it HS-2 and keep HS-1 designs readable."
  it('names this standard HS-2, and still reads an HS-1 code and a part made before there were two as HS-1’s', () => {
    const design = standardDesign(inputs(arm('arm-12')));
    expect(standardOfCode(design.code)).toBe('HS-2');
    expect(standardOfCode('HS1-3FFF-D6CC')).toBe('HS-1');
    expect(EARLIER_STANDARDS.map(item => item.id)).toEqual(['HS-1']);
    expect(standardOfCode('HS3-3FFF-D6CC')).toBeNull();
    const record = handAssistRecord(design.pieces.find(piece => piece.kind === 'guide-ring')!.part)!;
    expect(standardOf(record)).toBe('HS-2');
    const { standard: _later, ...before } = record;
    expect(standardOf(before)).toBe('HS-1');
  });

  it('says for every step what it decided and why, in order', () => {
    const design = standardDesign(inputs(arm('arm-12')));
    expect(design.steps.map(step => step.id)).toEqual(STEPS.map(step => step.id));
    expect(design.steps.map(step => step.number)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const step of design.steps) {
      expect(step.decided.length, step.id).toBeGreaterThan(0);
      expect(step.why.length, step.id).toBeGreaterThan(0);
    }
    const rings = design.steps.find(step => step.id === 'rings')!;
    // Two rings on each finger and one on the thumb, each made round its lining.
    expect(rings.tables[0]!.rows).toHaveLength(9);
    const springs = design.steps.find(step => step.id === 'springs')!;
    expect(springs.tables[0]!.rows).toHaveLength(3);
    // The spring used is the strongest within the limits at rest.
    const used = design.springs.find(option => option.used)!;
    expect(used.fits).toBe(true);
    expect(design.springs.filter(option => option.fits && option.spring.forceN > used.spring.forceN)).toEqual([]);
  });

  it('changes the design code when any input changes', () => {
    const base = standardDesign(inputs(arm('arm-12'))).code;
    const broader = assemblyFor(arm('arm-12'));
    broader.measuredReference!.hand = { lengthMm: 193, breadthMm: 89 };
    expect(standardDesign(inputsOf(broader)!).code).not.toBe(base);
    expect(standardDesign(inputs(arm('arm-12'), { graspsPerDay: 101 })).code).not.toBe(base);
    expect(standardDesign(inputs(arm('arm-12'), { springItemId: 'constant-force-1845n2' })).code).not.toBe(base);
    // Three people, three designs.
    expect(new Set(HANDS.map(hand => standardDesign(inputs(arm(hand.id), hand.measured)).code)).size).toBe(3);
  });

  it('says when no spring is within the limits at rest, and uses the lightest the table marks as used', () => {
    // A pull of 0.2 N leaves 0.1 N at rest: under what even the lightest, 0.89 N spring gives through the guides.
    const design = standardDesign(inputs(arm('arm-12'), { openPullN: 0.2 }));
    expect(design.springs.some(option => option.fits)).toBe(false);
    expect(design.figures.spring.forceN).toBe(0.89);
    const springs = design.steps.find(step => step.id === 'springs')!;
    expect(springs.why).toContain('None of the three is within all of them, so the standard uses the lightest, the 0.89 N constant-force spring, which pulls least. The checks say what follows.');
    expect(springs.why.join(' ')).not.toMatch(/strongest of the three within all of them/);
    expect(springs.tables[0]!.rows.filter(row => row.label.endsWith('(used)')).map(row => row.label)).toEqual([`${springLabel(SPRINGS[0].itemId)} (used)`]);
    expect(design.figures.checks.find(check => check.id === 'rests-closed')!.pass).toBe(false);
  });

  it('says the cuff keeps its own settings once its wall is edited', () => {
    let assembly = fitCuff(assemblyFor(arm('arm-12')));
    const cuffWhy = () => standardDesign(inputsOf(assembly)!).steps.find(step => step.id === 'cuff')!;
    expect(cuffWhy().why.join(' ')).toMatch(/with the standard’s starting cuff settings/);
    const reference = assembly.measuredReference!;
    assembly = updateCuff(assembly, reference, [], { ...inputsOf(assembly)!.cuff, wallMm: 3 });
    const cuff = cuffWhy();
    expect(cuff.decided.find(item => item.label === 'Shell wall')!.value).toEqual({ mm: 3, digits: 1 });
    expect(cuff.why.join(' ')).not.toMatch(/starting cuff settings/);
    expect(cuff.why.join(' ')).toMatch(/The cuff placed in the design is kept with its own settings\./);
  });

  it('says what is missing before it can start', () => {
    const blank = withReference(newAssembly('Blank'), { ...measured(arm('arm-12')), hand: undefined });
    expect(() => standardDesign(inputsOf(blank)!)).toThrow(/length and breadth/);
    const short = withReference(newAssembly('Short'), { ...measured(arm('arm-12')), readings: [] });
    expect(() => standardDesign(inputsOf(short)!)).toThrow(/Two complete readings/);
  });

  it('takes the steps in order as the cuff and each group of pieces is made', () => {
    let assembly = assemblyFor(arm('arm-12'));
    const progress = () => standardProgress(assembly, [], standardDesign(inputsOf(assembly)!));
    const waiting = () => (assembly.proposals as Proposal[]).filter(item => item.status === 'pending');
    expect(progress().current).toBe('cuff');
    expect(progress().states).toMatchObject({ measure: 'done', cuff: 'next', rings: 'later', cables: 'later', springs: 'later', checks: 'later', make: 'later' });
    assembly = fitCuff(assembly);
    expect(progress().states).toMatchObject({ cuff: 'done', rings: 'next', cables: 'later', springs: 'later' });
    expect(progress().current).toBe('rings');
    assembly = makeStep(assembly, 'rings');
    // A step adds its own pieces and leaves nothing else waiting.
    expect(waiting()).toEqual([]);
    expect(progress().states).toMatchObject({ rings: 'done', cables: 'next', springs: 'later', checks: 'later' });
    expect(progress().current).toBe('cables');
    assembly = makeStep(assembly, 'cables');
    assembly = makeStep(assembly, 'springs');
    expect(waiting()).toEqual([]);
    expect(progress().states).toMatchObject({ cables: 'done', springs: 'done', checks: 'pass', make: 'next' });
    // A figure changed after the pieces are made asks for them to be made again.
    assembly = withHandAssistSettings(assembly, { ...ASSIST_DEFAULTS, wristRaiseDeg: 50 });
    expect(progress().states.cables).toBe('update');
    expect(progress().current).toBe('cables');
    assembly = updateToStandard(assembly, []);
    expect(progress().states).toMatchObject({ cuff: 'done', rings: 'done', cables: 'done', springs: 'done' });
  });

  it('makes every piece for sample arm 14’s right hand, whose spring housing ends just short of a join in the cuff', () => {
    // Making any step draws every proposed piece, so the rings wait on a housing section that ends 0.08° short of where
    // two of the cuff's arcs meet closing as drawn.
    let assembly = fitCuff(assemblyFor(arm('arm-14')));
    const progress = () => standardProgress(assembly, [], standardDesign(inputsOf(assembly)!));
    assembly = makeStep(assembly, 'rings');
    expect(progress().states).toMatchObject({ rings: 'done', cables: 'next' });
    expect(progress().current).toBe('cables');
    assembly = makeStep(assembly, 'cables');
    assembly = makeStep(assembly, 'springs');
    expect(progress().states).toMatchObject({ cables: 'done', springs: 'done', checks: 'pass', make: 'next' });
  });
});
