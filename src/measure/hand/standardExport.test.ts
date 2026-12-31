// @vitest-environment node
/* What leaves at the end of the standard: every printed part once with how many are worn, and a design sheet that is
 * the same text every time for the same design. The files themselves are meshed in the gate's hand-standard journey. */
import { describe, expect, it } from 'vitest';
import { fitCuff, inputsOf, makeStep, standardDesign, STEPS } from './standard';
import { designSheet, madeParts } from './standardExport';
import { arm, assemblyFor } from './standardTestSupport';

const built = () => makeStep(makeStep(makeStep(fitCuff(assemblyFor(arm('arm-12'))), 'rings'), 'cables'), 'springs');

describe('the export of a hand assist made to the standard', () => {
  it('prints each part once, with how many of it are worn, and buys the springs and the pulleys’ bearings', () => {
    const made = madeParts(built(), []);
    // The forearm piece is one print, in the cuff shell's place: the captain asked for one piece round the forearm.
    expect(made.filter(item => item.part.name === 'Forearm piece').map(item => item.count)).toEqual([1]);
    expect(made.map(item => item.part.name)).not.toContain('Forearm cuff shell');
    expect(made.find(item => item.part.name === 'Pulley carrier')?.count).toBe(4);
    expect(made.find(item => item.part.name === 'Coil lid')?.count).toBe(1);
    expect(made.some(item => /spring|bearing/i.test(item.part.name))).toBe(false);
    // Five rings, a middle ring on each finger and a thumb ring, and their five linings, the back-of-hand shell, its cover
    // and its lining, the forearm piece, a carrier for each finger's pulley, the lid over the coils, and the cuff's liner.
    expect(made.reduce((sum, item) => sum + item.count, 0)).toBe(5 + 5 + 3 + 1 + 4 + 1 + 1);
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
    expect(first).toContain('| Springs open the hand | Pass |');
    expect(first).toContain('| print/Pulley carrier.stl | Pulley carrier | 4 |');
    expect(first).toContain('| print/Coil lid.stl | Coil lid | 1 |');
    expect(first).toContain('| print/Forearm piece.stl | Forearm piece | 1 |');
    expect(first).toContain('## Linings: washing and replacing');
    // Millimetres whatever the units on screen, so two sheets of one design are the same text.
    expect(first).toContain('| Hand length, wrist crease to middle fingertip | 193 mm |');
  });
});
