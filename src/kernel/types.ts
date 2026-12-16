/* What crosses the worker boundary. Plain data only: the renderer never holds a
 * kernel shape, and the kernel never sees React state. Lengths are millimetres. */
import type { DrawingGeometry } from '../drawing/geometry';
import type { DatumPlane, EdgeReference, FaceReference, PartDocument, PartFeature } from '../precision/documents';
import type { Vec3 } from '../precision/model';

/** The part of a document that determines its solid. */
export interface KernelPart {
  datumPlanes: DatumPlane[];
  features: PartFeature[];
}
export const kernelPart = ({ datumPlanes, features }: PartDocument | KernelPart): KernelPart => ({ datumPlanes, features });

export interface KernelFace {
  ref: FaceReference;
  surface: string;
  /** Surface centroid. */
  center: Vec3;
  /** Outward unit normal of a planar face; null for curved faces. */
  normal: Vec3 | null;
  areaMm2: number;
  /** This face's run of triangles in `indices`. */
  triangleStart: number;
  triangleCount: number;
}
export interface KernelEdge {
  /** Null for a seam, which belongs to one face and cannot be referenced. */
  ref: EdgeReference | null;
  /** XYZ triples along the edge. */
  points: Float32Array;
  midpoint: Vec3;
  lengthMm: number;
}
export interface KernelSolid {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  faces: KernelFace[];
  edges: KernelEdge[];
  volumeMm3: number;
  areaMm2: number;
  bounds: [Vec3, Vec3];
}
export interface KernelEvaluation {
  /** The solid after every feature that rebuilt; null if not even the base did. */
  solid: KernelSolid | null;
  /** The first feature that could not be rebuilt. Later features were not applied. */
  failure: { featureId: string; message: string } | null;
  /** The solid as exact BREP text, only when asked for, for a solver to mesh. */
  brep?: string;
  /** The solid as STEP, only when asked for, for a shop's quote packet. */
  step?: string;
  /** Projected views and surfaces, only when asked for, for a 2D drawing. */
  drawing?: DrawingGeometry;
}

/** How far a mesh's flat triangles may sit from the curved surface they stand for. */
export interface MeshTolerance { linearMm: number; angularRad: number }
export interface EvaluateOptions {
  /** Also return the solid as BREP text. */
  brep?: boolean;
  /** Also return its projected views and surfaces. */
  drawing?: boolean;
  /** Also return the solid as STEP text. */
  step?: boolean;
  /** Mesh to these limits instead of the display's. */
  tolerance?: MeshTolerance;
}

export type KernelRequest = ({ id: number; part: KernelPart } & EvaluateOptions) | { id: number; part: null };
export type KernelResponse =
  | { id: number; ok: true; evaluation: KernelEvaluation | null; loadMs: number; evaluateMs: number }
  | { id: number; ok: false; message: string };
