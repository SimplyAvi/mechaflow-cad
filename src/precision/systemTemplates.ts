/* The decomposition templates are data (data/system-templates.json). This reads them
 * strictly, so a typo in the data fails loudly instead of dropping a part. A node with
 * children is a subassembly, any other is a part, and `item` marks a standard part. */

import data from '../../data/system-templates.json';
import { fields } from '../intent/templates';
import type { Fidelity } from './documents';

export const fidelities: readonly Fidelity[] = ['placeholder', 'approximate', 'detailed'];

export interface TemplateNode {
  key: string;
  name: string;
  role: string;
  fidelity: Fidelity;
  /** Ids of the requirements that bear on this node. Only those the brief records are linked. */
  requirements: string[];
  /** A standard part: the library item it is, with no size chosen. */
  item: string | null;
  /** Included only when the design has this digit. */
  digit: string | null;
  /** Included only when the design has at least this many fingers, whichever they are. */
  finger: number | null;
  /** Included only for these `brief.templateId` values, so one template covers its variants. */
  only: string[] | null;
  children: TemplateNode[];
}
export interface SystemTemplate {
  id: string;
  version: number;
  label: string;
  /** The `brief.templateId` values this tree is proposed for. */
  appliesTo: string[];
  nodes: TemplateNode[];
}
export interface Digit { id: string; cue: RegExp }
export interface SystemTemplates {
  library: { id: string; version: string };
  standardItems: Record<string, string>;
  digits: Digit[];
  templates: SystemTemplate[];
}

type Json = Record<string, unknown>;
const fail = (message: string): never => { throw Error(`System templates: ${message}`); };

function record(value: unknown, where: string, allowed: string[]): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail(`${where} must be an object.`);
  const unknown = Object.keys(value).filter(key => !allowed.includes(key));
  if (unknown.length) fail(`${where} has unknown field ${unknown.join(', ')}.`);
  return value as Json;
}
const list = (value: unknown, where: string): unknown[] =>
  Array.isArray(value) && value.length ? value : fail(`${where} must be a non-empty list.`);
const text = (value: unknown, where: string): string =>
  typeof value === 'string' && value.trim() ? value : fail(`${where} must be text.`);
function distinct(values: string[], where: string): void {
  const repeated = values.find((value, i) => values.indexOf(value) !== i);
  if (repeated !== undefined) fail(`${where} repeats ${repeated}.`);
}

const requirementIds = new Set(['kind', ...Object.keys(fields)]);

export function parseSystemTemplates(raw: unknown): SystemTemplates {
  const root = record(raw, 'the file', ['library', 'standardItems', 'digits', 'fragments', 'templates']);
  const library = record(root.library, 'library', ['id', 'version']);
  const items = record(root.standardItems, 'standardItems', Object.keys(root.standardItems ?? {}));
  const standardItems = Object.fromEntries(Object.entries(items).map(([id, name]) => [id, text(name, `standard item ${id}`)]));
  const digits = list(root.digits, 'digits').map((value, i): Digit => {
    const digit = record(value, `digit ${i + 1}`, ['id', 'cue']);
    return { id: text(digit.id, 'digit id'), cue: new RegExp(text(digit.cue, 'digit cue'), 'i') };
  });
  distinct(digits.map(digit => digit.id), 'digits');
  const fragments = record(root.fragments, 'fragments', Object.keys(root.fragments ?? {}));

  const nodes = (value: unknown, where: string, used: string[]): TemplateNode[] => {
    const out = list(value, where).flatMap((entry): TemplateNode[] => {
      if (entry && typeof entry === 'object' && 'use' in entry) {
        const name = text(record(entry, where, ['use']).use, `${where} fragment name`);
        if (used.includes(name)) fail(`fragment ${name} includes itself.`);
        if (!(name in fragments)) fail(`${where} uses the unknown fragment ${name}.`);
        return nodes(fragments[name], `fragment ${name}`, [...used, name]);
      }
      const node = record(entry, where, ['key', 'name', 'role', 'fidelity', 'requirements', 'item', 'digit', 'finger', 'only', 'children']);
      const key = text(node.key, `${where} node key`);
      const at = `${where}/${key}`;
      // Keys become part of record identities, joined by "/".
      if (!/^[a-z0-9-]+$/.test(key)) fail(`${at}: keys use lower-case letters, digits and hyphens.`);
      const fidelity = (node.fidelity ?? 'placeholder') as Fidelity;
      if (!fidelities.includes(fidelity)) fail(`${at} has an unknown fidelity.`);
      const requirements = node.requirements === undefined ? [] : list(node.requirements, `${at} requirements`).map(id => text(id, at));
      for (const id of requirements) if (!requirementIds.has(id)) fail(`${at} names the unknown requirement ${id}.`);
      const item = node.item === undefined ? null : text(node.item, `${at} item`);
      if (item && !(item in standardItems)) fail(`${at} names the unknown standard item ${item}.`);
      if (item && node.children !== undefined) fail(`${at} cannot be a standard part and have children.`);
      const digit = node.digit === undefined ? null : text(node.digit, `${at} digit`);
      if (digit && !digits.some(known => known.id === digit)) fail(`${at} names the unknown digit ${digit}.`);
      const finger = node.finger === undefined ? null : Number(node.finger);
      if (finger !== null && !(Number.isInteger(finger) && finger > 0)) fail(`${at}: finger is a whole number above zero.`);
      const only = node.only === undefined ? null : list(node.only, `${at} only`).map(id => text(id, at));
      return [{
        key, name: text(node.name, `${at} name`), role: text(node.role, `${at} role`), fidelity, requirements, item, digit, finger, only,
        children: node.children === undefined ? [] : nodes(node.children, at, used),
      }];
    });
    distinct(out.map(node => node.key), where);
    return out;
  };

  const templates = list(root.templates, 'templates').map((value): SystemTemplate => {
    const template = record(value, 'template', ['id', 'version', 'label', 'appliesTo', 'nodes']);
    const id = text(template.id, 'template id');
    const version = Number.isInteger(template.version) && Number(template.version) > 0
      ? Number(template.version) : fail(`${id} needs a whole version number.`);
    const tree = nodes(template.nodes, id, []);
    // Names are how people tell nodes apart, so a tree may not repeat one.
    const names = (items: TemplateNode[]): string[] => items.flatMap(node => [node.name, ...names(node.children)]);
    distinct(names(tree), `${id} names`);
    const appliesTo = list(template.appliesTo, `${id} appliesTo`).map(item => text(item, id));
    const stray = (items: TemplateNode[]): string | undefined => items.flatMap(node => node.only ?? []).find(item => !appliesTo.includes(item))
      ?? items.map(node => stray(node.children)).find(Boolean);
    const unknown = stray(tree);
    if (unknown) fail(`${id} limits a node to ${unknown}, which it does not apply to.`);
    return { id, version, label: text(template.label, `${id} label`), appliesTo, nodes: tree };
  });
  distinct(templates.map(template => template.id), 'templates');
  distinct(templates.flatMap(template => template.appliesTo), 'appliesTo');
  return { library: { id: text(library.id, 'library id'), version: text(library.version, 'library version') }, standardItems, digits, templates };
}

export const systemTemplates: SystemTemplates = parseSystemTemplates(data);

/** The tree proposed for a design brief's template, if there is one. */
export const systemTemplateFor = (templateId: string | null | undefined): SystemTemplate | undefined =>
  systemTemplates.templates.find(template => templateId != null && template.appliesTo.includes(templateId));
