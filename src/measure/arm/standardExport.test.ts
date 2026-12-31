// @vitest-environment node
/* What leaves at the end of the arm assist standard: a design sheet that is the same text every time for the same design, with every
 * step, every check, what would make a failure pass and the code. The files themselves are meshed in the gate's arm-standard journey. */
import { describe, expect, it } from 'vitest';
import { personBrief, withPerson } from '../../body/person';
import { newAssembly } from '../../precision/documents';
import { SAMPLE_ARMS } from '../sample/arms';
import { handAssistSettingsOf, withHandAssistSettings } from '../hand/parts';
import { inputsOf, withSimulatedArm } from './progress';
import { armDesign, STEPS } from './standard';
import { designSheet } from './standardExport';

const measured = (id: string) => withSimulatedArm(
  withPerson(newAssembly(id), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left')), SAMPLE_ARMS.find(item => item.id === id)!);
const designFor = (id: string) => armDesign(inputsOf(measured(id), 2)!);
const files = (design: ReturnType<typeof designFor>) => design.parts.map(part => ({ path: `print/${part.name}.stl`, part: part.name, count: part.count }));

describe('the design sheet of an arm made to the standard', () => {
  it('is the same text every time, with every step, every check, the code and what is bought', () => {
    const design = designFor('arm-12');
    const sheet = designSheet(design, files(design));
    expect(designSheet(designFor('arm-12'), files(designFor('arm-12')))).toBe(sheet);
    expect(sheet).toMatch(new RegExp(`^# Arm assist ${design.code}\\n`));
    for (const [index, step] of STEPS.entries()) expect(sheet).toContain(`## ${index + 1}. ${step.title}`);
    expect(sheet).toContain('every check passes, so the design is to the standard.');
    expect(sheet).toContain('| Lift, elbow bent | Pass |');
    expect(sheet).toContain('| print/Upper arm cuff shell.stl | Upper arm cuff shell | 1 |');
    expect(sheet).toContain('| print/Pulley carrier.stl | Pulley carrier | 4 |');
    expect(sheet).toContain('| print/Coil lid.stl | Coil lid | 1 |');
    expect(sheet).toContain('## Bought, not printed');
    expect(sheet).toContain('A clinician must check fit, skin and joint movement before anyone wears this.');
  });

  // Asked: each day-to-day aspect in the design sheet with its figure, its source and why it matters, in its step.
  it('lists beside the result each day-to-day check and stated limit with its step, figure, why it matters and source', () => {
    const design = designFor('arm-12');
    const sheet = designSheet(design, files(design)), row = (label: string) => sheet.split('\n').find(line => line.startsWith(`| ${label} |`));
    expect(sheet).toContain('## Beside the result: day to day');
    // Arm 12's pack: 8 cells of 3.6 V and 4.5 Ah, 129.6 Wh, over the 100 Wh that flies without asking.
    expect(row('Flies without asking the airline')).toMatch(/^\| Flies without asking the airline \| 6 \| Fail \| The pack holds 129\.6 Wh, over the 100 Wh .* \| A wearer who needs the arm away from home.* \| .*faa\.gov.* \| Make the pack two .* \|$/);
    expect(row('Liners come out and wash')).toMatch(/^\| Liners come out and wash \| 2 \| Pass \| /);
    expect(row('Weight on the shoulders and hips')).toMatch(/^\| Weight on the shoulders and hips \| 7 \| Pass \| /);
    // Arm 12's elbow guard covers the hinge, so the row passes with no To pass words.
    expect(row('No finger caught at the elbow hinge')).toMatch(/^\| No finger caught at the elbow hinge \| 8 \| Pass \| .*The elbow guard covers it: .* \| .*ISO 13854.* \|  \|$/);
    expect(row('Keeps splashed water out')).toMatch(/^\| Keeps splashed water out \| 6 \| Limit stated \| .*IPX4.* \| .*IEC 60529.* \|  \|$/);
    // The worn body's checks are worked out in the app, not in the sheet; step 8 keeps their limits and sources.
    expect(sheet).toContain('2 of 6 checks fail, and one limit is stated');
    expect(sheet).toContain('| Taken off for CPR | 10 s |');
  });

  it('says for a design that fails how many checks fail and what would make each pass', () => {
    // The small arm's wearer with fingers twice a relaxed stroke hand's stiffness, whose springs press the skin past the limits.
    const small = measured('arm-01');
    const design = armDesign(inputsOf(withHandAssistSettings(small, { ...handAssistSettingsOf(small), stiffnessNm: 0.06 }), 2)!);
    expect(design.passes).toBe(false);
    const sheet = designSheet(design, files(design));
    expect(sheet).toContain(`${design.failures.length} of ${design.checks.length} checks fail, so the design is not to the standard yet.`);
    const row = sheet.split('\n').find(line => line.includes(`| ${design.failures[0]!.label} | Fail |`))!;
    expect(row).toContain(design.failures[0]!.fix!.replace(/\|/g, '\\|'));
  });
});
