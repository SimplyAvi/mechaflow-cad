import { BufferAttribute, BufferGeometry, DoubleSide, Group, Line, LineBasicMaterial, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Points, PointsMaterial, Vector3, type Material, type Raycaster } from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { edgeKey, faceAxes, faceKey } from '../kernel/references';
import type { KernelSolid } from '../kernel/types';
import type { EdgeReference, FaceReference } from './documents';
import { DATUM_SIZE_MM, squareMatrix, type PlaneFrame, type Vec3 } from './model';
import { framePoint } from './planes';

/** Faces and edges to mark, by their reference keys. */
export interface Highlight {
  faces: string[];
  edges: string[];
  /** Edges a change would make, as polylines, shown before it is confirmed. */
  preview?: readonly (readonly Vec3[])[];
  /** Outline of the hole being placed. */
  circle?: { center: Vec3; normal: Vec3; radius: number };
  /** Outlines of the copies or the thread being previewed. */
  loops?: Vec3[][];
  /** The points a plane is being put through. */
  marks?: Vec3[];
  /** The plane being placed. */
  plane?: PlaneFrame;
}
export const noHighlight: Highlight = { faces: [], edges: [] };
export type Pick = { kind: 'face'; face: FaceReference; point: Vec3 } | { kind: 'edge'; edge: EdgeReference };
/** What a click chooses; with both, an edge near the pointer is taken before the face under it. */
export type PickKind = 'face' | 'edge' | 'face-or-edge';

const MARK = '#e8890c';
/** The blue of a proposal: shown, not built yet. */
const PREVIEW = '#1459a6';
const PICK_PIXELS = 7;

/** Highlights and picking on the one exact solid whose faces or edges are being chosen. */
export class TopologyScene {
  readonly group = new Group();
  private solid: KernelSolid | null = null;
  private targets: Line[] = [];
  private wide: LineMaterial[] = [];

  show(solid: KernelSolid | null, highlight: Highlight): void {
    this.clear();
    this.solid = solid;
    if (highlight.plane) this.plane(highlight.plane);
    for (const loop of highlight.loops ?? []) {
      this.line(loop.slice(1).flatMap((point, i) => [...loop[i], ...point]), MARK, 2);
    }
    if (highlight.marks?.length) {
      const dots = new Points(new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(highlight.marks.flat()), 3)),
        new PointsMaterial({ color: MARK, size: 12, sizeAttenuation: false, depthTest: false, transparent: true }));
      dots.renderOrder = 3;
      this.group.add(dots);
    }
    if (highlight.preview?.length) {
      const segments = highlight.preview.flatMap(path => path.slice(1).flatMap((point, i) => [...path[i], ...point]));
      if (segments.length) this.line(segments, PREVIEW, 1.75);
    }
    if (!solid) return;
    const positions = new BufferAttribute(solid.positions, 3), normals = new BufferAttribute(solid.normals, 3);
    for (const face of solid.faces) {
      if (!highlight.faces.includes(faceKey(face.ref))) continue;
      const geometry = new BufferGeometry().setAttribute('position', positions);
      geometry.setIndex(new BufferAttribute(solid.indices.slice(face.triangleStart * 3, (face.triangleStart + face.triangleCount) * 3), 1));
      // Opaque, like a selected solid: a tint over blue reads as brown.
      geometry.setAttribute('normal', normals);
      this.group.add(new Mesh(geometry, new MeshStandardMaterial({ color: '#e09a2b', roughness: 0.5, metalness: 0.15, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })));
    }
    if (highlight.circle) {
      const { center, normal, radius } = highlight.circle;
      const { u, v } = faceAxes(normal);
      const at = (step: number) => center.map((value, i) => value + radius * (u[i] * Math.cos(step / 48 * Math.PI) + v[i] * Math.sin(step / 48 * Math.PI)));
      const ring: number[] = [];
      for (let step = 0; step < 96; step++) ring.push(...at(step), ...at(step + 1));
      // The centre mark.
      for (const axis of [u, v]) ring.push(...center.map((value, i) => value - axis[i] * radius * 0.25), ...center.map((value, i) => value + axis[i] * radius * 0.25));
      this.line(ring, '#17202b', 2);
    }
    for (const edge of solid.edges) {
      const target = new Line(new BufferGeometry().setAttribute('position', new BufferAttribute(edge.points, 3)), new LineBasicMaterial({ visible: false }));
      target.userData.edge = edge.ref;
      this.targets.push(target);
      this.group.add(target);
      if (!edge.ref || !highlight.edges.includes(edgeKey(edge.ref))) continue;
      const segments: number[] = [];
      for (let i = 3; i < edge.points.length; i += 3) segments.push(...edge.points.subarray(i - 3, i + 3));
      this.line(segments, MARK, 4);
    }
  }

  /** A translucent square, the size the datum planes are drawn. */
  private plane(frame: PlaneFrame): void {
    const geometry = new PlaneGeometry(DATUM_SIZE_MM, DATUM_SIZE_MM);
    const mesh = new Mesh(geometry, new MeshBasicMaterial({ color: '#e09a2b', transparent: true, opacity: 0.2, side: DoubleSide, depthWrite: false }));
    mesh.applyMatrix4(squareMatrix(frame));
    const half = DATUM_SIZE_MM / 2, [x, y] = frame.at ?? [0, 0];
    this.line([[-half, -half], [half, -half], [half, half], [-half, half]].flatMap(([a, b], i, all) => {
      const [c, d] = all[(i + 1) % 4];
      return [...framePoint(frame, x + a, y + b), ...framePoint(frame, x + c, y + d)];
    }), '#b4610a', 1.5);
    this.group.add(mesh);
  }

  /** Constant width on screen, and visible through the solid, so a hidden edge can be checked. */
  private line(segments: number[], color: string, width: number): void {
    const material = new LineMaterial({ color, linewidth: width, depthTest: false, transparent: true });
    this.wide.push(material);
    const line = new LineSegments2(new LineSegmentsGeometry().setPositions(segments), material);
    line.renderOrder = 2;
    this.group.add(line);
  }

  setResolution(width: number, height: number): void {
    for (const material of this.wide) material.resolution.set(width, height);
  }

  /** The face or edge under the ray. Edges behind the visible surface are not offered. */
  pick(ray: Raycaster, surface: Mesh | null, kind: PickKind, millimetresPerPixel: number): Pick | null {
    if (!this.solid || !surface) return null;
    const front = ray.intersectObject(surface, false)[0];
    if (kind !== 'face') {
      const tolerance = PICK_PIXELS * millimetresPerPixel;
      ray.params.Line = { threshold: tolerance };
      this.group.updateMatrixWorld(true);
      const nearRay = new Vector3();
      const hit = ray.intersectObjects(this.targets, false)
        .filter(item => !front || item.distance <= front.distance + tolerance)
        .map(item => ({ edge: item.object.userData.edge as EdgeReference, off: ray.ray.closestPointToPoint(item.point, nearRay).distanceTo(item.point) }))
        .sort((a, b) => a.off - b.off)[0];
      if (hit?.edge) return { kind: 'edge', edge: hit.edge };
      if (kind === 'edge') return null;
    }
    const triangle = front?.faceIndex;
    if (triangle === undefined || triangle === null) return null;
    const face = this.solid.faces.find(item => triangle >= item.triangleStart && triangle < item.triangleStart + item.triangleCount);
    return face ? { kind: 'face', face: face.ref, point: front.point.toArray() as Vec3 } : null;
  }

  clear(): void {
    this.group.traverse(object => {
      if (object instanceof Mesh || object instanceof Line || object instanceof Points) {
        object.geometry.dispose();
        (object.material as Material).dispose();
      }
    });
    this.group.clear();
    this.targets = [];
    this.wide = [];
    this.solid = null;
  }
}
