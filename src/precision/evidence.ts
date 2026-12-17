/* What a decision rests on, and what that adds up to. A decision always carries the user's
 * word (its reason). It may also name entries of the Checks panel, a study's included, and
 * carry hand calculations and rules of thumb. Only an analysis that passes now, and is not
 * old, backs a decision: "approved for this use" is said then and at no other time. The state
 * of an analysis is read from the Checks entry each time, never stored, so changing the part
 * turns it Out of date by itself. See docs/decision-evidence.md. */
import { needIdOf } from '../checks/needs';
import { tagLabel, type CheckEntry, type CheckState, type ChecksReport, type ShowTarget } from '../checks/types';
import { chosenOption } from './decisions';
import type { CadDocument, Decision, DecisionEvidence, DecisionMetric, EvidenceKind } from './documents';

/** The ladder a learner climbs: what was calculated, what was only a rule, and what was only said. */
export const evidenceKindLabels: Record<EvidenceKind, string> = {
  analysis: 'Analysis result', 'hand-calculation': 'Hand calculation', 'rule-of-thumb': 'Rule of thumb', 'your-word': 'Your word',
};

export type Standing = 'backed' | 'partly' | 'not-analyzed' | 'out-of-date' | 'contradicted';
export const standingLabels: Record<Standing, string> = {
  backed: 'Backed by analysis', partly: 'Partly backed', 'not-analyzed': 'Chosen by you, not analyzed', 'out-of-date': 'Out of date', contradicted: 'Contradicted',
};

export interface EvidenceRow {
  id: string;
  kind: EvidenceKind;
  title: string;
  /** An analysis's state now, or null for the other kinds and for a check that cannot be read here. */
  state: CheckState | null;
  /** The caution an analysis's Pass carries, so it is not shown as a bare Pass. */
  caution?: string;
  /** The check's own words with its figures (its state is in `state`), what a calculation works out, or what the user said. */
  text: string;
  /** The working of a hand calculation, one step each. */
  steps: string[];
  /** The Checks entry an analysis is read from. */
  check: string | null;
  show: ShowTarget | null;
  /** Worked out from the decision rather than linked to it, so it cannot be unlinked. */
  derived: boolean;
}

export interface NeedRow { id: string; label: string; stated: string; state: CheckState }

export interface Reading {
  standing: Standing;
  /** One sentence, with the names of the checks it rests on. */
  sentence: string;
  rows: EvidenceRow[];
  /** What the requirements it serves read in the Checks panel, where they are judged there. */
  needs: NeedRow[];
}

/** Where a decision's analysis can be read: the entries of the open design's Checks panel,
 * when the decision is in the open document, and otherwise nowhere. */
function entriesFor(document: CadDocument, checks: ChecksReport | null | undefined): ReadonlyMap<string, CheckEntry> | null {
  return checks && checks.documentId === document.id ? new Map(checks.checks.map(entry => [entry.id, entry])) : null;
}

const listed = (names: string[]) => names.length > 2 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(' and ');
/** The figures that are worked out from the decision's chosen option by hand, as it recorded them. */
const calculated = new Set(['mass', 'deflection', 'stress', 'margin']);

/** A method written as sentences, one step each. A decimal point does not end a step. */
export const workingSteps = (method: string): string[] => method.split(/(?<=[.!?])\s+(?=[A-Z0-9(])/).map(step => step.trim()).filter(Boolean);

/** Where a figure of an option comes from, on the ladder a learner climbs, and its working step by step. A catalog value
 * is a typical figure looked up, so it sits at the rule of thumb: it was not calculated for this part. */
export interface FigureSource { kind: EvidenceKind; label: string; steps: string[] }
export function figureSource(metric: DecisionMetric): FigureSource {
  const kind: EvidenceKind = metric.basis === 'result' ? 'analysis' : calculated.has(metric.key) ? 'hand-calculation' : 'rule-of-thumb';
  return { kind, label: evidenceKindLabels[kind], steps: workingSteps(metric.method) };
}

function analysisRow(item: DecisionEvidence, document: CadDocument, entries: ReadonlyMap<string, CheckEntry> | null): EvidenceRow {
  const base = { id: item.id, kind: 'analysis' as const, steps: [], check: item.check, derived: false };
  if (!entries) {
    return { ...base, title: item.title, state: null, show: null, text: `${item.title} is judged in ${document.name}. Open it to read this.` };
  }
  const entry = entries.get(item.check!);
  if (!entry) {
    return { ...base, title: item.title, state: 'not-checked', show: null, text: `The Checks panel no longer lists ${item.title}, so nothing backs this now. Unlink it, or link what replaces it.` };
  }
  return { ...base, title: entry.title, state: entry.state, ...entry.caution ? { caution: entry.caution } : {}, show: entry.show, text: entry.why };
}

/** Every piece of evidence of a decision, strongest first, and what it adds up to. */
export function readEvidence(document: CadDocument, decision: Decision, checks: ChecksReport | null | undefined): Reading {
  const entries = entriesFor(document, checks);
  const linked = decision.evidence ?? [];
  const analyses = linked.filter(item => item.kind === 'analysis').map(item => analysisRow(item, document, entries));
  const calculations: EvidenceRow[] = [
    ...linked.filter(item => item.kind === 'hand-calculation').map((item): EvidenceRow => ({
      id: item.id, kind: 'hand-calculation', title: item.title, state: null, text: item.title, steps: item.steps, check: null, show: null, derived: false,
    })),
    ...chosenOption(decision).metrics.filter(metric => calculated.has(metric.key) && metric.value !== null && metric.basis === 'estimate').map((metric): EvidenceRow => ({
      id: `figure:${metric.key}`, kind: 'hand-calculation', title: `${metric.label} of ${chosenOption(decision).label}`, state: null, text: `${metric.label} of ${chosenOption(decision).label}`,
      steps: workingSteps(metric.method), check: null, show: null, derived: true,
    })),
  ];
  const rules: EvidenceRow[] = linked.filter(item => item.kind === 'rule-of-thumb').map(item => ({
    id: item.id, kind: 'rule-of-thumb', title: item.title, state: null, text: item.title, steps: [], check: null, show: null, derived: false,
  }));
  const word: EvidenceRow = { id: 'word', kind: 'your-word', title: 'Your reason', state: null, text: decision.reason, steps: [], check: null, show: null, derived: true };
  const rows = [...analyses, ...calculations, ...rules, word];

  const needs: NeedRow[] = decision.requirements.flatMap(requirement => {
    const need = checks && checks.documentId === document.id ? checks.needs.find(item => item.id === needIdOf(requirement.requirementId)) : undefined;
    return need ? [{ id: need.id, label: need.label, stated: need.stated, state: need.state }] : [];
  });

  const read = analyses.filter(row => row.state !== null);
  const titles = (state: CheckState) => listed(read.filter(row => row.state === state).map(row => row.title));
  const count = (state: CheckState) => read.filter(row => row.state === state).length;
  const unserved = needs.filter(need => need.state !== 'pass');
  let standing: Standing;
  let sentence: string;
  if (count('fail')) {
    standing = 'contradicted';
    sentence = `${titles('fail')} ${count('fail') === 1 ? 'fails' : 'fail'}, which goes against this choice.`;
  } else if (count('pass') && !count('out-of-date') && !count('not-checked')) {
    // The one place the word is used: something linked passes now, and it is current.
    standing = unserved.length ? 'partly' : 'backed';
    sentence = unserved.length
      ? `${titles('pass')} ${count('pass') === 1 ? 'passes' : 'pass'}, but ${listed(unserved.map(need => need.label))} ${unserved.length === 1 ? 'it serves is' : 'it serves are'} not yet shown to hold.`
      : `Approved for this use: ${titles('pass')} ${count('pass') === 1 ? 'passes' : 'pass'} and ${count('pass') === 1 ? 'is' : 'are'} current.`;
  } else if (count('pass')) {
    standing = 'partly';
    sentence = `${titles('pass')} ${count('pass') === 1 ? 'passes' : 'pass'}; ${listed([...read.filter(row => row.state === 'out-of-date' || row.state === 'not-checked').map(row => row.title)])} ${count('out-of-date') + count('not-checked') === 1 ? 'does' : 'do'} not back it yet.`;
  } else if (count('out-of-date')) {
    standing = 'out-of-date';
    sentence = `${titles('out-of-date')} was worked out before the design changed, so it says nothing about the design now.`;
  } else {
    standing = 'not-analyzed';
    sentence = read.length
      ? `${titles('not-checked')} ${count('not-checked') === 1 ? 'is' : 'are'} not checked, so this rests on your word.`
      : analyses.length ? 'What it links to cannot be read here, so this rests on your word.' : 'Nothing linked has been analyzed, so this rests on your word.';
  }
  return { standing, sentence, rows, needs };
}

/** A decision's evidence in a line, for a table cell: each piece with its kind and, for an analysis, its state. */
export const evidenceLine = (rows: readonly EvidenceRow[]): string => rows.map(row => row.kind === 'analysis'
  ? `${evidenceKindLabels.analysis}: ${row.title}, ${row.state ? tagLabel(row.state, row.caution) : 'not read here'}`
  : `${evidenceKindLabels[row.kind]}: ${row.kind === 'your-word' ? row.text : row.title}`).join('; ');

/** Whether a check can be linked to a decision: it keeps its identity while the design is edited. */
export const linkableCheck = (entry: CheckEntry): boolean => !/^(process|download|rating:none|fit:unchecked)/.test(entry.id) && !entry.id.endsWith(':error')
  && !(entry.id.startsWith('fit:') && entry.id !== 'fit:run');

/** How an option's figures were obtained, each working once: the figure, the options that used it, the kind of source
 * it is and its steps. The decision's report lists these under its table. */
export function figureNotes(options: { label: string; metrics: DecisionMetric[] }[]): string[] {
  const notes = new Map<string, { figures: Set<string>; used: Set<string>; metric: DecisionMetric }>();
  for (const option of options) {
    for (const metric of option.metrics) {
      if (metric.value === null && !metric.method) continue;
      const note = notes.get(metric.method) ?? { figures: new Set<string>(), used: new Set<string>(), metric };
      notes.set(metric.method, note);
      note.figures.add(metric.label);
      note.used.add(option.label);
    }
  }
  return [...notes.values()].map(({ figures, used, metric }) => {
    const source = figureSource(metric);
    const steps = source.steps.map((step, index) => `Step ${index + 1}: ${step}`).join(' ');
    return `${[...figures].join(', ')}${used.size < options.length ? ` (${[...used].join('; ')})` : ''}, ${source.label.toLowerCase()}. ${steps}`;
  });
}
