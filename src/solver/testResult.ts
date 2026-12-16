/* A small solver result for tests of what is shown. */
import type { SolveResult } from './api';

export const solverResult = (): SolveResult => ({
  kind: 'solver_result',
  analysis: 'Linear static',
  subject: 'Bar',
  solver: 'CalculiX',
  solver_version: '2.21',
  mesher: 'Gmsh',
  mesher_version: '4.12.1',
  material: {
    id: 'mat-aluminum-6061-t6', name: 'Aluminum 6061-T6', elastic_modulus_mpa: 68900, poisson_ratio: 0.33,
    density_kg_m3: 2700, yield_strength_mpa: 276, confidence: 'estimated_from_heuristic', notes: [], layers: null,
  },
  mesh: { density: 'medium', element_size_mm: 4, element_type: '10-node tetrahedron (C3D10)', nodes: 1200, elements: 600 },
  fixtures: [{ name: 'Held', face_key: 'left', face_label: 'Left face', provenance: 'user-stated' }],
  loads: [{ name: 'Push', kind: 'force', vector: [0, 0, -12], face_key: 'top', face_label: 'Top face', provenance: 'estimated' }],
  summary: {
    max_von_mises_mpa: 200, max_von_mises_at: [100, 0, 0],
    max_displacement_mm: 1, max_displacement_at: [100, 0, 0], min_safety_factor: 1.38, safety_across_layers: false,
    min_safety_factor_at: [100, 0, 0], read_distance_mm: 4.69,
    held_face: { warn_above: 0.1, possibly_optimistic: false, share: 0.047, load_arm_mm: 100, note: null },
    held_edge: { max_von_mises_mpa: 310, max_von_mises_at: [0, 0, 0], min_safety_factor: 0.89, safety_across_layers: false },
  },
  convergence: {
    limit: 0.05, change: 0.012, converged: true, note: null,
    levels: [[300, 1.4, 1.1], [500, 1.39, 0.99], [600, 1.38, 0.89]].map(([elements, safety, edge]) => ({
      element_size_mm: 4, elements, max_von_mises_mpa: 276 / safety, min_safety_factor: safety,
      held_edge_max_von_mises_mpa: 276 / edge, held_edge_min_safety_factor: edge,
    })),
  },
  applied_force_n: [0, 0, -12],
  reaction_force_n: [0, 0, 12],
  warnings: [],
  surface: { positions: [0, 0, 0, 100, 0, 0, 0, 20, 0], triangles: [0, 1, 2], displacements: [0, 0, 0, 0, 0, -0.5, 0, 0, -1], von_mises: [0, 100, 200], safety_factor: [1e6, 2.76, 1.38], near_held_edge: [1, 0, 0] },
  solved_at: '2026-12-16T10:00:00+00:00',
  duration_s: 1.2,
  files: [{ name: 'study.inp', url: '/api/solver/runs/abc/files/study.inp' }],
});

/** The same result for a part printed with its layers across the bar. */
export function printedResult(): SolveResult {
  const result = solverResult();
  result.material = {
    ...result.material, id: 'mat-petg-generic', name: 'Generic PETG printed polymer', elastic_modulus_mpa: 2100, yield_strength_mpa: 40,
    layers: { process: 'FDM', build_direction: [1, 0, 0], infill_percent: 20, across_modulus_mpa: 1785, in_layer_strength_mpa: 40, across_strength_mpa: 24 },
  };
  result.summary = { ...result.summary, min_safety_factor: 0.8, safety_across_layers: true };
  return result;
}
