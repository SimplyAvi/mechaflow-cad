/* A study turned into what the solver can take: every fixture and load on a flat
 * or curved face of the part, vectors in the part's own axes. What had to be
 * idealized on the way is said in `notes`, and what cannot be done refuses with
 * the reason, so nothing is solved on a guess. */

import { Quaternion, Euler, Triangle, Vector3 } from 'three';
import { faceKey } from '../kernel/references';
import { kernelPart, type KernelFace, type KernelPart, type KernelSolid } from '../kernel/types';
import { isPrintSetup, type CadDocument, type Study, type StudyFixture, type StudyLoad, type StudyTarget } from '../precision/documents';
import { mateFrames } from '../precision/mates';
import type { Vec3 } from '../precision/model';
import { checkStudy, loadVector, mateLabel, subjectOf, type KnownFaces } from '../precision/studies';
import type { Labelled } from '../precision/topologyLabels';
import type { SolveFixture, SolveLoad, SolvePrinting, Vector } from './api';

export interface SolveSpec {
  subject: string;
  part: KernelPart;
  materialId: string;
  faceKeys: string[];
  fixtures: SolveFixture[];
  loads: SolveLoad[];
  printing: SolvePrinting | null;
  notes: string[];
  /** Everything that decides the result, so a later edit shows it as out of date. */
  fingerprint: string;
}
export type Prepared = { spec: SolveSpec } | { blocker: string };

const clean = (vector: Vector3): Vector => vector.toArray().map(value => Math.abs(value) < 1e-9 ? 0 : Number(value.toPrecision(9))) as Vector;

/** Whether a point lies on a flat face, tested against the face's own triangles. */
function onFace(solid: KernelSolid, face: KernelFace, point: Vector3): boolean {
  const normal = new Vector3(...face.normal!);
  if (Math.abs(point.clone().sub(new Vector3(...face.center)).dot(normal)) > 0.01) return false;
  const corner = (index: number) => new Vector3().fromArray(solid.positions, solid.indices[index] * 3);
  const nearest = new Vector3();
  for (let t = face.triangleStart * 3; t < (face.triangleStart + face.triangleCount) * 3; t += 3) {
    new Triangle(corner(t), corner(t + 1), corner(t + 2)).closestPointToPoint(point, nearest);
    if (nearest.distanceTo(point) < 0.01) return true;
  }
  return false;
}

/** The flat face a component's mate connector sits on, when exactly one does. */
export function mateFace(document: CadDocument, instanceId: string | null, mateId: string, solid: KernelSolid): KernelFace | null {
  if (document.kind !== 'assembly') return null;
  const mate = document.mates.find(item => item.id === mateId);
  const end = mate?.ends.findIndex(item => item.instanceId === instanceId) ?? -1;
  if (!mate || end < 0) return null;
  const origin = new Vector3(...mateFrames(document, mate)[end].originMm);
  const under = solid.faces.filter(face => face.normal && onFace(solid, face, origin));
  return under.length === 1 ? under[0] : null;
}

/** Study vectors are in the document's axes; the solver, and the part drawn, are in the part's. */
export function intoPartAxes(document: CadDocument, study: Study): { local: (vector: Vec3) => Vector; turned: boolean } {
  const instance = document.kind === 'assembly' ? document.instances.find(item => item.id === study.instanceId) : undefined;
  const intoPart = new Quaternion().setFromEuler(new Euler(...instance?.rotationRad ?? [0, 0, 0])).invert();
  return {
    local: vector => clean(new Vector3(...vector).applyQuaternion(intoPart)),
    turned: Boolean(instance) && intoPart.angleTo(new Quaternion()) > 1e-9,
  };
}

/** For a study that is otherwise complete; `checkStudy` says when it is. */
export function solveSpec(document: CadDocument, study: Study, solid: KernelSolid, faces: Labelled<KernelFace>[]): Prepared {
  const subject = subjectOf(document, study.instanceId);
  if (!subject?.part.material) return { blocker: 'Assign a material before solving.' };
  const { local, turned } = intoPartAxes(document, study);
  const notes: string[] = [];
  if (turned) notes.push('This component is turned in the assembly, so load directions are given in the part’s own axes.');

  const resolve = (record: StudyFixture | StudyLoad, target: StudyTarget): { key: string; label: string } | string => {
    if (target.kind === 'face') {
      const face = faces.find(item => item.key === faceKey(target.face));
      return face ? { key: face.key, label: face.label } : `${record.name}: its face is no longer on the part.`;
    }
    const found = mateFace(document, study.instanceId, target.mateId, solid);
    const face = found && faces.find(item => item.key === faceKey(found.ref));
    if (!face) {
      return `${record.name} is bound to a mate that does not sit on one flat face of ${subject.name}. Remove it and bind it to a face to solve.`;
    }
    notes.push(`${record.name}: ${mateLabel(document, study.instanceId, target.mateId)} sits on the ${face.label.toLowerCase()}, so the whole face ${'kind' in record ? 'carries this load' : 'is held still, as if the joint were rigid'}.`);
    return { key: face.key, label: face.label };
  };

  const fixtures: SolveFixture[] = [];
  for (const fixture of study.fixtures) {
    const face = resolve(fixture, fixture.target);
    if (typeof face === 'string') return { blocker: face };
    // Two records that come to the same face hold it once.
    if (!fixtures.some(item => item.face_key === face.key)) fixtures.push({ name: fixture.name, face_key: face.key, face_label: face.label, provenance: fixture.provenance });
  }
  const loads: SolveLoad[] = [];
  for (const load of study.loads) {
    const vector = loadVector(load);
    if (!vector || vector.every(value => value === 0)) return { blocker: `${load.name}: enter its size and direction.` };
    const base = { name: load.name, kind: load.kind, vector: local(vector), provenance: load.provenance };
    if (load.kind === 'gravity') {
      loads.push({ ...base, face_key: null, face_label: null });
      continue;
    }
    const face = resolve(load, load.target);
    if (typeof face === 'string') return { blocker: face };
    if (fixtures.some(item => item.face_key === face.key)) return { blocker: `${load.name} acts on a held face, so it would do nothing. Move or remove it.` };
    loads.push({ ...base, face_key: face.key, face_label: face.label });
  }
  if (!fixtures.length || !loads.length) return { blocker: 'A solve needs at least one fixture and one load.' };

  const part = kernelPart(subject.part);
  const materialId = subject.part.material.materialId;
  const setup = subject.part.manufacturing;
  // The build direction is already stated in the part's own axes.
  // Only a print is weaker in one direction; anything else is solved as solid material.
  const printing: SolvePrinting | null = isPrintSetup(setup)
    ? { process: setup.process, build_direction: [...setup.buildDirection], infill_percent: setup.process === 'fdm' ? setup.infillPercent : null } : null;
  return {
    spec: {
      subject: subject.name, part, materialId, fixtures, loads, printing, notes,
      faceKeys: [...new Set([...fixtures.map(item => item.face_key), ...loads.flatMap(load => load.face_key ?? [])])],
      fingerprint: JSON.stringify({ part, materialId, fixtures, loads, printing }),
    },
  };
}

/** What a part's kernel build offers a study of it. */
export interface StudyFaces { faces: Labelled<KernelFace>[]; known: KnownFaces; solid: KernelSolid | null }

/** The solve a study asks for, or null while it is not yet a complete definition. */
export function prepareStudy(document: CadDocument, study: Study, { faces, known, solid }: StudyFaces): Prepared | null {
  if (checkStudy(document, study, known).state !== 'defined') return null;
  return solid ? solveSpec(document, study, solid, faces) : { blocker: 'This part has no exact solid to analyze.' };
}
