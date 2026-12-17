/* What a study puts on the model: an arrow for every load, gravity included, and a mark on
 * every held face. Everything here is in the part's own axes and millimetres, ready for
 * the scene to draw as a child of the part, so it follows the component's pose. Nothing
 * here is estimated: a mark is the study record, found on the part. */

import { Triangle, Vector3 } from 'three';
import { faceKey } from '../kernel/references';
import type { KernelFace, KernelSolid } from '../kernel/types';
import type { CadDocument, Study, StudyFixture, StudyLoad, StudyTarget } from '../precision/documents';
import { directionName, loadVector, vectorSize } from '../precision/studies';
import type { Labelled } from '../precision/topologyLabels';
import type { SolveResult, Vector } from './api';
import { METRIC, type Units } from '../units/units';
import { verdict, type Verdict } from './field';
import { intoPartAxes, mateFace } from './spec';

export type StudyMark =
  | {
    kind: 'force' | 'moment';
    name: string;
    /** Where it acts: the centre of the face it is bound to. */
    origin: Vector;
    /** Unit direction in the part's axes. */
    direction: Vector;
    /** The face's outward normal, null for a curved face. */
    normal: Vector | null;
    /** "20 N, Down (−Z)", as the study panel says it. */
    text: string;
    face: string;
  }
  | { kind: 'gravity'; name: string; origin: Vector; direction: Vector; text: string }
  | {
    kind: 'fixture';
    name: string;
    origin: Vector;
    normal: Vector | null;
    text: string;
    face: string;
    /** The face's own triangles, nine numbers each, to tint it. */
    triangles: Float32Array;
  };

const unit = (vector: Vector): Vector => {
  const size = Math.hypot(...vector);
  return size ? vector.map(value => value / size) as Vector : [0, 0, -1];
};

/** Gravity acts on the whole part, so it has no face. Its arrow hangs from just outside the
 * part's top, on the far side along the last axis that gravity does not lie along, so it
 * does not sit on a hole or a face that is held or loaded. */
function gravityOrigin({ bounds: [low, high] }: KernelSolid, direction: Vector): Vector {
  const size = high.map((value, axis) => value - low[axis]);
  const along = (axis: number) => Math.abs(direction[axis]) > 0.5;
  const sideways = [0, 1, 2].filter(axis => !along(axis));
  const out = sideways.at(-1);
  const gap = 0.04 * Math.hypot(...size);
  return [0, 1, 2].map(axis => axis === out ? high[axis] + gap
    // Against gravity along its own axis; the middle of the part along the others.
    : along(axis) ? (direction[axis] > 0 ? low[axis] : high[axis]) : (low[axis] + high[axis]) / 2) as Vector;
}

function faceTriangles(solid: KernelSolid, face: KernelFace): Float32Array {
  const out = new Float32Array(face.triangleCount * 9);
  for (let t = 0; t < face.triangleCount * 3; t++) {
    const vertex = solid.indices[face.triangleStart * 3 + t];
    out.set(solid.positions.subarray(vertex * 3, vertex * 3 + 3), t * 3);
  }
  return out;
}

/** The face a fixture or load is bound to, on this solid, or null when it cannot be found. */
function targetFace(document: CadDocument, study: Study, target: StudyTarget, solid: KernelSolid, faces: Labelled<KernelFace>[]): Labelled<KernelFace> | null {
  if (target.kind === 'face') return faces.find(item => item.key === faceKey(target.face)) ?? null;
  const found = mateFace(document, study.instanceId, target.mateId, solid);
  return found ? faces.find(item => item.key === faceKey(found.ref)) ?? null : null;
}

const loadQuantity = { force: 'force', moment: 'torque', gravity: 'acceleration' } as const;

/** "20 N, Down (−Z)": a load's size in the project's units and the direction it acts, as the study panel says them. */
export function loadText(load: StudyLoad, units: Units = METRIC): string {
  const vector = loadVector(load);
  if (!vector) return 'Size not decided';
  const size = units.text(loadQuantity[load.kind], vectorSize(vector), { digits: 4 });
  const along = vectorSize(vector) ? directionName(vector) : undefined;
  return along ? `${size}, ${along}` : `${size} (${vector.map(value => units.figure(loadQuantity[load.kind], value, { digits: 4 })).join(', ')})`;
}

/** The marks for as much of the study as can be placed. A record whose face is gone is left
 * out here; the study panel is what says so. */
export function studyMarks(document: CadDocument, study: Study, solid: KernelSolid, faces: Labelled<KernelFace>[], units: Units = METRIC): StudyMark[] {
  const { local } = intoPartAxes(document, study);
  const marks: StudyMark[] = [];
  const held = (fixture: StudyFixture) => {
    const face = targetFace(document, study, fixture.target, solid, faces);
    if (!face || marks.some(mark => mark.kind === 'fixture' && mark.face === face.label)) return;
    marks.push({
      kind: 'fixture', name: fixture.name, origin: [...face.item.center], normal: face.item.normal && [...face.item.normal], text: `Held: ${face.label}`, face: face.label,
      triangles: faceTriangles(solid, face.item),
    });
  };
  study.fixtures.forEach(held);
  for (const load of study.loads as StudyLoad[]) {
    const vector = loadVector(load);
    if (!vector || !vectorSize(vector)) continue;
    const direction = unit(local(vector));
    if (load.kind === 'gravity') {
      marks.push({ kind: 'gravity', name: load.name, origin: gravityOrigin(solid, direction), direction, text: `Gravity ${loadText(load, units)}` });
      continue;
    }
    const face = targetFace(document, study, load.target, solid, faces);
    if (face) marks.push({ kind: load.kind, name: load.name, origin: [...face.item.center], direction, normal: face.item.normal && [...face.item.normal], text: loadText(load, units), face: face.label });
  }
  return marks;
}

/** One line per mark, for a color key or a caption: what acts where. */
export function markLines(marks: StudyMark[]): { kind: StudyMark['kind']; text: string }[] {
  return marks.map(mark => ({
    kind: mark.kind,
    text: mark.kind === 'fixture' ? mark.text
      : mark.kind === 'gravity' ? mark.text
        : `${mark.kind === 'force' ? 'Force' : 'Torque'} ${mark.text} on the ${lower(mark.face)}`,
  }));
}

const lower = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

/** A point this close to a face is on it. */
const ON_FACE_MM = 0.05;

/** How far a point is from a face, along the face's own triangles. */
function distanceToFace(solid: KernelSolid, face: KernelFace, point: Vector3): number {
  const corner = (index: number) => new Vector3().fromArray(solid.positions, solid.indices[index] * 3);
  const nearest = new Vector3();
  let best = Infinity;
  for (let t = face.triangleStart * 3; t < (face.triangleStart + face.triangleCount) * 3; t += 3) {
    new Triangle(corner(t), corner(t + 1), corner(t + 2)).closestPointToPoint(point, nearest);
    best = Math.min(best, nearest.distanceTo(point));
  }
  return best;
}

/** Where on the part a point is, in the words of its faces: "on the top face, 5.05 mm from
 * the held hole 1 wall". The solver reads its figures at mesh nodes, which can be inside the
 * part, so a point not on a face is said to be inside, and how far from the nearest one.
 * `heldKeys` are the faces held still. */
export function whereText(point: Vector, solid: KernelSolid, faces: Labelled<KernelFace>[], heldKeys: string[], units: Units = METRIC): string | null {
  const at = new Vector3(...point);
  const apart = faces.map(face => ({ face, distance: distanceToFace(solid, face.item, at) }));
  const nearest = (items: typeof apart) => items.reduce<(typeof apart)[number] | null>((best, item) => !best || item.distance < best.distance ? item : best, null);
  const on = nearest(apart);
  if (!on) return null;
  const held = (item: (typeof apart)[number]) => heldKeys.includes(item.face.key) ? 'held ' : '';
  const name = (item: (typeof apart)[number]) => `${held(item)}${lower(item.face.label)}`;
  const text = on.distance < ON_FACE_MM ? `on the ${name(on)}` : `inside the part, ${units.text('length', on.distance)} from the ${name(on)}`;
  const nearHeld = nearest(apart.filter(item => heldKeys.includes(item.face.key) && item.face.key !== on.face.key));
  return nearHeld ? `${text}, ${units.text('length', nearHeld.distance)} from the held ${lower(nearHeld.face.label)}` : text;
}

interface Built { solid: KernelSolid | null; faces: Labelled<KernelFace>[] }
const verdicts = new WeakMap<SolveResult, { solid: KernelSolid | null; required: number; system: string; verdict: Verdict }>();

/** Whether the part holds, with where the lowest safety factor is in the words of its faces.
 * Reading every face is not cheap, so a result is read once for each solid and requirement. */
export function resultVerdict(result: SolveResult, required: number, built: Built, units: Units = METRIC): Verdict {
  const kept = verdicts.get(result);
  if (kept && kept.solid === built.solid && kept.required === required && kept.system === units.system) return kept.verdict;
  const { summary } = result;
  const at = summary.min_safety_factor === null ? summary.max_von_mises_at : summary.min_safety_factor_at ?? summary.max_von_mises_at;
  const where = built.solid ? whereText(at, built.solid, built.faces, result.fixtures.map(fixture => fixture.face_key), units) : null;
  const made = verdict(result, required, where, units);
  verdicts.set(result, { solid: built.solid, required, system: units.system, verdict: made });
  return made;
}
