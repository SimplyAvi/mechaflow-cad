/* No process is assumed: a part starts not decided, the user's own words about 3D printing
 * set it, a recommendation waits for analysis, and every view that depends on a process
 * says it is not decided. */
import { describe, expect, it } from 'vitest';
import materials from '../../schema/materials.json';
import { defaultDrawing, titleOf } from '../drawing/drawing';
import { editDocument, openDocument, saveDocument } from '../precision/documentFile';
import { newAssembly, newPart, type CadDocument, type PartDocument } from '../precision/documents';
import { extrudeSketch } from '../precision/partAuthoring';
import { putLoad } from '../precision/studies';
import { addPoint, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
import { systemTreeProposals } from '../precision/systemTree';
import { analyzed } from '../test/analyzedPart';
import { acceptSuggestion, intentDefaults, newCharter, rejectSuggestion, withPrintEverything } from '../workspace/charter';
import { analysisOf } from './analysis';
import { proposeFabrication } from './propose';
import { awaitsAnalysis, factsFor, recommend } from './recommend';
import { chooseProcess, chosenFor, printingSaid, processChoiceOf, takesChoice, withChoice } from './userChoice';

const AT = '2026-12-16T10:00:00.000Z';

function block(name: string, materialId = 'mat-petg-generic'): PartDocument {
  const blank = newPart(name);
  const sketch = newSketch(blank.datumPlanes[0]!.id);
  const drawn = addPoint(addPoint(newDraft(sketch), [0, 0], 'rectangle'), [90, 24], 'rectangle').sketch;
  const solid = extrudeSketch(finishSketch(blank, drawn), drawn.id, 16);
  return editDocument(solid, draft => { draft.material = { materialId, name: materials.find(item => item.materialId === materialId)!.name }; });
}

describe('a new part', () => {
  it('starts with no process, however it is made', () => {
    expect(newPart().manufacturing).toBeUndefined();
    const tree = systemTreeProposals({
      id: 'brief', statement: 'A robot arm, 3D printed', templateId: 'arm-industrial', requirements: [], createdAt: AT,
    } as unknown as Parameters<typeof systemTreeProposals>[0]);
    const parts = tree.flatMap(item => item.changes.flatMap(change => change.collection === 'parts' && change.after ? [change.after] : []));
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.filter(part => part.manufacturing || part.material)).toEqual([]);
  });

  it('gets none from a purpose that does not say 3D print', () => {
    const charter = newCharter('A pick-and-place arm for a classroom, 1 kg payload', 'typed');
    expect(chosenFor(newPart('Base plate'), charter, [])).toBeNull();
    expect(intentDefaults(charter).extras).toEqual([]);
  });
});

describe('what a sentence says about printing', () => {
  it.each([
    'An industrial pick-and-place arm for a classroom in Europe, 3D printed, 2 kg payload',
    'A prosthetic hand with 15 N grip force, 3D printed for one wearer',
    'A 3D-printed desk robot',
    'A robot arm that is fully 3D printed',
    'I will 3D print everything for this gripper',
  ])('takes “%s” as the whole thing', sentence => {
    expect(printingSaid(sentence)).toMatchObject({ process: 'fdm', scope: 'all' });
  });

  it('keeps to the parts it names', () => {
    expect(printingSaid('A robot arm with 3D printed gripper fingers')?.scope).toEqual(['finger']);
    expect(printingSaid('A robot arm, the covers are 3D printed')?.scope).toEqual(['cover']);
    expect(printingSaid('A robot arm, I will 3D print the base plate')?.scope).toEqual(['plate']);
  });

  it.each([
    'A frame for a 3D printer',
    'A robot arm, not 3D printed',
    'A robot arm with a 1 kg payload',
    'A check that the bracket is 3D printable',
  ])('reads no choice in “%s”', sentence => {
    expect(printingSaid(sentence)).toBeNull();
  });

  it('reads resin and powder printing as such', () => {
    expect(printingSaid('A figurine, resin printed')?.process).toBe('sla');
    expect(printingSaid('A housing, SLS printed')?.process).toBe('sls');
  });
});

describe('the user’s choice', () => {
  const said = newCharter('A pick-and-place arm, 3D printed', 'typed');

  it('is applied from the purpose, with where it came from', () => {
    const chosen = chosenFor(block('Base plate'), said, [])!;
    expect(chosen).toEqual({ process: 'fdm', from: 'the project purpose: “3D printed”' });
    const part = withChoice(block('Base plate'), chosen);
    expect(part.manufacturing?.process).toBe('fdm');
    expect(processChoiceOf(part)).toEqual({ process: 'fdm', from: chosen.from });
    expect(openDocument(JSON.parse(JSON.stringify(saveDocument(part)))).document).toEqual(part);
  });

  it('reaches only the parts it names', () => {
    const charter = newCharter('A robot arm with 3D printed fingers', 'typed');
    expect(chosenFor(newPart('Finger 1 link'), charter, [])?.process).toBe('fdm');
    expect(chosenFor(newPart('Base plate'), charter, [])).toBeNull();
  });

  it('is read from the statement of the design a part belongs to', () => {
    const part = newPart('Base plate');
    const design = {
      ...newAssembly(), brief: { statement: 'A robot arm, all 3D printed' },
      nodes: [{ part: { documentId: part.id } }],
    } as unknown as CadDocument;
    expect(chosenFor(part, null, [design])?.from).toBe('what you said you are building: “all 3D printed”');
  });

  it('can be made directly, for every part', () => {
    const charter = withPrintEverything(newCharter('A pick-and-place arm', 'typed'), true);
    expect(chosenFor(newPart('Anything'), charter, [])).toEqual({ process: 'fdm', from: 'your project setting “3D print every part”' });
    expect(chosenFor(block('Resin lens', 'mat-sla-resin-generic'), charter, [])?.process).toBe('sla');
    // A material no printer takes is the user's later word on that part.
    expect(chosenFor(block('Shaft', 'mat-alloy-steel-4140'), charter, [])).toBeNull();
    expect(withPrintEverything(charter, false).printEverything).toBeUndefined();
  });

  it('stops when the charter suggestion is turned down', () => {
    const id = 'process:fdm-3d-printing';
    expect(chosenFor(newPart('Base plate'), rejectSuggestion(said, id), [])).toBeNull();
    expect(chosenFor(newPart('Base plate'), acceptSuggestion(said, id), [])?.process).toBe('fdm');
  });

  it('is not put back once the user sets the part to not decided', () => {
    const part = withChoice(block('Base plate'), { process: 'fdm', from: 'the project purpose' });
    const cleared = chooseProcess(part, null);
    expect(cleared.manufacturing).toBeUndefined();
    expect(takesChoice(cleared)).toBe(false);
    expect(processChoiceOf(chooseProcess(part, 'cnc-milling'))).toBeUndefined();
  });
});

describe('a recommendation', () => {
  it('is not offered before the part is analyzed', () => {
    const part = block('Arm bar', 'mat-aluminum-6061-t6');
    expect(awaitsAnalysis(part, [part])).toBe(true);
    expect(recommend(part, factsFor(part, [part]))).toMatchObject({ processAdvice: null, steps: [], needsAnalysis: true });
    expect(proposeFabrication(part, [part], AT)).toMatchObject({ count: 0, problem: expect.stringMatching(/after analysis/) });
  });

  it('is offered after a solve, and says what the solve found', () => {
    const part = analyzed(block('Arm bar'), 3.2);
    expect(awaitsAnalysis(part, [part])).toBe(false);
    const advice = recommend(part, factsFor(part, [part]));
    expect(advice.processAdvice?.chosen).toBe('fdm');
    expect(advice.processAdvice?.why).toContain('Arm bar study gives a safety factor of 3.2.');
    expect(advice.processAdvice?.why).toContain('solve it again once the process is set');
    expect(proposeFabrication(part, [part], AT).count).toBeGreaterThan(0);
  });

  it('warns where the solve says the part yields', () => {
    const part = analyzed(block('Arm bar'), 0.8);
    expect(recommend(part, factsFor(part, [part])).processAdvice?.why).toContain('below 1: it yields under that load');
  });

  it('waits again when the part or its study changes after the solve', () => {
    const part = analyzed(block('Arm bar'));
    const other = editDocument(part, draft => { draft.material = { materialId: 'mat-pla-generic', name: 'PLA' }; });
    expect(analysisOf(other, [other])).toBeNull();
    const reshaped = editDocument(part, draft => {
      const extrude = draft.features.find(feature => feature.kind === 'extrude')!;
      if (extrude.kind === 'extrude') extrude.depthMm = 4;
    });
    expect(analysisOf(reshaped, [reshaped])).toBeNull();
    const loaded = putLoad(part, part.studies![0]!.id, {
      id: 'load', name: 'Gravity', kind: 'gravity', accelerationMS2: [0, 0, -9.80665], provenance: 'user-stated', reason: 'test',
    });
    expect(analysisOf(loaded, [loaded])).toBeNull();
  });

  it('is offered for a part the user already chose a process for, which needs no analysis', () => {
    const part = chooseProcess(block('Arm bar', 'mat-aluminum-6061-t6'), 'cnc-milling');
    expect(recommend(part, factsFor(part, [part])).steps.map(step => step.aspect)).toEqual(['heat-treatment', 'finish', 'marking']);
  });
});

describe('a drawing of a part with no process', () => {
  it('says not decided, and assumes no tolerance class or machining note', () => {
    const part = block('Arm bar', 'mat-aluminum-6061-t6');
    expect(titleOf(part, '2026-12-16')).toMatchObject({ process: 'Not decided' });
    expect(defaultDrawing(part)).toMatchObject({ generalTolerance: null, notes: '' });
    expect(defaultDrawing(chooseProcess(part, 'cnc-milling'))).toMatchObject({ generalTolerance: 'm' });
  });
});
