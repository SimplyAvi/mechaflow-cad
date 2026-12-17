/* The project charter: one sentence on what the project is for, and what was read
 * out of it. Reading only ever produces suggestions; a charter's facts are the
 * accepted ones and nothing else. See docs/workspace.md. */

import standardsData from '../../data/charter-standards.json';
import methods from '../../data/manufacturing-methods.seed.json';
import { findDomain, findKind, readStatement, requirementText, type IntentDefaults } from '../intent/brief';
import { DEFAULT_REQUIRED_SAFETY_FACTOR, requiredSafetyFactorProblem } from '../lib/requiredSafetyFactor';
import { domains, fields, type FieldId } from '../intent/templates';
import type { CitedReference, Proposal, Requirement } from '../precision/documents';
import { entryId, seedEntries } from '../references/entry';

export const PURPOSE_LIMIT = 300;
export type PurposeSource = 'typed' | 'voice';

export type CharterField = 'template' | 'requirement' | 'process' | 'region' | 'standard';
interface SuggestionBase {
  /** Names the slot and the value, so reading the same sentence again finds the same suggestion. */
  id: string;
  status: Proposal['status'];
  basis: 'stated' | 'inferred' | 'edited';
  rationale: string[];
}
export type CharterSuggestion = SuggestionBase & (
  | { field: 'template'; value: string }
  | { field: 'requirement'; value: Requirement }
  | { field: 'process'; value: string }
  | { field: 'region'; value: string }
  | { field: 'standard'; value: CitedReference }
);
export interface Charter {
  version: 1;
  purpose: string;
  source: PurposeSource;
  suggestions: CharterSuggestion[];
  /** The user says every part they make here will be 3D printed. */
  printEverything?: boolean;
  /** The safety factor every part of this project is held to. Absent means the default. */
  requiredSafetyFactor?: number;
  /** What one unit of the budget's currency is in US dollars, as the user entered it, for judging a budget stated in another currency. */
  budgetRate?: BudgetRate;
}
/** A rate the user entered: the budget's currency, and the US dollars one unit of it is worth. It is theirs, and has no source or date. */
export interface BudgetRate { currency: string; usdPerUnit: number }

export const normalizePurpose = (text: string): string => text.replace(/\s+/g, ' ').trim();

// A full stop after one of these does not end the sentence.
const abbreviation = /\b(e\.g|i\.e|etc|vs|approx|no|in|ft|min|max|dia|incl|est|st|mr|ms|dr|u\.s|u\.k)\.$/i;

/** Why this is not a usable one-sentence purpose, or null. */
export function purposeProblem(text: string): string | null {
  const purpose = normalizePurpose(text);
  if (!purpose) return 'Say in one sentence what this project is for, such as “A pick-and-place arm for a classroom, 3D printed.”';
  if (purpose.length > PURPOSE_LIMIT) return `Keep it to ${PURPOSE_LIMIT} characters or fewer.`;
  // Chinese and Japanese put no spaces between words.
  if (purpose.split(' ').filter(word => /\p{L}/u.test(word)).length < 2 && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{4,}/u.test(purpose)) {
    return 'Say a little more: a few words on what this project is for.';
  }
  for (const end of purpose.matchAll(/[.!?]["'”’)]*(?= \p{Lu})/gu)) {
    if (!abbreviation.test(purpose.slice(0, end.index + 1))) return 'Keep it to one sentence. Details can be added as requirements later.';
  }
  return null;
}

export const processNames: Readonly<Record<string, string>> = Object.fromEntries(
  ['fdm-3d-printing', 'cnc-milling', 'sheet-metal', 'waterjet-cutting'].map(id => [id, methods.find(method => method.id === id)!.name]));

const processCues: ReadonlyArray<[string, RegExp]> = [
  ['fdm-3d-printing', /\b(3[- ]?d[- ]?print\w*|fdm|fff)\b/i],
  ['cnc-milling', /\b(cnc|machined|milled|milling)\b/i],
  ['sheet-metal', /\bsheet[- ]metal\b/i],
  ['waterjet-cutting', /\b(water[- ]?jet|laser)[- ]?cut\w*/i],
];

export const regionNames: Readonly<Record<string, string>> = {
  us: 'United States', eu: 'European Union', uk: 'United Kingdom', ca: 'Canada', au: 'Australia', in: 'India', cn: 'China', jp: 'Japan',
};
// Case matters for the short codes: "us" and "in" are ordinary words.
const regionCues: ReadonlyArray<[string, RegExp]> = [
  ['us', /\b(USA|US(?![\w$])|U\.S\.(A\.)?|[Uu]nited [Ss]tates)/],
  ['eu', /\b(EU\b|[Ee]urope(an)?\b)/],
  ['uk', /\b(UK\b|U\.K\.|[Uu]nited [Kk]ingdom|[Bb]ritain\b)/],
  ['ca', /\bCanada\b/i],
  ['au', /\bAustralia\b/i],
  ['in', /\bIndia\b/i],
  ['cn', /\bChina\b/i],
  ['jp', /\bJapan\b/i],
];

/** The cue's match, unless the words just before it rule the thing out. */
function cued(text: string, cue: RegExp): string | null {
  const match = cue.exec(text);
  return match && !/\b(no|not|without|never)\b[^,.;]{0,12}$/i.test(text.slice(0, match.index)) ? match[0] : null;
}

const currencies: Readonly<Record<string, string>> = { $: 'USD', '€': 'EUR', '£': 'GBP', usd: 'USD', dollars: 'USD', eur: 'EUR', euros: 'EUR', gbp: 'GBP' };
const amount = String.raw`(\d[\d,]*(?:\.\d+)?)(k\b)?`;

function readBudget(text: string): Requirement | null {
  const symbol = new RegExp(String.raw`([$€£])\s?${amount}`, 'i').exec(text);
  const word = new RegExp(String.raw`\b${amount}\s?(usd|dollars|eur|euros|gbp)\b`, 'i').exec(text);
  const [number, thousands, currency] = symbol ? [symbol[2], symbol[3], symbol[1]] : word ? [word[1], word[2], word[3]] : [];
  const value = Number(number?.replaceAll(',', '')) * (thousands ? 1000 : 1);
  return value > 0 ? { id: 'budget', label: 'Budget', value, unit: currencies[currency!.toLowerCase()], provenance: 'user-stated' } : null;
}

export const templateChoices = domains.flatMap(domain => domain.kinds.map(kind => ({ id: kind.templateId, label: kind.label, domain, kind })));
const templateChoice = (templateId: string) => templateChoices.find(choice => choice.id === templateId);
const fieldLabel = (field: FieldId) => field === 'digits' ? 'Fingers' : fields[field].label;
const fromPurpose = 'Read from the project purpose.';

/** What a suggestion is about. Accepting one replaces another accepted for the same slot. */
export function slotOf(suggestion: CharterSuggestion): string {
  switch (suggestion.field) {
    case 'template': case 'region': return suggestion.field;
    case 'requirement': return `requirement:${suggestion.value.id}`;
    case 'process': return `process:${suggestion.value}`;
    case 'standard': return `standard:${suggestion.value.entryId}`;
  }
}

type Draft = CharterSuggestion extends infer S ? S extends CharterSuggestion ? Omit<S, 'id' | 'status'> : never : never;
function suggestion(draft: Draft): CharterSuggestion {
  const made = { ...draft, id: '', status: 'pending' } as CharterSuggestion;
  const value = made.field === 'requirement' ? `=${made.value.value}${made.value.unit ?? ''}`
    : made.field === 'template' || made.field === 'region' ? `=${made.value}` : '';
  return { ...made, id: `${slotOf(made)}${value}` };
}

const citation = ({ id, kind, issuingBody, identifier, edition, title, url }: (typeof seedEntries)[number]): CitedReference =>
  ({ entryId: id, kind, issuingBody, identifier, edition, title, url });

/** Everything the sentence suggests. All of it is pending. */
export function suggestCharter(purpose: string): CharterSuggestion[] {
  const text = normalizePurpose(purpose);
  const reading = readStatement(text);
  const out: CharterSuggestion[] = [];
  const domain = findDomain(reading.domainId);
  const kind = findKind(domain, reading.kindId);
  for (const choice of kind ? [kind] : domain?.kinds ?? []) {
    out.push(suggestion({
      field: 'template', value: choice.templateId, basis: 'inferred',
      rationale: [kind ? `Read from the project purpose: ${domain!.label.toLowerCase()}, ${choice.label.toLowerCase()}.`
        : `The purpose says ${domain!.label.toLowerCase()} but not which kind. Accept the one that fits.`],
    }));
  }

  const requirements: Requirement[] = Object.entries(reading.values).map(([id, read]) =>
    ({ id, label: fieldLabel(id as FieldId), value: read.value, unit: read.unit, provenance: read.provenance }));
  const budget = readBudget(text);
  if (budget) requirements.push(budget);
  for (const value of requirements) {
    out.push(suggestion({ field: 'requirement', value, basis: value.provenance === 'inferred' ? 'inferred' : 'stated', rationale: [fromPurpose] }));
  }

  // "Resin printed" is printing, but not the printing this list has a process for.
  const resin = /\b(resin|sla|msla|sls)\b/i.test(text);
  for (const [id, cue] of processCues) {
    const said = !(id === 'fdm-3d-printing' && resin) && cued(text, cue);
    if (said) out.push(suggestion({ field: 'process', value: id, basis: 'stated', rationale: [`The purpose says “${said}”.`] }));
  }
  const regions = regionCues.flatMap(([id, cue]) => {
    const said = cued(text, cue);
    return said ? [{ id, said }] : [];
  });
  for (const { id, said } of regions) {
    out.push(suggestion({ field: 'region', value: id, basis: 'stated', rationale: [`The purpose says “${said}”.`] }));
  }

  for (const standard of standardsData.standards) {
    const applies = kind && standard.templates.includes(kind.templateId)
      && (!standard.regions || regions.some(region => standard.regions!.includes(region.id)))
      && (!standard.purposeMentions || new RegExp(standard.purposeMentions, 'i').test(text));
    if (!applies) continue;
    const { issuingBody, identifier, edition, title, url } = standard;
    const found = { kind: standard.kind as CitedReference['kind'], issuingBody, identifier, edition, title, url };
    out.push(suggestion({
      field: 'standard', value: { entryId: entryId(found), ...found }, basis: 'inferred',
      rationale: [standard.why, 'Suggested to check. This is not a finding that it applies or that the design meets it.'],
    }));
  }
  // The shipped advisory rules, where what was read is what they are about.
  const advisory = [
    ['advisory-printed-part-anisotropy', out.some(item => item.field === 'process' && item.value === 'fdm-3d-printing')],
    ['advisory-safety-factor-prompt', requirements.some(item => item.id === 'payload' || item.id === 'grip-force')],
  ] as const;
  for (const [rule, wanted] of advisory) {
    const entry = wanted && seedEntries.find(item => item.identifier === rule);
    if (entry) out.push(suggestion({ field: 'standard', value: citation(entry), basis: 'inferred', rationale: ['An advisory rule of this project that bears on what the purpose says. It is not a published standard.'] }));
  }
  return out;
}

export const withPrintEverything = (charter: Charter, printEverything: boolean): Charter => {
  const { printEverything: _previous, ...rest } = charter;
  return printEverything ? { ...rest, printEverything } : rest;
};

/** The safety factor this project asks for: its own, or the default of 2. */
export const requiredSafetyFactorOf = (charter: Charter | null | undefined): number =>
  charter?.requiredSafetyFactor ?? DEFAULT_REQUIRED_SAFETY_FACTOR;

export const withRequiredSafetyFactor = (charter: Charter, value: number): Charter => {
  const problem = requiredSafetyFactorProblem(value);
  if (problem) throw Error(problem);
  const { requiredSafetyFactor: _previous, ...rest } = charter;
  return value === DEFAULT_REQUIRED_SAFETY_FACTOR ? rest : { ...rest, requiredSafetyFactor: value };
};

export const MAX_BUDGET_RATE = 1_000_000;
/** Why this is not a usable rate of a currency to US dollars, or null. */
export function budgetRateProblem(currency: string, usdPerUnit: number): string | null {
  if (!/^[A-Z]{3}$/.test(currency)) return 'A currency is three capital letters, such as EUR.';
  return Number.isFinite(usdPerUnit) && usdPerUnit > 0 && usdPerUnit <= MAX_BUDGET_RATE ? null : `Enter what 1 ${currency} is in US dollars, as a number above 0.`;
}

/** The rate entered for this currency, or null when none is, or when the one entered was for another currency. */
export const budgetRateFor = (charter: Charter | null | undefined, currency: string): number | null =>
  charter?.budgetRate && charter.budgetRate.currency === currency ? charter.budgetRate.usdPerUnit : null;

/** The charter with a rate for a currency, or without one when `usdPerUnit` is null. */
export const withBudgetRate = (charter: Charter, currency: string, usdPerUnit: number | null): Charter => {
  const { budgetRate: _previous, ...rest } = charter;
  if (usdPerUnit === null) return rest;
  const problem = budgetRateProblem(currency, usdPerUnit);
  if (problem) throw Error(problem);
  return { ...rest, budgetRate: { currency, usdPerUnit } };
};

export const newCharter = (purpose: string, source: PurposeSource): Charter =>
  ({ version: 1, purpose: normalizePurpose(purpose), source, suggestions: suggestCharter(purpose) });

/** The charter under a new sentence. What was accepted stays accepted; what was
 * rejected stays rejected if the new sentence suggests it again. */
export function revisePurpose(charter: Charter | null, purpose: string, source: PurposeSource): Charter {
  if (charter && charter.purpose === normalizePurpose(purpose)) return charter;
  const next = newCharter(purpose, source);
  if (!charter) return next;
  const before = new Map(charter.suggestions.map(item => [item.id, item]));
  const suggestions = next.suggestions.map(item => {
    const old = before.get(item.id);
    return old && old.status !== 'pending' ? old : item;
  });
  const kept = charter.suggestions.filter(item => item.status === 'accepted' && !suggestions.some(other => other.id === item.id));
  return { ...charter, ...next, suggestions: [...kept, ...suggestions] };
}

const find = (charter: Charter, id: string): CharterSuggestion => {
  const found = charter.suggestions.find(item => item.id === id);
  if (!found) throw Error('That suggestion is no longer part of this project’s charter.');
  return found;
};
const change = (charter: Charter, id: string, next: (item: CharterSuggestion) => CharterSuggestion): Charter =>
  ({ ...charter, suggestions: charter.suggestions.map(item => item.id === id ? next(item) : item) });

/** The accepted suggestion that accepting this one would replace. */
export const replacedBy = (charter: Charter, item: CharterSuggestion): CharterSuggestion | undefined =>
  charter.suggestions.find(other => other.id !== item.id && other.status === 'accepted' && slotOf(other) === slotOf(item));

export function acceptSuggestion(charter: Charter, id: string): Charter {
  const item = find(charter, id);
  if (item.status !== 'pending') throw Error('That suggestion is already decided.');
  const replaced = replacedBy(charter, item);
  const next = change(charter, id, current => ({ ...current, status: 'accepted' }));
  return replaced ? change(next, replaced.id, current => ({ ...current, status: 'rejected' })) : next;
}
export function rejectSuggestion(charter: Charter, id: string): Charter {
  if (find(charter, id).status !== 'pending') throw Error('That suggestion is already decided.');
  return change(charter, id, current => ({ ...current, status: 'rejected' }));
}
export function reopenSuggestion(charter: Charter, id: string): Charter {
  if (find(charter, id).status === 'pending') throw Error('That suggestion is not decided yet.');
  return change(charter, id, current => ({ ...current, status: 'pending' }));
}

export const pendingSuggestions = (charter: Charter | null | undefined): CharterSuggestion[] =>
  charter?.suggestions.filter(item => item.status === 'pending') ?? [];

/** What "Accept all" takes: every pending suggestion that leaves no choice to make
 * and replaces nothing already accepted. */
export function acceptableSuggestions(charter: Charter): string[] {
  const pending = pendingSuggestions(charter);
  return pending.filter(item => !replacedBy(charter, item) && pending.filter(other => slotOf(other) === slotOf(item)).length === 1)
    .map(item => item.id);
}
export const acceptAllSuggestions = (charter: Charter): Charter => acceptableSuggestions(charter).reduce(acceptSuggestion, charter);

/** A number for a requirement, a choice for a template, process or region. */
export const canEditSuggestion = (item: CharterSuggestion): boolean => item.status === 'pending' && item.field !== 'standard';
export function editSuggestion(charter: Charter, id: string, value: string, unit?: string | null): Charter {
  const item = find(charter, id);
  if (!canEditSuggestion(item)) throw Error('That suggestion cannot be edited.');
  if (item.field === 'requirement') {
    const count = fields[item.value.id as FieldId]?.count;
    const number = Number(value.trim());
    if (!value.trim() || !Number.isFinite(number) || number <= 0) throw Error(`${item.value.label} needs a number above zero.`);
    if (count && !Number.isInteger(number)) throw Error(`${item.value.label} needs a whole number.`);
    const next: Requirement = { ...item.value, value: number, unit: unit === undefined ? item.value.unit : unit, provenance: 'user-stated' };
    return change(charter, id, () => ({ ...item, value: next, basis: 'edited' }));
  }
  const known = item.field === 'template' ? Boolean(templateChoice(value)) : value in (item.field === 'process' ? processNames : regionNames);
  if (!known) throw Error('That is not one of the choices.');
  return change(charter, id, () => ({ ...item, value, basis: 'edited' }) as CharterSuggestion);
}

export function suggestionValue(item: CharterSuggestion): string {
  switch (item.field) {
    case 'template': return templateChoice(item.value)?.label ?? item.value;
    case 'requirement': return requirementText(item.value);
    case 'process': return processNames[item.value] ?? item.value;
    case 'region': return regionNames[item.value] ?? item.value;
    case 'standard': return item.value.kind === 'advisory-rule' ? item.value.title
      : `${item.value.identifier}${item.value.edition ? `:${item.value.edition}` : ''}`;
  }
}
export function suggestionLabel(item: CharterSuggestion): string {
  switch (item.field) {
    case 'template': return 'Design template';
    case 'requirement': return item.value.label;
    case 'process': return 'Process';
    case 'region': return 'Region';
    case 'standard': return { standard: 'Standard', regulation: 'Regulation', 'advisory-rule': 'Advisory rule', datasheet: 'Datasheet', 'library-part': 'Library part' }[item.value.kind];
  }
}
export const suggestionTitle = (item: CharterSuggestion): string => `${suggestionLabel(item)}: ${suggestionValue(item)}`;

export const acceptedSuggestions = (charter: Charter | null | undefined): CharterSuggestion[] =>
  charter?.suggestions.filter(item => item.status === 'accepted') ?? [];

/** What a new design in this project starts from: the accepted facts only. */
export function intentDefaults(charter: Charter | null | undefined): IntentDefaults {
  const out: IntentDefaults = { domainId: null, kindId: null, fields: {}, extras: [] };
  for (const item of acceptedSuggestions(charter)) {
    if (item.field === 'template') {
      const choice = templateChoice(item.value);
      if (choice) Object.assign(out, { domainId: choice.domain.id, kindId: choice.kind.id });
    } else if (item.field === 'requirement') {
      const { id, value, unit, provenance } = item.value;
      if (id in fields && typeof value === 'number' && provenance !== 'defaulted') out.fields[id as FieldId] = { value, unit, provenance };
      else out.extras.push(item.value);
    } else if (item.field === 'process' || item.field === 'region') {
      const id = item.field === 'process' ? `process-${item.value}` : 'region';
      out.extras.push({ id, label: suggestionLabel(item), value: suggestionValue(item), unit: null, provenance: item.basis === 'inferred' ? 'inferred' : 'user-stated' });
    }
  }
  return out;
}

const statuses = ['pending', 'accepted', 'rejected'];
const bases = ['stated', 'inferred', 'edited'];
const isText = (value: unknown): value is string => typeof value === 'string';
function sound(item: unknown): item is CharterSuggestion {
  const { id, status, basis, rationale, field, value } = (item ?? {}) as Record<string, unknown>;
  if (!isText(id) || !statuses.includes(status as string) || !bases.includes(basis as string)
    || !Array.isArray(rationale) || !rationale.every(isText)) return false;
  if (field === 'template' || field === 'process' || field === 'region') return isText(value);
  const record = (value ?? {}) as Record<string, unknown>;
  if (field === 'standard') return [record.entryId, record.kind, record.issuingBody, record.identifier, record.title].every(isText);
  return field === 'requirement' && isText(record.id) && isText(record.label) && (isText(record.value) || typeof record.value === 'number')
    && (record.unit === null || isText(record.unit)) && isText(record.provenance);
}

const isRate = (value: unknown): value is BudgetRate => {
  const rate = value as Partial<BudgetRate> | null;
  return typeof value === 'object' && rate !== null && typeof rate.currency === 'string' && typeof rate.usdPerUnit === 'number'
    && Object.keys(rate).length === 2 && budgetRateProblem(rate.currency, rate.usdPerUnit) === null;
};

/** The charter stored in a manifest, or null when there is none. A charter that is
 * there but cannot be read is refused, so it is never written over. */
export function readCharter(value: unknown): Charter | null {
  if (value === undefined || value === null) return null;
  const charter = value as Partial<Charter>;
  if (charter.version !== 1 || !isText(charter.purpose) || !charter.purpose.trim() || (charter.source !== 'typed' && charter.source !== 'voice')
    || !Array.isArray(charter.suggestions) || !charter.suggestions.every(sound)
    || (charter.printEverything !== undefined && typeof charter.printEverything !== 'boolean')
    || (charter.requiredSafetyFactor !== undefined && (typeof charter.requiredSafetyFactor !== 'number' || requiredSafetyFactorProblem(charter.requiredSafetyFactor) !== null))
    || (charter.budgetRate !== undefined && !(isRate(charter.budgetRate)))) {
    throw Error('This project’s purpose was saved in a form this version cannot read. It was left untouched.');
  }
  return charter as Charter;
}
