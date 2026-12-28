// @vitest-environment node
/* Asked: in a US customary project every check sentence in the hand, arm and hip assist panels shows its figures in
 * inches and pounds-force. The checks are written in metric and the panels convert them as they show them
 * (docs/units.md), so every sentence a simulated arm, hand or wearer gets, passing or failing, must hold only figures that
 * conversion knows: one it does not, such as N/m, would stay metric on screen. What each panel shows is held by its own
 * test; the whole path in the app by the gate's forearm-sample, hand-standard-large and hips-standard journeys. */
import { describe, expect, it } from 'vitest';
import { personBrief, withPerson } from '../body/person';
import { newAssembly } from '../precision/documents';
import { unitsFor } from '../units/units';
import { inputsOf as armInputsOf, withSimulatedArm } from './arm/progress';
import { armDesign } from './arm/standard';
import { ASSIST_DEFAULTS, type HandAssistSettings } from './hand/assist';
import { handAssistSettingsOf, withHandAssistSettings } from './hand/parts';
import { inputsOf as handInputsOf, standardDesign } from './hand/standard';
import { arm, assemblyFor } from './hand/standardTestSupport';
import { WEARERS } from './hips/design';
import { hipsStandard } from './hips/standard';
import { SAMPLE_ARMS } from './sample/arms';

const US = unitsFor('us');
/** A figure followed by a metric unit, a unit such as N/m or mm² built on one included; mmHg is a unit of its own. */
const METRIC_FIGURE = /(?<![\w.])[-−]?\d[\d,]*(?:\.\d+)?\s*(?:mm|cm|km|m|kN|N·mm|N·m|Nm|N|kg|g|kPa|MPa|GPa|Pa|°C)(?![A-Za-z0-9])/;

interface Shown { label: string; text: string; basis: string; fix?: string | null }
/** Each check as its panel shows it in US customary, its label as written and the rest converted, where a figure is left
 * in metric. */
const leftMetric = (checks: readonly Shown[]) => checks.flatMap(check => [check.label, ...[check.text, check.basis, check.fix ?? ''].map(US.prose)]
  .filter(sentence => METRIC_FIGURE.test(sentence)).map(sentence => `${check.label}: ${sentence}`));

const SIZES = ['arm-01', 'arm-12', 'arm-24'];
/** The starting figures, and figures that fail checks: fingers too stiff for the springs, twice a relaxed stroke hand's,
 * and a grip too weak to close the hand. */
const FIGURES: readonly Partial<HandAssistSettings>[] = [{}, { stiffnessNm: 0.55 }, { stiffnessNm: 0.06 }, { gripN: 0.5 }];

describe('the assist checks in US customary', () => {
  it('leaves no metric figure in a hand assist check, passing or failing', () => {
    for (const id of SIZES) {
      for (const figures of FIGURES) {
        const document = withHandAssistSettings(assemblyFor(arm(id)), { ...ASSIST_DEFAULTS, ...figures });
        expect(leftMetric(standardDesign(handInputsOf(document)!).figures.checks), `${id} ${JSON.stringify(figures)}`).toEqual([]);
      }
    }
  });

  it('leaves no metric figure in an arm assist check, its fix included', () => {
    for (const id of SIZES) {
      const assembly = withSimulatedArm(withPerson(newAssembly(`Left arm, ${id}`), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left')), SAMPLE_ARMS.find(item => item.id === id)!);
      // Stiffer fingers fail the hand's skin checks, whose fix is shown in place of the sentence.
      const stiffer = withHandAssistSettings(assembly, { ...handAssistSettingsOf(assembly), stiffnessNm: 0.06 });
      for (const design of [armDesign(armInputsOf(assembly, 2)!), armDesign(armInputsOf(stiffer, 2)!)]) {
        expect(leftMetric(design.checks), id).toEqual([]);
      }
    }
  });

  it('leaves no metric figure in a hip assist check for any simulated wearer', () => {
    for (const wearer of WEARERS) expect(leftMetric(hipsStandard(wearer).checks), wearer.id).toEqual([]);
  });
});
