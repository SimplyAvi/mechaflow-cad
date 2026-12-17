/* What a decision rests on (plan task E1): a decision reads Chosen by you, not analyzed until a
 * check or study it links passes; then Backed by analysis, with the figure; resizing the part
 * turns that Out of date; a failing one reads Contradicted and reaches the report. */
import { describe, expect, it } from 'vitest';
import { runChecks } from '../checks/run';
import { requiredSafetyFactor, statedNeeds } from '../checks/needs';
import type { CheckInput, ChecksReport } from '../checks/types';
import { kernelPart } from '../kernel/types';
import { sharedView } from '../library/view';
import { buildReport, toMarkdown, type Block, type ReportInput } from '../report/rationale';
import { prepareStudy, type StudyFaces } from '../solver/spec';
import { solverResult } from '../solver/testResult';
import { inProcessKernel } from '../test/inProcessKernel';
import { METRIC, US_CUSTOMARY } from '../units/units';
import { recordDecision, sweepParameters, withParameter, type DecisionDraft } from './decisions';
import { openDocument, saveDocument } from './documentFile';
import { newAssembly, newPart, type CadDocument, type DecisionEvidence, type DesignBrief, type FaceReference, type PartDocument } from './documents';
import { evidenceLine, linkableCheck, readEvidence, standingLabels } from './evidence';
import { extrudeSketch } from './partAuthoring';
import { addPoint, closeLoop, finishSketch, newDraft, newSketch } from './sketchDraft';
import { createStudy, putFixture, putLoad, studyFor, type KnownFaces } from './studies';
import { faceLabels } from './topologyLabels';
import { placedArm } from '../test/armFixtures';
import { wireTheArm } from '../library/armWiring';

const kernel = inProcessKernel();
const at = '2026-12-17T10:00:00.000Z';

function bar(depth = 10): PartDocument {
  let part = newPart('Bar');
  let draft = newDraft(newSketch(part.datumPlanes[0].id));
  for (const uv of [[0, 0], [100, 0], [100, 20], [0, 20]] as [number, number][]) draft = addPoint(draft, uv, 'line');
  const { sketch } = closeLoop(draft);
  part = extrudeSketch(finishSketch(part, sketch), sketch.id, depth);
  return { ...part, material: { materialId: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6' } };
}

/** The bar with its study defined, and the faces the checks read it by. */
async function studied(depth = 10): Promise<{ document: PartDocument; study: StudyFaces; studyId: string }> {
  const part = bar(depth);
  const { solid } = await kernel.evaluate(kernelPart(part));
  const faces = faceLabels(solid!, part);
  const face = (label: string): FaceReference => faces.find(item => item.label === label)!.item.ref;
  const made = createStudy(part, null);
  let document = made.document as PartDocument;
  document = putFixture(document, made.studyId, { id: 'fix', name: 'Held', target: { kind: 'face', face: face('Left face') }, provenance: 'user-stated', reason: 'Set by you.' }) as PartDocument;
  document = putLoad(document, made.studyId, { id: 'push', name: 'Push', kind: 'force', target: { kind: 'face', face: face('Right face') }, forceN: [0, 0, -12], provenance: 'user-stated', reason: 'Set by you.' }) as PartDocument;
  return { document, study: { faces, known: { keys: new Set(faces.map(item => item.key)) } as KnownFaces, solid }, studyId: made.studyId };
}

/** The faces of a part as it is now. */
async function facesOf(part: PartDocument): Promise<StudyFaces> {
  const { solid } = await kernel.evaluate(kernelPart(part));
  const faces = faceLabels(solid!, part);
  return { faces, known: { keys: new Set(faces.map(item => item.key)) } as KnownFaces, solid };
}

/** The fingerprint a solve of the study would have now. */
function fingerprintOf(document: CadDocument, study: StudyFaces): string {
  const prepared = prepareStudy(document, studyFor(document, null)!, study);
  return prepared && 'spec' in prepared ? prepared.spec.fingerprint : '';
}

function checksOf(document: CadDocument, extra: Partial<CheckInput> = {}, units = METRIC): ChecksReport {
  return runChecks({
    document, units, library: sharedView, rebuilt: () => null, safetyFactor: requiredSafetyFactor(null), stated: statedNeeds(document, null),
    facesOf: () => ({ faces: [], known: { keys: new Set() }, solid: null }), solvedRun: () => undefined, parts: [], partChecks: new Map(), unchosen: 0, ...extra,
  });
}

/** The study solved once, at `factor`, when the bar was `solvedAt` mm deep. */
function solvedAs(solved: { document: CadDocument; study: StudyFaces }, factor: number | null) {
  const result = solverResult();
  result.summary.min_safety_factor = factor;
  return { fingerprint: fingerprintOf(solved.document, solved.study), result };
}

const option = (id: string, label: string, rejectedReason: string | null) => ({ id, label, material: null, process: null, valueMm: null, metrics: [], rejectedReason });
function decide<T extends CadDocument>(document: T, overrides: Partial<DecisionDraft> = {}): T {
  return recordDecision(document, {
    id: 'd4', kind: 'other', question: 'Which material for the upper arm?', instanceId: null, subject: document.name,
    parameter: null, options: [option('petg', 'Generic PETG', null), option('alu', 'Aluminum', 'Needs a machine shop.')], chosenId: 'petg',
    reason: 'Printable in a classroom and light enough for the motor.', requirements: [], references: [], inputs: null, metadata: {}, ...overrides,
  }, at);
}
const link = (check: string, title = check): DecisionEvidence => ({ id: `link:${check}`, kind: 'analysis', check, title, steps: [] });
const read = (document: CadDocument, checks: ChecksReport | null) => readEvidence(document, document.decisions![0], checks);

describe('a decision with no analysis behind it', () => {
  it('reads Chosen by you, not analyzed, never approved, while Payload, Reach and Cycle time are Not checked', () => {
    const requirement = (id: string, label: string, value: number, unit: string) => ({ id, label, value, unit, provenance: 'user-stated' as const });
    const brief: DesignBrief = { statement: 'A pick-and-place arm', templateId: null, requirements: [
      requirement('payload', 'Payload', 1, 'kg'), requirement('reach', 'Reach', 0.5, 'm'), requirement('cycle-time', 'Cycle time', 5, 's')] };
    const assembly = decide({ ...newAssembly('Arm'), brief }, {
      requirements: brief.requirements.map(item => ({ documentId: 'x', requirementId: item.id, label: item.label, value: `${item.value} ${item.unit}` })),
    });
    assembly.decisions![0].requirements.forEach(item => { item.documentId = assembly.id; });
    const checks = checksOf(assembly);
    expect(checks.needs.filter(need => ['payload', 'reach', 'cycle-time'].includes(need.id)).map(need => need.state)).toEqual(['not-checked', 'not-checked', 'not-checked']);

    const reading = read(assembly, checks);
    expect(reading.standing).toBe('not-analyzed');
    expect(standingLabels[reading.standing]).toBe('Chosen by you, not analyzed');
    expect(reading.sentence).not.toMatch(/approved/i);
    expect(reading.rows.map(row => [row.kind, row.state])).toEqual([['your-word', null]]);
    expect(reading.needs.map(need => [need.label, need.state])).toEqual([['Payload', 'not-checked'], ['Reach', 'not-checked'], ['Cycle time', 'not-checked']]);
  });

  it('stays that way while a linked study is defined but not solved', async () => {
    const { document, study, studyId } = await studied();
    const decided = decide(document, { evidence: [link(`study:${studyId}`)] });
    const checks = checksOf(decided, { facesOf: () => study });
    expect(checks.checks.find(item => item.id === `study:${studyId}`)!.state).toBe('not-checked');
    expect(read(decided, checks)).toMatchObject({ standing: 'not-analyzed' });
  });
});

describe('a decision that links a study', () => {
  it('reads Backed by analysis with the figure when the study passes and is current, and only then says approved', async () => {
    const solved = await studied();
    const decided = decide(solved.document, { evidence: [link(`study:${solved.studyId}`)] });
    const checks = checksOf(decided, { facesOf: () => solved.study, solvedRun: () => solvedAs(solved, 2.4) });
    const reading = read(decided, checks);
    expect(reading.standing).toBe('backed');
    expect(reading.sentence).toMatch(/^Approved for this use: .+ passes and is current\.$/);
    const [analysis] = reading.rows;
    expect(analysis).toMatchObject({ kind: 'analysis', state: 'pass' });
    expect(analysis.text).toContain('Safety factor 2.4 against the 2 required');
    expect(analysis.show).toEqual({ kind: 'study', instanceId: null });
  });

  it('turns Out of date when the part is resized after the solve, and reads Backed again when it is solved again', async () => {
    const solved = await studied();
    const run = solvedAs(solved, 2.4);
    const decided = decide(solved.document, { evidence: [link(`study:${solved.studyId}`)] });
    const [depth] = sweepParameters(decided);
    const resized = withParameter(decided, depth.featureId, depth.field, 20);
    const after = { study: await facesOf(resized as PartDocument) };
    // The study stays with the resized part; the old solve no longer matches it.
    const stale = checksOf(resized, { facesOf: () => after.study, solvedRun: () => run });
    const reading = read(resized, stale);
    expect(reading.rows[0].state).toBe('out-of-date');
    expect(reading.standing).toBe('out-of-date');
    expect(reading.sentence).toMatch(/worked out before the design changed/);
    expect(reading.sentence).not.toMatch(/approved/i);

    const again = checksOf(resized, { facesOf: () => after.study, solvedRun: () => solvedAs({ document: resized, study: after.study }, 2.4) });
    expect(read(resized, again).standing).toBe('backed');
  });

  it('reads Contradicted when the study fails, and the report says so under open items and in its Evidence column', async () => {
    const solved = await studied();
    const decided = decide(solved.document, { evidence: [link(`study:${solved.studyId}`)] });
    const checks = checksOf(decided, { facesOf: () => solved.study, solvedRun: () => solvedAs(solved, 1.38) });
    const reading = read(decided, checks);
    expect(reading.standing).toBe('contradicted');
    expect(reading.sentence).toMatch(/fails, which goes against this choice/);

    const report = buildReport(reportInput(decided, checks));
    const open = section(report, 'Open items and assumptions');
    expect(JSON.stringify(open)).toMatch(/D1 Which material for the upper arm\? is contradicted: .*fails/);
    expect(JSON.stringify(open)).toMatch(/stress under its study: fail/);
    const [table] = tables(section(report, 'Evidence behind the decisions'));
    expect(table.head).toEqual(['No.', 'Decision', 'Chosen', 'Standing', 'Evidence']);
    expect(table.rows[0].slice(3)).toEqual(['Contradicted', expect.stringMatching(/^Analysis result: .*stress under its study, Fail; Your word: Printable/)]);
  });

  it('is Partly backed when one linked analysis passes and another is not checked', async () => {
    const solved = await studied();
    const decided = decide(solved.document, { evidence: [link(`study:${solved.studyId}`), link('motor:none', 'Motor torque')] });
    const checks = checksOf(decided, { facesOf: () => solved.study, solvedRun: () => solvedAs(solved, 2.4) });
    const reading = read(decided, checks);
    expect(reading.standing).toBe('partly');
    expect(reading.rows.map(row => row.state)).toEqual(['pass', 'not-checked', null]);
    expect(reading.rows[1].text).toMatch(/no longer lists Motor torque/);
    expect(reading.sentence).not.toMatch(/approved/i);
  });

  it('is Partly backed, not Backed, while a requirement it serves is still Not checked', () => {
    const payload = { id: 'payload', label: 'Payload', value: 1, unit: 'kg', provenance: 'user-stated' as const };
    const assembly = { ...newAssembly('Arm'), brief: { statement: 'An arm', templateId: null, requirements: [payload] } };
    const served = [{ documentId: assembly.id, requirementId: 'payload', label: 'Payload', value: '1 kg' }];
    const decided = decide(assembly, { requirements: served, evidence: [link('weight:limit', 'Weight')] });
    const passing: ChecksReport = { ...checksOf(decided), checks: [{ id: 'weight:limit', title: 'Weight', state: 'pass', why: 'Under it.', show: { kind: 'design' }, needs: [], components: [], source: 'Test' }] };
    const reading = read(decided, passing);
    expect(reading.standing).toBe('partly');
    expect(reading.sentence).toMatch(/Payload it serves is not yet shown to hold/);
  });
});

describe('working the user did, and where a check cannot be read', () => {
  it('lists a hand calculation step by step and a rule of thumb as what they are, and neither backs the decision', () => {
    const calculation: DecisionEvidence = { id: 'h', kind: 'hand-calculation', check: null, title: 'Tip deflection of the arm', steps: ['I = b h^3 / 12 = 833 mm^4', 'd = F L^3 / (3 E I) = 0.2 mm'] };
    const rule: DecisionEvidence = { id: 'r', kind: 'rule-of-thumb', check: null, title: 'Keep walls at least 3 nozzle widths', steps: [] };
    const decided = decide(newPart('Arm'), { evidence: [calculation, rule] });
    const reading = read(decided, null);
    expect(reading.standing).toBe('not-analyzed');
    expect(reading.rows.map(row => row.kind)).toEqual(['hand-calculation', 'rule-of-thumb', 'your-word']);
    expect(reading.rows[0].steps).toEqual(calculation.steps);
    expect(evidenceLine(reading.rows)).toBe('Hand calculation: Tip deflection of the arm; Rule of thumb: Keep walls at least 3 nozzle widths; Your word: Printable in a classroom and light enough for the motor.');
  });

  it('shows the figures a decision worked out by hand as a hand calculation with their working', () => {
    const decided = decide(newPart('Arm'), {
      options: [{ ...option('petg', 'Generic PETG', null), metrics: [
        { key: 'mass', label: 'Mass', value: 25.4, unit: 'g', basis: 'estimate', method: 'Modeled volume 20000 mm³ × catalog density 1270 kg/m³.', source: null },
        { key: 'yield', label: 'Yield strength', value: 50, unit: 'MPa', basis: 'estimate', method: 'Typical value from the built-in material catalog.', source: null }] },
      option('alu', 'Aluminum', 'Needs a machine shop.')],
    });
    const rows = read(decided, null).rows;
    expect(rows.map(row => row.id)).toEqual(['figure:mass', 'word']);
    expect(rows[0]).toMatchObject({ kind: 'hand-calculation', derived: true, steps: ['Modeled volume 20000 mm³ × catalog density 1270 kg/m³.'] });
  });

  it('says a link cannot be read from another document, and does not count it as passing', async () => {
    const solved = await studied();
    const decided = decide(solved.document, { evidence: [link(`study:${solved.studyId}`)] });
    const elsewhere = checksOf(newAssembly('Other'));
    const reading = read(decided, elsewhere);
    expect(reading.rows[0]).toMatchObject({ state: null });
    expect(reading.rows[0].text).toMatch(/is judged in Bar\. Open it to read this/);
    expect(reading.standing).toBe('not-analyzed');
  });

  it('carries the stop row\u2019s caution, so a linked stop check reads "Pass - read first" and not a bare Pass', () => {
    const arm = decide(wireTheArm(placedArm()), { evidence: [link('stop-present', 'Stop in the motor power path (advisory)')] });
    const reading = read(arm, checksOf(arm));
    expect(reading.rows[0]).toMatchObject({ state: 'pass', caution: expect.stringMatching(/^Releasing the stop can bring motor power back on its own/) });
    expect(evidenceLine(reading.rows)).toMatch(/^Analysis result: Stop in the motor power path \(advisory\), Pass - read first; /);

    const markdown = toMarkdown(buildReport(reportInput(arm, checksOf(arm))));
    expect(markdown).toMatch(/\| Stop in the motor power path \(advisory\) \| Pass - read first \|/);
    expect(markdown).toContain('Stop in the motor power path (advisory), Pass - read first. Releasing the stop');
  });

  it('offers only checks whose identity survives editing the design', () => {
    const entry = (id: string) => ({ id, title: id, state: 'pass' as const, why: '', show: { kind: 'design' as const }, needs: [], components: [], source: '' });
    expect(['study:a', 'motor:b', 'joint:c', 'weight:limit', 'fit:run', 'rating:x'].every(id => linkableCheck(entry(id)))).toBe(true);
    expect(['process:v1', 'fit:v1', 'fit:overlap:a:b', 'download:p:stl', 'rating:none', 'fit:unchecked', 'x:error'].some(id => linkableCheck(entry(id)))).toBe(false);
  });
});

function reportInput(document: CadDocument, checks: ChecksReport, units = METRIC): ReportInput {
  return {
    project: 'Arm', purpose: '', accepted: [], standards: [], documents: [document], date: '2026-12-17', units, checks,
    facesOf: () => ({ faces: [], known: { building: true } }),
  };
}
function section(report: ReturnType<typeof buildReport>, title: string): Block[] {
  const start = report.blocks.findIndex(block => block.kind === 'heading' && block.level === 2 && block.text === title);
  expect(start, title).toBeGreaterThanOrEqual(0);
  const end = report.blocks.findIndex((block, index) => index > start && block.kind === 'heading' && block.level === 2);
  return report.blocks.slice(start + 1, end < 0 ? undefined : end);
}
const tables = (blocks: Block[]) => blocks.filter(block => block.kind === 'table');

describe('the report and its Markdown', () => {
  it('carry an Evidence column, with the working of a hand calculation, and say approved only for a backed decision', async () => {
    const solved = await studied();
    const calculation: DecisionEvidence = { id: 'h', kind: 'hand-calculation', check: null, title: 'Tip deflection', steps: ['d = F L^3 / (3 E I) = 0.2 mm'] };
    const withEvidence = (evidence: DecisionEvidence[]) => decide(solved.document, { evidence });
    const backedDocument = withEvidence([link(`study:${solved.studyId}`), calculation]);
    const passing = checksOf(backedDocument, { facesOf: () => solved.study, solvedRun: () => solvedAs(solved, 2.4) });

    const backed = toMarkdown(buildReport(reportInput(backedDocument, passing)));
    expect(backed).toContain('## Evidence behind the decisions');
    expect(backed).toContain('| No. | Decision | Chosen | Standing | Evidence |');
    expect(backed).toMatch(/Backed by analysis \| Analysis result: .*stress under its study, Pass; Hand calculation: Tip deflection; Your word:/);
    expect(backed).toContain('Step 1: d = F L^3 / (3 E I) = 0.2 mm');
    expect(backed.match(/approved for this use/gi)).toHaveLength(1);
    // The figure stays labelled and its working stays shown.
    expect(backed).toContain('Safety factor 2.4 against the 2 required');

    for (const unbacked of [
      toMarkdown(buildReport(reportInput(withEvidence([]), checksOf(withEvidence([]))))),
      toMarkdown(buildReport(reportInput(backedDocument, checksOf(backedDocument, { facesOf: () => solved.study })))),
      toMarkdown(buildReport(reportInput(backedDocument, checksOf(backedDocument, { facesOf: () => solved.study, solvedRun: () => solvedAs(solved, 1.1) })))),
    ]) expect(unbacked).not.toMatch(/approved/i);
    expect(toMarkdown(buildReport(reportInput(withEvidence([]), checksOf(withEvidence([])))))).toMatch(/Chosen by you, not analyzed \| Your word: Printable/);
  });

  it('read the same in US customary units', async () => {
    const solved = await studied();
    const decided = decide(solved.document, { evidence: [link(`study:${solved.studyId}`)] });
    const checks = checksOf(decided, { facesOf: () => solved.study, solvedRun: () => solvedAs(solved, 2.4) }, US_CUSTOMARY);
    const markdown = toMarkdown(buildReport(reportInput(decided, checks, US_CUSTOMARY)));
    expect(markdown).toMatch(/Backed by analysis/);
    expect(markdown).toMatch(/Peak stress [\d,.]+ (psi|ksi)/);
  });
});

describe('the saved document', () => {
  it('keeps the evidence through a save and an open, and refuses an analysis with no check or a hand calculation with no steps', () => {
    const calculation: DecisionEvidence = { id: 'h', kind: 'hand-calculation', check: null, title: 'Tip deflection', steps: ['d = 0.2 mm'] };
    const decided = decide(newPart('Arm'), { evidence: [link('study:s1', 'Arm: stress under its study'), calculation] });
    const reopened = openDocument(JSON.parse(JSON.stringify(saveDocument(decided))));
    expect(reopened.document.decisions![0].evidence).toEqual(decided.decisions![0].evidence);
    for (const broken of [{ ...link('study:s1'), check: null }, { ...calculation, steps: [] }, { ...calculation, kind: 'rule-of-thumb' as const }]) {
      expect(() => openDocument(JSON.parse(JSON.stringify(saveDocument({ ...decided, decisions: [{ ...decided.decisions![0], evidence: [broken] }] }))))).toThrow();
    }
  });

  it('opens a decision with no evidence, and records none when nothing is linked', () => {
    const decided = decide(newPart('Arm'), { evidence: [] });
    expect(decided.decisions![0]).not.toHaveProperty('evidence');
    expect(openDocument(JSON.parse(JSON.stringify(saveDocument(decided)))).document.decisions).toHaveLength(1);
  });
});
