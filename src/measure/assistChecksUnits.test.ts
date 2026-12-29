// @vitest-environment node
/* Asked: in a US customary project every check sentence in the hand, arm and hip assist panels shows its figures in
 * inches and pounds-force, and so does what each standard's step decided and why. The checks and the steps are written in
 * metric and the panels convert them as they show them (docs/units.md), so every sentence a simulated arm, hand or wearer
 * gets, passing or failing, must hold only figures that conversion knows: one it does not would stay metric on screen.
 * Each figure carries its own unit too: in a list sharing one, such as the arm's pulleys once written 110, 100, 40 mm, the
 * conversion turns only the last figure and leaves the others bare beside its inches (review of the change, asked of the
 * captain, who chose a unit for each figure).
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
/** A metric unit, or one such as N/m or mm² built on it; mmHg is a unit of its own. */
const METRIC_UNIT = String.raw`(?:mm|cm|km|m|kN|N·mm|N·m|Nm|N|kg|g|kPa|MPa|GPa|Pa|°C)(?![A-Za-z0-9])`;
const METRIC_FIGURE = new RegExp(String.raw`(?<![\w.])[-−]?\d[\d,]*(?:\.\d+)?\s*${METRIC_UNIT}`);
/** Figures listed with commas before one metric unit; a thousands comma has no space after it. */
const SHARED_UNIT = new RegExp(String.raw`(?<![\w.])\d[\d.]*(?:,\s+\d[\d.]*)+\s*${METRIC_UNIT}`);
/** Where a sentence written in metric shows a figure out of the project's US units: left metric, or bare in a list. */
const unshown = (sentence: string) => METRIC_FIGURE.test(US.prose(sentence)) || SHARED_UNIT.test(sentence);

interface Shown { label: string; text: string; basis: string; fix?: string | null }
/** Each check as its panel shows it in US customary, its label as written and the rest converted, where a figure is left
 * in metric or bare in a list. */
const leftMetric = (checks: readonly Shown[]) => checks.flatMap(check => [
  ...[check.label].filter(label => METRIC_FIGURE.test(label)),
  ...[check.text, check.basis, check.fix ?? ''].filter(unshown).map(US.prose),
].map(sentence => `${check.label}: ${sentence}`));

/** Each step's words as its panel shows them in US customary, converted, where a figure is left in metric or bare in a
 * list: its aim, what it
 * decided in words, its tables' row labels and cells, and why. A length kept in millimetres is shown in the project's units. */
const wordsOf = (value: Value) => 'text' in value ? [value.text] : [];
const stepsLeftMetric = (steps: readonly Pick<StepDesign, 'title' | 'aim' | 'decided' | 'tables' | 'why'>[]) => steps.flatMap(step => [
  step.aim,
  ...step.decided.flatMap(item => wordsOf(item.value)),
  ...step.tables.flatMap(table => table.rows.flatMap(row => [row.label, ...row.cells.flatMap(wordsOf)])),
  ...step.why,
].filter(unshown).map(sentence => `${step.title}: ${US.prose(sentence)}`));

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
  it('leaves no figure metric or bare in a hand assist check, passing or failing', () => {
    for (const [name, design] of handDesigns()) expect(leftMetric(design.figures.checks), name).toEqual([]);
  });

  it('leaves no figure metric or bare in an arm assist check, its fix included', () => {
    for (const [name, design] of armDesigns()) expect(leftMetric(design.checks), name).toEqual([]);
  });

  it('leaves no figure metric or bare in a hip assist check for any simulated wearer', () => {
    for (const [name, design] of hipsDesigns()) expect(leftMetric(design.checks), name).toEqual([]);
  });
});

describe('the assist standards’ steps in US customary', () => {
  it('leaves no figure metric or bare in what a hand assist standard’s step decided or why, passing or failing', () => {
    for (const [name, design] of handDesigns()) expect(stepsLeftMetric(design.steps), name).toEqual([]);
  });

  it('leaves no figure metric or bare in what an arm assist standard’s step decided or why, the summary’s To pass rows included', () => {
    for (const [name, design] of armDesigns()) {
      if (name.endsWith('stiffer')) expect(design.steps.at(-1)!.decided.some(item => item.label.startsWith('To pass: ')), name).toBe(true);
      expect(stepsLeftMetric(design.steps), name).toEqual([]);
    }
  });

  it('leaves no figure metric or bare in what a hip assist standard’s step decided or why for any simulated wearer', () => {
    for (const [name, design] of hipsDesigns()) expect(stepsLeftMetric(design.steps), name).toEqual([]);
  });
});
