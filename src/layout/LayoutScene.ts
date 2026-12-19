/* The layout as the 3D view draws it: links and cables as lines, points and joints as markers kept at
 * one size on screen, envelopes as wire boxes, and their names over the canvas. It is drawn over the
 * solids, so the plan reads whatever has been built on it. The Layout panel is its keyboard path, so
 * the names are hidden from assistive technology. */
import { Box3, Group, Vector3, type Camera, type OrthographicCamera } from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { draw, dot, ring, rod } from '../precision/markers';
import type { Vec3 } from '../precision/model';

type ScreenBox = { x: number; y: number; width: number; height: number };

export interface LayoutViewPoint {
  id: string;
  at: Vec3;
  /** The joint's axis, when the point is one. */
  axis: Vec3 | null;
  slides: boolean;
  fixed: boolean;
}
/** A name in the view. A joint's sits beside its point, below and right where that is clear, a link's off one side of its line,
 * and an envelope's above it, so none of them covers what it names. */
export interface LayoutViewLabel { id: string; at: Vec3; text: string; tone: 'name' | 'pass' | 'fail'; along?: [Vec3, Vec3]; above?: boolean }
export interface LayoutView {
  points: LayoutViewPoint[];
  links: { id: string; from: Vec3; to: Vec3 }[];
  boxes: { id: string; center: Vec3; size: Vec3 }[];
  /** Each cable as it runs, tangent to its pulleys, and the pulleys drawn at their size. */
  cables: { id: string; path: Vec3[]; wheels: { center: Vec3; axis: Vec3; radiusMm: number }[] }[];
  labels: LayoutViewLabel[];
  /** The point, link, box or cable being looked at. */
  selected: string | null;
  /** The shape the pointer is about to draw. */
  preview: Vec3[] | null;
}

/** The twelve edges of an envelope as it is drawn. */
function boxEdges({ center, size }: LayoutView['boxes'][number]): [Vec3, Vec3][] {
  const corner = (i: number) => center.map((value, axis) => value + (i & (1 << axis) ? size[axis]! : -size[axis]!) / 2) as unknown as Vec3;
  return ([[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const).map(([a, b]) => [corner(a), corner(b)]);
}

/** The rim of a pulley, round its axle. */
function rim({ center, axis, radiusMm }: LayoutView['cables'][number]['wheels'][number]): Vec3[] {
  const along = new Vector3(...axis).normalize(), middle = new Vector3(...center);
  const across = new Vector3(Math.abs(along.x) < 0.9 ? 1 : 0, Math.abs(along.x) < 0.9 ? 0 : 1, 0).cross(along).normalize().multiplyScalar(radiusMm);
  return Array.from({ length: 49 }, (_, i) => across.clone().applyAxisAngle(along, i * Math.PI / 24).add(middle).toArray() as unknown as Vec3);
}

interface Point2 { x: number; y: number }
/** How close on screen, in pixels, the pointer must come to take hold of a point, or a line. */
export const POINT_PIXELS = 14;
/** How far around a point its marker reaches on screen, which labels stay out of. */
const MARKER_CLEAR = 10;
const LINE_PIXELS = 7;
const INK = '#263444', JOINT = '#225f9f', CABLE = '#b4540a', CHOSEN = '#c77b0c';
/** A marker's unit size on screen, in pixels. */
const MARKER_PIXELS = 10;

function segmentDistance(at: Point2, a: Point2, b: Point2): number {
  const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / length)) : 0;
  return Math.hypot(at.x - a.x - t * dx, at.y - a.y - t * dy);
}

function marker(point: LayoutViewPoint, chosen: boolean): Group {
  const color = chosen ? CHOSEN : point.axis ? JOINT : INK;
  const origin = new Vector3();
  const shapes = [dot(origin, point.axis ? 0.16 : 0.3)];
  if (point.axis) {
    const axis = new Vector3(...point.axis);
    if (point.slides) shapes.push(rod(axis.clone().multiplyScalar(-1.7), axis.clone().multiplyScalar(1.7)));
    else shapes.push(ring(0.85, axis));
  }
  const group = draw(shapes, color);
  if (point.fixed) {
    // The sign for ground, standing under the point whatever way the view is turned about Z.
    const v = (x: number, z: number) => new Vector3(x, 0, z);
    group.add(draw([rod(v(0, 0), v(0, -1.3)), rod(v(-1, -1.3), v(1, -1.3)), ...[-0.8, 0, 0.8].map(x => rod(v(x, -1.3), v(x - 0.5, -1.9)))], color));
  }
  group.position.set(...point.at);
  return group;
}

export class LayoutLayer {
  readonly group = new Group();
  private view: LayoutView | null = null;
  private markers: Group[] = [];
  private materials: LineMaterial[] = [];
  private root = document.createElement('div');
  private width = 1;
  private height = 1;

  constructor(private canvas: HTMLCanvasElement) {
    this.root.className = 'layout-labels';
    this.root.setAttribute('aria-hidden', 'true');
    // Right after the canvas, so panels and bars paint over it.
    canvas.after(this.root);
  }

  private line(points: Vec3[], color: string, width: number, dashed = false): void {
    for (const [paint, extra, order] of [['#ffffff', 3, 8], [color, 0, 9]] as const) {
      const material = new LineMaterial({ color: paint, linewidth: width + extra, depthTest: false, depthWrite: false, transparent: true, dashed: dashed && !extra, dashSize: 6, gapSize: 4 });
      material.resolution.set(this.width, this.height);
      const line = new Line2(new LineGeometry().setPositions(points.flatMap(point => [...point])), material);
      line.renderOrder = order;
      if (dashed) line.computeLineDistances();
      this.materials.push(material);
      this.group.add(line);
    }
  }

  private clear(): void {
    this.group.traverse(object => {
      const mesh = object as Line2;
      mesh.geometry?.dispose();
      (mesh.material as LineMaterial | undefined)?.dispose?.();
    });
    this.group.clear();
    this.markers = [];
    this.materials = [];
  }

  set(view: LayoutView | null): void {
    this.clear();
    this.view = view;
    if (!view) {
      this.root.replaceChildren();
      delete this.canvas.dataset.layoutPoints;
      return;
    }
    for (const link of view.links) this.line([link.from, link.to], link.id === view.selected ? CHOSEN : INK, link.id === view.selected ? 5 : 3.5);
    for (const box of view.boxes) for (const edge of boxEdges(box)) this.line(edge, box.id === view.selected ? CHOSEN : '#5b6b7d', 1.5);
    for (const cable of view.cables) {
      const color = cable.id === view.selected ? CHOSEN : CABLE;
      for (const wheel of cable.wheels) this.line(rim(wheel), color, 1.5);
      this.line(cable.path, color, 2);
    }
    if (view.preview && view.preview.length > 1) this.line(view.preview, JOINT, 2, true);
    this.markers = view.points.map(point => marker(point, point.id === view.selected));
    if (this.markers.length) this.group.add(...this.markers);
    this.root.replaceChildren(...view.labels.map(label => {
      const element = document.createElement('div');
      element.className = `layout-label is-${label.tone}${label.id === view.selected ? ' is-selected' : ''}`;
      element.textContent = label.text;
      return element;
    }));
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    for (const material of this.materials) material.resolution.set(width, height);
  }

  /** Where a world point is on the canvas, in pixels. */
  private screen(at: Vec3, camera: Camera): Point2 {
    const p = new Vector3(...at).project(camera);
    return { x: (p.x + 1) * this.width / 2, y: (1 - p.y) * this.height / 2 };
  }

  /** Keeps the point markers the same size on screen. Before the view is drawn. */
  scale(millimetresPerPixel: number): void {
    for (const item of this.markers) item.scale.setScalar(millimetresPerPixel * MARKER_PIXELS);
  }

  /** Where the point markers are on screen, which nothing is drawn over: they are what gets dragged. */
  markerBoxes(camera: Camera): ScreenBox[] {
    return (this.view?.points ?? []).map(point => {
      const at = this.screen(point.at, camera);
      return { x: at.x - MARKER_CLEAR, y: at.y - MARKER_CLEAR, width: MARKER_CLEAR * 2, height: MARKER_CLEAR * 2 };
    });
  }

  /** Puts the names beside what they name, keeping clear of `taken`. After the view is drawn. */
  place(camera: OrthographicCamera, taken: readonly ScreenBox[]): void {
    if (!this.view) return;
    // Labels keep clear of what is already over the view, of the point markers, then of each other.
    const placed: ScreenBox[] = [...taken, ...this.markerBoxes(camera)];
    const lines = [...this.view.links.map(link => [link.from, link.to]), ...this.view.cables.map(cable => cable.path)]
      .flatMap(path => path.slice(1).map((to, i) => [this.screen(path[i]!, camera), this.screen(to, camera)] as const));
    this.view.labels.forEach((label, i) => {
      const element = this.root.children[i] as HTMLElement;
      const at = this.screen(label.at, camera);
      const width = element.offsetWidth, height = element.offsetHeight;
      const overlaps = (x: number, y: number) => placed.some(other => x < other.x + other.width && x + width > other.x && y < other.y + other.height && y + height > other.y);
      // A joint's name takes the first clear side of its point, below and right before the others.
      const right = at.x + MARKER_CLEAR, left = at.x - MARKER_CLEAR - width, below = at.y + 6, level = at.y - height / 2, over = at.y - height - 6;
      let spots: [number, number][] = [[right, below], [right, level], [right, over], [left, below], [left, over]];
      if (label.above) spots = [[at.x - width / 2, over]];
      if (label.along) {
        const from = this.screen(label.along[0], camera), to = this.screen(label.along[1], camera);
        const long = Math.hypot(to.x - from.x, to.y - from.y) || 1;
        // The side of the line that faces up, or left for an upright one.
        let nx = (to.y - from.y) / long, ny = -(to.x - from.x) / long;
        if (ny > 1e-3 || Math.abs(ny) <= 1e-3 && nx > 0) { nx = -nx; ny = -ny; }
        const off = Math.abs(nx) * width / 2 + Math.abs(ny) * height / 2 + 5;
        spots = [[at.x + nx * off - width / 2, at.y + ny * off - height / 2]];
      }
      // Failing its own sides, further down. Clear of the other names matters most, then of the lines.
      const tries = [...spots, ...Array.from({ length: 6 }, (_, k): [number, number] => [spots[0]![0], spots[0]![1] + (k + 1) * (height + 2)])];
      const free = ([x, y]: [number, number]) => x >= 0 && y >= 0 && x + width <= this.width && y + height <= this.height && !overlaps(x, y);
      const [x, y] = tries.find(spot => free(spot) && !lines.some(line => crosses(line, spot[0], spot[1], width, height)))
        ?? tries.find(free) ?? spots[0]!;
      placed.push({ x, y, width, height });
      element.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    });
    this.canvas.dataset.layoutPoints = JSON.stringify(Object.fromEntries(this.view.points.map(point => {
      const at = this.screen(point.at, camera);
      return [point.id, [Math.round(at.x * 10) / 10, Math.round(at.y * 10) / 10]];
    })));
  }

  /** Whether any joint is drawn, to drop a part on. */
  get showsJoints(): boolean { return Boolean(this.view?.points.some(point => point.axis)); }

  /** The point under a canvas position; joints only, where asked. */
  pointAt(at: Point2, camera: Camera, jointsOnly = false): LayoutViewPoint | null {
    let best: LayoutViewPoint | null = null, near = POINT_PIXELS;
    for (const point of this.view?.points ?? []) {
      if (jointsOnly && !point.axis) continue;
      const on = this.screen(point.at, camera), distance = Math.hypot(on.x - at.x, on.y - at.y);
      if (distance <= near) { near = distance; best = point; }
    }
    return best;
  }

  /** The link, cable or envelope edge under a canvas position. */
  lineAt(at: Point2, camera: Camera): string | null {
    let best: string | null = null, near = LINE_PIXELS;
    const test = (id: string, a: Vec3, b: Vec3) => {
      const distance = segmentDistance(at, this.screen(a, camera), this.screen(b, camera));
      if (distance <= near) { near = distance; best = id; }
    };
    for (const box of this.view?.boxes ?? []) for (const [a, b] of boxEdges(box)) test(box.id, a, b);
    for (const link of this.view?.links ?? []) test(link.id, link.from, link.to);
    for (const cable of this.view?.cables ?? []) cable.path.slice(1).forEach((to, i) => test(cable.id, cable.path[i]!, to));
    return best;
  }

  get bounds(): Box3 {
    const bounds = new Box3();
    for (const point of this.view?.points ?? []) bounds.expandByPoint(new Vector3(...point.at));
    for (const box of this.view?.boxes ?? []) {
      const half = new Vector3(...box.size).multiplyScalar(0.5), middle = new Vector3(...box.center);
      bounds.expandByPoint(middle.clone().sub(half)).expandByPoint(middle.add(half));
    }
    return bounds;
  }

  dispose(): void {
    this.clear();
    this.root.remove();
  }
}

/** Whether a segment passes through a box, all in screen pixels. */
function crosses([a, b]: readonly [Point2, Point2], x: number, y: number, width: number, height: number): boolean {
  let from = 0, to = 1;
  // The share of the segment inside each pair of edges; it crosses when those shares overlap.
  for (const [start, step, low, high] of [[a.x, b.x - a.x, x, x + width], [a.y, b.y - a.y, y, y + height]] as const) {
    if (Math.abs(step) < 1e-9) {
      if (start < low || start > high) return false;
      continue;
    }
    const near = (low - start) / step, far = (high - start) / step;
    from = Math.max(from, Math.min(near, far));
    to = Math.min(to, Math.max(near, far));
  }
  return from <= to;
}
