import {
  Box3, BufferGeometry, DoubleSide, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh,
  MeshBasicMaterial, Plane, PlaneGeometry, Points, PointsMaterial, Raycaster, Vector3, type Object3D,
} from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { ORIGIN, type SketchFeature } from './documents';
import { planeMatrix, type SketchPlane } from './model';
import type { UV } from './profile';
import { framePoint, frameUv, type SketchFrame } from './sketchFrame';
import type { DrawTool } from './sketchDraft';
import { entityPoints, isConstruction, pointUv, samples } from './sketchGeometry';
import type { DefinitionState } from './sketchSolver';

/** What to draw over the solids. Presentation only; the document keeps the geometry. */
export interface SketchPresentation {
  /** `pick-plane` and `draw` take clicks; `view` only displays. */
  mode: 'view' | 'pick-plane' | 'draw';
  /** Datum planes to show. */
  planes: SketchPlane[];
  /** The datum plane being drawn on, or the one chosen in the tree. */
  activePlane: SketchPlane | null;
  /** Where clicks draw: a datum plane or a face of the solid. */
  drawing: SketchFrame | null;
  sketches: { frame: SketchFrame; sketch: SketchFeature; highlighted: boolean; states: Record<string, DefinitionState> }[];
  /** Elements chosen for a constraint. */
  selection: string[];
  /** A shape being placed, for the rubber-band preview. */
  pending: { tool: DrawTool; anchors: UV[] } | null;
}

export const emptyPresentation: SketchPresentation = { mode: 'view', planes: [], activePlane: null, drawing: null, sketches: [], selection: [], pending: null };

export interface SketchPicks {
  onPlane: (plane: SketchPlane) => void;
  /** A click on the sketch plane, with how far a pick may be from its target. */
  onPoint: (uv: [number, number], tolerance: number) => void;
}

const DATUM_SIZE_MM = 120;
const PICK_PIXELS = 9;
/** Blue can still move, graphite cannot, red contradicts. Over-defined is also dashed. */
const stateColors: Record<DefinitionState, string> = { under: '#1c6dd0', full: '#16202c', over: '#c32a1b' };
const SELECTED = '#d9820b';

const planePoint = (frame: SketchFrame, u: number, v: number, lift = 0): Vector3 => new Vector3(...framePoint(frame, [u, v], lift));

interface Stroke { color: string; width: number; dashed?: boolean; dashMm?: [number, number] }

function stroke(frame: SketchFrame, path: UV[], { color, width, dashed = false, dashMm = [3, 2] }: Stroke): Line2 {
  const geometry = new LineGeometry().setPositions(path.flatMap(([u, v]) => planePoint(frame, u, v, 0.03).toArray()));
  // `transparent` puts strokes and points in the same pass as the datum planes, so render order keeps them on top.
  const material = new LineMaterial({ color, linewidth: width, dashed, dashSize: dashMm[0], gapSize: dashMm[1], depthTest: false, transparent: true });
  const line = new Line2(geometry, material);
  if (dashed) line.computeLineDistances();
  line.renderOrder = 1;
  return line;
}

function markers(frame: SketchFrame, points: UV[], color: string, size: number, order = 3): Points {
  const points3 = new Points(
    new BufferGeometry().setFromPoints(points.map(([u, v]) => planePoint(frame, u, v, 0.03))),
    new PointsMaterial({ color, size, sizeAttenuation: false, depthTest: false, depthWrite: false, transparent: true }),
  );
  points3.renderOrder = order;
  return points3;
}

function release(group: Group): void {
  group.traverse((object: Object3D) => {
    if (object instanceof Mesh || object instanceof LineSegments || object instanceof Points) {
      object.geometry.dispose();
      (object.material as MeshBasicMaterial).dispose();
    }
  });
  group.clear();
}

/** Datum planes and sketch strokes for one scene, with plane and point picking. */
export class SketchScene {
  readonly group = new Group();
  private drawn = new Group();
  private preview = new Group();
  private current: SketchPresentation = emptyPresentation;
  private planes: Mesh[] = [];

  constructor(private picks: SketchPicks) {
    this.group.add(this.drawn, this.preview);
  }

  get mode(): SketchPresentation['mode'] { return this.current.mode; }

  show(presentation: SketchPresentation): void {
    this.clear();
    this.current = presentation;
    for (const name of presentation.planes) this.addPlane(name, name === presentation.activePlane);
    for (const shown of presentation.sketches) this.addSketch(shown);
  }

  private addPlane(name: SketchPlane, active: boolean): void {
    const color = active ? '#c07d12' : '#3f7fbd';
    const drawing = this.current.mode === 'draw';
    const mesh = new Mesh(
      new PlaneGeometry(DATUM_SIZE_MM, DATUM_SIZE_MM),
      // Fainter while drawing, so the state colors of the sketch read true.
      new MeshBasicMaterial({ color, transparent: true, opacity: drawing ? 0.05 : active ? 0.1 : 0.12, side: DoubleSide, depthWrite: false }),
    );
    mesh.applyMatrix4(planeMatrix(name));
    mesh.userData.plane = name;
    mesh.add(new LineSegments(new EdgesGeometry(mesh.geometry), new LineBasicMaterial({ color, transparent: true, opacity: 0.7 })));
    this.planes.push(mesh);
    this.drawn.add(mesh);
  }

  private addSketch({ frame, sketch, highlighted, states }: SketchPresentation['sketches'][number]): void {
    const drawing = this.current.mode === 'draw';
    const chosen = new Set(this.current.selection);
    const stateOf = (id: string): DefinitionState => states[id] ?? 'under';
    for (const entity of sketch.entities) {
      const state = stateOf(entity.id), selected = chosen.has(entity.id);
      // A centerline reads as one by its long dashes, whatever its state.
      const centerline = isConstruction(entity);
      this.drawn.add(stroke(frame, samples(sketch, entity), {
        color: selected || highlighted ? SELECTED : stateColors[state],
        width: selected ? 4.5 : state === 'over' ? 3 : centerline ? 1.5 : 2,
        dashed: centerline || (state === 'over' && !selected),
        dashMm: centerline ? [8, 3] : undefined,
      }));
    }
    // Points matter while sketching; a lone first point has no edge to show it.
    if (!drawing && sketch.entities.length) return;
    const ends = new Set(sketch.entities.flatMap(entityPoints));
    const ids = sketch.entities.length ? sketch.points.map(point => point.id).filter(id => ends.has(id) || chosen.has(id)) : sketch.points.map(point => point.id);
    for (const state of ['under', 'full', 'over'] as const) {
      const at = ids.filter(id => !chosen.has(id) && stateOf(id) === state).map(id => pointUv(sketch, id));
      if (at.length) this.drawn.add(markers(frame, at, stateColors[state], 7));
    }
    const selected = [...chosen].filter(id => id === ORIGIN || sketch.points.some(point => point.id === id)).map(id => pointUv(sketch, id));
    if (selected.length) this.drawn.add(markers(frame, selected, SELECTED, 12));
    // Under the sketch's own points, which may sit on it.
    if (drawing && !chosen.has(ORIGIN)) this.drawn.add(markers(frame, [[0, 0]], '#8a97a6', 11, 2));
  }

  /** Rubber band from the clicks so far to the pointer. */
  hover(ray: Raycaster | null): void {
    release(this.preview);
    const { drawing, pending, mode } = this.current;
    if (mode !== 'draw' || !drawing || !pending?.anchors.length) return;
    for (const anchor of pending.anchors) this.preview.add(markers(drawing, [anchor], '#5d7189', 7));
    const to = ray && this.planeHit(ray);
    if (!to) return;
    const from = pending.anchors[0];
    let path: UV[] = [pending.anchors.at(-1)!, to];
    if (pending.tool === 'rectangle') path = [from, [to[0], from[1]], to, [from[0], to[1]], from];
    if (pending.tool === 'circle') {
      const radius = Math.hypot(to[0] - from[0], to[1] - from[1]);
      path = Array.from({ length: 65 }, (_, i): UV => [from[0] + radius * Math.cos(i * Math.PI / 32), from[1] + radius * Math.sin(i * Math.PI / 32)]);
    }
    this.preview.add(stroke(drawing, path, { color: '#5d7189', width: 1.5, dashed: true }));
  }

  /** Everything shown, for camera framing. */
  get bounds(): Box3 {
    this.group.updateWorldMatrix(true, true);
    return new Box3().setFromObject(this.drawn);
  }

  private planeHit(ray: Raycaster): [number, number] | null {
    const frame = this.current.drawing!;
    const normal = new Vector3(...frame.n);
    const point = ray.ray.intersectPlane(new Plane(normal, -normal.dot(new Vector3(...frame.origin))), new Vector3());
    return point && frameUv(frame, point.toArray());
  }

  /** The datum plane under the pointer while one is being chosen. */
  planeAt(ray: Raycaster): SketchPlane | null {
    this.group.updateMatrixWorld(true);
    const hit = ray.intersectObjects(this.planes, false)[0];
    return hit ? hit.object.userData.plane as SketchPlane : null;
  }

  /** Returns true when the click belonged to the sketch, so no solid is selected. */
  pick(ray: Raycaster, millimetresPerPixel: number): boolean {
    const { mode, drawing } = this.current;
    if (mode === 'pick-plane') {
      const plane = this.planeAt(ray);
      if (plane) this.picks.onPlane(plane);
      return true;
    }
    if (mode !== 'draw' || !drawing) return false;
    const uv = this.planeHit(ray);
    if (uv) this.picks.onPoint(uv, PICK_PIXELS * millimetresPerPixel);
    return true;
  }

  clear(): void {
    release(this.drawn);
    release(this.preview);
    this.planes = [];
    this.current = emptyPresentation;
  }
}
