import {
  Box3, BufferGeometry, DoubleSide, EdgesGeometry, Group, Line, LineBasicMaterial, LineSegments, Mesh,
  MeshBasicMaterial, Plane, PlaneGeometry, Points, PointsMaterial, Raycaster, Vector3,
} from 'three';
import type { SketchFeature } from './documents';
import { planeFrames, planeMatrix, type SketchPlane } from './model';
import { SKETCH_SNAP_MM } from './sketchDraft';

/** What to draw over the solids. Presentation only; the document keeps the geometry. */
export interface SketchPresentation {
  /** `pick-plane` and `draw` take clicks; `view` only displays. */
  mode: 'view' | 'pick-plane' | 'draw';
  /** Drawing with no tool active: clicks place nothing. */
  idle?: boolean;
  /** Datum planes to show. */
  planes: SketchPlane[];
  /** The plane being drawn on, or the one chosen in the tree. */
  activePlane: SketchPlane | null;
  sketches: { plane: SketchPlane; sketch: SketchFeature; highlighted: boolean }[];
}

export const emptyPresentation: SketchPresentation = { mode: 'view', planes: [], activePlane: null, sketches: [] };

export interface SketchPicks {
  onPlane: (plane: SketchPlane) => void;
  onPoint: (uv: [number, number]) => void;
}

const DATUM_SIZE_MM = 120;
const CLOSE_PIXELS = 9;

export function planePoint(plane: SketchPlane, u: number, v: number, lift = 0): Vector3 {
  const frame = planeFrames[plane];
  return new Vector3(...frame.u).multiplyScalar(u)
    .addScaledVector(new Vector3(...frame.v), v)
    .addScaledVector(new Vector3(...frame.n), lift);
}

/** Datum planes and sketch strokes for one scene, with plane and point picking. */
export class SketchScene {
  readonly group = new Group();
  private current: SketchPresentation = emptyPresentation;
  private planes: Mesh[] = [];

  constructor(private picks: SketchPicks) {}

  get mode(): SketchPresentation['mode'] { return this.current.mode; }

  show(presentation: SketchPresentation): void {
    this.clear();
    this.current = presentation;
    for (const name of presentation.planes) this.addPlane(name, name === presentation.activePlane);
    for (const { plane, sketch, highlighted } of presentation.sketches) this.addSketch(plane, sketch, highlighted);
  }

  private addPlane(name: SketchPlane, active: boolean): void {
    const color = active ? '#c07d12' : '#3f7fbd';
    const mesh = new Mesh(
      new PlaneGeometry(DATUM_SIZE_MM, DATUM_SIZE_MM),
      new MeshBasicMaterial({ color, transparent: true, opacity: active ? 0.1 : 0.12, side: DoubleSide, depthWrite: false }),
    );
    mesh.applyMatrix4(planeMatrix(name));
    mesh.userData.plane = name;
    mesh.add(new LineSegments(new EdgesGeometry(mesh.geometry), new LineBasicMaterial({ color, transparent: true, opacity: 0.7 })));
    this.planes.push(mesh);
    this.group.add(mesh);
  }

  private addSketch(plane: SketchPlane, sketch: SketchFeature, highlighted: boolean): void {
    const color = highlighted ? '#a65d09' : '#174f8a';
    const lookup = new Map(sketch.points.map(point => [point.id, point.uv]));
    const world = (u: number, v: number) => planePoint(plane, u, v, 0.03);
    for (const edge of sketch.entities) {
      const a = lookup.get(edge.start)!, b = lookup.get(edge.end)!;
      const points = [world(...a)];
      if (edge.kind === 'arc') {
        const center = lookup.get(edge.center)!;
        const radius = Math.hypot(a[0] - center[0], a[1] - center[1]);
        const start = Math.atan2(a[1] - center[1], a[0] - center[0]);
        let sweep = (Math.atan2(b[1] - center[1], b[0] - center[0]) - start + Math.PI * 2) % (Math.PI * 2);
        if (edge.clockwise) sweep -= Math.PI * 2;
        for (let i = 1; i < 64; i++) points.push(world(center[0] + radius * Math.cos(start + sweep * i / 64), center[1] + radius * Math.sin(start + sweep * i / 64)));
      }
      points.push(world(...b));
      // Sorted with the transparent datum planes and drawn after them, or they would paint over the strokes.
      const stroke = new Line(new BufferGeometry().setFromPoints(points), new LineBasicMaterial({ color, depthTest: false, transparent: true }));
      stroke.renderOrder = 1;
      this.group.add(stroke);
    }
    // Endpoint markers while drawing; a single first point has no edge to show it.
    const ends = [...new Set(sketch.entities.flatMap(edge => [edge.start, edge.end]))];
    const marked = sketch.entities.length ? ends : sketch.points.map(point => point.id);
    if ((this.current.mode === 'draw' || !sketch.entities.length) && marked.length) {
      const markers = new Points(
        new BufferGeometry().setFromPoints(marked.map(id => world(...lookup.get(id)!))),
        new PointsMaterial({ color, size: 8, sizeAttenuation: false, depthTest: false, depthWrite: false, transparent: true }),
      );
      markers.renderOrder = 2;
      this.group.add(markers);
    }
  }

  /** Everything shown, for camera framing. */
  get bounds(): Box3 {
    this.group.updateWorldMatrix(true, true);
    return new Box3().setFromObject(this.group);
  }

  /** Returns true when the click belonged to the sketch, so no solid is selected. */
  pick(ray: Raycaster, millimetresPerPixel: number): boolean {
    const { mode, activePlane, sketches } = this.current;
    if (mode === 'pick-plane') {
      this.group.updateMatrixWorld(true);
      const hit = ray.intersectObjects(this.planes, false)[0];
      if (hit) this.picks.onPlane(hit.object.userData.plane as SketchPlane);
      return true;
    }
    if (mode !== 'draw' || !activePlane) return false;
    const frame = planeFrames[activePlane];
    const point = ray.ray.intersectPlane(new Plane(new Vector3(...frame.n), 0), new Vector3());
    if (!point) return true;
    const uv: [number, number] = [point.dot(new Vector3(...frame.u)), point.dot(new Vector3(...frame.v))];
    const draft = sketches.find(item => item.plane === activePlane)?.sketch;
    const first = draft && draft.entities.length ? draft.points[0].uv : null;
    if (first && Math.hypot(uv[0] - first[0], uv[1] - first[1]) <= CLOSE_PIXELS * millimetresPerPixel) this.picks.onPoint([...first]);
    else this.picks.onPoint(uv.map(value => Math.round(value / SKETCH_SNAP_MM) * SKETCH_SNAP_MM + 0) as [number, number]);
    return true;
  }

  clear(): void {
    this.group.traverse(object => {
      if (object instanceof Mesh || object instanceof Line || object instanceof Points) {
        object.geometry.dispose();
        (object.material as MeshBasicMaterial).dispose();
      }
    });
    this.group.clear();
    this.planes = [];
    this.current = emptyPresentation;
  }
}
