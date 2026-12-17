/* A way through a part for a cable. W1 (`wireFit.ts`) finds where a run goes through material a part has no
 * opening for; this proposes the opening: a round hole drilled through the wall, or, for a cable that lies
 * along a surface, a straight groove cut the length of the part. It is one review in the queue that revises
 * the part, so accepting it changes the part, its drawing (made from the solid) and the assembly's pin of it
 * together, and Undo takes all of it back. Nothing changes until it is accepted.
 *
 * Only where no opening exists: a cable that already goes through a hole wide enough for it, or runs
 * 'near' one that would take it, gets no proposal and is told which hole it is.
 *
 * The room an opening is given is the bundle plus `OPENING_CLEARANCE_MM`, plus `PassageAllowance.extraMm`.
 * The allowance is where wire heat (`wireHeat.ts`) enlarges the opening: the heat check's larger opening is sized here too. */

import { Triangle, Vector3 } from 'three';
import { toFaceUV } from '../kernel/references';
import type { KernelEvaluation, KernelFace, KernelSolid } from '../kernel/types';
import { editDocument } from './documentFile';
import {
  identity, referenceTo, resolvePart,
  type AssemblyChange, type AssemblyDocument, type AssemblyInstance, type FaceReference, type PartDocument, type PartFeature, type Proposal, type SketchFeature,
} from './documents';
import { exportKinds, exportsOf } from './exports';
import { findingsFor, type Finding } from './findings';
import { poseMatrix } from './mates';
import { planeFrames, type SketchPlane, type Vec3 } from './model';
import { addPoint, finishSketch, newDraft, newSketch } from './sketchDraft';
import { studiesOf, subjectOf } from './studies';
import type { Rebuilt } from './partSolid';
import { checkWires, wireFingerprint, OPENING_CLEARANCE_MM, type BlockedCrossing, type WireCrossing, type WireFitResult, type WireKernel } from './wireFit';
import { putModifier } from './partAuthoring';
import { acceptProposal } from './proposals';

export const PASSAGE_RECIPE = 'wire-passage';
/** Set on the features a proposal adds, so a part can say which of its openings are for cables. */
export const WIRE_PASSAGE = 'wirePassage';
export interface PassageMark { kind: 'hole' | 'groove'; bundleMm: number; run: string }

/** A hole is drilled square to a face. A cable crossing more slanted than this needs one so wide that moving a waypoint is better. */
export const MAX_SLANT_DEG = 45;
/** A hole is not offered that would be wider than this many bundle thicknesses: the cable crosses too slanted for one drilled square. */
const MAX_HOLE_RATIO = 3;
/** A hole that is blind goes this far past the wall, so the wall is cleared whole. */
const OVERRUN_MM = 0.5;
/** A cable along an axis of the part may drift this far sideways over the stretch it meets the part before a straight groove cannot follow it. */
const MAX_DRIFT_MM = 0.5;
/** A cable that sinks into a surface by less than this share of its thickness lies along it; more, it goes through. */
const SHALLOW = 0.9;
/** The plane a cable goes in at is this near, along the cable, to where its bundle first meets the part. */
const ENTRY_REACH_MM = 10;

/** Extra room asked of an opening beyond the bundle and the standing clearance. Wire heat sets this (`heatAllowance`). */
export interface PassageAllowance { extraMm: number; why: string | null }
export const noAllowance: PassageAllowance = { extraMm: 0, why: null };

const tidy = (value: number) => Math.round(value * 1000) / 1000 || 0;
const roundUp = (value: number, step = 0.1) => tidy(Math.ceil(value / step - 1e-9) * step);
const vec = (value: readonly number[]) => new Vector3(value[0], value[1], value[2]);
const mm = (value: number) => `${Number(value.toFixed(2))} mm`;

/** How wide a hole must be for a bundle to go through it at a slant: the bundle's shadow on the hole's plane, and the lean over the wall's depth. */
export function holeDiameterMm(bundleMm: number, slantRad: number, depthMm: number, allowance: PassageAllowance = noAllowance): number {
  return roundUp(bundleMm / Math.cos(slantRad) + depthMm * Math.tan(slantRad) + OPENING_CLEARANCE_MM + allowance.extraMm);
}
/** How wide a groove must be for the bundle to lie in it, along an axis of the part. */
export function grooveWidthMm(bundleMm: number, driftMm: number, allowance: PassageAllowance = noAllowance): number {
  return roundUp(bundleMm + driftMm + OPENING_CLEARANCE_MM + allowance.extraMm);
}

/** The ways a crossing can be given a way through, or why not. */
export interface PassageOptions {
  /** The part is not changed unless one of these is chosen. */
  hole: PassagePlan | { why: string };
  groove: PassagePlan | { why: string };
}
export interface PassagePlan {
  kind: 'hole' | 'groove';
  crossingId: string;
  instanceId: string;
  /** The part as it is, and with the new features. The revision is the proposal's to advance. */
  before: PartDocument;
  features: PartFeature[];
  /** The size across: the hole's diameter, or the groove's width and depth. */
  sizeMm: number;
  depthMm: number | null;
  /** The face the opening starts from, as the part names it. */
  face: string;
  /** What was worked out, in words written in metric. */
  lines: string[];
}

const isPlan = (value: PassageOptions['hole']): value is PassagePlan => 'features' in value;
export const planOf = (value: PassageOptions['hole']): PassagePlan | null => isPlan(value) ? value : null;

/** The flat face of a solid that holds `point` and faces `normal`: how a face W1 named is found among the kernel's. */
function faceHolding(solid: KernelSolid, point: Vector3, normal: Vector3): KernelFace | null {
  return nearestFace(solid, face => {
    const n = face.normal && vec(face.normal).normalize();
    return n && n.dot(normal) > 0.995 && Math.abs(n.dot(point.clone().sub(vec(face.center)))) < 0.1 ? point : null;
  }, 0.5);
}

/** The flat face a cable goes in at when none was named: the one facing back along the way it runs whose plane the cable meets
 * nearest the part, which may be where a narrower hole is already, so a face is taken when its material is within `slackMm`. */
function faceAt(solid: KernelSolid, point: Vector3, direction: Vector3, slackMm: number): KernelFace | null {
  return nearestFace(solid, face => {
    if (!face.normal) return null;
    const normal = vec(face.normal).normalize();
    const facing = normal.dot(direction);
    if (facing > -0.2) return null;
    // Where the line the cable lies on meets the plane of the face, which may be a little before or after where the bundle first touches.
    const reach = vec(face.center).sub(point).dot(normal) / facing;
    return Math.abs(reach) > ENTRY_REACH_MM ? null : point.clone().addScaledVector(direction, reach);
  }, slackMm);
}

/** Of the faces `meets` gives a point for, the one whose material is nearest that point, within `slackMm`. */
function nearestFace(solid: KernelSolid, meets: (face: KernelFace) => Vector3 | null, slackMm: number): KernelFace | null {
  let best: { face: KernelFace; distance: number } | null = null;
  const corner = (index: number) => new Vector3(solid.positions[index * 3], solid.positions[index * 3 + 1], solid.positions[index * 3 + 2]);
  for (const face of solid.faces) {
    const point = meets(face);
    if (!point) continue;
    for (let t = face.triangleStart; t < face.triangleStart + face.triangleCount; t++) {
      const shape = new Triangle(corner(solid.indices[t * 3]), corner(solid.indices[t * 3 + 1]), corner(solid.indices[t * 3 + 2]));
      const distance = shape.closestPointToPoint(point, new Vector3()).distanceTo(point);
      if (!best || distance < best.distance) best = { face, distance };
    }
  }
  return best && best.distance <= slackMm ? best.face : null;
}

/** Where a cable meets a part, in the part's own coordinates. */
function localCrossing(assembly: AssemblyDocument, crossing: BlockedCrossing) {
  const instance = assembly.instances.find(item => item.id === crossing.instanceId)!;
  const into = poseMatrix(instance).invert();
  return {
    instance,
    entry: vec(crossing.entryMm).applyMatrix4(into), exit: vec(crossing.exitMm).applyMatrix4(into),
    direction: vec(crossing.direction).transformDirection(into).normalize(),
    into,
  };
}

/** The hole, and the groove, that would give one blocked crossing a way through, or why neither would. */
export function passageOptions(
  assembly: AssemblyDocument, crossing: BlockedCrossing, bundleMm: number, solid: KernelSolid, allowance: PassageAllowance = noAllowance,
): PassageOptions {
  const instance = assembly.instances.find(item => item.id === crossing.instanceId);
  if (!instance) return { hole: { why: 'That component is no longer in the assembly.' }, groove: { why: 'That component is no longer in the assembly.' } };
  const part = resolvePart(assembly, instance.reference);
  if (part.source.kind !== 'custom') {
    const why = `${part.name} is a standard part from a library, which is used as it is. Move a waypoint so the cable goes round it.`;
    return { hole: { why }, groove: { why } };
  }
  const local = localCrossing(assembly, crossing);
  // The material the bundle goes through is in the world; bring it into the part's frame to measure it.
  const shape = measure(crossing, local.into, local.direction);
  const lies = Math.min(...shape) < SHALLOW * bundleMm;
  return {
    hole: lies
      ? { why: `The cable lies along the surface of ${part.name} rather than through it, so a groove fits it better than a hole.` }
      : holePlan(assembly, crossing, bundleMm, solid, part, local, allowance),
    groove: lies ? groovePlan(assembly, crossing, bundleMm, solid, part, local, allowance)
      : { why: `The cable goes through the material of ${part.name}, not along a surface, so a hole fits it.` },
  };
}

/** How far the material the bundle goes through reaches across the way it runs. */
function measure(crossing: BlockedCrossing, into: ReturnType<typeof localCrossing>['into'], direction: Vector3): [number, number] {
  const way = direction.clone().normalize();
  const first = Math.abs(way.x) < 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  const e1 = first.addScaledVector(way, -first.dot(way)).normalize(), e2 = new Vector3().crossVectors(way, e1);
  const low = [Infinity, Infinity], high = [-Infinity, -Infinity];
  const { positions } = crossing.region;
  for (let i = 0; i < positions.length; i += 3) {
    const point = vec([positions[i], positions[i + 1], positions[i + 2]]).applyMatrix4(into);
    [point.dot(e1), point.dot(e2)].forEach((value, k) => { low[k] = Math.min(low[k], value); high[k] = Math.max(high[k], value); });
  }
  return positions.length ? [high[0] - low[0], high[1] - low[1]] : [Infinity, Infinity];
}

type Local = ReturnType<typeof localCrossing>;

function holePlan(assembly: AssemblyDocument, crossing: BlockedCrossing, bundleMm: number, solid: KernelSolid, part: PartDocument, local: Local, allowance: PassageAllowance): PassagePlan | { why: string } {
  // The cable goes in at the nearest flat face it meets head on, which may be where a narrower hole is already.
  const slack = Math.max(bundleMm, crossing.nearestOpening?.diameterMm ?? 0) / 2 + 1;
  const face = (crossing.entryFace && faceHolding(solid, vec(crossing.entryFace.pointMm), vec(crossing.entryFace.normal).normalize())) || faceAt(solid, local.entry, local.direction, slack);
  const named = { label: crossing.entryFace?.label ?? (face?.normal ? `face facing ${sideOf(face.normal)}` : 'face') };
  if (!face?.normal) return { why: `The cable does not go in at a flat face of ${part.name} that a hole could start from. Move a waypoint so it goes in square to a flat face.` };
  const n = vec(face.normal).normalize();
  const cos = Math.abs(local.direction.dot(n));
  const slant = Math.acos(Math.min(1, cos));
  if (cos < Math.cos(MAX_SLANT_DEG * Math.PI / 180)) {
    return { why: `The cable crosses ${named.label.toLowerCase()} at ${Math.round(slant * 180 / Math.PI)}° from square. A hole is drilled square to a face, so it would have to be far wider than the cable. Move a waypoint so it goes in nearer square.` };
  }
  const depth = Math.abs(local.exit.clone().sub(local.entry).dot(n)) || crossing.wallMm * cos;
  const diameter = holeDiameterMm(bundleMm, slant, depth, allowance);
  if (diameter > MAX_HOLE_RATIO * bundleMm) {
    return { why: `A hole drilled square to ${named.label.toLowerCase()} would have to be Ø${mm(diameter)} to take the ${mm(bundleMm)} cable at ${Math.round(slant * 180 / Math.PI)}° from square, far wider than the cable. Move a waypoint so it crosses nearer square.` };
  }
  // Through the wall at the middle of where the cable is in the material, drilled in from the face it enters at.
  const middle = local.entry.clone().add(local.exit).multiplyScalar(0.5);
  const onFace = middle.clone().addScaledVector(n, -middle.clone().sub(vec(face.center)).dot(n));
  const at = toFaceUV([onFace.x, onFace.y, onFace.z] as Vec3, [n.x, n.y, n.z] as Vec3).map(tidy) as [number, number];
  // Whether the wall is the last of the part along the hole: then it goes through all, which is cleaner to make and to draw.
  const [low, high] = solid.bounds;
  const bounds = [low[0], high[0]].flatMap(x => [low[1], high[1]].flatMap(y => [low[2], high[2]].map(z => n.dot(vec([x, y, z])))));
  const toFarEnd = n.dot(vec(face.center)) - Math.min(...bounds);
  const through = depth + OVERRUN_MM >= toFarEnd - 0.05;
  const depthMm = through ? null : roundUp(depth + OVERRUN_MM);
  const ref: FaceReference = face.ref;
  const id = identity();
  const mark: PassageMark = { kind: 'hole', bundleMm: tidy(bundleMm), run: crossing.runKey };
  const feature: PartFeature = {
    id, kind: 'hole', name: nextName(part, 'Cable hole'), face: ref, at, diameterMm: diameter, depthMm, metadata: { [WIRE_PASSAGE]: mark },
  };
  const slantText = slant < 0.02 ? '' : `, drilled square to the face the cable crosses at ${Math.round(slant * 180 / Math.PI)}° from square, so the hole is wider than the bundle's shadow by the lean over the wall`;
  return {
    kind: 'hole', crossingId: crossing.id, instanceId: crossing.instanceId, before: part, features: [feature], sizeMm: diameter, depthMm, face: named.label,
    lines: [
      `The ${mm(bundleMm)} cable goes through ${mm(crossing.wallMm)} of ${part.name}, in at its ${named.label.toLowerCase()}, with no opening. A Ø${mm(diameter)} hole takes the bundle with ${mm(OPENING_CLEARANCE_MM)} to spare${allowance.extraMm ? ` and ${mm(allowance.extraMm)} more${allowance.why ? ` (${allowance.why})` : ''}` : ''}${slantText}.`,
      depthMm === null ? 'It goes through the part.' : `It is ${mm(depthMm)} deep, ${mm(OVERRUN_MM)} past the wall.`,
    ],
  };
}

/** "+X", "-Z": the way a face looks, when it has no name of its own. */
const sideOf = (normal: Vec3): string => {
  const axis = [0, 1, 2].reduce((best, i) => Math.abs(normal[i]) > Math.abs(normal[best]) ? i : best, 0);
  return `${normal[axis] < 0 ? '-' : '+'}${'XYZ'[axis]}`;
};
const planeFor = (axis: number): SketchPlane => axis === 2 ? 'XY' : axis === 1 ? 'XZ' : 'YZ';

function groovePlan(assembly: AssemblyDocument, crossing: BlockedCrossing, bundleMm: number, solid: KernelSolid, part: PartDocument, local: Local, allowance: PassageAllowance): PassagePlan | { why: string } {
  void assembly; void solid;
  const d = local.direction;
  const axis = [0, 1, 2].reduce((best, i) => Math.abs(d.getComponent(i)) > Math.abs(d.getComponent(best)) ? i : best, 0);
  const length = local.exit.distanceTo(local.entry);
  const sideways = Math.abs(d.clone().setComponent(axis, 0).length()) * length;
  if (sideways > MAX_DRIFT_MM) {
    return { why: `The cable runs at a slant to the axes of ${part.name}, and a straight cut along one face cannot follow it. Move a waypoint so it runs along an axis of the part.` };
  }
  const plane = planeFor(axis);
  const datum = part.datumPlanes.find(item => item.plane === plane);
  if (!datum) return { why: `${part.name} has no ${plane} plane to sketch the groove on.` };
  const width = grooveWidthMm(bundleMm, sideways, allowance);
  const middle = local.entry.clone().add(local.exit).multiplyScalar(0.5);
  const frame = planeFrames[plane];
  const centre = [vec(frame.u).dot(middle), vec(frame.v).dot(middle)];
  const corners: [number, number][] = [[centre[0] - width / 2, centre[1] - width / 2], [centre[0] + width / 2, centre[1] + width / 2]].map(([a, b]) => [tidy(a), tidy(b)]) as [number, number][];
  let draft = newDraft(newSketch(datum.id));
  draft = addPoint(draft, corners[0], 'rectangle');
  draft = addPoint(draft, corners[1], 'rectangle');
  const sketch: SketchFeature = { ...draft.sketch, name: nextName(part, 'Cable groove sketch', 'sketch') };
  const mark: PassageMark = { kind: 'groove', bundleMm: tidy(bundleMm), run: crossing.runKey };
  const cut: PartFeature = { id: identity(), kind: 'cut', name: nextName(part, 'Cable groove'), sketchId: sketch.id, depthMm: null, metadata: { [WIRE_PASSAGE]: mark } };
  const along = ['X', 'Y', 'Z'][axis];
  return {
    kind: 'groove', crossingId: crossing.id, instanceId: crossing.instanceId, before: part, features: [sketch, cut], sizeMm: width, depthMm: null, face: plane,
    lines: [
      `The ${mm(bundleMm)} cable runs along the surface of ${part.name}, sunk into it over ${mm(crossing.wallMm)}. A ${mm(width)} wide groove, straight along ${along} and cut the length of the part, lets the bundle lie in it with ${mm(OPENING_CLEARANCE_MM)} to spare${allowance.extraMm ? ` and ${mm(allowance.extraMm)} more` : ''}.`,
      'A straight cut follows one direction only, so it runs the whole length of the part along that direction, not just where the cable meets it.',
    ],
  };
}

/** "Cable hole 2": numbered past the highest so far. */
function nextName(part: PartDocument, label: string, kind?: 'sketch'): string {
  const taken = part.features.filter(item => kind ? item.kind === 'sketch' : item.kind !== 'sketch').map(item => item.name);
  let n = 1;
  while (taken.includes(n === 1 ? label : `${label} ${n}`)) n++;
  return n === 1 ? label : `${label} ${n}`;
}

/* The proposal */

/** The part with the plan's features, put in as the part's own authoring puts them. */
export function withPlan(part: PartDocument, plan: PassagePlan): PartDocument {
  let next = part;
  for (const feature of plan.features) {
    if (feature.kind === 'sketch') next = finishSketch(next, feature);
    else next = putModifier(next, feature as Extract<PartFeature, { kind: 'hole' | 'cut' | 'fillet' | 'chamfer' }>);
  }
  return next;
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const listed = (names: string[]) => names.length > 3 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');

/** What the process rules make of the part with the opening that they did not before, one line each. */
export function newFindings(before: Finding[], after: Finding[]): Finding[] {
  const was = new Map(before.map(item => [item.id, item]));
  return after.filter(item => item.state === 'warning' && was.get(item.id)?.detail !== item.detail && !(was.get(item.id)?.state === 'warning' && was.get(item.id)?.measured === item.measured));
}

export interface PassageContext {
  /** Builds a part's exact solid, for the part with its new opening and as it was. */
  evaluate: (part: PartDocument) => Promise<KernelEvaluation>;
  /** Judges the cables again with the part as it will be, to be sure the opening clears them. */
  wires?: { kernel: WireKernel; rebuilt: Rebuilt };
}

/** The crossing a proposal is for, in the cables as they were checked. */
export function crossingIn(result: WireFitResult, crossingId: string): { crossing: WireCrossing; bundleMm: number; names: [string, string]; runKey: string } | null {
  for (const run of result.runs) {
    const crossing = run.crossings.find(item => item.id === crossingId);
    if (crossing) return { crossing, bundleMm: run.bundleMm, names: run.names, runKey: run.key };
  }
  return null;
}

/** One review in the queue that gives a cable a way through a part, with the part revised, its drawing following, and what
 * the process rules say of it. The cables and the part must be as they were checked. */
export async function proposePassage(
  assembly: AssemblyDocument, result: WireFitResult, crossingId: string, kind: 'hole' | 'groove', context: PassageContext, allowance: PassageAllowance = noAllowance,
): Promise<AssemblyDocument> {
  if (result.fingerprint !== wireFingerprint(assembly)) throw Error('The cables or a part changed since they were checked. Check the cables against the parts again.');
  const found = crossingIn(result, crossingId);
  if (!found) throw Error('That place is no longer in the cables as they were checked.');
  const { crossing, bundleMm, names } = found;
  if (crossing.kind === 'opening') {
    throw Error(`${crossing.partName} already has a Ø${mm(crossing.opening.diameterMm)} hole that the cable goes through. Nothing to add.`);
  }
  const instance = assembly.instances.find(item => item.id === crossing.instanceId);
  if (!instance) throw Error('That component is no longer in the assembly.');
  const part = resolvePart(assembly, instance.reference);
  const room = crossing.nearestOpening;
  if (room?.fits) {
    throw Error(`${part.name} already has a Ø${mm(room.diameterMm)} hole wide enough for the cable, ${mm(room.offsetMm)} out of line with where it goes. Move a waypoint to it instead of making another.`);
  }
  if (assembly.proposals.some(item => item.status === 'pending' && item.source.recipeId === PASSAGE_RECIPE && item.changes.some(change => change.collection === 'parts' && change.before?.versionId === part.versionId))) {
    throw Error(`An opening for ${part.name} is already waiting in the review queue. Accept or reject it first.`);
  }
  const before = await context.evaluate(part);
  if (!before.solid) throw Error(`${part.name} could not be built${before.failure ? `: ${before.failure.message}` : ''}.`);
  const options = passageOptions(assembly, crossing, bundleMm, before.solid, allowance);
  const wanted = options[kind];
  if (!isPlan(wanted)) throw Error(wanted.why);
  const plan = wanted;
  const revised = withPlan(part, plan);
  const after = await context.evaluate(revised);
  if (!after.solid || after.failure) throw Error(`The ${kind} could not be made in ${part.name}${after.failure ? `: ${after.failure.message}` : ''}.`);
  if (!(before.solid.volumeMm3 - after.solid.volumeMm3 > 1e-6)) throw Error(`The ${kind} would not take any material out of ${part.name}.`);
  const next: PartDocument = { ...revised, revision: part.revision + 1, versionId: identity() };

  const changes = revisionChanges(assembly, part, next);
  const group = identity();
  const rationale = [
    ...plan.lines,
    `Accepting this changes ${part.name} from revision ${part.revision} to ${next.revision}${sharers(assembly, part, instance)}. ${plan.kind === 'hole' ? 'Its drawing is made from the part, so the hole callout appears with no edit' : 'Its drawing is made from the part, so the groove shows in its views with no edit'}, and the cable check follows the new part. Undo takes the whole change back.`,
    ...await warnings(part, before, next, after),
    ...outOfDate(assembly, part),
    allowance.why ?? 'Wire heat is not looked at: a wire that carries current warms, and a plastic part may need a wider opening or a sleeve.',
  ];
  const proposal: Proposal<AssemblyChange> = {
    id: `${group}:passage`, title: `${plan.kind === 'hole' ? 'Drill a hole' : 'Cut a groove'} for the ${names[0]} to ${names[1]} cable in ${part.name}`,
    status: 'pending', requires: [], rationale, changes, source: { recipeId: PASSAGE_RECIPE, recipeVersion: 1, groupId: group, prompt: null, parameters: [] },
  };
  const queued = editDocument(assembly, draft => { draft.proposals = [...draft.proposals, proposal]; });

  // The opening has to clear the cable. Judged on the assembly with the review accepted, which is not kept.
  if (context.wires) {
    const accepted = acceptProposal(queued, proposal.id);
    const kept = new Map<string, { solid: KernelSolid; revision: string }>([[next.versionId, { solid: after.solid, revision: next.versionId }]]);
    const rebuilt: Rebuilt = candidate => kept.get(candidate.versionId) ?? context.wires!.rebuilt(candidate);
    const again = await checkWires(context.wires.kernel, accepted, rebuilt);
    const still = again.runs.flatMap(item => item.crossings).find(item => item.kind === 'blocked' && item.instanceId === crossing.instanceId && item.runKey === crossing.runKey && item.segment === crossing.segment);
    if (still) throw Error(`A ${plan.kind} of this size would not clear the cable at ${part.name}: it still goes through material. Move a waypoint so the cable crosses squarely.`);
  }
  return queued;
}

const sharers = (assembly: AssemblyDocument, part: PartDocument, instance: AssemblyInstance) => {
  const others = assembly.instances.filter(item => item.reference.versionId === part.versionId && item.id !== instance.id);
  return others.length ? `. ${plural(others.length + 1, 'component')} use it (${listed([instance, ...others].map(item => item.name))}), so each gets the opening` : '';
};

/** The part revised, every component that places it following, as the screw change does. */
function revisionChanges(assembly: AssemblyDocument, part: PartDocument, next: PartDocument): AssemblyChange[] {
  return [
    { collection: 'parts', before: part, after: next },
    ...assembly.instances.filter(item => item.reference.versionId === part.versionId).map((item): AssemblyChange => ({ collection: 'instances', before: item, after: { ...item, reference: referenceTo(next) } })),
    ...assembly.nodes.filter(node => node.part?.versionId === part.versionId).map((node): AssemblyChange => ({ collection: 'nodes', before: node, after: { ...node, part: referenceTo(next) } })),
  ];
}

/** What the process rules find of the revised part that they did not of the part, and what is plainly so where the opening is. */
async function warnings(before: PartDocument, built: KernelEvaluation, after: PartDocument, now: KernelEvaluation): Promise<string[]> {
  const lines: string[] = [];
  const hole = after.features.find(item => item.kind === 'hole' && item.metadata[WIRE_PASSAGE] && !before.features.some(old => old.id === item.id));
  if (hole?.kind === 'hole' && built.solid) {
    const near = nearestObstruction(built.solid, hole);
    if (near !== null) lines.push(near < 0
      ? 'The hole breaks out through the edge of its face, or into another hole.'
      : `The new hole leaves ${mm(near)} between its rim and the nearest edge or hole of the face.`);
  }
  if (!after.manufacturing && !before.manufacturing) {
    lines.push(`${before.name} has no manufacturing process chosen, so the process rules did not look at the material left around the opening.`);
  } else if (built.solid && now.solid) {
    const was = findingsFor(before, { mesh: built.solid, faces: built.solid.faces });
    const warned = newFindings(was, findingsFor(after, { mesh: now.solid, faces: now.solid.faces }));
    for (const item of warned) lines.push(`Process rules, ${item.title}: ${item.detail}${item.measured && item.limit ? ` (${item.measured} against ${item.limit})` : ''}`);
    if (!warned.length) lines.push(`The process rules of ${before.name} find nothing new with the opening in it.`);
  }
  return lines;
}

/** How far the rim of a hole is from the nearest edge of its face or other hole on that face, or null where that is not measured. Negative when it breaks out. */
export function nearestObstruction(solid: KernelSolid, hole: Extract<PartFeature, { kind: 'hole' }>): number | null {
  const face = solid.faces.find(item => item.ref.featureId === hole.face.featureId && item.ref.face === hole.face.face);
  if (!face?.normal) return null;
  const n = vec(face.normal).normalize();
  const height = n.dot(vec(face.center));
  const { u, v } = faceFrame(n);
  const centre = u.clone().multiplyScalar(hole.at[0]).add(v.clone().multiplyScalar(hole.at[1])).addScaledVector(n, height);
  let nearest = Infinity;
  for (const edge of solid.edges) {
    const points = edge.points;
    for (let i = 0; i + 5 < points.length; i += 3) {
      const a = vec([points[i], points[i + 1], points[i + 2]]), b = vec([points[i + 3], points[i + 4], points[i + 5]]);
      // Only what lies in the plane of the face bounds it.
      if (Math.abs(n.dot(a) - height) > 0.05 || Math.abs(n.dot(b) - height) > 0.05) continue;
      const line = b.clone().sub(a), t = Math.max(0, Math.min(1, centre.clone().sub(a).dot(line) / (line.lengthSq() || 1)));
      nearest = Math.min(nearest, a.addScaledVector(line, t).distanceTo(centre));
    }
  }
  return Number.isFinite(nearest) ? tidy(nearest - hole.diameterMm / 2) : null;
}

/** The face's U and V as the hole feature reads them. */
function faceFrame(n: Vector3): { u: Vector3; v: Vector3 } {
  const axis = [0, 1, 2].find(i => Math.abs(n.getComponent(i)) > 1 - 1e-9);
  if (axis === 2) return { u: new Vector3(1, 0, 0), v: new Vector3(0, 1, 0) };
  if (axis === 1) return { u: new Vector3(1, 0, 0), v: new Vector3(0, 0, 1) };
  if (axis === 0) return { u: new Vector3(0, 1, 0), v: new Vector3(0, 0, 1) };
  const u = new Vector3().crossVectors(new Vector3(0, 0, 1), n).normalize();
  return { u, v: new Vector3().crossVectors(n, u) };
}

/** What the revision makes out of date, in words. */
function outOfDate(assembly: AssemblyDocument, part: PartDocument): string[] {
  const studied = studiesOf(assembly).filter(study => {
    const subject = subjectOf(assembly, study.instanceId);
    return subject && subject.part.id === part.id && study.solvedResult;
  });
  const files = exportsOf(part).map(record => `${part.name} ${exportKinds[record.kind].label}`);
  return studied.length || files.length ? [`Out of date after this, until done again: ${[
    ...studied.length ? [`the study of ${listed([...new Set(studied.map(study => subjectOf(assembly, study.instanceId)!.name))])}, to solve again`] : [],
    ...files.length ? [`downloaded files: ${listed(files)}, to download again`] : [],
  ].join('; ')}.`] : [];
}
