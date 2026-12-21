/* The machine's mass budget: everything drawn and placed in an assembly added up against what the whole machine
 * may weigh, split by what rides on the moving arm and what stays on the back, and by how firm each figure is.
 * It reuses the part weights the rest of the app reads (`partWeight`), the layout's own reading of what each joint
 * carries (`beyondOf`) and the same stand-in rules the joint torques use, so the budget and the torques never
 * weigh a link two ways. See docs/layout.md. */
import type { StatedNeed } from '../checks/types';
import { kilograms, stated } from '../library/motorTorque';
import type { LibraryView } from '../library/view';
import { resolvePart, type AssemblyDocument, type Layout, type StandIn } from '../precision/documents';
import { massPending, partWeight, weightBasisNames } from '../precision/massProperties';
import type { Rebuilt } from '../precision/partSolid';
import { routeCable } from './cables';
import { beyondOf, isBox, isLink, layoutOf, linkLengthMm, standInOf } from './geometry';
import { DEFAULT_LINK_MATERIAL_ID, linkKg, linkMaterial } from './hollow';
import { carriersOf, mountOf } from './mounts';

/** What a wearable arm is held to where nothing else is stated: the machine, tools included, for one arm. */
export const WEARABLE_TARGET_KG = 5;

/** How a stand-in's mass is known: stated outright, from its material's mass for each metre, from its size as the tube or material
 * set for it, or estimated from its size as solid PLA. */
export type StandInBasis = 'stated' | 'material' | 'sized' | 'estimate';

/** What a stand-in weighs and on what it rests, or null for an envelope with no stated mass. A stated mass comes first, then a link's
 * mass for each metre, then its size: as the tube and material set for it, else as solid PLA. */
export function standInMass(layout: Layout, item: StandIn): { kg: number; basis: StandInBasis } | null {
  if (item.massKg !== undefined) return { kg: item.massKg, basis: 'stated' };
  if (!isLink(item)) return null;
  const lengthMm = linkLengthMm(layout, item);
  if (item.kgPerMetre !== undefined) return { kg: item.kgPerMetre * lengthMm / 1000, basis: 'material' };
  const sized = linkKg(lengthMm, item);
  return { kg: sized.kg, basis: sized.hollow || sized.material.materialId !== DEFAULT_LINK_MATERIAL_ID ? 'sized' : 'estimate' };
}

/** Whether a stand-in's own figure, stated or from its mass for each metre, speaks for a part in its place until the part has a
 * measured weight: the part's estimate never replaces it. */
export const standInSpeaks = (layout: Layout, item: StandIn | undefined): boolean =>
  item !== undefined && ['stated', 'material'].includes(standInMass(layout, item)?.basis ?? 'estimate');

/** A chosen part is a placed part or a stand-in whose mass is stated or follows from its material; an allowance is a stated mass kept
 * as room for something not chosen; an estimate is a link weighed from its size alone as solid PLA. */
export type MassKind = 'part' | 'stated' | 'allowance' | 'estimate';
export const massKindNames: Readonly<Record<MassKind, string>> = { part: 'Placed part', stated: 'Stated', allowance: 'Allowance', estimate: 'Estimate' };
/** The kinds that are a chosen part, as against an allowance or an estimate. */
export const isChosen = (kind: MassKind): boolean => kind === 'part' || kind === 'stated';

export type MassSide = 'arm' | 'back';

export interface MassLine {
  id: string;
  name: string;
  kg: number;
  side: MassSide;
  kind: MassKind;
  /** What the figure rests on, as a short phrase. */
  basis: string;
  /** What to select in the Layout panel to change it, or null for a placed part. */
  standInId: string | null;
  cableId: string | null;
}

export type TargetSource = 'requirement' | 'set' | 'default';

export interface MassBudget {
  /** Heaviest first. */
  lines: MassLine[];
  totalKg: number;
  armKg: number;
  backKg: number;
  /** The total by how firm each figure is. */
  byKind: Record<MassKind, number>;
  /** Carried or drawn with no mass yet, so the total is only a floor. */
  missing: string[];
  /** The same, with what to select in the Layout panel to give each its mass: null for a placed part, which is changed in its own part. */
  gaps: { name: string; standInId: string | null; cableId: string | null }[];
  /** Placed parts still being built, so their weight is not known yet. */
  pending: string[];
  /** What the whole machine may weigh, and who said so, or null where nothing does. */
  target: { kg: number; source: TargetSource } | null;
  /** What the target is where none is stated or set: the 5 kg of a wearable arm, or null for any other machine. */
  defaultKg: number | null;
  /** The target less the total: below zero the machine is over. */
  marginKg: number | null;
}

/** Whether the design is worn: drawn round a measured arm, or briefed as a human or prosthetic one. */
export const isWearable = (assembly: AssemblyDocument): boolean =>
  assembly.measuredReference !== undefined || assembly.brief?.templateId === 'arm-human';

/** What the whole machine may weigh: the weight limit the design states, else the one set on the layout, else
 * 5 kg for a wearable arm. */
export function massTarget(assembly: AssemblyDocument, needs: ReadonlyMap<string, StatedNeed>): MassBudget['target'] {
  const asked = kilograms(stated(needs, 'weight-limit') ?? stated(needs, 'mass-budget'));
  if (asked !== null && asked > 0) return { kg: asked, source: 'requirement' };
  const set = layoutOf(assembly).massTargetKg;
  if (set !== undefined) return { kg: set, source: 'set' };
  return isWearable(assembly) ? { kg: WEARABLE_TARGET_KG, source: 'default' } : null;
}

/** The links and points that some joint moves. Everything else stays on the ground side of every joint: the back. */
function moving(layout: Layout): { links: Set<string>; points: Set<string> } {
  const out = { links: new Set<string>(), points: new Set<string>() };
  for (const point of layout.points) {
    if (!point.joint) continue;
    const beyond = beyondOf(layout, point.id);
    if (!beyond.ok) continue;
    beyond.links.forEach(id => out.links.add(id));
    beyond.points.forEach(id => out.points.add(id));
  }
  return out;
}

export interface BudgetContext {
  needs: ReadonlyMap<string, StatedNeed>;
  rebuilt: Rebuilt;
  library: LibraryView;
}

/** Add up the machine: the placed parts, the stand-ins that have no part weighed in their place, and the cables. A mass
 * stated for a stand-in, or its mass for each metre, speaks until its part has a measured weight, as it does for the joints;
 * a stand-in with a part weighed is not counted again. */
export function massBudget(assembly: AssemblyDocument, { needs, rebuilt, library }: BudgetContext): MassBudget {
  const layout = layoutOf(assembly), rides = moving(layout), carriers = carriersOf(assembly);
  const standInRides = (id: string): boolean => {
    const item = standInOf(layout, id);
    return item !== undefined && (isLink(item) ? rides.links.has(id) : isBox(item) && rides.points.has(item.shape.atId));
  };
  const instanceSide = (id: string, seen = new Set<string>()): MassSide => {
    const instance = assembly.instances.find(item => item.id === id), mount = instance && mountOf(instance);
    if (mount) return (mount.pointId !== undefined ? rides.points.has(mount.pointId) : standInRides(mount.standInId)) ? 'arm' : 'back';
    const carrier = carriers.get(id);
    return carrier !== undefined && carrier !== id && !seen.has(carrier) ? instanceSide(carrier, seen.add(id)) : 'back';
  };

  const lines: MassLine[] = [], missing: string[] = [], gaps: MassBudget['gaps'] = [], pending: string[] = [], weighed = new Set<string>();
  for (const instance of assembly.instances) {
    const part = resolvePart(assembly, instance.reference);
    if (massPending(part, rebuilt)) { pending.push(instance.name); continue; }
    const weight = part.body ? partWeight(part, rebuilt, library) : null;
    const standInId = mountOf(instance)?.standInId, item = standInId === undefined ? undefined : standInOf(layout, standInId);
    // A stand-in's own figure still speaks for a part that has none.
    if (weight === null) {
      if (standInId === undefined) { missing.push(instance.name); gaps.push({ name: instance.name, standInId: null, cableId: null }); }
      continue;
    }
    if (part.measuredMassKg === undefined && standInSpeaks(layout, item)) continue;
    if (standInId !== undefined) weighed.add(standInId);
    lines.push({ id: instance.id, name: instance.name, kg: weight.kg, side: instanceSide(instance.id), kind: 'part', basis: weightBasisNames[weight.basis], standInId: standInId ?? null, cableId: null });
  }

  for (const item of layout.standIns) {
    if (weighed.has(item.id)) continue;
    const mass = standInMass(layout, item);
    if (!mass) { missing.push(item.name); gaps.push({ name: item.name, standInId: item.id, cableId: null }); continue; }
    const kind: MassKind = mass.basis === 'estimate' ? 'estimate' : item.allowance ? 'allowance' : 'stated';
    const basis = mass.basis === 'estimate' ? 'Solid PLA from size' : item.allowance ? 'Allowance' : mass.basis === 'material' ? 'From its mass per metre'
      : mass.basis === 'sized' ? `${isLink(item) && item.shape.hollow ? 'Tube' : 'Bar'} in ${linkMaterial(item).name} from size` : 'Stated';
    lines.push({ id: item.id, name: item.name, kg: mass.kg, side: standInRides(item.id) ? 'arm' : 'back', kind, basis, standInId: item.id, cableId: null });
  }

  for (const cable of layout.cables) {
    if (cable.kgPerMetre === undefined) { missing.push(cable.name); gaps.push({ name: cable.name, standInId: null, cableId: cable.id }); continue; }
    const route = routeCable(layout, cable);
    // Each run belongs to the arm when it reaches a point the arm carries, and so does the bend round a pulley that does.
    let armMm = 0, backMm = 0;
    for (const segment of route.segments) {
      const length = segment.from.distanceTo(segment.to);
      if (rides.points.has(segment.fromId) || rides.points.has(segment.toId)) armMm += length; else backMm += length;
    }
    for (const bend of route.bends) {
      const length = bend.radiusMm * bend.wrapRad;
      if (rides.points.has(bend.pointId)) armMm += length; else backMm += length;
    }
    const mass = (mm: number) => cable.kgPerMetre! * mm / 1000;
    const whole = { name: cable.name, kind: 'stated' as const, basis: 'From its mass per metre', standInId: null, cableId: cable.id };
    if (armMm > 0) lines.push({ ...whole, id: `${cable.id}:arm`, kg: mass(armMm), side: 'arm' });
    if (backMm > 0) lines.push({ ...whole, id: `${cable.id}:back`, kg: mass(backMm), side: 'back' });
  }

  lines.sort((a, b) => b.kg - a.kg || a.name.localeCompare(b.name));
  const sum = (keep: (line: MassLine) => boolean) => lines.filter(keep).reduce((total, line) => total + line.kg, 0);
  const totalKg = sum(() => true), target = massTarget(assembly, needs);
  return {
    lines, totalKg, armKg: sum(line => line.side === 'arm'), backKg: sum(line => line.side === 'back'),
    byKind: { part: sum(line => line.kind === 'part'), stated: sum(line => line.kind === 'stated'), allowance: sum(line => line.kind === 'allowance'), estimate: sum(line => line.kind === 'estimate') },
    missing, gaps, pending, target, defaultKg: isWearable(assembly) ? WEARABLE_TARGET_KG : null, marginKg: target ? target.kg - totalKg : null,
  };
}

/** Whether there is anything drawn to weigh: the budget is shown for a layout, not for every assembly. */
export const hasMassToBudget = (assembly: AssemblyDocument): boolean => {
  const layout = layoutOf(assembly);
  return layout.standIns.length > 0 || layout.cables.length > 0;
};
