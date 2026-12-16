/* A part's exact solid as the solver takes it: BREP text, and where each named
 * face is, so it can be found again in the mesh. */

import { faceKey } from '../kernel/references';
import type { KernelEvaluation } from '../kernel/types';
import type { SolveGeometry } from './api';

export function solveGeometry({ solid, failure, brep }: KernelEvaluation, faceKeys: readonly string[]): SolveGeometry {
  if (failure || !solid || !brep) throw Error(failure ? `The part does not rebuild: ${failure.message}` : 'The part has no exact solid to analyze.');
  const faces = faceKeys.map(key => {
    const face = solid.faces.find(item => faceKey(item.ref) === key);
    if (!face) throw Error('A face this study names is no longer on the part.');
    return { key, center: [...face.center] as SolveGeometry['faces'][number]['center'], area_mm2: face.areaMm2 };
  });
  return { brep, faces, volume_mm3: solid.volumeMm3, area_mm2: solid.areaMm2, bounds: [[...solid.bounds[0]], [...solid.bounds[1]]] };
}
