import {
  AmbientLight, Box3, Matrix4, Plane, BufferGeometry, Color, CylinderGeometry, DirectionalLight, DoubleSide, EdgesGeometry, Float32BufferAttribute,
  GridHelper, Group, HemisphereLight, Line, LineBasicMaterial, LineDashedMaterial, LineSegments, Mesh, MeshBasicMaterial, MeshStandardMaterial,
  OrthographicCamera, PCFShadowMap, PlaneGeometry, Quaternion, Raycaster, Scene, ShadowMaterial, SphereGeometry,
  TOUCH, Vector2, Vector3, WebGLRenderer,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { KernelSolid, KernelThread } from '../kernel/types';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { fitCamera, orientCamera, resizeCamera, showHeight, type StandardView } from './camera';
import type { EdgeReference, FaceReference } from './documents';
import { RevolveLayer, type RevolveShown } from './RevolveLayer';
import { jointDrag, type DragJoint, type FreeDrag, type Point } from './jointDrag';
import type { GhostPose } from './jointRange';
import { fitMarkers, pinMarker, type FitView, type PinView } from './fitMarkers';
import { centerOfMassMarker, connectorMarker, freedomMarker, graspPointMarker, jointMarker, RELATION_COLOR } from './markers';
import type { LinkEnd, RelationView } from './relations';
import type { JointValues } from './mates';
import { MotionGlyphLayer, type MotionGlyph } from './MotionGlyphLayer';
import { LayoutLayer, type LayoutView, type LayoutViewPoint } from '../layout/LayoutScene';
import { MeasureLayer } from '../measure/MeasureLayer';
import { HandLayer, type HandView } from '../measure/hand/HandLayer';
import { HipsLayer, type HipsBody, type HipsView } from '../measure/hips/HipsLayer';
import { BodyLayer, type BodyView } from '../body/BodyLayer';
import { WornLayer, type WornView } from '../body/WornLayer';
import { SurroundingsLayer } from '../body/SurroundingsLayer';
import type { Slab } from '../body/surroundings';
import type { MeasureView } from '../measure/view';
import { motorPose } from '../layout/mounts';
import { animationProgress, createGeometry, displayPosition, type SolidPart, type Vec3 } from './model';
import { aimAt, type Aim, type Turn } from './placement';
import { ProjectedDimensions, type DimensionContent } from './ProjectedDimensions';
import { LabelLayer } from './LabelLayer';
import { StudyMarkLayer } from './StudyMarkLayer';
import type { StudyMark } from '../solver/studyMarks';
import type { SketchLabel } from './sketchLabels';
import { PICK_PIXELS, SketchScene, type SketchPresentation } from './SketchScene';
import { outlineOf, placeTarget, snapAt, targetAt, targetKey, targetOfTriangle, targetsOfMesh, type Candidate, type EdgeTarget, type LocalTarget, type Target } from './snap';
import { threadLines } from './threads';
import { solidTopology } from './topology';
import { TopologyScene, type Highlight, type PickKind } from './TopologyScene';
import { buildOverlay, type Overlay, type ResultView } from '../solver/overlay';

/** What a click or a bracket key selects. */
export type SelectionFilter = 'body' | 'face' | 'edge';
const EDGE_PICK_PIXELS = 8;
/** Closer than for a fillet, so an edge does not swallow the face beside it. */
const JOINT_EDGE_PIXELS = 6;
const HIGHLIGHT = '#e09a2b';
/** The fill of the parts that move together with the one looked at. */
const RELATED = '#9a83e6';
const THREAD_LINE = '#17202b';
/** How close, on screen, a dragged face or hole must come to another for them to snap without the pointer being over it. */
const SNAP_PIXELS = 16;
/** The outline of a part riding the cursor. */
const CARRIED_EDGE = '#225f9f';
const CARRIED_OPACITY = 0.72;

/** The part riding the cursor. */
interface InHand {
  id: string;
  turn: Turn;
  /** What it would mate to, which is marked. */
  snap: Candidate | null;
  /** The pointer put it where it is, so turning it may meet it against what is under the pointer again. */
  aimed: boolean;
  /** How it stands on a joint of the layout: by its shaft, along the joint's axis, or by its middle. */
  mounts?: 'shaft' | 'middle';
}
/** What the pointer does with the layout: take hold of it, or draw on it. */
export interface LayoutMode {
  /** Points can be dragged and things picked. Without it the layout is only looked at. */
  editable: boolean;
  drawing: boolean;
  /** The point a drawn shape would go on from, whose depth a new point takes. */
  through: Vec3 | null;
}

/** What marks a face, hole or edge while mating: about to mate, under the pointer, or already chosen. */
const MATE_TONES = { snap: '#17a673', hover: '#2f7fd8', picked: '#e09a2b' } as const;
export type MateTone = keyof typeof MATE_TONES;

/** A part carried across the view: how far, and what it would mate to where it is now. */
export interface FreeMove {
  translation: Vec3;
  snap: Candidate | null;
  /** The layout joint under the pointer, which it would stand on. */
  mount?: string;
}

/** The two ends of a straight edge in the world. */
function edgeEnds({ center, direction, lengthMm }: EdgeTarget): [Vector3, Vector3] {
  const along = new Vector3(...direction).multiplyScalar(lengthMm / 2), middle = new Vector3(...center);
  return [middle.clone().sub(along), middle.add(along)];
}

/** The kernel's edge polylines as separate segments. */
function edgeLines(solid: KernelSolid): BufferGeometry {
  const segments: number[] = [];
  for (const { points } of solid.edges) {
    for (let i = 3; i < points.length; i += 3) segments.push(...points.subarray(i - 3, i + 3));
  }
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(segments, 3));
}

/** How a wire or connector is marked: at rest, picked, or with something wrong. */
export type WiringTone = 'rest' | 'selected' | 'problem';
/** Cable routes and connector positions, drawn over the solids like a diagram. */
export interface WiringOverlay {
  /** `bundleMm` is how thick the cable is, so it is drawn at that size. */
  wires: { points: Vec3[]; bundleMm: number; tone: WiringTone }[];
  connectors: { origin: Vec3; axis: Vec3; tone: WiringTone }[];
}
/** A round cable along a polyline: a cylinder for each straight stretch and a ball at each bend, so it reads as one smooth tube. */
function cableTube(points: Vec3[], radiusMm: number, color: string): Group {
  const tube = new Group();
  const material = new MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.05 });
  const path = points.map(point => new Vector3(...point));
  const up = new Vector3(0, 1, 0);
  path.forEach((point, i) => {
    if (i > 0 && i < path.length - 1) {
      const ball = new Mesh(new SphereGeometry(radiusMm, 14, 10), material);
      ball.position.copy(point);
      tube.add(ball);
    }
    if (i === 0) return;
    const along = point.clone().sub(path[i - 1]), length = along.length();
    if (length < 1e-6) return;
    const piece = new Mesh(new CylinderGeometry(radiusMm, radiusMm, length, 14, 1), material);
    piece.position.copy(path[i - 1]).addScaledVector(along, 0.5);
    piece.quaternion.setFromUnitVectors(up, along.divideScalar(length));
    tube.add(piece);
  });
  return tube;
}

const WIRE_COLORS: Record<WiringTone, string> = { rest: '#27415e', selected: '#d98a14', problem: '#c32a1b' };

/** Camera basis in world space, for orientation indicators. */
export interface ViewOrientation {
  right: Vec3;
  up: Vec3;
  forward: Vec3;
}

/** Blueprint blue, apart from the amber that means selected. */
const PROPOSED_FILL = '#4f9be8';
const PROPOSED_EDGE = '#1459a6';

export interface SceneEvents {
  onPlanePick?: (planeId: string) => void;
  onSketchPoint?: (uv: [number, number], tolerance: number) => void;
  /** The flat face under the pointer while a sketch's plane is being chosen. */
  onHoverFace?: (face: FaceReference | null) => void;
  /** The revolve handle moved, or a line was clicked to turn about. */
  onRevolveAngle?: (degrees: number) => void;
  onRevolveAxis?: (entityId: string) => void;
  onLabel?: (id: string) => void;
  /** A dimension's value is being dragged to `uv` on the sketch plane; `done` when let go,
   * null when abandoned. */
  onLabelMove?: (id: string, uv: [number, number] | null, done: boolean) => void;
  /** Sketch geometry under a pointer that went down with the Select tool. Returns whether
   * the pointer is on something a drag would act on, so the camera holds still. */
  onSketchDragStart?: (uv: [number, number], tolerance: number) => boolean;
  /** Whether the geometry under the pointer can be dragged. Reads only. */
  onSketchDragHover?: (uv: [number, number], tolerance: number) => boolean;
  onSketchDrag?: (uv: [number, number]) => void;
  onSketchDragEnd?: (commit: boolean) => void;
  onPickFace?: (face: FaceReference, point: Vec3) => void;
  onPickEdge?: (edge: EdgeReference) => void;
  /** The result value under the pointer, in canvas pixels, or null off the solved part. */
  onProbe?: (probe: { x: number; y: number; value: number; nearHeldEdge: boolean } | null) => void;
  /** `element` names a face or edge of the solid when the filter asks for one. */
  onSelect: (id: string | null, element?: string) => void;
  onError: (message: string) => void;
  onViewChange: (orientation: ViewOrientation) => void;
  /** What dragging this solid would move: a joint, the solid itself, or null to leave the drag to the camera.
   * `jointsShown` is whether the layout's joints are in view, to drop it on. */
  onDragStart?: (id: string, jointsShown?: boolean) => DragJoint | FreeDrag | null;
  /** Whether the pointer over this solid would pick it up. Reads only; nothing starts. */
  onDragHover?: (id: string, jointsShown?: boolean) => boolean;
  /** Motion since the drag began. */
  onDrag?: (id: string, moved: JointValues) => void;
  /** How far a carried solid has gone since the drag began, and what it would snap to. Returns whether letting go
   * would join it there. */
  onFreeDrag?: (id: string, move: FreeMove) => boolean;
  /** A face, hole or edge was clicked while mates are being picked, at a point in canvas pixels. */
  onMatePick?: (target: Target, at: Point) => void;
  /** A point on a part was clicked while a point is being pinned: the component, and where, in the world. */
  onPin?: (pin: { instanceId: string; at: Vec3; normal: Vec3 }) => void;
  /** The component under the pointer or stepped to by key, and null when there is none. */
  onHover?: (id: string | null) => void;
  /** A solid was right-clicked, or the menu key pressed on it. Returns true when a menu was opened for it. */
  onContextMenu?: (id: string, at: Point) => boolean;
  /** `commit` is false when the drag was abandoned; `at` is where it was let go, in canvas pixels. */
  onDragEnd?: (commit: boolean, at?: Point) => void;
  /** Where the part in hand goes for the pointer as it now is. */
  onPlaceAim?: (aim: Aim) => void;
  /** The view was clicked with a part in hand. */
  onPlaceDrop?: (aim: Aim) => void;
  /** Where the pointer is on the floor with something to be put down there, and the click that puts it. */
  onFloorAim?: (atMm: Vec3) => void;
  onFloorPick?: (atMm: Vec3) => void;
  /** The layout was clicked: on a point, on a line, or, while drawing, anywhere. */
  onLayoutClick?: (hit: { pointId: string | null; lineId: string | null; atMm: Vec3 }) => void;
  /** Where the pointer is while drawing on the layout, or null off the view. */
  onLayoutHover?: (hit: { pointId: string | null; atMm: Vec3 } | null) => void;
  /** A layout point being dragged, and then let go; `commit` is false when the drag was abandoned. */
  onLayoutDrag?: (pointId: string, atMm: Vec3) => void;
  onLayoutDragEnd?: (commit: boolean) => void;
  /** Whether the hip assist's wearer is drawn, each time that changes. */
  onHipsBody?: (state: HipsBody) => void;
}

/** A solid that is in the model as it is now: not proposed, not in hand, not an earlier solid standing in. */
const pickable = (part: SolidPart): boolean => !part.proposed && !part.carried && !part.rebuilding;

/** A cosmetic thread: a fine helix on its hole or shaft, and a dashed circle where it starts. */
function threadObjects(mark: KernelThread, ghost: boolean): Line[] {
  const { helix, circle } = threadLines(mark);
  const line = (points: Vec3[], material: LineBasicMaterial) => new Line(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points.flat(), 3)), material);
  const look = { color: THREAD_LINE, transparent: true, opacity: ghost ? 0.2 : 0.8 };
  const ring = line(circle, new LineDashedMaterial({ ...look, dashSize: Math.max(0.4, mark.radiusMm / 5), gapSize: Math.max(0.3, mark.radiusMm / 7) }));
  ring.computeLineDistances();
  return [line(helix, new LineBasicMaterial(look)), ring];
}

/** Owns renderer resources and camera controls for one canvas. Parts and sketch
 * presentation go in; selection, plane picks and sketch points come out. */
export class SceneController {
  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new OrthographicCamera(-150, 150, 100, -100, 0.1, 10000);
  private controls: OrbitControls;
  private floor = new Group();
  private solids = new Group();
  private meshes: Mesh[] = [];
  private parts: SolidPart[] = [];
  private dimensions: ProjectedDimensions;
  private dimensionContent: DimensionContent | null = null;
  private sketch: SketchScene;
  private labels: LabelLayer;
  private revolve: RevolveLayer;
  private glyphs: MotionGlyphLayer;
  private resizeObserver: ResizeObserver;
  private frame = 0;
  private explosionFrame = 0;
  private explosion = 0;
  private selected: string | null = null;
  private selectedElement: string | undefined;
  private filter: SelectionFilter = 'body';
  private highlight: Mesh | Line2 | null = null;
  private topology = new TopologyScene();
  private picking: PickKind | null = null;
  /** Whether the exact solid whose faces and edges are picked has been built. */
  private pickReady = false;
  /** The last click made before it was, taken once it is. */
  private earlyPick: { ray: Raycaster; millimetresPerPixel: number } | null = null;
  private pointerStart: { x: number; y: number } | null = null;
  /** A press on the sketch plane that may become a drag: drawing a shape, or moving geometry. */
  private stroke: { pointerId: number; kind: 'draw' | 'move'; start: Point; from: [number, number]; active: boolean } | null = null;
  /** HTML held over points of the model. */
  private pins = new Map<HTMLElement, { at: Vec3; offset: [number, number] }>();
  private layout: LayoutLayer;
  private measure: MeasureLayer;
  private hand: HandLayer;
  private hips: HipsLayer;
  private body: BodyLayer;
  private worn: WornLayer;
  private surroundings: SurroundingsLayer;
  private wornView: WornView | null = null;
  private layoutMode: LayoutMode = { editable: false, drawing: false, through: null };
  private drag: ({ pointerId: number; id: string; start: Point; active: boolean; mounts?: string[] } & (
    { kind: 'joint'; move: (to: Point) => JointValues } | { kind: 'free'; move: (to: Point, snap: boolean) => FreeMove }
    | { kind: 'layout'; through: Vector3 }
  )) | null = null;
  /** Faces, holes and edges of each displayed solid, found when first needed. */
  private targets = new WeakMap<BufferGeometry, LocalTarget[]>();
  /** Set while faces, holes and edges are being clicked to mate: the one already chosen, if any. */
  private matePick: { first: Target | null } | null = null;
  private mateHover: Target | null = null;
  private mateSnap: Candidate | null = null;
  private mateMarks: (Mesh | Line2)[] = [];
  private mateMarkKey = '';
  /** The part in hand, and where the pointer last was over the view with it. */
  private placing: InHand | null = null;
  private placeAt: { point: Point; snap: boolean } | null = null;
  /** A plane or a sketch point is being placed. */
  private sketchPlacing = false;
  private rightDown: { x: number; y: number } | null = null;
  private result: ResultView | null = null;
  private overlay: Overlay | null = null;
  private studyMarks: { id: string; marks: StudyMark[] } | null = null;
  private markLayer: StudyMarkLayer;
  private joint: ReturnType<typeof jointMarker> | null = null;
  private hovered: string | null = null;
  private floorPlacing = false;
  private relation: RelationView | null = null;
  private freedom: Group | null = null;
  private links: Group | null = null;
  /** The dots on the links, kept a constant size on screen. */
  private linkDots: Mesh[] = [];
  private jointSpec: DragJoint | null = null;
  private centerOfMass: ReturnType<typeof centerOfMassMarker> | null = null;
  private graspPoint: ReturnType<typeof graspPointMarker> | null = null;
  private wiring: Group | null = null;
  private fitView: Group | null = null;
  private pinView: Group | null = null;
  /** Set while a point on a part is being pinned. */
  private pinning = false;
  private connectors: Group[] = [];
  /** See-through copies of solids where a joint's end stops put them. */
  private ghosts = new Group();
  private ghostPoses: GhostPose[] = [];
  private width = 1;
  private height = 1;
  /** True after Fit until the user navigates; a resize then refits. */
  private fitted = false;
  /** What a fit frames: everything displayed, or what the person wears once the view was turned to it. */
  private framing: 'all' | 'worn' = 'all';
  private orientationKey = '';
  private disposed = false;
  private reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  constructor(private canvas: HTMLCanvasElement, private events: SceneEvents) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.scene.background = new Color('#eef1f4');
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(190, -260, 215);
    this.camera.lookAt(0, 0, 20);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 0, 20);
    this.controls.enableDamping = false; // precise, immediate navigation; no idle render loop
    this.controls.minZoom = 0.15;
    this.controls.maxZoom = 12;
    // The defaults turn about half a degree and pan 7px per key press.
    this.controls.keyRotateSpeed = 10;
    this.controls.keyPanSpeed = 24;
    this.controls.listenToKeyEvents(canvas); // deliberately not window
    this.controls.update();
    this.controls.addEventListener('change', this.navigationChanged);

    this.scene.add(new HemisphereLight('#ffffff', '#8b98a9', 2.5), new AmbientLight('#ffffff', 0.5));
    const key = new DirectionalLight('#ffffff', 3.4);
    key.position.set(-100, -150, 260);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    Object.assign(key.shadow.camera, { left: -240, right: 240, top: 240, bottom: -240, near: 1, far: 700 });
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.25;
    this.scene.add(key);
    const shadow = new Mesh(new PlaneGeometry(1200, 1200), new ShadowMaterial({ opacity: 0.15 }));
    shadow.position.z = -0.3;
    shadow.receiveShadow = true;
    const grid = new GridHelper(1200, 120, '#c3ccd6', '#dbe1e7');
    grid.rotation.x = Math.PI / 2;
    grid.position.z = -0.4;
    this.floor.add(shadow, grid);
    this.sketch = new SketchScene({
      onPlane: plane => this.events.onPlanePick?.(plane),
      onPoint: (uv, tolerance) => this.events.onSketchPoint?.(uv, tolerance),
    });
    this.revolve = new RevolveLayer(canvas, degrees => this.events.onRevolveAngle?.(degrees));
    this.scene.add(this.floor, this.solids, this.ghosts, this.sketch.group, this.topology.group, this.revolve.group);

    // Capture runs before OrbitControls, so a joint drag can claim the pointer.
    canvas.addEventListener('pointerdown', this.grab, true);
    canvas.addEventListener('pointerdown', this.pointerDown);
    canvas.addEventListener('pointermove', this.pointerMove);
    canvas.addEventListener('pointerup', this.pointerUp);
    canvas.addEventListener('pointercancel', this.pointerCancel);
    canvas.addEventListener('pointerleave', this.pointerLeave);
    canvas.addEventListener('contextmenu', this.contextMenu);
    canvas.addEventListener('keydown', this.keyDown);
    canvas.addEventListener('blur', this.blur);
    canvas.addEventListener('webglcontextlost', this.contextLost);
    this.dimensions = new ProjectedDimensions(canvas, this.invalidate);
    this.labels = new LabelLayer(canvas, {
      onActivate: id => this.events.onLabel?.(id),
      onMove: (id, at, done) => {
        const uv = at && this.sketch.planeHit(this.ray(at));
        this.events.onLabelMove?.(id, this.sketch.mode === 'draw' ? uv : null, done);
      },
    });
    this.glyphs = new MotionGlyphLayer(canvas);
    this.markLayer = new StudyMarkLayer(canvas.parentElement!);
    this.layout = new LayoutLayer(canvas);
    this.scene.add(this.layout.group);
    this.measure = new MeasureLayer(canvas);
    this.scene.add(this.measure.group);
    this.hand = new HandLayer(canvas);
    this.scene.add(this.hand.group);
    this.hips = new HipsLayer(canvas, this.invalidate, state => this.events.onHipsBody?.(state));
    this.scene.add(this.hips.group);
    // The body comes in after the view may have been framed without it, so it is brought into view then.
    this.body = new BodyLayer(canvas, () => { this.drawWorn(); this.reveal(); this.invalidate(); });
    this.scene.add(this.body.group);
    // Parts drawn after a pose settles only take the old ones' place, so the view stays where the person put it.
    this.worn = new WornLayer(canvas, () => this.invalidate());
    this.scene.add(this.worn.group);
    this.surroundings = new SurroundingsLayer(canvas);
    this.scene.add(this.surroundings.group);
    this.resizeObserver = new ResizeObserver(this.resized);
    this.resizeObserver.observe(canvas);
    this.resize();
  }

  private contextLost = (event: Event) => {
    event.preventDefault();
    this.events.onError('The graphics context was lost. Reload to restore the 3D view.');
  };

  private navigationChanged = () => {
    this.fitted = false;
    this.invalidate();
  };

  private resize = () => {
    const rect = this.canvas.getBoundingClientRect();
    const width = Math.max(rect.width, 1), height = Math.max(rect.height, 1);
    const aspectChanged = this.width / this.height !== width / height;
    this.width = width;
    this.height = height;
    this.renderer.setSize(width, height, false);
    this.topology.setResolution(width, height);
    this.layout.resize(width, height);
    this.measure.resize(width, height);
    this.hand.resize(width, height);
    this.hips.resize(width, height);
    this.worn.resize(width, height);
    for (const mark of this.mateMarks) if (mark instanceof Line2) mark.material.resolution.set(width, height);
    if (this.highlight instanceof Line2) this.highlight.material.resolution.set(width, height);
    this.wiring?.traverse(object => { if (object instanceof Line2) object.material.resolution.set(width, height); });
    if (aspectChanged && this.fitted) this.refit();
    else resizeCamera(this.camera, width / height);
    this.invalidate();
  };

  /** Setting the renderer's size clears the canvas, and the browser paints the page after its resize observers run and
   * before the next animation frame. Drawn only on that frame, the view would show blank each time its size changes, as
   * when a side panel closes, with only the names left over it. */
  private resized = () => {
    this.resize();
    if (this.disposed) return;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.render();
  };

  private invalidate = () => {
    if (this.disposed) return;
    this.canvas.dataset.sceneReady = 'false';
    // Where the selection can be grabbed belongs to the frame drawn; until the next one it is not known.
    delete this.canvas.dataset.grabPoint;
    delete this.canvas.dataset.centerPoint;
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  };

  private render(): void {
    this.camera.updateMatrixWorld(true);
    const forward = this.camera.getWorldDirection(new Vector3());
    // The floor and grid would cover the solids when seen from underneath.
    this.floor.visible = forward.z < 0.01;
    const owner = this.dimensionContent?.anchor ? null : this.meshes.find(mesh => mesh.userData.partId === this.selected) ?? null;
    this.dimensions.update(owner, this.meshes, this.camera, this.width, this.height);
    // Markers keep their size on screen at any zoom.
    const millimetresPerPixel = (this.camera.top - this.camera.bottom) / this.camera.zoom / this.height;
    this.joint?.scale.setScalar(millimetresPerPixel * 34);
    this.freedom?.scale.setScalar(millimetresPerPixel * 44);
    for (const dot of this.linkDots) dot.scale.setScalar(millimetresPerPixel);
    this.centerOfMass?.scale.setScalar(millimetresPerPixel * 18);
    this.graspPoint?.scale.setScalar(millimetresPerPixel * 22);
    this.overlay?.peak.scale.setScalar(millimetresPerPixel * 6);
    this.markLayer.update(this.camera, millimetresPerPixel, this.width, this.height);
    for (const marker of this.connectors) marker.scale.setScalar(millimetresPerPixel * 16);
    this.layout.scale(millimetresPerPixel);
    this.measure.scale(millimetresPerPixel);
    this.renderer.render(this.scene, this.camera);
    this.labels.update(this.camera, this.width, this.height);
    this.revolve.update(this.camera, this.width, this.height);
    for (const [element, pin] of this.pins) this.placePin(element, pin);
    // The part nearest the skin, marked while an everyday activity plays, is named before the chips and the names that
    // keep clear of each other here, so it is named wherever the measured arm's names or a chip would take its room.
    const marked = this.worn.placeMarked(this.camera);
    // The motion chips go down next, off the layout's points, and the layout's names keep out from under them.
    const chips = this.glyphs.update(this.centerOnScreen, [...marked, ...this.layout.markerBoxes(this.camera)]);
    this.layout.place(this.camera, [...marked, ...chips]);
    // What else a person wears is named last, around the chips and the names of the arm and hand it is worn on.
    this.worn.place(this.camera, [...marked, ...chips, ...this.measure.place(this.camera, marked), ...this.hand.place(this.camera, marked)]);
    this.hips.place(this.camera);
    this.reportGrabPoint();
    this.reportOrientation(forward);
    this.canvas.dataset.sceneReady = 'true';
  }

  /** The middle of a solid as seen, where its motion chip sits. */
  private centerOnScreen = (id: string): Point | null => {
    const mesh = this.meshes.find(item => item.userData.partId === id);
    if (!mesh) return null;
    mesh.geometry.computeBoundingBox();
    const at = mesh.geometry.boundingBox!.getCenter(new Vector3()).applyMatrix4(mesh.matrixWorld).project(this.camera);
    return { x: (at.x + 1) * this.width / 2, y: (1 - at.y) * this.height / 2 };
  };

  /** Where the selected solid can be picked up, in canvas pixels, for tests to drive: its middle as seen,
   * or, where a hole or gap goes through the middle, a point a little to one side of it. */
  private reportGrabPoint(): void {
    const mesh = this.meshes.find(item => item.userData.partId === this.selected);
    let point: Point | undefined;
    if (mesh) {
      const box = new Box3().setFromObject(mesh);
      const onScreen = (at: Vector3): Point => {
        const seen = at.clone().project(this.camera);
        return { x: (seen.x + 1) * this.width / 2, y: (1 - seen.y) * this.height / 2 };
      };
      const center = onScreen(box.getCenter(new Vector3()));
      this.canvas.dataset.centerPoint = `${center.x.toFixed(1)},${center.y.toFixed(1)}`;
      const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(i => onScreen(new Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)));
      const reach = (of: (corner: Point) => number) => (Math.max(...corners.map(of)) - Math.min(...corners.map(of))) / 8;
      const [dx, dy] = [reach(corner => corner.x), reach(corner => corner.y)];
      point = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]
        .map(([x, y]) => ({ x: center.x + x! * dx, y: center.y + y! * dy }))
        .find(spot => this.hitAt(spot) === this.selected);
    }
    if (!mesh) delete this.canvas.dataset.centerPoint;
    if (point) this.canvas.dataset.grabPoint = `${point.x.toFixed(1)},${point.y.toFixed(1)}`;
    else delete this.canvas.dataset.grabPoint;
  }

  private placePin(element: HTMLElement, { at, offset }: { at: Vec3; offset: [number, number] }): void {
    const { x, y } = this.project(at);
    // Inside the view, whatever the camera shows, so a field being typed in is never lost.
    const within = (value: number, size: number, room: number) => Math.max(4, Math.min(value, room - size - 4));
    const { offsetWidth: width, offsetHeight: height } = element;
    let left = x + offset[0], top = y + offset[1];
    // A box set to the right of its point must not end up over it: the other side of it, or else under it.
    if (offset[0] > 0 && left + width > this.width - 4) {
      left = x - offset[0] - width;
      if (left < 4) top = y + offset[0];
    }
    element.style.transform = `translate(${within(left, width, this.width)}px, ${within(top, height, this.height)}px)`;
  }

  /** Keep an element beside a point of the model as the view moves; returns its release. */
  pin(element: HTMLElement, at: Vec3, offset: [number, number] = [0, 0]): () => void {
    this.pins.set(element, { at, offset });
    this.camera.updateMatrixWorld(true);
    this.placePin(element, { at, offset });
    this.invalidate();
    return () => { this.pins.delete(element); };
  }

  /** Where a point of the model is on the canvas, in pixels. */
  project(at: Vec3): Point {
    const p = new Vector3(...at).project(this.camera);
    return { x: (p.x + 1) * this.width / 2, y: (1 - p.y) * this.height / 2 };
  }

  /** Where the view under a canvas point meets a plane of the model, or null edge on. */
  onPlane(point: Point, origin: Vec3, normal: Vec3): Vec3 | null {
    const ray = this.ray(point);
    ray.ray.origin.addScaledVector(ray.ray.direction, -1e5);
    const plane = new Plane().setFromNormalAndCoplanarPoint(new Vector3(...normal), new Vector3(...origin));
    const hit = ray.ray.intersectPlane(plane, new Vector3());
    return hit && hit.toArray();
  }

  /** Where the pointer last would have placed a point while drawing. */
  get sketchPointer(): [number, number] | null {
    const at = this.sketch.pointer;
    return at && [at[0], at[1]];
  }

  private ray(point: Point): Raycaster {
    const ray = new Raycaster();
    this.camera.updateMatrixWorld(true);
    ray.setFromCamera(new Vector2(point.x / this.width * 2 - 1, -point.y / this.height * 2 + 1), this.camera);
    return ray;
  }

  private hitAt(point: Point): string | null {
    this.solids.updateMatrixWorld(true);
    const hit = this.ray(point).intersectObjects(this.pickable(), false)[0];
    return hit ? hit.object.userData.partId as string : null;
  }

  private local(event: PointerEvent): Point {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.x, y: event.clientY - rect.y };
  }

  private reportOrientation(forward: Vector3): void {
    const right = new Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion);
    const up = new Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion);
    const orientation: ViewOrientation = { right: right.toArray(), up: up.toArray(), forward: forward.toArray() };
    const key = Object.values(orientation).flat().map(value => value.toFixed(4)).join();
    if (key === this.orientationKey) return;
    this.orientationKey = key;
    this.events.onViewChange(orientation);
  }

  /** Move the displayed solids, keeping their meshes, the camera and the explosion. */
  setPoses(poses: Pick<SolidPart, 'id' | 'position' | 'rotation' | 'separation'>[]): void {
    this.parts = this.parts.map(part => ({ ...part, ...poses.find(pose => pose.id === part.id) }));
    this.meshes.forEach((mesh, i) => {
      mesh.position.fromArray(displayPosition(this.parts[i], this.explosion));
      mesh.rotation.set(...this.parts[i].rotation);
    });
    this.updateJointMarker();
    this.showRelations();
    this.invalidate();
  }

  /** Show the axis and motion of one joint, or nothing. */
  setJoint(joint: DragJoint | null): void {
    this.jointSpec = joint;
    this.joint = this.replaceMarker(this.joint, joint && jointMarker(joint));
    if (this.joint) this.joint.visible = !this.freedom;
    this.updateJointMarker();
  }

  /** Tint the parts that move together, mark the freedom left and join the mated faces, or nothing. */
  setRelations(view: RelationView | null): void {
    this.relation = view;
    this.paint();
    this.showRelations();
    // What is shown, for a test to read.
    const data = this.canvas.dataset;
    if (view) {
      data.relationParts = String(view.moves.length);
      data.relationFreedom = view.freedom?.dofs.join(' ') ?? '';
      data.relationLinks = String(view.links.length);
    } else {
      delete data.relationParts;
      delete data.relationFreedom;
      delete data.relationLinks;
    }
    this.invalidate();
  }

  private showRelations(): void {
    this.freedom = this.replaceMarker(this.freedom, this.relation?.freedom ? freedomMarker(this.relation.freedom) : null);
    // The selected joint's marker gives way, so two are not drawn on one another.
    if (this.joint) this.joint.visible = !this.freedom;
    this.linkDots = [];
    const group = new Group();
    this.solids.updateMatrixWorld(true);
    for (const { round, ends } of this.relation?.links ?? []) {
      const found = ends.map(end => this.linkSide(end, round));
      if (!found[0] || !found[1]) continue;
      const [a, b] = [found[0], found[1]];
      for (const side of [a, b]) if (side.outline) group.add(side.outline);
      const path = [a.from, a.at, b.at, b.from].filter((point, i, all) => i === 0 || point.distanceTo(all[i - 1]) > 1e-3);
      if (path.length > 1) group.add(...this.overline(path));
      for (const [point, radius] of [[a.from, 3.5], [b.from, 3.5], [a.at, 4.5]] as const) {
        for (const [size, color, order] of [[radius + 1.5, '#ffffff', 8], [radius, RELATION_COLOR, 9]] as const) {
          const dot = new Mesh(new SphereGeometry(size, 12, 10), new MeshBasicMaterial({ color, depthTest: false, depthWrite: false, transparent: true }));
          dot.position.copy(point);
          dot.renderOrder = order;
          this.linkDots.push(dot);
          group.add(dot);
        }
      }
    }
    this.links = this.replaceMarker(this.links, group.children.length ? group : null);
  }

  /** A thin line with a white edge, drawn through whatever hides it. */
  private overline(path: Vector3[]): Line2[] {
    return ([[5, '#ffffff', 8], [2, RELATION_COLOR, 9]] as const).map(([width, color, order]) => {
      const material = new LineMaterial({ color, linewidth: width, depthTest: false, depthWrite: false, transparent: true });
      material.resolution.set(this.width, this.height);
      const line = new Line2(new LineGeometry().setPositions(path.flatMap(point => point.toArray())), material);
      line.renderOrder = order;
      return line;
    });
  }

  /** One side of a link in the world: where the mate is, where on the part the line starts, and the mated face's outline. */
  private linkSide(end: LinkEnd, round: boolean): { at: Vector3; from: Vector3; outline: Group | null } | null {
    const mesh = this.meshOf(end.instanceId);
    if (!mesh) return null;
    const at = mesh.localToWorld(new Vector3(...end.atMm));
    const face = targetAt(this.localTargets(mesh), end.atMm, end.axis, round);
    let from = face && mesh.localToWorld(new Vector3(...face.center));
    // A face centred on the mate would leave no line to see, so it starts from the middle of the part.
    if (!from || from.distanceTo(at) < 2) {
      mesh.geometry.computeBoundingBox();
      from = mesh.localToWorld(mesh.geometry.boundingBox!.getCenter(new Vector3()));
    }
    const points = face ? outlineOf(mesh.geometry, face.triangles) : [];
    if (!points.length) return { at, from, outline: null };
    const outline = new Group();
    const lines = new LineSegments(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3)),
      new LineBasicMaterial({ color: RELATION_COLOR, depthTest: false, depthWrite: false, transparent: true }));
    lines.renderOrder = 9;
    outline.add(lines);
    mesh.matrixWorld.decompose(outline.position, outline.quaternion, outline.scale);
    return { at, from, outline };
  }

  /** Keep a selected mate attached to the component it moves during presentation-only explosion. */
  private updateJointMarker(): void {
    if (!this.joint || !this.jointSpec) return;
    const part = this.parts.find(item => item.id === this.jointSpec!.followPartId);
    const progress = this.explosion;
    this.joint.position.fromArray(this.jointSpec.origin.map((value, i) => value + (part?.separation[i] ?? 0) * progress) as unknown as Vec3);
  }

  setCenterOfMass(point: Vec3 | null): void {
    this.centerOfMass = this.replaceMarker(this.centerOfMass, point && centerOfMassMarker(point));
  }

  setGraspPoint(point: Vec3 | null): void {
    this.graspPoint = this.replaceMarker(this.graspPoint, point && graspPointMarker(point));
    // Said on the canvas as well as drawn on it, so the place can be read without looking for the marker.
    if (point) this.canvas.dataset.graspPoint = point.map(value => Math.round(value * 10) / 10).join(',');
    else delete this.canvas.dataset.graspPoint;
  }

  setWiring({ wires, connectors }: WiringOverlay): void {
    const group = new Group();
    for (const { points, bundleMm, tone } of wires) {
      if (points.length < 2) continue;
      // The cable itself, as thick as its wires make it, lit like the parts. It is hidden where a part is in front of it.
      group.add(cableTube(points, bundleMm / 2, WIRE_COLORS[tone]));
      // A line down its middle, through whatever hides it, so a cable inside a part can still be followed. A white edge
      // under a colored core reads on any part color, as the other overlays do.
      for (const [width, color, order] of [[tone === 'rest' ? 4 : 5.5, '#ffffff', 8], [tone === 'rest' ? 1.5 : 2.5, WIRE_COLORS[tone], 9]] as const) {
        const material = new LineMaterial({ color, linewidth: width, depthTest: false, depthWrite: false, transparent: true, opacity: 0.6 });
        material.resolution.set(this.width, this.height);
        const line = new Line2(new LineGeometry().setPositions(points.flatMap(point => [...point])), material);
        line.renderOrder = order;
        group.add(line);
      }
    }
    this.connectors = connectors.map(({ origin, axis, tone }) => connectorMarker(origin, axis, WIRE_COLORS[tone]));
    if (this.connectors.length) group.add(...this.connectors);
    this.wiring = this.replaceMarker(this.wiring, group.children.length ? group : null);
  }

  /** Mark what does not fit, or nothing. It stands where the assembly is, so it is hidden while exploded. */
  setFit(view: FitView | null): void {
    this.fitView = this.replaceMarker(this.fitView, view && (view.overlaps.length || view.holes.length) ? fitMarkers(view) : null);
    if (this.fitView) this.fitView.visible = this.explosion === 0;
    // What is marked, for a test to read: the regions and hole rings drawn.
    if (view?.overlaps.length || view?.holes.length) this.canvas.dataset.fitMarks = String((view?.overlaps.length ?? 0) + (view?.holes.length ?? 0));
    else delete this.canvas.dataset.fitMarks;
  }

  /** Click a point on a part to pin it, or stop. */
  setPinning(on: boolean): void {
    this.pinning = on;
    this.canvas.style.cursor = this.idleCursor();
  }

  /** The pointer over nothing in particular: a crosshair while a click would put or choose something. */
  private idleCursor(): string {
    return this.floorPlacing || this.placing || this.matePick || this.pinning || this.sketchPlacing ? 'crosshair' : '';
  }

  /** Mark the pinned point, or nothing. */
  setPin(pin: PinView | null): void {
    this.pinView = this.replaceMarker(this.pinView, pin && pinMarker(pin));
    if (this.pinView) this.pinView.visible = this.explosion === 0;
    if (pin) this.canvas.dataset.pinned = 'true'; else delete this.canvas.dataset.pinned;
  }

  /** Bring a region of the world into view, with room around it, keeping the viewing direction. */
  frameRegion(bounds: [Vec3, Vec3]): void {
    const box = new Box3(new Vector3(...bounds[0]), new Vector3(...bounds[1]));
    // Room around it, so the parts it is between can be seen.
    const margin = Math.max(15, box.getSize(new Vector3()).length() * 0.4);
    box.expandByScalar(margin);
    const covered = this.covered();
    this.controls.target.copy(fitCamera(this.camera, box, (this.width - covered.right) / (this.height - covered.bottom)));
    const perPixel = (this.camera.top - this.camera.bottom) / (this.height - covered.bottom);
    this.camera.right += covered.right * perPixel;
    this.camera.bottom -= covered.bottom * perPixel;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.fitted = false;
    this.invalidate();
  }

  private replaceMarker(old: Group | null, next: Group | null): Group | null {
    if (old) {
      this.scene.remove(old);
      old.traverse(object => {
        if (!(object instanceof Mesh || object instanceof LineSegments)) return;
        object.geometry.dispose();
        (object.material as MeshBasicMaterial).dispose();
      });
    }
    if (next) this.scene.add(next);
    this.invalidate();
    return next;
  }

  /** Replace the displayed solids. Camera and selection are left to the caller. */
  setParts(parts: SolidPart[]): void {
    cancelAnimationFrame(this.explosionFrame);
    this.explosion = 0;
    // A fit of what the person wears frames the worn parts whatever the solids are, so it still holds.
    if (this.framing !== 'worn' || this.worn.bounds.isEmpty()) this.fitted = false;
    this.clearSolids();
    this.parts = parts;
    for (const part of parts) {
      // A proposed solid is see-through with dashed edges, so it never reads as built.
      const proposed = part.proposed === true;
      const mesh = new Mesh(createGeometry(part.feature), new MeshStandardMaterial({
        color: proposed ? PROPOSED_FILL : part.color, roughness: 0.43, metalness: 0.24,
        transparent: proposed, opacity: proposed ? 0.3 : 1, depthWrite: !proposed,
      }));
      mesh.userData.partId = part.id;
      mesh.position.fromArray(part.position);
      mesh.rotation.set(...part.rotation);
      if (part.ghost) Object.assign(mesh.material, { transparent: true, opacity: 0.22, depthWrite: false });
      if (part.carried) Object.assign(mesh.material, { transparent: true, opacity: CARRIED_OPACITY });
      mesh.castShadow = !proposed && !part.ghost;
      mesh.receiveShadow = !proposed && !part.ghost && !part.carried;
      // A kernel solid knows its real edges; a display mesh has to guess them from creases.
      const outline = part.feature.kind === 'mesh' ? edgeLines(part.feature.solid) : new EdgesGeometry(mesh.geometry, 30);
      const edges = new LineSegments(outline, proposed
        ? new LineDashedMaterial({ color: PROPOSED_EDGE, dashSize: 2.5, gapSize: 1.5 })
        : new LineBasicMaterial({ color: '#455465', transparent: true, opacity: 0.35 }));
      if (proposed) edges.computeLineDistances();
      mesh.add(edges);
      const threads = part.feature.kind === 'mesh' && !proposed ? part.feature.solid.threads.flatMap(mark => threadObjects(mark, Boolean(part.ghost))) : [];
      if (threads.length) mesh.add(...threads);
      mesh.userData.threads = threads;
      this.meshes.push(mesh);
      this.solids.add(mesh);
    }
    // What is drawn, for a test to read.
    if (this.meshes.length) this.canvas.dataset.solids = String(this.meshes.length);
    else delete this.canvas.dataset.solids;
    this.showResult();
    this.showMarks();
    this.setSelected(this.selected);
    this.showMateMarks();
    this.showRelations();
    this.showGhosts();
  }

  /** Show where solids would be at a joint's end stops, or nothing. */
  setGhosts(poses: GhostPose[]): void {
    this.ghostPoses = poses;
    this.showGhosts();
  }

  private showGhosts(): void {
    for (const ghost of this.ghosts.children as Mesh[]) {
      (ghost.material as MeshBasicMaterial).dispose();
      const edges = ghost.children[0] as LineSegments;
      edges.geometry.dispose();
      (edges.material as LineBasicMaterial).dispose();
    }
    this.ghosts.clear();
    for (const { id, position, rotation } of this.ghostPoses) {
      const mesh = this.meshOf(id);
      if (!mesh) continue;
      // The solid's own triangles, so a ghost costs no new geometry.
      const ghost = new Mesh(mesh.geometry, new MeshBasicMaterial({ color: MATE_TONES.hover, transparent: true, opacity: 0.14, depthWrite: false }));
      ghost.add(new LineSegments(new EdgesGeometry(mesh.geometry, 30), new LineBasicMaterial({ color: PROPOSED_EDGE, transparent: true, opacity: 0.75 })));
      ghost.position.fromArray(position);
      ghost.rotation.set(...rotation);
      this.ghosts.add(ghost);
    }
    // What is drawn, for a test to read.
    if (this.ghosts.children.length) this.canvas.dataset.ghosts = String(this.ghosts.children.length);
    else delete this.canvas.dataset.ghosts;
    this.invalidate();
  }

  /** Draw a solved part's field in place of its solid, or go back to the solids. */
  setResult(result: ResultView | null): void {
    this.result = result;
    this.showResult();
    this.invalidate();
  }

  /** Draw what a study holds and loads on its solid, or nothing. */
  setStudyMarks(marks: { id: string; marks: StudyMark[] } | null): void {
    this.studyMarks = marks;
    this.showMarks();
    this.invalidate();
  }

  private showMarks(): void {
    const part = this.studyMarks && this.meshes.find(mesh => mesh.userData.partId === this.studyMarks!.id);
    this.markLayer.show(part ?? undefined, part ? this.studyMarks!.marks : [], !this.overlay);
  }

  /** The result is a child of its solid, so it follows the component's pose. */
  private showResult(): void {
    this.overlay?.dispose();
    this.overlay = null;
    this.events.onProbe?.(null);
    const solved = this.result && this.meshes.find(mesh => mesh.userData.partId === this.result!.id);
    this.meshes.forEach((mesh, i) => {
      const part = this.parts[i];
      if (part.proposed) return;
      const material = mesh.material as MeshStandardMaterial;
      const edges = (mesh.children[0] as LineSegments).material as LineBasicMaterial;
      // The other components step back, so the solved one can be read.
      const faded = Boolean(part.ghost) || (Boolean(solved) && mesh !== solved);
      material.transparent = faded || Boolean(part.carried);
      material.opacity = faded ? (part.ghost ? 0.22 : 0.14) : part.carried ? CARRIED_OPACITY : 1;
      material.depthWrite = !faded;
      material.needsUpdate = true;
      mesh.castShadow = !faded && mesh !== solved;
      material.visible = mesh !== solved;
      // The outline stays over a result: it gives the unlit colors their shape, and under
      // an exaggerated shape it shows how far the part moved.
      edges.opacity = mesh === solved ? 0.8 : part.carried ? 1 : 0.35;
      for (const line of mesh.userData.threads as Line[]) (line.material as LineBasicMaterial).opacity = faded ? 0.2 : 0.8;
    });
    if (!solved) {
      this.showMarks();
      return;
    }
    this.overlay = buildOverlay(this.result!);
    solved.add(this.overlay.mesh);
    this.showMarks();
  }

  /** Make clicks choose faces or edges of the exact solid, and mark the chosen ones. */
  setLayout(view: LayoutView | null, mode: LayoutMode): void {
    this.layoutMode = mode;
    this.layout.set(view);
    if (!this.drag) this.canvas.style.cursor = this.idleCursor();
    this.invalidate();
  }

  /** Where a canvas position is on the plane through `through` that faces the viewer most, to the nearest 5 mm. */
  private layoutSpot(point: Point, through: Vector3): Vec3 {
    const forward = this.camera.getWorldDirection(new Vector3());
    const [x, y, z] = forward.toArray().map(Math.abs) as [number, number, number];
    const normal = y >= x - 1e-6 && y >= z - 1e-6 ? new Vector3(0, 1, 0) : z >= x ? new Vector3(0, 0, 1) : new Vector3(1, 0, 0);
    const ray = this.ray(point);
    ray.ray.origin.addScaledVector(ray.ray.direction, -1e5);
    const met = ray.ray.intersectPlane(new Plane().setFromNormalAndCoplanarPoint(normal, through), new Vector3()) ?? through.clone();
    const at = met.toArray().map((value, i) => normal.getComponent(i) ? through.getComponent(i) : Math.round(value / 5) * 5 || 0);
    return at as unknown as Vec3;
  }

  /** While something is to be put on the floor, the pointer carries it and a click puts it there. */
  setFloorPlacing(on: boolean): void {
    if (on === this.floorPlacing) return;
    this.floorPlacing = on;
    this.setHovered(null);
    this.canvas.style.cursor = this.idleCursor();
  }

  /** Where on the floor a point on the page is, to the nearest 10 mm. Seen near edge-on the floor cannot be
   * pointed at, so it is where the upright plane facing the viewer through the origin meets it. */
  floorAt(clientX: number, clientY: number): Vec3 | null {
    const rect = this.canvas.getBoundingClientRect();
    const forward = this.camera.getWorldDirection(new Vector3());
    const normal = Math.abs(forward.z) >= 0.2 ? new Vector3(0, 0, 1) : Math.abs(forward.y) >= Math.abs(forward.x) ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
    const ray = this.ray({ x: clientX - rect.x, y: clientY - rect.y });
    ray.ray.origin.addScaledVector(ray.ray.direction, -1e5);
    const met = ray.ray.intersectPlane(new Plane(normal, 0), new Vector3());
    return met && [Math.round(met.x / 10) * 10 || 0, Math.round(met.y / 10) * 10 || 0, 0];
  }

  private layoutHit(point: Point): { pointId: string | null; lineId: string | null; atMm: Vec3 } {
    const on = this.layout.pointAt(point, this.camera);
    if (on) return { pointId: on.id, lineId: null, atMm: on.at };
    const through = this.layoutMode.through ? new Vector3(...this.layoutMode.through) : new Vector3();
    return { pointId: null, lineId: this.layout.lineAt(point, this.camera), atMm: this.layoutSpot(point, through) };
  }

  /** Make clicks choose faces or edges of the exact solid, and mark the chosen ones.
   * Until that solid is `ready`, a click is kept rather than lost or taken as a selection. */
  setPicking(picking: PickKind | null, highlight: Highlight, ready: boolean): void {
    if (picking !== this.picking) this.earlyPick = null;
    this.picking = picking;
    this.pickReady = ready;
    const built = this.parts.filter(item => !item.proposed && !item.rebuilding);
    const part = built.length === 1 && built[0].feature.kind === 'mesh' ? built[0] : null;
    this.topology.show(part?.feature.kind === 'mesh' ? part.feature.solid : null, highlight);
    this.topology.setResolution(this.width, this.height);
    this.setSelected(this.selected);
    const early = this.earlyPick;
    if (!early || !ready) return;
    this.earlyPick = null;
    this.solids.updateMatrixWorld(true);
    this.pickTopology(early.ray, early.millimetresPerPixel);
  }

  private pickTopology(ray: Raycaster, millimetresPerPixel: number): void {
    const pick = this.picking && this.topology.pick(ray, this.pickable()[0] ?? null, this.picking, millimetresPerPixel);
    if (pick?.kind === 'face') this.events.onPickFace?.(pick.face, pick.point);
    if (pick?.kind === 'edge') this.events.onPickEdge?.(pick.edge);
  }

  setFilter(filter: SelectionFilter): void {
    this.filter = filter;
  }

  setSelected(id: string | null, element?: string): void {
    this.selected = id;
    this.selectedElement = element;
    this.clearHighlight();
    this.paint();
    const mesh = !this.picking && element && id ? this.meshOf(id) : undefined;
    if (mesh) this.showElement(mesh, element!);
    this.invalidate();
  }

  /** Color each solid for what it is now: selected, moving with what is looked at, or neither. */
  private paint(): void {
    for (const mesh of this.meshes) {
      const part = this.parts.find(item => item.id === mesh.userData.partId)!;
      if (part.proposed) continue;
      // A selected face or edge is marked on its own; the solid keeps its color.
      // While faces or edges are being chosen for a feature, only those are marked.
      const selected = !this.picking && part.id === this.selected && !this.selectedElement;
      const related = this.relation?.moves.includes(part.id) ?? false;
      // Recolor rather than tint: a glow over a blue solid reads as muddy, not selected.
      (mesh.material as MeshStandardMaterial).color.set(selected ? '#e09a2b' : related ? RELATED : part.color);
      const edgeMaterial = (mesh.children[0] as LineSegments).material as LineBasicMaterial;
      // A part in hand wears its own outline. The selected part keeps its amber; its outline says it is one of the group.
      edgeMaterial.color.set(part.carried ? CARRIED_EDGE : related ? RELATION_COLOR : selected ? '#7a4305' : '#455465');
      // A solved part keeps the outline its result is read by.
      edgeMaterial.opacity = this.overlay && this.result?.id === part.id ? 0.8 : selected || related || part.carried ? 1 : 0.35;
    }
  }

  private featureOf(mesh: Mesh) {
    return this.parts.find(part => part.id === mesh.userData.partId)!.feature;
  }

  /** Drawn as a child of its solid, so it follows the exploded view. */
  private showElement(mesh: Mesh, element: string): void {
    const topology = solidTopology(this.featureOf(mesh));
    const edge = topology.edges.find(item => item.key === element);
    if (edge) {
      const geometry = new LineGeometry().setPositions(edge.points.flatMap(point => [...point]));
      const material = new LineMaterial({ color: '#b4610a', linewidth: 4, depthTest: false, transparent: true });
      material.resolution.set(this.width, this.height);
      this.highlight = new Line2(geometry, material);
      this.highlight.renderOrder = 1;
    } else {
      const source = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
      const position = source.getAttribute('position'), kept: number[] = [];
      const corners = [new Vector3(), new Vector3(), new Vector3()];
      for (let i = 0; i < position.count; i += 3) {
        const [a, b, c] = corners.map((corner, j) => corner.fromBufferAttribute(position, i + j));
        const normal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
        const centre = a.clone().add(b).add(c).divideScalar(3);
        if (topology.faceAt(centre.toArray(), normal.toArray(), i / 3) === element) kept.push(...a.toArray(), ...b.toArray(), ...c.toArray());
      }
      if (source !== mesh.geometry) source.dispose();
      const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(kept, 3));
      this.highlight = new Mesh(geometry, new MeshBasicMaterial({ color: HIGHLIGHT, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      // Stepping by keyboard can reach a face turned away, so it also shows faintly through the solid.
      this.highlight.add(new Mesh(geometry, new MeshBasicMaterial({ color: HIGHLIGHT, side: DoubleSide, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false })));
    }
    mesh.add(this.highlight);
  }

  private clearHighlight(): void {
    if (!this.highlight) return;
    this.highlight.removeFromParent();
    this.highlight.geometry.dispose();
    for (const object of [this.highlight, ...this.highlight.children as Mesh[]]) (object.material as MeshBasicMaterial).dispose();
    this.highlight = null;
  }

  setDimensions(content: DimensionContent | null): void {
    this.dimensionContent = content;
    this.dimensions.set(content);
    this.invalidate();
  }

  setSketch(presentation: SketchPresentation): void {
    this.sketch.show(presentation);
    this.labels.setRelations(presentation.relations);
    // A drag in progress draws its own preview on the next move.
    if (!this.stroke?.active) this.showPointer(null);
    // The pointer only draws when something is being placed.
    this.sketchPlacing = presentation.mode === 'pick-plane' || Boolean(presentation.pending);
    if (!this.stroke?.active) this.canvas.style.cursor = this.idleCursor();
    this.invalidate();
  }

  private showPointer(point: Point | null): void {
    const { preview, cursor } = this.sketch.hover(point && this.ray(point), this.mmPerPixel());
    this.labels.setPointer(preview, cursor);
  }

  /** The motion role chip on each component, or none. */
  setGlyphs(glyphs: MotionGlyph[]): void {
    this.glyphs.set(glyphs);
    this.invalidate();
  }

  /** The revolve being set up, or none. */
  setRevolve(shown: RevolveShown | null): void {
    const opening = shown !== null && !this.revolve.active;
    this.revolve.set(shown);
    // Opening it brings the whole sweep into view; turning the handle then leaves the view alone.
    if (opening) this.reveal();
    this.invalidate();
  }

  setSketchLabels(labels: SketchLabel[]): void {
    this.labels.set(labels);
    this.invalidate();
  }

  /** Animate the presentation-only exploded offsets; instant with reduced motion. */
  setExploded(exploded: boolean): void {
    cancelAnimationFrame(this.explosionFrame);
    const target = exploded ? 1 : 0;
    const from = this.explosion, start = performance.now();
    const tick = () => {
      this.explosion = animationProgress(from, target, performance.now() - start, this.reducedMotion.matches);
      this.meshes.forEach((mesh, i) => mesh.position.fromArray(displayPosition(this.parts[i], this.explosion)));
      this.updateJointMarker();
      if (this.fitView) this.fitView.visible = this.explosion === 0;
      if (this.pinView) this.pinView.visible = this.explosion === 0;
      // Keep separating parts in frame, unless the user has taken over the camera.
      if (this.fitted) this.refit();
      else this.invalidate();
      if (this.explosion !== target) this.explosionFrame = requestAnimationFrame(tick);
    };
    tick();
  }

  /** The measured arm a design is made around, or none. */
  setMeasure(view: MeasureView | null): void {
    this.measure.set(view);
    this.invalidate();
  }

  /** The hand a hand assist is worn on, or the person in its simulation, or none. For a whole-arm design, `wearer` is the
   * person standing in the view, the hand and the measured forearm drawn at their wrist (`armFrame`, from arm coordinates
   * to the world); without it the hand and forearm are where their arm coordinates are. */
  setHand(view: HandView | null, wearer: { body: BodyView; armFrame: Matrix4 | null } | null = null): void {
    this.body.set(wearer?.body ?? null);
    this.measure.setFrame(wearer?.armFrame ?? null);
    this.hand.setFrame(view ? wearer?.armFrame ?? null : null);
    this.hand.set(view);
    this.invalidate();
  }

  /** The wearer of a hip assist, posed by the scenario the tablet plays, or none. */
  setHips(view: HipsView | null): void {
    this.hips.set(view);
    this.invalidate();
  }

  /** What the standing person wears, or nothing. It is drawn on the body's skin, so it waits for the skin to arrive,
   * and is brought into view when it first appears. */
  setWorn(view: WornView | null): void {
    this.wornView = view;
    this.drawWorn();
    this.invalidate();
  }

  /** The chair, table, doorway or bed round a person going through an everyday activity, or none. */
  setSurroundings(slabs: readonly Slab[] | null): void {
    this.surroundings.set(slabs);
    this.invalidate();
  }

  /** Hand the worn view to its layer. Where its parts first appear the view turns to them, from the side the worn
   * view names, and from then on a fit frames them: the person is seen wearing them large enough to read, and a
   * change to the design does not send the view back out to the person's feet. */
  private drawWorn(): void {
    const had = !this.worn.bounds.isEmpty();
    this.worn.set(this.wornView, this.body.loadedSkin);
    if (had || this.worn.bounds.isEmpty()) return;
    if (this.wornView?.from) this.lookAtWorn(this.wornView.from);
    else this.reveal();
  }

  /** Frame everything currently displayed, keeping the viewing direction. */
  fit(): void {
    this.framing = 'all';
    this.refit();
  }

  /** What a fit frames now: what the person wears once the view was turned to it, otherwise everything displayed. */
  private framed(): Box3 {
    if (this.framing === 'worn' && !this.worn.bounds.isEmpty()) return this.worn.bounds.clone();
    this.solids.updateMatrixWorld(true);
    return new Box3().setFromObject(this.solids).union(this.sketch.bounds).union(this.revolve.bounds).union(this.layout.bounds).union(this.measure.bounds).union(this.hand.bounds).union(this.hips.bounds).union(this.body.bounds).union(this.worn.bounds);
  }

  /** What lies over the view's edges, in pixels. The card that turns the person counts while what they wear is framed. */
  private margins(): { right: number; bottom: number; top: number } {
    const covered = this.covered();
    if (this.framing !== 'worn') return covered;
    const turn = this.canvas.parentElement?.querySelector('.worn-turn')?.getBoundingClientRect();
    const beside = turn?.width ? this.canvas.getBoundingClientRect().right - turn.left : 0;
    return { ...covered, right: Math.max(covered.right, beside > 0 && beside < this.width / 2 ? beside : 0) };
  }

  /** Frame again what the last fit framed. */
  private refit(): void {
    const bounds = this.framed();
    // An empty document keeps the current navigation.
    if (!bounds.isEmpty()) {
      const covered = this.margins(), height = this.height - covered.bottom - covered.top;
      this.controls.target.copy(fitCamera(this.camera, bounds, (this.width - covered.right) / height));
      // Widen to the right, downward or upward, so what was framed stays clear of the inspector and the notes there.
      const perPixel = (this.camera.top - this.camera.bottom) / height;
      this.camera.right += covered.right * perPixel;
      this.camera.bottom -= covered.bottom * perPixel;
      this.camera.top += covered.top * perPixel;
      this.camera.updateProjectionMatrix();
      this.controls.update();
      this.fitted = true;
    }
    this.invalidate();
  }

  /** Show an area `heightMm` tall centred on a point, keeping the viewing direction: the room to
   * draw a machine in, before there is anything to fit. */
  showArea(center: Vec3, heightMm: number): void {
    this.controls.target.set(...center);
    showHeight(this.camera, this.controls.target, heightMm, this.controls.minZoom);
    this.controls.update();
    this.invalidate();
  }

  /** Fit only if part of what is framed is off screen or behind the inspector. */
  reveal(): void {
    this.solids.updateMatrixWorld(true);
    const bounds = new Box3();
    if (this.framing === 'worn' && !this.worn.bounds.isEmpty()) bounds.copy(this.worn.bounds);
    else {
      this.meshes.forEach((mesh, i) => { if (!this.parts[i].carried) bounds.expandByObject(mesh); });
      bounds.union(this.revolve.bounds).union(this.layout.bounds).union(this.measure.bounds).union(this.hand.bounds).union(this.hips.bounds).union(this.body.bounds).union(this.worn.bounds);
    }
    if (bounds.isEmpty()) return;
    this.camera.updateMatrixWorld(true);
    const covered = this.margins();
    const right = this.width - covered.right, bottom = this.height - covered.bottom;
    const outside = [bounds.min.x, bounds.max.x].some(x => [bounds.min.y, bounds.max.y].some(y => [bounds.min.z, bounds.max.z].some(z => {
      const at = new Vector3(x, y, z).project(this.camera);
      return at.x < -1 || (1 - at.y) * this.height / 2 < covered.top || (at.x + 1) * this.width / 2 > right || (1 - at.y) * this.height / 2 > bottom;
    })));
    if (outside) this.refit();
  }

  /** A narrow view has its inspector as a sheet over the bottom. Pan, keeping the zoom, so a point stays above it. */
  uncover(point: Vec3): void {
    const covered = this.covered().bottom;
    if (!covered) return;
    const visible = this.height - covered;
    this.camera.updateMatrixWorld(true);
    const y = (1 - new Vector3(...point).project(this.camera).y) * this.height / 2;
    // Room for the joint's marker around the point.
    if (y > 48 && y < visible - 48) return;
    const shift = (y - visible / 2) * (this.camera.top - this.camera.bottom) / this.camera.zoom / this.height;
    const move = new Vector3(0, -shift, 0).applyQuaternion(this.camera.quaternion);
    this.camera.position.add(move);
    this.controls.target.add(move);
    this.controls.update();
    this.invalidate();
  }

  /** Canvas pixels behind the inspector: a panel beside the model, or a sheet across the bottom.
   * A panel that leaves almost nothing showing is not worked around. */
  private covered(): { right: number; bottom: number; top: number } {
    const view = this.canvas.getBoundingClientRect();
    const panel = this.canvas.parentElement?.querySelector('.task-panel')?.getBoundingClientRect();
    let right = 0, bottom = 0;
    if (panel?.width) {
      const beside = view.right - panel.left, below = view.bottom - panel.top;
      if (panel.width < this.width / 2) right = beside > 0 && beside < this.width / 2 ? beside : 0;
      else bottom = below > 0 && below < this.height * 0.75 ? below : 0;
    }
    // Like a panel, the notes are worked around only while a quarter of the view's height is left to frame in.
    const notes = this.notesOver(view), top = this.height - bottom - notes >= this.height / 4 ? notes : 0;
    return { right, bottom, top };
  }

  /** How far down the view the notes over its top left reach, while a person stands in it: they fill the view from head to
   * foot, so their head would be framed under the notes. Other views keep the notes over what they frame, as before. */
  private notesOver(view: DOMRect): number {
    if (this.body.bounds.isEmpty()) return 0;
    const notes = [...(this.canvas.parentElement?.querySelectorAll('.person-chip, .measure-chip, .selection-filter') ?? [])];
    const reach = Math.max(0, ...notes.map(note => note.getBoundingClientRect()).filter(box => box.height > 0).map(box => box.bottom - view.top));
    return reach < this.height * 0.4 ? reach : 0;
  }

  /** Look from `direction` at a box, framed as `fit` frames everything, below a bar over the top of the view that
   * carries `data-covers-view` and right of one down its left side that carries `data-covers-left`: how a simulation
   * shows each of its steps. */
  frameBox(box: { min: Vec3; max: Vec3 }, direction: Vec3): void {
    orientCamera(this.camera, this.controls.target, direction);
    const view = this.canvas.getBoundingClientRect();
    const bar = this.canvas.parentElement?.querySelector('[data-covers-view]')?.getBoundingClientRect();
    const top = bar ? Math.max(0, Math.min(this.height / 2, bar.bottom - view.top)) : 0;
    const side = this.canvas.parentElement?.querySelector('[data-covers-left]')?.getBoundingClientRect();
    const left = side?.width ? Math.max(0, Math.min(this.width / 2, side.right - view.left)) : 0;
    const covered = this.covered();
    const height = this.height - covered.bottom - top;
    this.controls.target.copy(fitCamera(this.camera, new Box3(new Vector3(...box.min), new Vector3(...box.max)), (this.width - covered.right - left) / height));
    const perPixel = (this.camera.top - this.camera.bottom) / height;
    this.camera.right += covered.right * perPixel;
    this.camera.left -= left * perPixel;
    this.camera.bottom -= covered.bottom * perPixel;
    this.camera.top += top * perPixel;
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.fitted = true;
    this.invalidate();
  }

  /** Look at what the person wears from a direction, near enough to tell its parts apart: the worn parts fill the
   * view, clear of the notes over its top, the inspector and the buttons under the view cube. The view's own buttons
   * bring the whole person back. */
  lookAtWorn(direction: Vec3): void {
    if (this.worn.bounds.isEmpty()) { this.setView(direction); return; }
    orientCamera(this.camera, this.controls.target, direction);
    this.framing = 'worn';
    this.refit();
  }

  /** A named view, or the direction to look from. */
  setView(view: StandardView | Vec3): void {
    orientCamera(this.camera, this.controls.target, view);
    this.controls.update();
    this.fit();
  }

  private pointerDown = (event: PointerEvent) => {
    this.canvas.focus({ preventScroll: true });
    this.rightDown = event.button === 2 ? { x: event.clientX, y: event.clientY } : null;
    // Two fingers down are a gesture, and neither of them clicks.
    // A press that drags on the sketch still counts as a click if it goes nowhere.
    this.pointerStart = !this.joinsFinger(event) && event.button === 0 && !event.shiftKey && !event.ctrlKey && !event.metaKey ? { x: event.clientX, y: event.clientY } : null;
  };

  /** Whether a finger goes down while another is: only the first of them is the primary one. */
  private joinsFinger(event: PointerEvent): boolean {
    return event.pointerType === 'touch' && !event.isPrimary;
  }

  /** Whether a press or drag belongs to another pointer than this event's. */
  private othersGesture(event: PointerEvent): boolean {
    const gesture = this.stroke ?? this.drag;
    return gesture !== null && gesture.pointerId !== event.pointerId;
  }

  /** Take a press from the camera. The camera goes on counting a finger until it drags, so
   * that a second one can still make a pinch of the two. */
  private claim(event: PointerEvent): void {
    if (event.pointerType === 'touch') this.controls.touches.ONE = null;
    else this.controls.enabled = false;
    this.canvas.setPointerCapture?.(event.pointerId);
    window.addEventListener('keydown', this.abandonKey, true);
  }

  private unclaim(): void {
    this.controls.enabled = true;
    this.controls.touches.ONE = TOUCH.ROTATE;
    window.removeEventListener('keydown', this.abandonKey, true);
  }

  /** A press while sketching: with a drawing tool a drag draws, and with Select it moves
   * free geometry. Alt-drag, or a drag over nothing, is left to the camera. */
  private press(event: PointerEvent): void {
    if (event.altKey) return;
    const start = this.local(event), from = this.sketch.planeHit(this.ray(start));
    if (!from) return;
    const { tool } = this.sketch;
    const draws = tool === 'line' || tool === 'rectangle' || tool === 'circle' || tool === 'arc' || tool === 'centerline' || tool === 'polygon';
    if (!draws && !this.events.onSketchDragStart?.(from, PICK_PIXELS * this.mmPerPixel())) return;
    this.stroke = { pointerId: event.pointerId, kind: draws ? 'draw' : 'move', start, from, active: false };
    this.claim(event);
  }

  private grab = (event: PointerEvent) => {
    if (this.othersGesture(event)) {
      // A drag under way goes on; a press that has not moved yet gives both fingers to the camera.
      if (!(this.stroke ?? this.drag)!.active) {
        this.endDrag(false);
        this.endStroke(false);
      }
      return;
    }
    if (this.joinsFinger(event) || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey) return;
    if (this.sketch.mode === 'draw') { this.press(event); return; }
    // An exploded view is a presentation, so its parts are not where the joints are.
    if (this.sketch.mode !== 'view' || this.explosion !== 0 || this.matePick || this.pinning || this.placing || this.floorPlacing) return;
    const start = this.local(event);
    // A point is taken hold of with any tool: a drag moves it, and a press that does not move is still a click.
    const held = this.layoutMode.editable ? this.layout.pointAt(start, this.camera) : null;
    // The first end of a link not drawn yet is not a point of the layout.
    if (held && held.id !== 'drawing') {
      this.drag = { pointerId: event.pointerId, kind: 'layout', id: held.id, start, active: false, through: new Vector3(...held.at) };
      this.claim(event);
      return;
    }
    if (this.layoutMode.editable && this.layoutMode.drawing) return;
    const id = this.hitAt(start);
    const found = id ? this.events.onDragStart?.(id, this.layout.showsJoints) : null;
    if (!id || !found) return;
    this.drag = 'free' in found
      ? { pointerId: event.pointerId, kind: 'free', id, start, active: false, mounts: found.mounts, move: this.carry(id, start, found.carried) }
      : { pointerId: event.pointerId, kind: 'joint', id, start, active: false, mounts: found.mounts, move: jointDrag(found, this.camera, { width: this.width, height: this.height }, start) };
    this.claim(event);
  };

  private localTargets(mesh: Mesh): LocalTarget[] {
    let found = this.targets.get(mesh.geometry);
    if (!found) this.targets.set(mesh.geometry, found = targetsOfMesh(mesh.geometry));
    return found;
  }

  private meshOf(id: string): Mesh | undefined {
    return this.meshes.find(mesh => mesh.userData.partId === id);
  }

  private mmPerPixel(): number {
    return (this.camera.top - this.camera.bottom) / this.camera.zoom / this.height;
  }

  /** A solid being carried across the view, parallel to the screen: how far it has gone, and what it snaps to. */
  private carry(id: string, start: Point, carried: string[]): (to: Point, snap: boolean) => FreeMove {
    this.solids.updateMatrixWorld(true);
    const mesh = this.meshOf(id)!, matrix = mesh.matrixWorld.clone();
    const mine = this.localTargets(mesh);
    const rest = this.pickable().filter(item => !carried.includes(item.userData.partId as string));
    const hit = this.ray(start).intersectObject(mesh, false)[0];
    const plane = new Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new Vector3()), hit?.point ?? mesh.getWorldPosition(new Vector3()));
    const at = (point: Point) => {
      const ray = this.ray(point);
      // The pick ray starts in front of everything with an orthographic camera, but the plane may be behind it.
      ray.ray.origin.addScaledVector(ray.ray.direction, -1e5);
      return ray.ray.intersectPlane(plane, new Vector3());
    };
    const first = at(start);
    return (to, snap) => {
      const now = at(to);
      const delta = first && now ? now.sub(first) : new Vector3();
      if (!snap || !mine.length || !rest.length) return { translation: delta.toArray(), snap: null };
      this.solids.updateMatrixWorld(true);
      const others = rest.flatMap(item => this.worldTargets(item));
      const moved = new Matrix4().makeTranslation(delta.x, delta.y, delta.z).multiply(matrix);
      const reach = Math.max(2, SNAP_PIXELS * this.mmPerPixel());
      return { translation: delta.toArray(), snap: snapAt(mine.map(target => placeTarget(target, moved, id)), others, this.targetUnder(to, rest), { distanceMm: reach }) };
    };
  }

  private worldTargets(mesh: Mesh): Target[] {
    return this.localTargets(mesh).map(target => placeTarget(target, mesh.matrixWorld, mesh.userData.partId as string));
  }

  /** The edge, else the face or hole, under a point on one of these solids, in the world, or null. */
  private targetUnder(point: Point, meshes = this.pickable()): Target | null {
    this.solids.updateMatrixWorld(true);
    const edge = this.edgeUnder(point, meshes);
    if (edge) return edge;
    const hit = this.ray(point).intersectObjects(meshes, false)[0];
    if (!hit || hit.faceIndex === undefined || hit.faceIndex === null) return null;
    const mesh = hit.object as Mesh;
    const found = targetOfTriangle(this.localTargets(mesh), hit.faceIndex);
    return found && placeTarget(found, mesh.matrixWorld, mesh.userData.partId as string);
  }

  /** The straight edge in sight closest to the pointer, measured on screen. */
  private edgeUnder(point: Point, meshes: Mesh[]): Target | null {
    const pointer = new Vector2(point.x, point.y), found: { target: Target; distance: number; at: Vector3 }[] = [];
    for (const mesh of meshes) {
      for (const local of this.localTargets(mesh)) {
        if (local.kind !== 'edge') continue;
        const target = placeTarget(local, mesh.matrixWorld, mesh.userData.partId as string) as EdgeTarget & { instanceId: string };
        const [from, to] = edgeEnds(target);
        const a = this.onScreen(from), span = this.onScreen(to).sub(a);
        const length = span.lengthSq();
        const t = length ? Math.max(0, Math.min(1, pointer.clone().sub(a).dot(span) / length)) : 0;
        const distance = pointer.distanceTo(a.addScaledVector(span, t));
        if (distance <= JOINT_EDGE_PIXELS) found.push({ target, distance, at: from.lerp(to, t) });
      }
    }
    return found.sort((a, b) => a.distance - b.distance).find(candidate => this.inSight(candidate.at, meshes))?.target ?? null;
  }

  private onScreen(world: Vector3): Vector2 {
    const p = world.clone().project(this.camera);
    return new Vector2((p.x + 1) * this.width / 2, (1 - p.y) * this.height / 2);
  }

  /** Whether nothing of these solids stands between the camera and a point on one of them. */
  private inSight(at: Vector3, meshes: Mesh[]): boolean {
    const p = at.clone().project(this.camera), ray = new Raycaster();
    ray.setFromCamera(new Vector2(p.x, p.y), this.camera);
    const depth = ray.ray.direction.dot(at.clone().sub(ray.ray.origin));
    return !ray.intersectObjects(meshes, false).some(other => other.distance < depth - 0.1);
  }

  /** Choose faces, holes and edges by clicking them, or stop. `first` is the one already chosen. */
  setMatePicking(first: Target | null | undefined): void {
    this.matePick = first === undefined ? null : { first };
    if (!this.matePick) this.mateHover = null;
    this.canvas.style.cursor = this.idleCursor();
    this.showMateMarks();
  }

  /** Take a part in hand, or put it away: the pointer then places it rather than picking. */
  setPlacing(placing: InHand | null): void {
    const before = this.placing;
    this.placing = placing;
    if (!placing) {
      this.placeAt = null;
      delete this.canvas.dataset.placing;
      if (before) {
        this.canvas.style.cursor = this.idleCursor();
        this.showSnap(null);
      }
      return;
    }
    this.canvas.dataset.placing = placing.id;
    this.setHovered(null);
    this.canvas.style.cursor = this.idleCursor();
    this.showSnap(placing.snap);
    // Turned under a resting pointer, it is met against what is there again.
    if (before && before.turn.join() !== placing.turn.join() && placing.aimed && this.placeAt) this.aimPlace(this.placeAt.point, this.placeAt.snap);
  }

  /** Where the part in hand goes for a point on the page, as a drag over the view reports it; null when nothing is in hand. */
  aimClient(clientX: number, clientY: number, snap: boolean): Aim | null {
    const rect = this.canvas.getBoundingClientRect();
    return this.aimPlace({ x: clientX - rect.x, y: clientY - rect.y }, snap);
  }

  private aimPlace(point: Point, snap: boolean): Aim | null {
    this.placeAt = { point, snap };
    const mesh = this.placing && this.meshOf(this.placing.id);
    if (!mesh) return null;
    this.solids.updateMatrixWorld(true);
    const joint = snap && this.placing!.mounts ? this.layout.pointAt(point, this.camera, true) : null;
    if (joint) {
      const aim = this.mountAim(mesh, joint);
      this.events.onPlaceAim?.(aim);
      return aim;
    }
    const forward = this.camera.getWorldDirection(new Vector3());
    const ray = this.ray(point);
    // Seen near edge-on the floor cannot be pointed at, so the part moves in the plane of the screen.
    const plane = new Plane(Math.abs(forward.z) < 0.2 ? forward.clone().negate() : new Vector3(0, 0, 1), 0);
    ray.ray.origin.addScaledVector(ray.ray.direction, -1e5);
    const floor = ray.ray.intersectPlane(plane, new Vector3());
    if (!floor) return null;
    const hit = snap ? this.ray(point).intersectObjects(this.pickable(), false)[0] : undefined;
    const under = hit && hit.faceIndex !== undefined && hit.faceIndex !== null
      ? targetOfTriangle(this.localTargets(hit.object as Mesh), hit.faceIndex) : null;
    mesh.geometry.computeBoundingBox();
    const aim = aimAt({
      instanceId: this.placing!.id, box: mesh.geometry.boundingBox!, targets: this.localTargets(mesh), turn: this.placing!.turn, floor,
      over: under ? { target: placeTarget(under, hit!.object.matrixWorld, hit!.object.userData.partId as string), at: hit!.point } : null,
      toViewer: forward.negate(),
    });
    this.events.onPlaceAim?.(aim);
    return aim;
  }

  /** The part in hand stood on a layout joint: a motor by its shaft, anything else with its middle there. */
  private mountAim(mesh: Mesh, joint: LayoutViewPoint): Aim {
    const stood = new Quaternion(...this.placing!.turn), at = new Vector3(...joint.at);
    if (this.placing!.mounts === 'shaft') {
      const pose = motorPose(joint.at, joint.axis!);
      stood.setFromRotationMatrix(pose);
      at.setFromMatrixPosition(pose);
    } else {
      mesh.geometry.computeBoundingBox();
      at.sub(mesh.geometry.boundingBox!.getCenter(new Vector3()).applyQuaternion(stood));
    }
    const positionMm = at.toArray().map(value => Math.round(value * 1000) / 1000 || 0) as unknown as Vec3;
    return { positionMm, snap: null, mount: { pointId: joint.id, turn: [stood.x, stood.y, stood.z, stood.w] } };
  }

  /** Mark the target a drag would mate to: both sides in one colour. */
  private showSnap(snap: Candidate | null): void {
    this.mateSnap = snap;
    this.showMateMarks();
  }

  private showMateMarks(): void {
    const marks: { target: Target; tone: MateTone }[] = [];
    const first = this.matePick?.first;
    if (first) marks.push({ target: first, tone: 'picked' });
    if (this.mateHover && (!first || targetKey(this.mateHover) !== targetKey(first))) marks.push({ target: this.mateHover, tone: 'hover' });
    // The dragged part's edge lands on the other one, which stands for both.
    if (this.mateSnap) marks.push(...this.mateSnap.base.kind === 'edge' ? [] : [{ target: this.mateSnap.moving, tone: 'snap' as const }], { target: this.mateSnap.base, tone: 'snap' });
    const key = marks.map(({ target, tone }) => `${tone}:${targetKey(target)}`).join('|');
    if (key === this.mateMarkKey) return;
    this.mateMarkKey = key;
    this.clearMateMarks();
    for (const { target, tone } of marks) {
      const mesh = this.meshOf(target.instanceId);
      if (!mesh) continue;
      if (target.kind === 'edge') {
        // Kept in the solid's own coordinates, so the mark goes where the solid does.
        const geometry = new LineGeometry().setPositions(edgeEnds(target).flatMap(end => mesh.worldToLocal(end).toArray()));
        const material = new LineMaterial({ color: MATE_TONES[tone], linewidth: 5, depthTest: false, transparent: true });
        material.resolution.set(this.width, this.height);
        const line = new Line2(geometry, material);
        line.renderOrder = 2;
        mesh.add(line);
        this.mateMarks.push(line);
        continue;
      }
      const index = mesh.geometry.getIndex(), kept: number[] = [];
      for (const triangle of target.triangles) for (let corner = 0; corner < 3; corner++) kept.push(index ? index.getX(triangle * 3 + corner) : triangle * 3 + corner);
      const geometry = new BufferGeometry().setAttribute('position', mesh.geometry.getAttribute('position')).setIndex(kept);
      const mark = new Mesh(geometry, new MeshBasicMaterial({
        color: MATE_TONES[tone], side: DoubleSide, transparent: true, opacity: 0.85, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }));
      mesh.add(mark);
      this.mateMarks.push(mark);
    }
    this.invalidate();
  }

  private clearMateMarks(): void {
    for (const mark of this.mateMarks) {
      mark.removeFromParent();
      mark.geometry.dispose();
      (mark.material as MeshBasicMaterial).dispose();
    }
    this.mateMarks = [];
  }

  private contextMenu = (event: MouseEvent) => {
    const down = this.rightDown;
    this.rightDown = null;
    if (this.placing) { event.preventDefault(); return; }
    // A right-drag pans; only a click asks for a menu.
    if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) return;
    const rect = this.canvas.getBoundingClientRect();
    const id = this.hitAt({ x: event.clientX - rect.x, y: event.clientY - rect.y });
    if (id && this.events.onContextMenu?.(id, { x: event.clientX, y: event.clientY })) event.preventDefault();
  };

  /** Say which component is looked at, once per change. Nothing is, while clicks mean something else. */
  private setHovered(id: string | null): void {
    const looking = this.sketch.mode === 'view' && this.explosion === 0 && !this.matePick && !this.placing && !this.floorPlacing && !this.pinning && !this.picking && !this.overlay;
    const next = looking ? id : null;
    if (next === this.hovered) return;
    this.hovered = next;
    this.events.onHover?.(next);
  }

  private blur = () => this.setHovered(null);

  /** Returns whether a press on the sketch had become a drag. */
  private endStroke(commit: boolean, point: Point | null = null): boolean {
    const stroke = this.stroke;
    if (!stroke) return false;
    this.stroke = null;
    this.unclaim();
    if (stroke.kind === 'move') {
      this.canvas.style.cursor = '';
      this.events.onSketchDragEnd?.(commit && stroke.active);
    } else if (stroke.active && commit && point) {
      const to = this.sketch.planeHit(this.ray(point));
      if (to) this.events.onSketchPoint?.(to, PICK_PIXELS * this.mmPerPixel());
    }
    return stroke.active;
  }

  private stroking(point: Point): void {
    const stroke = this.stroke!;
    if (!stroke.active) {
      if (Math.hypot(point.x - stroke.start.x, point.y - stroke.start.y) <= 5) return;
      stroke.active = true;
      this.controls.enabled = false;
      // Dragging out a new shape places its first point; one already started keeps it.
      if (stroke.kind === 'draw' && !this.sketch.anchored) this.events.onSketchPoint?.(stroke.from, PICK_PIXELS * this.mmPerPixel());
    }
    if (stroke.kind === 'draw') {
      this.showPointer(point);
      this.invalidate();
      return;
    }
    this.canvas.style.cursor = 'grabbing';
    const to = this.sketch.planeHit(this.ray(point));
    if (to) this.events.onSketchDrag?.(to);
  }

  private pointerMove = (event: PointerEvent) => {
    if (this.othersGesture(event)) return;
    const point = this.local(event);
    if (this.stroke) { this.stroking(point); return; }
    if (!this.drag) {
      if (event.buttons) { this.events.onProbe?.(null); return; }
      if (this.floorPlacing) {
        const at = this.floorAt(event.clientX, event.clientY);
        if (at) this.events.onFloorAim?.(at);
        return;
      }
      // Holding Alt places without snapping, as it does for a drag.
      if (this.placing) { this.aimPlace(point, !event.altKey); return; }
      if (this.sketch.mode === 'view' && this.layoutMode.editable) {
        if (this.layoutMode.drawing) {
          const { pointId, atMm } = this.layoutHit(point);
          this.canvas.style.cursor = pointId ? 'pointer' : 'crosshair';
          this.events.onLayoutHover?.({ pointId, atMm });
          return;
        }
        if (this.layout.pointAt(point, this.camera)) { this.setHovered(null); this.canvas.style.cursor = 'grab'; return; }
      }
      this.setHovered(this.sketch.mode === 'view' ? this.hitAt(point) : null);
      if (this.matePick) {
        const hover = this.sketch.mode === 'view' ? this.targetUnder(point) : null;
        this.mateHover = hover;
        this.canvas.style.cursor = hover ? 'pointer' : 'crosshair';
        this.showMateMarks();
        return;
      }
      if (this.overlay && this.sketch.mode === 'view') {
        this.solids.updateMatrixWorld(true);
        const read = this.overlay.probe(this.ray(point));
        this.events.onProbe?.(read && { ...point, ...read });
      }
      if (this.sketch.mode === 'pick-plane' && this.picking === 'face') {
        const ray = this.ray(point);
        const under = this.faceUnder(ray, (this.camera.top - this.camera.bottom) / this.camera.zoom / this.height);
        const face = under && !this.sketch.ownPlaneBefore(ray, under.point) ? under : null;
        this.events.onHoverFace?.(face?.face ?? null);
        this.canvas.style.cursor = face ? 'pointer' : 'crosshair';
        return;
      }
      // While drawing, the pointer previews the shape being placed.
      if (this.sketch.mode === 'draw') {
        this.showPointer(point);
        if (this.sketch.tool === 'select') {
          const at = this.sketch.planeHit(this.ray(point));
          this.canvas.style.cursor = at && this.events.onSketchDragHover?.(at, PICK_PIXELS * this.mmPerPixel()) ? 'grab' : '';
        }
        this.invalidate();
      }
      if (this.sketch.mode !== 'view') return;
      const id = this.explosion === 0 ? this.hitAt(point) : null;
      const grabbable = id && (this.events.onDragHover ? this.events.onDragHover(id, this.layout.showsJoints) : Boolean(this.events.onDragStart?.(id, this.layout.showsJoints)));
      this.canvas.style.cursor = grabbable ? 'grab' : this.idleCursor();
      return;
    }
    if (!this.drag.active && Math.hypot(point.x - this.drag.start.x, point.y - this.drag.start.y) <= 5) return;
    this.drag.active = true;
    this.controls.enabled = false;
    this.canvas.style.cursor = 'grabbing';
    if (this.drag.kind === 'layout') {
      this.events.onLayoutDrag?.(this.drag.id, this.layoutSpot(point, this.drag.through));
      return;
    }
    // A drag is a test of the relationship, so it shows while the part moves, by touch too.
    this.setHovered(this.drag.id);
    // Holding Alt drags past the layout's joints and carries a part without snapping.
    const joint = event.altKey || !this.drag.mounts ? null : this.layout.pointAt(point, this.camera, true);
    if (joint && this.drag.mounts!.includes(joint.id)) {
      this.showSnap(null);
      this.events.onFreeDrag?.(this.drag.id, { translation: [0, 0, 0], snap: null, mount: joint.id });
      return;
    }
    if (this.drag.kind === 'free') {
      const move = this.drag.move(point, !event.altKey);
      this.showSnap(this.events.onFreeDrag?.(this.drag.id, move) ? move.snap : null);
    } else this.events.onDrag?.(this.drag.id, this.drag.move(point));
  };

  /** Returns whether a drag had actually moved the joint. */
  private endDrag(commit: boolean, at?: Point): boolean {
    const drag = this.drag;
    if (!drag) return false;
    this.drag = null;
    this.unclaim();
    this.showSnap(null);
    if (drag.active) {
      this.canvas.style.cursor = this.idleCursor();
      if (drag.kind === 'layout') { this.events.onLayoutDragEnd?.(commit); return true; }
      // Where a carried part was let go is where what it joined is offered.
      if (at && drag.kind === 'free') this.events.onDragEnd?.(commit, at);
      else this.events.onDragEnd?.(commit);
    }
    return drag.active;
  }

  private abandonKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    this.pointerStart = null;
    this.endDrag(false);
    this.endStroke(false);
  };

  private pointerLeave = () => {
    this.setHovered(null);
    if (this.layoutMode.drawing) this.events.onLayoutHover?.(null);
    this.events.onProbe?.(null);
    // A snap stays marked: the part stays met against it until the pointer comes back.
    this.placeAt = null;
    if (this.mateHover) {
      this.mateHover = null;
      this.showMateMarks();
    }
  };

  private pointerCancel = (event: PointerEvent) => {
    if (this.othersGesture(event)) return;
    this.pointerStart = null;
    this.endDrag(false);
    this.endStroke(false);
  };

  private pointerUp = (event: PointerEvent) => {
    if (this.othersGesture(event)) return;
    const start = this.pointerStart;
    this.pointerStart = null;
    if (this.endDrag(true, this.local(event))) return;
    if (this.endStroke(true, this.local(event))) return;
    // A drag is navigation, not a pick.
    if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) return;
    const point = this.local(event), ray = this.ray(point);
    if (this.floorPlacing) {
      const at = this.floorAt(event.clientX, event.clientY);
      if (at) this.events.onFloorPick?.(at);
      return;
    }
    if (this.layoutMode.editable && this.sketch.mode === 'view' && !this.placing && !this.matePick && !this.pinning) {
      const hit = this.layoutHit(point);
      if (this.layoutMode.drawing || hit.pointId || hit.lineId) { this.events.onLayoutClick?.(hit); return; }
    }
    if (this.placing) {
      const aim = this.aimPlace(point, !event.altKey);
      if (aim) this.events.onPlaceDrop?.(aim);
      return;
    }
    const mmPerPixel = (this.camera.top - this.camera.bottom) / this.camera.zoom / this.height;
    // While a plane is chosen, a face of the solid is in front of the datum planes through it.
    if (this.sketch.mode === 'pick-plane' && this.picking === 'face') {
      const face = this.faceUnder(ray, mmPerPixel);
      if (face && !this.sketch.ownPlaneBefore(ray, face.point)) { this.events.onPickFace?.(face.face, face.point); return; }
    }
    if (this.sketch.pick(ray, mmPerPixel)) return;
    if (this.revolve.active) {
      const line = this.revolve.pickLine(ray, 9 * mmPerPixel);
      if (line) this.events.onRevolveAxis?.(line);
      return;
    }
    this.solids.updateMatrixWorld(true);
    if (this.matePick) {
      const target = this.targetUnder(point);
      if (target) this.events.onMatePick?.(target, point);
      return;
    }
    if (this.pinning) {
      const hit = ray.intersectObjects(this.pickable(), false)[0];
      if (hit && hit.face) {
        const normal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
        this.events.onPin?.({ instanceId: hit.object.userData.partId as string, at: hit.point.toArray(), normal: normal.toArray() });
      }
      return;
    }
    if (this.picking) {
      const millimetresPerPixel = (this.camera.top - this.camera.bottom) / this.camera.zoom / this.height;
      if (this.pickReady) this.pickTopology(ray, millimetresPerPixel);
      else this.earlyPick = { ray, millimetresPerPixel };
      return;
    }
    if (this.filter === 'edge') {
      this.pickEdge(point.x, point.y, ray);
      return;
    }
    const hit = ray.intersectObjects(this.pickable(), false)[0];
    if (!hit) { this.events.onSelect(null); return; }
    const mesh = hit.object as Mesh, id = mesh.userData.partId as string;
    if (this.filter === 'body') { this.events.onSelect(id); return; }
    const local = mesh.worldToLocal(hit.point.clone());
    this.events.onSelect(id, solidTopology(this.featureOf(mesh)).faceAt(local.toArray(), hit.face!.normal.toArray(), hit.faceIndex!));
  };

  /** The visible edge closest to the pointer, measured on screen. */
  private pickEdge(x: number, y: number, ray: Raycaster): void {
    const screen = (world: Vector3) => {
      const p = world.clone().project(this.camera);
      return new Vector2((p.x + 1) * this.width / 2, (1 - p.y) * this.height / 2);
    };
    const pointer = new Vector2(x, y), found: { id: string; element: string; distance: number; at: Vector3 }[] = [];
    for (const mesh of this.pickable()) {
      for (const edge of solidTopology(this.featureOf(mesh)).edges) {
        const world = edge.points.map(point => mesh.localToWorld(new Vector3(...point)));
        for (let i = 1; i < world.length; i++) {
          const a = screen(world[i - 1]), span = screen(world[i]).sub(a);
          const length = span.lengthSq();
          const t = length ? Math.max(0, Math.min(1, pointer.clone().sub(a).dot(span) / length)) : 0;
          const distance = pointer.distanceTo(a.addScaledVector(span, t));
          // The camera is orthographic, so a screen fraction is the same fraction in space.
          if (distance <= EDGE_PICK_PIXELS) found.push({ id: mesh.userData.partId as string, element: edge.key, distance, at: world[i - 1].clone().lerp(world[i], t) });
        }
      }
    }
    const hit = found.sort((a, b) => a.distance - b.distance).find(candidate => {
      const p = candidate.at.clone().project(this.camera);
      ray.setFromCamera(new Vector2(p.x, p.y), this.camera);
      const depth = ray.ray.direction.dot(candidate.at.clone().sub(ray.ray.origin));
      return !ray.intersectObjects(this.pickable(), false).some(other => other.distance < depth - 0.1);
    });
    if (hit) this.events.onSelect(hit.id, hit.element);
    else this.events.onSelect(null);
  }

  /** Built solids. A proposed one is not part of the model, so nothing about it can be selected. */
  private faceUnder(ray: Raycaster, mmPerPixel: number) {
    this.solids.updateMatrixWorld(true);
    const pick = this.topology.pick(ray, this.pickable()[0] ?? null, 'face', mmPerPixel);
    return pick?.kind === 'face' ? pick : null;
  }

  private pickable(): Mesh[] {
    return this.meshes.filter((_, index) => pickable(this.parts[index]));
  }

  /** Everything the current filter can select, in a stable order. */
  private selectable(): { id: string; element?: string }[] {
    const built = this.parts.filter(pickable);
    if (this.filter === 'body') return built.map(part => ({ id: part.id }));
    return built.flatMap(part => {
      const topology = solidTopology(part.feature);
      return (this.filter === 'face' ? topology.faces : topology.edges).map(item => ({ id: part.id, element: item.key }));
    });
  }

  private keyDown = (event: KeyboardEvent) => {
    // Leave browser shortcuts such as find and page zoom alone.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'f') { event.preventDefault(); this.fit(); }
    // The keyboard's way to a right-click menu, for the selected solid.
    if ((event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) && this.selected && !this.selectedElement) {
      const at = this.centerOnScreen(this.selected), rect = this.canvas.getBoundingClientRect();
      if (at && this.events.onContextMenu?.(this.selected, { x: rect.x + at.x, y: rect.y + at.y })) event.preventDefault();
      return;
    }
    // While sketching, solids are not selectable. Escape belongs to the workspace.
    if ((event.key === '[' || event.key === ']') && this.sketch.mode === 'view' && !this.picking && this.pickable().length) {
      event.preventDefault();
      const step = event.key === ']' ? 1 : -1, items = this.selectable();
      const current = items.findIndex(item => item.id === this.selected && item.element === this.selectedElement);
      const next = items[current < 0 ? (step > 0 ? 0 : items.length - 1) : (current + step + items.length) % items.length];
      if (next.element) this.events.onSelect(next.id, next.element);
      else this.events.onSelect(next.id);
      // The keyboard's way to see what a part is joined to.
      this.setHovered(next.id);
    }
    if (event.key === 'Escape') this.setHovered(null);
    // With an orthographic camera, OrbitControls' dollyOut is what enlarges.
    if (event.key === '+' || event.key === '=') this.controls.dollyOut(1.15);
    if (event.key === '-') this.controls.dollyIn(1.15);
  };

  /** Serializable observation for tests; no renderer or mesh handles escape. */
  snapshot() {
    return {
      selectedId: this.selected,
      selectedElement: this.selectedElement,
      camera: { position: this.camera.position.toArray(), target: this.controls.target.toArray(), zoom: this.camera.zoom, view: this.camera.matrixWorldInverse.toArray(), projection: this.camera.projectionMatrix.toArray() },
      size: [this.width, this.height],
      sketchMode: this.sketch.mode,
      result: this.overlay && this.result ? { id: this.result.id, field: this.result.field, deform: this.result.deform } : null,
      parts: this.meshes.map(mesh => ({ id: mesh.userData.partId as string, position: mesh.position.toArray() })),
      joint: this.joint?.position.toArray() ?? null,
    };
  }

  private clearSolids(): void {
    this.clearHighlight();
    this.clearMateMarks();
    this.mateMarkKey = '';
    this.mateHover = null;
    this.overlay?.dispose();
    this.overlay = null;
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial).dispose();
      // The outline, and any thread marks.
      for (const child of mesh.children as Line[]) {
        child.geometry?.dispose();
        (child.material as LineBasicMaterial | undefined)?.dispose();
      }
    }
    this.solids.clear();
    this.meshes = [];
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.explosionFrame);
    this.resizeObserver.disconnect();
    this.dimensions.dispose();
    this.labels.dispose();
    this.revolve.dispose();
    this.glyphs.dispose();
    this.markLayer.dispose();
    this.layout.dispose();
    this.measure.dispose();
    this.hand.dispose();
    this.hips.dispose();
    this.body.dispose();
    this.worn.dispose();
    this.surroundings.dispose();
    this.controls.dispose();
    this.endDrag(false);
    this.endStroke(false);
    this.canvas.removeEventListener('pointerdown', this.grab, true);
    this.canvas.removeEventListener('pointerdown', this.pointerDown);
    this.canvas.removeEventListener('pointermove', this.pointerMove);
    this.canvas.removeEventListener('pointerup', this.pointerUp);
    this.canvas.removeEventListener('pointercancel', this.pointerCancel);
    this.canvas.removeEventListener('pointerleave', this.pointerLeave);
    this.canvas.removeEventListener('contextmenu', this.contextMenu);
    this.canvas.removeEventListener('keydown', this.keyDown);
    this.canvas.removeEventListener('blur', this.blur);
    this.canvas.removeEventListener('webglcontextlost', this.contextLost);
    this.ghostPoses = [];
    this.showGhosts();
    this.clearSolids();
    this.sketch.clear();
    this.topology.clear();
    this.scene.traverse(object => {
      if (object instanceof Mesh || object instanceof LineSegments) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach(material => material.dispose());
      }
      if (object instanceof DirectionalLight) object.shadow.dispose();
    });
    this.renderer.dispose();
  }
}
