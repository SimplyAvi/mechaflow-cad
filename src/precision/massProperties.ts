import { Vector3 } from 'three';
import { ESTIMATED_MASS_SOURCE } from '../library/standards';
import { itemFor, sharedView, type LibraryView } from '../library/view';
import materials from '../../schema/materials.json';
import {
  isBought, isStandardPart, resolvePart, type AssemblyDocument, type AssemblyInstance, type MaterialReference, type PartDocument, type SystemNode,
} from './documents';
import { poseMatrix } from './mates';
import { nodeInstances } from './nodeParts';
import { createGeometry, volumeMm3, type SolidFeature, type Vec3 } from './model';
import { volumeAndArea } from './printChecks';
import { weighShape } from './printedMaterial';
import { solidExtent, solidFeature, type Rebuilt } from './partSolid';

/** The material table generated from the backend catalog. */
export const materialOptions: (MaterialReference & {
  densityKgM3: number; elasticModulusGpa: number | null; yieldStrengthMpa: number | null; tensileStrengthMpa: number | null; poissonRatio: number | null;
})[] = materials;
export const densityOf = (part: PartDocument): number | null =>
  materialOptions.find(item => item.materialId === part.material?.materialId)?.densityKgM3 ?? null;

/** What a weight rests on. A figure never appears without one of these beside it. */
export type WeightBasis = 'solid' | 'printed' | 'published' | 'estimated' | 'measured';
export const weightBasisNames: Readonly<Record<WeightBasis, string>> = {
  solid: 'Solid', printed: 'Printed estimate', published: 'Published', estimated: 'Estimated', measured: 'Measured',
};

export interface Weight {
  kg: number;
  basis: WeightBasis;
  /** What the other basis gives for the same part, to read beside it: the solid figure next to a
   * printed estimate, the calculated one next to a measured mass. Null when it adds nothing. */
  beside: { kg: number; basis: 'solid' | 'printed' } | null;
  /** The infill share a printed estimate is made at. */
  infillPercent: number | null;
  /** How it was worked out, one step each, in metric prose for `units.prose`. Empty for a published or measured figure. */
  steps: string[];
}

export const surfaceAreaMm2 = (feature: SolidFeature): number => {
  if (feature.kind === 'mesh') return feature.solid.areaMm2;
  const geometry = createGeometry(feature), index = geometry.getIndex();
  const { areaMm2 } = volumeAndArea({ positions: geometry.getAttribute('position').array, indices: index ? index.array : null });
  geometry.dispose();
  return areaMm2;
};

/** What a made part weighs from its shape: exact volume times density, or, once the user has
 * said it will be FDM printed, the shell and infill it is printed with. Printing is only assumed
 * from the part's chosen process: a part whose process is not decided is weighed solid. */
function calculatedWeight(part: PartDocument, rebuilt?: Rebuilt): Weight | null {
  const feature = solidFeature(part, rebuilt), density = densityOf(part);
  if (!feature || density === null) return null;
  const setup = part.manufacturing;
  const fdm = setup?.process === 'fdm' ? setup.infillPercent : null;
  const shape = weighShape({ volumeMm3: volumeMm3(feature), areaMm2: surfaceAreaMm2(feature), densityKgM3: density, infillPercent: fdm });
  if (fdm === null) return { kg: shape.kg, basis: 'solid', beside: null, infillPercent: null, steps: shape.steps };
  const same = Math.abs(shape.kg - shape.solidKg) < shape.solidKg * 1e-9;
  return { kg: shape.kg, basis: 'printed', beside: same ? null : { kg: shape.solidKg, basis: 'solid' }, infillPercent: fdm, steps: shape.steps };
}

/** The weight of one part with the basis it rests on, or null when it is not known. A standard
 * part weighs what the version it pins publishes, and a standard screw of your own what the library gives
 * that screw. A part you weighed counts that. Otherwise
 * your own part needs a built solid and a material of known density. */
export function partWeight(part: PartDocument, rebuilt?: Rebuilt, library: LibraryView = sharedView): Weight | null {
  const mass = isBought(part) ? itemFor(part, library)?.mass : undefined;
  if (isStandardPart(part) || (mass && part.measuredMassKg === undefined)) {
    return mass ? { kg: mass.g / 1000, basis: mass.sourceId === ESTIMATED_MASS_SOURCE ? 'estimated' : 'published', beside: null, infillPercent: null, steps: [] } : null;
  }
  const calculated = calculatedWeight(part, rebuilt);
  if (part.measuredMassKg !== undefined) {
    return { kg: part.measuredMassKg, basis: 'measured', beside: calculated && { kg: calculated.kg, basis: calculated.basis === 'printed' ? 'printed' : 'solid' }, infillPercent: null, steps: ['You weighed the part and typed the figure, which replaces any estimate.'] };
  }
  return calculated;
}

/** Mass of one part, or null when it is not known: its weight on whatever basis it rests on,
 * so every analysis that uses mass sees the same figure the part shows. */
export const partMassKg = (part: PartDocument, rebuilt?: Rebuilt, library: LibraryView = sharedView): number | null =>
  partWeight(part, rebuilt, library)?.kg ?? null;

/** Why a part has no mass yet: nothing to weigh it by, or a solid still being built. The
 * solid is also what says where the mass acts, so a part you weighed waits for it too. */
export const massPending = (part: PartDocument, rebuilt?: Rebuilt): boolean =>
  !isStandardPart(part) && (densityOf(part) !== null || part.measuredMassKg !== undefined || Boolean(itemFor(part)?.mass)) && Boolean(part.body) && !solidFeature(part, rebuilt);

/** Where a placed part's mass acts, in world millimetres: the middle of its volume.
 * A standard part's envelope is simplified, so this is an approximation for it. */
export function partCenter(part: PartDocument, instance: AssemblyInstance, rebuilt?: Rebuilt): Vector3 {
  return new Vector3(...solidExtent(solidFeature(part, rebuilt)!).centroid).applyMatrix4(poseMatrix(instance));
}

/** How much of the planned parts the total stands for: the part nodes of the design, and how many
 * have a component with a weight. A total over a few of many parts must not read as the whole. */
export interface PlanCoverage {
  planned: number;
  counted: number;
  /** Names of the planned parts left out: not placed yet, or placed with no weight. */
  notCounted: string[];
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
  /** What the counted weight rests on: how many components, and how much of the total, on each basis. */
  bases: Record<WeightBasis, { count: number; kg: number }>;
  /** Null when the design has no planned parts (an assembly made by hand). */
  plan: PlanCoverage | null;
}

const emptyBases = (): MassRollUp['bases'] => ({ solid: { count: 0, kg: 0 }, printed: { count: 0, kg: 0 }, published: { count: 0, kg: 0 }, estimated: { count: 0, kg: 0 }, measured: { count: 0, kg: 0 } });

/** The part nodes at or below `rootId`, or all of them. */
export function plannedParts(assembly: AssemblyDocument, rootId?: string): SystemNode[] {
  const below = (node: SystemNode): boolean => {
    for (let at: SystemNode | undefined = node; at; at = assembly.nodes.find(item => item.id === at!.parentId)) if (at.id === rootId) return true;
    return false;
  };
  return assembly.nodes.filter(node => node.kind === 'part' && (rootId === undefined || below(node)));
}

/** The mass of the placed components, and with it what is not counted. With `rootId`, only the
 * components of the part nodes under that node: a subassembly's weight. */
export function massRollUp(assembly: AssemblyDocument, rebuilt?: Rebuilt, library?: LibraryView, rootId?: string): MassRollUp {
  const planned = plannedParts(assembly, rootId);
  const own = rootId === undefined ? null : new Set(planned.flatMap(node => nodeInstances(assembly, node).map(instance => instance.id)));
  const moment = new Vector3(), missing: string[] = [], unpublished: string[] = [], unbuilt: string[] = [], weighed = new Set<string>();
  const bases = emptyBases();
  let massKg = 0, counted = 0;
  for (const instance of assembly.instances) {
    if (own && !own.has(instance.id)) continue;
    const part = resolvePart(assembly, instance.reference);
    if (massPending(part, rebuilt)) { unbuilt.push(instance.name); continue; }
    const weight = part.body ? partWeight(part, rebuilt, library) : null;
    if (weight === null) {
      missing.push(instance.name);
      if (isBought(part)) unpublished.push(instance.name);
      continue;
    }
    moment.addScaledVector(partCenter(part, instance, rebuilt), weight.kg);
    massKg += weight.kg;
    bases[weight.basis].count++;
    bases[weight.basis].kg += weight.kg;
    weighed.add(instance.id);
    counted++;
  }
  const notCounted = planned.filter(node => !nodeInstances(assembly, node).some(instance => weighed.has(instance.id))).map(node => node.name);
  return {
    massKg, centerMm: massKg && !unbuilt.length ? moment.divideScalar(massKg).toArray() : null, missing, unpublished, unbuilt, counted, bases,
    plan: planned.length ? { planned: planned.length, counted: planned.length - notCounted.length, notCounted } : null,
  };
}
