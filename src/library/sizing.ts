/* Sizing the screws of a fastened joint: what hangs on the far side of it, and the
 * payload the design states, against each screw's rating. The result is a proposal to
 * record that load on the screws, where the selection check and the bill of materials
 * read it. It is a static estimate from published figures, not a joint analysis.
 * See docs/standard-parts.md. */
import { Euler, Vector3 } from 'three';
import { editDocument } from '../precision/documentFile';
import {
  identity, resolvePart,
  type AssemblyChange, type AssemblyDocument, type AssemblyInstance, type InstanceDemand, type Mate, type Proposal,
} from '../precision/documents';
import { massPending, partCenter, partMassKg } from '../precision/massProperties';
import { frameMatrix, mateFrames, poseMatrix } from '../precision/mates';
import type { Rebuilt } from '../precision/partSolid';
import { componentBounds } from '../precision/useAssembly';
import { items, type LibraryItem } from './catalog';
import { canHold, holesOf, pinCanHold, shankReaches } from './fasteners';
import { fittingOfItemId } from './fittingStandards';
import { shearLoadings } from './shearPlanes';
import { acrossPlanes, pinOfItemId, screwOfItemId, type ShearLoading } from './standards';
import { checkSelection, checkText, DEFAULT_SAFETY_FACTOR, type Check } from './selection';
import { LOADS_FROM, LOADS_FROM_SIZING, LOADS_SCREW } from './loadMark';
import { itemFor, sharedView, type LibraryView } from './view';

export const SIZING_RECIPE = 'fastener-sizing';
export const GRAVITY = 9.80665;
const LB_KG = 0.45359237;
const LINE_TOLERANCE_MM = 0.2;

export interface Placed { instance: AssemblyInstance; item?: LibraryItem }
/** A set of screws that hold the same components. */
export interface ScrewJoint { members: string[]; axis: Vector3; screws: (Placed & { item: LibraryItem })[] }
type Joint = ScrewJoint;
type KindJoint = Joint & { kind: LibraryItem['category'] };
type Edge = [string, string];

const isHardware = (item?: LibraryItem) => ['screw', 'nut', 'washer', 'pin', 'insert', 'rivet', 'spring'].includes(item?.category ?? '');
/** The parts that hold components together, and whose joint loads are worked out. */
export type JoiningKind = 'screw' | 'pin' | 'rivet';
const axisOf = (instance: AssemblyInstance) => new Vector3(0, 0, 1).applyEuler(new Euler(...instance.rotationRad, 'XYZ'));
const at = (instance: AssemblyInstance) => new Vector3(...instance.positionMm);
const parallel = (a: Vector3, b: Vector3) => Math.abs(a.dot(b)) > 1 - 1e-6;
/** Distance of a point from the line through `origin` along the unit `direction`. */
const fromLine = (point: Vector3, origin: Vector3, direction: Vector3) => {
  const offset = point.clone().sub(origin);
  return offset.addScaledVector(direction, -offset.dot(direction)).length();
};
const amount = (value: number) => new Intl.NumberFormat('en-US', { maximumSignificantDigits: 3 }).format(value);
const mass = (kg: number) => kg < 1 ? `${amount(kg * 1000)} g` : `${amount(kg)} kg`;
const listed = (names: string[]) => {
  const counts = new Map<string, number>();
  for (const name of names.map(value => value.replace(/ \(\d+\)$/, ''))) counts.set(name, (counts.get(name) ?? 0) + 1);
  const entries = [...counts].map(([name, count]) => count > 1 ? `${count} × ${name}` : name);
  return entries.length > 4 ? `${entries.slice(0, 4).join(', ')} and ${entries.length - 4} more` : entries.join(', ');
};

/** The component a fastened mate attaches a piece of hardware to. */
function hostOf(assembly: AssemblyDocument, instanceId: string, structural: Set<string>): string | undefined {
  for (const mate of assembly.mates) {
    if (mate.kind !== 'fastened') continue;
    const [a, b] = mate.ends.map(end => end.instanceId);
    if (a === instanceId && structural.has(b)) return b;
    if (b === instanceId && structural.has(a)) return a;
  }
  return undefined;
}

/** What one screw or pin holds: the component it is fastened to, those with a hole it passes
 * through, and a bought part such as a motor whose unmodeled thread its tip reaches. */
function membersOf(assembly: AssemblyDocument, screw: Placed & { item: LibraryItem }, structural: Placed[], host: string | undefined, rebuilt?: Rebuilt): string[] {
  const head = at(screw.instance), axis = axisOf(screw.instance), length = screw.item.lengthMm!;
  const reference = screwOfItemId(screw.item.itemId), pin = pinOfItemId(screw.item.itemId), rivet = fittingOfItemId(screw.item.itemId);
  const tip = head.clone().addScaledVector(axis, 0.5 - length);
  const members = new Set(host ? [host] : []);
  for (const { instance, item } of structural) {
    const part = resolvePart(assembly, instance.reference);
    const matrix = poseMatrix(instance);
    const threaded = item && componentBounds(assembly, instance.id, rebuilt).expandByScalar(1e-6).containsPoint(tip);
    const passes = holesOf(part, rebuilt).some(hole => {
      if (reference && !canHold(reference, hole)) return false;
      if (pin && !pinCanHold(pin.diameterMm, hole)) return false;
      if (rivet?.component === 'rivet' && !pinCanHold(rivet.diameterMm, hole)) return false;
      const ends = [new Vector3(...hole.from), new Vector3(...hole.from).addScaledVector(new Vector3(...hole.axis), hole.lengthMm)]
        .map(point => point.applyMatrix4(matrix));
      if (fromLine(ends[0], head, axis) > LINE_TOLERANCE_MM || fromLine(ends[1], head, axis) > LINE_TOLERANCE_MM) return false;
      // Along the axis, measured from under the head: the shank runs from -length to 0.
      const [low, high] = ends.map(point => point.sub(head).dot(axis)).sort((a, b) => a - b);
      return shankReaches(length, low, high);
    });
    if (passes || threaded) members.add(instance.id);
  }
  return [...members].sort();
}

/** A part turning on a motor's shaft is carried by the motor, though its mate is
 * usually drawn to the face the motor is bolted to. */
function loadPath(assembly: AssemblyDocument, mate: Mate, structural: Map<string, Placed>): Edge {
  const ends = mate.ends.map(end => end.instanceId) as Edge;
  if (mate.kind !== 'revolute' && mate.kind !== 'cylindrical') return ends;
  const frame = poseMatrix(assembly.instances.find(item => item.id === ends[0])!).multiply(frameMatrix(mateFrames(assembly, mate)[0]));
  const origin = new Vector3().setFromMatrixPosition(frame), axis = new Vector3().setFromMatrixColumn(frame, 2).normalize();
  for (const { instance, item } of structural.values()) {
    if (item?.category !== 'motor' || item.geometry.kind !== 'stack' || ends.includes(instance.id)) continue;
    const shaft = axisOf(instance);
    if (!parallel(shaft, axis) || fromLine(at(instance), origin, axis) > LINE_TOLERANCE_MM) continue;
    const bolted = assembly.mates.find(other => other.kind === 'fastened'
      && other.ends.some(end => end.instanceId === instance.id) && other.ends.some(end => ends.includes(end.instanceId)));
    const base = bolted?.ends.find(end => end.instanceId !== instance.id)?.instanceId;
    if (base) return [instance.id, ends.find(id => id !== base)!];
  }
  return ends;
}

function reach(start: string[], edges: Edge[]): Set<string> {
  const found = new Set(start);
  for (const id of found) {
    for (const [a, b] of edges) {
      if (a === id) found.add(b);
      if (b === id) found.add(a);
    }
  }
  return found;
}

/** The components the screws or pins of a joint hold up, or why that cannot be told. */
function carriedBy(joint: KindJoint, edges: Edge[], jointEdges: Edge[], grounded: string[], names: Map<string, string>): string[] {
  const all = [...edges, ...jointEdges];
  const members = new Set(joint.members);
  const before = reach(grounded, all);
  if (joint.members.length === 1) {
    const [only] = joint.members;
    // Nothing is modeled behind a single part: on the grounded one, the screws hold it all down.
    if (grounded.length === 1 && grounded[0] === only) return [...before];
    throw Error(`what is on the far side of the ${joint.kind}s in ${names.get(only)} is not modeled`);
  }
  const after = reach(grounded, all.filter(([a, b]) => !(members.has(a) && members.has(b))));
  if (joint.members.some(id => !before.has(id))) throw Error(`${joint.members.map(id => names.get(id)).join(' and ')}: nothing connects it to an anchored component`);
  const carried = [...before].filter(id => !after.has(id));
  if (!carried.length) throw Error(`${joint.members.map(id => names.get(id)).join(' and ')} are also held another way, so how the load splits is not worked out`);
  return carried;
}

/** The payload the design brief states, in kilograms. */
function payloadKg(assembly: AssemblyDocument): { kg: number; text: string } | null {
  const requirement = assembly.brief?.requirements.find(item => item.id === 'payload');
  const value = Number(requirement?.value);
  if (!requirement || !(value > 0)) return null;
  const kg = requirement.unit === 'lb' ? value * LB_KG : requirement.unit === 'kg' ? value : null;
  return kg === null ? null : { kg, text: `${value} ${requirement.unit}` };
}

/** Unit directions in the plane square to `axis`, a degree apart. */
function directions(axis: Vector3): Vector3[] {
  const u = new Vector3(1, 0, 0);
  if (Math.abs(u.dot(axis)) > 0.9) u.set(0, 1, 0);
  u.addScaledVector(axis, -u.dot(axis)).normalize();
  const v = new Vector3().crossVectors(axis, u);
  return Array.from({ length: 180 }, (_, i) => u.clone().multiplyScalar(Math.cos(i * Math.PI / 180)).addScaledVector(v, Math.sin(i * Math.PI / 180)));
}

/** Per screw and per newton millimetre of bending about the pattern's center, the
 * most tension any screw takes, in the worst direction. Null when the screws are in
 * one line, so that they cannot resist bending about it by themselves. */
function bendingShare(arms: Vector3[], axis: Vector3): number | null {
  let worst = 0;
  for (const direction of directions(axis)) {
    const distances = arms.map(arm => arm.dot(direction));
    const sum = distances.reduce((total, value) => total + value * value, 0);
    if (sum < 1e-6) return null;
    worst = Math.max(worst, Math.max(...distances.map(Math.abs)) / sum);
  }
  return worst;
}

/** The loads on one screw of a joint and what went into them. */
function loadsOf(assembly: AssemblyDocument, joint: Joint, carried: string[], hardware: Map<string, Placed[]>, library: LibraryView, rebuilt?: Rebuilt) {
  const center = joint.screws.reduce((sum, screw) => sum.add(at(screw.instance)), new Vector3()).divideScalar(joint.screws.length);
  const { axis } = joint;
  const weighed: string[] = [], unweighed: string[] = [];
  /** Mass times distance from the pattern's center, in kg·mm. */
  const moment = new Vector3();
  let kg = 0, farthest = new Vector3();
  const own = new Set(joint.screws.map(screw => screw.instance.id));
  const loads = [
    ...carried.map(id => assembly.instances.find(item => item.id === id)!),
    ...carried.flatMap(id => hardware.get(id) ?? []).map(entry => entry.instance).filter(instance => !own.has(instance.id)),
  ];
  for (const instance of loads) {
    const part = resolvePart(assembly, instance.reference);
    if (massPending(part, rebuilt)) throw Error('Parts are still being built. Size the fasteners again when the model has settled.');
    const value = part.body ? partMassKg(part, rebuilt, library) : null;
    if (value === null) {
      unweighed.push(instance.name);
      continue;
    }
    weighed.push(instance.name);
    kg += value;
    moment.addScaledVector(partCenter(part, instance, rebuilt).sub(center), value);
    const { min, max } = componentBounds(assembly, instance.id, rebuilt);
    for (let corner = 0; corner < 8; corner++) {
      const point = new Vector3(corner & 1 ? max.x : min.x, corner & 2 ? max.y : min.y, corner & 4 ? max.z : min.z).sub(center);
      if (point.length() > farthest.length()) farthest = point;
    }
  }
  const payload = payloadKg(assembly);
  if (payload) {
    kg += payload.kg;
    moment.addScaledVector(farthest, payload.kg);
  }

  // A motor held by these screws twists them with its torque.
  const motors = joint.members.flatMap(id => {
    const instance = assembly.instances.find(item => item.id === id)!;
    const item = itemFor(resolvePart(assembly, instance.reference), library);
    if (item?.category !== 'motor' || !parallel(axisOf(instance), axis)) return [];
    const rating = item.ratings.find(entry => entry.quantity === 'torqueNm');
    const stated = instance.demand?.torqueNm;
    const torqueNm = stated ?? rating?.limit;
    return torqueNm ? [{ torqueNm, text: `${amount(torqueNm)} N·m from the motor, ${stated === undefined ? `its ${rating!.label.toLowerCase()}` : 'the torque stated for it'}` }] : [];
  });

  // Gravity may point anywhere, since the mechanism moves. So the whole weight counts
  // as tension and as shear, and each moment is taken at its worst direction.
  const force = kg * GRAVITY;
  const bending = moment.length() * GRAVITY;
  const twisting = moment.clone().addScaledVector(axis, -moment.dot(axis)).length() * GRAVITY
    + motors.reduce((sum, motor) => sum + motor.torqueNm * 1000, 0);
  const arms = joint.screws.map(screw => {
    const arm = at(screw.instance).sub(center);
    return arm.addScaledVector(axis, -arm.dot(axis));
  });
  const share = bendingShare(arms, axis);
  const polar = arms.reduce((sum, arm) => sum + arm.lengthSq(), 0);
  const count = joint.screws.length;
  const unresisted = [
    ...share === null && bending > 0.5 ? ['bending: the screws are in one line, so what resists it is the faces they clamp, which is not checked'] : [],
    ...polar < 1e-6 && twisting > 0.5 ? ['twisting: a single screw resists it only by friction, which is not checked'] : [],
  ];
  return {
    axialN: force / count + (share ?? 0) * bending,
    shearN: force / count + (polar < 1e-6 ? 0 : twisting * Math.max(...arms.map(arm => arm.length())) / polar),
    force, bending, twisting, kg, payload, weighed, unweighed, motors, unresisted,
  };
}

/** The smallest thread whose ratings carry the loads with the same number of screws, each cut as `loadings` says. */
function threadThatCarries(axialN: number, shearN: number, safetyFactor: number, loadings: ShearLoading[]): string | undefined {
  return items.filter(item => item.category === 'screw')
    .find(item => loadings.every(loading => checkSelection(acrossPlanes(item, loading), { safetyFactor, axialN, shearN }).verdict === 'within'))?.thread;
}

/** The check nearest its rating. One with no rating counts only where none has one. */
const worstOf = (checks: Check[]) => checks.reduce((worst, check) => (check.utilization ?? -1) > (worst.utilization ?? -1) ? check : worst);
/** Rounded up: a recorded load must not read lower than what was worked out. */
const up = (value: number) => Math.ceil(value * 10 - 1e-9) / 10;

/** Where a rating came from, after the sentence that compares with it. */
const sourceText = ({ rating }: Check, library: LibraryView): string =>
  rating ? ` ${rating.quantity === 'shearN' && rating.derived ? 'Estimate from ' : ''}${library.source(rating.sourceId)?.issuingBody ?? ''}.` : '';

function sizeJoint({ joint, carried, load }: JointAnalysis, assembly: AssemblyDocument, names: Map<string, string>, groupId: string, id: string, library: LibraryView, loadingOf: (instance: AssemblyInstance) => ShearLoading): Proposal | null {
  const axialN = up(load.axialN), shearN = up(load.shearN);
  const results = joint.screws.map(screw => {
    const before = screw.instance.demand;
    const demand: InstanceDemand = { ...before, safetyFactor: before?.safetyFactor ?? DEFAULT_SAFETY_FACTOR, axialN, shearN };
    const loading = loadingOf(screw.instance);
    return { screw, demand, loading, result: checkSelection(acrossPlanes(screw.item, loading), demand) };
  });
  const changes: AssemblyChange[] = results
    .filter(({ screw, demand }) => screw.instance.demand?.axialN !== demand.axialN || screw.instance.demand?.shearN !== demand.shearN)
    .map(({ screw, demand }) => ({ collection: 'instances', before: screw.instance, after: { ...screw.instance, demand, metadata: { ...screw.instance.metadata, [LOADS_FROM]: LOADS_FROM_SIZING, [LOADS_SCREW]: screw.item.itemId } } }));
  if (!changes.length) return null;

  const checksOf = (quantity: 'axialN' | 'shearN') => worstOf(results.flatMap(({ result }) => result.checks.filter(check => check.quantity === quantity)));
  const tension = checksOf('axialN'), shear = checksOf('shearN');
  const over = results.some(({ result }) => result.verdict === 'over');
  const unrated = results.filter(({ result }) => result.checks.some(check => check.state === 'no-rating')).map(({ screw }) => screw.instance.name);
  const partly = load.unweighed.length > 0 || load.unresisted.length > 0;
  const count = joint.screws.length;
  const threads = [...new Set(joint.screws.map(screw => screw.item.thread!))];
  // The side that holds is named first, then what hangs on it.
  const where = [...joint.members].sort((a, b) => Number(carried.includes(a)) - Number(carried.includes(b)))
    .map(member => names.get(member)).join(' – ');
  const bigger = over ? threadThatCarries(axialN, shearN, Math.max(...results.map(({ demand }) => demand.safetyFactor)), results.map(({ loading }) => loading)) : undefined;
  const replaced = joint.screws.some(screw => screw.instance.demand?.axialN !== undefined || screw.instance.demand?.shearN !== undefined);

  return {
    id, status: 'pending', requires: [],
    title: `${where}: ${count} × ${threads.join(' and ')} ${over ? 'over rating' : unrated.length ? 'not checked, no published strength' : partly ? 'within rating for the load known' : 'within rating'}`,
    source: { recipeId: SIZING_RECIPE, recipeVersion: 1, groupId, prompt: null, parameters: [] },
    rationale: [
      `Carried: ${[load.weighed.length ? `${listed(load.weighed)}, ${mass(load.kg - (load.payload?.kg ?? 0))}` : '',
        load.payload ? `the ${load.payload.text} payload of the brief, taken to act at the farthest point of what is carried` : ''].filter(Boolean).join('; plus ')}. Weight ${amount(load.force)} N.`,
      `Worst pose, since gravity can act in any direction: ${amount(load.bending / 1000)} N·m bending and ${amount(load.twisting / 1000)} N·m twisting about the center of the screws${
        load.motors.length ? `, including ${load.motors.map(motor => motor.text).join(' and ')}` : ''}.`,
      `Tension, each screw: ${checkText(tension)}${sourceText(tension, library)}`,
      `Shear, each screw: ${checkText(shear)}${sourceText(shear, library)}`,
      ...unrated.length ? [`Not checked, no published strength: ${listed(unrated)}.`] : [],
      ...bigger ? [`With this pattern ${bigger} screws would carry it. The holes would have to change too.`] : [],
      ...over && !bigger ? ['No screw size in the library carries it with this pattern. Add screws or spread them further apart.'] : [],
      ...load.unweighed.length ? [`Left out of the load, mass unknown: ${listed(load.unweighed)}.`] : [],
      ...load.unresisted.map(text => `Not covered: ${text}.`),
      `Accepting records ${replaced ? 'these loads in place of the ones stated' : 'these loads'} on the screws, for the selection check and the bill of materials. Preload, friction, fatigue, impact and the strength of threads and parts are not checked.`,
    ],
    changes,
  };
}

type Loads = ReturnType<typeof loadsOf>;
/** One set of screws with what it carries and the loads each screw takes, worked out from the design as it is. */
export interface JointAnalysis { joint: ScrewJoint; carried: string[]; load: Loads }
/** Screws whose load could not be worked out, and why. */
export interface Unsized { reason: string; screws: (Placed & { item: LibraryItem })[]; members: string[] }
export interface FastenerAnalysis { sized: JointAnalysis[]; unsized: Unsized[]; names: Map<string, string> }

/** The loads on every screwed joint of the assembly, or every pinned one, at the worst pose, from the masses of
 * what hangs beyond it and the payload of the brief. Throws only where nothing can be said at all: no library
 * screws or pins, nothing anchored, or a part still being built. Used by the sizing proposal, the bolt check
 * and the pin check. */
export function analyzeFasteners(assembly: AssemblyDocument, rebuilt?: Rebuilt, library: LibraryView = sharedView, kind: JoiningKind = 'screw'): FastenerAnalysis {
  const placed: Placed[] = assembly.instances.map(instance => ({ instance, item: itemFor(resolvePart(assembly, instance.reference), library) }));
  const fasteners = placed.filter((entry): entry is Placed & { item: LibraryItem } => entry.item?.category === 'screw' || entry.item?.category === 'pin' || entry.item?.category === 'rivet');
  if (!fasteners.some(entry => entry.item.category === kind)) throw Error(`There are no library ${kind}s to size. Add fasteners first.`);
  const structural = new Map(placed.filter(entry => !isHardware(entry.item)).map(entry => [entry.instance.id, entry]));
  const ids = new Set(structural.keys());
  const names = new Map(placed.map(({ instance }) => [instance.id, instance.name]));
  const grounded = [...structural.values()].filter(entry => entry.instance.grounded).map(entry => entry.instance.id);
  if (!grounded.length) throw Error('Anchor the component the design stands on, so it is clear what each joint holds up.');

  const hardware = new Map<string, Placed[]>();
  for (const entry of placed.filter(entry => isHardware(entry.item))) {
    const host = hostOf(assembly, entry.instance.id, ids);
    if (host) hardware.set(host, [...hardware.get(host) ?? [], entry]);
  }

  // Screws and pins are joints apart, and either kind holds its parts together for the other.
  const joints: KindJoint[] = [], unsized: Unsized[] = [];
  for (const screw of fasteners) {
    const members = membersOf(assembly, screw, [...structural.values()], hostOf(assembly, screw.instance.id, ids), rebuilt);
    const category = screw.item.category;
    if (!members.length) {
      if (category === kind) unsized.push({ reason: `${screw.instance.name} is not fastened to anything`, screws: [screw], members });
      continue;
    }
    const axis = axisOf(screw.instance);
    const joint = joints.find(item => item.kind === category && item.members.join() === members.join() && parallel(item.axis, axis));
    if (joint) joint.screws.push(screw);
    else joints.push({ members, axis, screws: [screw], kind: category });
  }

  const edges = assembly.mates.map(mate => loadPath(assembly, mate, structural)).filter(([a, b]) => ids.has(a) && ids.has(b));
  const jointEdges = joints.flatMap(joint => joint.members.slice(1).map((member): Edge => [joint.members[0], member]));
  const sized: JointAnalysis[] = [];
  for (const joint of joints.filter(item => item.kind === kind)) {
    try {
      const carried = carriedBy(joint, edges, jointEdges, grounded, names);
      const load = loadsOf(assembly, joint, carried, hardware, library, rebuilt);
      if (!load.weighed.length && !load.payload) throw Error(`nothing with a known mass hangs on the joint of ${joint.members.map(member => names.get(member)).join(' and ')}`);
      sized.push({ joint, carried, load });
    } catch (cause) {
      const reason = cause instanceof Error ? cause.message : String(cause);
      if (reason.startsWith('Parts are still being built')) throw cause;
      unsized.push({ reason, screws: joint.screws, members: joint.members });
    }
  }
  return { sized, unsized, names };
}

/** The assembly with one proposal per fastened joint, sizing its screws. */
export function proposeFastenerSizing(assembly: AssemblyDocument, rebuilt?: Rebuilt, library: LibraryView = sharedView): AssemblyDocument {
  if (assembly.proposals.some(item => item.status === 'pending' && item.source.recipeId === SIZING_RECIPE)) {
    throw Error('Fastener sizing is already waiting in the review queue. Accept or reject it first.');
  }
  const { sized: analyses, unsized, names } = analyzeFasteners(assembly, rebuilt, library);
  const skipped = new Set(unsized.map(item => item.reason));
  const groupId = identity();
  const loadingOf = shearLoadings(assembly, library, rebuilt);
  const proposals: Proposal<AssemblyChange>[] = [];
  let sized = 0;
  analyses.forEach((analysis, i) => {
    const proposal = sizeJoint(analysis, assembly, names, groupId, `${groupId}:joint-${i + 1}`, library, loadingOf) as Proposal<AssemblyChange> | null;
    if (proposal) proposals.push(proposal);
    else sized++;
  });

  const notSized = skipped.size ? `Not sized: ${[...skipped].join('; ')}.` : '';
  if (!proposals.length) {
    throw Error(sized ? `The loads recorded on the screws are already up to date. ${notSized}`.trim() : `No joint could be sized. ${notSized}`.trim());
  }
  if (notSized) proposals[0] = { ...proposals[0], rationale: [...proposals[0].rationale, notSized] };
  return editDocument(assembly, draft => { draft.proposals = [...draft.proposals, ...proposals]; });
}
