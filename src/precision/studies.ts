/* A study says what one part is to be analyzed under: what holds it and what
 * pushes on it, bound to named faces or mate connectors. It is a definition only.
 * Whether it is complete is worked out here from the document, never stored.
 * Solving a complete one is `src/solver`; results are not saved in the document. */

import { Vector3 } from 'three';
import { faceKey } from '../kernel/references';
import { METRIC, type Quantity, type Units } from '../units/units';
import { editDocument } from './documentFile';
import {
  identity, resolvePart,
  type CadDocument, type Mate, type PartDocument, type Study, type StudyFixture, type StudyLoad, type StudyProvenance,
  type StudyTarget, isStandardPart
} from './documents';
import { poseMatrix } from './mates';
import type { Vec3 } from './model';
import { printMaterial, printMaterialProblem, type PrintedMaterial } from './printing';

/** Standard gravity, m/s². */
export const STANDARD_GRAVITY = 9.80665;

export const studyProvenanceLabels: Record<StudyProvenance, string> = {
  'user-stated': 'You said', inferred: 'Inferred', defaulted: 'Assumed', estimated: 'Estimated',
};

/** What a study analyzes: the open part, or one component of the open assembly. */
export interface StudySubject {
  instanceId: string | null;
  name: string;
  part: PartDocument;
}

export function subjectOf(document: CadDocument, instanceId: string | null): StudySubject | null {
  if (document.kind === 'part') return instanceId === null ? { instanceId, name: document.name, part: document } : null;
  const instance = document.instances.find(item => item.id === instanceId);
  return instance ? { instanceId: instance.id, name: instance.name, part: resolvePart(document, instance.reference) } : null;
}

export const studiesOf = (document: CadDocument): Study[] => document.studies ?? [];
export const studyFor = (document: CadDocument, instanceId: string | null): Study | undefined =>
  studiesOf(document).find(study => study.instanceId === instanceId);

/** Why a part gets no study, or nothing when it can have one. */
export function analysisRefusal(part: PartDocument): string | undefined {
  if (isStandardPart(part)) return 'Standard parts are checked against their rated limits, not analyzed.';
  if (!part.body) return 'Model this part before defining a study.';
  return undefined;
}

export function createStudy<T extends CadDocument>(document: T, instanceId: string | null): { document: T; studyId: string } {
  const subject = subjectOf(document, instanceId);
  if (!subject) throw Error('That component is no longer in this assembly.');
  const refusal = analysisRefusal(subject.part);
  if (refusal) throw Error(refusal);
  const existing = studyFor(document, instanceId);
  if (existing) return { document, studyId: existing.id };
  const studyId = identity();
  return {
    studyId,
    document: editDocument(document, draft => {
      draft.studies = [...studiesOf(draft), { id: studyId, name: `${subject.name} study`, instanceId, fixtures: [], loads: [], metadata: {} }];
    }),
  };
}

export function removeStudy<T extends CadDocument>(document: T, studyId: string): T {
  return editDocument(document, draft => {
    draft.studies = studiesOf(draft).filter(study => study.id !== studyId);
    // Nothing waiting for a study that is gone can ever be accepted.
    const belongs = (change: { collection: string; studyId?: string }) => change.studyId === studyId;
    draft.proposals = draft.proposals.filter(proposal => !proposal.changes.some(belongs)) as typeof draft.proposals;
  });
}

function editStudy<T extends CadDocument>(document: T, studyId: string, change: (study: Study) => void): T {
  return editDocument(document, draft => {
    const study = studiesOf(draft).find(item => item.id === studyId);
    if (!study) throw Error('That study is no longer in this document.');
    change(study);
  });
}

const put = <T extends { id: string }>(list: T[], record: T): T[] =>
  list.some(item => item.id === record.id) ? list.map(item => item.id === record.id ? record : item) : [...list, record];

export const putLoad = <T extends CadDocument>(document: T, studyId: string, load: StudyLoad): T =>
  editStudy(document, studyId, study => { study.loads = put(study.loads, load); });
export const putFixture = <T extends CadDocument>(document: T, studyId: string, fixture: StudyFixture): T =>
  editStudy(document, studyId, study => { study.fixtures = put(study.fixtures, fixture); });
export const removeRecord = <T extends CadDocument>(document: T, studyId: string, recordId: string): T =>
  editStudy(document, studyId, study => {
    study.loads = study.loads.filter(load => load.id !== recordId);
    study.fixtures = study.fixtures.filter(fixture => fixture.id !== recordId);
  });

export const targetOf = (record: StudyLoad | StudyFixture): StudyTarget | null => 'target' in record ? record.target : null;
export const targetKey = (target: StudyTarget): string => target.kind === 'face' ? `face:${faceKey(target.face)}` : `mate:${target.mateId}`;
/** A load's vector, or null for one not decided yet. */
export const loadVector = (load: StudyLoad): Vec3 | null =>
  load.kind === 'gravity' ? load.accelerationMS2 : load.kind === 'force' ? load.forceN : load.momentNm;

/** One rounding for a load wherever it is shown, so a suggestion reads as the record it becomes. */
export const amountText = (value: number, quantity: Quantity = 'force', units: Units = METRIC): string => units.figure(quantity, value, { digits: 4 });

export const directions: { name: string; unit: Vec3 }[] = [
  { name: 'Down (−Z)', unit: [0, 0, -1] }, { name: 'Up (+Z)', unit: [0, 0, 1] },
  { name: '+X', unit: [1, 0, 0] }, { name: '−X', unit: [-1, 0, 0] },
  { name: '+Y', unit: [0, 1, 0] }, { name: '−Y', unit: [0, -1, 0] },
];
export const vectorSize = (vector: Vec3): number => Math.hypot(...vector);
export const directionName = (vector: Vec3): string | undefined =>
  directions.find(({ unit }) => unit.every((value, i) => Math.abs(value - vector[i] / vectorSize(vector)) < 1e-6))?.name;
/** What each kind of load is measured as, which says the unit it is shown and typed in. */
export const loadKinds = {
  force: { label: 'Force', quantity: 'force' },
  moment: { label: 'Torque', quantity: 'torque' },
  gravity: { label: 'Gravity', quantity: 'acceleration' },
} as const satisfies Record<string, { label: string; quantity: Quantity }>;

/** "12 N, Down (−Z)", or "2.7 lbf, Down (−Z)" in US customary. */
export function vectorText(load: StudyLoad, units: Units = METRIC): string {
  const vector = loadVector(load);
  if (!vector) return 'Size not decided';
  const { quantity } = loadKinds[load.kind], unit = units.unit(quantity);
  const along = vectorSize(vector) ? directionName(vector) : undefined;
  return along ? `${amountText(vectorSize(vector), quantity, units)} ${unit}, ${along}`
    : `${amountText(vectorSize(vector), quantity, units)} ${unit} (${vector.map(value => amountText(value, quantity, units)).join(', ')})`;
}

/** The mates that join a component, which its study can bind to. */
export const matesOf = (document: CadDocument, instanceId: string | null): Mate[] =>
  document.kind === 'assembly' && instanceId !== null ? document.mates.filter(mate => mate.ends.some(end => end.instanceId === instanceId)) : [];

/** "Revolute 1 to Base": a mate seen from one of the components it joins. */
export function mateLabel(document: CadDocument, instanceId: string | null, mateId: string): string | null {
  const mate = matesOf(document, instanceId).find(item => item.id === mateId);
  if (!mate || document.kind !== 'assembly') return null;
  const other = mate.ends.find(end => end.instanceId !== instanceId)!.instanceId;
  return `${mate.name} to ${document.instances.find(instance => instance.id === other)?.name ?? 'a missing component'}`;
}

/** What the kernel knows about the subject's faces: their keys, nothing yet, or why there are none. */
export type KnownFaces = { keys: ReadonlySet<string> } | { building: true } | { problem: string };

export type StudyState = 'unresolved' | 'checking' | 'defined' | 'not-analyzed';
export interface StudyCheck {
  state: StudyState;
  /** What stands between the study and a definition a solver could take. */
  issues: string[];
  /** Loads and fixtures whose face or mate is no longer there. */
  broken: ReadonlySet<string>;
}

/** Worked out from the document every time, so an edit can never leave a stale verdict. */
export function checkStudy(document: CadDocument, study: Study, faces: KnownFaces): StudyCheck {
  const broken = new Set<string>();
  const subject = subjectOf(document, study.instanceId);
  if (!subject) return { state: 'unresolved', issues: ['Its component is no longer in this assembly.'], broken };
  const refusal = analysisRefusal(subject.part);
  if (refusal) return { state: isStandardPart(subject.part) ? 'not-analyzed' : 'unresolved', issues: [refusal], broken };

  const issues: string[] = [];
  let building = false;
  // A library part is not edited here, so its material is set where it was modeled.
  if (!subject.part.material) issues.push(subject.part.source.kind === 'library'
    ? `${subject.name} has no material. Set it on your part, save it to your library again, then update.`
    : `Assign a material to ${subject.name}.`);
  const unprintable = printMaterialProblem(subject.part);
  if (unprintable) issues.push(subject.part.source.kind === 'library'
    ? `${unprintable} Do that on your part, save it to your library again, then update.`
    : unprintable);
  if ('problem' in faces) issues.push(faces.problem);
  if (!study.fixtures.length) issues.push('Add a fixture: what holds this part.');
  if (!study.loads.length) issues.push('Add a load: what pushes or pulls on it.');

  const features = new Set(subject.part.features.map(feature => feature.id));
  const mates = new Set(matesOf(document, study.instanceId).map(mate => mate.id));
  for (const record of [...study.fixtures, ...study.loads]) {
    const target = targetOf(record);
    if (!target) continue;
    if (target.kind === 'mate') {
      if (!mates.has(target.mateId)) {
        broken.add(record.id);
        issues.push(`${record.name}: its mate no longer joins this part.`);
      }
    } else if (!features.has(target.face.featureId) || ('keys' in faces && !faces.keys.has(faceKey(target.face)))) {
      broken.add(record.id);
      issues.push(`${record.name}: its face is no longer on the part.`);
    } else if ('building' in faces) building = true;
  }

  const held = new Set(study.fixtures.map(fixture => targetKey(fixture.target)));
  for (const load of study.loads) {
    const vector = loadVector(load);
    if (!vector) issues.push(`${load.name}: enter its size and direction.`);
    else if (vector.every(value => value === 0)) issues.push(`${load.name} is zero.`);
    const target = targetOf(load);
    if (target && held.has(targetKey(target))) issues.push(`${load.name} acts where the part is held, so it would do nothing.`);
  }

  return { state: issues.length ? 'unresolved' : building || 'building' in faces ? 'checking' : 'defined', issues, broken };
}

/** The printed material of what a study analyzes, with its build direction turned into the
 * study's own coordinates: the part's, or the assembly's at its saved pose. */
export function studyMaterial(document: CadDocument, instanceId: string | null): PrintedMaterial | null {
  const subject = subjectOf(document, instanceId);
  const material = subject && printMaterial(subject.part);
  if (!material || document.kind !== 'assembly') return material;
  const { rotationRad } = document.instances.find(item => item.id === instanceId)!;
  const turned = new Vector3(...material.buildDirection).applyMatrix4(poseMatrix({ positionMm: [0, 0, 0], rotationRad }));
  return { ...material, buildDirection: turned.toArray().map(value => Math.abs(value) < 1e-9 ? 0 : value) as unknown as Vec3 };
}

/** Whether a force runs more across the layers than along them: within 45° of the build
 * direction. It says which way it pulls, before anything is solved. */
export const acrossLayers = (load: StudyLoad, material: PrintedMaterial): boolean => {
  if (load.kind !== 'force' || !load.forceN) return false;
  const size = Math.hypot(...load.forceN);
  return size > 0 && Math.abs(load.forceN.reduce((sum, value, i) => sum + value * material.buildDirection[i], 0)) / size > Math.SQRT1_2;
};

/** A component's study in the fewest words, for the tree. "Solved" only while a
 * solver result for this very definition is at hand. */
export function studyStatus(document: CadDocument, instanceId: string | null, faces: KnownFaces, solved = false): string {
  const subject = subjectOf(document, instanceId);
  if (subject && isStandardPart(subject.part)) return 'Not analyzed';
  const study = studyFor(document, instanceId);
  if (!study) return 'No study';
  return { unresolved: 'Unresolved', checking: 'Checking', defined: solved ? 'Solved' : 'Not solved', 'not-analyzed': 'Not analyzed' }[checkStudy(document, study, faces).state];
}
