/* What stands on a layout: components mounted at a point or made for a stand-in. When the layout
 * moves, they move with it, and the parts meeting at a joint are mated there, so a layout joint is
 * a real joint of the assembly. */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { editDocument } from '../precision/documentFile';
import type { AssemblyDocument, AssemblyInstance, Frame, Layout, LayoutPoint, Mate } from '../precision/documents';
import { poseMatrix } from '../precision/mates';
import { isLink, linksAt, otherEnd, pointOf, standInFrame, standInOf, tidyVec, type Link } from './geometry';

/** Where a component stands on the layout: at a point, or as the part of a stand-in (its `body`) or on it.
 * A motor at a point records the reduction it drives the joint through; without one it drives direct. */
export type Mount = { pointId: string; gearRatio?: number; standInId?: undefined; body?: undefined } | { standInId: string; body?: boolean; pointId?: undefined; gearRatio?: undefined };
export const MOUNT = 'layoutMount';
/** Marks a mate the layout made, with the point it is at. */
export const LAYOUT_JOINT = 'layoutJoint';

export function mountOf(instance: AssemblyInstance): Mount | null {
  const record = instance.metadata[MOUNT] as { pointId?: unknown; standInId?: unknown; body?: unknown; gearRatio?: unknown } | undefined;
  if (typeof record?.pointId === 'string') {
    const ratio = record.gearRatio;
    return { pointId: record.pointId, ...typeof ratio === 'number' && Number.isFinite(ratio) && ratio >= 1 ? { gearRatio: ratio } : {} };
  }
  if (typeof record?.standInId === 'string') return { standInId: record.standInId, body: record.body === true };
  return null;
}
export const bodyOf = (assembly: AssemblyDocument, standInId: string): AssemblyInstance | undefined =>
  assembly.instances.find(item => { const mount = mountOf(item); return mount?.standInId === standInId && mount.body; });
export const mountedAt = (assembly: AssemblyDocument, pointId: string): AssemblyInstance[] =>
  assembly.instances.filter(item => mountOf(item)?.pointId === pointId);

/** A transform as an instance records it: a position and XYZ Euler angles. */
export function poseOf(matrix: Matrix4): Pick<AssemblyInstance, 'positionMm' | 'rotationRad'> {
  const euler = new Euler().setFromRotationMatrix(matrix);
  return {
    positionMm: tidyVec(new Vector3().setFromMatrixPosition(matrix)),
    rotationRad: [euler.x, euler.y, euler.z].map(value => Math.round(value * 1e9) / 1e9 || 0) as unknown as AssemblyInstance['rotationRad'],
  };
}

/** The movement that takes a mounted component from the old layout to the new one, or null when nothing it stands on moved. */
function movement(before: Layout, after: Layout, mount: Mount): Matrix4 | null {
  if (mount.standInId !== undefined) {
    const was = standInOf(before, mount.standInId), now = standInOf(after, mount.standInId);
    if (!was || !now) return null;
    const from = standInFrame(before, was), to = standInFrame(after, now);
    return from.equals(to) ? null : to.multiply(from.invert());
  }
  const was = pointOf(before, mount.pointId!), now = pointOf(after, mount.pointId!);
  if (!was || !now) return null;
  const turn = new Quaternion();
  if (was.joint && now.joint) turn.setFromUnitVectors(new Vector3(...was.joint.axis), new Vector3(...now.joint.axis));
  const matrix = new Matrix4().makeTranslation(new Vector3(...now.atMm))
    .multiply(new Matrix4().makeRotationFromQuaternion(turn))
    .multiply(new Matrix4().makeTranslation(new Vector3(...was.atMm).negate()));
  return matrix.equals(new Matrix4()) ? null : matrix;
}

/** The turn that stands a shaft, drawn along +Z, along an axis. */
export function alongAxis(axis: readonly number[]): Matrix4 {
  return new Matrix4().makeRotationFromQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...axis as [number, number, number]).normalize()));
}

/** Stand a component on a layout point, and mate what now meets there. With `place`, it is also moved
 * there: a motor with its mounting face at the point and its shaft along the joint's axis. */
export function mountOn(assembly: AssemblyDocument, instanceId: string, pointId: string, place = false, gearRatio = 1): AssemblyDocument {
  return editDocument(assembly, draft => {
    const instance = draft.instances.find(item => item.id === instanceId);
    const point = draft.layout && pointOf(draft.layout, pointId);
    if (!instance || !point) throw Error('That joint is no longer in the layout.');
    if (place) {
      const turn = alongAxis(point.joint?.axis ?? [0, 0, 1]);
      Object.assign(instance, poseOf(turn.setPosition(new Vector3(...point.atMm))));
    }
    instance.metadata[MOUNT] = { pointId, ...gearRatio > 1 ? { gearRatio } : {} } satisfies Mount;
    syncJoints(draft, draft.layout!);
  });
}

/** Set the reduction the motor on a point drives through. */
export function setGearRatio(assembly: AssemblyDocument, instanceId: string, gearRatio: number): AssemblyDocument {
  if (!(gearRatio >= 1) || !Number.isFinite(gearRatio)) throw Error('A gear ratio is 1 or more: output turns once for that many motor turns.');
  return editDocument(assembly, draft => {
    const instance = draft.instances.find(item => item.id === instanceId);
    const mount = instance && mountOf(instance);
    if (!instance || mount?.pointId === undefined) throw Error('That motor is no longer on a joint.');
    instance.metadata[MOUNT] = { pointId: mount.pointId, ...gearRatio > 1 ? { gearRatio } : {} } satisfies Mount;
  });
}

/** Move what stands on the layout as far as the layout moved under it, and drop the mount of anything
 * whose place has gone. Components mated to a mounted one, but not mounted themselves, go with it. */
export function follow(draft: AssemblyDocument, before: Layout, after: Layout): void {
  const moved = new Map<string, Matrix4>(), mounted = new Set<string>();
  for (const instance of draft.instances) {
    const mount = mountOf(instance);
    if (!mount) continue;
    const gone = mount.standInId !== undefined ? !standInOf(after, mount.standInId) : !pointOf(after, mount.pointId!);
    if (gone) { delete instance.metadata[MOUNT]; continue; }
    mounted.add(instance.id);
    const by = movement(before, after, mount);
    if (by) moved.set(instance.id, by);
  }
  for (const [id, by] of moved) {
    for (const mate of draft.mates) {
      if (mate.metadata[LAYOUT_JOINT] !== undefined) continue;
      const other = mate.ends[0].instanceId === id ? mate.ends[1].instanceId : mate.ends[1].instanceId === id ? mate.ends[0].instanceId : null;
      if (other && !mounted.has(other) && !moved.has(other)) moved.set(other, by);
    }
  }
  for (const instance of draft.instances) {
    const by = moved.get(instance.id);
    if (by) Object.assign(instance, poseOf(by.clone().multiply(poseMatrix(instance))));
  }
}

/** Each link's end nearer the ground, worked out along the links from the fixed points. */
export function parentEnds(layout: Layout): Map<string, string> {
  const parents = new Map<string, string>(), reached = new Set(layout.points.filter(point => point.fixed).map(point => point.id));
  for (const at of reached) {
    for (const link of linksAt(layout, at)) {
      if (parents.has(link.id)) continue;
      parents.set(link.id, at);
      reached.add(otherEnd(link, at));
    }
  }
  return parents;
}

function frameAt(instance: AssemblyInstance, point: LayoutPoint): Frame {
  const toLocal = poseMatrix(instance).invert();
  const z = new Vector3(...point.joint?.axis ?? [0, 0, 1]);
  const x = new Vector3(Math.abs(z.x) < 0.9 ? 1 : 0, Math.abs(z.x) < 0.9 ? 0 : 1, 0);
  x.addScaledVector(z, -x.dot(z)).normalize();
  return {
    originMm: tidyVec(new Vector3(...point.atMm).applyMatrix4(toLocal)),
    zAxis: tidyVec(z.transformDirection(toLocal)),
    xAxis: tidyVec(x.transformDirection(toLocal)),
  };
}

/** Mate the parts that meet at each layout point: turning or sliding where the point is a joint,
 * fastened where it is not. A motor mounted at a joint stays on the ground side of it. Mates the
 * layout made before are replaced, keeping their identity so what refers to them still does. */
export function syncJoints(draft: AssemblyDocument, layout: Layout): void {
  const old = new Map(draft.mates.filter(mate => mate.metadata[LAYOUT_JOINT] !== undefined).map(mate => [mate.ends[1].instanceId, mate]));
  draft.mates = draft.mates.filter(mate => mate.metadata[LAYOUT_JOINT] === undefined);
  const parents = parentEnds(layout);
  const instance = (id: string) => draft.instances.find(item => item.id === id)!;
  const taken = new Set(draft.mates.map(mate => mate.ends[1].instanceId));
  const children = new Set<string>();
  const add = (base: AssemblyInstance, moving: AssemblyInstance, point: LayoutPoint, kind: Mate['kind']) => {
    // A part the user mated by hand keeps that mate, and a component is moved by one mate only.
    if (base === moving || taken.has(moving.id) || draft.mates.some(mate => mate.ends.every(end => end.instanceId === base.id || end.instanceId === moving.id))) return;
    taken.add(moving.id);
    children.add(moving.id);
    const was = old.get(moving.id);
    let number = 1;
    const label = point.name;
    let name = label;
    while (draft.mates.some(mate => mate.name === name)) name = `${label} ${++number}`;
    draft.mates.push({
      id: was?.id ?? `layout-joint-${moving.id}`, name: was && !draft.mates.some(mate => mate.name === was.name) ? was.name : name, kind,
      ends: [{ instanceId: base.id, portId: null, frame: frameAt(instance(base.id), point) }, { instanceId: moving.id, portId: null, frame: frameAt(instance(moving.id), point) }],
      motion: was?.motion ?? null, limits: was?.limits ?? null, ...was?.drive !== undefined && { drive: was.drive },
      metadata: { [LAYOUT_JOINT]: point.id },
    });
  };
  const links = layout.standIns.filter(isLink);
  for (const point of layout.points) {
    const incoming = links.find(link => parents.has(link.id) && parents.get(link.id) !== point.id && otherEnd(link, parents.get(link.id)!) === point.id);
    const motors = mountedAt(draft, point.id);
    const carrier = incoming && bodyOf(draft, incoming.id);
    const base = carrier ?? motors[0];
    if (!base) continue;
    for (const motor of motors) if (motor !== base) add(base, motor, point, 'fastened');
    const outgoing = links.filter((link: Link) => parents.get(link.id) === point.id);
    const moved = [
      ...outgoing.map(link => bodyOf(draft, link.id)),
      ...layout.standIns.filter(item => item.shape.kind === 'box' && item.shape.atId === point.id).map(item => bodyOf(draft, item.id)),
    ];
    const kind = !point.joint ? 'fastened' : point.joint.kind === 'turns' ? 'revolute' : 'slider';
    for (const part of moved) if (part) add(base, part, point, kind);
  }
  // Whatever stands on the layout with nothing under it is held where it is drawn.
  for (const item of draft.instances) {
    const mount = mountOf(item);
    if (!mount) continue;
    const link = mount.standInId !== undefined ? standInOf(layout, mount.standInId) : undefined;
    const root = mount.pointId !== undefined ? pointOf(layout, mount.pointId)?.fixed
      : link && (isLink(link) ? pointOf(layout, parents.get(link.id) ?? '')?.fixed : pointOf(layout, (link.shape as { atId: string }).atId)?.fixed);
    item.grounded = Boolean(root) && !children.has(item.id) && !taken.has(item.id);
  }
}
