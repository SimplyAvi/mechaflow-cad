/* Works out the loads and fixtures a study is likely to need, from the model and the
 * recorded requirements, and puts each in the review queue with its reasoning. Nothing
 * joins the study until it is accepted. The numbers are statics on modeled volumes and
 * the published masses of standard parts at the saved pose: estimates of what is applied, not an analysis of what happens. */

import { Vector3 } from 'three';
import type { KernelFace } from '../kernel/types';
import { findRequirement, provenanceLabels, requirementText } from '../intent/brief';
import { LB_TO_NEWTON } from '../lib/loadSizing';
import { editDocument } from './documentFile';
import {
  identity,
  type AssemblyDocument, type CadDocument, type FaceReference, type PartDocument, type Proposal, type Requirement,
  type Study, type StudyChange, type StudyFixture, type StudyLoad, type StudyTarget,
} from './documents';
import type { LibraryView } from '../library/view';
import { massPending, partCenter, partWeight, type Weight } from './massProperties';
import { anchorsOf, jointFrame, mateDofs, mateTree, partOf, poseMatrix, type Joint } from './mates';
import type { Vec3 } from './model';
import { profileEntities } from './sketchGeometry';
import { jointMotion } from './motion';
import type { Rebuilt } from './partSolid';
import {
  mateLabel, STANDARD_GRAVITY, studiesOf, subjectOf, targetKey, targetOf, type StudySubject,
} from './studies';
import type { Labelled } from './topologyLabels';

export const STUDY_RECIPE = 'study-setup';
const RECIPE_VERSION = 1;
/** A moment too small to report. */
const NEGLIGIBLE_NM = 0.0005;

export interface AutomationInput {
  document: CadDocument;
  studyId: string;
  /** The subject's named faces, from the kernel. Empty for a part it cannot name. */
  faces: Labelled<KernelFace>[];
  /** Solids of the assembly's other components. */
  rebuilt: Rebuilt;
  /** The library versions the project pins, which say what standard parts weigh. */
  library?: LibraryView;
}

type Suggestion =
  | { collection: 'studyFixtures'; record: Omit<StudyFixture, 'id'>; title: string; why: string[] }
  | { collection: 'studyLoads'; record: DistributiveOmit<StudyLoad, 'id'>; title: string; why: string[] };
type DistributiveOmit<T, K extends keyof never> = T extends unknown ? Omit<T, K> : never;

const tidy = (value: number) => Number(value.toPrecision(4)) + 0;
const tidyVector = (vector: Vector3): Vec3 => vector.toArray().map(value => Math.abs(value) < 1e-9 ? 0 : tidy(value)) as unknown as Vec3;
const newtons = (value: number) => `${tidy(value)} N`;
const newtonMetres = (value: number) => `${tidy(value)} N·m`;

/** The faces that are round holes: those a hole feature made, and circles cut through the extrusion. */
export function holeTargets(part: PartDocument, faces: Labelled<KernelFace>[]): { name: string; face: FaceReference }[] {
  const found: { name: string; face: FaceReference }[] = [];
  for (const feature of part.features) {
    if (feature.kind !== 'hole') continue;
    const wall = faces.find(face => face.item.ref.featureId === feature.id && face.item.ref.face.startsWith('wall'));
    if (wall) found.push({ name: feature.name, face: wall.item.ref });
  }
  const base = part.features.find(feature => feature.id === part.body?.featureId);
  const sketch = base?.kind === 'extrude' ? part.features.find(feature => feature.id === base.sketchId) : undefined;
  if (sketch?.kind !== 'sketch') return found;
  const circles = profileEntities(sketch).flatMap(entity => entity.kind === 'circle' ? [entity] : []);
  // With nothing but circles the largest is the outline itself.
  const rim = circles.length === profileEntities(sketch).length ? [...circles].sort((a, b) => b.radius - a.radius)[0] : undefined;
  let number = 0;
  for (const circle of circles.filter(item => item !== rim)) {
    const wall = faces.find(face => face.item.ref.featureId === base!.id && face.item.ref.face === `side:${circle.id}`);
    if (wall) found.push({ name: `⌀ ${tidy(circle.radius * 2)} mm hole ${++number}`, face: wall.item.ref });
  }
  return found;
}

const planar = (faces: Labelled<KernelFace>[]) => faces.filter(face => face.item.normal);

/** The flat face turned most nearly to the document's floor. */
function bottomFace(faces: Labelled<KernelFace>[], rotationRad: Vec3 | null): Labelled<KernelFace> | undefined {
  const turn = rotationRad && poseMatrix({ positionMm: [0, 0, 0], rotationRad });
  const down = (face: Labelled<KernelFace>) => {
    const normal = new Vector3(...face.item.normal!);
    if (turn) normal.applyMatrix4(turn);
    return -normal.z;
  };
  return planar(faces).filter(face => down(face) > 0.99).sort((a, b) => b.item.areaMm2 - a.item.areaMm2)[0];
}

interface PayloadRecord { requirement: Requirement; newtons: number }
function payloadOf(document: AssemblyDocument): PayloadRecord | null {
  const requirement = findRequirement(document.brief, 'payload');
  if (!requirement || typeof requirement.value !== 'number' || requirement.value <= 0) return null;
  const factor = requirement.unit === 'kg' ? STANDARD_GRAVITY : requirement.unit === 'lb' ? LB_TO_NEWTON : null;
  return factor === null ? null : { requirement, newtons: requirement.value * factor };
}
const requirementReason = ({ requirement }: PayloadRecord) =>
  `Recorded requirement ${requirement.label}: ${requirementText(requirement)} (${provenanceLabels[requirement.provenance]}).`;

/** Why the mate that holds a part can be taken to hold it still, by how it moves. */
const holdingStill = {
  static: 'This joint does not move, so it holds the part rigidly.',
  driven: 'An actuator drives this joint; it is taken to be holding still, at the saved pose.',
  free: 'This joint is free, so by itself it would not hold the part. It is held still for the analysis; check what stops it, or mark it Driven if a motor does.',
} as const;

/** The part of a force that a joint passes on: a free joint that slides carries none along its travel. */
function passedOn(joint: Joint, axis: Vector3, force: Vector3): Vector3 {
  const free = jointMotion(joint.mate) === 'free' ? mateDofs(joint.mate.kind) : [];
  const along = axis.clone().multiplyScalar(force.dot(axis));
  // A planar joint slides across its axis and bears along it.
  if (free.includes('tx')) return along;
  return free.includes('tz') ? force.clone().sub(along) : force.clone();
}

/** A component and everything that hangs from it, going away from ground. */
function subtree(joints: Joint[], rootId: string): string[] {
  const members = [rootId];
  for (let i = 0; i < members.length; i++) members.push(...joints.filter(joint => joint.parentId === members[i]).map(joint => joint.childId));
  return members;
}

interface Outboard {
  massKg: number;
  /** Moment about `originMm` of the members' weight, N·m. */
  moment: Vector3;
  /** Members left out because nothing says what they weigh. */
  missing: string[];
  /** Whether any of the mass is a standard part's published one. */
  published: boolean;
  /** Whether any of it is the library's estimate for a standard part with no published mass. */
  estimated: boolean;
}
function weightBeyond(assembly: AssemblyDocument, members: string[], originMm: Vector3, rebuilt: Rebuilt, library?: LibraryView): Outboard {
  const result: Outboard = { massKg: 0, moment: new Vector3(), missing: [], published: false, estimated: false };
  for (const id of members) {
    const instance = assembly.instances.find(item => item.id === id)!;
    const part = partOf(assembly, id);
    if (massPending(part, rebuilt)) throw Error(`${instance.name} is still being built. Try again in a moment.`);
    const known = part.body ? partWeight(part, rebuilt, library) : null;
    if (known === null) { result.missing.push(instance.name); continue; }
    const massKg = known.kg;
    result.published ||= known.basis === 'published';
    result.estimated ||= known.basis === 'estimated';
    const center = partCenter(part, instance, rebuilt);
    const weight = new Vector3(0, 0, -massKg * STANDARD_GRAVITY);
    result.massKg += massKg;
    result.moment.add(center.sub(originMm).multiplyScalar(0.001).cross(weight));
  }
  return result;
}

/** Where a payload hangs on the last component: the far end from the joint that holds it. */
function farPoint(assembly: AssemblyDocument, instanceId: string, fromMm: Vector3, rebuilt: Rebuilt): Vector3 {
  const matrix = poseMatrix(assembly.instances.find(item => item.id === instanceId)!);
  const points = anchorsOf(assembly, instanceId, rebuilt).map(anchor => new Vector3(...anchor.originMm).applyMatrix4(matrix));
  return points.sort((a, b) => b.distanceTo(fromMm) - a.distanceTo(fromMm))[0] ?? fromMm.clone();
}

/** Where the part's weight comes from, for the reason given for its gravity load. The solver
 * loads the modeled solid, so a printed or measured weight is said beside what it loads. */
function weightSentence(weight: Weight | null, materialName: string | undefined): string {
  if (!weight) return 'The part has no material yet, so its weight is not known.';
  const load = (kg: number) => `${tidy(kg)} kg, about ${newtons(kg * STANDARD_GRAVITY)}`;
  if (weight.basis === 'solid') return `Its modeled volume and ${materialName} give ${load(weight.kg)}.`;
  const solid = weight.beside?.basis === 'solid' ? weight.beside.kg : null;
  if (weight.basis === 'printed') return `Printed with ${weight.infillPercent}% infill it is estimated at ${load(weight.kg)}. The solver loads the part as solid ${materialName}${solid === null ? '' : `, ${load(solid)}`}, so its own weight is on the heavy side.`;
  return `You weighed it at ${load(weight.kg)}. The solver loads its modeled volume and ${materialName}${solid === null ? '' : `, ${load(solid)}`}.`;
}

function gravity(subject: StudySubject, rebuilt: Rebuilt): Suggestion {
  const weight = partWeight(subject.part, rebuilt);
  return {
    collection: 'studyLoads', title: 'Load: gravity on the part',
    record: {
      kind: 'gravity', name: 'Gravity', accelerationMS2: [0, 0, -STANDARD_GRAVITY], provenance: 'defaulted',
      reason: 'Standard gravity, straight down (−Z).',
    },
    why: [
      'Every part carries its own weight. Down is taken to be −Z; change it if this part is used another way up.',
      weightSentence(weight, subject.part.material?.name),
    ],
  };
}

function holdByHolesOrBase(subject: StudySubject, input: AutomationInput, grounded: boolean, rotationRad: Vec3 | null): Suggestion[] {
  const holes = holeTargets(subject.part, input.faces);
  if (holes.length) {
    return holes.map(hole => ({
      collection: 'studyFixtures', title: `Fixture: fastener at ${hole.name}`,
      record: {
        name: `Fastener at ${hole.name}`, target: { kind: 'face', face: hole.face }, provenance: 'inferred',
        reason: grounded ? 'A grounded part is usually screwed down through its holes.' : 'A hole is where a screw or pin usually holds a part.',
      },
      why: [
        grounded ? 'This component is grounded, and no mate holds it, so its holes are taken to be where it is screwed down.'
          : 'No mate says how this part is held, so its holes are taken to be where it is screwed or pinned.',
        'The hole wall is held rigidly. Screw preload and washer contact are not modeled.',
      ],
    }));
  }
  const face = bottomFace(input.faces, rotationRad);
  if (!face) return [];
  return [{
    collection: 'studyFixtures', title: `Fixture: ${face.label.toLowerCase()}`,
    record: { name: `Held on ${face.label.toLowerCase()}`, target: { kind: 'face', face: face.item.ref }, provenance: 'defaulted', reason: 'Nothing says how this part is held, so its bottom face is assumed fixed.' },
    why: ['There is no mate or hole to say how this part is held, so its bottom face is assumed to be fixed. Check this before relying on it.'],
  }];
}

/** Fixtures and loads that follow from where the component sits in the mechanism. */
function fromMates(assembly: AssemblyDocument, subject: StudySubject, input: AutomationInput): Suggestion[] {
  const id = subject.instanceId!;
  const instance = assembly.instances.find(item => item.id === id)!;
  const { joints, loops } = mateTree(assembly);
  const looped = loops.some(group => group.includes(id));
  const parent = joints.find(joint => joint.childId === id);
  const children = joints.filter(joint => joint.parentId === id);
  const label = (joint: Joint) => mateLabel(assembly, id, joint.mate.id)!;
  const suggestions: Suggestion[] = [];

  if (parent) {
    suggestions.push({
      collection: 'studyFixtures', title: `Fixture: mate ${label(parent)}`,
      record: { name: `Held at ${parent.mate.name}`, target: { kind: 'mate', mateId: parent.mate.id }, provenance: 'inferred', reason: `${label(parent)} is on the grounded side of the mechanism.` },
      why: [
        `${label(parent)} joins this part to the side of the mechanism that is grounded, so that connection is what holds it.`,
        holdingStill[jointMotion(parent.mate)!],
      ],
    });
  } else {
    suggestions.push(...holdByHolesOrBase(subject, input, instance.grounded, instance.rotationRad).map(item => looped
      ? { ...item, why: [...item.why, 'Its mates form a closed loop, which is not solved, so none of them is used to hold it.'] } : item));
  }

  const payload = payloadOf(assembly);
  // With several branches the payload is taken to hang off the longest one.
  const carrier = [...children].sort((a, b) => subtree(joints, b.childId).length - subtree(joints, a.childId).length)[0];
  const pose = 'Taken at the saved pose; another pose gives other values.';

  for (const joint of children) {
    const { origin, axis } = jointFrame(assembly, joint);
    const at = new Vector3(...origin);
    const along = new Vector3(...axis).normalize();
    const carried = (newtonsDown: number) => passedOn(joint, along, new Vector3(0, 0, -newtonsDown));
    const slides = (force: Vector3, down: number) => force.length() < down - 1e-9
      ? [`${joint.mate.name} is free to slide, so the share of this along its travel does not pass through it.`] : [];
    const members = subtree(joints, joint.childId);
    const names = members.map(member => assembly.instances.find(item => item.id === member)!.name).join(', ');
    const beyond = weightBeyond(assembly, members, at, input.rebuilt, input.library);
    const target: StudyTarget = { kind: 'mate', mateId: joint.mate.id };
    const leftOut = beyond.missing.length ? [`${beyond.missing.join(', ')} ${beyond.missing.length === 1 ? 'has' : 'have'} no known mass, so ${beyond.missing.length === 1 ? 'its' : 'their'} weight is not included.`] : [];
    const weighed = ['modeled volume and material', ...beyond.published ? ['the published masses of standard parts'] : [], ...beyond.estimated ? ['the estimated masses of standard parts with none published'] : []].join(' and ');
    const force = beyond.massKg * STANDARD_GRAVITY, held = carried(force);
    if (held.length() > 1e-9) {
      suggestions.push({
        collection: 'studyLoads', title: `Load: weight carried at ${label(joint)}`,
        record: { kind: 'force', name: `Weight beyond ${joint.mate.name}`, target, forceN: tidyVector(held), provenance: 'estimated', reason: `${tidy(beyond.massKg)} kg of parts hang from this joint.` },
        why: [`${names} hang from this part at ${label(joint)}: ${tidy(beyond.massKg)} kg from ${weighed}, ${newtons(force)} downward.`, ...slides(held, force), ...leftOut],
      });
    }
    const carries = payload && joint === carrier ? payload : null;
    const moment = beyond.moment.clone();
    if (carries) {
      const share = carried(carries.newtons);
      if (share.length() > 1e-9) {
        suggestions.push({
          collection: 'studyLoads', title: `Load: payload carried at ${label(joint)}`,
          record: { kind: 'force', name: `Payload through ${joint.mate.name}`, target, forceN: tidyVector(share), provenance: carries.requirement.provenance, reason: `${requirementText(carries.requirement)} payload is carried through this joint.` },
          why: [
            requirementReason(carries), `It is carried at the end of the chain, so it passes through ${label(joint)}: ${newtons(carries.newtons)} downward.`,
            ...slides(share, carries.newtons),
            ...children.length > 1 ? ['This part has several branches; the whole payload is taken to hang from the longest.'] : [],
          ],
        });
      }
      // The far end of the longest run of parts is where the payload hangs.
      const end = members[members.length - 1];
      const endJoint = joints.find(item => item.childId === end)!;
      const point = farPoint(assembly, end, new Vector3(...jointFrame(assembly, endJoint).origin), input.rebuilt);
      moment.add(point.sub(at).multiplyScalar(0.001).cross(new Vector3(0, 0, -carries.newtons)));
    }
    const axial = moment.dot(along), across = moment.clone().addScaledVector(along, -axial);
    const rotates = mateDofs(joint.mate.kind).includes('rz') && Math.abs(axial) >= NEGLIGIBLE_NM;
    const motion = jointMotion(joint.mate);
    // Only a driven joint has a motor to react; a free one passes nothing on about its axis.
    const motor = rotates && motion === 'driven', slack = rotates && motion === 'free';
    const applied = slack ? across : moment;
    if (applied.length() < NEGLIGIBLE_NM) continue;
    const about = newtonMetres(Math.abs(axial)), beside = newtonMetres(across.length());
    suggestions.push({
      collection: 'studyLoads', title: `Load: ${motor ? 'motor reaction' : 'joint moment'} at ${label(joint)}`,
      record: {
        kind: 'moment', name: `${motor ? 'Motor reaction' : 'Joint moment'} at ${joint.mate.name}`, target, momentNm: tidyVector(applied), provenance: 'estimated',
        reason: motor ? `${about} about the joint axis, ${beside} across it.` : `${newtonMetres(applied.length())} from the weight hanging beyond the joint.`,
      },
      why: [
        `The weight of ${names}${carries ? ' and the payload' : ''} acts away from ${joint.mate.name}, giving ${newtonMetres(moment.length())} at the joint.`,
        ...motor ? [`${about} is about the joint axis: the motor holding the joint reacts it into this part. ${beside} across the axis is carried by the joint itself.`] : [],
        ...slack ? [`${joint.mate.name} is free, so the ${about} about its axis does not pass through it and is left out; what does stop it, such as a tendon or a spring, is not modeled. If a motor turns it, mark it Driven and propose again.`] : [],
        ...leftOut, pose,
      ],
    });
  }

  // The last component of a chain holds the payload itself.
  if (payload && !children.length && parent) {
    const fromWorld = new Vector3(...jointFrame(assembly, parent).origin);
    const from = fromWorld.applyMatrix4(poseMatrix(instance).invert());
    const face = planar(input.faces).sort((a, b) => from.distanceTo(new Vector3(...b.item.center)) - from.distanceTo(new Vector3(...a.item.center)))[0];
    if (face) {
      suggestions.push({
        collection: 'studyLoads', title: `Load: payload on the ${face.label.toLowerCase()}`,
        record: { kind: 'force', name: 'Payload', target: { kind: 'face', face: face.item.ref }, forceN: [0, 0, -tidy(payload.newtons)], provenance: payload.requirement.provenance, reason: `${requirementText(payload.requirement)} payload at the end of the chain.` },
        why: [
          requirementReason(payload),
          `This is the last part of the chain. The flat face farthest from ${parent.mate.name}, the ${face.label.toLowerCase()}, is taken to be where the payload is held: ${newtons(payload.newtons)} downward.`,
        ],
      });
    }
  }
  return suggestions;
}

/** Two records with the same key say the same thing about the study. */
function keyOf(collection: StudyChange['collection'], record: Omit<StudyFixture, 'id'> | DistributiveOmit<StudyLoad, 'id'>): string {
  const target = targetOf(record as StudyLoad);
  if (collection === 'studyFixtures') return `fixture ${targetKey(target!)}`;
  const load = record as StudyLoad;
  // One moment a joint: a motor reaction and a joint moment there are the same weight, counted once.
  return load.kind === 'gravity' ? 'gravity' : load.kind === 'moment' ? `moment ${targetKey(target!)}` : `force ${load.name} ${targetKey(target!)}`;
}

/** What is already in the study, or waiting or turned down in the queue. */
function alreadySaid(document: CadDocument, study: Study): Set<string> {
  const said = new Set([
    ...study.fixtures.map(record => keyOf('studyFixtures', record)),
    ...study.loads.map(record => keyOf('studyLoads', record)),
  ]);
  for (const proposal of document.proposals) {
    if (proposal.status === 'accepted') continue;
    for (const change of proposal.changes) {
      if ((change.collection === 'studyFixtures' || change.collection === 'studyLoads') && change.studyId === study.id && change.after) {
        said.add(keyOf(change.collection, change.after));
      }
    }
  }
  return said;
}

export function studyProposals(input: AutomationInput, groupId: string = identity()): Proposal<StudyChange>[] {
  const study = studiesOf(input.document).find(item => item.id === input.studyId);
  const subject = study && subjectOf(input.document, study.instanceId);
  if (!study || !subject) throw Error('That study is no longer in this document.');
  const placed = input.document.kind === 'assembly' ? fromMates(input.document, subject, input) : holdByHolesOrBase(subject, input, false, null);
  // What holds the part is the first thing to decide.
  const suggestions = [
    ...placed.filter(item => item.collection === 'studyFixtures'),
    gravity(subject, input.rebuilt),
    ...placed.filter(item => item.collection === 'studyLoads'),
  ];
  const said = alreadySaid(input.document, study);
  return suggestions.filter(item => !said.has(keyOf(item.collection, item.record))).map((item, index) => {
    const id = `${groupId}:${index + 1}`;
    const record = { ...item.record, id: `${id}:record` };
    return {
      id, title: item.title, status: 'pending', requires: [],
      source: { recipeId: STUDY_RECIPE, recipeVersion: RECIPE_VERSION, groupId, prompt: null, parameters: [] },
      rationale: item.why,
      changes: [{ collection: item.collection, studyId: study.id, before: null, after: record } as StudyChange],
    };
  });
}

/** The document with those suggestions waiting for review. */
export function proposeStudy<T extends CadDocument>(input: AutomationInput & { document: T }): T {
  const proposals = studyProposals(input);
  if (!proposals.length) throw Error('Nothing new to propose: what the model suggests is already in the study or under Proposals.');
  return editDocument(input.document, draft => { draft.proposals = [...draft.proposals, ...proposals] as typeof draft.proposals; });
}

/** The pending suggestions for one study. */
export const pendingFor = (document: CadDocument, studyId: string) => document.proposals.filter(proposal => proposal.status === 'pending'
  && proposal.changes.some(change => (change.collection === 'studyFixtures' || change.collection === 'studyLoads') && change.studyId === studyId));
