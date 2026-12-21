/* The changes a user makes to a layout. Each returns a validated copy of the assembly, with what
 * stands on the layout moved along and its joints mated, so one change is one Undo step. */
import { Vector3 } from 'three';
import { ratingOf, type LibraryItem } from '../library/catalog';
import { editDocument } from '../precision/documentFile';
import { identity, type AssemblyDocument, type CableDrive, type CableFitting, type HollowSection, type CableRope, type Layout, type LayoutCable, type LayoutPoint, type StandIn, type SystemNode } from '../precision/documents';
import type { Vec3 } from '../precision/model';
import { renameNode } from '../precision/systemTree';
import {
  AXES, DEFAULT_BOX_MM, DEFAULT_THICKNESS_MM, DEFAULT_WIDTH_MM, EMPTY_LAYOUT, isLink, layoutOf, linksAt, otherEnd, pointOf, standInOf, tidyVec,
} from './geometry';
import { parentEnds, settleLayout } from './mounts';

export function changeLayout(assembly: AssemblyDocument, change: (layout: Layout, draft: AssemblyDocument) => void): AssemblyDocument {
  return editDocument(assembly, draft => {
    const before = layoutOf(assembly), layout = structuredClone(before === EMPTY_LAYOUT ? { points: [], standIns: [], cables: [] } : before);
    change(layout, draft);
    // A fitting goes when its cable no longer runs through its point.
    for (const cable of layout.cables) {
      if (!cable.fittings) continue;
      cable.fittings = cable.fittings.filter(fitting => cable.via.includes(fitting.pointId));
      if (!cable.fittings.length) delete cable.fittings;
    }
    // A cable is wound by a turning joint, so it is let go when that joint is not one any more.
    for (const cable of layout.cables) {
      if (cable.drive && pointOf(layout, cable.drive.pointId)?.joint?.kind !== 'turns') delete cable.drive;
    }
    if (layout.points.length || layout.standIns.length || layout.cables.length) draft.layout = layout;
    else delete draft.layout;
    settleLayout(draft, assembly);
  });
}

/** The most load a person is taken to hold in the hand, kg: a tonne, which the document format allows. */
export const MOST_LIFT_KG = 1000;

/** Set the load a person holds in the hand when the motors of an arm are checked for lifting, kg, or take it back to 25 lb with null. */
export function setLiftLoad(assembly: AssemblyDocument, kg: number | null): AssemblyDocument {
  if (kg !== null && !(kg > 0 && kg <= MOST_LIFT_KG)) throw Error('The load in the hand is more than nothing and at most a tonne.');
  return editDocument(assembly, draft => {
    if (kg === null) delete draft.liftLoadKg;
    else draft.liftLoadKg = kg;
  });
}

/** "Joint 3": numbered past the highest one so far, so a removed name is not reused. */
function nextName(items: { name: string }[], label: string): string {
  const used = items.map(item => Number(new RegExp(`^${label} (\\d+)$`).exec(item.name)?.[1] ?? 0));
  return `${label} ${Math.max(0, ...used) + 1}`;
}

/** The first point of a layout is fixed to the ground. */
function newPoint(layout: Layout, atMm: Vec3, more: Partial<LayoutPoint> = {}): LayoutPoint {
  const point: LayoutPoint = { id: identity(), name: nextName(layout.points, 'Point'), atMm: tidyVec(atMm), ...!layout.points.length && { fixed: true as const }, ...more };
  layout.points.push(point);
  return point;
}

/** Name a point after what it is once it becomes a joint, unless the user named it. */
function makeJoint(layout: Layout, point: LayoutPoint, axis: Vec3, kind: 'turns' | 'slides' = 'turns'): void {
  if (/^Point \d+$/.test(point.name)) point.name = nextName(layout.points, 'Joint');
  point.joint = { kind, axis };
}

/** Where one end of a new link goes: a point of the layout, or a new one at a position. */
export type End = { pointId: string } | { atMm: Vec3 };

/** Draw a link, either way along a chain. A joint turning about `axis` goes where it meets the end of
 * another link, and at its end nearer the ground when nothing is there yet. */
export function addLink(assembly: AssemblyDocument, from: End, to: End, axis: Vec3 = AXES.Y): { assembly: AssemblyDocument; standInId: string; toId: string } {
  const standInId = identity();
  let toId = '';
  const next = changeLayout(assembly, layout => {
    const at = (end: End) => {
      if (!('pointId' in end)) return newPoint(layout, end.atMm);
      const found = pointOf(layout, end.pointId);
      if (!found) throw Error('That point is no longer in the layout.');
      return found;
    };
    const start = at(from), finish = at(to);
    if (start.id === finish.id || new Vector3(...start.atMm).distanceTo(new Vector3(...finish.atMm)) < 1) throw Error('A link needs two points that are apart.');
    const parents = parentEnds(layout), meeting = [start, finish].map(point => linksAt(layout, point.id));
    toId = finish.id;
    layout.standIns.push({
      id: standInId, name: nextName(layout.standIns, 'Link'),
      shape: { kind: 'link', from: start.id, to: finish.id, widthMm: DEFAULT_WIDTH_MM, thicknessMm: DEFAULT_THICKNESS_MM },
    });
    const nearId = parentEnds(layout).get(standInId) ?? start.id;
    [start, finish].forEach((point, i) => {
      const links = meeting[i]!;
      const endsHere = links.length === 1 && (parents.get(links[0]!.id) ?? links[0]!.shape.from) !== point.id;
      if (!point.joint && (endsHere || (!links.length && point.id === nearId))) makeJoint(layout, point, axis);
    });
  });
  return { assembly: next, standInId, toId };
}

/** Stand an envelope on a point, or on a new one. */
export function addBox(assembly: AssemblyDocument, at: End, sizeMm: Vec3 = DEFAULT_BOX_MM): { assembly: AssemblyDocument; standInId: string } {
  const standInId = identity();
  const next = changeLayout(assembly, layout => {
    // The first thing of a layout rests on the ground, so its middle is half its height up.
    const point = 'pointId' in at ? pointOf(layout, at.pointId) : newPoint(layout, at.atMm);
    if (!point) throw Error('That point is no longer in the layout.');
    layout.standIns.push({ id: standInId, name: nextName(layout.standIns, 'Box'), shape: { kind: 'box', atId: point.id, sizeMm } });
  });
  return { assembly: next, standInId };
}

export const DEFAULT_TENSION_N = 10;
/** Run a cable from the first point, over the others as pulleys, to the last. */
export function addCable(assembly: AssemblyDocument, via: string[], tensionN = DEFAULT_TENSION_N): { assembly: AssemblyDocument; cableId: string } {
  const cableId = identity();
  if (via.length < 2) throw Error('A cable needs a point at each end.');
  const next = changeLayout(assembly, layout => {
    layout.cables.push({ id: cableId, name: nextName(layout.cables, 'Cable'), via, tensionN });
  });
  return { assembly: next, cableId };
}

/** A point on its own, such as a frame anchor. */
export function addPoint(assembly: AssemblyDocument, atMm: Vec3, more: Partial<LayoutPoint> = {}): { assembly: AssemblyDocument; pointId: string } {
  let pointId = '';
  const next = changeLayout(assembly, layout => { pointId = newPoint(layout, atMm, more).id; });
  return { assembly: next, pointId };
}

export function movePoint(assembly: AssemblyDocument, pointId: string, atMm: Vec3): AssemblyDocument {
  return changeLayout(assembly, layout => {
    const point = pointOf(layout, pointId);
    if (!point) throw Error('That point is no longer in the layout.');
    point.atMm = tidyVec(atMm);
  });
}

export interface PointPatch { name?: string; fixed?: boolean; joint?: LayoutPoint['joint'] | null }
export function updatePoint(assembly: AssemblyDocument, pointId: string, patch: PointPatch): AssemblyDocument {
  return changeLayout(assembly, layout => {
    const point = pointOf(layout, pointId);
    if (!point) throw Error('That point is no longer in the layout.');
    if (patch.name !== undefined) point.name = patch.name;
    if (patch.fixed !== undefined) {
      if (patch.fixed) point.fixed = true;
      else delete point.fixed;
    }
    if (patch.joint !== undefined) {
      if (patch.joint) makeJoint(layout, point, patch.joint.axis, patch.joint.kind);
      else delete point.joint;
    }
  });
}

/** The groups of the system tree that no stand-in is drawn for yet. */
export const undrawnGroups = (assembly: AssemblyDocument): SystemNode[] =>
  assembly.nodes.filter(node => node.kind === 'subassembly' && !layoutOf(assembly).standIns.some(item => item.nodeId === node.id));

export interface StandInPatch {
  name?: string; widthMm?: number; thicknessMm?: number; sizeMm?: Vec3; massKg?: number | null; nodeId?: string | null;
  /** A link made a round tube, or null to make it a bar again. */
  hollow?: HollowSection | null;
  /** What a link is made of, or null for printed PLA. */
  materialId?: string | null;
  /** A link's mass for each metre of length; null goes back to weighing it from its size. */
  kgPerMetre?: number | null;
  /** The stated mass is room kept for something not chosen yet, not a part chosen. */
  allowance?: boolean;
}
export function updateStandIn(assembly: AssemblyDocument, standInId: string, patch: StandInPatch): AssemblyDocument {
  return changeLayout(assembly, (layout, draft) => {
    const item = standInOf(layout, standInId);
    if (!item) throw Error('That stand-in is no longer in the layout.');
    if (patch.nodeId === null) delete item.nodeId;
    else if (patch.nodeId !== undefined) {
      const group = draft.nodes.find(node => node.id === patch.nodeId && node.kind === 'subassembly');
      if (!group) throw Error('That group is no longer in the plan.');
      item.nodeId = group.id;
      item.name = group.name;
    }
    if (patch.name !== undefined) {
      item.name = patch.name;
      if (item.nodeId) renameNode(draft, item.nodeId, patch.name);
    }
    if (isLink(item)) {
      if (patch.widthMm !== undefined) item.shape.widthMm = patch.widthMm;
      if (patch.thicknessMm !== undefined) item.shape.thicknessMm = patch.thicknessMm;
      if (patch.hollow === null) delete item.shape.hollow;
      else if (patch.hollow) {
        const { outerMm, wallMm } = patch.hollow;
        if (!(outerMm >= 1 && outerMm <= 1000)) throw Error('A tube is from 1 mm to 1 m across.');
        if (!(wallMm > 0 && wallMm <= outerMm / 2)) throw Error('A tube wall is more than nothing and at most half the tube across.');
        item.shape.hollow = { outerMm, wallMm };
      }
      if (patch.materialId === null) delete item.materialId;
      else if (patch.materialId !== undefined) item.materialId = patch.materialId;
    } else if (patch.sizeMm && item.shape.kind === 'box') item.shape.sizeMm = patch.sizeMm;
    if (patch.massKg !== undefined) {
      if (patch.massKg === null) delete item.massKg;
      else item.massKg = patch.massKg;
    }
    if (patch.kgPerMetre !== undefined) {
      if (patch.kgPerMetre === null) delete item.kgPerMetre;
      else if (!isLink(item)) throw Error('A mass for each metre is for a link. Give an envelope its mass.');
      else if (!(patch.kgPerMetre >= 0 && patch.kgPerMetre <= 10000)) throw Error('A link weighs from 0 to 10,000 kg for each metre.');
      else item.kgPerMetre = patch.kgPerMetre;
    }
    if (patch.allowance !== undefined) {
      if (patch.allowance) item.allowance = true;
      else delete item.allowance;
    }
  });
}

/** Set what the whole machine may weigh, where the design states no weight limit. Null takes the target away. */
export function setMassTarget(assembly: AssemblyDocument, kg: number | null): AssemblyDocument {
  if (kg !== null && !(kg > 0 && kg <= 1000000)) throw Error('A weight target is above 0 and at most 1,000,000 kg.');
  return changeLayout(assembly, layout => {
    if (kg === null) delete layout.massTargetKg;
    else layout.massTargetKg = kg;
  });
}

/** Lengthen or shorten a link about its end nearer the ground. Everything its other end carries moves
 * with it, unless that is held from elsewhere too: then only the end moves. */
export function setLinkLength(assembly: AssemblyDocument, standInId: string, lengthMm: number): AssemblyDocument {
  if (!(lengthMm >= 1 && lengthMm <= 50000)) throw Error('A link is between 1 mm and 50 m long.');
  return changeLayout(assembly, layout => {
    const item = standInOf(layout, standInId);
    if (!item || !isLink(item)) throw Error('That link is no longer in the layout.');
    const held = pointOf(layout, parentEnds(layout).get(item.id) ?? item.shape.from)!, end = pointOf(layout, otherEnd(item, held.id))!;
    if (end.fixed) throw Error(`Both ends of ${item.name} are fixed to the ground. Free one of them to change its length.`);
    const along = new Vector3(...end.atMm).sub(new Vector3(...held.atMm));
    const by = along.clone().normalize().multiplyScalar(lengthMm - along.length());
    const carried = new Set([end.id]);
    for (const at of carried) for (const link of linksAt(layout, at)) if (link !== item) carried.add(otherEnd(link, at));
    const loose = !layout.points.some(point => carried.has(point.id) && (point.fixed || point === held));
    for (const point of layout.points) if (point === end || (loose && carried.has(point.id))) point.atMm = tidyVec(new Vector3(...point.atMm).add(by));
  });
}

/** Take out stand-ins and points, then whatever is left with nothing to hold on to. */
function clear(layout: Layout, standInIds: ReadonlySet<string>, pointIds: ReadonlySet<string>): void {
  const gone = new Set(pointIds);
  const removed = layout.standIns.filter(item => standInIds.has(item.id)
    || (item.shape.kind === 'link' ? gone.has(item.shape.from) || gone.has(item.shape.to) : gone.has(item.shape.atId)));
  layout.standIns = layout.standIns.filter(item => !removed.includes(item));
  const used = (id: string) => layout.standIns.some(item => item.shape.kind === 'link' ? item.shape.from === id || item.shape.to === id : item.shape.atId === id);
  const anchored = (id: string) => layout.cables.some(cable => cable.via.includes(id));
  // A point only the removed things used goes with them.
  for (const item of removed) {
    for (const id of item.shape.kind === 'link' ? [item.shape.from, item.shape.to] : [item.shape.atId]) if (!used(id) && !anchored(id)) gone.add(id);
  }
  layout.points = layout.points.filter(point => !gone.has(point.id));
  layout.cables = layout.cables.map(cable => ({ ...cable, via: cable.via.filter(id => !gone.has(id)).filter((id, i, left) => id !== left[i - 1]) }))
    .filter(cable => cable.via.length >= 2);
  // With nothing drawn and nothing run between them, loose points say nothing.
  if (!layout.standIns.length && !layout.cables.length) layout.points = [];
}

export const removeStandIn = (assembly: AssemblyDocument, standInId: string): AssemblyDocument =>
  changeLayout(assembly, layout => clear(layout, new Set([standInId]), new Set()));
export const removePoint = (assembly: AssemblyDocument, pointId: string): AssemblyDocument =>
  changeLayout(assembly, layout => clear(layout, new Set(), new Set([pointId])));
export const removeCable = (assembly: AssemblyDocument, cableId: string): AssemblyDocument =>
  changeLayout(assembly, layout => { layout.cables = layout.cables.filter(cable => cable.id !== cableId); });

/** A library cable's figures, as a layout cable keeps them: copied, so a later library revision does not change them. */
export const ropeOf = (item: LibraryItem): CableRope => ({
  itemId: item.itemId, itemVersion: item.version, ...item.cable!, breakingN: ratingOf(item, 'axialN')!.limit,
});

/** Null takes a setting away, so its default applies again; a key left out is left as it is. */
type Patch<T> = { [K in keyof T]?: T[K] | null };
function patched(target: object, patch: object): void {
  for (const [key, value] of Object.entries(patch)) {
    if (value === null) delete (target as Record<string, unknown>)[key];
    else if (value !== undefined) (target as Record<string, unknown>)[key] = value;
  }
}

export type CablePatch = Patch<Pick<LayoutCable, 'name' | 'tensionN' | 'via' | 'rope' | 'terminationShare' | 'safetyFactor' | 'drive' | 'kgPerMetre'>>;
export function updateCable(assembly: AssemblyDocument, cableId: string, patch: CablePatch): AssemblyDocument {
  return changeLayout(assembly, layout => {
    const cable = layout.cables.find(item => item.id === cableId);
    if (!cable) throw Error('That cable is no longer in the layout.');
    const { drive, ...rest } = patch;
    patched(cable, rest);
    if (drive) {
      if (pointOf(layout, drive.pointId)?.joint?.kind !== 'turns') throw Error('A motor winds a cable at a turning joint.');
      if (!(drive.drumDiameterMm > 0 && drive.drumDiameterMm <= 10000)) throw Error('A drum is from 0 to 10,000 mm across.');
      // A joint has one motor, so it winds one cable: another that it wound is let go.
      for (const other of layout.cables) if (other !== cable && other.drive?.pointId === drive.pointId) delete other.drive;
      cable.drive = { ...drive };
    } else if (drive === null) delete cable.drive;
  });
}

/** A cable wound at a joint by its motor, on a drum of this size at its first point. */
export const DEFAULT_DRUM_MM = 50;
export const windBy = (pointId: string, drumDiameterMm = DEFAULT_DRUM_MM): CableDrive => ({ pointId, drumDiameterMm });

/** Set what a cable is made of, a figure at a time. With nothing stated it has no cable chosen. */
export function updateRope(assembly: AssemblyDocument, cableId: string, patch: Patch<CableRope>): AssemblyDocument {
  return changeLayout(assembly, layout => {
    const cable = layout.cables.find(item => item.id === cableId);
    if (!cable) throw Error('That cable is no longer in the layout.');
    const rope: CableRope = cable.rope ?? {};
    patched(rope, patch);
    if (Object.keys(rope).length) cable.rope = rope;
    else delete cable.rope;
  });
}

/** Set what a cable runs over, or is held by, at one of its points. */
export function updateFitting(assembly: AssemblyDocument, cableId: string, pointId: string, patch: Patch<Omit<CableFitting, 'pointId'>>): AssemblyDocument {
  return changeLayout(assembly, layout => {
    const cable = layout.cables.find(item => item.id === cableId);
    if (!cable?.via.includes(pointId)) throw Error('That cable no longer runs through the point.');
    const fitting: CableFitting = cable.fittings?.find(item => item.pointId === pointId) ?? { pointId };
    patched(fitting, patch);
    // Defaults are not written down.
    if (fitting.kind === 'bearing') delete fitting.kind;
    if (!fitting.otherSide) delete fitting.otherSide;
    const rest = (cable.fittings ?? []).filter(item => item.pointId !== pointId);
    cable.fittings = Object.keys(fitting).length > 1 ? [...rest, fitting] : rest;
  });
}

/** Move a stand-in earlier (-1) or later (1) in the plan. */
export function reorderStandIn(assembly: AssemblyDocument, standInId: string, by: -1 | 1): AssemblyDocument {
  return changeLayout(assembly, layout => {
    const at = layout.standIns.findIndex(item => item.id === standInId), to = at + by;
    if (at < 0 || to < 0 || to >= layout.standIns.length) return;
    const [item] = layout.standIns.splice(at, 1) as [StandIn];
    layout.standIns.splice(to, 0, item);
  });
}
