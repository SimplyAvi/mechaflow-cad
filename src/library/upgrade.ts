/* Moving a design from one library version to a newer one, on purpose. The difference is
 * shown first; applying it repoints every placement and keeps their positions, mates and
 * stated demands. Nothing here runs by itself. */
import { isMarked, markWorn } from '../measure/share';
import { validateDocument } from '../precision/documentFile';
import {
  canonicalJson, identity, referenceTo, resolvePart, sameReference,
  type AssemblyChange, type AssemblyDocument, type AssemblyInstance, type Mate, type PartDocument, type PartReference, type Port, type SystemNode, isPrintSetup } from '../precision/documents';
import { studyFor } from '../precision/studies';
import { massText } from '../precision/AssemblyPanels';
import { partMassKg } from '../precision/massProperties';
import { featureSize } from '../precision/model';
import { directionText } from '../precision/printing';
import { processes } from '../precision/processRules';
import { pruneWiring } from '../precision/wiring';
import { quantities, usd } from './catalog';
import { supplyOf } from './motorTorque';
import { partFromRecord, refKey, type LibraryRecord, type LibraryRef } from './records';
import { amount, checkSelection, verdictLabels } from './selection';

export interface DiffRow { label: string; before: string; after: string }

const NONE = 'none';

const processText = ({ manufacturing: setup }: PartDocument): string => !setup ? NONE : [
  processes[setup.process].shortName,
  `${directionText(setup.buildDirection)} ${isPrintSetup(setup) ? 'up' : 'direction'}`,
  ...isPrintSetup(setup) ? [`${setup.layerHeightMm} mm layers`] : [],
  ...setup.process === 'fdm' ? [`${setup.infillPercent}% infill`] : [],
  ...'machine' in setup && setup.machine ? [setup.machine.name] : [],
  ...'feedstock' in setup ? [setup.feedstock] : [],
].join(', ');
const size = (part: PartDocument): string => {
  const feature = part.features.find(item => item.id === part.body?.featureId);
  if (feature?.kind === 'imported-primitive') return `${featureSize(feature.primitive).map(value => Math.round(value * 100) / 100).join(' × ')} mm`;
  if (feature?.kind === 'extrude') return `extruded ${feature.depthMm} mm`;
  if (feature?.kind === 'revolve') return `revolved ${feature.angleDeg}°`;
  if (feature?.kind === 'loft') return `lofted through ${feature.sketchIds.length} profiles`;
  return NONE;
};

/** A connector is what is wired, so its pins and type are facts of the version too. */
const portText = (port: Port): string => port.kind === 'electrical'
  ? `${port.name} (${port.pins.join(', ')}${port.connector ? `; ${port.connector}` : ''})` : port.name;

/** The facts of one version, named so that two versions line up. */
function facts(record: LibraryRecord): Map<string, string> {
  const part = partFromRecord(record);
  const rows = new Map<string, string>([['Name', record.name], ['Overall size', size(part)]]);
  if (record.tier === 'standard') {
    const { item } = record;
    rows.set('Designation', item.designation);
    for (const [label, value] of item.facts) rows.set(label, value);
    for (const rating of item.ratings) rows.set(rating.label, rating.min === undefined ? amount(rating.quantity, rating.limit) : `${rating.min} to ${amount(rating.quantity, rating.limit)}`);
    rows.set('Mass', item.mass ? `${item.mass.g} g` : 'no published mass');
    rows.set('Unit price', item.price ? usd(item.price.amountUsd) : 'not priced');
    rows.set('Ports', part.ports.map(portText).join(', ') || NONE);
  } else {
    const mass = partMassKg(part);
    rows.set('Material', part.material?.name ?? NONE);
    if (mass !== null) rows.set('Mass', massText(mass));
    rows.set('Process', processText(part));
    rows.set('Features', part.features.map(feature => feature.name).join(', ') || NONE);
    rows.set('Ports', part.ports.map(portText).join(', ') || NONE);
    rows.set('Color', part.body?.color ?? NONE);
  }
  return rows;
}

/** What differs between two versions. A change only to the solid's details is said as such. */
export function recordDiff(from: LibraryRecord, to: LibraryRecord): DiffRow[] {
  const before = facts(from), after = facts(to);
  const rows = [...new Set([...before.keys(), ...after.keys()])].flatMap(label => {
    const row = { label, before: before.get(label) ?? NONE, after: after.get(label) ?? NONE };
    return row.before === row.after ? [] : [row];
  });
  const shape = (record: LibraryRecord) => canonicalJson(partFromRecord(record).features.map(feature => ({ ...feature, id: '' })));
  if (shape(from) !== shape(to) && !rows.some(row => row.label === 'Overall size' || row.label === 'Features')) {
    rows.push({ label: 'Shape', before: `as in version ${from.version}`, after: `changed in version ${to.version}` });
  }
  const ports = (record: LibraryRecord) => canonicalJson(partFromRecord(record).ports);
  if (ports(from) !== ports(to) && !rows.some(row => row.label === 'Ports')) {
    rows.push({ label: 'Port positions', before: `as in version ${from.version}`, after: `changed in version ${to.version}` });
  }
  return rows;
}

const holds = (part: PartDocument, ref: LibraryRef) => part.source.kind === 'library' && refKey(part.source) === refKey(ref);
export const usesVersion = (assembly: AssemblyDocument, ref: LibraryRef): boolean => assembly.parts.some(part => holds(part, ref));

/** What upgrading would mean for this assembly in particular. */
export function upgradeEffects(assembly: AssemblyDocument, from: LibraryRef, to: LibraryRecord): string[] {
  const next = partFromRecord(to);
  const ports = new Set(next.ports.map(port => port.id));
  const pins = new Map(next.ports.filter(port => port.kind === 'electrical').map(port => [port.id, port.pins]));
  const placed = assembly.instances.filter(instance => holds(resolvePart(assembly, instance.reference), from));
  const effects = [`${placed.length} placed ${placed.length === 1 ? 'copy is' : 'copies are'} replaced; positions, mates and stated demands stay.`];
  for (const instance of placed) {
    for (const mate of assembly.mates) {
      if (mate.ends.some(end => end.instanceId === instance.id && end.portId !== null && !ports.has(end.portId))) {
        effects.push(`The mate “${mate.name}” uses a port the new version lacks. It keeps its place but no longer names the port.`);
      }
    }
    const lost = assembly.nets.flatMap(net => net.pins).filter(end => end.instanceId === instance.id && !pins.get(end.portId)?.includes(end.pin));
    if (lost.length) effects.push(`${instance.name}: the new version lacks wired ${lost.length === 1 ? 'pin' : 'pins'} ${lost.map(end => end.pin).join(', ')}. ${lost.length === 1 ? 'It is' : 'They are'} disconnected.`);
    if (studyFor(assembly, instance.id)) effects.push(`${instance.name}: its study is kept. Check its fixtures and loads against the new shape.`);
    if (to.tier !== 'standard' || !instance.demand) continue;
    const then = checkSelection(to.item, instance.demand, supplyOf(assembly).supplyV);
    const over = then.checks.filter(check => check.state === 'over').map(check => quantities[check.quantity].label.toLowerCase());
    effects.push(`${instance.name}: the selection check becomes “${verdictLabels[then.verdict]}”${over.length ? ` (${over.join(', ')})` : ''}.`);
  }
  return effects;
}

const NUMBERED = / \(\d+\)$/;

/** The assembly with every use of one version replaced by another. */
export function upgradeAssembly(assembly: AssemblyDocument, from: LibraryRef, to: LibraryRecord): AssemblyDocument {
  const old = assembly.parts.filter(part => holds(part, from));
  if (!old.length) return assembly;
  const made = partFromRecord(to), part = old.some(isMarked) ? markWorn(made) : made;
  const ports = new Set(part.ports.map(port => port.id));
  const reference = referenceTo(part);
  const replaced = (current: PartReference) => old.some(item => sameReference(referenceTo(item), current));
  const moved = new Set<string>();
  const instance = (value: AssemblyInstance): AssemblyInstance => {
    if (!replaced(value.reference)) return value;
    moved.add(value.id);
    // A name the library gave follows the new version; one the user or a template gave stays.
    const suffix = NUMBERED.exec(value.name)?.[0] ?? '';
    const given = old.some(item => item.name === value.name.slice(0, value.name.length - suffix.length));
    return { ...value, name: given ? `${part.name}${suffix}` : value.name, reference };
  };
  const node = (value: SystemNode): SystemNode => value.part && replaced(value.part) ? { ...value, part: reference } : value;
  const next = structuredClone(assembly);
  next.parts = [...next.parts.filter(item => !holds(item, from) && item.versionId !== part.versionId), part];
  next.instances = next.instances.map(instance);
  next.nodes = next.nodes.map(node);
  const mate = (value: Mate): Mate => ({
    ...value,
    ends: value.ends.map(end => moved.has(end.instanceId) && end.portId !== null && !ports.has(end.portId) ? { ...end, portId: null } : end) as Mate['ends'],
  });
  next.mates = next.mates.map(mate);
  // Proposals follow too, so one still pending does not bring the old version back and
  // one already accepted can still be undone.
  const map = <T,>(item: T | null, use: (item: T) => T): T | null => item === null ? null : use(item);
  const change = (value: AssemblyChange): AssemblyChange => {
    switch (value.collection) {
      case 'parts': {
        const swap = (item: PartDocument) => holds(item, from) ? part : item;
        return { ...value, before: map(value.before, swap), after: map(value.after, swap) };
      }
      case 'instances': return { ...value, before: map(value.before, instance), after: map(value.after, instance) };
      case 'nodes': return { ...value, before: map(value.before, node), after: map(value.after, node) };
      case 'mates': return { ...value, before: map(value.before, mate), after: map(value.after, mate) };
      // Studies name components and mates, whose ids an update keeps.
      default: return value;
    }
  };
  next.proposals = next.proposals.map(proposal => ({ ...proposal, changes: proposal.changes.map(change) }));
  pruneWiring(next);
  next.revision++;
  next.versionId = identity();
  validateDocument(next);
  return next;
}
