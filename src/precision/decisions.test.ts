/* Decision records and the screening estimate behind their figures, on real kernel solids. */
import { describe, expect, it } from 'vitest';
import { kernelPart } from '../kernel/types';
import { inProcessKernel } from '../test/inProcessKernel';
import { openDocument, saveDocument } from './documentFile';
import { newAssembly, newPart, type Decision, type FaceReference, type PartDocument, type Study, type StudyFixture, type StudyLoad } from './documents';
import {
  inputsKey, linkable, materialChoices, optionMetrics, outdated, projectDocuments, recordDecision, removeDecision, sweepParameters, withParameter,
  type DecisionDraft,
} from './decisions';
import { extrudeSketch, putModifier } from './partAuthoring';
import { screenBlock, type BlockSubject } from './screening';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch } from './sketchDraft';
import { createStudy, putFixture, putLoad, subjectOf } from './studies';
import { faceLabels } from './topologyLabels';

const aluminum = { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' };

/** A length × width × depth block sketched on XY and extruded. */
function block(length = 100, width = 20, depth = 10): PartDocument {
  let part = newPart('Arm');
  let draft = newDraft(newSketch(part.datumPlanes[0].id));
  for (const uv of [[0, 0], [length, 0], [length, width], [0, width]] as [number, number][]) draft = addPoint(draft, uv, 'line');
  const { sketch } = closeLoop(draft);
  part = finishSketch(part, sketch);
  return { ...extrudeSketch(part, sketch.id, depth), material: aluminum };
}

const kernel = inProcessKernel();
async function built(part: PartDocument) {
  const { solid } = await kernel.evaluate(kernelPart(part));
  const faces = faceLabels(solid!, part);
  return { solid: solid!, face: (label: string): FaceReference => faces.find(item => item.label === label)!.item.ref };
}

const held = (face: FaceReference): StudyFixture => ({ id: 'hold', name: 'Held', target: { kind: 'face', face }, provenance: 'user-stated', reason: 'Set by you.' });
const pushed = (face: FaceReference, forceN: [number, number, number] | null = [0, 0, -12], id = 'push'): StudyLoad =>
  ({ id, name: 'Push', kind: 'force', target: { kind: 'face', face }, forceN, provenance: 'user-stated', reason: 'Set by you.' });

async function cantilever(part = block(), overrides: Partial<BlockSubject> = {}) {
  const { solid, face } = await built(part);
  return screenBlock({
    solid, fixtures: [held(face('Left face'))], loads: [pushed(face('Right face'))], massKg: 0.054, modulusGpa: 70, yieldMpa: 276,
    mateOrigin: () => null, toPart: vector => vector, ...overrides,
  });
}

describe('screening estimate', () => {
  it('matches the textbook end-loaded cantilever', async () => {
    const result = await cantilever();
    if ('reason' in result) throw Error(result.reason);
    const I = 20 * 10 ** 3 / 12;
    expect(result.deflectionMm).toBeCloseTo(12 * 100 ** 3 / (3 * 70_000 * I), 9);
    expect(result.stressMpa).toBeCloseTo(12 * 100 * 5 / I, 9);
    expect(result.yieldMargin).toBeCloseTo(276 / result.stressMpa, 9);
    expect(result.method).toContain('not analysis');
  });

  it('adds self-weight spread along the block', async () => {
    const part = block();
    const { face } = await built(part);
    const gravity: StudyLoad = { id: 'g', name: 'Gravity', kind: 'gravity', accelerationMS2: [0, 0, -10], provenance: 'defaulted', reason: 'Earth.' };
    const result = await cantilever(part, { loads: [pushed(face('Right face')), gravity] });
    if ('reason' in result) throw Error(result.reason);
    const I = 20 * 10 ** 3 / 12, weight = 0.54;
    expect(result.deflectionMm).toBeCloseTo(12 * 100 ** 3 / (3 * 70_000 * I) + weight * 100 ** 3 / (8 * 70_000 * I), 9);
    expect(result.stressMpa).toBeCloseTo((12 * 100 + weight * 50) * 5 / I, 9);
  });

  it('declines what it would have to guess about, and says why', async () => {
    const part = block();
    const { face } = await built(part);
    const reason = async (overrides: Partial<BlockSubject>, subject = part) => {
      const result = await cantilever(subject, overrides);
      return 'reason' in result ? result.reason : 'estimated';
    };
    expect(await reason({ fixtures: [] })).toContain('no fixture');
    expect(await reason({ fixtures: [held(face('Left face')), { ...held(face('Right face')), id: 'other' }] })).toContain('exactly one end');
    expect(await reason({ loads: [] })).toContain('no force');
    expect(await reason({ loads: [pushed(face('Right face'), null)] })).toContain('no size');
    expect(await reason({ loads: [{ id: 'twist', name: 'Twist', kind: 'moment', target: { kind: 'face', face: face('Right face') }, momentNm: [1, 0, 0], provenance: 'user-stated', reason: '.' }] })).toContain('torque');
    // Held on a long side: the block is not a beam that way.
    expect(await reason({ fixtures: [held(face('Bottom face'))] })).toContain('too short');
    const drilled = putModifier(part, { id: 'hole', kind: 'hole', name: 'Hole 1', face: face('Top face'), at: [50, 10], diameterMm: 6, depthMm: null, metadata: {} });
    expect(await reason({}, drilled)).toContain('not a plain rectangular block');
  });
});

describe('option figures', () => {
  it('are all estimates, with mass from the modeled volume and deflection from the study', async () => {
    const part = block();
    const { solid, face } = await built(part);
    const made = createStudy(part, null);
    const document = putLoad(putFixture(made.document, made.studyId, held(face('Left face'))), made.studyId, pushed(face('Right face')));
    const metrics = (materialId: string) => optionMetrics({ document, subject: subjectOf(document, null)!, materialId, solid, volumeMm3: solid.volumeMm3 });
    const of = (materialId: string, key: string) => metrics(materialId).find(metric => metric.key === key)!;

    expect(metrics('mat-aluminum-6061-t6').every(metric => metric.basis === 'estimate' && metric.source === null)).toBe(true);
    expect(of('mat-aluminum-6061-t6', 'mass').value).toBe(54);
    expect(of('mat-petg-generic', 'mass').value).toBe(25.4);
    expect(of('mat-petg-generic', 'deflection').value as number).toBeGreaterThan(of('mat-aluminum-6061-t6', 'deflection').value as number);
    // FR-4 has no yield strength in the catalog: an empty figure that says why.
    expect(of('mat-fr4-generic', 'yield')).toMatchObject({ value: null, method: 'The catalog gives none.' });
  });

  it('offers only material and process pairs the catalog allows', () => {
    const processes = materialChoices.filter(choice => choice.materialId === 'mat-pla-generic').map(choice => choice.process);
    expect(processes).toEqual(['additive_fdm']);
  });

  it('keeps a figure it cannot work out, empty, with the reason', () => {
    const part = block();
    const document = createStudy(part, null).document;
    const metrics = optionMetrics({ document, subject: subjectOf(document, null)!, materialId: aluminum.materialId, solid: null, volumeMm3: null });
    expect(metrics.find(metric => metric.key === 'mass')).toMatchObject({ value: null, method: 'The solid does not build.' });
    expect(metrics.find(metric => metric.key === 'stress')!.method).toContain('Not estimated');
  });
});

const option = (id: string, rejectedReason: string | null, valueMm: number) => ({ id, label: `${valueMm} mm`, material: null, process: null, valueMm, metrics: [], rejectedReason });
function draft(part: PartDocument, overrides: Partial<DecisionDraft> = {}): DecisionDraft {
  const [depth] = sweepParameters(part);
  return {
    id: 'd', kind: 'parameter', question: 'How deep?', instanceId: null, subject: part.name,
    parameter: { featureId: depth.featureId, field: depth.field, label: depth.label },
    options: [option('10', null, 10), option('16', 'Heavier than needed.', 16)], chosenId: '10', reason: 'Enough.',
    requirements: [], references: [], inputs: inputsKey(part, null, part), metadata: {}, ...overrides,
  };
}

describe('decision records', () => {
  it('offers each requirement once when its design is both saved and open', () => {
    const design = { ...newAssembly(), brief: { statement: 'An arm', templateId: null, requirements: [{ id: 'payload', label: 'Payload', value: 2, unit: 'kg', provenance: 'user-stated' as const }] } };
    const renamed = { ...design, name: 'Renamed' };
    expect(projectDocuments([design], [renamed])).toEqual([renamed]);
    expect(linkable(projectDocuments([design], [renamed])).requirements).toHaveLength(1);
  });

  it('is added, revised with its history kept, and removed', () => {
    const part = block();
    const first = recordDecision(part, draft(part), '2026-01-01T00:00:00Z');
    expect(part.decisions).toBeUndefined();
    const revised = recordDecision(first, draft(part, { chosenId: '16', reason: 'Stiffer.', options: [option('10', 'Bends.', 10), option('16', null, 16)] }), '2026-02-01T00:00:00Z');
    expect(revised.decisions).toHaveLength(1);
    expect(revised.decisions![0].history.map(event => [event.chosen, event.reason])).toEqual([['10 mm', 'Enough.'], ['16 mm', 'Stiffer.']]);
    expect(openDocument(JSON.parse(JSON.stringify(saveDocument(revised)))).document).toEqual(revised);
    expect(removeDecision(revised, 'd').decisions).toBeUndefined();
  });

  it('refuses a rejected option without a reason', () => {
    const part = block();
    expect(() => recordDecision(part, draft(part, { options: [option('10', null, 10), option('16', null, 16)] }), 'now')).toThrow('reason');
  });

  it('sweeps feature dimensions only, and changes just the one asked for', () => {
    const part = block();
    expect(sweepParameters(part).map(item => [item.label, item.valueMm])).toEqual([['Extrude depth', 10]]);
    const deeper = withParameter(part, sweepParameters(part)[0].featureId, 'depthMm', 16);
    expect(sweepParameters(deeper)[0].valueMm).toBe(16);
    expect(sweepParameters(part)[0].valueMm).toBe(10);
  });

  it('says when the part no longer matches what was decided', () => {
    const part = block();
    const record = recordDecision(part, draft(part), 'now').decisions![0];
    expect(outdated(part, record, part)).toEqual([]);
    const deeper = withParameter(part, record.parameter!.featureId, 'depthMm', 16);
    expect(outdated(deeper, record, deeper)).toEqual([
      'The part has Extrude depth 16 mm, not the chosen 10 mm.',
      expect.stringContaining('figures may be out of date'),
    ]);
    const material: Decision = { ...record, kind: 'material-process', parameter: null, inputs: null, options: record.options.map(item => ({ ...item, valueMm: null, material: aluminum })) };
    expect(outdated(part, material, { ...part, material: null })[0]).toContain('not set, not the chosen Aluminum');
    expect(outdated(newAssembly(), { ...record, instanceId: 'gone' }, undefined)).toEqual(['Its component is no longer in the design.']);
  });

  it('counts a change to the study as making the figures old', () => {
    const part = createStudy(block(), null).document;
    const record = recordDecision(part, draft(part), 'now').decisions![0];
    const study: Study = part.studies![0];
    const changed = putLoad(part, study.id, { id: 'g', name: 'Gravity', kind: 'gravity', accelerationMS2: [0, 0, -9.81], provenance: 'defaulted', reason: '.' });
    expect(outdated(changed, record, changed)[0]).toContain('study has changed');
  });
});
