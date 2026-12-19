/* The rationale report: what it says, what it refuses to claim, and that its Markdown
 * cannot be turned into markup by what a user typed. */
import { describe, expect, it } from 'vitest';
import decided from '../../tests/fixtures/documents/decided.mfassembly.json';
import { openDocument } from '../precision/documentFile';
import { newPart, type AssemblyDocument, type PartDocument } from '../precision/documents';
import { extrudeSketch, firstScrew, newFastenerPart } from '../precision/partAuthoring';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch } from '../precision/sketchDraft';
import { setProcess } from '../precision/printing';
import { createStudy, putFixture, putLoad, studyFor } from '../precision/studies';
import { faceLabels } from '../precision/topologyLabels';
import { kernelPart } from '../kernel/types';
import { prepareStudy } from '../solver/spec';
import { printedResult, solverResult } from '../solver/testResult';
import { inProcessKernel } from '../test/inProcessKernel';
import { unitsFor } from '../units/units';
import { runChecks } from '../checks/run';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import { sharedView } from '../library/view';
import { buildReport, toMarkdown, type Block, type Report, type ReportInput } from './rationale';

const design = () => openDocument(decided).document as AssemblyDocument;
const input = (overrides: Partial<ReportInput> = {}): ReportInput => ({
  project: 'Arm', purpose: 'A classroom arm', accepted: ['Region: European Union'], standards: [], documents: [design()], date: '2026-12-16',
  facesOf: () => ({ faces: [], known: { building: true } }), ...overrides,
});

/** The blocks under one level-2 heading. */
function section(report: Report, title: string): Block[] {
  const start = report.blocks.findIndex(block => block.kind === 'heading' && block.level === 2 && block.text === title);
  expect(start, title).toBeGreaterThanOrEqual(0);
  const end = report.blocks.findIndex((block, index) => index > start && block.kind === 'heading' && block.level === 2);
  return report.blocks.slice(start + 1, end < 0 ? undefined : end);
}
const tables = (blocks: Block[]) => blocks.filter(block => block.kind === 'table');
const words = (blocks: Block[]) => JSON.stringify(blocks);

describe('the Checks section', () => {
  const checked = () => {
    const document = design();
    const units = unitsFor('metric');
    return runChecks({
      document, units, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(document, null),
      facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0,
    });
  };

  it('carries the states the panel shows, and never a Pass for a need nothing checks', () => {
    const checks = checked();
    const report = buildReport(input({ checks }));
    const blocks = section(report, 'Checks');
    expect(words(blocks)).toContain(checks.toFix > 0 ? `${checks.toFix} to fix` : 'nothing to fix');
    const [needs] = tables(blocks);
    for (const row of needs.rows) if (!/Pass|Fail|Out of date/.test(JSON.stringify(row[3]))) expect(JSON.stringify(row[3])).toContain('Not checked');
    expect(report.blocks.some(block => block.kind === 'heading' && block.text === 'Checks')).toBe(true);
    expect(buildReport(input()).blocks.some(block => block.kind === 'heading' && block.text === 'Checks')).toBe(false);
  });
});

describe('rationale report', () => {
  it('asks for no material decision on a standard screw, which is bought', () => {
    const screw = newFastenerPart(firstScrew), plate = { ...screw, id: 'plate', name: 'Plate', versionId: 'plate-1', features: [] };
    const report = words(buildReport(input({ documents: [screw, plate] })).blocks);
    expect(report).toContain('Plate: no material decision is recorded');
    expect(report).not.toContain(`${screw.name}: no material decision is recorded`);
  });

  it('lists what was considered for each decision, chosen and rejected with reasons', () => {
    const report = buildReport(input());
    expect(report.title).toBe('Design rationale - Arm');
    const [options] = tables(section(report, 'Decisions and options considered'));
    expect(options.caption).toBe('Options considered for D1');
    expect(options.rows.map(row => row[row.length - 1])).toEqual(['Chosen', 'Rejected: Too flexible for the reach.']);
    expect(tables(section(report, 'Rejected alternatives'))[0].rows).toHaveLength(2);
  });

  it('never presents an estimate as a result', () => {
    const report = buildReport(input());
    const [material, sweep] = tables(section(report, 'Decisions and options considered'));
    expect(material.rows[0]).toContain('54 g (Estimate)');
    expect(material.rows[0]).toContain('3.2 MPa (Estimate)');
    expect(material.rows[1]).toContain('Not estimated');
    // The one figure that came from a run is labeled as such, with the run.
    expect(sweep.rows[1]).toContain('48 g (Result: study-run-1)');
    expect(words(section(report, 'About this report'))).not.toContain('No solver has run');

    const estimated = design();
    estimated.decisions = estimated.decisions!.slice(0, 1);
    expect(words(section(buildReport(input({ documents: [estimated] })), 'About this report'))).toContain('No solver has run');
  });

  it('shows which requirements decisions cover, without calling any satisfied', () => {
    const report = buildReport(input());
    const [coverage] = tables(section(report, 'Requirement coverage'));
    const covered = coverage.rows.filter(row => row[coverage.head.indexOf('Coverage')] === 'Decision recorded');
    expect(covered).toHaveLength(1);
    expect(covered[0][coverage.head.indexOf('Decisions')]).toBe('D1');
    expect(words(section(report, 'Requirement coverage'))).not.toMatch(/satisfied/i);
  });

  it('matches standards to requirements with the recorded judgement, and marks the rest not judged', () => {
    const cited = design().referenceLinks![0];
    const other = { entryId: 'x', kind: 'standard' as const, issuingBody: 'ISO', identifier: 'ISO 10218-1:2025', edition: '2025', title: 'Robots', url: 'https://www.iso.org/standard/73933.html' };
    const [matrix] = tables(section(buildReport(input({ standards: [other] })), 'Standards compliance matrix'));
    expect(matrix.rows[0].slice(2, 7)).toEqual([expect.stringMatching(/^R\d+ /), design().name, expect.any(String), cited.reason || 'None given', 'D1']);
    expect(matrix.rows.at(-1)).toEqual([{ text: 'ISO 10218-1:2025', href: other.url }, '2025', 'No requirement linked', 'Project', 'Not judged', 'None given', 'None']);
  });

  it('reports a study as defined or unresolved, never solved', () => {
    const studies = words(section(buildReport(input()), 'Studies'));
    expect(studies).toMatch(/Defined, not solved|Unresolved|faces have not been checked/);
    expect(studies).not.toMatch(/safety factor|ready for solve/i);
  });

  it('lists what is still open, and records that have drifted from their part', () => {
    const report = buildReport(input());
    expect(words(section(report, 'Open items and assumptions'))).toContain('requirements have no recorded decision');
    expect(words(section(report, 'Decisions and options considered'))).not.toContain('Check this record');

    const changed = design();
    changed.parts = changed.parts.map(part => ({ ...part, material: null }));
    const drifted = buildReport(input({ documents: [changed] }));
    expect(words(section(drifted, 'Decisions and options considered'))).toContain('Check this record');
    expect(words(section(drifted, 'Open items and assumptions'))).toContain('D1 Which material');
  });

  it('counts a part saved on its own once, not again from the designs that pin it', () => {
    const assembly = design();
    const part = { ...assembly.parts[0], decisions: [{ ...assembly.decisions![1], id: 'pinned', question: 'Pinned?' }] };
    assembly.parts[0] = part;
    const asked = (documents: ReportInput['documents']) => words(buildReport(input({ documents })).blocks).split('"Pinned?"').length;
    expect(words(buildReport(input({ documents: [assembly] })).blocks)).toContain('Pinned?');
    expect(asked([assembly, { ...part, decisions: [] }])).toBe(1);
  });

  it('says plainly when nothing is recorded', () => {
    const report = buildReport(input({ documents: [newPart('Empty')], accepted: [], purpose: '' }));
    expect(words(section(report, 'Decisions and options considered'))).toContain('No decisions have been recorded yet');
    expect(words(section(report, 'Requirement coverage'))).toContain('No requirements are recorded');
  });
});

/** A studied 100 × 20 × 10 mm bar, with the faces the kernel gives it. */
async function studiedBar() {
  let part: PartDocument = newPart('Bar');
  let draft = newDraft(newSketch(part.datumPlanes[0].id));
  for (const uv of [[0, 0], [100, 0], [100, 20], [0, 20]] as [number, number][]) draft = addPoint(draft, uv, 'line');
  const { sketch } = closeLoop(draft);
  part = { ...extrudeSketch(finishSketch(part, sketch), sketch.id, 10), material: { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' } };
  const { solid } = await inProcessKernel().evaluate(kernelPart(part));
  const faces = faceLabels(solid!, part);
  const face = (label: string) => faces.find(item => item.label === label)!.item.ref;
  const built = { faces, known: { keys: new Set(faces.map(item => item.key)) }, solid };
  let document = createStudy(part, null).document;
  const { id } = studyFor(document, null)!;
  document = putFixture(document, id, { id: 'fix', name: 'Held', target: { kind: 'face', face: face('Left face') }, provenance: 'user-stated', reason: 'Set by you.' });
  document = putLoad(document, id, { id: 'push', name: 'Push', kind: 'force', target: { kind: 'face', face: face('Right face') }, forceN: [0, 0, -12], provenance: 'user-stated', reason: 'Set by you.' });
  const prepared = prepareStudy(document, studyFor(document, null)!, built);
  if (!prepared || !('spec' in prepared)) throw Error('Not solvable.');
  return { document, studyId: id, built, fingerprint: prepared.spec.fingerprint };
}

describe('solver results in the report', () => {
  it('reports the result of a study as it stands, labeled with its run', async () => {
    const { document, studyId, built, fingerprint } = await studiedBar();
    const report = buildReport(input({
      documents: [document], facesOf: () => built,
      solvedRun: (documentId, id) => documentId === document.id && id === studyId
        ? { fingerprint, result: solverResult(), notes: ['The whole face is held.'] } : undefined,
    }));
    const studies = section(report, 'Studies');
    expect(words(studies)).toContain('Solved: linear static analysis with CalculiX 2.21 on 2026-12-16');
    const results = tables(studies).find(table => table.caption === 'Solver results of Bar study')!;
    expect(results.rows.map(row => row.slice(0, 2))).toEqual([
      ['Maximum von Mises stress', '200 MPa'], ['Maximum displacement', '1 mm'], ['Minimum safety factor', '1.38'],
      ['Singularity at held edges', '310 MPa, safety factor 0.89'], ['Mesh convergence', 'Mesh converged: 1% apart on 3 meshes'],
    ]);
    expect(results.rows[0][2]).toBe('Result: CalculiX 2.21, read 4.69 mm or more from held edges');
    expect(results.rows[2][2]).toContain('catalog yield strength of 276 MPa (Estimate)');
    expect(results.rows[4][2]).toBe('Safety factor on meshes of 300, 500, 600 elements: 1.4, 1.39, 1.38');
    expect(words(studies)).toContain('Some inputs are not your own figures (Push: estimated)');
    expect(words(studies)).toContain('The whole face is held.');
    expect(words(section(report, 'About this report'))).not.toContain('No solver has run');
  });

  it('reports a result retained in the reopened study', async () => {
    const { document, studyId, built, fingerprint } = await studiedBar();
    const result = solverResult();
    const reopened = { ...document, studies: document.studies!.map(study => study.id === studyId ? {
      ...study, solvedResult: { fingerprint, documentRevision: document.revision, geometryRevision: 'geometry-1', result, notes: [],
      },
    } : study) };
    const report = buildReport(input({ documents: [reopened], facesOf: () => built,
      solvedRun: (documentId, id) => documentId === reopened.id && id === studyId ? reopened.studies![0].solvedResult : undefined,
    }));
    expect(words(section(report, 'Studies'))).toContain('Solved: linear static analysis with CalculiX 2.21');
    expect(words(section(report, 'Studies'))).toContain('Maximum von Mises stress');
  });

  it('lists a result whose mesh has not settled among the open items', async () => {
    const { document, built, fingerprint } = await studiedBar();
    const result = solverResult();
    result.convergence = { ...result.convergence, converged: false, change: 0.24 };
    const report = buildReport(input({ documents: [document], facesOf: () => built, solvedRun: () => ({ fingerprint, result, notes: [] }) }));
    expect(words(section(report, 'Open items and assumptions'))).toContain('have not settled between meshes');
  });

  it('marks a result that may be optimistic at the held face, in the figures and the open items', async () => {
    const { document, built, fingerprint } = await studiedBar();
    const result = solverResult();
    result.summary.held_face = { warn_above: 0.1, possibly_optimistic: true, share: 0.1875, load_arm_mm: 30, note: null };
    const report = buildReport(input({ documents: [document], facesOf: () => built, solvedRun: () => ({ fingerprint, result, notes: [] }) }));
    const results = tables(section(report, 'Studies')).find(table => table.caption === 'Solver results of Bar study')!;
    expect(results.rows).toContainEqual(['Held face', 'Possibly optimistic', expect.stringContaining('a safety factor about 19% lower. This is estimated from the loads by statics')]);
    expect(results.rows[2][1]).toBe('1.38');
    expect(words(section(report, 'Open items and assumptions'))).toContain('may be optimistic at the held face; check the bolt, clamp or glued joint there');
  });

  it('says which way a printed part was built and what its safety factor rests on', async () => {
    const { document, built, fingerprint } = await studiedBar();
    const report = buildReport(input({ documents: [document], facesOf: () => built, solvedRun: () => ({ fingerprint, result: printedResult(), notes: [] }) }));
    const studies = section(report, 'Studies');
    expect(words(studies)).toContain('within a layer and 1.79 GPa across, with FDM layers stacked toward +X');
    expect(words(studies)).toContain('catalog values and assumed print ratios (Estimate)');
    const results = tables(studies).find(table => table.caption === 'Solver results of Bar study')!;
    expect(results.rows[2]).toEqual(['Minimum safety factor', '0.8', expect.stringContaining('40 MPa within a layer and 24 MPa across layers; the lowest is across the layers (Estimate)')]);
    expect(words(report.blocks)).toContain('above the assumed strength of the printed material');
  });

  it('leaves out a result made before the study changed, and says why there is none', async () => {
    const { document, built } = await studiedBar();
    const stale = buildReport(input({ documents: [document], facesOf: () => built, solvedRun: () => ({ fingerprint: 'before', result: solverResult(), notes: [] }) }));
    expect(words(section(stale, 'Studies'))).toContain('changed after the last solve');
    expect(tables(section(stale, 'Studies')).map(table => table.caption)).not.toContain('Solver results of Bar study');
    expect(words(section(stale, 'About this report'))).toContain('No solver has run');

    const none = buildReport(input({ documents: [document], facesOf: () => built }));
    expect(words(section(none, 'Studies'))).toContain('Defined, not solved: no solver has run, so there are no results.');
  });
});

describe('Markdown', () => {
  it('keeps what people typed as text, and tables whole', () => {
    const markdown = toMarkdown({
      title: 'Design rationale - <img src=x>',
      blocks: [
        { kind: 'paragraph', text: '# not a heading\n<script>alert(1)</script>' },
        { kind: 'table', caption: 'c', head: ['A', 'B'], rows: [['one | two', { text: 'ref]', href: 'https://example.org/a_(b)<c>' }]] },
      ],
    });
    expect(markdown).toContain('# Design rationale - \\<img src=x\\>');
    expect(markdown).toContain('\\# not a heading \\<script\\>');
    expect(markdown).toContain('| one \\| two | [ref\\]](<https://example.org/a_(b)%3Cc%3E>) |');
    expect(markdown).not.toContain('<script>');
  });

  it('carries the same sections as the page', () => {
    const report = buildReport(input());
    const markdown = toMarkdown(report);
    for (const block of report.blocks) if (block.kind === 'heading') expect(markdown).toContain(`${'#'.repeat(block.level)} ${block.text.split('?')[0].replace(/[_*[\]<>|]/g, '\\$&')}`);
    expect(markdown).toContain('Options considered for D1');
  });

  it('says which printed parts fit the user’s printers, by how much one does not, and what can be done', async () => {
    let part: PartDocument = { ...newPart(), name: 'Panel' };
    let draft = newDraft(newSketch(part.datumPlanes[0].id));
    for (const uv of [[0, 0], [609.6, 0], [609.6, 609.6], [0, 609.6]] as [number, number][]) draft = addPoint(draft, uv, 'line');
    const { sketch } = closeLoop(draft);
    part = extrudeSketch(finishSketch(part, sketch), sketch.id, 6);
    part = { ...setProcess(part, 'fdm'), onePiece: { reason: 'It must stay flat' } };
    const exact = await inProcessKernel().evaluate(kernelPart(part));
    const report = buildReport(input({
      documents: [part], rebuilt: () => ({ solid: exact.solid!, revision: 'r' }),
      printers: [{ id: 'tiny', name: 'Two inch printer', process: 'fdm', materials: [], limits: { buildVolumeMm: { value: [50.8, 50.8, 50.8], source: null } } }],
      shops: [],
    }));
    const size = section(report, 'Printer size');
    expect(tables(size)[0].rows[0]).toEqual(['Panel', '610 × 610 × 6 mm', 'Two inch printer, 50.8 × 50.8 × 50.8 mm', 'Does not fit',
      'X is 610 mm, 559 mm over the 50.8 mm available; Y is 610 mm, 559 mm over the 50.8 mm available']);
    expect(words(size)).toContain('Splitting is not suitable. You require it to be made in one piece: It must stay flat.');
    expect(words(section(report, 'Open items and assumptions'))).toContain('Panel does not fit Two inch printer');
  });

  it('writes every figure in US customary when the project is, and changes nothing stored', () => {
    const documents = [design()];
    const before = JSON.stringify(documents);
    const metric = JSON.stringify(buildReport(input({ documents })).blocks);
    const us = JSON.stringify(buildReport(input({ documents, units: unitsFor('us') })).blocks);
    expect(JSON.stringify(documents)).toBe(before);
    expect(us).not.toBe(metric);
    // The estimate's mass and stress read in oz or lb and psi, with no metric unit left beside a figure.
    expect(us).not.toMatch(/\d (g|kg|MPa|GPa|mm|cm|N·m|N)\b/);
    expect(metric).toMatch(/\d (g|MPa)\b/);
  });
});
