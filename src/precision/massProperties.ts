import { Vector3 } from 'three';
import materials from '../../schema/materials.json';
import { resolvePart, type AssemblyDocument, type MaterialReference, type PartDocument } from './documents';
import { poseMatrix } from './mates';
import { volumeMm3, type Vec3 } from './model';
import { solidExtent, solidFeature, type Rebuilt } from './partSolid';

/** The material table generated from the backend catalog. */
export const materialOptions: (MaterialReference & { densityKgM3: number })[] = materials;
export const densityOf = (part: PartDocument): number | null =>
  materialOptions.find(item => item.materialId === part.material?.materialId)?.densityKgM3 ?? null;

/** Mass of one part, or null without a built solid and a material of known density. */
export function partMassKg(part: PartDocument, rebuilt?: Rebuilt): number | null {
  const feature = solidFeature(part, rebuilt), density = densityOf(part);
  return feature && density !== null ? volumeMm3(feature) * 1e-9 * density : null;
}

export interface MassRollUp {
  /** Total over the components that have a known material. */
  massKg: number;
  /** Their combined center in world millimetres, or null when there is none. */
  centerMm: Vec3 | null;
  /** Names of the components left out for want of a material. */
  missing: string[];
  /** Names of those still waiting for the kernel, so the totals are not yet known. */
  unbuilt: string[];
  counted: number;
}

export function massRollUp(assembly: AssemblyDocument, rebuilt?: Rebuilt): MassRollUp {
  const moment = new Vector3(), missing: string[] = [], unbuilt: string[] = [];
  let massKg = 0, counted = 0;
  for (const instance of assembly.instances) {
    const part = resolvePart(assembly, instance.reference);
    const density = densityOf(part), feature = solidFeature(part, rebuilt);
    if (density === null || !part.body) { missing.push(instance.name); continue; }
    if (!feature) { unbuilt.push(instance.name); continue; }
    const mass = volumeMm3(feature) * 1e-9 * density;
    const center = new Vector3(...solidExtent(feature).centroid).applyMatrix4(poseMatrix(instance));
    moment.addScaledVector(center, mass);
    massKg += mass;
    counted++;
  }
  return { massKg, centerMm: massKg && !unbuilt.length ? moment.divideScalar(massKg).toArray() : null, missing, unbuilt, counted };
}
