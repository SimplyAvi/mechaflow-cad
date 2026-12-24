// @vitest-environment node
/* The arm assist standard worked out for a small, a median and a large simulated left arm: the same inputs give the same
 * design and code every time and every step says what it decided; a different arm or hand end changes it and runs the
 * checks again; the arm drawn into a design is the arm the standard would draw, and one moved by hand is kept and followed;
 * and a design that fails says what would make each failure pass. The whole path in the app is the gate's arm-standard journey. */
import { describe, expect, it } from 'vitest';
import { personBrief, withPerson } from '../../body/person';
import { layoutOf } from '../../layout/geometry';
import { movePoint } from '../../layout/edit';
import { newAssembly, type AssemblyDocument } from '../../precision/documents';
import { openDocument, saveDocument } from '../../precision/documentFile';
import { SAMPLE_ARMS } from '../sample/arms';
import { armProgress, drawArm, editedByHand, inputsOf, savedOf, withClinicianCheck, withHandEnd, withSimulatedArm } from './progress';
import { armDesign, ARM_STANDARD, STEPS, TARGET_KG } from './standard';

const arm = (id: string) => SAMPLE_ARMS.find(item => item.id === id)!;
const SMALL = 'arm-01', MEDIAN = 'arm-12', LARGE = 'arm-24';
const SAFETY = 2;

const designOf = (id: string): AssemblyDocument =>
  withSimulatedArm(withPerson(newAssembly(`Left arm, ${id}`), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left')), arm(id));
const blankOf = () => withPerson(newAssembly('x'), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left'));
const work = (assembly: AssemblyDocument) => armDesign(inputsOf(assembly, SAFETY)!);

describe('the arm assist standard', () => {
  it.each([[SMALL], [MEDIAN], [LARGE]])('gives simulated arm %s the same design and code from the same inputs, and every step says what it decided and why', id => {
    const first = work(designOf(id)), again = work(designOf(id));
    expect(again.code).toBe(first.code);
    expect(again.code).toMatch(/^AS1-[0-9A-F]{4}-[0-9A-F]{4}$/);
    expect(JSON.stringify(again.steps)).toBe(JSON.stringify(first.steps));
    expect(first.steps.map(step => step.id)).toEqual(['body', 'cuffs', 'hand', 'motors', 'lift', 'motor', 'mass', 'summary']);
    expect(first.steps.map(step => step.id)).toEqual(STEPS.map(step => step.id));
    for (const step of first.steps) {
      expect(step.decided.length, `${step.id} decided`).toBeGreaterThan(0);
      expect(step.why.length, `${step.id} why`).toBeGreaterThan(0);
    }
    expect(ARM_STANDARD.id).toBe('AS-1');
  });

  it.each([[SMALL], [MEDIAN], [LARGE]])('rates arm %s against 25 lb with the elbow bent and 20 lb at full reach, and holds the machine to 5 kg', id => {
    const design = work(designOf(id));
    const bent = design.lift!.bent!.maxKg! / 0.45359237, reach = design.lift!.reach!.maxKg! / 0.45359237;
    expect(bent).toBeGreaterThanOrEqual(25 - 1e-6);
    expect(reach).toBeGreaterThanOrEqual(20 - 1e-6);
    expect(design.budget.totalKg).toBeLessThan(TARGET_KG);
    expect(design.checks.find(check => check.id === 'lift-bent')!.pass).toBe(true);
    expect(design.checks.find(check => check.id === 'mass')!.pass).toBe(true);
    for (const name of ['motor-shoulder', 'motor-elbow', 'cable-side']) expect(design.checks.find(check => check.id === name)!.pass, name).toBe(true);
  });

  it('works the whole standard again for another arm, and the arm’s own sizes change what is decided', () => {
    const median = work(designOf(MEDIAN)), large = work(designOf(LARGE)), small = work(designOf(SMALL));
    expect(new Set([small.code, median.code, large.code]).size).toBe(3);
    // Its cuffs are made to its own forearm, and its upper arm's from the forearm's widest section.
    expect(large.forearmCuff.kg).toBeGreaterThan(small.forearmCuff.kg);
    expect(large.upperCuff.kg).toBeGreaterThan(small.upperCuff.kg);
    // The same design given another arm, as the panel does: the checks are worked on the new arm at once.
    const swapped = withSimulatedArm(designOf(SMALL), arm(LARGE));
    expect(work(swapped).code).toBe(large.code);
  });

  it('draws the links and works the lift at the person’s own standing height', () => {
    const tall = withPerson(designOf(MEDIAN), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left', 1900));
    const short = work(designOf(MEDIAN)), taller = work(tall);
    // Winter's upper arm is 0.186 of stature: 1.75 m is 326 mm and 1.9 m is 353 mm.
    expect(short.sizes.upperMm).toBe(326);
    expect(taller.sizes.upperMm).toBe(353);
    expect(taller.code).not.toBe(short.code);
  });

  it('says what would make each failure pass, and gives the small arm’s failed hand checks the hand assist standard’s words', () => {
    const small = work(designOf(SMALL));
    expect(small.passes).toBe(false);
    expect(small.failures.length).toBeGreaterThan(0);
    for (const check of small.failures) expect(check.fix, check.id).toMatch(/\S/);
    expect(small.failures.every(check => check.step === 'hand')).toBe(true);
    expect(work(designOf(MEDIAN)).passes).toBe(true);
    expect(work(designOf(MEDIAN)).failures).toEqual([]);
  });

  it('takes the powered grip as another hand end: no hand checks, no hand pieces, and a different code', () => {
    const standard = work(designOf(SMALL)), powered = work(withHandEnd(designOf(SMALL), 'powered-grip'));
    expect(powered.hand).toBeNull();
    expect(powered.checks.some(check => check.step === 'hand')).toBe(false);
    expect(powered.passes).toBe(true);
    expect(powered.code).not.toBe(standard.code);
    expect(powered.parts.map(part => part.name)).toContain('Forearm cuff shell');
    expect(standard.parts.map(part => part.name)).not.toContain('Forearm cuff shell');
  });

  it('exports the cuffs of the forearm and the upper arm and the printed parts of the hand, and buys the springs and bearings', () => {
    const design = work(designOf(MEDIAN));
    const names = design.parts.map(part => part.name);
    expect(names).toEqual(expect.arrayContaining(['Forearm cuff liner', 'Upper arm cuff shell', 'Upper arm cuff liner', 'Forearm piece', 'Coil carrier']));
    expect(design.bought.map(item => item.count)).toEqual([4, 4]);
    expect(design.bought.map(item => item.name).join(' ')).toMatch(/bearing/);
  });
});

describe('the arm drawn into a design', () => {
  it('is the arm the standard would draw, so drawing it does not change the design', () => {
    const before = designOf(MEDIAN);
    const proposed = work(before);
    const drawn = drawArm(before, SAFETY);
    expect(layoutOf(drawn).points.length).toBeGreaterThan(5);
    expect(drawn.instances.length).toBe(2);
    const after = work(drawn);
    expect(after.source).toBe('drawn');
    expect(after.code).toBe(proposed.code);
    expect(armProgress(drawn, after).states).toMatchObject({ body: 'done', motors: 'done', lift: 'pass', motor: 'pass', mass: 'pass', summary: 'pass' });
    // Until it is drawn the checks are worked on the machine the standard would draw, and say so by the step still waiting.
    expect(armProgress(before, proposed).states).toMatchObject({ body: 'done', motors: 'next', lift: 'pass', summary: 'pass' });
    expect(armProgress(blankOf(), null).states).toMatchObject({ body: 'next', motors: 'later', lift: 'later', summary: 'later' });
  });

  it('draws again over the earlier arm rather than beside it', () => {
    const drawn = drawArm(drawArm(designOf(MEDIAN), SAFETY), SAFETY);
    expect(drawn.instances.length).toBe(2);
    expect(layoutOf(drawn).cables.length).toBe(2);
  });

  it('keeps a motor dragged by hand where it was put, and the checks follow it', () => {
    const drawn = drawArm(designOf(MEDIAN), SAFETY);
    const design = work(drawn);
    const shoulderDrum = design.ids.shoulderDrum;
    const at = layoutOf(drawn).points.find(point => point.id === shoulderDrum)!.atMm;
    const moved = movePoint(drawn, shoulderDrum, [at[0]!, at[1]!, at[2]! + 120]);
    expect(editedByHand(moved)).toBe(true);
    const after = work(moved);
    expect(after.source).toBe('drawn');
    expect(after.code).not.toBe(design.code);
    expect(armProgress(moved, after)).toMatchObject({ edited: true, drawn: true, stale: false });
    expect(armProgress(drawn, design).edited).toBe(false);
    // Another arm for the same person leaves a layout moved by hand as it is, and says so rather than drawing over it.
    const resized = withSimulatedArm(moved, arm(LARGE));
    expect(work(resized).source).toBe('drawn');
    expect(armProgress(resized, work(resized)).states.motors).toBe('done');
    // The checks were worked on the moved layout: its shoulder cable is longer, so the machine weighs more.
    expect(after.budget.totalKg).toBeGreaterThan(design.budget.totalKg);
  });

  it('works the checks on the arm the person’s new sizes draw, while the earlier drawing is unedited', () => {
    const drawn = drawArm(designOf(MEDIAN), SAFETY);
    const swapped = withSimulatedArm(drawn, arm(LARGE));
    const design = work(swapped);
    expect(design.source).toBe('proposed');
    expect(design.code).toBe(work(designOf(LARGE)).code);
    expect(armProgress(swapped, design).states.motors).toBe('update');
    expect(armProgress(swapped, design).stale).toBe(true);
  });

  it('is saved in the document file and read back as the same design, with no new field in the file', () => {
    const drawn = withClinicianCheck(withHandEnd(drawArm(designOf(LARGE), SAFETY), 'hand-standard'), 'AS1-0000-0000', true);
    const back = openDocument(JSON.parse(JSON.stringify(saveDocument(drawn)))).document as AssemblyDocument;
    expect(work(back).code).toBe(work(drawn).code);
    expect(savedOf(back)).toEqual(savedOf(drawn));
    expect(editedByHand(back)).toBe(false);
  });

  it('asks for a measured arm first', () => {
    expect(inputsOf(withPerson(newAssembly('x'), personBrief(['shoulder', 'elbow', 'forearm'], 'left')), SAFETY)).toBeNull();
    expect(() => drawArm(withPerson(newAssembly('x'), personBrief(['shoulder', 'elbow', 'forearm'], 'left')), SAFETY)).toThrow(/simulated arm/);
  });
});
