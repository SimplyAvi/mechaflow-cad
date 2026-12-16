/* Established CAD tools act on what is already selected: a picked edge is a fillet's
 * first edge, and a picked face is where a hole starts. */
import { edgeKey, faceKey } from '../kernel/references';
import type { KernelEdge, KernelFace, KernelSolid } from '../kernel/types';
import type { SolidFeature, Vec3 } from './model';
import { solidTopology, type EdgeInfo } from './topology';

export type Preselection = { type: 'face'; key: string } | { type: 'edge'; edge: EdgeInfo };

/** What to remember of the selected face or edge until the kernel has the part's exact faces.
 * A plain extrusion is drawn from its dimensions, so its names are translated to the kernel's. */
export function preselect(solid: SolidFeature, element: string, extrusionId: string): Preselection | null {
  const { faces, edges } = solidTopology(solid);
  const edge = edges.find(item => item.key === element);
  if (edge) return { type: 'edge', edge };
  if (!faces.some(item => item.key === element)) return null;
  if (solid.kind !== 'profile-extrusion') return { type: 'face', key: element };
  const side = /^face-side-(\d+)$/.exec(element);
  const face = side ? `side:${solid.profile.entities[Number(side[1])].id}` : element.replace('face-', '');
  return { type: 'face', key: faceKey({ featureId: extrusionId, face }) };
}

const corners = (points: Vec3[]) => [0, 1, 2].flatMap(axis => [Math.min(...points.map(point => point[axis])), Math.max(...points.map(point => point[axis]))]);

/** The kernel's edge for a selected one: by name, else by length and the box it fills. */
export function kernelEdge(solid: KernelSolid, selected: EdgeInfo): KernelEdge | undefined {
  const named = solid.edges.find(edge => edge.ref && edgeKey(edge.ref) === selected.key);
  if (named) return named;
  // A curve is drawn as a polyline, so the two agree closely rather than exactly.
  const near = Math.max(0.05, selected.lengthMm * 0.005);
  const box = corners(selected.points);
  return solid.edges.find(edge => edge.ref && Math.abs(edge.lengthMm - selected.lengthMm) <= near
    && corners(Array.from({ length: edge.points.length / 3 }, (_, i) => [edge.points[i * 3], edge.points[i * 3 + 1], edge.points[i * 3 + 2]] as Vec3))
      .every((value, i) => Math.abs(value - box[i]) <= near));
}

export const kernelFace = (solid: KernelSolid, key: string): KernelFace | undefined => solid.faces.find(face => faceKey(face.ref) === key);
