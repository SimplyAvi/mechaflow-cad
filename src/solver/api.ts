/* The part solver's HTTP interface (`backend/mechaflow_api/part_solver`). */

import { getApiBaseUrl } from '../lib/api';

export type Vector = [number, number, number];
export type MeshDensity = 'coarse' | 'medium' | 'fine';
export type Provenance = 'user-stated' | 'inferred' | 'defaulted' | 'estimated';

export interface SolveGeometry {
  brep: string;
  faces: { key: string; center: Vector; area_mm2: number }[];
  volume_mm3: number;
  area_mm2: number;
  bounds: [Vector, Vector];
}
export interface SolveFixture { name: string; face_key: string; face_label: string; provenance: Provenance }
export interface SolveLoad {
  name: string;
  kind: 'force' | 'moment' | 'gravity';
  /** N, N·m or m/s², in the part's own axes. */
  vector: Vector;
  face_key: string | null;
  face_label: string | null;
  provenance: Provenance;
}
/** A 3D-printed part's layers, stacked along `build_direction` in the part's own axes. */
export interface SolvePrinting { process: 'fdm' | 'sla' | 'sls'; build_direction: Vector; infill_percent: number | null }
export interface SolveRequest {
  subject: string;
  geometry: SolveGeometry;
  fixtures: SolveFixture[];
  loads: SolveLoad[];
  material_id: string;
  mesh_density: MeshDensity;
  printing: SolvePrinting | null;
}

export interface SolverTool { name: string; available: boolean; version: string | null; path: string | null; install: string }
export interface SolverStatus { available: boolean; tools: SolverTool[] }

/** What CalculiX computed nearer a held face's edge than the figures are read. It
 * rises as the mesh is refined, so it is not a figure to design to. */
export interface HeldEdge {
  max_von_mises_mpa: number;
  max_von_mises_at: Vector;
  min_safety_factor: number | null;
  safety_across_layers: boolean;
}
/** The same study solved on one mesh. */
/** How much the figures, read away from held edges, may understate what the held
 * face carries. Worked out by statics from the loads, not by CalculiX. */
export interface SupportEstimate {
  warn_above: number;
  /** Null where it could not be estimated, and `note` says why. */
  possibly_optimistic: boolean | null;
  /** How much less the bending moment is one read distance out. Null where the load acts too near for a figure. */
  share: number | null;
  /** Null where the moment does not climb toward the held faces. */
  load_arm_mm: number | null;
  note: string | null;
}
export interface MeshLevel {
  element_size_mm: number;
  elements: number;
  max_von_mises_mpa: number;
  min_safety_factor: number | null;
  held_edge_max_von_mises_mpa: number | null;
  held_edge_min_safety_factor: number | null;
}
/** Whether the reported figure stays put as the mesh is refined. */
export interface Convergence {
  limit: number;
  /** Coarsest first; the last is the mesh the result is from. */
  levels: MeshLevel[];
  change: number | null;
  /** Null where it could not be checked, and `note` says why. */
  converged: boolean | null;
  note: string | null;
}
export interface SolveSurface {
  positions: number[];
  triangles: number[];
  displacements: number[];
  von_mises: number[];
  /** Null where the material has no strength to divide by. */
  safety_factor: number[] | null;
  /** 1 where a vertex is nearer a held edge than the figures are read. */
  near_held_edge: number[];
}
export interface SolveResult {
  kind: 'solver_result';
  analysis: string;
  subject: string;
  solver: string;
  solver_version: string;
  mesher: string;
  mesher_version: string;
  material: {
    id: string; name: string; elastic_modulus_mpa: number; poisson_ratio: number; density_kg_m3: number;
    yield_strength_mpa: number | null; confidence: string; notes: string[];
    /** Set for a 3D-printed part: softer and weaker across its layers. */
    layers: {
      /** The process's short name, such as FDM. */
      process: string; build_direction: Vector; infill_percent: number | null;
      across_modulus_mpa: number; in_layer_strength_mpa: number | null; across_strength_mpa: number | null;
    } | null;
  };
  mesh: { density: MeshDensity; element_size_mm: number; element_type: string; nodes: number; elements: number };
  fixtures: SolveFixture[];
  loads: SolveLoad[];
  /** The stress and safety factor are read `read_distance_mm` or more from the edges
   * of held faces; without a distance they are over the whole part. */
  summary: {
    max_von_mises_mpa: number;
    max_von_mises_at: Vector;
    max_displacement_mm: number;
    max_displacement_at: Vector;
    min_safety_factor: number | null;
    safety_across_layers: boolean;
    min_safety_factor_at: Vector | null;
    read_distance_mm: number | null;
    held_edge: HeldEdge | null;
    held_face: SupportEstimate | null;
  };
  convergence: Convergence;
  applied_force_n: Vector;
  reaction_force_n: Vector | null;
  warnings: string[];
  surface: SolveSurface;
  solved_at: string;
  duration_s: number;
  files: { name: string; url: string }[];
}

export type RunStage = 'queued' | 'meshing' | 'solving' | 'checking' | 'reading';
export interface Run {
  id: string;
  state: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  stage: RunStage;
  elapsed_s: number;
  error: { message: string; detail: string } | null;
  result: SolveResult | null;
}

/** Where the solver service is, when this build was given one. */
export const solverBaseUrl = (): string | undefined =>
  (import.meta.env.VITE_SOLVER_API_URL?.trim() || getApiBaseUrl())?.replace(/\/+$/, '');

/**
 * The token made for this launch, sent only to a service the launcher named: the fallback
 * service is the mock backend, which has no use for it.
 */
export const solverAuthHeaders = (): Record<string, string> => {
  const token = import.meta.env.VITE_SOLVER_API_TOKEN?.trim();
  return token && import.meta.env.VITE_SOLVER_API_URL?.trim() ? { Authorization: `Bearer ${token}` } : {};
};

/** The service cannot be reached, or what answers there has no solver. */
export class SolverUnreachable extends Error {}

export interface SolverApi {
  status(): Promise<SolverStatus>;
  start(request: SolveRequest): Promise<Run>;
  get(id: string): Promise<Run>;
  cancel(id: string): Promise<Run>;
  /** The bytes of one of a run's kept files, fetched with the launch token in a header. */
  file(path: string): Promise<Uint8Array<ArrayBuffer>>;
}

export const withAuth = (init: RequestInit = {}): RequestInit => ({
  ...init,
  headers: { ...(init.headers as Record<string, string> | undefined), ...solverAuthHeaders() },
});

export function createSolverApi(base: () => string | undefined = solverBaseUrl): SolverApi {
  const call = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const url = base();
    if (!url) throw new SolverUnreachable('No solver service is configured.');
    let response: Response;
    try {
      response = await fetch(`${url}/api/solver${path}`, withAuth(init));
    } catch {
      throw new SolverUnreachable(`Nothing answered at ${url}.`);
    }
    if (!response.ok) {
      const detail = await response.json().then((body: { detail?: unknown }) => body.detail, () => undefined);
      if (response.status === 404 && path === '/status') throw new SolverUnreachable(`The service at ${url} has no part solver.`);
      // A request the service refused says why; a validation error lists what it did not accept.
      const reason = typeof detail === 'string' ? detail
        : Array.isArray(detail) ? detail.map((item: { msg?: string }) => item.msg).join(' ') : `The solver service answered ${response.status}.`;
      throw Error(reason);
    }
    return await response.json() as T;
  };
  return {
    status: () => call('/status'),
    start: request => call('/runs', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(request) }),
    get: id => call(`/runs/${encodeURIComponent(id)}`),
    cancel: id => call(`/runs/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    file: async (path) => {
      const url = base();
      if (!url) throw new SolverUnreachable('No solver service is configured.');
      let response: Response;
      try {
        response = await fetch(`${url}${path}`, withAuth());
      } catch {
        throw new SolverUnreachable(`Nothing answered at ${url}.`);
      }
      if (!response.ok) throw Error(`The solver service answered ${response.status} for that file.`);
      return new Uint8Array(await response.arrayBuffer());
    },
  };
}
