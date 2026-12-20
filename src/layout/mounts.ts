/* What stands on a layout: components mounted at a point or made for a stand-in. When the layout
 * moves, they move with it, and the parts meeting at a joint are mated there, so a layout joint is
 * a real joint of the assembly. Each one records where it stands in the drawing, because dragging a
 * joint to test it moves the component and not the drawing. */
import { Matrix4, Quaternion, Vector3 } from 'three';
import { itemById, LIBRARY_ID } from '../library/catalog';
import { MOTOR_DRIVE, motorDriveOf } from '../library/driveRecord';
import { editDocument } from '../precision/documentFile';
import {
  canonicalJson, resolvePart, type AssemblyDocument, type AssemblyInstance, type Layout, type LayoutPoint, type Mate,
} from '../precision/documents';
import {
  dropInstance, dropUnusedParts, driveMates, frameIn, groupOf, jointFrame, mateDofs, mateTree, matrixPose, mateValues, movedBy, poseMatrix, releaseFollowers,
  type JointValues, type Pose,
} from '../precision/mates';
import type { Vec3 } from '../precision/model';
import { partExtent, type Rebuilt } from '../precision/partSolid';
import { isLink, layoutOf, linksAt, otherEnd, pointOf, standInFrame, standInOf, type Link } from './geometry';

/** Where a component stands on the layout: at a point, or as the part of a stand-in. `drawn` is its
 * place in the drawing, with every joint as it is drawn. */
export type Mount = { drawn: Pose } & ({ pointId: string; standInId?: undefined } | { standInId: string; pointId?: undefined });
export const MOUNT = 'layoutMount';
/** Marks a mate the layout made, with the point it is at. */
export const LAYOUT_JOINT = 'layoutJoint';
/** Marks the system tree node of a stand-in's part, with the stand-in it is for. */
const PLAN_NODE = 'layoutStandIn';

const isVec3 = (value: unknown): value is Vec3 => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
export function mountOf(instance: AssemblyInstance): Mount | null {
  const record = instance.metadata[MOUNT] as { pointId?: unknown; standInId?: unknown; drawn?: Partial<Pose> } | undefined;
  const { positionMm, rotationRad } = record?.drawn ?? {};
  if (!isVec3(positionMm) || !isVec3(rotationRad)) return null;
  const drawn = { positionMm, rotationRad };
  if (typeof record?.pointId === 'string') return { pointId: record.pointId, drawn };
  if (typeof record?.standInId === 'string') return { standInId: record.standInId, drawn };
  return null;
}

/** Whether a component no joint moves stays where it is when dragged: it, or something mated to it, is anchored or on the layout. */
export const staysPut = (assembly: AssemblyDocument, instanceId: string): boolean => {
  const group = groupOf(assembly, instanceId);
  return assembly.instances.some(item => group.includes(item.id) && (item.grounded || mountOf(item)));
};

export const bodyOf = (assembly: AssemblyDocument, standInId: string): AssemblyInstance | undefined =>
  assembly.instances.find(item => mountOf(item)?.standInId === standInId);
export const mountedAt = (assembly: AssemblyDocument, pointId: string): AssemblyInstance[] =>
  assembly.instances.filter(item => mountOf(item)?.pointId === pointId);

/** Whether a component is a library motor, whatever version of it the project pins. A motor drives the
 * joint it is mounted on, from the ground side; anything else mounted there is moved by it. */
export function isMotor(assembly: AssemblyDocument, instance: AssemblyInstance): boolean {
  const { source } = resolvePart(assembly, instance.reference);
  return source.kind === 'library' && source.libraryId === LIBRARY_ID && itemById(source.itemId)?.category === 'motor';
}

/** The mounted component each component moves with: itself, or the one it is mated to by hand. What is
 * held by something anchored, or by the ground side of a joint, goes with that. */
export function carriersOf(assembly: AssemblyDocument): Map<string, string> {
  const byHand = assembly.mates.filter(mate => mate.metadata[LAYOUT_JOINT] === undefined);
  const mounted = new Set(assembly.instances.filter(mountOf).map(item => item.id));
  const rank = (item: AssemblyInstance) => !mounted.has(item.id) ? 0 : item.grounded ? 1 : 2;
  const carriers = new Map<string, string>();
  for (const { id: carrier } of assembly.instances.filter(item => item.grounded || mounted.has(item.id)).sort((a, b) => rank(a) - rank(b))) {
    if (carriers.has(carrier)) continue;
    carriers.set(carrier, carrier);
    const reached = [carrier];
    for (const id of reached) {
      for (const { ends } of byHand) {
        const other = ends[0].instanceId === id ? ends[1].instanceId : ends[1].instanceId === id ? ends[0].instanceId : null;
        if (!other || mounted.has(other) || carriers.has(other)) continue;
        carriers.set(other, carrier);
        reached.push(other);
      }
    }
  }
  return carriers;
}

/** Each component moved as the mounted one it goes with is. */
function moveWith(assembly: AssemblyDocument, moves: ReadonlyMap<string, Matrix4>): AssemblyInstance[] {
  const carriers = carriersOf(assembly);
  return assembly.instances.map(item => moved(item, moves.get(carriers.get(item.id) ?? '')));
}
const moved = (item: AssemblyInstance, by: Matrix4 | undefined): AssemblyInstance =>
  by ? { ...item, ...matrixPose(by.clone().multiply(poseMatrix(item))) } : item;

const slides = (mate: Mate): boolean => mateDofs(mate.kind).some(dof => dof !== 'rz');

/** A turning mate made by hand about a joint of the layout. */
interface HandMate {
  pointId: string;
  /** The component it turns on, and those it turns. */
  baseId: string;
  turns: string[];
  /** What takes the joint from the drawing to where the mates were made. */
  place: Matrix4;
}
/** One with the place it turns about, which goes with the component it turns on. */
export interface HandJoint extends Omit<HandMate, 'place'> { mate: Mate; atMm: Vec3; axis: Vec3 }

/** The turning mates made by hand about the joints of the layout, in an assembly with every mate as it was made. Each is
 * compared with the joints where the parts on either side of it are drawn. One is at the nearest joint whose axis it
 * shares, when it is made at that point or on something standing there: a motor's shaft ends off the point, along the
 * axis. Where its two sides are drawn apart, it is at a joint of each, that of the side it turns on first. */
function handMatesOf(made: AssemblyDocument): HandMate[] {
  const layout = layoutOf(made), tree = mateTree(made), carriers = carriersOf(made);
  const items = new Map(made.instances.map(item => [item.id, item]));
  return tree.joints.flatMap(joint => {
    const { mate, parentId } = joint;
    if (mate.metadata[LAYOUT_JOINT] !== undefined || !mateDofs(mate.kind).includes('rz')) return [];
    const frame = jointFrame(made, joint), origin = new Vector3(...frame.origin), axis = new Vector3(...frame.axis).normalize();
    const turns = movedBy(tree, joint), carrier = carriers.get(parentId);
    const drawn = [carrier !== undefined && turns.includes(carrier) ? undefined : carrier, turns.find(id => mountOf(items.get(id)!))].flatMap(id => {
      const item = id === undefined ? undefined : items.get(id), mount = item && mountOf(item);
      return mount ? [{ mount, place: poseMatrix(item).multiply(poseMatrix(mount.drawn).invert()) }] : [];
    });
    const found = new Map<string, HandMate>();
    for (const { place, mount } of drawn.length ? drawn : [{ place: new Matrix4(), mount: null }]) {
      const from = (point: LayoutPoint) => origin.distanceTo(new Vector3(...point.atMm).applyMatrix4(place));
      const [at] = layout.points.filter(point => point.joint?.kind === 'turns'
        && Math.abs(axis.dot(new Vector3(...point.joint.axis).transformDirection(place))) > 0.999
        && new Vector3(...point.atMm).applyMatrix4(place).sub(origin).projectOnPlane(axis).length() < 1
        && (from(point) < 1 || mount?.pointId === point.id || linksAt(layout, point.id).some(link => link.id === mount?.standInId)))
        .sort((a, b) => from(a) - from(b));
      if (at && !found.has(at.id)) found.set(at.id, { pointId: at.id, baseId: parentId, turns, place });
    }
    return [...found.values()];
  });
}

/** The one thing that each component, point and stand-in rides on, by id: whatever moves that moves it too.
 * A component rides on the one it is mated to, nearer the ground; one that nothing is mated under, on what it is drawn
 * on. A stand-in rides on its part, or with no part on what its near point carries. A point rides on the link that
 * leads to it, and the first point of a chain on the part standing there that is nearest the ground. Where a mate made
 * by hand turns that link or part about the point, the point rides on what it turns on. */
function ridesOf(assembly: AssemblyDocument, handMates: readonly HandMate[]): Map<string, string> {
  const layout = layoutOf(assembly), parents = parentEnds(layout, madeEnds(assembly)), links = layout.standIns.filter(isLink);
  const tree = mateTree(assembly), order = new Map(tree.joints.map((joint, i) => [joint.childId, i]));
  const rides = new Map(tree.joints.map(joint => [joint.childId, joint.parentId]));
  const nearest = (items: AssemblyInstance[]) => [...items].sort((a, b) => (order.get(a.id) ?? -1) - (order.get(b.id) ?? -1))[0]?.id;
  const bodies = (items: Layout['standIns']) => items.flatMap(item => bodyOf(assembly, item.id) ?? []);
  const from = (pointId: string) => links.filter(link => parents.get(link.id) === pointId);
  // What a sliding joint moves rides on the first part it slides, a link's before any other.
  const beyond = (pointId: string): string => {
    const slid = new Set(assembly.mates.filter(mate => mate.metadata[LAYOUT_JOINT] === pointId && slides(mate)).map(mate => mate.ends[1].instanceId));
    return [...bodies(from(pointId)), ...mountedAt(assembly, pointId)].find(item => slid.has(item.id))?.id ?? pointId;
  };
  const drawnOn = (item: Layout['standIns'][number]): string | undefined => {
    if (item.shape.kind === 'box') return item.shape.atId;
    const near = parents.get(item.id);
    return near === undefined ? undefined : beyond(near);
  };
  const ride = (id: string, on: string | undefined) => { if (on !== undefined) rides.set(id, on); };
  for (const item of layout.standIns) ride(item.id, bodyOf(assembly, item.id)?.id ?? drawnOn(item));
  for (const { id } of layout.points) {
    const incoming = links.find(link => parents.has(link.id) && parents.get(link.id) !== id && otherEnd(link, parents.get(link.id)!) === id);
    const mounted = mountedAt(assembly, id), boxes = layout.standIns.filter(item => item.shape.kind === 'box' && item.shape.atId === id);
    const first = nearest([...mounted.filter(item => isMotor(assembly, item)), ...bodies([...from(id), ...boxes]), ...mounted]);
    const on = incoming ? bodyOf(assembly, incoming.id)?.id : first;
    const turned = on === undefined ? undefined : handMates.find(item => item.pointId === id && item.turns.includes(on));
    ride(id, turned?.baseId ?? incoming?.id ?? first);
  }
  for (const item of assembly.instances) {
    const mount = mountOf(item);
    if (!mount || order.has(item.id)) continue;
    const standIn = mount.standInId === undefined ? undefined : standInOf(layout, mount.standInId);
    const on = mount.pointId === undefined ? standIn && drawnOn(standIn) : isMotor(assembly, item) ? mount.pointId : beyond(mount.pointId);
    const group = tree.groups.get(item.id)!;
    if (on !== undefined && !under(rides, on).some(id => group.includes(id))) rides.set(item.id, on);
  }
  return rides;
}

/** Something and all it rides on, down to the ground. */
export function under(rides: ReadonlyMap<string, string>, id: string): string[] {
  const chain = new Set<string>();
  for (let at: string | undefined = id; at !== undefined && !chain.has(at); at = rides.get(at)) chain.add(at);
  return [...chain];
}

/** An assembly as its drawing has it. */
export interface Standing {
  /** With its components, and the points of its layout, where they stand. */
  assembly: AssemblyDocument;
  /** The layout as it is drawn. */
  drawing: Layout;
  rides: ReadonlyMap<string, string>;
  /** The turning mates made by hand about its joints. */
  handJoints: readonly HandJoint[];
  /** How far a point or stand-in stands from where it is drawn: as far as what it rides on. */
  offDrawing: (id: string) => Matrix4;
}

/** The assembly as its drawing has it, whatever its joints were dragged to: every mate that moves at its zero, or the
 * nearest value its limits allow, and what is on the layout where it is drawn. A slide puts what it moves where its
 * mates say, which is off the drawing when it is held static there or was made there, and all that rides on that goes
 * as far. What turns on something is turned as it is drawn, about where its mate puts it. */
export function standing(current: AssemblyDocument): Standing {
  const zeros = Object.fromEntries(current.mates.map(mate => [mate.id, { tx: 0, ty: 0, tz: 0, rz: 0 }]));
  const assembly = driveMates(current, zeros);
  const made = driveMates({ ...current, mates: current.mates.map(({ coupling: _coupling, ...mate }) => ({ ...mate, limits: null, motion: null })) }, zeros);
  const items = new Map(assembly.instances.map(item => [item.id, item])), carriers = carriersOf(assembly);
  const handMates = handMatesOf(made), rides = ridesOf(assembly, handMates);
  const joints = new Map(mateTree(assembly).joints.map(joint => [joint.childId, joint]));
  const pose = (id: string) => poseMatrix(items.get(id)!), madePose = (id: string) => poseMatrix(made.instances.find(item => item.id === id)!);
  const drawn = (id: string) => { const item = items.get(id), mount = item && mountOf(item); return mount ? poseMatrix(mount.drawn) : null; };

  const offs = new Map<string, Matrix4>(), moves = new Map<string, Matrix4>();
  /** How far something stands from where it is drawn. */
  const offDrawing = (id: string): Matrix4 => {
    const known = offs.get(id);
    if (known) return known.clone();
    offs.set(id, new Matrix4());
    const place = drawn(id), on = rides.get(id), turned = handMates.find(item => item.pointId === id && item.baseId === on);
    const off = turned ? moveOf(turned.baseId).multiply(pose(turned.baseId)).multiply(madePose(turned.baseId).invert()).multiply(turned.place)
      : place ? moveOf(id).multiply(pose(id)).multiply(place.invert()) : on === undefined || items.has(id) ? new Matrix4() : offDrawing(on);
    offs.set(id, near(off, new Matrix4()) ? new Matrix4() : off);
    return offs.get(id)!.clone();
  };
  /** What brings a component from where its mates alone put it to where it stands. */
  const moveOf = (id: string): Matrix4 => {
    const known = moves.get(id);
    if (known) return known.clone();
    // The nearest component under it that is on the layout, or the last, and whether it slides on that.
    let base = id, slid = false;
    do {
      const joint = joints.get(base);
      if (!joint) break;
      slid ||= slides(joint.mate);
      base = joint.parentId;
    } while (!drawn(base));
    const place = drawn(id), on = rides.get(id), carrier = carriers.get(id);
    const toDrawing = (at: string, off: Matrix4) => off.multiply(drawn(at)!).multiply(pose(at).invert());
    const joined = (to: Matrix4) => {
      const joint = joints.get(id)!, at = new Vector3(...jointFrame(assembly, joint).origin);
      return new Matrix4().makeTranslation(at.clone().applyMatrix4(moveOf(joint.parentId)).sub(at.applyMatrix4(to))).multiply(to);
    };
    const move = base !== id && (slid || !place) ? moveOf(base)
      : place ? base !== id ? joined(toDrawing(id, offDrawing(base))) : toDrawing(id, on === undefined ? new Matrix4() : offDrawing(on))
        : carrier !== undefined && drawn(carrier) ? toDrawing(carrier, new Matrix4()) : new Matrix4();
    moves.set(id, move);
    return move.clone();
  };

  const instances = assembly.instances.map(item => moved(item, moveOf(item.id)));
  const points = assembly.layout?.points.map(point => {
    const off = offDrawing(point.id);
    return {
      ...point, atMm: new Vector3(...point.atMm).applyMatrix4(off).toArray(),
      ...point.joint && { joint: { ...point.joint, axis: new Vector3(...point.joint.axis).transformDirection(off).toArray() } },
    };
  });
  const stood = { ...assembly, instances };
  const handJoints = handMates.map(({ place: _place, ...item }): HandJoint => {
    const joint = joints.get(item.turns[0]!)!, { origin, axis } = jointFrame(stood, joint);
    return { ...item, mate: joint.mate, atMm: origin, axis };
  });
  return { assembly: { ...stood, ...points && { layout: { ...assembly.layout!, points } } }, drawing: layoutOf(assembly), rides, handJoints, offDrawing };
}

/** The movement that takes a mounted component from the old layout to the new one, or null when nothing it stands on moved. */
function movement(before: Layout, after: Layout, mount: Mount): Matrix4 | null {
  if (mount.standInId !== undefined) {
    const was = standInOf(before, mount.standInId), now = standInOf(after, mount.standInId);
    if (!was || !now) return null;
    const from = standInFrame(before, was), to = standInFrame(after, now);
    return from.equals(to) ? null : to.multiply(from.invert());
  }
  const was = pointOf(before, mount.pointId), now = pointOf(after, mount.pointId);
  if (!was || !now) return null;
  const turn = new Quaternion();
  if (was.joint && now.joint) turn.setFromUnitVectors(new Vector3(...was.joint.axis), new Vector3(...now.joint.axis));
  const matrix = new Matrix4().makeTranslation(new Vector3(...now.atMm))
    .multiply(new Matrix4().makeRotationFromQuaternion(turn))
    .multiply(new Matrix4().makeTranslation(new Vector3(...was.atMm).negate()));
  return matrix.equals(new Matrix4()) ? null : matrix;
}

/** Where any motor stands on a joint: its origin at the point and its shaft, drawn along +Z, along the axis. */
export function motorPose(atMm: Vec3, axis: Vec3): Matrix4 {
  const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...axis).normalize());
  return new Matrix4().makeRotationFromQuaternion(turn).setPosition(new Vector3(...atMm));
}

/** Where a component stands on a point: a motor by its shaft, anything else with its middle there, turned as it is. */
function standingPose(assembly: AssemblyDocument, instance: AssemblyInstance, from: Pose, point: LayoutPoint, rebuilt?: Rebuilt): Pose {
  if (isMotor(assembly, instance)) return matrixPose(motorPose(point.atMm, point.joint?.axis ?? [0, 0, 1]));
  const extent = partExtent(resolvePart(assembly, instance.reference), rebuilt), turn = new Matrix4().extractRotation(poseMatrix(from));
  const middle = extent ? new Vector3(...extent.min).add(new Vector3(...extent.max)).multiplyScalar(0.5) : new Vector3();
  return matrixPose(turn.setPosition(new Vector3(...point.atMm).sub(middle.applyMatrix4(turn))));
}

/** A joint is driven by one motor, so a motor takes the place of the one that was there. */
function replaceMotor(draft: AssemblyDocument, instance: AssemblyInstance, pointId: string): void {
  if (!isMotor(draft, instance)) return;
  for (const other of mountedAt(draft, pointId)) if (other.id !== instance.id && isMotor(draft, other)) dropInstance(draft, other.id);
}

/** The joints a component can be put on as it is, other than the one it is on: none for a stand-in's part,
 * or for one held by a mate the user made or joined by one to something that stays where it is. */
export function mountJoints(assembly: AssemblyDocument, instanceId: string): string[] {
  const instance = assembly.instances.find(item => item.id === instanceId);
  const mount = instance && mountOf(instance);
  if (!instance || mount?.standInId !== undefined) return [];
  const byHand = assembly.mates.filter(mate => mate.metadata[LAYOUT_JOINT] === undefined);
  if (byHand.some(mate => mate.ends[1].instanceId === instanceId)) return [];
  const reached = new Set([instanceId]);
  for (const id of reached) for (const { ends } of byHand) if (ends.some(end => end.instanceId === id)) ends.forEach(end => reached.add(end.instanceId));
  if (assembly.instances.some(item => item.id !== instanceId && reached.has(item.id) && (item.grounded || mountOf(item)))) return [];
  return layoutOf(assembly).points.filter(point => point.joint && point.id !== mount?.pointId).map(point => point.id);
}

/** Stand a component on a layout point, from wherever it was, and mate what now meets there. With `place`,
 * it is also moved there, with what is mated to it. */
export function mountOn(assembly: AssemblyDocument, instanceId: string, pointId: string, place = false, rebuilt?: Rebuilt): AssemblyDocument {
  return editDocument(assembly, draft => {
    const instance = draft.instances.find(item => item.id === instanceId);
    const point = pointOf(layoutOf(draft), pointId);
    if (!instance || !point) throw Error('That joint is no longer in the layout.');
    replaceMotor(draft, instance, pointId);
    const { positionMm, rotationRad } = place ? standingPose(draft, instance, instance, point, rebuilt) : instance;
    instance.metadata[MOUNT] = { pointId, drawn: { positionMm, rotationRad } } satisfies Mount;
    if (place) {
      const by = poseMatrix({ positionMm, rotationRad }).multiply(poseMatrix(instance).invert());
      draft.instances = moveWith(draft, new Map([[instanceId, by]])).map(item => item.id === instanceId ? { ...item, positionMm, rotationRad } : item);
    }
    settleLayout(draft, assembly);
  });
}

/** Each link's end nearer the ground, worked out along the links from the fixed points. `known` gives the
 * ends of links that no fixed point reaches, and the links beyond those follow from them. */
export function parentEnds(layout: Layout, known: ReadonlyMap<string, string> = new Map()): Map<string, string> {
  const parents = new Map<string, string>(), reached = new Set(layout.points.filter(point => point.fixed).map(point => point.id));
  const walk = () => { for (const at of reached) {
    for (const link of linksAt(layout, at)) {
      if (parents.has(link.id)) continue;
      parents.set(link.id, at);
      reached.add(otherEnd(link, at));
    }
  } };
  walk();
  for (const link of layout.standIns.filter(isLink)) {
    const from = known.get(link.id);
    if (from === undefined || parents.has(link.id)) continue;
    parents.set(link.id, from);
    reached.add(from);
    reached.add(otherEnd(link, from));
  }
  walk();
  return parents;
}

/** Which side of each link its joints were made from. A chain with nothing fixed to the ground has no nearer
 * end, so its joints stay as they were made, and keep their limits and drive. */
function madeEnds(assembly: AssemblyDocument): Map<string, string> {
  const links = layoutOf(assembly).standIns.filter(isLink), ends = new Map<string, string>();
  const instances = new Map(assembly.instances.map(item => [item.id, item]));
  for (const mate of assembly.mates) {
    const at = mate.metadata[LAYOUT_JOINT];
    if (typeof at !== 'string') continue;
    mate.ends.forEach(({ instanceId }, moved) => {
      const instance = instances.get(instanceId), standInId = instance && mountOf(instance)?.standInId;
      const link = links.find(item => item.id === standInId && (item.shape.from === at || item.shape.to === at));
      // A link's part turns about its near end, and holds what turns at its far one.
      if (link) ends.set(link.id, moved ? at : otherEnd(link, at));
    });
  }
  return ends;
}

/** A layout point with its joint's axis as Z, where the parts meeting there are mated. */
function pointFrame(point: LayoutPoint): Matrix4 {
  const z = new Vector3(...point.joint?.axis ?? [0, 0, 1]);
  const x = new Vector3(Math.abs(z.x) < 0.9 ? 1 : 0, Math.abs(z.x) < 0.9 ? 0 : 1, 0);
  x.addScaledVector(z, -x.dot(z)).normalize();
  return new Matrix4().makeBasis(x, new Vector3().crossVectors(z, x), z).setPosition(new Vector3(...point.atMm));
}

interface LayoutJoints {
  /** The mate that holds each component, by the id of the component it moves. */
  joints: Map<string, { base: AssemblyInstance; moving: AssemblyInstance; point: LayoutPoint; kind: Mate['kind'] }>;
  /** What stands on the layout with nothing under it, so it is held where it is drawn. */
  grounded: Set<string>;
}

/** How the parts that meet at each layout point are joined: turning or sliding where the point is a
 * joint, fastened where it is not. Motors and envelopes stay on the ground side of a joint; the links
 * that go on from it, and any other part mounted there, are moved by it. */
function jointsOf(assembly: AssemblyDocument): LayoutJoints {
  const layout = layoutOf(assembly), parents = parentEnds(layout, madeEnds(assembly)), links = layout.standIns.filter(isLink);
  const byHand = assembly.mates.filter(mate => mate.metadata[LAYOUT_JOINT] === undefined);
  const joints: LayoutJoints['joints'] = new Map();
  const taken = new Set(byHand.map(mate => mate.ends[1].instanceId));
  const add = (base: AssemblyInstance, moving: AssemblyInstance, point: LayoutPoint, kind: Mate['kind']) => {
    // A part the user mated by hand keeps that mate, and a component is moved by one mate only.
    if (base === moving || taken.has(moving.id) || byHand.some(mate => mate.ends.every(end => end.instanceId === base.id || end.instanceId === moving.id))) return;
    taken.add(moving.id);
    joints.set(moving.id, { base, moving, point, kind });
  };
  const bodies = (items: { id: string }[]) => items.flatMap(item => bodyOf(assembly, item.id) ?? []);
  for (const point of layout.points) {
    const incoming = links.find(link => parents.has(link.id) && parents.get(link.id) !== point.id && otherEnd(link, parents.get(link.id)!) === point.id);
    const mounted = mountedAt(assembly, point.id), motors = mounted.filter(item => isMotor(assembly, item));
    const base = (incoming && bodyOf(assembly, incoming.id)) ?? motors[0];
    if (!base) continue;
    for (const held of [...motors, ...bodies(layout.standIns.filter(item => item.shape.kind === 'box' && item.shape.atId === point.id))]) add(base, held, point, 'fastened');
    const kind = !point.joint ? 'fastened' : point.joint.kind === 'turns' ? 'revolute' : 'slider';
    const moved = [...bodies(links.filter((link: Link) => parents.get(link.id) === point.id)), ...mounted.filter(item => !motors.includes(item))];
    for (const part of moved) add(base, part, point, kind);
  }
  const grounded = new Set(assembly.instances.filter(item => mountOf(item) && !taken.has(item.id)).map(item => item.id));
  return { joints, grounded };
}

/** The mate a motor mounted at a point turns, once parts meet there. */
export const turningMateAt = (assembly: AssemblyDocument, pointId: string): string | undefined =>
  assembly.mates.find(mate => mate.metadata[LAYOUT_JOINT] === pointId && mate.kind === 'revolute')?.id;

export const hasMate = (assembly: AssemblyDocument, mateId: string): boolean => assembly.mates.some(mate => mate.id === mateId);

/** Bring the layout's mates and anchors in line with what stands on it now, and say where each of its
 * joints was left. Only what the change affects is touched: a mate the user took off stays off, and a
 * part they anchored or released stays so. */
function syncJoints(draft: AssemblyDocument, before: AssemblyDocument): Record<string, Partial<JointValues>> {
  const was = jointsOf(before), now = jointsOf(draft);
  const old = new Map(before.mates.filter(mate => mate.metadata[LAYOUT_JOINT] !== undefined).map(mate => [mate.ends[1].instanceId, mate]));
  const values: Record<string, Partial<JointValues>> = {};
  const kept = draft.mates.filter(mate => mate.metadata[LAYOUT_JOINT] === undefined);
  const mountedTo = (assembly: AssemblyDocument) => new Map(assembly.instances.map(item => [item.id, mountOf(item)?.pointId]));
  const from = mountedTo(before), to = mountedTo(draft);
  for (const { base, moving, point, kind } of now.joints.values()) {
    // A component moved to another joint leaves the old joint's limits and name behind.
    const mate = from.get(moving.id) === to.get(moving.id) ? old.get(moving.id) : undefined;
    if (!mate && was.joints.get(moving.id)?.point.id === point.id) continue;
    const named = mate && pointOf(layoutOf(before), mate.metadata[LAYOUT_JOINT] as string)?.name === point.name;
    let name = named ? mate.name : point.name;
    for (let number = 2; kept.some(other => other.name === name); number++) name = `${point.name} ${number}`;
    const { coupling, ...rest } = mate ?? { id: `layout-joint-${moving.id}`, motion: null, limits: null, metadata: {} } as Partial<Mate> & Pick<Mate, 'id' | 'motion' | 'limits' | 'metadata'>;
    const frame = (instance: AssemblyInstance) => frameIn(mountOf(instance)!.drawn, pointFrame(point));
    kept.push({
      ...rest, name, kind, ...coupling && kind === 'slider' && { coupling },
      ends: [{ instanceId: base.id, portId: null, frame: frame(base) }, { instanceId: moving.id, portId: null, frame: frame(moving) }],
      metadata: { ...rest.metadata, [LAYOUT_JOINT]: point.id },
    });
    values[rest.id] = mate ? mateValues(before, mate) : { tx: 0, ty: 0, tz: 0, rz: 0 };
  }
  draft.mates = kept;
  releaseFollowers(draft);
  const stood = new Set(before.instances.filter(mountOf).map(item => item.id));
  const held = new Map<string, Matrix4>();
  for (const item of draft.instances) {
    if (mountOf(item) && (!stood.has(item.id) || was.grounded.has(item.id) !== now.grounded.has(item.id))) {
      item.grounded = now.grounded.has(item.id);
      // What is newly held is held where it is drawn, not where a test drag left it.
      const drawn = poseMatrix(mountOf(item)!.drawn), pose = poseMatrix(item);
      if (item.grounded && !near(drawn, pose)) held.set(item.id, drawn.multiply(pose.invert()));
    }
    // A motor drives the joint it is on, so it follows when it is moved or when that joint gets another mate.
    const drive = motorDriveOf(item), pointId = to.get(item.id);
    if (!drive || pointId === undefined) continue;
    const at = (mates: Mate[]) => mates.find(mate => mate.id === drive.mateId)?.metadata[LAYOUT_JOINT];
    if (hasMate(draft, drive.mateId) && from.get(item.id) === pointId && at(before.mates) === at(draft.mates)) continue;
    item.metadata[MOTOR_DRIVE] = { ...drive, mateId: turningMateAt(draft, pointId) ?? '' };
  }
  draft.instances = moveWith(draft, held);
  return values;
}

/** A stand-in drawn for a group of the system tree puts its part in that group, so the tree and the
 * layout stay one plan. */
function syncPlan(draft: AssemblyDocument): void {
  const wanted = layoutOf(draft).standIns.flatMap(item => {
    const body = bodyOf(draft, item.id);
    return body && draft.nodes.some(node => node.id === item.nodeId && node.kind === 'subassembly') ? [{ item, body }] : [];
  });
  const nodes = draft.nodes.filter(node => node.metadata[PLAN_NODE] === undefined || wanted.some(({ item }) => item.id === node.metadata[PLAN_NODE]));
  if (nodes.length < draft.nodes.length) {
    draft.nodes = nodes;
    dropUnusedParts(draft);
  }
  for (const { item, body } of wanted) {
    const node = draft.nodes.find(other => other.metadata[PLAN_NODE] === item.id) ?? {
      id: `${item.id}:part`, kind: 'part' as const, role: 'Started from its stand-in in the layout.',
      fidelity: 'approximate' as const, fidelitySource: 'user' as const, origin: null, metadata: { [PLAN_NODE]: item.id },
    };
    // A node comes after the group it is in.
    draft.nodes = [...draft.nodes.filter(other => other.id !== node.id), { ...node, parentId: item.nodeId!, name: item.name, part: structuredClone(body.reference) }];
  }
}

/** A proposal that placed a component owns it as the layout now has it, so it can still be undone. One
 * the user changed some other way keeps what was recorded. */
function syncProposals(draft: AssemblyDocument, before: AssemblyDocument): void {
  const placed = (assembly: AssemblyDocument) => assembly.proposals.flatMap(({ status, changes }) =>
    status === 'accepted' ? changes.flatMap(change => change.collection === 'instances' && change.after ? [{ change, after: change.after }] : []) : []);
  // Compared as they were before, since a document's copies of one component can be the same object.
  const recorded = new Map(placed(before).map(({ after }) => [after.id, after]));
  for (const { change, after: { id } } of placed(draft)) {
    const was = before.instances.find(item => item.id === id), now = draft.instances.find(item => item.id === id), after = recorded.get(id);
    if (now && (!was || !after || canonicalJson(was) === canonicalJson(after))) change.after = structuredClone(now);
  }
}

const near = (a: Matrix4, b: Matrix4) => a.elements.every((value, i) => Math.abs(value - b.elements[i]!) < 1e-6);

/** After any change to a layout or to what stands on it: move what it carries, drop the mount of
 * anything whose place has gone, mate what meets at its joints and keep the plan in step. The joints
 * stay where they were dragged to. Edits `draft`, which was `before` until the change. */
export function settleLayout(draft: AssemblyDocument, before: AssemblyDocument): void {
  if (!draft.layout && !before.layout) return;
  const from = layoutOf(before), to = layoutOf(draft);
  const moves = new Map<string, Matrix4>();
  const known = new Set(before.instances.map(item => item.id));
  for (const instance of draft.instances) {
    const mount = mountOf(instance);
    if (!mount) continue;
    const gone = mount.standInId !== undefined ? !standInOf(to, mount.standInId) : !pointOf(to, mount.pointId);
    if (gone) { delete instance.metadata[MOUNT]; continue; }
    // One that comes back stands on its point as it is drawn now, not as it was when it left.
    if (mount.pointId !== undefined && !known.has(instance.id)) {
      if (!draft.instances.includes(instance)) continue;
      replaceMotor(draft, instance, mount.pointId);
      const drawn = standingPose(draft, instance, mount.drawn, pointOf(to, mount.pointId)!);
      Object.assign(instance, drawn);
      instance.metadata[MOUNT] = { pointId: mount.pointId, drawn } satisfies Mount;
      continue;
    }
    const by = movement(from, to, mount);
    if (!by) continue;
    // What a test drag did to the component is done again to where it now stands.
    const was = poseMatrix(mount.drawn), pose = poseMatrix(instance), now = by.multiply(was);
    moves.set(instance.id, pose.clone().multiply(was.invert()).multiply(now).multiply(pose.clone().invert()));
    instance.metadata[MOUNT] = { ...mount, drawn: matrixPose(now) } satisfies Mount;
  }
  draft.instances = moveWith(draft, moves);
  const values = syncJoints(draft, before);
  syncPlan(draft);
  const driven = driveMates(draft, values);
  draft.mates = driven.mates;
  draft.instances = draft.instances.map((item, i) => near(poseMatrix(item), poseMatrix(driven.instances[i]!)) ? item : driven.instances[i]!);
  syncProposals(draft, before);
}
