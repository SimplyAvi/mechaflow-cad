/* What crosses the worker boundary. Plain data only: the renderer never holds a
 * kernel shape, and the kernel never sees React state. Lengths are millimetres. */
import type { DrawingGeometry } from '../drawing/geometry';
import type { DatumPlane, EdgeReference, FaceReference, PartDocument, PartFeature } from '../precision/documents';
import type { PlaneFrame, Vec3 } from '../precision/model';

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
  /** The axis of a cylindrical face; null for any other. */
  cylinder: KernelCylinder | null;
  /** This face's run of triangles in `indices`. */
  triangleStart: number;
  triangleCount: number;
}
export interface KernelCylinder {
  /** A point on the axis, and the unit direction `fromMm` and `toMm` are measured along from it. */
  point: Vec3;
  direction: Vec3;
  radiusMm: number;
  fromMm: number;
  toMm: number;
  /** A hole's wall, rather than a shaft's surface. */
  internal: boolean;
}
/** A stretch along an axis. */
export interface Span { fromMm: number; toMm: number }
/** A keyway, ring groove or bearing seat that was cut, with the round surface it is in. */
export interface KernelSeat {
  featureId: string;
  diameterMm: number;
  /** Where that surface is, from the end the cut is measured from: one stretch, or more where it is interrupted.
   * A keyway's is of the finished solid, a groove's of the solid it was cut in. */
  material: Span[];
  /** In a bore rather than on a shaft. */
  internal: boolean;
  /** A face of the finished solid to show it by: its floor, or the round face it is in where the floor is gone. */
  faceKey: string;
  /** How much of a bearing's width its bore or journal still goes all the way round it, from the shoulder out, in the
   * finished solid. */
  bearsMm?: number;
  /** A bearing seat's shoulder in the finished solid: what stops the bearing, whether it goes all the way round,
   * and for one in a bore how much unbroken material is behind it. */
  shoulder?: { diameterMm: number; behindMm: number | null; whole: boolean };
}
/** A corner of the solid, where three or more faces meet. */
export interface KernelCorner { faces: FaceReference[]; index: number; point: Vec3 }
/** A cosmetic thread to draw: along `direction` from `start` for `lengthMm`, on a surface of `radiusMm`. */
export interface KernelThread {
  featureId: string;
  start: Vec3;
  direction: Vec3;
  lengthMm: number;
  radiusMm: number;
  majorMm: number;
  pitchMm: number;
  internal: boolean;
}
/** The round face a radial seal groove was cut in, which its squeeze and stretch are judged against. */
export interface KernelGroove { featureId: string; diameterMm: number; internal: boolean }
/** A seal groove, on any face, whose walls or floor a later feature cut into, or that one filled. */
export interface KernelBrokenGroove { featureId: string; brokenBy: string }
export interface KernelEdge {
  /** Null for a seam, which belongs to one face and cannot be referenced. */
  ref: EdgeReference | null;
  /** XYZ triples along the edge. */
  points: Float32Array;
  midpoint: Vec3;
  lengthMm: number;
  /** Direction into material for each adjacent planar face. */
  materialSides?: { face: FaceReference; inward: Vec3 }[];
}
export interface KernelSolid {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  faces: KernelFace[];
  edges: KernelEdge[];
  corners: KernelCorner[];
  threads: KernelThread[];
  /** The keyways and ring grooves cut into it. Absent from a solid kept from before there were any. */
  seats?: KernelSeat[];
  /** Every radial seal groove that was cut. */
  grooves: KernelGroove[];
  brokenGrooves: KernelBrokenGroove[];
  volumeMm3: number;
  areaMm2: number;
  bounds: [Vec3, Vec3];
}
export interface KernelEvaluation {
  /** The solid after every feature that rebuilt; null if not even the base did. */
  solid: KernelSolid | null;
  /** The first feature that could not be rebuilt. Later features were not applied. */
  failure: { featureId: string; message: string } | null;
  /** Where each plane feature and each sketch on a face sits, by its id. */
  planes: Record<string, PlaneFrame>;
  /** Where each hole dimensioned from an edge was built on its face, by its id. */
  holes: Record<string, [number, number]>;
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
  /** Mesh to these limits instead of the display's, for a print file: the solid carries its triangles, volume, area and
   * bounds, with no faces, edges or corners. */
  tolerance?: MeshTolerance;
}


/** One placed part of an assembly, for the kernel to build where it stands. */
export interface AssemblyComponent {
  id: string;
  name: string;
  /** Components of the same part share one build. */
  partKey: string;
  part: KernelPart;
  /** Where it stands in the world: a rigid 3x4 row-major matrix, in millimetres. */
  placement: number[];
}
/** One cable run as the kernel is asked about it: a polyline in the world, drawn as a round bundle. */
export interface WireRun {
  key: string;
  /** The bundle's diameter. */
  diameterMm: number;
  points: Vec3[];
}
export interface AssemblyOptions {
  /** Look for solids that share volume. */
  overlaps?: boolean;
  /** Also test each run's bundle against every component, segment by segment. */
  wires?: WireRun[];
  /** Also write the whole assembly as one STEP file with this name, parts in place. */
  step?: { name: string };
}
/** Two components whose solids share volume. The mesh is of the shared region, in the world. */
export interface Overlap {
  a: string;
  b: string;
  volumeMm3: number;
  positions: Float32Array;
  indices: Uint32Array;
  bounds: [Vec3, Vec3];
}
/** A segment of a cable run whose bundle shares material with a component. The mesh is of what they share, in the world. */
export interface WireHit {
  run: string;
  /** The segment runs from point `segment` to the next. */
  segment: number;
  component: string;
  volumeMm3: number;
  /** Where the bundle's centre line is inside the component, as distances from the segment's start: one pair per wall crossed. */
  spansMm: [number, number][];
  bounds: [Vec3, Vec3];
  positions: Float32Array;
  indices: Uint32Array;
}
export interface AssemblyEvaluation {
  /** The components that were built, and so are in the answer. */
  built: string[];
  /** Components that could not be built, and why. They are in no answer. */
  failed: { id: string; message: string }[];
  /** Pairs whose boundaries were compared. */
  pairs: number;
  overlaps: Overlap[];
  /** Pairs the kernel could not compare. */
  unjudged: { a: string; b: string; message: string }[];
  /** Where cable bundles meet material, when runs were given. */
  wireHits?: WireHit[];
  /** Bundle segments the kernel could not compare with a component. */
  wireUnjudged?: { run: string; segment: number; component: string; message: string }[];
  step?: string;
}

export type KernelRequest =
  | ({ id: number; part: KernelPart } & EvaluateOptions)
  | { id: number; part: null }
  | { id: number; assembly: AssemblyComponent[]; options: AssemblyOptions };
export type KernelResponse =
  | { id: number; ok: true; evaluation: KernelEvaluation | null; loadMs: number; evaluateMs: number }
  | { id: number; ok: true; assembly: AssemblyEvaluation; loadMs: number; evaluateMs: number }
  | { id: number; ok: false; message: string };
