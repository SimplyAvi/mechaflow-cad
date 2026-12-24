// @vitest-environment node
/* What leaves at the end of the arm assist standard: a design sheet that is the same text every time for the same design, with every
 * step, every check, what would make a failure pass and the code. The files themselves are meshed in the gate's arm-standard journey. */
import { describe, expect, it } from 'vitest';
import { personBrief, withPerson } from '../../body/person';
import { newAssembly } from '../../precision/documents';
import { SAMPLE_ARMS } from '../sample/arms';
import { inputsOf, withSimulatedArm } from './progress';
import { armDesign, STEPS } from './standard';
import { designSheet } from './standardExport';

const designFor = (id: string) => armDesign(inputsOf(withSimulatedArm(
  withPerson(newAssembly(id), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left')), SAMPLE_ARMS.find(item => item.id === id)!), 2)!);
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
    expect(sheet).toContain('| print/Coil carrier.stl | Coil carrier | 4 |');
    expect(sheet).toContain('## Bought, not printed');
    expect(sheet).toContain('A clinician must check fit, skin and joint movement before anyone wears this.');
  });

  it('says for a design that fails how many checks fail and what would make each pass', () => {
    const design = designFor('arm-01');
    const sheet = designSheet(design, files(design));
    expect(sheet).toContain(`${design.failures.length} of ${design.checks.length} checks fail, so the design is not to the standard yet.`);
    const row = sheet.split('\n').find(line => line.includes(`| ${design.failures[0]!.label} | Fail |`))!;
    expect(row).toContain(design.failures[0]!.fix!.replace(/\|/g, '\\|'));
  });
});
