import {
  Box3, BufferGeometry, DoubleSide, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh,
  MeshBasicMaterial, Plane, PlaneGeometry, Points, PointsMaterial, Raycaster, Vector3, type Object3D,
} from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { lengthFromMm } from '../lib/visualAuthoring';
import type { AuthoringUnit } from '../types';
import type { CursorNote } from './LabelLayer';
import { ORIGIN, type SketchDimension, type SketchFeature } from './documents';
import { DATUM_SIZE_MM, datumFrame, frameOf, squareMatrix, type PlaneFrame, type SketchPlane, type Vec3 } from './model';
import type { UV } from './profile';
import { framePoint } from './planes';
import { isRim, snapClick, type DrawTool, type PolygonShape, type SketchTool } from './sketchDraft';
import { entityPoints, isConstruction, pointUv, samples } from './sketchGeometry';
import { facing, sketchLabel, type RelationMark, type SketchLabel } from './sketchLabels';
import type { DefinitionState } from './sketchSolver';

/** What to draw over the solids. Presentation only; the document keeps the geometry. */
export interface SketchPresentation {
  /** `pick-plane` and `draw` take clicks; `view` only displays. */
  mode: 'view' | 'pick-plane' | 'draw';
  /** Planes to show. A datum plane goes by its name, a plane of the part's own by its id. */
  planes: string[];
  /** The plane being drawn on, or the one chosen in the tree. */
  activePlane: string | null;
  sketches: { plane: string; sketch: SketchFeature; highlighted: boolean; states: Record<string, DefinitionState> }[];
  /** Where the part's own planes sit. A datum plane needs no entry. */
  frames?: Record<string, PlaneFrame>;
  /** Elements chosen for a constraint. */
  selection: string[];
  /** While Fully define is open, what is still free glows. */
  glow?: boolean;
  /** A shape being placed, for the rubber-band preview. */
  pending: { tool: DrawTool; anchors: UV[]; polygon?: PolygonShape } | null;
  /** Constraints marked on the sketch being drawn. */
  relations: RelationMark[];
  /** A measured dimension waiting to be placed: it rides the pointer. */
  placing: SketchDimension | null;
  units: AuthoringUnit;
  /** The tool in hand while drawing. */
  tool: SketchTool | null;
}

export const emptyPresentation: SketchPresentation = {
  mode: 'view', planes: [], activePlane: null, sketches: [], selection: [], pending: null, relations: [], placing: null, units: 'mm', tool: null,
};

export interface SketchPicks {
  onPlane: (planeId: string) => void;
  /** A click on the sketch plane, with how far a pick may be from its target. */
  onPoint: (uv: [number, number], tolerance: number) => void;
}

export const PICK_PIXELS = 9;
/** Blue can still move, graphite cannot, red contradicts. Over-defined is also dashed. */
const stateColors: Record<DefinitionState, string> = { under: '#1c6dd0', full: '#16202c', over: '#c32a1b' };
const SELECTED = '#d9820b';

export const planePoint = (plane: SketchPlane | PlaneFrame, u: number, v: number, lift = 0): Vector3 => new Vector3(...framePoint(frameOf(plane), u, v, lift));

interface Stroke { color: string; width: number; dashed?: boolean; dashMm?: [number, number] }

function stroke(plane: PlaneFrame, path: UV[], { color, width, dashed = false, dashMm = [3, 2] }: Stroke): Line2 {
  const geometry = new LineGeometry().setPositions(path.flatMap(([u, v]) => planePoint(plane, u, v, 0.03).toArray()));
  // `transparent` puts strokes and points in the same pass as the datum planes, so render order keeps them on top.
  const material = new LineMaterial({ color, linewidth: width, dashed, dashSize: dashMm[0], gapSize: dashMm[1], depthTest: false, transparent: true });
  const line = new Line2(geometry, material);
  if (dashed) line.computeLineDistances();
  line.renderOrder = 1;
  return line;
}

function markers(plane: PlaneFrame, points: UV[], color: string, size: number, order = 3): Points {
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
  /** Where the pointer last would have placed a point, which a typed size is measured toward. */
  pointer: UV | null = null;

  constructor(private picks: SketchPicks) {
    this.group.add(this.drawn, this.preview);
  }

  get mode(): SketchPresentation['mode'] { return this.current.mode; }
  get tool(): SketchTool | null { return this.current.tool; }
  /** Whether the shape being drawn has its first point. */
  get anchored(): boolean { return Boolean(this.current.pending?.anchors.length); }

  show(presentation: SketchPresentation): void {
    this.clear();
    this.current = presentation;
    for (const plane of presentation.planes) this.addPlane(plane, plane === presentation.activePlane);
    for (const shown of presentation.sketches) this.addSketch(shown);
  }

  private addPlane(id: string, active: boolean): void {
    const color = active ? '#c07d12' : '#3f7fbd';
    const drawing = this.current.mode === 'draw';
    const mesh = new Mesh(
      new PlaneGeometry(DATUM_SIZE_MM, DATUM_SIZE_MM),
      // Fainter while drawing, so the state colors of the sketch read true.
      new MeshBasicMaterial({ color, transparent: true, opacity: drawing ? 0.05 : active ? 0.1 : 0.12, side: DoubleSide, depthWrite: false }),
    );
    mesh.applyMatrix4(squareMatrix(this.frameFor(id)));
    mesh.userData.plane = id;
    mesh.add(new LineSegments(new EdgesGeometry(mesh.geometry), new LineBasicMaterial({ color, transparent: true, opacity: 0.7 })));
    this.planes.push(mesh);
    this.drawn.add(mesh);
  }

  private addSketch({ plane: key, sketch, highlighted, states }: SketchPresentation['sketches'][number]): void {
    const plane = this.frameFor(key);
    const drawing = this.current.mode === 'draw';
    const chosen = new Set(this.current.selection);
    const stateOf = (id: string): DefinitionState => states[id] ?? 'under';
    for (const entity of sketch.entities) {
      const state = stateOf(entity.id), selected = chosen.has(entity.id), guide = isConstruction(entity);
      // A centerline reads as one by its long dashes, whatever its state.
      const centerline = guide && entity.kind === 'line';
      if (drawing && this.current.glow && state === 'under') {
        const halo = stroke(plane, samples(sketch, entity), { color: stateColors.under, width: 10 });
        halo.material.opacity = 0.22;
        halo.renderOrder = 0.5;
        this.drawn.add(halo);
      }
      this.drawn.add(stroke(plane, samples(sketch, entity), {
        color: selected || highlighted ? SELECTED : stateColors[state],
        width: selected ? 4.5 : state === 'over' ? 3 : centerline ? 1.5 : guide ? 1 : 2,
        // Construction geometry is dashed: it guides, and is no part of the shape.
        dashed: guide || (state === 'over' && !selected),
        dashMm: centerline ? [8, 3] : undefined,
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

  /** Rubber band from the clicks so far to where the pointer would land, with the size so
   * far; or the dimension waiting to be placed, following it. */
  hover(ray: Raycaster | null, millimetresPerPixel = 0): { preview: SketchLabel | null; cursor: CursorNote | null } {
    release(this.preview);
    const none = { preview: null, cursor: null };
    const { pending, mode, placing, sketches, units } = this.current;
    const active = this.activeFrame;
    if (mode !== 'draw' || !active) { this.pointer = null; return none; }
    for (const anchor of pending?.anchors ?? []) this.preview.add(markers(active, [anchor], '#5d7189', 7));
    const at = ray && this.planeHit(ray);
    const sketch = sketches[0]?.sketch;
    if (!at || !sketch) return none;
    if (placing) return { preview: sketchLabel(active, sketch, facing(sketch, placing, at), units, 'full', at), cursor: null };
    if (!pending) return none;
    const from = pending.anchors[0];
    const rim = isRim(pending.tool, pending.anchors.length);
    const snap = snapClick(sketch, pending.tool === 'line' || pending.tool === 'centerline' ? pending.anchors.at(-1) ?? null : null, at, PICK_PIXELS * millimetresPerPixel, rim);
    const to = snap.uv;
    this.pointer = to;
    let size = '';
    if (from) {
      let path: UV[] = [pending.anchors.at(-1)!, to];
      const length = (mm: number) => String(Number(lengthFromMm(mm, units).toPrecision(4)));
      const radius = Math.hypot(to[0] - from[0], to[1] - from[1]);
      if (pending.tool === 'rectangle') {
        path = [from, [to[0], from[1]], to, [from[0], to[1]], from];
        size = `${length(Math.abs(to[0] - from[0]))} × ${length(Math.abs(to[1] - from[1]))} ${units}`;
      } else if (pending.tool === 'circle') {
        path = Array.from({ length: 65 }, (_, i): UV => [from[0] + radius * Math.cos(i * Math.PI / 32), from[1] + radius * Math.sin(i * Math.PI / 32)]);
        size = `Ø ${length(radius * 2)} ${units}`;
      } else if (pending.tool === 'line' || pending.tool === 'centerline') size = `${length(Math.hypot(to[0] - path[0][0], to[1] - path[0][1]))} ${units}`;
      if (pending.tool === 'polygon' && pending.polygon) {
        const { sides, acrossFlats } = pending.polygon;
        const reach = Math.hypot(to[0] - from[0], to[1] - from[1]), radius = acrossFlats ? reach / Math.cos(Math.PI / sides) : reach;
        const first = Math.atan2(to[1] - from[1], to[0] - from[0]) - (acrossFlats ? Math.PI / sides : 0);
        path = Array.from({ length: sides + 1 }, (_, i): UV => [from[0] + radius * Math.cos(first + i * 2 * Math.PI / sides), from[1] + radius * Math.sin(first + i * 2 * Math.PI / sides)]);
        size = acrossFlats ? `${length(reach * 2)} ${units} across flats` : `Ø ${length(reach * 2)} ${units}`;
      }
      this.preview.add(stroke(active, path, { color: '#5d7189', width: 1.5, dashed: true }));
    }
    const relation = snap.relation;
    return { preview: null, cursor: size || relation ? { at: planePoint(active, to[0], to[1]).toArray(), text: size, relation } : null };
  }

  private frameFor(key: string): PlaneFrame {
    return this.current.frames?.[key] ?? datumFrame(key as SketchPlane);
  }

  private get activeFrame(): PlaneFrame | undefined {
    return this.current.activePlane ? this.frameFor(this.current.activePlane) : undefined;
  }

  /** Everything shown, for camera framing. */
  get bounds(): Box3 {
    this.group.updateWorldMatrix(true, true);
    return new Box3().setFromObject(this.drawn);
  }

  /** Where a ray meets the plane being drawn on. */
  planeHit(ray: Raycaster): [number, number] | null {
    const frame = this.activeFrame;
    if (!frame) return null;
    const origin = new Vector3(...frame.origin);
    const point = ray.ray.intersectPlane(new Plane().setFromNormalAndCoplanarPoint(new Vector3(...frame.n), origin), new Vector3());
    return point && [point.sub(origin).dot(new Vector3(...frame.u)), point.dot(new Vector3(...frame.v))];
  }

  /** Whether one of the part's own planes is under the pointer in front of `point`, so it,
   * and not the face behind it, is what was pointed at. Datum planes run through the solid. */
  ownPlaneBefore(ray: Raycaster, point: Vec3): boolean {
    this.group.updateMatrixWorld(true);
    const reach = ray.ray.origin.distanceTo(new Vector3(...point)) - 1e-6;
    return ray.intersectObjects(this.planes, false).some(hit => hit.distance < reach && Boolean(this.current.frames?.[hit.object.userData.plane as string]));
  }

  /** Returns true when the click belonged to the sketch, so no solid is selected. */
  pick(ray: Raycaster, millimetresPerPixel: number): boolean {
    const { mode, activePlane } = this.current;
    if (mode === 'pick-plane') {
      this.group.updateMatrixWorld(true);
      const hit = ray.intersectObjects(this.planes, false)[0];
      if (hit) this.picks.onPlane(hit.object.userData.plane as string);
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
