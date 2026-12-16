/* Reads a typed (or later, spoken) statement and records requirements with their
 * provenance. Rule-based on purpose: it proposes, the user confirms. */
import type { DesignBrief, Provenance, Requirement } from '../precision/documents';
import { domains, fields, type DomainSpec, type FieldId, type KindSpec, type Quantity } from './templates';

export interface ReadValue extends Quantity { provenance: Exclude<Provenance, 'defaulted'> }

export interface Reading {
  domainId: string | null;
  /** Set only when the statement points at exactly one kind of the domain. */
  kindId: string | null;
  values: Partial<Record<FieldId, ReadValue>>;
}

const number = String.raw`(\d+(?:\.\d+)?)`;
const lengthUnits = 'mm|cm|millimet(?:er|re)s?|centimet(?:er|re)s?|meters?|metres?|m|inch(?:es)?|in|feet|ft';
const massUnits = 'kg|kilograms?|lbs?|pounds?';

const canonicalUnit = (unit: string): string => {
  const lower = unit.toLowerCase();
  if (/^(kg|kilo)/.test(lower)) return 'kg';
  if (/^(lb|pound)/.test(lower)) return 'lb';
  if (/^(mm|milli)/.test(lower)) return 'mm';
  if (/^(cm|centi)/.test(lower)) return 'cm';
  if (/^in/.test(lower)) return 'in';
  if (/^(ft|feet)/.test(lower)) return 'ft';
  if (/^n/.test(lower)) return 'N';
  if (/^s/.test(lower)) return 's';
  return 'm';
};

/** A number with its unit, next to one of the words, on either side. */
function near(text: string, words: string, units: string): ReadValue | undefined {
  const quantity = String.raw`${number}[ -]?(${units})\b`;
  const match = new RegExp(String.raw`\b(?:${words})\b[^\d.,;\n]{0,18}${quantity}`, 'i').exec(text)
    ?? new RegExp(String.raw`${quantity}[^\d.,;\n]{0,18}\b(?:${words})\b`, 'i').exec(text);
  return match ? { value: Number(match[1]), unit: canonicalUnit(match[2]), provenance: 'user-stated' } : undefined;
}

const numberWords = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

function readDigits(text: string): ReadValue | undefined {
  const counted = new RegExp(String.raw`\b(\d+|${numberWords.join('|')})[ -](?:jointed )?(fingers?|fingered|digits?|jaws?)\b`, 'i').exec(text);
  const thumb = /\bthumb\b/i.test(text);
  if (counted) {
    const count = Number(counted[1]) || numberWords.indexOf(counted[1].toLowerCase()) + 1;
    // "Four fingers and a thumb" is five digits, which is our sum rather than their number.
    const plusThumb = thumb && /^finger/i.test(counted[2]);
    return { value: count + (plusThumb ? 1 : 0), unit: null, provenance: plusThumb ? 'inferred' : 'user-stated' };
  }
  const named = new Set([...text.matchAll(/\b(index|middle|ring|little|pinky)(?= fingers?\b|(?:,| and)[^.]*\bfingers?\b)/gi)]
    .map(match => match[1].toLowerCase()));
  if (!named.size) return undefined;
  return { value: named.size + (thumb ? 1 : 0), unit: null, provenance: 'inferred' };
}

function readValues(text: string): Reading['values'] {
  const found: Reading['values'] = {
    payload: near(text, 'payload|lift(?:s|ing)?|carry(?:ing)?|carries|hold(?:s|ing)?|pick(?:s|ing)?(?: up)?', massUnits),
    reach: near(text, 'reach(?:es|ing)?|span|travel|workspace', lengthUnits),
    'cycle-time': near(text, 'cycle|move|stroke|pick|place|within', 's|secs?|seconds?'),
    digits: readDigits(text),
    'grip-force': near(text, 'grip(?:s|ping)?|force|squeeze|pinch', 'n|newtons?'),
  };
  return Object.fromEntries(Object.entries(found).filter(([, value]) => value && value.value > 0));
}

export const findDomain = (id: string | null): DomainSpec | undefined => domains.find(domain => domain.id === id);
export const findKind = (domain: DomainSpec | undefined, id: string | null): KindSpec | undefined =>
  domain?.kinds.find(kind => kind.id === id);

/** The one kind of the domain the statement points at, if it points at exactly one. */
export function kindFrom(statement: string, domain: DomainSpec | undefined): string | null {
  const matches = domain?.kinds.filter(kind => kind.cues.test(statement)) ?? [];
  return matches.length === 1 ? matches[0].id : null;
}

export function readStatement(statement: string): Reading {
  const domain = domains.find(candidate => candidate.cues.test(statement));
  return { domainId: domain?.id ?? null, kindId: kindFrom(statement, domain), values: readValues(statement) };
}

export interface Choice { id: string | null; chosen: boolean }
export interface Entry { text: string; unit: string | null }

/** What the project's accepted charter supplies where the statement is silent. */
export interface IntentDefaults {
  domainId: string | null;
  kindId: string | null;
  fields: Partial<Record<FieldId, ReadValue>>;
  /** Requirements that hold for the whole project, such as its budget or process. */
  extras: Requirement[];
}
export const noDefaults: IntentDefaults = { domainId: null, kindId: null, fields: {}, extras: [] };

/** The kind to start from: what the statement says, else the project's. */
export const kindFor = (statement: string, domainId: string | null, defaults: IntentDefaults): string | null =>
  kindFrom(statement, findDomain(domainId)) ?? (domainId === defaults.domainId ? defaults.kindId : null);

/** The statement's reading with the project's values behind it. A project value is
 * used for its own kind of design, or where the chosen kind asks for that field. */
export function scopedReading(statement: string, domainId: string | null, kindId: string | null, defaults: IntentDefaults): Reading {
  const reading = readStatement(statement);
  const asks = findKind(findDomain(domainId), kindId)?.assumes ?? {};
  const given = Object.entries(defaults.fields).filter(([field]) => domainId === defaults.domainId || field in asks);
  return { ...reading, values: { ...Object.fromEntries(given), ...reading.values } };
}

export interface Answers {
  statement: string;
  domain: Choice;
  kind: Choice;
  /** What is in each requirement box. A blank box takes the kind's assumption. */
  entries: Partial<Record<FieldId, Entry>>;
}

/** The fields to ask about: what the kind assumes, then anything else the statement gave. */
export function askedFields(kind: KindSpec | undefined, reading: Reading): FieldId[] {
  return [...new Set([...Object.keys(kind?.assumes ?? {}), ...Object.keys(reading.values)])] as FieldId[];
}

export const entryText = (read: Quantity | undefined): string => read ? String(read.value) : '';

export function entryProblem(field: FieldId, entry: Entry | undefined): string | null {
  const text = entry?.text.trim();
  if (!text) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) return `${fields[field].label} needs a number above zero.`;
  if (fields[field].count && !Number.isInteger(value)) return `${fields[field].label} needs a whole number.`;
  return null;
}

export function buildBrief({ statement, domain, kind, entries }: Answers, defaults: IntentDefaults = noDefaults): DesignBrief {
  const reading = scopedReading(statement, domain.id, kind.id, defaults);
  const domainSpec = findDomain(domain.id), kindSpec = findKind(domainSpec, kind.id);
  const requirements: Requirement[] = [];
  const choice = (id: string, label: string, value: string, chosen: boolean) =>
    requirements.push({ id, label, value, unit: null, provenance: chosen ? 'user-stated' : 'inferred' });
  if (domainSpec) choice('design-type', 'Design type', domainSpec.label, domain.chosen);
  if (kindSpec) choice('kind', 'Kind', kindSpec.label, kind.chosen);
  for (const field of askedFields(kindSpec, reading)) {
    const problem = entryProblem(field, entries[field]);
    if (problem) throw Error(problem);
    const read = reading.values[field], assumed = kindSpec?.assumes[field];
    const entry = entries[field], text = entry?.text.trim();
    const label = field === 'digits' ? 'Fingers' : fields[field].label;
    if (text) {
      const value = Number(text), unit = entry!.unit;
      // Left as read, it keeps where it came from. Changed, it is the user's own number.
      const unchanged = read && read.value === value && read.unit === unit;
      requirements.push({ id: field, label, value, unit, provenance: unchanged ? read.provenance : 'user-stated' });
    } else if (assumed) {
      requirements.push({ id: field, label, value: assumed.value, unit: assumed.unit, provenance: 'defaulted' });
    }
  }
  for (const extra of defaults.extras) {
    if (!requirements.some(item => item.id === extra.id)) requirements.push({ ...extra });
  }
  return { statement: statement.trim(), templateId: kindSpec?.templateId ?? null, requirements };
}

export const designName = (brief: DesignBrief): string =>
  domains.flatMap(domain => domain.kinds).find(kind => kind.templateId === brief.templateId)?.designName ?? 'New design';

export const provenanceLabels: Record<Provenance, string> = {
  'user-stated': 'You said', inferred: 'Inferred', defaulted: 'Assumed',
};

export const requirementText = ({ value, unit }: Requirement): string => unit ? `${value} ${unit}` : String(value);

export const findRequirement = (brief: DesignBrief | undefined, id: FieldId | 'kind' | 'design-type'): Requirement | undefined =>
  brief?.requirements.find(requirement => requirement.id === id);

const toMeters: Record<string, number> = { mm: 0.001, cm: 0.01, m: 1, in: 0.0254, ft: 0.3048 };
const toPounds: Record<string, number> = { lb: 1, kg: 2.20462 };
const convert = (requirement: Requirement | undefined, factors: Record<string, number>): number | null =>
  requirement && typeof requirement.value === 'number' && factors[requirement.unit ?? '']
    ? Number((requirement.value * factors[requirement.unit!]).toFixed(3)) : null;

export const payloadLb = (brief: DesignBrief | undefined) => convert(findRequirement(brief, 'payload'), toPounds);
export const reachMeters = (brief: DesignBrief | undefined) => convert(findRequirement(brief, 'reach'), toMeters);
export const cycleSeconds = (brief: DesignBrief | undefined) => convert(findRequirement(brief, 'cycle-time'), { s: 1 });

/** Record a number the user has just typed over a requirement. */
export function withStated(brief: DesignBrief, id: FieldId, value: number, unit: string): DesignBrief {
  const next: Requirement = { id, label: fields[id].label, value, unit, provenance: 'user-stated' };
  const known = brief.requirements.some(requirement => requirement.id === id);
  return {
    ...brief,
    requirements: known ? brief.requirements.map(requirement => requirement.id === id ? next : requirement) : [...brief.requirements, next],
  };
}

/** A brief read from untyped project metadata, or nothing if it is not one. */
export function briefFrom(value: unknown): DesignBrief | undefined {
  const brief = value as Partial<DesignBrief> | null | undefined;
  if (!brief || typeof brief.statement !== 'string' || !Array.isArray(brief.requirements)) return undefined;
  const sound = brief.requirements.every(item => item && typeof item.id === 'string' && typeof item.label === 'string'
    && (typeof item.value === 'string' || typeof item.value === 'number') && item.provenance in provenanceLabels);
  if (!sound) return undefined;
  return { statement: brief.statement, templateId: typeof brief.templateId === 'string' ? brief.templateId : null, requirements: brief.requirements };
}
