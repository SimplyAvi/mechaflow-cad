/* Whether the parts of an assembly fit together: solids that share volume, and holes of two parts
 * that overlap but are not on one axis. The overlap is worked out exactly by the geometry kernel
 * (`kernel/assembly.ts`); the holes are read from the triangles that are drawn, as the snap is.
 * Nothing here is saved: a result is of the assembly as it stood, and says so when it no longer is. */

import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { kernelPart, type AssemblyComponent, type AssemblyEvaluation, type AssemblyOptions } from '../kernel/types';
import { resolvePart, type AssemblyDocument } from './documents';
import { poseMatrix } from './mates';
import { createGeometry, type Vec3 } from './model';
import { solidFeature, type Rebuilt } from './partSolid';
import { placeTarget, targetsOfMesh, type LocalTarget, type Target } from './snap';

export interface FitParty { instanceId: string; name: string }

interface Found { id: string; parties: [FitParty, FitParty] }
/** Two components that share material. The mesh is of what they share, in the world. */
export interface OverlapFinding extends Found {
  kind: 'overlap';
  volumeMm3: number;
  bounds: [Vec3, Vec3];
  mesh: { positions: Float32Array; indices: Uint32Array };
}
/** Holes of two components that overlap but are not on one axis, so no pin of their size goes through both. */
export interface HoleFinding extends Found {
  kind: 'holes';
  /** Centre to centre, across the axis. */
  offsetMm: number;
  diametersMm: [number, number];
  /** The widest pin that still goes through both. */
  passesMm: number;
  /** Midway between the two centres, in the world, and the direction of the holes. */
  at: Vec3;
  axis: Vec3;
}
export type FitFinding = OverlapFinding | HoleFinding;

export interface FitResult {
  /** What the assembly was when this was worked out. */
  fingerprint: string;
  findings: FitFinding[];
  /** Components compared with each other, and pairs that came near enough to be compared. */
  components: number;
  pairs: number;
  /** Components the kernel could not build, so they were not compared at all. */
  unbuilt: { instanceId: string; name: string; message: string }[];
  /** Pairs the kernel could not compare. */
  unjudged: { a: string; b: string; message: string }[];
  /** Components whose holes were not looked at, because the solid was still being built. */
  holesSkipped: string[];
}

/** Holes whose centres are this near on one axis are one hole, and a smaller hole this far off the middle of a larger one is still inside it. */
export const ALIGNED_MM = 0.1;
/** Holes of two parts that are this near along their axis are stacked, or touching. */
const STACKED_MM = 1;

/** What decides the answer: each component's part and where it stands, and the mates between them. */
export function fitFingerprint(assembly: AssemblyDocument): string {
  return JSON.stringify([
    assembly.instances.map(instance => [instance.id, instance.reference.versionId, instance.positionMm, instance.rotationRad]),
    assembly.mates.map(mate => [mate.id, mate.kind, mate.ends]),
  ]);
}

/** A rigid placement as the kernel takes it: 3x4, row by row. */
export const placementOf = (matrix: Matrix4): number[] => {
  const e = matrix.elements;
  return [e[0], e[4], e[8], e[12], e[1], e[5], e[9], e[13], e[2], e[6], e[10], e[14]];
};

/** Every placed part, ready for the kernel. */
export function fitComponents(assembly: AssemblyDocument): AssemblyComponent[] {
  return assembly.instances.map(instance => {
    const part = resolvePart(assembly, instance.reference);
    return { id: instance.id, name: instance.name, partKey: part.versionId, part: kernelPart(part), placement: placementOf(poseMatrix(instance)) };
  });
}

/* Holes */

const targetsKept = new Map<string, LocalTarget[]>();
const KEPT = 64;
function holesOf(versionId: string, geometry: () => BufferGeometry): LocalTarget[] {
  const kept = targetsKept.get(versionId);
  if (kept) return kept;
  const built = geometry();
  const holes = targetsOfMesh(built).filter(target => target.kind === 'round' && target.hole);
  built.dispose();
  targetsKept.set(versionId, holes);
  if (targetsKept.size > KEPT) targetsKept.delete(targetsKept.keys().next().value!);
  return holes;
}

const v = (value: Vec3) => new Vector3(value[0], value[1], value[2]);

/** A round hole of a component, standing where the component does. */
export interface PlacedHole { target: Target & { kind: 'round' }; name: string }

/** Every round hole of every placed component, read from the triangles that are drawn. A component whose solid
 * is still being built has none yet, and is listed as skipped. */
export function placedHoles(assembly: AssemblyDocument, rebuilt: Rebuilt): { holes: PlacedHole[]; skipped: string[] } {
  const holes: PlacedHole[] = [];
  const skipped: string[] = [];
  for (const instance of assembly.instances) {
    const part = resolvePart(assembly, instance.reference);
    const feature = solidFeature(part, rebuilt);
    if (!feature) { if (part.body) skipped.push(instance.name); continue; }
    // A rebuilt solid has its own revision; the part's version decides the plain ones.
    const key = feature.kind === 'mesh' ? `${part.versionId}:${feature.revision}` : part.versionId;
    const matrix = poseMatrix(instance);
    for (const local of holesOf(key, () => createGeometry(feature))) {
      holes.push({ target: placeTarget(local, matrix, instance.id) as Target & { kind: 'round' }, name: instance.name });
    }
  }
  return { holes, skipped };
}

/** The holes of two different components that overlap each other without being on one axis. */
export function misalignedHoles(assembly: AssemblyDocument, rebuilt: Rebuilt): { findings: HoleFinding[]; skipped: string[] } {
  const { holes, skipped } = placedHoles(assembly, rebuilt);
  const findings: HoleFinding[] = [];
  const counted = new Map<string, number>();
  for (let i = 0; i < holes.length; i++) {
    for (let j = i + 1; j < holes.length; j++) {
      const [a, b] = [holes[i], holes[j]];
      if (a.target.instanceId === b.target.instanceId) continue;
      const axis = v(a.target.axis).normalize();
      if (Math.abs(axis.dot(v(b.target.axis).normalize())) < 0.99) continue;
      const between = v(b.target.center).sub(v(a.target.center));
      const along = between.dot(axis);
      // Stacked or touching along the axis: a hole in one is meant to continue in the other.
      const reachA = a.target.lengthMm / 2, reachB = b.target.lengthMm / 2;
      if (Math.abs(along) - reachA - reachB > STACKED_MM) continue;
      const across = between.clone().addScaledVector(axis, -along);
      const offset = across.length();
      const [ra, rb] = [a.target.radiusMm, b.target.radiusMm];
      // The smaller hole lying wholly inside the larger one is a pin that goes through both: that is a fit.
      if (offset <= Math.abs(ra - rb) + ALIGNED_MM || offset >= ra + rb) continue;
      const pair = [a.target.instanceId, b.target.instanceId].join(':');
      const nth = (counted.get(pair) ?? 0) + 1;
      counted.set(pair, nth);
      findings.push({
        kind: 'holes', id: `holes:${pair}:${nth}`,
        parties: [{ instanceId: a.target.instanceId, name: a.name }, { instanceId: b.target.instanceId, name: b.name }],
        offsetMm: offset, diametersMm: [ra * 2, rb * 2],
        // The widest circle in the lens where the two holes overlap.
        passesMm: ra + rb - offset,
        at: v(a.target.center).addScaledVector(across, 0.5).toArray(), axis: axis.toArray(),
      });
    }
  }
  return { findings, skipped };
}

/** The kernel's answer and the holes, as one result of the assembly as it stands. */
export function fitResult(assembly: AssemblyDocument, answer: AssemblyEvaluation, rebuilt: Rebuilt): FitResult {
  const instances = new Map(assembly.instances.map(instance => [instance.id, instance]));
  const party = (id: string): FitParty => ({ instanceId: id, name: instances.get(id)?.name ?? id });
  const overlaps = answer.overlaps.map((overlap): OverlapFinding => ({
    kind: 'overlap', id: `overlap:${overlap.a}:${overlap.b}`, parties: [party(overlap.a), party(overlap.b)],
    volumeMm3: overlap.volumeMm3, bounds: overlap.bounds, mesh: { positions: overlap.positions, indices: overlap.indices },
  }));
  const holes = misalignedHoles(assembly, rebuilt);
  return {
    fingerprint: fitFingerprint(assembly),
    findings: [...overlaps, ...holes.findings],
    components: answer.built.length, pairs: answer.pairs,
    unbuilt: answer.failed.map(item => ({ instanceId: item.id, name: party(item.id).name, message: item.message })),
    unjudged: answer.unjudged,
    holesSkipped: holes.skipped,
  };
}

/** What the kernel is asked, and how. */
export interface FitKernel { evaluateAssembly: (components: AssemblyComponent[], options: AssemblyOptions) => Promise<AssemblyEvaluation> }

export async function checkFit(kernel: FitKernel, assembly: AssemblyDocument, rebuilt: Rebuilt): Promise<FitResult> {
  return fitResult(assembly, await kernel.evaluateAssembly(fitComponents(assembly), { overlaps: true }), rebuilt);
}
