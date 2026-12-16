import { Vector3 } from 'three';
import { itemFor, sharedView, type LibraryView } from '../library/view';
import materials from '../../schema/materials.json';
import { isStandardPart, resolvePart, type AssemblyDocument, type AssemblyInstance, type MaterialReference, type PartDocument } from './documents';
import { poseMatrix } from './mates';
import { volumeMm3, type Vec3 } from './model';
import { solidExtent, solidFeature, type Rebuilt } from './partSolid';

/** The material table generated from the backend catalog. */
export const materialOptions: (MaterialReference & {
  densityKgM3: number; elasticModulusGpa: number | null; tensileStrengthMpa: number | null; poissonRatio: number | null;
})[] = materials;
export const densityOf = (part: PartDocument): number | null =>
  materialOptions.find(item => item.materialId === part.material?.materialId)?.densityKgM3 ?? null;

/** Mass of one part, or null when it is not known. A standard part weighs what the version
 * it pins publishes; your own part needs a built solid and a material of known density. */
export function partMassKg(part: PartDocument, rebuilt?: Rebuilt, library: LibraryView = sharedView): number | null {
  if (isStandardPart(part)) {
    const mass = itemFor(part, library)?.mass;
    return mass ? mass.g / 1000 : null;
  }
  const feature = solidFeature(part, rebuilt), density = densityOf(part);
  return feature && density !== null ? volumeMm3(feature) * 1e-9 * density : null;
}

/** Why a part has no mass yet: nothing to weigh it by, or a solid still being built. */
export const massPending = (part: PartDocument, rebuilt?: Rebuilt): boolean =>
  !isStandardPart(part) && densityOf(part) !== null && Boolean(part.body) && !solidFeature(part, rebuilt);

/** Where a placed part's mass acts, in world millimetres: the middle of its volume.
 * A standard part's envelope is simplified, so this is an approximation for it. */
export function partCenter(part: PartDocument, instance: AssemblyInstance, rebuilt?: Rebuilt): Vector3 {
  return new Vector3(...solidExtent(solidFeature(part, rebuilt)!).centroid).applyMatrix4(poseMatrix(instance));
}

export interface MassRollUp {
  /** Total over the components whose mass is known. */
  massKg: number;
  /** Their combined center in world millimetres, or null when there is none. */
  centerMm: Vec3 | null;
  /** Names of the components left out: no material, or no published mass. */
  missing: string[];
  /** Those of them that are standard parts. */
  unpublished: string[];
  /** Names of those still waiting for the kernel, so the totals are not yet known. */
  unbuilt: string[];
  counted: number;
}

export function massRollUp(assembly: AssemblyDocument, rebuilt?: Rebuilt, library?: LibraryView): MassRollUp {
  const moment = new Vector3(), missing: string[] = [], unpublished: string[] = [], unbuilt: string[] = [];
  let massKg = 0, counted = 0;
  for (const instance of assembly.instances) {
    const part = resolvePart(assembly, instance.reference);
    if (massPending(part, rebuilt)) { unbuilt.push(instance.name); continue; }
    const mass = part.body ? partMassKg(part, rebuilt, library) : null;
    if (mass === null) {
      missing.push(instance.name);
      if (isStandardPart(part)) unpublished.push(instance.name);
      continue;
    }
    moment.addScaledVector(partCenter(part, instance, rebuilt), mass);
    massKg += mass;
    counted++;
  }
  return { massKg, centerMm: massKg && !unbuilt.length ? moment.divideScalar(massKg).toArray() : null, missing, unpublished, unbuilt, counted };
}
