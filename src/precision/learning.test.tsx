/* E2: the same weight with its working everywhere, each figure with the kind of source it is, and a Learning
 * switch that takes away the push toward analysis without taking away any honesty or any working. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { kernelPart } from '../kernel/types';
import { inProcessKernel } from '../test/inProcessKernel';
import { buildReport, toMarkdown, type Block } from '../report/rationale';
import { unitsFor } from '../units/units';
import { newPart, type PartDocument } from './documents';
import { type DecisionDraft, materialChoices, optionMetrics, recordDecision, metricText } from './decisions';
import { figureNotes, figureSource, readEvidence, workingSteps } from './evidence';
import { FigureWorking } from './FigureWorking';
import { setLearning, useLearning } from './learning';
import { partWeight } from './massProperties';
import { extrudeSketch } from './partAuthoring';
import { setProcess } from './printing';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch } from './sketchDraft';
import { subjectOf } from './studies';
import { WeightWorking } from './WeightFigure';

const PETG = { materialId: 'mat-petg-generic', name: 'Generic PETG printed polymer' };
const ALUMINUM = { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' };
const kernel = inProcessKernel();

/** 100 × 80 × 20 mm: 160 cm³, so 203.2 g solid in PETG, as the episode 4 (Make) plate is. */
function plate(): PartDocument {
  let part = newPart('Upper arm link');
  let draft = newDraft(newSketch(part.datumPlanes[0].id));
  for (const uv of [[0, 0], [100, 0], [100, 80], [0, 80]] as [number, number][]) draft = addPoint(draft, uv, 'line');
  const { sketch } = closeLoop(draft);
  part = finishSketch(part, sketch);
  return { ...extrudeSketch(part, sketch.id, 20), material: PETG };
}

async function figures(part: PartDocument) {
  const { solid } = await kernel.evaluate(kernelPart(part));
  const rebuilt = () => ({ solid: solid!, revision: 'r' });
  return { solid: solid!, rebuilt };
}

const decisionOf = (part: PartDocument, solid: Awaited<ReturnType<typeof figures>>['solid']): PartDocument => {
  const options = ['mat-petg-generic|additive_fdm', 'mat-aluminum-6061-t6|cnc_machining'].map(key => {
    const choice = materialChoices.find(item => item.key === key)!;
    return {
      id: key, label: choice.label, material: { materialId: choice.materialId, name: choice.name }, process: choice.process, valueMm: null,
      metrics: optionMetrics({ document: part, subject: subjectOf(part, null)!, materialId: choice.materialId, solid, volumeMm3: solid.volumeMm3, process: choice.process }),
      rejectedReason: key.startsWith('mat-petg') ? null : 'Needs a machine shop.',
    };
  });
  const draft: DecisionDraft = {
    id: 'd4', kind: 'material-process', question: 'Which material and process?', instanceId: null, subject: part.name, parameter: null, options,
    chosenId: options[0].id, reason: 'Printable in a classroom.', requirements: [], references: [], inputs: null, metadata: {},
  };
  return recordDecision(part, draft, '2026-12-17T00:00:00Z');
};

describe('the same weight everywhere', () => {
  it('gives the decision table the figure the part panel shows: printed estimate, with the solid figure beside it', async () => {
    const part = setProcess(plate(), 'fdm');
    const { solid, rebuilt } = await figures(part);
    const panel = partWeight(part, rebuilt)!;
    expect(panel.basis).toBe('printed');
    expect(panel.beside!.kg * 1000).toBeCloseTo(203.2, 6);

    const decided = decisionOf(part, solid);
    const petg = decided.decisions![0].options[0];
    const mass = petg.metrics.find(metric => metric.key === 'mass')!;
    // The decision table's PETG weight is the part panel's, to the gram and to the display.
    expect(mass.value).toBeCloseTo(Number((panel.kg * 1000).toPrecision(4)), 9);
    expect(metricText(mass)).toBe(unitsFor('metric').text('mass', panel.kg, { digits: 4 }));
    expect(mass.method).toContain('printed estimate');
    expect(mass.method).toContain(`If it were solid it would weigh ${Number((panel.beside!.kg * 1000).toPrecision(4))} g.`);
    expect(mass.value).toBeLessThan(203.2);
    // The option that is machined, not printed, is weighed solid, which is what the part panel would say of it.
    expect(decided.decisions![0].options[1].metrics.find(metric => metric.key === 'mass')!.method).toContain('Solid mass');
  });

  it('weighs a part that is not printed as solid, in the decision and on the part panel alike', async () => {
    const part = { ...plate(), material: ALUMINUM };
    const { solid, rebuilt } = await figures(part);
    const mass = optionMetrics({ document: part, subject: subjectOf(part, null)!, materialId: ALUMINUM.materialId, solid, volumeMm3: solid.volumeMm3 }).find(metric => metric.key === 'mass')!;
    expect(partWeight(part, rebuilt)!.basis).toBe('solid');
    expect(mass.value).toBeCloseTo(Number((partWeight(part, rebuilt)!.kg * 1000).toPrecision(4)), 9);
  });

  it('uses the part’s own infill, and the default one when the part is not printed yet', async () => {
    const printed = setProcess(plate(), 'fdm');
    const infill = { ...printed, manufacturing: { ...printed.manufacturing!, infillPercent: 50 } } as PartDocument;
    const { solid, rebuilt } = await figures(infill);
    const mass = (part: PartDocument) => optionMetrics({ document: part, subject: subjectOf(part, null)!, materialId: PETG.materialId, solid, volumeMm3: solid.volumeMm3, process: 'additive_fdm' }).find(metric => metric.key === 'mass')!;
    expect(mass(infill).value).toBeCloseTo(Number((partWeight(infill, rebuilt)!.kg * 1000).toPrecision(4)), 9);
    expect(mass(infill).method).toContain('50% infill');
    // A part whose process is not decided gets the profile's default share, and the figure says so.
    expect(mass(plate()).method).toContain('20% infill');
  });

  it('shows the same working under the part panel’s weight', async () => {
    const part = setProcess(plate(), 'fdm');
    const { rebuilt } = await figures(part);
    const weight = partWeight(part, rebuilt)!;
    expect(weight.steps.length).toBeGreaterThan(4);
    render(<WeightWorking weight={weight} units={unitsFor('metric')} />);
    const working = screen.getByText('How it was worked out').closest('details')!;
    expect(within(working).getByText('Hand calculation')).toBeTruthy();
    expect(working.textContent).toContain('the printed estimate');
    expect(working.textContent).toContain('If it were solid it would weigh 203.2 g.');
  });
});

describe('each figure with its working and the kind of source it is', () => {
  it('puts a calculated figure on the hand calculation rung, a catalog value on the rule of thumb and a solver run on the analysis rung', () => {
    const metric = (key: string, basis: 'estimate' | 'result', method: string) => ({ key, label: key, value: 1, unit: null, basis, method, source: basis === 'result' ? 'run-1' : null });
    expect(figureSource(metric('mass', 'estimate', 'A. B.')).kind).toBe('hand-calculation');
    expect(figureSource(metric('stress', 'estimate', 'A.')).kind).toBe('hand-calculation');
    expect(figureSource(metric('yield', 'estimate', 'Typical value from the built-in material catalog.')).kind).toBe('rule-of-thumb');
    expect(figureSource(metric('mass', 'result', 'Solver.')).kind).toBe('analysis');
    expect(figureSource(metric('mass', 'estimate', 'A.')).label).toBe('Hand calculation');
  });

  it('splits working into steps without breaking a decimal', () => {
    expect(workingSteps('Volume: 160000 mm³. Solid mass: 160000 mm³ × 1270 kg/m³ = 203.2 g. It ignores buckling.'))
      .toEqual(['Volume: 160000 mm³.', 'Solid mass: 160000 mm³ × 1270 kg/m³ = 203.2 g.', 'It ignores buckling.']);
  });

  it('lists each figure’s working once in the report, with its source', async () => {
    const part = setProcess(plate(), 'fdm');
    const { solid } = await figures(part);
    const decided = decisionOf(part, solid);
    const notes = figureNotes(decided.decisions![0].options);
    expect(notes.some(note => note.startsWith('Mass (Generic PETG') && note.includes('hand calculation. Step 1: Volume of the modeled solid'))).toBe(true);
    expect(notes.some(note => note.includes('rule of thumb. Step 1: Typical value'))).toBe(true);
  });

  it('expands under the figure, in the project’s units', () => {
    render(<FigureWorking source="Hand calculation" steps={['Solid mass: 160000 mm³ × 1270 kg/m³ = 203.2 g.']} units={unitsFor('us')} />);
    const working = screen.getByText('How it was worked out').closest('details')!;
    expect(working.open).toBe(false);
    expect(working.textContent).toContain('Hand calculation');
    expect(working.textContent).toMatch(/oz|lb/);
    expect(working.textContent).not.toContain('203.2 g');
  });
});

describe('the Learning switch', () => {
  beforeEach(() => window.localStorage.clear());
  afterEach(() => { cleanup(); setLearning(false); window.localStorage.clear(); });

  function Probe() {
    const [learning, set] = useLearning();
    return <button type="button" aria-pressed={learning} onClick={() => set(!learning)}>Learning</button>;
  }

  it('is off until someone turns it on, is kept for the person, and changes everywhere that reads it', () => {
    render(<><Probe /><Probe /></>);
    const [first, second] = screen.getAllByRole('button', { name: 'Learning' });
    expect(first.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(first);
    expect(second.getAttribute('aria-pressed')).toBe('true');
    expect(window.localStorage.getItem('mechaflow.learning')).toBe('on');
    act(() => setLearning(false));
    expect(first.getAttribute('aria-pressed')).toBe('false');
  });

  const text = (blocks: Block[]) => JSON.stringify(blocks);
  const reportOf = async (learning: boolean) => {
    const part = setProcess(plate(), 'fdm');
    const { solid } = await figures(part);
    const decided = decisionOf(part, solid);
    return buildReport({ project: 'Arm', purpose: '', accepted: [], standards: [], documents: [decided], date: '2026-12-17', facesOf: () => ({ faces: [], known: { keys: new Set() } }), learning });
  };

  it('keeps every claim honest and every figure’s working, and drops only what pushes toward analysis', async () => {
    const off = await reportOf(false), on = await reportOf(true);
    // The wording of the claim is the same either way: nobody analyzed this choice and it says so.
    for (const report of [off, on]) {
      expect(text(report.blocks)).toContain('Chosen by you, not analyzed');
      expect(text(report.blocks)).not.toMatch(/approved/i);
      expect(text(report.blocks)).toContain('How each figure was worked out');
      expect(text(report.blocks)).toContain('Step 1: Volume of the modeled solid');
    }
    expect(text(on.blocks)).toContain('Learning is on. Analysis is not required');
    expect(text(off.blocks)).not.toContain('Learning is on');
    expect(toMarkdown(on)).toContain('Learning is on');
  });

  it('reads a decision nobody analyzed as not analyzed, never as approved', async () => {
    const part = setProcess(plate(), 'fdm');
    const { solid } = await figures(part);
    const decided = decisionOf(part, solid);
    const reading = readEvidence(decided, decided.decisions![0], null);
    expect(reading.standing).toBe('not-analyzed');
    expect(reading.sentence).not.toMatch(/approved/i);
  });
});
