/* The design-rationale report of one project, as plain blocks of content. The screen,
 * the printed PDF and the Markdown file are all drawn from the same blocks, so they
 * cannot say different things. A decision's figures are the ones it recorded, the
 * screening checks are worked out by the same function the Analyses panel shows, and
 * solver results are the ones made this session. */
import { trustLabels } from '../analysis/registry';
import { analyzeDesign, type DesignAnalyses } from '../analysis/run';
import { requirementText } from '../intent/brief';
import { supplyOf } from '../library/motorTorque';
import { asLoaded } from '../library/shearPlanes';
import { billOfMaterials, isShaftPart } from '../library/bom';
import { componentSources } from '../library/standards';
import { keySourceId, ringSourceIdOf } from '../library/shaftStandards';
import { itemFor, sharedView, type LibraryView } from '../library/view';
import { checkSelection, checkText } from '../library/selection';
import { shortName, stateLabels } from '../references/links';
import { basisKinds } from '../fabrication/basisKinds';
import { segmentKeys, segmentNames } from '../fabrication/label';
import { lookupRows } from '../fabrication/lookup';
import { basisLabels, chosenOption, decisionsOf, metricText, outdated } from '../precision/decisions';
import { evidenceKindLabels, evidenceLine, figureNotes, readEvidence, standingLabels, type Reading } from '../precision/evidence';
import type { Rebuilt } from '../precision/partSolid';
import {
  isBought, isPrintSetup, resolvePart, type AssemblyDocument, type CadDocument, type CitedReference, type Decision, type MachineProfile, type PartDocument, type PrintSetup,
  type Provenance, type Study,
} from '../precision/documents';
import { solidToCheck } from '../precision/findings';
import { onePieceNeed, shopsThatTake, sizeOptions } from '../print/oversize';
import { boxText, excessText, isPrinter, partSize, statusText } from '../print/printerFit';
import type { Shop } from '../shops/schema';
import { faceKey } from '../kernel/references';
import { WORN_NOTE, wornIn } from '../measure/worn';
import type { SolveResult } from '../solver/api';
import { directionText } from '../precision/printing';
import { METRIC, type Units } from '../units/units';
import { caveats, convergenceText, fieldUnit, heldEdgeText, heldFaceText, safetyText } from '../solver/field';
import { prepareStudy } from '../solver/spec';
import {
  checkStudy, mateLabel, studiesOf, studyProvenanceLabels, subjectOf, targetOf, vectorText, type KnownFaces,
} from '../precision/studies';
import type { KernelFace, KernelSolid } from '../kernel/types';
import type { Labelled } from '../precision/topologyLabels';
import { figuresText, stateLabels as checkStateLabels, tagLabel, type ChecksReport } from '../checks/types';

export type Cell = string | { text: string; href: string };
export type Block =
  | { kind: 'heading'; level: 2 | 3 | 4; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: Cell[] }
  /** `whole` is a column whose words are codes, which must not break across lines. */
  | { kind: 'table'; caption: string; head: string[]; rows: Cell[][]; whole?: number };
export interface Report { title: string; blocks: Block[] }

export interface ReportInput {
  project: string;
  purpose: string;
  /** What the user accepted for the project, in words. */
  accepted: string[];
  /** Standards accepted for the project, whether or not a requirement cites them. */
  standards: CitedReference[];
  documents: CadDocument[];
  /** ISO date the report was made. */
  date: string;
  facesOf: (part: PartDocument) => { faces: Labelled<KernelFace>[]; known: KnownFaces; solid?: KernelSolid | null };
  /** The solve made of a study this session, if any. It is reported only while the study still matches it. */
  solvedRun?: (documentId: string, studyId: string) => SolvedRun | undefined;
  /** The libraries as this project sees them: its pinned versions first. */
  library?: LibraryView;
  /** The kernel's rebuild of a part, for weighing parts with cuts and blends. */
  rebuilt?: Rebuilt;
  /** The user's own machine profiles: the printers parts are checked against. */
  printers?: MachineProfile[];
  /** The shop directory, once read, for who else could make a part too large to print. */
  shops?: Shop[] | null;
  /** The project's unit system: every figure in the report is shown in it. Metric unless said. */
  units?: Units;
  /** What the Checks panel says of the open design, so the report carries the same states. */
  checks?: ChecksReport;
  /** The Learning switch: analysis is never asked for, anything not analyzed stays labelled, and figures keep their working. */
  learning?: boolean;
}

export interface SolvedRun { fingerprint: string; result: SolveResult; notes: string[] }

const sources: Record<Provenance, string> = { 'user-stated': 'You said', inferred: 'Inferred', defaulted: 'Assumed' };

/** A part decided about or studied: a part document, or a component of a design. */
interface Subject { document: CadDocument; instanceId: string | null; part: PartDocument | undefined; name: string }

interface Numbered extends Subject { ref: string; decision: Decision; reading: Reading }

function subjectFor(document: CadDocument, instanceId: string | null, recorded: string): Subject {
  const found = subjectOf(document, instanceId);
  const name = instanceId === null ? document.name : `${found?.name ?? recorded} in ${document.name}`;
  return { document, instanceId, part: found?.part, name };
}

/** Part documents, and the pinned parts of designs that have no document of their own here. */
function withPinned(documents: CadDocument[]): CadDocument[] {
  const seen = new Set(documents.map(document => document.id));
  const pinned = documents.flatMap(document => document.kind === 'assembly' ? document.parts : []).filter(part => {
    if (seen.has(part.id)) return false;
    seen.add(part.id);
    return true;
  });
  return [...documents, ...pinned];
}

export function buildReport({ units = METRIC, ...input }: ReportInput): Report {
  const report = reportOf(input, units);
  if (units.system === 'metric') return report;
  // Sentences are written in metric, here and in the modules that feed them; the figures in them follow the project.
  const cell = (item: Cell): Cell => typeof item === 'string' ? units.prose(item) : { ...item, text: units.prose(item.text) };
  return { title: units.prose(report.title), blocks: report.blocks.map((block): Block => block.kind === 'heading' || block.kind === 'paragraph' ? { ...block, text: units.prose(block.text) }
    : block.kind === 'list' ? { ...block, items: block.items.map(cell) }
      : { ...block, caption: units.prose(block.caption), head: block.head.map(units.prose), rows: block.rows.map(row => row.map(cell)) }) };
}

function reportOf({ project, purpose, accepted, standards, documents, date, facesOf, solvedRun, library = sharedView, rebuilt, printers = [], shops = null, checks, learning = false }: Omit<ReportInput, 'units'>, units: Units): Report {
  const blocks: Block[] = [];
  const heading = (level: 2 | 3 | 4, text: string) => blocks.push({ kind: 'heading', level, text });
  const text = (value: string) => blocks.push({ kind: 'paragraph', text: value });
  const list = (items: Cell[]) => { if (items.length) blocks.push({ kind: 'list', items }); };
  const table = (caption: string, head: string[], rows: Cell[][], empty: string, whole?: number) => {
    if (rows.length) blocks.push({ kind: 'table', caption, head, rows, whole });
    else text(empty);
  };

  const all = withPinned([...documents].sort((a, b) => a.name.localeCompare(b.name)));
  const designs = all.filter((document): document is AssemblyDocument => document.kind === 'assembly');
  const decisions: Numbered[] = all.flatMap(document => decisionsOf(document).map(decision => ({ document, decision })))
    .map(({ document, decision }, index) => ({
      ref: `D${index + 1}`, decision, reading: readEvidence(document, decision, checks), ...subjectFor(document, decision.instanceId, decision.subject),
    }));

  const requirements = designs.flatMap(design => (design.brief?.requirements ?? []).map(requirement => ({ design, requirement })))
    .map((entry, index) => ({ ...entry, ref: `R${index + 1}` }));
  const requirementRef = (documentId: string, requirementId: string) =>
    requirements.find(entry => entry.design.id === documentId && entry.requirement.id === requirementId)?.ref;
  const serving = (documentId: string, requirementId: string) => decisions.filter(({ decision }) =>
    decision.requirements.some(item => item.documentId === documentId && item.requirementId === requirementId));

  const studied = all.flatMap(document => studiesOf(document).map(study => {
    const subject = subjectFor(document, study.instanceId, study.name);
    const built: ReturnType<ReportInput['facesOf']> = subject.part ? facesOf(subject.part) : { faces: [], known: { building: true } };
    const run = solvedRun?.(document.id, study.id);
    const prepared = run && prepareStudy(document, study, { ...built, solid: built.solid ?? null });
    const current = prepared && 'spec' in prepared && prepared.spec.fingerprint === run.fingerprint;
    return { subject, study, faces: built.faces, check: checkStudy(document, study, built.known), run: current ? run : null, outOfDate: Boolean(run) && !current };
  }));

  const hasResult = studied.some(item => item.run)
    || decisions.some(({ decision }) => decision.options.some(option => option.metrics.some(metric => metric.basis === 'result')));

  const worn = documents.filter(wornIn(documents)).map(document => document.name).sort((a, b) => a.localeCompare(b));
  if (worn.length) {
    text(WORN_NOTE);
    text(`This applies to: ${worn.join(', ')}.`);
  }
  heading(2, 'About this report');
  text(`Project: ${project}. Made on ${date}.${purpose ? ` Purpose: ${purpose}` : ''}`);
  list(accepted);
  text(`Every figure is labeled. A Result came from a solver run; an Estimate did not, and that includes catalog material values and hand calculations. ${
    hasResult ? '' : 'No solver has run for any decision here, so this report contains no analysis results. '}It does not certify that anything is safe or compliant.`);
  if (learning) text('Learning is on. Analysis is not required: a choice nobody analyzed is labelled not analyzed, and every figure shows how it was worked out.');

  const analyzed: { design: AssemblyDocument; analyses: DesignAnalyses }[] = designs.flatMap(design => {
    const analyses = analyzeDesign(design, rebuilt, library);
    return analyses ? [{ design, analyses }] : [];
  });
  /** What screening says of one requirement, or nothing where no check reads it. */
  const screenedFor = (documentId: string, requirementId: string) => analyzed.find(item => item.design.id === documentId)?.analyses.checks
    .filter(check => check.analysis.requirements[0] === requirementId)
    .map(check => `${check.analysis.label.toLowerCase()} screening: ${check.verdictLabel.toLowerCase()}`)[0];

  // Requirement coverage
  heading(2, 'Requirement coverage');
  const coverage = requirements.map(({ design, requirement, ref }) => {
    const made = serving(design.id, requirement.id);
    const links = (design.referenceLinks ?? []).filter(link => link.requirementId === requirement.id);
    const parts = design.nodes.filter(node => node.kind === 'part' && node.origin?.requirementIds.includes(requirement.id)).map(node => node.name);
    const judged = links.filter(link => link.state !== 'not-checked');
    const addressed = made.length ? 'Decision recorded' : judged.length ? 'Reference judged, no decision' : null;
    const screened = screenedFor(design.id, requirement.id);
    return [
      ref, design.name, requirement.label, requirementText(requirement), sources[requirement.provenance],
      parts.join(', ') || 'None named', made.map(item => item.ref).join(', ') || 'None',
      links.map(link => `${shortName(link.reference)}: ${stateLabels[link.state]}`).join('; ') || 'None',
      [addressed ?? (screened ? 'No decision' : 'Not addressed'), screened].filter(Boolean).join('; '),
    ];
  });
  table('Requirements and what addresses them', ['No.', 'Design', 'Requirement', 'Value', 'Source', 'Parts it bears on', 'Decisions', 'References', 'Coverage'],
    coverage, 'No requirements are recorded. Start a design from “What are you building?” to record them.');

  // Analyses, only for designs whose sort has a registry.
  if (analyzed.length) {
    heading(2, 'Analyses and how far to trust them');
    text('Analytic screening is a hand calculation on stated figures: an estimate, never a simulation. “Within reach” only means a best case does not rule a target out. Unsupported means nothing was computed.');
  }
  for (const { design, analyses } of analyzed) {
    heading(3, design.name);
    table(`Screening checks of ${design.name}`, ['Check', 'Trust', 'Result', 'Target', 'Verdict', 'Notes'],
      analyses.checks.map(check => [
        check.analysis.label, trustLabels[check.analysis.trust], check.headline, check.target ?? 'Not recorded', check.verdictLabel,
        check.facts.join(' '),
      ]), 'No screening check applies.');
    if (analyses.checks.length) text('How each check was worked out.');
    list(analyses.checks.filter(check => check.method).map(check => `${check.analysis.label}: ${check.method}`));
    table(`Figures the checks of ${design.name} use`, ['Figure', 'Value', 'Source', 'Why'], analyses.inputs.map(input => [
      input.label, input.value === null ? 'Not given' : `${input.value}${input.unit ? ` ${input.unit}` : ''}`, input.source, input.reason || input.why,
    ]), 'No figures.');
    table(`Not analyzed for ${design.name}`, ['Analysis', 'Trust', 'Why', 'Regulations and standards to check'], [
      ...analyses.unsupported.map(analysis => [analysis.label, trustLabels[analysis.trust], analysis.why!,
        analysis.references.map(entry => entry.identifier).join(', ') || 'None listed']),
      ...analyses.elsewhere.map(analysis => [analysis.label, trustLabels[analysis.trust], analysis.where!,
        analysis.references.map(entry => entry.identifier).join(', ') || 'None listed']),
    ], 'Every listed analysis is screened.');
    const listed = [...new Map([...analyses.checks.map(check => check.analysis), ...analyses.unsupported]
      .flatMap(analysis => analysis.references).map(entry => [entry.id, entry])).values()];
    if (listed.length) {
      text('Official sources. Listing one is a pointer to check, not a finding that it applies or is met.');
      list(listed.map(entry => citation(`${entry.identifier}: ${entry.title}`, entry.url)));
    }
  }

  // Decisions
  heading(2, 'Decisions and options considered');
  if (!decisions.length) text('No decisions have been recorded yet. Open a part or select a component, choose Decisions, and record what you considered.');
  for (const { ref, decision, document, instanceId, part, name, reading } of decisions) {
    const chosen = chosenOption(decision);
    const last = decision.history[decision.history.length - 1];
    heading(3, `${ref}. ${decision.question}`);
    const recorded = decision.author === 'user' ? 'Recorded by you' : decision.kind === 'fabrication' ? 'Recommended by MechaFlow and accepted by you, recorded' : 'Recorded by automation';
    text(`Subject: ${name}. Chosen: ${chosen.label}. ${recorded} on ${last.at.slice(0, 10)}.`);
    heading(4, `Options considered for ${ref}`);
    const columns = [...new Map(decision.options.flatMap(option => option.metrics).map(metric => [metric.key, metric.label])).entries()];
    blocks.push({
      kind: 'table', caption: `Options considered for ${ref}`,
      head: ['Option', ...columns.map(([, label]) => label), 'Outcome'],
      rows: decision.options.map(option => [
        option.label,
        ...columns.map(([key]) => {
          const metric = option.metrics.find(item => item.key === key);
          if (!metric || metric.value === null) return 'Not estimated';
          return `${metricText(metric)} (${basisLabels[metric.basis]}${metric.source ? `: ${metric.source}` : ''})`;
        }),
        option.id === chosen.id ? 'Chosen' : `Rejected: ${option.rejectedReason}`,
      ]),
    });
    text(`Why: ${decision.reason}`);
    text(`Standing: ${standingLabels[reading.standing]}. ${reading.sentence}`);
    list(reading.rows.filter(row => row.kind !== 'your-word').flatMap(row => [
      `${evidenceKindLabels[row.kind]}: ${row.kind === 'analysis' ? `${row.title}, ${row.state ? tagLabel(row.state, row.caution) : 'not read here'}. ${row.text}` : row.title}${row.derived ? ' (worked out from the figures above)' : ''}`,
      ...row.steps.map((step, index) => `Step ${index + 1}: ${step}`),
    ]));
    list(reading.needs.map(need => `It serves ${need.label} (${need.stated}), which reads ${checkStateLabels[need.state]} in the Checks section.`));
    if (decision.basis) {
      text('Based on:');
      list(decision.basis.map(item => {
        const words = `${basisKinds[item.kind]}: ${item.text}`;
        return item.source ? citation(`${words} (${item.source.title})`, item.source.url) : words;
      }));
    }
    const serves = decision.requirements.map(item => {
      const number = requirementRef(item.documentId, item.requirementId);
      return `Serves ${number ? `${number}, ` : ''}${item.label}: ${item.value}`;
    });
    list([
      ...serves,
      ...decision.references.map(reference => citation(`Relies on ${shortName(reference)}${reference.edition ? ` (${reference.edition})` : ''}${shortName(reference) === reference.title ? '' : `: ${reference.title}`}`, reference.url)),
      ...(serves.length || decision.references.length ? [] : ['Linked to no requirement or reference.']),
    ]);
    const methods = figureNotes(decision.options);
    if (methods.length) {
      text('How each figure was worked out, and what kind of source it is:');
      list(methods);
    }
    if (decision.history.length > 1) {
      text('History:');
      list(decision.history.map(event => `${event.at.slice(0, 10)}, ${event.author === 'user' ? 'you' : 'automation'} chose ${event.chosen}: ${event.reason}`));
    }
    list(staleness(document, decision, instanceId, part).map(note => `Check this record: ${note}`));
  }

  if (decisions.length) {
    heading(2, 'Evidence behind the decisions');
    text('A decision reads Backed by analysis only while a check or study it links to passes and is current. Otherwise it reads Chosen by you, not analyzed, and says so. Analysis is never required: a hand calculation, a rule of thumb or your own word is listed as what it is.');
    table('Decisions and the evidence each rests on', ['No.', 'Decision', 'Chosen', 'Standing', 'Evidence'],
      decisions.map(({ ref, decision, reading }) => [ref, decision.question, chosenOption(decision).label, standingLabels[reading.standing], evidenceLine(reading.rows)]), '');
  }

  heading(2, 'Rejected alternatives');
  table('Rejected alternatives', ['Decision', 'Option', 'Why not'], decisions.flatMap(({ ref, decision }) => decision.options
    .filter(option => option.id !== decision.chosenId).map(option => [`${ref}. ${decision.question}`, option.label, option.rejectedReason!])),
  'Nothing has been rejected yet.');

  // Fabrication
  heading(2, 'How custom parts are made');
  const made = lookupRows(all);
  if (made.length) {
    text(`A process label reads ${segmentKeys.map(key => segmentNames[key].toLowerCase()).join(' - ')}. X marks what nobody has decided; suggestions that were not accepted are left out.`);
  }
  table('Process labels of custom parts', ['Part', 'Label', ...segmentKeys.map(key => segmentNames[key]), 'Decision records'], made.map(row => [
    row.part.name, row.code,
    ...row.segments.map(segment => segment.state === 'decided' ? segment.name : 'Not decided'),
    decisions.filter(item => item.decision.kind === 'fabrication' && item.part?.id === row.part.id).map(item => item.ref).join(', ') || 'None',
  ]), 'There are no custom parts.', 1);

  // Printer size
  const tooLarge: string[] = [];
  const toSize = all.filter((document): document is PartDocument => document.kind === 'part' && Boolean(document.body)
    && document.source.kind === 'custom' && isPrintSetup(document.manufacturing));
  if (toSize.length) {
    heading(2, 'Printer size');
    const mine = printers.filter(isPrinter);
    text(mine.length
      ? `Printers you have: ${mine.map(item => `${item.name} (${item.limits.buildVolumeMm ? boxText(item.limits.buildVolumeMm.value) : 'build volume not stated'})`).join('; ')}. A part with no printer chosen is checked against the one of its process that takes it best.`
      : 'You have not recorded a printer of your own, so each part is checked against the printer in its setup, or an assumed common size.');
    const oversize: { part: PartDocument; options: ReturnType<typeof sizeOptions> }[] = [];
    const rows = toSize.map((part): Cell[] => {
      const solid = solidToCheck(part, rebuilt ?? (() => null));
      const size = 'mesh' in solid ? partSize(part, solid.mesh, mine) : null;
      const check = size?.check;
      if (!('mesh' in solid) || !size || !check) return [part.name, 'Unknown', 'None', 'Not checked: its solid or a build volume is not available.', ''];
      const setup = part.manufacturing as PrintSetup;
      if (check.status === 'no') {
        const need = onePieceNeed(part, all, used => { const built = facesOf(used); return { ...built, solid: built.solid ?? null }; },
          (documentId, study) => solvedRun?.(documentId, study.id));
        const options = sizeOptions({
          check, need, printers: size.printers.filter(item => item.check && item.check.status !== 'no' && item.printer.id !== size.printer.id).map(item => item.printer),
          shops: shops ? { total: shops.length, fitting: shopsThatTake(shops, solid.mesh, setup.buildDirection) } : null,
        });
        oversize.push({ part, options });
        tooLarge.push(`${part.name} does not fit ${size.printer.name}: ${check.excess.map(excessText).join('; ')}.`);
      }
      const result = `${statusText(check)}${check.status === 'rotated' ? `: ${check.how}` : ''}`;
      return [part.name, boxText(check.sizeMm), `${size.printer.name}, ${boxText(check.volumeMm)}`, result, check.excess.map(excessText).join('; ') || 'Nothing'];
    });
    table('Printed parts against printer size', ['Part', 'Size', 'Checked against', 'Result', 'Exceeds'], rows, 'No part is set up to be printed.', 0);
    list(toSize.filter(part => part.onePiece).map(part => `${part.name} must be made in one piece${part.onePiece!.reason ? `: ${part.onePiece!.reason}` : '.'}`));
    for (const { part, options } of oversize) {
      heading(3, `What can be done about ${part.name}`);
      list(options.map(option => `${option.title}. ${option.detail}`));
    }
  }

  // Standards compliance
  heading(2, 'Standards compliance matrix');
  text('Each state is the author’s own judgement with its reason. MechaFlow does not verify compliance with any standard.');
  const citing = (entryId: string) => decisions.filter(({ decision }) => decision.references.some(item => item.entryId === entryId))
    .map(item => item.ref).join(', ') || 'None';
  const rows: Cell[][] = [];
  const linked = new Set<string>();
  for (const design of designs) {
    for (const link of design.referenceLinks ?? []) {
      linked.add(link.reference.entryId);
      rows.push([
        citation(shortName(link.reference), link.reference.url), link.reference.edition ?? 'Not stated',
        `${requirementRef(design.id, link.requirementId) ?? ''} ${design.brief?.requirements.find(item => item.id === link.requirementId)?.label ?? ''}`.trim(),
        design.name, stateLabels[link.state], link.reason || 'None given', citing(link.reference.entryId),
      ]);
    }
  }
  const unlinked = new Map([...standards, ...decisions.flatMap(({ decision }) => decision.references)]
    .filter(reference => !linked.has(reference.entryId)).map(reference => [reference.entryId, reference]));
  for (const reference of unlinked.values()) {
    rows.push([citation(shortName(reference), reference.url), reference.edition ?? 'Not stated', 'No requirement linked', 'Project', 'Not judged', 'None given', citing(reference.entryId)]);
  }
  table('Standards and references against requirements', ['Reference', 'Edition', 'Requirement', 'Design', 'State', 'Reason', 'Decisions'], rows,
    'No standards or references are linked. Link them from a requirement in the workspace.');

  // Studies
  heading(2, 'Studies');
  if (!studied.length) text('No study says yet what holds or loads any part.');
  for (const { subject, study, faces, check, run, outOfDate } of studied) {
    heading(3, `${study.name}: ${subject.name}`);
    const material = `Material: ${subject.part?.material?.name ?? 'Not set'}.`;
    text(run ? `${material} Solved: ${solveText(run.result, units)}`
      : check.state === 'defined' ? `${material} Defined, not solved: ${outOfDate
        ? 'the part or study changed after the last solve, so that result is left out.'
        : 'no solver has run, so there are no results.'}`
        : check.state === 'checking' ? 'Its faces have not been checked.'
          : `Unresolved: ${check.issues.join(' ')}`);
    const where = (record: Study['loads'][number] | Study['fixtures'][number]) => {
      const target = targetOf(record);
      if (!target) return 'Whole part';
      if (target.kind === 'mate') return mateLabel(subject.document, subject.instanceId, target.mateId) ?? 'A mate that is gone';
      return faces.find(face => face.key === faceKey(target.face))?.label ?? 'A face that could not be named';
    };
    table(`Fixtures and loads of ${study.name}`, ['Kind', 'Name', 'Size', 'Where', 'Source', 'Why'], [
      ...study.fixtures.map(record => ['Fixture', record.name, 'Held', where(record), studyProvenanceLabels[record.provenance], record.reason]),
      ...study.loads.map(record => ['Load', record.name, vectorText(record, units), where(record), studyProvenanceLabels[record.provenance], record.reason]),
    ], 'It has no fixtures or loads yet.');
    if (run) {
      table(`Solver results of ${study.name}`, ['Figure', 'Value', 'Label'], resultRows(run.result, units), 'No figures.');
      list(caveats(run.result, run.notes));
    }
  }

  // Standard parts
  heading(2, 'Standard parts and selection checks');
  const bought = designs.flatMap(design => billOfMaterials(design, library, rebuilt).lines.filter(line => line.kind === 'standard').map(line => {
    if (isShaftPart(line)) {
      const source = componentSources.find(item => item.id === (line.category === 'retaining-ring' ? ringSourceIdOf(line.designation.startsWith('DIN 472') ? 'din472' : 'din471') : keySourceId(line.designation.startsWith('ASME') ? 'asme-b17.1' : 'din6885')));
      return [design.name, String(line.quantity), line.name, line.designation, 'Judged with its shaft', 'See Checks', source ? { text: `${source.issuingBody}: ${source.title}`, href: source.url } : 'No source'];
    }
    const loaded = asLoaded(design, library, rebuilt), { supplyV } = supplyOf(design, library);
    const placed = design.instances.filter(instance => {
      const part = resolvePart(design, instance.reference);
      const item = itemFor(part, library);
      return item ? `${item.itemId}@${item.version}` === line.key : part.versionId === line.key;
    });
    const item = itemFor(resolvePart(design, placed[0].reference), library);
    const rated = item ? placed.map(instance => ({ demand: instance.demand, item: loaded(instance, item) })) : [];
    const checks = [...new Set(rated.flatMap(entry => checkSelection(entry.item, entry.demand, supplyV).checks.map(check => checkText(check, units))))];
    const stated = rated.filter(entry => entry.item.ratings.some(rating => rating.stated)).length;
    const source = item?.ratings[0] && library.source(item.ratings[0].sourceId);
    return [
      design.name, String(line.quantity), line.name, line.designation, line.check || 'Not checked', checks.join(' ') || 'No demand stated',
      stated && stated === rated.length ? 'Shear strength as you stated it'
        : source ? { text: `${source.issuingBody}: ${source.title}${stated ? `; for ${stated} of ${rated.length}, the shear strength you stated` : ''}`, href: source.url } : 'No rating source',
    ];
  }));
  table('Standard parts, their checks and where the ratings come from', ['Design', 'Qty', 'Part', 'Designation', 'Selection check', 'Demand against rating', 'Rating source'],
    bought, 'No standard parts are placed in any design.');

  // Checks
  if (checks) {
    heading(2, 'Checks');
    text(`${checks.documentName}: ${checks.toFix > 0 ? `${checks.toFix} to fix` : 'nothing to fix'}, ${checks.counts['not-checked']} not checked, ${checks.counts.pass} passing. A need that nothing checks is Not checked, never Pass.`);
    table('Needs and what judges them', ['Need', 'Stated', 'Source', 'State', 'Why', 'Suggested fix'],
      checks.needs.map(need => [need.label, need.stated, need.basis, checkStateLabels[need.state], need.why, need.fix ?? '']), 'No needs are stated.');
    table('Checks', ['Check', 'State', 'Why', 'Suggested fix', 'Source'],
      checks.checks.map(check => [check.title, tagLabel(check.state, check.caution), check.figures ? `${check.why} ${figuresText(check.figures)}` : check.why, check.fix ?? '', check.source]), 'No check applies yet.');
  }

  // Open items
  heading(2, 'Open items and assumptions');
  const open: string[] = [...tooLarge];
  for (const check of checks?.checks.filter(item => item.state === 'fail' || item.state === 'out-of-date') ?? []) {
    open.push(`${check.title}: ${checkStateLabels[check.state].toLowerCase()}. ${check.why}${check.figures ? ` ${figuresText(check.figures)}` : ''}`);
  }
  for (const { design, requirement, ref } of requirements) {
    if (requirement.provenance === 'defaulted') open.push(`${ref} ${requirement.label} of ${design.name} is assumed (${requirementText(requirement)}), not stated.`);
  }
  const addressed = requirements.filter(({ design, requirement }) => serving(design.id, requirement.id).length).length;
  if (requirements.length > addressed) open.push(`${requirements.length - addressed} of ${requirements.length} requirements have no recorded decision.`);
  for (const { design, analyses } of analyzed) {
    for (const check of analyses.checks.filter(item => item.verdict !== 'within')) {
      open.push(`${check.analysis.label} of ${design.name}: ${check.verdictLabel.toLowerCase()} (${check.headline.toLowerCase()}${check.target ? `, target ${check.target}` : ''}).`);
    }
    // Under Learning the table above says what is not analyzed; it is not a to-do list.
    if (analyses.unsupported.length && !learning) {
      open.push(`Not analyzed for ${design.name}: ${analyses.unsupported.map(item => item.label.toLowerCase()).join(', ')}. Nothing here says they are acceptable.`);
    }
  }
  for (const document of all) {
    if (document.kind !== 'part' || document.source.kind !== 'custom' || isBought(document) || !document.body) continue;
    const decided = decisions.some(item => item.decision.kind === 'material-process' && item.part?.id === document.id);
    if (!decided) open.push(`${document.name}: no material decision is recorded (${document.material?.name ?? 'no material set'}).`);
  }
  const unlabelled = made.filter(row => row.segments.some(segment => segment.state !== 'decided'));
  if (unlabelled.length) open.push(`How to make ${unlabelled.map(row => row.part.name).join(', ')} is not fully decided.`);
  for (const { subject, study } of studied) {
    const assumed = [...study.fixtures, ...study.loads].filter(record => record.provenance === 'defaulted' || record.provenance === 'estimated');
    if (assumed.length) open.push(`${study.name} (${subject.name}) rests on assumed or estimated values: ${assumed.map(record => record.name).join(', ')}.`);
  }
  for (const { subject, study, run } of studied) {
    if (run && run.result.summary.min_safety_factor !== null && run.result.summary.min_safety_factor < 1) {
      open.push(run.result.material.layers
        ? `${study.name} (${subject.name}): the solver’s stress is above the assumed strength of the printed material.`
        : `${study.name} (${subject.name}): the solver’s stress is above the material’s yield strength.`);
    }
    if (run?.result.summary.held_face?.possibly_optimistic) {
      open.push(`${study.name} (${subject.name}): the solver’s figures may be optimistic at the held face; check the bolt, clamp or glued joint there.`);
    }
    if (run && run.result.convergence.converged === false) {
      open.push(`${study.name} (${subject.name}): the solver’s figures have not settled between meshes and should not be relied on.`);
    }
  }
  for (const { ref, decision, document, instanceId, part, reading } of decisions) {
    if (staleness(document, decision, instanceId, part).length) open.push(`${ref} ${decision.question} no longer matches its part and should be checked.`);
    if (reading.standing === 'contradicted') open.push(`${ref} ${decision.question} is contradicted: ${reading.sentence}`);
    if (reading.standing === 'out-of-date') open.push(`${ref} ${decision.question} rests on analysis that is out of date: ${reading.sentence}`);
  }
  if (open.length) list(open);
  else text('Nothing is open in what has been recorded.');

  // Proposals the user decided on
  heading(2, 'Automated suggestions reviewed');
  table('Suggestions from automation and what you did with them', ['Document', 'Suggestion', 'Your decision', 'Why it was suggested'],
    all.flatMap(document => document.proposals.filter(proposal => proposal.status !== 'pending')
      .map(proposal => [document.name, proposal.title, proposal.status === 'accepted' ? 'Accepted' : 'Rejected', proposal.rationale.join(' ') || 'No reason recorded'])),
    'No automated suggestions have been decided.');

  return { title: `Design rationale - ${project}`, blocks };
}

/** What was run, in a sentence. */
function solveText({ analysis, solver, solver_version, mesher, mesher_version, mesh, material, solved_at }: SolveResult, units: Units): string {
  const { layers } = material;
  const modulus = `Young’s modulus ${units.text('stress', material.elastic_modulus_mpa)}`
    + (layers ? ` within a layer and ${units.text('stress', layers.across_modulus_mpa)} across, with ${layers.process} layers stacked toward ${directionText(layers.build_direction)}` : '');
  return `${analysis.toLowerCase()} analysis with ${solver} ${solver_version} on ${solved_at.slice(0, 10)}, on a ${mesh.density} ${mesher} ${mesher_version} mesh `
    + `of ${mesh.elements.toLocaleString('en-US')} elements. ${modulus}, Poisson ratio ${material.poisson_ratio}, `
    + `density ${units.text('density', material.density_kg_m3, { digits: 4 })} are ${layers ? 'catalog values and assumed print ratios' : 'catalog values'} (Estimate).`;
}

function resultRows(result: SolveResult, units: Units): Cell[][] {
  const { solver, solver_version, summary, material } = result;
  const label = `${basisLabels.result}: ${solver} ${solver_version}`;
  const edge = heldEdgeText(result, units);
  const face = heldFaceText(result, units);
  const where = summary.read_distance_mm === null ? '' : `, read ${units.text('length', summary.read_distance_mm)} or more from held edges`;
  const { levels, note } = result.convergence;
  const bySafety = summary.min_safety_factor !== null;
  const compared = note ?? `${bySafety ? 'Safety factor' : `Stress in ${fieldUnit('stress', units)}`} on meshes of ${levels.map(level => level.elements.toLocaleString('en-US')).join(', ')} elements: `
    + levels.map(level => bySafety ? safetyText(level.min_safety_factor!) : units.figure('stress', level.max_von_mises_mpa)).join(', ');
  return [
    ['Maximum von Mises stress', units.fixed('stress', summary.max_von_mises_mpa), label + where],
    ['Maximum displacement', units.fixed('length', summary.max_displacement_mm), label],
    summary.min_safety_factor === null
      ? ['Minimum safety factor', 'None', 'The material has no yield strength.']
      : ['Minimum safety factor', safetyText(summary.min_safety_factor), `${label}, against ${material.layers
        ? `assumed strengths of ${units.fixed('stress', material.layers.in_layer_strength_mpa!)} within a layer and ${units.fixed('stress', material.layers.across_strength_mpa!)} across layers; the lowest is ${summary.safety_across_layers ? 'across the layers' : 'within a layer'}`
        : `a catalog yield strength of ${units.fixed('stress', material.yield_strength_mpa!)}`} (Estimate)${where}`],
    ...edge ? [['Singularity at held edges', edge, `${label}. Rises as the mesh is refined; not a design figure.`]] : [],
    ...face ? [['Held face', face.optimistic ? 'Possibly optimistic' : 'Not estimated', face.text]] : [],
    ['Mesh convergence', convergenceText(result), compared],
  ];
}

/** A decision about a design as a whole has no part to drift from. */
function staleness(document: CadDocument, decision: Decision, instanceId: string | null, part: PartDocument | undefined): string[] {
  return outdated(document, decision, instanceId === null && document.kind === 'assembly' ? undefined : part);
}

function citation(label: string, url: string | null | undefined): Cell {
  return url ? { text: label, href: url } : label;
}

// Markdown

/** Text written by people, kept from turning into markup or HTML. */
const escape = (value: string): string => value.replace(/\s*[\r\n]+\s*/g, ' ').replace(/[\\`*_[\]<>|]/g, '\\$&');
const inline = (cell: Cell): string => typeof cell === 'string' ? escape(cell)
  : `[${escape(cell.text)}](<${cell.href.replace(/[<>]/g, encodeURIComponent)}>)`;
const row = (cells: string[]) => `| ${cells.join(' | ')} |`;

export function toMarkdown({ title, blocks }: Report): string {
  const parts = blocks.map(block => {
    if (block.kind === 'heading') return `${'#'.repeat(block.level)} ${escape(block.text)}`;
    // A paragraph must not start a list or a heading of its own.
    if (block.kind === 'paragraph') return escape(block.text).replace(/^([#+-]|\d+(?=[.)]))/, '\\$1');
    if (block.kind === 'list') return block.items.map(item => `- ${inline(item)}`).join('\n');
    return [row(block.head.map(escape)), row(block.head.map(() => '---')), ...block.rows.map(cells => row(cells.map(inline)))].join('\n');
  });
  return [`# ${escape(title)}`, ...parts].join('\n\n') + '\n';
}
