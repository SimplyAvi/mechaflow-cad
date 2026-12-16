import {
  Box3, BufferGeometry, DoubleSide, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh,
  MeshBasicMaterial, Plane, PlaneGeometry, Points, PointsMaterial, Raycaster, Vector3, type Object3D,
} from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { ORIGIN, type SketchFeature } from './documents';
import { planeFrames, planeMatrix, type SketchPlane } from './model';
import type { UV } from './profile';
import type { DrawTool } from './sketchDraft';
import { entityPoints, pointUv, samples } from './sketchGeometry';
import type { DefinitionState } from './sketchSolver';

/** What to draw over the solids. Presentation only; the document keeps the geometry. */
export interface SketchPresentation {
  /** `pick-plane` and `draw` take clicks; `view` only displays. */
  mode: 'view' | 'pick-plane' | 'draw';
  /** Datum planes to show. */
  planes: SketchPlane[];
  /** The plane being drawn on, or the one chosen in the tree. */
  activePlane: SketchPlane | null;
  sketches: { plane: SketchPlane; sketch: SketchFeature; highlighted: boolean; states: Record<string, DefinitionState> }[];
  /** Elements chosen for a constraint. */
  selection: string[];
  /** A shape being placed, for the rubber-band preview. */
  pending: { tool: DrawTool; anchors: UV[] } | null;
}

export const emptyPresentation: SketchPresentation = { mode: 'view', planes: [], activePlane: null, sketches: [], selection: [], pending: null };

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

export function planePoint(plane: SketchPlane, u: number, v: number, lift = 0): Vector3 {
  const frame = planeFrames[plane];
  return new Vector3(...frame.u).multiplyScalar(u)
    .addScaledVector(new Vector3(...frame.v), v)
    .addScaledVector(new Vector3(...frame.n), lift);
}

interface Stroke { color: string; width: number; dashed?: boolean }

function stroke(plane: SketchPlane, path: UV[], { color, width, dashed = false }: Stroke): Line2 {
  const geometry = new LineGeometry().setPositions(path.flatMap(([u, v]) => planePoint(plane, u, v, 0.03).toArray()));
  // `transparent` puts strokes and points in the same pass as the datum planes, so render order keeps them on top.
  const material = new LineMaterial({ color, linewidth: width, dashed, dashSize: 3, gapSize: 2, depthTest: false, transparent: true });
  const line = new Line2(geometry, material);
  if (dashed) line.computeLineDistances();
  line.renderOrder = 1;
  return line;
}

function markers(plane: SketchPlane, points: UV[], color: string, size: number, order = 3): Points {
  const points3 = new Points(
    new BufferGeometry().setFromPoints(points.map(([u, v]) => planePoint(plane, u, v, 0.03))),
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

  private addSketch({ plane, sketch, highlighted, states }: SketchPresentation['sketches'][number]): void {
    const drawing = this.current.mode === 'draw';
    const chosen = new Set(this.current.selection);
    const stateOf = (id: string): DefinitionState => states[id] ?? 'under';
    for (const entity of sketch.entities) {
      const state = stateOf(entity.id), selected = chosen.has(entity.id);
      this.drawn.add(stroke(plane, samples(sketch, entity), {
        color: selected || highlighted ? SELECTED : stateColors[state],
        width: selected ? 4.5 : state === 'over' ? 3 : 2,
        dashed: state === 'over' && !selected,
      }));
    }
    // Points matter while sketching; a lone first point has no edge to show it.
    if (!drawing && sketch.entities.length) return;
    const ends = new Set(sketch.entities.flatMap(entityPoints));
    const ids = sketch.entities.length ? sketch.points.map(point => point.id).filter(id => ends.has(id) || chosen.has(id)) : sketch.points.map(point => point.id);
    for (const state of ['under', 'full', 'over'] as const) {
      const at = ids.filter(id => !chosen.has(id) && stateOf(id) === state).map(id => pointUv(sketch, id));
      if (at.length) this.drawn.add(markers(plane, at, stateColors[state], 7));
    }
    const selected = [...chosen].filter(id => id === ORIGIN || sketch.points.some(point => point.id === id)).map(id => pointUv(sketch, id));
    if (selected.length) this.drawn.add(markers(plane, selected, SELECTED, 12));
    // Under the sketch's own points, which may sit on it.
    if (drawing && !chosen.has(ORIGIN)) this.drawn.add(markers(plane, [[0, 0]], '#8a97a6', 11, 2));
  }

  /** Rubber band from the clicks so far to the pointer. */
  hover(ray: Raycaster | null): void {
    release(this.preview);
    const { activePlane, pending, mode } = this.current;
    if (mode !== 'draw' || !activePlane || !pending?.anchors.length) return;
    for (const anchor of pending.anchors) this.preview.add(markers(activePlane, [anchor], '#5d7189', 7));
    const to = ray && this.planeHit(ray);
    if (!to) return;
    const from = pending.anchors[0];
    let path: UV[] = [pending.anchors.at(-1)!, to];
    if (pending.tool === 'rectangle') path = [from, [to[0], from[1]], to, [from[0], to[1]], from];
    if (pending.tool === 'circle') {
      const radius = Math.hypot(to[0] - from[0], to[1] - from[1]);
      path = Array.from({ length: 65 }, (_, i): UV => [from[0] + radius * Math.cos(i * Math.PI / 32), from[1] + radius * Math.sin(i * Math.PI / 32)]);
    }
    this.preview.add(stroke(activePlane, path, { color: '#5d7189', width: 1.5, dashed: true }));
  }

  /** Everything shown, for camera framing. */
  get bounds(): Box3 {
    this.group.updateWorldMatrix(true, true);
    return new Box3().setFromObject(this.drawn);
  }

  private planeHit(ray: Raycaster): [number, number] | null {
    const frame = planeFrames[this.current.activePlane!];
    const point = ray.ray.intersectPlane(new Plane(new Vector3(...frame.n), 0), new Vector3());
    return point && [point.dot(new Vector3(...frame.u)), point.dot(new Vector3(...frame.v))];
  }

  /** Returns true when the click belonged to the sketch, so no solid is selected. */
  pick(ray: Raycaster, millimetresPerPixel: number): boolean {
    const { mode, activePlane } = this.current;
    if (mode === 'pick-plane') {
      this.group.updateMatrixWorld(true);
      const hit = ray.intersectObjects(this.planes, false)[0];
      if (hit) this.picks.onPlane(hit.object.userData.plane as SketchPlane);
      return true;
    }
    if (mode !== 'draw' || !activePlane) return false;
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
