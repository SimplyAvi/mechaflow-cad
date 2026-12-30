// @vitest-environment node
/* Asked: a grip or stiffness typed in lbf or lbf·in in a US customary project reads back as typed in the hand assist's
 * checks and in what the standard decided, 1 lbf as 1 lbf and not 0.989 lbf, without changing any design code, the arm
 * assist's included. The figures are stored in newtons and newton-metres and the sentences are written in metric, so
 * each figure was rounded in newtons before the panel converted it: 1 lbf, 4.44822 N, was written 4.4 N.
 * The whole path in the app is the gate's forearm-sample and hand-standard-large journeys. */
import { describe, expect, it } from 'vitest';
import { personBrief, withPerson } from '../../body/person';
import { newAssembly } from '../../precision/documents';
import { typedFigure } from '../../units/typedFigure';
import { unitsFor } from '../../units/units';
import { inputsOf as armInputsOf, withSimulatedArm } from '../arm/progress';
import { armDesign, type ArmDesign } from '../arm/standard';
import { SAMPLE_ARMS } from '../sample/arms';
import { shown } from '../StandardShell';
import { ASSIST_DEFAULTS, ASSIST_LIMITS, type HandAssistSettings } from './assist';
import { handAssistSettingsOf, withHandAssistSettings } from './parts';
import { inputsOf, standardDesign, type StandardDesign } from './standard';
import { designSheet } from './standardExport';
import { arm, assemblyFor } from './standardTestSupport';

const US = unitsFor('us');
const METRIC = unitsFor('metric');

/** The median simulated hand with the grip and stiffness typed as their fields read them, in either system. */
function typedIn(units: typeof US, typed: { grip?: string; stiffness?: string }): StandardDesign {
  const settings: HandAssistSettings = { ...ASSIST_DEFAULTS };
  if (typed.grip) settings.gripN = typedFigure('force', typed.grip, units, { limits: ASSIST_LIMITS.gripN });
  if (typed.stiffness) settings.stiffnessNm = typedFigure('torque', typed.stiffness, units, { limits: ASSIST_LIMITS.stiffnessNm });
  return standardDesign(inputsOf(withHandAssistSettings(assemblyFor(arm('arm-12')), settings))!);
}
/** The arm assist on simulated arm 12, its hand end's grip typed as the field reads it, in either system. */
function armTypedIn(units: typeof US, grip: string): ArmDesign {
  const measured = withSimulatedArm(withPerson(newAssembly('arm-12'), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left')), SAMPLE_ARMS.find(item => item.id === 'arm-12')!);
  const settings = { ...handAssistSettingsOf(measured), gripN: typedFigure('force', grip, units, { limits: ASSIST_LIMITS.gripN }) };
  return armDesign(armInputsOf(withHandAssistSettings(measured, settings), 2)!);
}
const check = (design: StandardDesign, id: string) => design.figures.checks.find(item => item.id === id)!;
const step = (design: StandardDesign, id: string) => design.steps.find(item => item.id === id)!;
const decided = (design: StandardDesign, label: string) => shown(step(design, 'measure').decided.find(item => item.label === label)!.value, US);

describe('a grip or stiffness typed in US customary', () => {
  it.each(['1', '0.75'])('reads a grip typed as %s lbf back as typed in the grip check', grip => {
    const effort = check(typedIn(US, { grip }), 'close-effort');
    expect(US.prose(effort.text)).toContain(`against the ${grip} lbf the wearer can grip`);
    expect(US.prose(effort.basis)).toContain(`Your figure for the wearer’s grip at a middle ring, ${grip} lbf.`);
  });

  it('reads a stiffness typed as 0.5 lbf·in back as typed in the springs check', () => {
    expect(US.prose(check(typedIn(US, { stiffness: '0.5' }), 'springs-open').basis)).toContain('Your figure for a finger’s stiffness at its knuckle, 0.5 lbf·in with the wrist level.');
  });

  it('shows the typed figures in what the Measure step decided and in the springs step’s limits', () => {
    const design = typedIn(US, { grip: '0.75', stiffness: '0.5' });
    expect(decided(design, 'Finger stiffness at each knuckle')).toBe('0.5 lbf·in');
    expect(decided(design, 'Wearer’s grip at a middle ring')).toBe('0.75 lbf');
    expect(step(design, 'springs').why.map(line => US.prose(line))).toContainEqual(expect.stringContaining('with no more than their grip, 0.75 lbf at a middle ring;'));
  });

  it('gives a grip typed in lbf alike in the design sheet’s Measure step and in its grip check', () => {
    // The sheet is in metric: 0.75 lbf is 3.33617 N, which the code reads as 3.34 N.
    const sheet = designSheet(typedIn(US, { grip: '0.75' }), []);
    expect(sheet).toContain('| Wearer’s grip at a middle ring | 3.33617 N |');
    expect(sheet).toContain('against the 3.33617 N the wearer can grip');
  });

  it('keeps the design code, which reads the grip to the hundredth of a newton it always has', () => {
    // 0.75 lbf is 3.33617 N: a design typed so before the figure read back as typed had the code of a 3.34 N grip.
    expect(typedIn(US, { grip: '0.75' }).code).toBe(typedIn(METRIC, { grip: '3.34' }).code);
  });

  it('shows a grip too weak to close the hand as typed in the arm assist’s summary, and keeps its code', () => {
    // The springs take 0.81 N to close this hand. 0.15 lbf is 0.667233 N: the failed check's words go into the arm's code with
    // the grip to a tenth of a newton, as those of a 0.67 N grip do, so the two designs had one code before the figure read
    // back as typed.
    const [inUs, inMetric] = [armTypedIn(US, '0.15'), armTypedIn(METRIC, '0.67')];
    const toPass = inUs.steps.find(item => item.id === 'summary')!.decided.find(item => item.label === 'To pass: Hand: Effort to close the hand')!;
    expect(shown(toPass.value, US)).toContain('against the 0.15 lbf the wearer can grip');
    expect(inUs.code).toBe(inMetric.code);
  });
});
