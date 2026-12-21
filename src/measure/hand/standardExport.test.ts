// @vitest-environment node
/* What leaves at the end of the standard: every printed part once with how many are worn, and a design sheet that is
 * the same text every time for the same design. The files themselves are meshed in the gate's hand-standard journey. */
import { describe, expect, it } from 'vitest';
import { fitCuff, inputsOf, makeStep, standardDesign, STEPS } from './standard';
import { designSheet, madeParts } from './standardExport';
import { arm, assemblyFor } from './standardTestSupport';

const built = () => makeStep(makeStep(makeStep(fitCuff(assemblyFor(arm('arm-12'))), 'rings'), 'cables'), 'springs');

describe('the export of a hand assist made to the standard', () => {
  it('prints each part once, with how many of it are worn, and buys the springs', () => {
    const made = madeParts(built(), []);
    expect(made.map(item => item.part.name)).toContain('Forearm cuff shell');
    expect(made.find(item => item.part.name === 'Coil axle')?.count).toBe(4);
    expect(made.some(item => /spring/i.test(item.part.name) && !/housing/i.test(item.part.name))).toBe(false);
    expect(made.reduce((sum, item) => sum + item.count, 0)).toBe(29);
    expect(madeParts(assemblyFor(arm('arm-12')), [])).toEqual([]);
  });

  it('writes the same sheet every time, with every step, every check and the code', () => {
    const assembly = built();
    const files = madeParts(assembly, []).map(item => ({ path: `print/${item.part.name}.stl`, part: item.part.name, count: item.count, edited: item.edited }));
    const sheet = () => designSheet(standardDesign(inputsOf(assembly)!), files);
    const first = sheet();
    expect(sheet()).toBe(first);
    const design = standardDesign(inputsOf(assembly)!);
    expect(first).toMatch(new RegExp(`^# Hand assist ${design.code}\\n`));
    for (const [index, step] of STEPS.entries()) expect(first).toContain(`## ${index + 1}. ${step.title}`);
    expect(first).toContain('Nothing is powered: no motor, no battery, no sensor.');
    expect(first).toContain('| Wrist effort to open | Pass |');
    expect(first).toContain('| print/Coil axle.stl | Coil axle | 4 |');
    expect(first).toContain('## Linings: washing and replacing');
    // Millimetres whatever the units on screen, so two sheets of one design are the same text.
    expect(first).toContain('| Hand length, wrist crease to middle fingertip | 193 mm |');
  });
});
