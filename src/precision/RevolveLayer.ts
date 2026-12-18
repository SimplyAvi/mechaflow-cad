/* The revolve being set up: the shape it would sweep, the line it turns about, and a handle
 * on the rim that sets the angle by dragging or with the arrow keys. Display only; the
 * kernel builds the solid when the revolve is made. */
import {
  Box3, BufferGeometry, DoubleSide, Float32BufferAttribute, Group, LineBasicMaterial, LineDashedMaterial, LineSegments,
  Mesh, MeshStandardMaterial, Plane, Vector3, type Material, type OrthographicCamera, type Raycaster,
} from 'three';
import type { SketchFeature } from './documents';
import type { Vec3 } from './model';
import { turned, type RevolveAxis, type Sweep } from './revolve';
import { frameUv, type SketchFrame } from './sketchFrame';
import { elementAt } from './sketchGeometry';

export interface RevolveShown {
  sketch: SketchFeature;
  frame: SketchFrame;
  axis: RevolveAxis;
  angleDeg: number;
  sweep: Sweep;
  guide: { center: Vec3; start: Vec3 };
}

/** A drag moves the angle in these steps; the arrow keys move it by one degree. */
const DRAG_STEP = 5;
const PAGE_STEP = 15;
/** How far from the angle it has a drag looks, so the handle follows the pointer round
 * without jumping across a circle seen nearly edge-on. */
const REACH_DEG = 45;

const clamp = (degrees: number, low: number) => Math.min(360, Math.max(low, degrees));

export class RevolveLayer {
  readonly group = new Group();
  private handle = document.createElement('button');
  private shown: RevolveShown | null = null;
  private camera: OrthographicCamera | null = null;
  private size = { width: 1, height: 1 };
  private dragging = false;

  constructor(private canvas: HTMLCanvasElement, private onAngle: (degrees: number) => void) {
    const handle = this.handle;
    handle.type = 'button';
    handle.className = 'revolve-handle';
    handle.hidden = true;
    handle.setAttribute('role', 'slider');
    handle.setAttribute('aria-label', 'Revolve angle');
    handle.setAttribute('aria-valuemin', '1');
    handle.setAttribute('aria-valuemax', '360');
    handle.title = 'Drag, or use the arrow keys, to set the angle';
    handle.addEventListener('pointerdown', this.pointerDown);
    handle.addEventListener('pointermove', this.pointerMove);
    handle.addEventListener('pointerup', this.pointerUp);
    handle.addEventListener('pointercancel', this.pointerUp);
    handle.addEventListener('keydown', this.keyDown);
    canvas.parentElement!.append(handle);
  }

  get active(): boolean { return this.shown !== null; }

  set(shown: RevolveShown | null): void {
    this.release();
    this.shown = shown;
    this.handle.hidden = !shown;
    if (!shown) {
      this.dragging = false;
      return;
    }
    const { sweep, angleDeg, axis, guide } = shown;
    const surface = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(sweep.positions, 3));
    surface.setIndex(sweep.indices);
    surface.computeVertexNormals();
    this.group.add(new Mesh(surface, new MeshStandardMaterial({
      color: '#e09a2b', transparent: true, opacity: 0.32, side: DoubleSide, depthWrite: false, flatShading: true, roughness: 0.6,
      // The start of the turn lies on the face it was drawn on; drawn just in front, the two do not flicker.
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })));
    const outline = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(sweep.edges, 3));
    this.group.add(new LineSegments(outline, new LineBasicMaterial({ color: '#8a5a06', transparent: true, opacity: 0.7 })));
    // Where the turn goes into the solid its outline still shows, dashed as hidden edges are drawn.
    const hidden = new LineSegments(outline.clone(), new LineDashedMaterial({ color: '#f0b354', dashSize: 2, gapSize: 1.5, depthTest: false, transparent: true, opacity: 0.55 }));
    hidden.computeLineDistances();
    this.group.add(hidden);
    // The axis, drawn past the profile on both ends as a centerline is.
    const reach = new Vector3(...guide.start).distanceTo(new Vector3(...axis.point)) + 10;
    const ends = [-1, 1].flatMap(side => new Vector3(...guide.center).addScaledVector(new Vector3(...axis.direction), side * reach).toArray());
    const line = new LineSegments(new BufferGeometry().setAttribute('position', new Float32BufferAttribute(ends, 3)),
      new LineDashedMaterial({ color: '#8a5a06', dashSize: 6, gapSize: 2.5, depthTest: false, transparent: true }));
    line.computeLineDistances();
    this.group.add(line);
    const value = Math.round(angleDeg * 100) / 100;
    this.handle.textContent = `${value}°`;
    this.handle.setAttribute('aria-valuenow', String(value));
    this.handle.setAttribute('aria-valuetext', `${value} degrees`);
  }

  get bounds(): Box3 {
    this.group.updateWorldMatrix(true, true);
    return new Box3().setFromObject(this.group);
  }

  /** The sketch line under the pointer, to turn about instead. */
  pickLine(ray: Raycaster, tolerance: number): string | null {
    if (!this.shown) return null;
    const { frame, sketch } = this.shown;
    const normal = new Vector3(...frame.n);
    const point = ray.ray.intersectPlane(new Plane(normal, -normal.dot(new Vector3(...frame.origin))), new Vector3());
    const hit = point && elementAt(sketch, frameUv(frame, point.toArray()), tolerance);
    return hit && sketch.entities.some(entity => entity.id === hit && entity.kind === 'line') ? hit : null;
  }

  update(camera: OrthographicCamera, width: number, height: number): void {
    this.camera = camera;
    this.size = { width, height };
    if (!this.shown) return;
    const at = this.onScreen(this.shown.angleDeg);
    this.handle.style.transform = `translate(${at.x}px, ${at.y}px) translate(-50%, -50%)`;
  }

  dispose(): void {
    this.release();
    this.handle.remove();
  }

  private onScreen(degrees: number): { x: number; y: number } {
    const { guide, axis } = this.shown!;
    const point = new Vector3(...turned(guide.start, axis, degrees * Math.PI / 180)).project(this.camera!);
    return { x: (point.x + 1) * this.size.width / 2, y: (1 - point.y) * this.size.height / 2 };
  }

  private release(): void {
    this.group.traverse(object => {
      if (object instanceof Mesh || object instanceof LineSegments) {
        object.geometry.dispose();
        (object.material as Material).dispose();
      }
    });
    this.group.clear();
  }

  private pointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    // The view must not turn under a drag of the handle.
    event.preventDefault();
    event.stopPropagation();
    this.handle.focus({ preventScroll: true });
    this.handle.setPointerCapture?.(event.pointerId);
    this.dragging = true;
  };

  private pointerMove = (event: PointerEvent) => {
    if (!this.dragging || !this.shown || !this.camera) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = event.clientX - rect.x, y = event.clientY - rect.y;
    const now = this.shown.angleDeg;
    let best = now, nearest = Infinity;
    for (let degrees = DRAG_STEP; degrees <= 360; degrees += DRAG_STEP) {
      if (Math.abs(degrees - now) > REACH_DEG) continue;
      const at = this.onScreen(degrees);
      const gap = Math.hypot(at.x - x, at.y - y);
      if (gap < nearest - 0.5 || (gap < nearest + 0.5 && Math.abs(degrees - now) < Math.abs(best - now))) [best, nearest] = [degrees, gap];
    }
    if (best !== now) this.onAngle(best);
  };

  private pointerUp = () => { this.dragging = false; };

  private keyDown = (event: KeyboardEvent) => {
    if (!this.shown) return;
    const steps: Record<string, number> = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1, PageUp: PAGE_STEP, PageDown: -PAGE_STEP };
    const step = (steps[event.key] ?? 0) * (event.shiftKey && event.key.startsWith('Arrow') ? PAGE_STEP : 1);
    const next = event.key === 'Home' ? 1 : event.key === 'End' ? 360 : step ? clamp(this.shown.angleDeg + step, 1) : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    this.onAngle(Math.round(next * 100) / 100);
  };
}
