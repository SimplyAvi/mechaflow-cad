/* The decomposition templates are data (data/system-templates.json). This reads them
 * strictly, so a typo in the data fails loudly instead of dropping a part. A node with
 * children is a subassembly, any other is a part, and `item` marks a standard part. */

import data from '../../data/system-templates.json';
import { fields } from '../intent/templates';
import { WIRING_ROLES, type Fidelity, type WiringRole } from './documents';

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
/** Where a wire end goes on a part: the pin with a library pin role, or the pin of this name. `connector` narrows it to one connector of the part. */
export type PinRef = { role: string; connector?: string } | { pin: string; connector?: string };
/** How the electronics of a template are wired by Wire the arm: which plan nodes have each role, and the pin each wire end goes to. */
export interface TemplateWiring {
  /** Each role's plan node keys, as the path of keys from the top. A node proposed under one of them is tagged with the role; where two
   * are, the first that is placed fills it. */
  parts: Record<string, string[]>;
  /** By role, the named ends a wire can go to. */
  pins: Record<string, Record<string, PinRef>>;
}
/** A point of a starter layout. `atMm` is for the starter's own reach; `joint` is the axis it turns about. */
export interface StarterPoint { key: string; name: string; atMm: [number, number, number]; fixed: boolean; joint: 'X' | 'Y' | 'Z' | null }
/** A link or envelope of a starter layout. It stands for the template's top-level group `group` and takes its name. */
export interface StarterLink { group: string; name: string; from: string; to: string; widthMm: number; thicknessMm: number }
export interface StarterBox { group: string; name: string; at: string; sizeMm: [number, number, number] }
/** A layout drawn for a template, dragged into an assembly and then changed like any other. */
export interface StarterLayout {
  name: string;
  hint: string;
  /** The reach the positions are drawn for. A design that states a reach has the linked ones scaled to it. */
  reachMm: number;
  points: StarterPoint[];
  links: StarterLink[];
  boxes: StarterBox[];
}
export interface SystemTemplate {
  id: string;
  version: number;
  label: string;
  /** The `brief.templateId` values this tree is proposed for. */
  appliesTo: string[];
  nodes: TemplateNode[];
  /** For a template whose electronics Wire the arm wires. */
  wiring: TemplateWiring | null;
  /** For a template that comes drawn as a layout. */
  starter: StarterLayout | null;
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

const keyed = (value: unknown, where: string): Json => record(value, where, Object.keys(value && typeof value === 'object' ? value : {}));

function wiringOf(value: unknown, id: string, paths: string[]): TemplateWiring {
  const wiring = record(value, `${id} wiring`, ['note', 'parts', 'pins']);
  const parts = Object.fromEntries(Object.entries(keyed(wiring.parts, `${id} wiring parts`)).map(([role, keys]) => {
    if (!(WIRING_ROLES as readonly string[]).includes(role)) fail(`${id} wiring parts name the unknown role ${role}.`);
    // No key is a part the template plans no node for, such as a motion sensor: its pins are still named.
    const found = Array.isArray(keys) && !keys.length ? [] : list(keys, `${id} wiring part ${role}`).map(key => text(key, `${id} wiring part ${role}`));
    for (const key of found) if (!paths.includes(key)) fail(`${id} wiring part ${role} names the unknown node ${key}.`);
    return [role, found];
  }));
  const pins = Object.fromEntries(Object.entries(keyed(wiring.pins, `${id} wiring pins`)).map(([role, ends]) => {
    if (!(role in parts)) fail(`${id} wiring pins name the role ${role}, which no part fills.`);
    return [role, Object.fromEntries(Object.entries(keyed(ends, `${id} wiring pins ${role}`)).map(([name, ref]): [string, PinRef] => {
      const at = `${id} wiring pin ${role}/${name}`;
      const found = record(ref, at, ['role', 'pin', 'connector']);
      if ((found.role === undefined) === (found.pin === undefined)) fail(`${at} needs a pin role or a pin name, not both.`);
      const connector = found.connector === undefined ? {} : { connector: text(found.connector, `${at} connector`) };
      return [name, found.role !== undefined ? { role: text(found.role, at), ...connector } : { pin: text(found.pin, at), ...connector }];
    }))];
  }));
  return { parts, pins };
}

function starterOf(value: unknown, id: string, groups: TemplateNode[]): StarterLayout {
  const starter = record(value, `${id} starter`, ['name', 'hint', 'reachMm', 'points', 'links', 'boxes']);
  const size = (value: unknown, where: string): number => typeof value === 'number' && value > 0 ? value : fail(`${where} must be a size above zero.`);
  const triple = (value: unknown, where: string, one: (value: unknown, where: string) => number): [number, number, number] => {
    const items = list(value, where);
    return items.length === 3 ? items.map(item => one(item, where)) as [number, number, number] : fail(`${where} has three figures.`);
  };
  const figure = (value: unknown, where: string): number => Number.isFinite(value) ? value as number : fail(`${where} must be a number.`);
  const points = list(starter.points, `${id} starter points`).map((entry): StarterPoint => {
    const point = record(entry, `${id} starter point`, ['key', 'name', 'atMm', 'fixed', 'joint']);
    const key = text(point.key, `${id} starter point key`), at = `${id} starter point ${key}`;
    const joint = point.joint === undefined ? null : text(point.joint, `${at} joint`);
    if (joint !== null && !['X', 'Y', 'Z'].includes(joint)) fail(`${at} turns about X, Y or Z.`);
    return { key, name: text(point.name, `${at} name`), atMm: triple(point.atMm, `${at} atMm`, figure), fixed: point.fixed === true, joint: joint as StarterPoint['joint'] };
  });
  distinct(points.map(point => point.key), `${id} starter points`);
  const pointKey = (value: unknown, where: string): string => {
    const key = text(value, where);
    return points.some(point => point.key === key) ? key : fail(`${where} names the unknown point ${key}.`);
  };
  const stands = (value: unknown, where: string): { group: string; name: string } => {
    const key = text(value, `${where} group`), node = groups.find(node => node.key === key && node.children.length);
    return node ? { group: key, name: node.name } : fail(`${where} stands for the unknown group ${key}.`);
  };
  const links = list(starter.links, `${id} starter links`).map((entry): StarterLink => {
    const link = record(entry, `${id} starter link`, ['group', 'from', 'to', 'widthMm', 'thicknessMm']);
    const made = stands(link.group, `${id} starter link`), at = `${id} starter link ${made.group}`;
    const from = pointKey(link.from, at), to = pointKey(link.to, at);
    if (from === to) fail(`${at} joins two different points.`);
    return { ...made, from, to, widthMm: size(link.widthMm, at), thicknessMm: size(link.thicknessMm, at) };
  });
  const boxes = list(starter.boxes, `${id} starter boxes`).map((entry): StarterBox => {
    const box = record(entry, `${id} starter box`, ['group', 'at', 'sizeMm']);
    const made = stands(box.group, `${id} starter box`), at = `${id} starter box ${made.group}`;
    return { ...made, at: pointKey(box.at, at), sizeMm: triple(box.sizeMm, `${at} sizeMm`, size) };
  });
  distinct([...links, ...boxes].map(item => item.group), `${id} starter groups`);
  return { name: text(starter.name, `${id} starter name`), hint: text(starter.hint, `${id} starter hint`), reachMm: size(starter.reachMm, `${id} starter reachMm`), points, links, boxes };
}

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
    const template = record(value, 'template', ['id', 'version', 'label', 'appliesTo', 'nodes', 'wiring', 'starter']);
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
    const paths = (items: TemplateNode[], above: string): string[] => items.flatMap(node => [`${above}${node.key}`, ...paths(node.children, `${above}${node.key}/`)]);
    return {
      id, version, label: text(template.label, `${id} label`), appliesTo, nodes: tree,
      wiring: template.wiring === undefined ? null : wiringOf(template.wiring, id, paths(tree, '')),
      starter: template.starter === undefined ? null : starterOf(template.starter, id, tree),
    };
  });
  distinct(templates.map(template => template.id), 'templates');
  distinct(templates.flatMap(template => template.appliesTo), 'appliesTo');
  return { library: { id: text(library.id, 'library id'), version: text(library.version, 'library version') }, standardItems, digits, templates };
}

export const systemTemplates: SystemTemplates = parseSystemTemplates(data);

/** The arm template's wiring map: the plan the wiring follows for every design. */
export const armTemplateWiring: TemplateWiring = systemTemplates.templates.find(template => template.id === 'arm-industrial')?.wiring
  ?? fail('the industrial arm template has no wiring map.');
/** The plan node keys the arm template gives a role. */
export const armTemplateNodeKeys = (role: WiringRole): readonly string[] => armTemplateWiring.parts[role] ?? [];
/** The role a proposed node is tagged with, by its key. A controller is one in whichever template it is in. */
export const templateWiringRole = (nodeKey: string): WiringRole | undefined =>
  WIRING_ROLES.find(role => armTemplateNodeKeys(role).includes(nodeKey));

/** The tree proposed for a design brief's template, if there is one. */
export const systemTemplateFor = (templateId: string | null | undefined): SystemTemplate | undefined =>
  systemTemplates.templates.find(template => templateId != null && template.appliesTo.includes(templateId));
