// @vitest-environment node
/* Asked: a grip or stiffness typed in lbf or lbf·in in a US customary project reads back as typed in the hand assist's
 * checks, 1 lbf as 1 lbf and not 0.989 lbf. The figures are stored in newtons and newton-metres and the sentences are
 * written in metric, so each figure was rounded in newtons before the panel converted it: 1 lbf, 4.44822 N, was written
 * 4.4 N.
 * The whole path in the app is the gate's forearm-sample journey. */
import { describe, expect, it } from 'vitest';
import { typedFigure } from '../../units/typedFigure';
import { unitsFor } from '../../units/units';
import { ASSIST_DEFAULTS, ASSIST_LIMITS, type HandAssistSettings } from './assist';
import { withHandAssistSettings } from './parts';
import { inputsOf, standardDesign, type StandardDesign } from './standard';
import { arm, assemblyFor } from './standardTestSupport';

const US = unitsFor('us');

/** The median simulated hand with the grip and stiffness typed as their fields read them. */
function typedIn(units: typeof US, typed: { grip?: string; stiffness?: string }): StandardDesign {
  const settings: HandAssistSettings = { ...ASSIST_DEFAULTS };
  if (typed.grip) settings.gripN = typedFigure('force', typed.grip, units, { limits: ASSIST_LIMITS.gripN });
  if (typed.stiffness) settings.stiffnessNm = typedFigure('torque', typed.stiffness, units, { limits: ASSIST_LIMITS.stiffnessNm });
  return standardDesign(inputsOf(withHandAssistSettings(assemblyFor(arm('arm-12')), settings))!);
}
const check = (design: StandardDesign, id: string) => design.figures.checks.find(item => item.id === id)!;

describe('a grip or stiffness typed in US customary', () => {
  it.each(['1', '0.75'])('reads a grip typed as %s lbf back as typed in the grip check', grip => {
    const effort = check(typedIn(US, { grip }), 'close-effort');
    expect(US.prose(effort.text)).toContain(`against the ${grip} lbf the wearer can grip`);
    expect(US.prose(effort.basis)).toContain(`Your figure for the wearer’s grip at a middle ring, ${grip} lbf.`);
  });

  it('reads a stiffness typed as 0.5 lbf·in back as typed in the springs check', () => {
    expect(US.prose(check(typedIn(US, { stiffness: '0.5' }), 'springs-open').basis)).toContain('Your figure for a finger’s stiffness at its knuckle, 0.5 lbf·in with the wrist level.');
  });
});
