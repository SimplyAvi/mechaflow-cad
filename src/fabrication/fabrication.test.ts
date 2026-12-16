/* The recommendation engine, the proposals it puts in the review queue, the decision records
 * they leave, and what the lookup and the report say about them. */
import { describe, expect, it } from 'vitest';
import data from '../../data/fabrication.seed.json';
import materials from '../../schema/materials.json';
import full from '../../tests/fixtures/documents/full.mfassembly.json';
import { buildReport, toMarkdown } from '../report/rationale';
import { decisionsOf, outdated } from '../precision/decisions';
import { editDocument, openDocument, saveDocument } from '../precision/documentFile';
import { newPart, type AssemblyDocument, type PartDocument } from '../precision/documents';
import { analyzed } from '../test/analyzedPart';
import { extrudeSketch } from '../precision/partAuthoring';
import { setProcess } from '../precision/printing';
import { defaultProfile, isMetal } from '../precision/processRules';
import { acceptProposal, acceptProposals, blockedReason, canEdit, editProposal, parameterOptions, rejectProposal, reopenProposal } from '../precision/proposals';
import { addPoint, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
import { fabricationLabel } from './label';
import { customParts, lookupRow, lookupRows, matches, readLabel } from './lookup';
import { nodeAdvice } from './nodeAdvice';
import { proposeFabrication, proposedDecision } from './propose';
import { factsFor, noFacts, recommend, type FabricationFacts, type Recommendation } from './recommend';

const AT = '2026-12-16T10:00:00.000Z';

/** A rectangular block of the material, sized in millimetres. */
function block(name: string, [length, width, depth]: [number, number, number], materialId: string | null = 'mat-aluminum-6061-t6'): PartDocument {
  const blank = newPart(name);
  const sketch = newSketch(blank.datumPlanes[0]!.id);
  const drawn = addPoint(addPoint(newDraft(sketch), [0, 0], 'rectangle'), [length, width], 'rectangle').sketch;
  const solid = extrudeSketch(finishSketch(blank, drawn), drawn.id, depth);
  return editDocument(solid, draft => {
    draft.material = materialId ? { materialId, name: materials.find(item => item.materialId === materialId)!.name } : null;
  });
}

const solved = { study: 'Bar study', safetyFactor: 3.2 };
const advise = (part: PartDocument, facts: Partial<FabricationFacts> = {}) => recommend(part, { ...noFacts, analysis: solved, ...facts });
const chosen = (part: PartDocument, facts: Partial<FabricationFacts> = {}) => {
  const advice = advise(part, facts);
  return Object.fromEntries([...advice.processAdvice ? [advice.processAdvice] : [], ...advice.steps].map(item => [item.aspect, item.chosen]));
};
const step = (part: PartDocument, aspect: string, facts: Partial<FabricationFacts> = {}): Recommendation =>
  advise(part, facts).steps.find(item => item.aspect === aspect)!;
const ids = (part: PartDocument) => part.proposals.map(item => item.id.replace(`${item.source.groupId}-`, ''));
const proposal = (part: PartDocument, aspect: string) => part.proposals.filter(item => item.id.endsWith(`-${aspect}`)).at(-1)!;
const acceptEvery = (part: PartDocument) => acceptProposals(part, part.proposals.filter(item => item.status === 'pending').map(item => item.id));

describe('what is recommended', () => {
  const bar = () => block('Arm bar', [90, 24, 16]);

  it('machines, anodizes and laser marks an aluminium bar, and leaves its temper alone', () => {
    expect(chosen(bar())).toEqual({ process: 'cnc-milling', 'heat-treatment': 'none', finish: 'anodize-2', marking: 'laser' });
    expect(step(bar(), 'finish').standards.map(item => item.identifier)).toEqual(['MIL-A-8625']);
  });

  it('hard anodizes what slides or is named for wearing', () => {
    expect(chosen(bar(), { sliding: true }).finish).toBe('anodize-3');
    expect(chosen(block('Pivot bushing', [20, 20, 10])).finish).toBe('anodize-3');
  });

  it('quenches and tempers alloy steel only where it works for its strength', () => {
    const rail = block('Rail', [90, 24, 16], 'mat-alloy-steel-4140');
    expect(chosen(rail)['heat-treatment']).toBe('none');
    for (const facts of [{ loaded: true }, { turning: true }, { sliding: true }]) expect(chosen(rail, facts)['heat-treatment']).toBe('quench-temper');
    const shaft = step(block('Drive shaft', [120, 12, 12], 'mat-alloy-steel-4140'), 'heat-treatment');
    expect(shaft.chosen).toBe('quench-temper');
    expect(shaft.why).toContain('Its name says it is a wearing part');
    expect(shaft.basis.map(item => item.source?.url)).toContain(data.sources['voestalpine-4140'].url);
  });

  it('has a generic mill that takes the alloy steel', () => {
    expect(isMetal('mat-alloy-steel-4140')).toBe(true);
    expect(defaultProfile('cnc-milling').materials).toContain('mat-alloy-steel-4140');
  });

  it('case hardens low-carbon steel that rubs, and never quench hardens it', () => {
    const plate = block('Slide', [60, 40, 20], 'mat-low-carbon-steel');
    expect(chosen(plate, { sliding: true })['heat-treatment']).toBe('case-harden');
    expect(chosen(plate, { loaded: true })['heat-treatment']).toBe('none');
  });

  it('protects steel from rust according to how it is used', () => {
    const bracket = block('Bracket', [60, 40, 20], 'mat-low-carbon-steel');
    expect(chosen(bracket).finish).toBe('zinc-plate');
    expect(chosen(bracket, { turning: true }).finish).toBe('black-oxide');
    expect(chosen(bracket, { turning: true, outdoor: true }).finish).toBe('zinc-plate');
  });

  it('cuts thin flat metal from sheet and coats it', () => {
    const sheet = block('Cover', [120, 80, 2], 'mat-low-carbon-steel');
    expect(chosen(sheet)).toMatchObject({ process: 'sheet-metal', finish: 'powder-coat' });
  });

  it('prints polymers and treats each kind as it needs', () => {
    expect(chosen(block('Cap', [40, 30, 12], 'mat-petg-generic'))).toEqual({ process: 'fdm', 'heat-treatment': 'none', finish: 'as-made', marking: 'molded-in' });
    expect(chosen(block('Lens', [40, 30, 12], 'mat-sla-resin-generic'))['heat-treatment']).toBe('post-cure');
    expect(chosen(block('Clip', [40, 30, 12], 'mat-pa12-sls'))).toMatchObject({ process: 'sls', finish: 'bead-blast' });
  });

  it('keeps the part’s own process and follows from it', () => {
    const cast = setProcess(bar(), 'sand-casting');
    const advice = advise(cast);
    expect(advice.processAdvice).toBeNull();
    expect(chosen(cast)).toEqual({ 'heat-treatment': 'none', finish: 'bead-blast', marking: 'molded-in' });
  });

  it('does not mark a part with no face to read', () => {
    const tiny = step(block('Shim', [8, 6, 4]), 'marking');
    expect(tiny.chosen).toBe('none');
    expect(tiny.why).toContain('8 × 6 × 4 mm');
  });

  it('says why it cannot advise', () => {
    expect(advise(newPart('Blank')).problem).toContain('material');
    expect(advise(editDocument(newPart('Odd'), draft => { draft.material = { materialId: 'mat-x', name: 'Unobtainium' }; })).problem).toContain('Unobtainium');
  });

  it('gives every recommendation a basis: a cited source, the catalog, a process rule or a rule of thumb', () => {
    const facts: Partial<FabricationFacts>[] = [{}, { sliding: true }, { turning: true, loaded: true }, { outdoor: true }];
    for (const material of materials) {
      for (const shape of [[90, 24, 16], [120, 80, 2]] as [number, number, number][]) {
        for (const set of facts) {
          const advice = advise(block('Gear plate', shape, material.materialId), set);
          for (const found of [...advice.processAdvice ? [advice.processAdvice] : [], ...advice.steps]) {
            const where = `${material.name} ${found.aspect}`;
            expect(found.basis.length, where).toBeGreaterThan(0);
            expect(found.why, where).not.toBe('');
            for (const basis of found.basis) {
              if (basis.kind === 'standard' || basis.kind === 'published') expect(basis.source?.url, where).toMatch(/^https:\/\//);
              if (basis.kind === 'rule-of-thumb' || basis.kind === 'material-data') expect(basis.source, where).toBeNull();
            }
            expect(found.options[0]).toMatchObject({ id: found.chosen, whyNot: '' });
            expect(found.options.length, where).toBeGreaterThan(1);
            for (const option of found.options.slice(1)) expect(option.whyNot, where).not.toBe('');
          }
        }
      }
    }
  });

  it('reads how a part is used from the designs that place it', () => {
    const design = openDocument(full).document as AssemblyDocument;
    const link = design.parts.find(item => item.name === 'Link')!;
    expect(factsFor(link, [design])).toEqual({ turning: true, sliding: false, loaded: false, outdoor: false, analysis: null });
    const outdoors = editDocument(design, draft => { draft.brief!.statement = 'An arm that works outside'; });
    expect(factsFor(link, [outdoors]).outdoor).toBe(true);
    expect(factsFor(newPart('Elsewhere'), [design])).toEqual(noFacts);
  });
});

describe('proposals and their records', () => {
  const start = () => proposeFabrication(analyzed(block('Arm bar', [90, 24, 16])), [], AT).document;

  it('proposes the process first and makes the rest wait for it', () => {
    const part = start();
    expect(ids(part)).toEqual(['process', 'heat-treatment', 'finish', 'marking']);
    expect(part.proposals.map(item => item.title)).toEqual(['Process: CNC milling', 'No heat treatment', 'Finish: Anodize, Type II', 'Marking: Laser mark']);
    expect(blockedReason(part, proposal(part, 'finish'))).toBe('Accept “Process: CNC milling” first.');
    expect(part.manufacturing).toBeUndefined();
    expect(fabricationLabel(part).code).toBe('X-AL6061-X-X-X');
  });

  it('sets the choice and records why when accepted, and takes both back when undone', () => {
    const before = start();
    const accepted = acceptEvery(before);
    expect(fabricationLabel(accepted)).toEqual({ code: 'CNC-AL6061-0-AN2-LM', complete: true });
    const finish = decisionsOf(accepted).find(item => item.aspect === 'finish')!;
    expect(finish).toMatchObject({ kind: 'fabrication', author: 'automation', chosenId: 'anodize-2', references: [expect.objectContaining({ identifier: 'MIL-A-8625' })] });
    expect(finish.history).toEqual([{ at: AT, chosen: 'Anodize, Type II', reason: finish.reason, author: 'automation' }]);
    expect(outdated(accepted, finish, accepted)).toEqual([]);

    let undone = accepted;
    for (const item of [...accepted.proposals].reverse()) undone = reopenProposal(undone, item.id);
    expect(undone.manufacturing).toBeUndefined();
    expect(undone.fabrication).toBeUndefined();
    expect(undone.decisions).toBeUndefined();
  });

  it('proposes nothing again while what it rests on is the same', () => {
    const accepted = acceptEvery(start());
    const again = proposeFabrication(accepted, [], AT);
    expect(again.count).toBe(0);
    expect(again.document.proposals).toEqual(accepted.proposals);
  });

  it('proposes again, over the earlier record, when the material changes', () => {
    const accepted = acceptEvery(start());
    const steel = editDocument(accepted, draft => { draft.material = { materialId: 'mat-low-carbon-steel', name: 'Low carbon steel' }; });
    const stale = outdated(steel, decisionsOf(steel).find(item => item.aspect === 'finish')!, steel);
    expect(stale[0]).toContain('Low carbon steel');
    const again = proposeFabrication(steel, [], '2026-12-17T10:00:00.000Z');
    expect(again.count).toBe(3);
    const finish = proposal(again.document, 'finish');
    expect(finish.changes[0]).toEqual({ collection: 'fabrication', before: { id: 'finish', choice: 'anodize-2' }, after: { id: 'finish', choice: 'zinc-plate' } });
    const revised = acceptProposal(again.document, finish.id);
    expect(decisionsOf(revised).find(item => item.aspect === 'finish')!.history.map(event => event.chosen)).toEqual(['Anodize, Type II', 'Zinc plate']);
  });

  it('says so when a record no longer matches the part', () => {
    const accepted = acceptEvery(start());
    const bare = editDocument(accepted, draft => { draft.fabrication = draft.fabrication!.filter(item => item.id !== 'finish'); });
    const finish = decisionsOf(bare).find(item => item.aspect === 'finish')!;
    expect(outdated(bare, finish, bare)).toEqual(['The part now has nothing decided here, not Anodize, Type II.']);
  });

  it('asking again replaces what is still open and keeps what was accepted', () => {
    const first = start();
    const some = rejectProposal(acceptProposal(first, proposal(first, 'process').id), proposal(first, 'marking').id);
    const again = proposeFabrication(some, [], AT).document;
    expect(ids(again)).toEqual(['process', 'heat-treatment', 'finish', 'marking']);
    expect(again.proposals.map(item => item.status)).toEqual(['accepted', 'pending', 'pending', 'pending']);
    expect(proposal(again, 'finish').id).not.toBe(proposal(first, 'finish').id);
  });

  it('records your own pick as yours, without the sources of the recommendation', () => {
    const part = start();
    const finish = proposal(part, 'finish');
    expect(canEdit(finish)).toBe(true);
    expect(parameterOptions(finish, 'choice')).toEqual(['Anodize, Type II', 'Hard anodize, Type III', 'As made', 'Powder coat']);
    const edited = editProposal(part, finish.id, { choice: 'As made' });
    const record = proposedDecision(proposal(edited, 'finish'))!;
    expect(record).toMatchObject({ chosenId: 'as-made', author: 'user', references: [] });
    expect(record.basis!.map(item => item.kind)).toEqual(['your-choice']);
    expect(record.options.find(option => option.id === 'anodize-2')!.rejectedReason).toBe('Recommended, but you chose “As made” instead.');
    expect(fabricationLabel(acceptEvery(edited)).code).toBe('CNC-AL6061-0-0-LM');
    // Going back to the recommendation restores it, sources and all.
    const back = editProposal(edited, finish.id, { choice: 'Anodize, Type II' });
    expect(proposedDecision(proposal(back, 'finish'))).toMatchObject({ author: 'automation', chosenId: 'anodize-2' });
  });

  it('brings new steps with a new process, keeping their order of review', () => {
    const part = start();
    const edited = editProposal(part, proposal(part, 'process').id, { choice: 'Sand casting' });
    expect(edited.proposals.map(item => item.title)).toEqual(['Process: Sand casting', 'No heat treatment', 'Finish: Media blast', 'Marking: Modeled in']);
    expect(proposal(edited, 'finish').requires).toEqual([proposal(edited, 'process').id]);
    expect(fabricationLabel(acceptEvery(edited)).code).toBe('CAST-CASTAL-0-BB-MI');
  });

  it('will not apply a process over one chosen meanwhile', () => {
    const part = setProcess(start(), 'sheet-metal');
    expect(blockedReason(part, proposal(part, 'process'))).toBe('The document has changed since this was proposed.');
  });

  it('survives saving and opening', () => {
    const accepted = acceptEvery(start());
    expect(openDocument(JSON.parse(JSON.stringify(saveDocument(accepted)))).document).toEqual(accepted);
  });
});

describe('the lookup', () => {
  const design = () => openDocument(full).document as AssemblyDocument;
  const studied = () => editDocument(design(), draft => {
    draft.parts = draft.parts.map(item => item.name === 'Link' ? { ...analyzed(item), proposals: item.proposals } : item);
  });

  it('lists each custom part once, from its own document where there is one, and no bought part', () => {
    const assembly = design();
    expect(customParts([assembly]).map(item => item.name)).toEqual(['Link']);
    const own = editDocument(assembly.parts.find(item => item.name === 'Link')!, draft => { draft.name = 'Link, edited'; });
    expect(customParts([assembly, own]).map(item => item.name)).toEqual(['Link, edited']);
  });

  it('suggests no process for a part that has not been analyzed', () => {
    const [row] = lookupRows([design()]);
    expect(row).toMatchObject({ code: 'X-AL6061-X-X-X', shown: 'X-AL6061-X-X-X', status: 'analysis', needsAnalysis: true });
    expect(row!.problem).toMatch(/recommended after analysis/);
  });

  it('marks what is only suggested, and fills the decided label with nothing else', () => {
    const [row] = lookupRows([studied()]);
    expect(row).toMatchObject({ code: 'X-AL6061-X-X-X', shown: 'CNC-AL6061-0-AN2-LM', status: 'suggested', designs: ['Elbow joint'] });
    expect(row!.segments.map(item => item.state)).toEqual(['suggested', 'decided', 'suggested', 'suggested', 'suggested']);
  });

  it('follows a part through review to decided, and flags a record that stops matching', () => {
    const proposed = proposeFabrication(analyzed(block('Arm bar', [90, 24, 16])), [], AT).document;
    expect(lookupRow(proposed, [proposed]).status).toBe('waiting');
    const accepted = acceptEvery(proposed);
    const row = lookupRow(accepted, [accepted]);
    expect(row).toMatchObject({ status: 'decided', code: 'CNC-AL6061-0-AN2-LM', shown: 'CNC-AL6061-0-AN2-LM' });
    expect(row.segments[3]!.why).toBe('Anodizing protects the aluminum from corrosion and scratches.');
    const changed = editDocument(accepted, draft => { draft.material = { materialId: 'mat-low-carbon-steel', name: 'Low carbon steel' }; });
    expect(lookupRow(changed, [changed]).status).toBe('check');
    expect(lookupRow(newPart('Blank'), []).status).toBe('material');
  });

  it('searches names, labels and meanings, and reads a typed label', () => {
    const [row] = lookupRows([studied()]);
    const found = (query: string, process = '', status: '' | 'decided' | 'suggested' = '') => matches(row!, { query, process, status });
    for (const query of ['link', 'al6061', 'cnc-al6061-0-an2-lm', 'anodize', 'elbow laser']) expect(found(query), query).toBe(true);
    expect(found('titanium')).toBe(false);
    expect(found('', 'cnc-milling', 'suggested')).toBe(true);
    expect(found('', 'fdm')).toBe(false);
    expect(found('', '', 'decided')).toBe(false);
    expect(readLabel('CNC-AL6061-0-AN2-LM')!.map(item => item.name)[3]).toBe('Anodize, Type II');
    expect(readLabel('arm bar')).toBeNull();
  });
});

describe('the report', () => {
  it('gives each custom part’s label, its records and what they rest on', () => {
    const accepted = acceptEvery(proposeFabrication(analyzed(block('Arm bar', [90, 24, 16])), [], AT).document);
    const markdown = toMarkdown(buildReport({
      project: 'Arm', purpose: '', accepted: [], standards: [], documents: [accepted, block('Spare', [40, 30, 12])], date: '2026-12-16',
      facesOf: () => ({ faces: [], known: { building: true } }),
    }));
    expect(markdown).toContain('## How custom parts are made');
    expect(markdown).toContain('| Arm bar | CNC-AL6061-0-AN2-LM | CNC milling | Aluminum 6061-T6 | No heat treatment | Anodize, Type II | Laser mark | D1, D2, D3, D4 |');
    expect(markdown).toContain('| Spare | X-AL6061-X-X-X | Not decided |');
    expect(markdown).toContain('Recommended by MechaFlow and accepted by you, recorded on 2026-12-16');
    expect(markdown).toContain('Standard: MIL-A-8625');
    expect(markdown).toContain('How to make Spare is not fully decided.');
  });
});

describe('advice for a part that is only a name', () => {
  it('suggests a route from the kind of part, with its basis, or says nothing', () => {
    expect(nodeAdvice('Wheel hub')).toMatchObject({ title: 'Forged, then machined', basis: [{ kind: 'published' }, { kind: 'rule-of-thumb' }] });
    expect(nodeAdvice('Cylinder head')!.title).toBe('Cast, then machined');
    expect(nodeAdvice('Body shell')!.title).toContain('sheet');
    expect(nodeAdvice('Forearm link')!.title).toContain('Machined');
    expect(nodeAdvice('Valvetrain')).toBeNull();
  });
});
