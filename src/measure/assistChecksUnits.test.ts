// @vitest-environment node
/* Asked: in a US customary project every check sentence in the hand, arm and hip assist panels shows its figures in
 * inches and pounds-force, and so does what each standard's step decided and why. The checks and the steps are written in
 * metric and the panels convert them as they show them (docs/units.md), so every sentence a simulated arm, hand or wearer
 * gets, passing or failing, must hold only figures that conversion knows: one it does not would stay metric on screen.
 * What each panel shows is held by its own test; the whole path in the app by the gate's forearm-sample,
 * hand-standard-large and hips-standard journeys. */
import { describe, expect, it } from 'vitest';
import { personBrief, withPerson } from '../body/person';
import { newAssembly } from '../precision/documents';
import { unitsFor } from '../units/units';
import { inputsOf as armInputsOf, withSimulatedArm } from './arm/progress';
import { armDesign, type ArmDesign } from './arm/standard';
import { ASSIST_DEFAULTS, type HandAssistSettings } from './hand/assist';
import { handAssistSettingsOf, withHandAssistSettings } from './hand/parts';
import { inputsOf as handInputsOf, standardDesign, type StandardDesign, type StepDesign, type Value } from './hand/standard';
import { arm, assemblyFor } from './hand/standardTestSupport';
import { WEARERS } from './hips/design';
import { hipsStandard, type HipsStandard } from './hips/standard';
import { SAMPLE_ARMS } from './sample/arms';

const US = unitsFor('us');
/** A figure followed by a metric unit, a unit such as N/m or mm² built on one included; mmHg is a unit of its own. */
const METRIC_FIGURE = /(?<![\w.])[-−]?\d[\d,]*(?:\.\d+)?\s*(?:mm|cm|km|m|kN|N·mm|N·m|Nm|N|kg|g|kPa|MPa|GPa|Pa|°C)(?![A-Za-z0-9])/;

interface Shown { label: string; text: string; basis: string; fix?: string | null }
/** Each check as its panel shows it in US customary, its label as written and the rest converted, where a figure is left
 * in metric. */
const leftMetric = (checks: readonly Shown[]) => checks.flatMap(check => [check.label, ...[check.text, check.basis, check.fix ?? ''].map(US.prose)]
  .filter(sentence => METRIC_FIGURE.test(sentence)).map(sentence => `${check.label}: ${sentence}`));

/** Each step's words as its panel shows them in US customary, converted, where a figure is left in metric: its aim, what it
 * decided in words, its tables' row labels and cells, and why. A length kept in millimetres is shown in the project's units. */
const wordsOf = (value: Value) => 'text' in value ? [value.text] : [];
const stepsLeftMetric = (steps: readonly Pick<StepDesign, 'title' | 'aim' | 'decided' | 'tables' | 'why'>[]) => steps.flatMap(step => [
  step.aim,
  ...step.decided.flatMap(item => wordsOf(item.value)),
  ...step.tables.flatMap(table => table.rows.flatMap(row => [row.label, ...row.cells.flatMap(wordsOf)])),
  ...step.why,
].map(US.prose).filter(sentence => METRIC_FIGURE.test(sentence)).map(sentence => `${step.title}: ${sentence}`));

const SIZES = ['arm-01', 'arm-12', 'arm-24'];
/** The starting figures, and figures that fail checks: fingers too stiff for the springs, twice a relaxed stroke hand's,
 * and a grip too weak to close the hand. */
const FIGURES: readonly Partial<HandAssistSettings>[] = [{}, { stiffnessNm: 0.55 }, { stiffnessNm: 0.06 }, { gripN: 0.5 }];

/** Worked out once for the checks and the steps alike, as each takes seconds. */
const once = <T,>(work: () => T): (() => T) => {
  let done: { value: T } | null = null;
  return () => (done ??= { value: work() }).value;
};
const handDesigns = once(() => SIZES.flatMap(id => FIGURES.map((figures): [string, StandardDesign] =>
  [`${id} ${JSON.stringify(figures)}`, standardDesign(handInputsOf(withHandAssistSettings(assemblyFor(arm(id)), { ...ASSIST_DEFAULTS, ...figures }))!)])));
const armDesigns = once(() => SIZES.flatMap((id): [string, ArmDesign][] => {
  const assembly = withSimulatedArm(withPerson(newAssembly(`Left arm, ${id}`), personBrief(['shoulder', 'upper-arm', 'elbow', 'forearm', 'hand'], 'left')), SAMPLE_ARMS.find(item => item.id === id)!);
  // Stiffer fingers fail the hand's skin checks, whose fix is shown in place of the sentence and in the summary's To pass rows.
  const stiffer = withHandAssistSettings(assembly, { ...handAssistSettingsOf(assembly), stiffnessNm: 0.06 });
  return [[id, armDesign(armInputsOf(assembly, 2)!)], [`${id} stiffer`, armDesign(armInputsOf(stiffer, 2)!)]];
}));
const hipsDesigns = once(() => WEARERS.map((wearer): [string, HipsStandard] => [wearer.id, hipsStandard(wearer)]));

describe('the assist checks in US customary', () => {
  it('leaves no metric figure in a hand assist check, passing or failing', () => {
    for (const [name, design] of handDesigns()) expect(leftMetric(design.figures.checks), name).toEqual([]);
  });

  it('leaves no metric figure in an arm assist check, its fix included', () => {
    for (const [name, design] of armDesigns()) expect(leftMetric(design.checks), name).toEqual([]);
  });

  it('leaves no metric figure in a hip assist check for any simulated wearer', () => {
    for (const [name, design] of hipsDesigns()) expect(leftMetric(design.checks), name).toEqual([]);
  });
});

describe('the assist standards’ steps in US customary', () => {
  it('leaves no metric figure in what a hand assist standard’s step decided or why, passing or failing', () => {
    for (const [name, design] of handDesigns()) expect(stepsLeftMetric(design.steps), name).toEqual([]);
  });

  it('leaves no metric figure in what an arm assist standard’s step decided or why, the summary’s To pass rows included', () => {
    for (const [name, design] of armDesigns()) {
      if (name.endsWith('stiffer')) expect(design.steps.at(-1)!.decided.some(item => item.label.startsWith('To pass: ')), name).toBe(true);
      expect(stepsLeftMetric(design.steps), name).toEqual([]);
    }
  });

  it('leaves no metric figure in what a hip assist standard’s step decided or why for any simulated wearer', () => {
    for (const [name, design] of hipsDesigns()) expect(stepsLeftMetric(design.steps), name).toEqual([]);
  });
});
