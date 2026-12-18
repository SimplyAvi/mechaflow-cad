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

// Thousands separators are part of the number: "1,400 kg" is not 400 kg.
const number = String.raw`(?<![\d,])(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)`;
const toNumber = (text: string): number => Number(text.replaceAll(',', ''));
const lengthUnits = 'mm|cm|millimet(?:er|re)s?|centimet(?:er|re)s?|meters?|metres?|m|inch(?:es)?|in|feet|ft';
const massUnits = 'kg|kilograms?|lbs?|pounds?';

const speedUnits = 'km/h|kmh|kph|mph';

const canonicalUnit = (unit: string): string => {
  const lower = unit.toLowerCase();
  if (/^(km\/h|kmh|kph)$/.test(lower)) return 'km/h';
  if (lower === 'mph') return 'mph';
  if (/^kw|^kilowatt/.test(lower)) return 'kW';
  if (/^(b?hp|horsepower)$/.test(lower)) return 'hp';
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
  return match ? { value: toNumber(match[1]), unit: canonicalUnit(match[2]), provenance: 'user-stated' } : undefined;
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

/* "0-100 km/h in 8 s", "0 to 60 in 6 seconds", "accelerates to 100 km/h in 9 s".
 * A bare 100 after zero is km/h and a bare 60 is mph, as people write them. */
const accelerationText = new RegExp(String.raw`(?:\b0\s*(?:-|–|to)\s*|\baccelerat\w*[^\d.,;\n]{0,18}\bto\s+)(100(?!\d)\s*(?:km/h|kmh|kph)?|60(?!\d)\s*(?:mph)?)`
  + String.raw`(?!\s*(?:km/h|kmh|kph|mph))[^\d.;\n]{0,24}?${number}\s*(?:s|secs?|seconds?)\b`, 'i');

function readAcceleration(text: string): ReadValue | undefined {
  const match = accelerationText.exec(text);
  if (!match) return undefined;
  const speed = match[1].startsWith('60') ? 's to 60 mph' : 's to 100 km/h';
  return { value: toNumber(match[2]), unit: speed, provenance: 'user-stated' };
}

function readTopSpeed(text: string): ReadValue | undefined {
  // A speed in "0-100 km/h in 8 s" is where the timing ends, not how fast the car goes.
  const rest = text.replace(accelerationText, ' ');
  const named = near(rest, 'top speed|max(?:imum)? speed|reach(?:es|ing)?|goes|hits?|do(?:es)?', speedUnits);
  if (named) return named;
  const speeds = [...rest.matchAll(new RegExp(String.raw`${number}[ -]?(${speedUnits})(?![\w/])`, 'gi'))];
  // One lone speed in a sentence about a car is its target; two would be a guess.
  return speeds.length === 1 ? { value: toNumber(speeds[0][1]), unit: canonicalUnit(speeds[0][2]), provenance: 'inferred' } : undefined;
}

function readPower(text: string): ReadValue | undefined {
  const match = new RegExp(String.raw`${number}[ -]?(kw|kilowatts?|b?hp|horsepower)\b`, 'i').exec(text);
  return match ? { value: toNumber(match[1]), unit: canonicalUnit(match[2]), provenance: 'user-stated' } : undefined;
}

function readValues(text: string, reads: DomainSpec['reads'] | undefined): Reading['values'] {
  const found: Reading['values'] = {
    payload: near(text, 'payload|lift(?:s|ing)?|carry(?:ing)?|carries|hold(?:s|ing)?|pick(?:s|ing)?(?: up)?', massUnits),
    reach: near(text, 'reach(?:es|ing)?|span|travel|workspace', lengthUnits),
    'cycle-time': near(text, 'cycle|move|stroke|pick|place|within', 's|secs?|seconds?'),
    digits: readDigits(text),
    'grip-force': near(text, 'grip(?:s|ping)?|force|squeeze|pinch', 'n|newtons?'),
    'top-speed': readTopSpeed(text),
    acceleration: readAcceleration(text),
    'mass-budget': near(text, 'mass budget|mass|weigh(?:s|ing)?|weight|curb|kerb', massUnits),
    power: readPower(text),
  };
  // A design of no known sort keeps every number it was told.
  const belongs = (field: string) => !reads || [undefined, reads].includes(fields[field as FieldId].only);
  return Object.fromEntries(Object.entries(found).filter(([field, value]) => value && value.value > 0 && belongs(field)));
}

export const findDomain = (id: string | null): DomainSpec | undefined => domains.find(domain => domain.id === id);
export const findKind = (domain: DomainSpec | undefined, id: string | null): KindSpec | undefined =>
  domain?.kinds.find(kind => kind.id === id);

/** The one kind of the domain the statement points at, if it points at exactly one. */
export function kindFrom(statement: string, domain: DomainSpec | undefined): string | null {
  const matches = domain?.kinds.filter(kind => kind.cues.test(statement)) ?? [];
  return matches.length === 1 ? matches[0].id : null;
}

/** `asDomain` is the sort of design the user chose, where the words point elsewhere or nowhere. */
export function readStatement(statement: string, asDomain?: string | null): Reading {
  const domain = domains.find(candidate => candidate.cues.test(statement));
  const reads = asDomain === undefined ? domain?.reads : findDomain(asDomain)?.reads;
  return { domainId: domain?.id ?? null, kindId: kindFrom(statement, domain), values: readValues(statement, reads) };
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
  const reading = readStatement(statement, domainId);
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

/** A starter taken as it is, with no sentence: its kind, what that assumes, and what the project's charter has settled. */
export function starterBrief(domainId: string, kindId: string, defaults: IntentDefaults = noDefaults): DesignBrief {
  const reading = scopedReading('', domainId, kindId, defaults);
  const entries = Object.fromEntries(Object.entries(reading.values).map(([field, read]) => [field, { text: entryText(read), unit: read.unit }]));
  return buildBrief({ statement: '', domain: { id: domainId, chosen: true }, kind: { id: kindId, chosen: true }, entries }, defaults);
}

/** What is wrong with a requirement being added by hand. */
export interface RequirementProblem { field: 'label' | 'value' | 'unit'; message: string }

/** A requirement the user adds to any design. One named like a field the checks read takes that
 * field's id, so they bear on it; any other name is recorded as it is written. */
export function addedRequirement(label: string, value: string, unit: string): Requirement | RequirementProblem {
  const name = label.trim().replace(/\s+/g, ' '), text = value.trim(), measure = unit.trim();
  if (!name) return { field: 'label', message: 'Name the requirement, for example “Payload” or “Waterproof depth”.' };
  if (!text) return { field: 'value', message: `Say what ${name} has to be.` };
  const number = /^-?(\d{1,3}(,\d{3})+|\d+)?(\.\d+)?$/.test(text) && /\d/.test(text) ? Number(text.replaceAll(',', '')) : null;
  const id = (Object.keys(fields) as FieldId[]).find(field => fields[field].label.toLowerCase() === name.toLowerCase()
    || field === name.toLowerCase() || (field === 'digits' && /^fingers$/i.test(name)));
  if (!id) return { id: `custom:${name.toLowerCase()}`, label: name, value: number ?? text, unit: measure || null, provenance: 'user-stated' };

  const spec = fields[id];
  const written = spec.units.length ? spec.units.find(option => option.toLowerCase() === measure.toLowerCase()) ?? (measure ? undefined : spec.units[0]) : null;
  if (number === null) return { field: 'value', message: `${spec.label} needs a number above zero.` };
  const problem = entryProblem(id, { text: String(number), unit: null });
  if (problem) return { field: 'value', message: problem };
  if (written === undefined) return { field: 'unit', message: `${spec.label} is in ${spec.units.join(' or ')}.` };
  return { id, label: id === 'digits' ? 'Fingers' : spec.label, value: number, unit: written, provenance: 'user-stated' };
}

/** The brief with this requirement, in place of one of the same id. A design that had no brief gets one. */
export function withRequirement(brief: DesignBrief | undefined, requirement: Requirement): DesignBrief {
  const from = brief ?? { statement: '', templateId: null, requirements: [] };
  const known = from.requirements.some(item => item.id === requirement.id);
  return {
    ...from,
    requirements: known ? from.requirements.map(item => item.id === requirement.id ? requirement : item) : [...from.requirements, requirement],
  };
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
