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

export interface SolveSurface {
  positions: number[];
  triangles: number[];
  displacements: number[];
  von_mises: number[];
  /** Null where the material has no strength to divide by. */
  safety_factor: number[] | null;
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
  summary: {
    max_von_mises_mpa: number; max_von_mises_at: Vector;
    max_displacement_mm: number; max_displacement_at: Vector;
    min_safety_factor: number | null;
    /** The lowest factor is set by the pull or shear between printed layers. */
    safety_across_layers: boolean;
  };
  applied_force_n: Vector;
  reaction_force_n: Vector | null;
  warnings: string[];
  surface: SolveSurface;
  solved_at: string;
  duration_s: number;
  files: { name: string; url: string }[];
}

export type RunStage = 'queued' | 'meshing' | 'solving' | 'reading';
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

/** The service cannot be reached, or what answers there has no solver. */
export class SolverUnreachable extends Error {}

export interface SolverApi {
  status(): Promise<SolverStatus>;
  start(request: SolveRequest): Promise<Run>;
  get(id: string): Promise<Run>;
  cancel(id: string): Promise<Run>;
  /** A link to one of a run's kept files. */
  fileUrl(path: string): string;
}

export function createSolverApi(base: () => string | undefined = solverBaseUrl): SolverApi {
  const call = async <T>(path: string, init?: RequestInit): Promise<T> => {
    const url = base();
    if (!url) throw new SolverUnreachable('No solver service is configured.');
    let response: Response;
    try {
      response = await fetch(`${url}/api/solver${path}`, init);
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
    fileUrl: path => `${base() ?? ''}${path}`,
  };
}
