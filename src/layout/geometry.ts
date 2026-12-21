/* Where the things of a layout are, and how they hang together. A layout is joint points, links and
 * envelopes (the stand-ins) and tension cables, in assembly coordinates and millimetres. Nothing here
 * assumes any number of joints: the structure is read from the points and links as they are. */
import { Matrix4, Vector3 } from 'three';
import type { AssemblyDocument, Layout, LayoutPoint, StandIn } from '../precision/documents';
import type { Vec3 } from '../precision/model';

export const EMPTY_LAYOUT: Layout = { points: [], standIns: [], cables: [] };
export const layoutOf = (assembly: AssemblyDocument): Layout => assembly.layout ?? EMPTY_LAYOUT;

export const DEFAULT_WIDTH_MM = 40;
export const DEFAULT_THICKNESS_MM = 10;
export const DEFAULT_BOX_MM: Vec3 = [80, 60, 40];

export const pointOf = (layout: Layout, id: string): LayoutPoint | undefined => layout.points.find(point => point.id === id);
export const standInOf = (layout: Layout, id: string): StandIn | undefined => layout.standIns.find(item => item.id === id);
export type Link = StandIn & { shape: Extract<StandIn['shape'], { kind: 'link' }> };
export type Box = StandIn & { shape: Extract<StandIn['shape'], { kind: 'box' }> };
export const isLink = (item: StandIn): item is Link => item.shape.kind === 'link';
export const isBox = (item: StandIn): item is Box => item.shape.kind === 'box';
export const linksAt = (layout: Layout, pointId: string): Link[] => layout.standIns.filter(isLink).filter(({ shape }) => shape.from === pointId || shape.to === pointId);
export const otherEnd = (link: Link, pointId: string): string => link.shape.from === pointId ? link.shape.to : link.shape.from;

const tidy = (value: number) => Math.round(value * 1000) / 1000 || 0;
export const tidyVec = (value: Vector3 | Vec3): Vec3 => (value instanceof Vector3 ? value.toArray() : [...value]).map(tidy) as unknown as Vec3;

export const positionOf = (layout: Layout, id: string): Vector3 => new Vector3(...pointOf(layout, id)!.atMm);
export const linkLengthMm = (layout: Layout, link: Link): number => positionOf(layout, link.shape.from).distanceTo(positionOf(layout, link.shape.to));

export type AxisName = 'X' | 'Y' | 'Z';
export const AXES: Readonly<Record<AxisName, Vec3>> = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] };
export const axisName = (axis: Vec3): AxisName | null =>
  (Object.keys(AXES) as AxisName[]).find(name => Math.abs(new Vector3(...AXES[name]).dot(new Vector3(...axis))) > 1 - 1e-6) ?? null;

/** A link's own coordinates: X from its first point to its second, Z along the axis of a joint at either end
 * where that is square to it, which is the way a part's thickness usually runs. */
export function linkFrame(layout: Layout, link: Link): Matrix4 {
  const from = positionOf(layout, link.shape.from), along = positionOf(layout, link.shape.to).sub(from);
  const x = along.lengthSq() > 1e-9 ? along.normalize() : new Vector3(1, 0, 0);
  const wanted = [pointOf(layout, link.shape.from)?.joint?.axis, pointOf(layout, link.shape.to)?.joint?.axis, AXES.Y, AXES.Z]
    .flatMap(axis => axis ? [new Vector3(...axis)] : [])
    .find(axis => Math.abs(axis.dot(x)) < 0.9)!;
  const z = wanted.addScaledVector(x, -wanted.dot(x)).normalize();
  return new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z).setPosition(from);
}

/** An envelope stands square to the world, centred on its point. */
export const boxFrame = (layout: Layout, box: Box): Matrix4 => new Matrix4().makeTranslation(positionOf(layout, box.shape.atId));
export const standInFrame = (layout: Layout, item: StandIn): Matrix4 => isLink(item) ? linkFrame(layout, item) : boxFrame(layout, item as Box);

/** The eight corners of a box envelope. */
export function boxCorners(layout: Layout, box: Box): Vector3[] {
  const at = positionOf(layout, box.shape.atId), [x, y, z] = box.shape.sizeMm;
  return Array.from({ length: 8 }, (_, i) => new Vector3(at.x + (i & 1 ? x : -x) / 2, at.y + (i & 2 ? y : -y) / 2, at.z + (i & 4 ? z : -z) / 2));
}

/** What a joint carries: the links and points that move with it, or why that is not known. */
export type Beyond =
  | { ok: true; links: Set<string>; points: Set<string> }
  | { ok: false; why: string };

/** Everything that hangs from a point, away from what is held. A link leads to the ground when
 * a fixed point can be reached along it without passing back through this point. */
export function beyondOf(layout: Layout, pointId: string): Beyond {
  const point = pointOf(layout, pointId)!;
  const walk = (start: Link) => {
    const links = new Set([start.id]), points = new Set([otherEnd(start, pointId)]);
    for (const at of points) {
      for (const link of linksAt(layout, at)) {
        links.add(link.id);
        const next = otherEnd(link, at);
        if (next !== pointId) points.add(next);
      }
    }
    return { links, points, held: [...points].some(id => pointOf(layout, id)!.fixed) };
  };
  const branches = linksAt(layout, pointId).map(walk);
  const held = branches.filter(branch => branch.held);
  if (!point.fixed) {
    if (!held.length) return { ok: false, why: `Nothing connects ${point.name} to the ground. Fix a point of this structure to the ground.` };
    if (held.length > 1) return { ok: false, why: `${point.name} is held from more than one side, so the load is shared between them and is not worked out.` };
  }
  const links = new Set<string>(), points = new Set<string>();
  for (const branch of branches.filter(item => !item.held)) {
    branch.links.forEach(id => links.add(id));
    branch.points.forEach(id => points.add(id));
  }
  if (point.fixed && !links.size && held.length) return { ok: false, why: `Everything on ${point.name} is held by another fixed point too, so nothing turns about it.` };
  return { ok: true, links, points };
}

/** Whether a joint sits on the ground side of every other: no joint between it and a fixed point. */
export function isBaseJoint(layout: Layout, pointId: string): boolean {
  const beyond = (id: string) => {
    const found = beyondOf(layout, id);
    return found.ok && found.points.has(pointId);
  };
  return !layout.points.some(point => point.id !== pointId && point.joint && beyond(point.id));
}

/** The elbow of an arm drawn as a layout: the lifting joint next down the chain from the one nearest the ground (the shoulder),
 * which is the one with the most beyond it. A joint turning about the upright, a waist, lifts nothing and is passed over.
 * Null where the layout has no two lifting joints in a chain. */
export function elbowOf(layout: Layout): string | null {
  const joints = layout.points.flatMap(point => {
    const beyond = point.joint?.kind === 'turns' && axisName(point.joint.axis) !== 'Z' ? beyondOf(layout, point.id) : null;
    return beyond?.ok && beyond.links.size ? [{ id: point.id, beyond }] : [];
  }).sort((a, b) => b.beyond.points.size - a.beyond.points.size);
  const base = joints[0];
  return base ? joints.slice(1).find(joint => base.beyond.points.has(joint.id))?.id ?? null : null;
}

/** The longest way along the links from a point to anywhere it carries, in millimetres: how far it
 * reaches with every link stretched out. */
export function stretchedReachMm(layout: Layout, pointId: string, beyond: ReadonlySet<string>): number {
  const far = new Map([[pointId, 0]]);
  for (const [at, distance] of far) {
    for (const link of linksAt(layout, at).filter(item => beyond.has(item.id))) {
      const next = otherEnd(link, at);
      if (!far.has(next)) far.set(next, distance + linkLengthMm(layout, link));
    }
  }
  return Math.max(...far.values());
}
