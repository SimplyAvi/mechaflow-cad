/* What the Fabrication lookup lists: every custom part of the project with its label, what
 * each code stands for and why. A code nobody has accepted is marked as a suggestion, so
 * the label never looks more settled than it is. */

import { decisionsOf, outdated, projectDocuments } from '../precision/decisions';
import {
  isStandardPart, type CadDocument, type Decision, type DecisionBasis, type PartDocument,
} from '../precision/documents';
import { decodeLabel, encodeLabel, labelValues, segmentKeys, segmentNames, type LabelValues, type Segment, type SegmentKey } from './label';
import { isFabrication } from './propose';
import { factsFor, recommend, type Recommendation } from './recommend';

export const statusLabels = {
  decided: 'Decided', partly: 'Partly decided', suggested: 'Suggested only', waiting: 'Waiting for review',
  check: 'Check record', material: 'Needs material', analysis: 'Needs analysis', unadvised: 'No advice',
} as const;
export type Status = keyof typeof statusLabels;

export interface LookupSegment extends Segment {
  /** Accepted or set on the part, only suggested here, or neither. */
  state: 'decided' | 'suggested' | 'undecided';
  /** Why it is so, where anything says. */
  why: string;
  basis: DecisionBasis[];
}

export interface LookupRow {
  part: PartDocument;
  /** Designs that use the part. */
  designs: string[];
  /** The label as far as it is decided, which is what a drawing should carry. */
  code: string;
  /** The label with suggestions filled in where nothing is decided. */
  shown: string;
  segments: LookupSegment[];
  status: Status;
  /** Fabrication records that no longer describe the part. */
  stale: string[];
  problem?: string;
  needsAnalysis?: boolean;
}

/** Every custom part once: its own document, or else the copy a design pins. */
export function customParts(documents: CadDocument[]): PartDocument[] {
  const own = documents.filter(document => document.kind === 'part');
  const pinned = documents.flatMap(document => document.kind === 'assembly' ? document.parts : []);
  return (projectDocuments([...pinned].reverse(), own) as PartDocument[])
    .filter(part => !isStandardPart(part))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const designsUsing = (part: PartDocument, documents: CadDocument[]): string[] => documents.flatMap(document =>
  document.kind === 'assembly' && document.instances.some(item => item.reference.documentId === part.id) ? [document.name] : []);

function reasons(part: PartDocument, key: SegmentKey, value: string | undefined, suggestion: Recommendation | undefined): Pick<LookupSegment, 'why' | 'basis'> {
  if (key === 'material') {
    const record = decisionsOf(part).find(item => item.kind === 'material-process');
    return { why: record ? record.reason : value ? 'Set on the part. No decision records why.' : 'No material is set on the part.', basis: [] };
  }
  if (value === undefined) {
    return suggestion ? { why: suggestion.why, basis: suggestion.basis } : { why: 'Nothing has been chosen.', basis: [] };
  }
  const record = decisionsOf(part).find((item: Decision) => item.aspect === key && item.chosenId === value);
  return record ? { why: record.reason, basis: record.basis! } : { why: 'Set on the part. No decision records why.', basis: [] };
}

export function lookupRow(part: PartDocument, documents: CadDocument[]): LookupRow {
  const decided = labelValues(part);
  const advice = recommend(part, factsFor(part, documents));
  const suggestions = new Map<SegmentKey, Recommendation>([...advice.processAdvice ? [advice.processAdvice] : [], ...advice.steps].map(item => [item.aspect, item]));
  const values: LabelValues = { ...Object.fromEntries([...suggestions].map(([key, item]) => [key, item.chosen])), ...decided };
  const shown = encodeLabel(values);
  const segments = decodeLabel(shown).map((segment): LookupSegment => ({
    ...segment,
    state: decided[segment.key] !== undefined ? 'decided' : values[segment.key] !== undefined ? 'suggested' : 'undecided',
    ...reasons(part, segment.key, decided[segment.key], suggestions.get(segment.key)),
  }));
  const stale = decisionsOf(part).filter(item => item.kind === 'fabrication')
    .flatMap(item => outdated(part, item, part).map(note => `${segmentNames[item.aspect!]}: ${note}`));
  const waiting = part.proposals.some(item => isFabrication(item) && item.status === 'pending');
  const status: Status = waiting ? 'waiting'
    : stale.length ? 'check'
      : segmentKeys.every(key => decided[key] !== undefined) ? 'decided'
        : segmentKeys.some(key => key !== 'material' && decided[key] !== undefined) ? 'partly'
          : !part.material ? 'material'
            : advice.needsAnalysis ? 'analysis' : advice.problem ? 'unadvised' : 'suggested';
  return { part, designs: designsUsing(part, documents), code: encodeLabel(decided), shown, segments, status, stale, problem: advice.problem, needsAnalysis: advice.needsAnalysis };
}

export const lookupRows = (documents: CadDocument[]): LookupRow[] => customParts(documents).map(part => lookupRow(part, documents));

export interface LookupFilter { query: string; process: string; status: Status | '' }

/** A search reads the part's name and designs, its label and what every code means. */
export function matches(row: LookupRow, { query, process, status }: LookupFilter): boolean {
  if (status && row.status !== status) return false;
  const formed = row.segments[0].id;
  if (process && formed !== process) return false;
  const text = [row.part.name, ...row.designs, row.code, row.shown, statusLabels[row.status], ...row.segments.flatMap(item => [item.name, item.why])]
    .join('\n').toLowerCase();
  return query.trim().toLowerCase().split(/\s+/).every(word => text.includes(word));
}

/** The meaning of a typed label, or nothing when the search is not one. */
export function readLabel(query: string): Segment[] | null {
  try {
    return decodeLabel(query);
  } catch {
    return null;
  }
}
