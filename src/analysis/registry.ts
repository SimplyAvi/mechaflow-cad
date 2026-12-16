/* The domain analysis registry is data (data/analysis-registry.json): for each sort of
 * design, which analyses exist, how far each can be trusted, and the figures they assume.
 * This reads it strictly, so an analysis cannot be listed without saying what it is. */

import data from '../../data/analysis-registry.json';
import { seedEntries, type ReferenceEntry } from '../references/entry';

/** `solver` comes from a solver run, `screening` is a hand calculation on stated
 * assumptions, and `unsupported` is not computed at all and never shows a figure. */
export type Trust = 'solver' | 'screening' | 'unsupported';
export const trustLabels: Record<Trust, string> = {
  solver: 'Solver result', screening: 'Analytic screening', unsupported: 'Unsupported',
};

export const checkIds = ['top-speed', 'acceleration', 'mass-budget'] as const;
export type CheckId = typeof checkIds[number];

export interface AssumptionSpec {
  id: string;
  label: string;
  /** Accepted units, the usual one first. None for a ratio. */
  units: string[];
  min: number;
  max: number;
  /** The built-in figure, per `brief.templateId`. Null where nothing is assumed. */
  values: Record<string, number | null>;
  why: string;
}

export interface AnalysisSpec {
  id: string;
  label: string;
  trust: Trust;
  /** Limited to these `brief.templateId` values. */
  only: string[] | null;
  /** The calculation that screens it here. */
  check: CheckId | null;
  /** Where a screening that has no figure of its own on the design is to be found. */
  where: string | null;
  /** Why it is not analyzed. */
  why: string | null;
  requirements: string[];
  references: ReferenceEntry[];
  /** System tree node keys the analysis bears on. */
  nodes: string[];
}

export interface DomainRegistry {
  id: string;
  label: string;
  /** The `brief.templateId` values this registry is for. */
  appliesTo: string[];
  assumptions: AssumptionSpec[];
  analyses: AnalysisSpec[];
}

type Json = Record<string, unknown>;
const fail = (message: string): never => { throw Error(`Analysis registry: ${message}`); };

function record(value: unknown, where: string, allowed: string[]): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail(`${where} must be an object.`);
  const unknown = Object.keys(value).filter(key => !allowed.includes(key));
  if (unknown.length) fail(`${where} has unknown field ${unknown.join(', ')}.`);
  return value as Json;
}
const list = (value: unknown, where: string): unknown[] => Array.isArray(value) ? value : fail(`${where} must be a list.`);
const text = (value: unknown, where: string): string =>
  typeof value === 'string' && value.trim() ? value : fail(`${where} must be text.`);
const texts = (value: unknown, where: string): string[] => value === undefined ? [] : list(value, where).map(item => text(item, where));
const number = (value: unknown, where: string): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fail(`${where} must be a number.`);
function distinct(values: string[], where: string): void {
  const repeated = values.find((value, i) => values.indexOf(value) !== i);
  if (repeated !== undefined) fail(`${where} repeats ${repeated}.`);
}

export function parseRegistry(raw: unknown, entries: ReferenceEntry[] = seedEntries): DomainRegistry[] {
  const root = record(raw, 'the file', ['domains']);
  const domains = list(root.domains, 'domains').map((value): DomainRegistry => {
    const domain = record(value, 'domain', ['id', 'label', 'appliesTo', 'assumptions', 'analyses']);
    const id = text(domain.id, 'domain id');
    const appliesTo = texts(domain.appliesTo, `${id} appliesTo`);

    const assumptions = list(domain.assumptions, `${id} assumptions`).map((item): AssumptionSpec => {
      const spec = record(item, `${id} assumption`, ['id', 'label', 'units', 'min', 'max', 'value', 'why']);
      const at = `${id}/${text(spec.id, `${id} assumption id`)}`;
      const min = number(spec.min, `${at} min`), max = number(spec.max, `${at} max`);
      const perTemplate = spec.value !== null && typeof spec.value === 'object' ? record(spec.value, `${at} value`, appliesTo) : null;
      const values = Object.fromEntries(appliesTo.map(templateId => {
        const given = perTemplate ? perTemplate[templateId] : spec.value;
        if (given === null) return [templateId, null];
        const figure = number(given, `${at} value for ${templateId}`);
        if (figure < min || figure > max) fail(`${at}: ${figure} is outside its own range.`);
        return [templateId, figure];
      }));
      return { id: String(spec.id), label: text(spec.label, `${at} label`), units: texts(spec.units, `${at} units`), min, max, values, why: text(spec.why, `${at} why`) };
    });
    distinct(assumptions.map(item => item.id), `${id} assumptions`);

    const analyses = list(domain.analyses, `${id} analyses`).map((item): AnalysisSpec => {
      const spec = record(item, `${id} analysis`, ['id', 'label', 'trust', 'only', 'check', 'where', 'why', 'requirements', 'references', 'nodes']);
      const at = `${id}/${text(spec.id, `${id} analysis id`)}`;
      const trust = spec.trust as Trust;
      if (!(trust in trustLabels)) fail(`${at} has an unknown trust level.`);
      const check = spec.check === undefined ? null : spec.check as CheckId;
      if (check !== null && !checkIds.includes(check)) fail(`${at} names the unknown check ${String(spec.check)}.`);
      const where = spec.where === undefined ? null : text(spec.where, `${at} where`);
      const why = spec.why === undefined ? null : text(spec.why, `${at} why`);
      if (trust === 'unsupported' ? check !== null || where !== null || why === null : why !== null) {
        fail(`${at}: an unsupported analysis says why and computes nothing, and only it does.`);
      }
      if (trust === 'screening' && (check === null) === (where === null)) fail(`${at}: a screening has a check or says where it is, not both.`);
      // No solver runs for a whole design yet, so none may be claimed.
      if (trust === 'solver') fail(`${at}: nothing here is solved by a solver.`);
      const only = spec.only === undefined ? null : texts(spec.only, `${at} only`);
      if (only?.some(templateId => !appliesTo.includes(templateId))) fail(`${at} is limited to a design the domain is not for.`);
      const references = texts(spec.references, `${at} references`).map(identifier =>
        entries.find(entry => entry.identifier === identifier) ?? fail(`${at} names the unknown reference ${identifier}.`));
      return {
        id: String(spec.id), label: text(spec.label, `${at} label`), trust, only, check, where, why,
        requirements: texts(spec.requirements, `${at} requirements`), references, nodes: texts(spec.nodes, `${at} nodes`),
      };
    });
    distinct(analyses.map(item => item.id), `${id} analyses`);
    return { id, label: text(domain.label, `${id} label`), appliesTo, assumptions, analyses };
  });
  distinct(domains.flatMap(domain => domain.appliesTo), 'appliesTo');
  return domains;
}

export const registry: DomainRegistry[] = parseRegistry(data);

export const registryFor = (templateId: string | null | undefined): DomainRegistry | undefined =>
  registry.find(domain => templateId != null && domain.appliesTo.includes(templateId));

/** The analyses that apply to one sort of design. */
export const analysesOf = (domain: DomainRegistry, templateId: string): AnalysisSpec[] =>
  domain.analyses.filter(analysis => !analysis.only || analysis.only.includes(templateId));

/** The analyses that bear on one node of a design's system tree. */
export function analysesForNode(templateId: string | null | undefined, nodeKey: string | undefined): AnalysisSpec[] {
  const domain = registryFor(templateId);
  return domain && nodeKey ? analysesOf(domain, templateId!).filter(analysis => analysis.nodes.includes(nodeKey)) : [];
}
