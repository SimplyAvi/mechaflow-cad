/* What is exported for a part: its solid meshed finely enough for the printer it is set
 * up for, stood the way it is to be printed, and checked. Nothing here is stored. */

import { isModifier, isPrintSetup, type PartDocument } from '../precision/documents';
import { createGeometry, type Vec3 } from '../precision/model';
import { buildFit, type Mesh } from '../precision/printChecks';
import { machineFor } from '../precision/processRules';
import { cuffRecord } from '../measure/cuff';
import { kernelPart, type KernelEvaluation, type KernelPart, type MeshTolerance } from '../kernel/types';
import { bounds, checkMesh, placedPoints, placeOnBed, weld, type MeshCheck, type Placement, type TriangleMesh } from './mesh';

export interface PrintFile {
  mesh: TriangleMesh;
  check: MeshCheck;
  placement: Placement;
  /** Width, depth and height as it stands. */
  sizeMm: Vec3;
  /** The volume of the exact solid the mesh stands for. */
  exactVolumeMm3: number | null;
  tolerance: MeshTolerance | null;
}

/** A forearm cuff is curved all over, and the angle between triangles decides most of their number: at 0.1 rad a
 * full-length shell has 280,000 even at 0.05 mm, against 81,000 at 0.2 rad. The finer mesh took much of the
 * time the kernel is given, to show less than a printed layer does. */
const CUFF_TOLERANCE: MeshTolerance = { linearMm: 0.05, angularRad: 0.2 };

/** A tenth of a layer off a curve at most, so the mesh shows no facet a print could: and
 * never coarser than 0.02 mm, nor finer than any printer here resolves. A forearm cuff has its own. */
export function meshTolerance(part: PartDocument): MeshTolerance {
  if (cuffRecord(part)) return { ...CUFF_TOLERANCE };
  const setup = part.manufacturing;
  const linear = isPrintSetup(setup) ? setup.layerHeightMm / 10 : 0.01;
  return { linearMm: Number(Math.min(0.02, Math.max(0.002, linear)).toPrecision(3)), angularRad: 0.1 };
}

/** Why a part has nothing to export, or nothing. */
export function exportProblem(part: PartDocument): string | undefined {
  if (!part.body) return 'Model this part to export it.';
  const base = part.features.find(feature => feature.id === part.body!.featureId);
  if (base?.kind === 'imported-primitive' && base.primitive.kind === 'stack') return 'This imported shape is made of overlapping pieces, so it is not one solid a slicer can read.';
  if (base?.kind === 'imported-primitive' && part.features.some(isModifier)) return 'Imported solids have no exact geometry to export with their changes.';
  return undefined;
}

/** A part's solid as triangles: from the kernel, or from an imported primitive. */
export async function exportMesh(
  part: PartDocument,
  meshSolid: (part: KernelPart, tolerance: MeshTolerance) => Promise<KernelEvaluation>,
): Promise<{ mesh: Mesh; exactVolumeMm3: number | null; tolerance: MeshTolerance | null }> {
  const problem = exportProblem(part);
  if (problem) throw Error(problem);
  const base = part.features.find(feature => feature.id === part.body!.featureId)!;
  if (base.kind === 'imported-primitive') {
    const geometry = createGeometry(base.primitive);
    const mesh = { positions: geometry.getAttribute('position').array.slice(), indices: geometry.getIndex()?.array.slice() ?? null };
    geometry.dispose();
    return { mesh, exactVolumeMm3: null, tolerance: null };
  }
  const tolerance = meshTolerance(part);
  const { solid, failure } = await meshSolid(kernelPart(part), tolerance);
  // Leaving a feature out would print a different part from the one on screen.
  if (failure || !solid) {
    const feature = part.features.find(item => item.id === failure?.featureId);
    throw Error(`${feature?.name ?? 'A feature'} cannot be built: ${failure?.message ?? 'there is no solid'} Fix it before exporting.`);
  }
  return { mesh: solid, exactVolumeMm3: solid.volumeMm3, tolerance };
}

/** Stand a mesh the way the part is set to be printed, or as modeled, and check it. */
export function printFile(part: PartDocument, exported: Awaited<ReturnType<typeof exportMesh>>): PrintFile {
  const setup = part.manufacturing;
  const mesh = weld(exported.mesh);
  let axes: Placement['axes'] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  let bed: Vec3 | null = null;
  if (isPrintSetup(setup)) {
    bed = machineFor(setup).limits.buildVolumeMm?.value ?? null;
    // Turned on the bed only if it has to be, as the fit check reads it.
    axes = buildFit(exported.mesh, setup.buildDirection, bed ?? [1e9, 1e9, 1e9]).axes;
  }
  const placement = placeOnBed(mesh, axes, bed);
  const [low, high] = bounds(placedPoints(mesh, placement));
  return {
    mesh, check: checkMesh(mesh), placement,
    sizeMm: [high[0] - low[0], high[1] - low[1], high[2] - low[2]],
    exactVolumeMm3: exported.exactVolumeMm3, tolerance: exported.tolerance,
  };
}

/** A file name from a part's name, in the letters every system and the desktop app accept. */
export function fileStem(name: string): string {
  const stem = name.normalize('NFKD').replace(/\p{M}+/gu, '').replace(/[^a-zA-Z0-9 ._-]+/g, '-')
    .replace(/^[^a-zA-Z0-9]+/, '').slice(0, 80).replace(/[ .-]+$/, '');
  // Windows keeps a few names to itself.
  return !stem || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(stem) ? 'part' : stem;
}
