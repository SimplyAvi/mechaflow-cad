import { Mesh, OrthographicCamera, Raycaster, Vector2, Vector3 } from 'three';
import { placeDimension, type Rect } from './dimensionPlacement';
import type { Vec3 } from './model';

export interface DimensionContent {
  owner: string;
  text: string;
  /** A fixed world point, such as a sketch edge; without it the owner mesh is used. */
  anchor?: Vec3;
  /** Pointer shortcut to edit the value. The ribbon is the keyboard equivalent. */
  onActivate?: () => void;
}

/** Scene-owned size callout for the selected solid or sketch edge. No React state feedback,
 * camera writes or idle loop. The anchor is an actual, visible vertex of the
 * displayed mesh; when no truthful placement exists the callout is hidden.
 * It repeats the selection panel, so it is hidden from assistive technology.
 */
export class ProjectedDimensions {
  private root = document.createElement('div');
  private label = document.createElement('div');
  private svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  private line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  private content: DimensionContent | null = null;
  private observer: ResizeObserver;

  constructor(private canvas: HTMLCanvasElement, invalidate: () => void) {
    this.root.className = 'projected-dimensions';
    this.root.setAttribute('aria-hidden', 'true');
    this.label.className = 'dimension-annotation';
    this.svg.append(this.line);
    this.root.append(this.svg, this.label);
    canvas.parentElement!.append(this.root);
    this.observer = new ResizeObserver(invalidate);
    this.root.hidden = true;
    this.label.addEventListener('click', () => this.content?.onActivate?.());
  }

  set(content: DimensionContent | null): void {
    this.content = content;
    if (content) {
      this.label.textContent = content.text;
      this.label.dataset.owner = content.owner;
      this.label.classList.toggle('is-editable', Boolean(content.onActivate));
      this.label.title = content.onActivate ? 'Edit this dimension' : '';
    } else this.root.hidden = true;
    this.observer.disconnect();
    this.observer.observe(this.label);
    this.overlays().forEach(element => this.observer.observe(element));
  }

  /** Panels floating over the canvas; the callout never covers them. */
  private overlays(): HTMLElement[] {
    return [...this.canvas.parentElement!.querySelectorAll<HTMLElement>('[data-workspace-overlay]')];
  }

  private suppress(reason: string): void {
    this.root.hidden = true;
    this.canvas.dataset.dimensionState = reason;
  }

  update(owner: Mesh | null, meshes: Mesh[], camera: OrthographicCamera, width: number, height: number): void {
    const fixed = this.content?.anchor;
    if (!this.content || (!owner && !fixed)) {
      this.suppress('inactive');
      return;
    }
    const project = (world: Vector3) => {
      const p = world.clone().project(camera);
      return { x: (p.x + 1) * width / 2, y: (1 - p.y) * height / 2, z: p.z, world };
    };
    const vertices = new Map<Mesh, Vector3[]>();
    const solids: Rect[] = meshes.map(mesh => {
      mesh.updateWorldMatrix(true, false);
      const attribute = mesh.geometry.getAttribute('position');
      const points = Array.from({ length: attribute.count }, (_, i) => new Vector3().fromBufferAttribute(attribute, i).applyMatrix4(mesh.matrixWorld));
      vertices.set(mesh, points);
      const screen = points.map(project), xs = screen.map(p => p.x), ys = screen.map(p => p.y);
      return { x: Math.min(...xs), y: Math.min(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
    });
    const origin = this.canvas.getBoundingClientRect();
    const controls: Rect[] = this.overlays().map(element => {
      const box = element.getBoundingClientRect();
      return { x: box.x - origin.x, y: box.y - origin.y, width: box.width, height: box.height };
    }).filter(box => box.width > 0 && box.height > 0);
    const ray = new Raycaster();
    const visible = fixed ? [project(new Vector3(...fixed))] : (vertices.get(owner!) ?? []).filter(vertex => {
      const p = project(vertex);
      if (p.z < -1 || p.z > 1 || p.x < 0 || p.x > width || p.y < 0 || p.y > height) return false;
      ray.setFromCamera(new Vector2(p.x / width * 2 - 1, 1 - p.y / height * 2), camera);
      const distance = ray.ray.origin.distanceTo(vertex);
      // Include the owner so its own far side does not anchor the callout.
      return !ray.intersectObjects(meshes, false).some(hit => hit.distance < distance - 1e-4);
    }).map(project);
    if (!visible.length) {
      this.suppress('occluded or offscreen');
      return;
    }
    this.root.hidden = false;
    // A sketch edge lies on the profile it measures, so solids do not block its callout.
    const placement = placeDimension(visible, this.label.getBoundingClientRect(), { width, height }, fixed ? [] : solids, controls);
    if (!placement) {
      this.suppress('no clear placement');
      return;
    }
    const { box, anchor, end } = placement;
    this.label.style.left = `${box.x}px`;
    this.label.style.top = `${box.y}px`;
    this.line.setAttribute('x1', String(anchor.x));
    this.line.setAttribute('y1', String(anchor.y));
    this.line.setAttribute('x2', String(end.x));
    this.line.setAttribute('y2', String(end.y));
    this.canvas.dataset.dimensionState = 'visible';
  }

  dispose(): void {
    this.observer.disconnect();
    this.root.remove();
  }
}
